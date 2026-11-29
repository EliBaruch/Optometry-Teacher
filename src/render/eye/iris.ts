/**
 * Anatomical iris painter, built to read like a clinical photograph: a stroma of pale radial
 * trabeculae over darker gaps, almond-shaped Fuchs crypts clustered outside an irregular scalloped
 * collarette, a pupillary zone that is often a different shade, broken contraction furrows, a soft
 * limbal darkening and a thin crenellated pupillary ruff, all dithered with noise. Deterministic
 * per seed; every feature is placed as a fraction of the pupil-to-limbus span so the tissue
 * stretches with the pupil. Results are cached as textures.
 */
import { createRng, type Rng } from '@core';
import { hexToRgb, luminance, makeCanvas, mix, noiseFill, rgba, saturate, shade, smoothClosedPath, softPaint, type RGB } from './color';

export type PupilShape = 'round' | 'irregular' | 'mid-dilated' | 'peaked';

export interface IrisLook {
  inner: RGB;
  collar: RGB;
  mid: RGB;
  outer: RGB;
  limbal: RGB;
  fibreLight: RGB;
  fibreDark: RGB;
  fleck: RGB;
  crypt: RGB;
  ruff: RGB;
  dark: boolean;
  /** extra palette colours for collectible art: painted as sectors/flecks */
  extras: RGB[];
}

export function irisLook(color: string, palette?: readonly string[]): IrisLook {
  if (palette && palette.length) {
    const p = palette.map(hexToRgb);
    const a = p[0]!;
    const b = p[1] ?? shade(a, 1.15);
    const c = p[2] ?? shade(b, 0.8);
    return {
      inner: a, collar: mix(a, b, 0.5), mid: b, outer: c,
      limbal: shade(mix(c, [10, 8, 30], 0.5), 0.45),
      fibreLight: mix(b, [255, 255, 255], 0.5), fibreDark: shade(c, 0.45),
      fleck: p[3] ?? [255, 210, 122], crypt: shade(mix(a, c, 0.5), 0.3), ruff: shade(a, 0.22),
      dark: luminance(b) < 0.16, extras: p.slice(3),
    };
  }
  const base = hexToRgb(color);
  const L = luminance(base);
  const dark = L < 0.17;
  const warm = base[0] > base[2];
  if (dark) {
    return {
      inner: shade(base, 0.78), collar: mix(base, [132, 80, 40], 0.5), mid: mix(base, [128, 74, 36], 0.22), outer: shade(base, 0.85),
      limbal: shade(base, 0.32), fibreLight: mix(base, [186, 120, 64], 0.62), fibreDark: shade(base, 0.45),
      fleck: [150, 92, 40], crypt: shade(base, 0.3), ruff: [22, 12, 8], dark, extras: [],
    };
  }
  // Light/intermediate irides: central heterochromia (amber pupillary zone) is common in green/hazel/blue-grey.
  const amber: RGB = [168, 112, 48];
  return {
    inner: mix(base, amber, warm ? 0.3 : 0.38),
    collar: mix(mix(base, warm ? [226, 186, 138] : [255, 255, 255], 0.28), amber, 0.15),
    mid: shade(saturate(base, 1.02), 1.05),
    outer: shade(base, 0.78),
    limbal: shade(mix(base, [20, 26, 40], 0.45), 0.42),
    // trabeculae are pale in blue and green irides, orange-tan in brown ones
    fibreLight: warm ? mix(base, [214, 164, 108], 0.5) : mix(base, [255, 255, 255], 0.5),
    fibreDark: shade(base, 0.5),
    fleck: warm ? [196, 140, 60] : [190, 150, 80],
    crypt: shade(mix(base, [30, 20, 20], 0.4), 0.32),
    ruff: [42, 26, 18],
    dark, extras: [],
  };
}

/** Pupil radius at `n` evenly spaced angles (round pupils are a constant). */
function pupilRadii(r: number, shape: PupilShape, seed: number, n: number): number[] {
  const out: number[] = [];
  const rng = createRng(seed ^ 0x5151);
  const lobes = 3 + rng.int(0, 2);
  const phase = rng.float(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let rr = r;
    if (shape === 'irregular') {
      // posterior synechiae: scalloped, adherent points
      rr = r * (1 - 0.13 * Math.pow(Math.max(0, Math.cos(a * lobes + phase)), 6) + 0.03 * Math.sin(a * 7 + phase));
    } else if (shape === 'mid-dilated') {
      // vertically oval, sluggish (angle-closure)
      rr = r / Math.sqrt(Math.pow(Math.cos(a) / 0.92, 2) + Math.pow(Math.sin(a) / 1.06, 2));
    } else if (shape === 'peaked') {
      const d = Math.cos(a - phase);
      rr = r * (1 + 0.35 * Math.pow(Math.max(0, d), 8));
    }
    out.push(rr);
  }
  return out;
}

/** Pupil outline (path only). */
export function pupilPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, shape: PupilShape = 'round', seed = 1): void {
  if (shape === 'round') {
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    return;
  }
  const rr = pupilRadii(r, shape, seed, 48);
  smoothClosedPath(ctx, rr.map((q, i) => {
    const a = (i / 48) * Math.PI * 2;
    return [cx + Math.cos(a) * q, cy + Math.sin(a) * q] as [number, number];
  }));
}

export interface IrisPaintOptions {
  color: string;
  seed: number;
  palette?: readonly string[];
  pupilShape?: PupilShape;
  /** Neovascularization of the iris (rubeosis) — fine red vessels at the pupil margin. */
  rubeosis?: boolean;
  nevus?: boolean;
  /** Collectible extras */
  exotic?: number; // 0..1
}

const TAU = Math.PI * 2;
/** Iris (corneal) radius in mm: R px ↔ 5.75 mm. */
const IRIS_R_MM = 5.75;

/** Paint a full iris (and black pupil) centred at (cx, cy). */
export function paintIris(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, pupilR: number, o: IrisPaintOptions): void {
  const look = irisLook(o.color, o.palette);
  const collectible = !!(o.palette && o.palette.length);
  const rng = createRng(o.seed >>> 0);
  // one stream per feature, forked in a fixed order: a feature's detail never shifts another's
  const rMott = rng.fork('mottle');
  const rCrypt = rng.fork('crypt');
  const rColl = rng.fork('collarette');
  const rFurrow = rng.fork('furrow');
  const rFleck = rng.fork('fleck');
  const rNevus = rng.fork('nevus');
  const rNvi = rng.fork('nvi');
  const rRuff = rng.fork('ruff');
  const pr = Math.max(R * 0.12, Math.min(R * 0.84, pupilR));
  const span = R - pr;
  const collR = pr + span * (0.3 + 0.06 * (1 - pr / R));
  const k = R / 200; // stroke scale
  const mm = R / IRIS_R_MM; // px per mm of iris
  const lw = (w: number) => Math.max(0.45, w);
  const at = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // the collarette: a chain of irregular arcades about a third of the way out
  const lobes = rColl.int(12, 20);
  const lobeAmp: number[] = [];
  for (let i = 0; i < lobes; i++) lobeAmp.push(rColl.float(-0.015, 0.085) * (rColl.chance(0.2) ? 1.6 : 1));
  const cph = [rColl.float(0, TAU), rColl.float(0, TAU), rColl.float(0, TAU)];
  const lobeTurn = rColl.float(0, TAU);
  const collAt = (a: number): number => {
    const u = ((((a + lobeTurn) / TAU) % 1) + 1) % 1 * lobes;
    const i = Math.floor(u) % lobes;
    const arc = Math.pow(Math.sin(Math.PI * (u - Math.floor(u))), 0.7);
    return collR + span * (lobeAmp[i]! * arc + 0.022 * Math.sin(a * 2 + cph[0]!) + 0.014 * Math.sin(a * 5 + cph[1]!) + 0.008 * Math.sin(a * 11 + cph[2]!));
  };
  const cpts: [number, number][] = [];
  for (let i = 0; i < 144; i++) {
    const a = (i / 144) * TAU;
    cpts.push(at(a, collAt(a)));
  }

  // 1 · base radial colour field
  const natural = !collectible;
  const inner = natural && !look.dark ? mix(look.mid, look.inner, 0.3) : look.inner;
  const g = ctx.createRadialGradient(cx, cy, pr * 0.9, cx, cy, R);
  const t = (r: number) => Math.max(0, Math.min(1, (r - pr * 0.9) / (R - pr * 0.9)));
  g.addColorStop(0, rgba(shade(inner, 0.8)));
  g.addColorStop(t(pr + span * 0.1), rgba(inner));
  g.addColorStop(t(collR), rgba(mix(inner, look.collar, 0.55)));
  g.addColorStop(t(collR + span * 0.1), rgba(look.mid));
  g.addColorStop(t(R * 0.86), rgba(mix(look.mid, look.outer, 0.6)));
  g.addColorStop(t(R * 0.95), rgba(look.outer));
  g.addColorStop(1, rgba(mix(look.outer, look.limbal, 0.45)));
  ctx.fillStyle = g;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // collectible sectoral colours
  if (look.extras.length && (o.exotic ?? 0) > 0) {
    const n = look.extras.length;
    for (let i = 0; i < n; i++) {
      const a0 = rng.float(0, TAU);
      const w = rng.float(0.5, 1.3);
      const sg = ctx.createRadialGradient(cx, cy, collR, cx, cy, R * 0.95);
      sg.addColorStop(0, rgba(look.extras[i]!, 0));
      sg.addColorStop(0.5, rgba(look.extras[i]!, 0.55 * (o.exotic ?? 0)));
      sg.addColorStop(1, rgba(look.extras[i]!, 0));
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a0 + w);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 2 · stromal mottling: broad patches of denser and thinner stroma
  for (let i = 0; i < 70; i++) {
    const a = rMott.float(0, TAU);
    const r = rMott.float(pr, R * 0.95);
    const s = rMott.float(9, 30) * k;
    const c = rMott.chance(0.5) ? look.fibreLight : look.fibreDark;
    const [x, y] = at(a, r);
    const gg = ctx.createRadialGradient(x, y, 0, x, y, s);
    gg.addColorStop(0, rgba(c, look.dark ? 0.1 : 0.14));
    gg.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = gg;
    ctx.fillRect(x - s, y - s, s * 2, s * 2);
  }

  // 3 · stroma: dark gaps first, then the pale trabeculae over them
  const steps = Math.max(6, Math.min(14, Math.round(R / 40)));
  const fibre = (rngF: Rng, a: number, r0: number, r1: number, width: number, col: RGB, alpha: number, lean = 0) => {
    const wav = rngF.float(0.006, 0.032);
    const ph = rngF.float(0, 6.28);
    const fq = rngF.float(3.4, 6.6);
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const r = r0 + (r1 - r0) * u;
      // strands run in gentle S-curves and bend a little where they cross the collarette
      const aa = a + Math.sin(u * fq + ph) * wav * (0.4 + u) + lean * u + (r < collR ? 0.015 * Math.sin(ph) : 0);
      const x = cx + Math.cos(aa) * r;
      const y = cy + Math.sin(aa) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(col, alpha);
    ctx.lineWidth = lw(width);
    ctx.stroke();
  };
  // strand counts scale with resolution; a separate stream keeps every other feature identical at any DPR
  const frng = createRng((o.seed ^ 0x9e3779b9) >>> 0);
  // a fine fibrous ground: hundreds of faint radial hairlines, darker and paler
  const hairs = Math.round(Math.max(200, Math.min(560, R * 2.2)));
  ctx.lineWidth = lw(0.034 * mm);
  for (let bucket = 0; bucket < 4; bucket++) {
    ctx.strokeStyle = bucket < 2 ? rgba(look.fibreDark, 0.1 + 0.09 * bucket) : rgba(look.fibreLight, (look.dark ? 0.07 : 0.1) + 0.08 * (bucket - 2));
    ctx.beginPath();
    for (let i = bucket; i < hairs; i += 4) {
      const a = (i / hairs) * TAU + frng.float(-0.006, 0.006);
      const r0 = pr + span * frng.float(0.02, 0.4);
      const r1 = pr + span * frng.float(0.55, 1.0);
      const bow = frng.float(-0.022, 0.022);
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.quadraticCurveTo(cx + Math.cos(a + bow) * (r0 + r1) / 2, cy + Math.sin(a + bow) * (r0 + r1) / 2, cx + Math.cos(a + bow * 0.5) * r1, cy + Math.sin(a + bow * 0.5) * r1);
    }
    ctx.stroke();
  }
  const nDark = Math.round(Math.max(120, Math.min(280, R * 1.1)));
  for (let i = 0; i < nDark; i++) {
    const a = (i / nDark) * TAU + frng.float(-0.012, 0.012);
    fibre(frng, a, pr * frng.float(1.0, 1.15), R * frng.float(0.84, 1.0), frng.float(0.9, 3.0) * k, look.fibreDark, (look.dark ? 0.3 : 0.2) * frng.float(0.5, 1));
  }
  // broad, soft trabecular bundles
  for (let i = 0; i < 44; i++) {
    const a = frng.float(0, TAU);
    fibre(frng, a, collR * frng.float(1.0, 1.1), R * frng.float(0.7, 0.93), frng.float(3, 6.5) * k, look.fibreLight, look.dark ? 0.07 : 0.11);
  }
  // ciliary-zone trabeculae: 0.03–0.12 mm wide, some forking
  const nLight = Math.round(Math.max(150, Math.min(300, R * 1.25)));
  const strand = look.fibreLight;
  for (let i = 0; i < nLight; i++) {
    const a = frng.float(0, TAU);
    const r0 = collAt(a) * frng.float(0.97, 1.06);
    const r1 = R * frng.float(0.72, 0.97);
    const w = frng.float(0.03, 0.12) * mm;
    const al = (look.dark ? 0.24 : 0.19) * frng.float(0.5, 1.3);
    fibre(frng, a, r0, r1, w, strand, Math.min(0.42, al));
    if (frng.chance(0.22)) {
      const u = frng.float(0.3, 0.65);
      fibre(frng, a + frng.float(-0.02, 0.02), r0 + (r1 - r0) * u, r1 * frng.float(0.94, 1), w * 0.7, strand, al * 0.8, (frng.chance(0.5) ? 1 : -1) * frng.float(0.04, 0.1));
    }
  }
  // pupillary zone: finer, straighter radial pleats
  const nPup = Math.round(Math.max(60, Math.min(120, R * 0.5)));
  for (let i = 0; i < nPup; i++) {
    const a = (i / nPup) * TAU + frng.float(-0.02, 0.02);
    const dark = i % 2 === 0;
    fibre(frng, a, pr * frng.float(1.03, 1.12), collAt(a) * frng.float(0.9, 1.0), frng.float(0.03, 0.07) * mm, dark ? look.fibreDark : strand, (dark ? 0.22 : look.dark ? 0.14 : 0.24) * frng.float(0.6, 1));
  }

  // 4 · Fuchs crypts: almond-shaped gaps in the anterior layer, long axis radial
  const crypts = look.dark ? rCrypt.int(8, 13) : rCrypt.int(12, 20);
  // the gap shows the deeper stroma: the iris colour darkened by about half, not black
  const cryptCol = mix(shade(look.mid, 0.5), look.crypt, 0.3);
  for (let i = 0; i < crypts; i++) {
    const near = rCrypt.chance(0.6);
    const a = rCrypt.float(0, TAU);
    const len = span * (near ? rCrypt.float(0.1, 0.24) : rCrypt.float(0.06, 0.15));
    const wid = len / rCrypt.float(2.5, 3.6) / 2;
    const r = near ? collAt(a) + len * 0.5 + span * rCrypt.float(0.0, 0.2) : collR + span * rCrypt.float(0.28, 0.58);
    const tilt = rCrypt.float(-0.14, 0.14);
    const al = rCrypt.float(0.55, 0.8) * (look.dark ? 1 : 0.95);
    const [x, y] = at(a, r);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + tilt);
    const almond = (s: number) => {
      ctx.beginPath();
      ctx.moveTo(-len * 0.5 * s, 0);
      ctx.quadraticCurveTo(-len * 0.08, -wid * 2 * s, len * 0.5 * s, 0);
      ctx.quadraticCurveTo(-len * 0.08, wid * 2 * s, -len * 0.5 * s, 0);
    };
    for (const [sz, part] of [[1.45, 0.18], [1.2, 0.3], [1, 0.75], [0.7, 0.5]] as const) {
      almond(sz);
      ctx.fillStyle = rgba(cryptCol, al * part);
      ctx.fill();
    }
    // the trabecula on the pupil side of the gap catches the light
    ctx.strokeStyle = rgba(strand, look.dark ? 0.2 : 0.3);
    ctx.lineWidth = lw(0.9 * k);
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.quadraticCurveTo(-len * 0.3, -wid * 1.25, -len * 0.02, -wid * 1.05);
    ctx.moveTo(-len * 0.5, 0);
    ctx.quadraticCurveTo(-len * 0.3, wid * 1.25, -len * 0.02, wid * 1.05);
    ctx.stroke();
    ctx.restore();
  }

  // 5 · contraction furrows: broken concentric arcs in the outer ciliary zone
  const furrows = rFurrow.int(3, 5);
  for (let i = 0; i < furrows; i++) {
    const r = R * (0.7 + (i / furrows) * 0.2 + rFurrow.float(-0.012, 0.012));
    const parts = rFurrow.int(1, 2);
    for (let j = 0; j < parts; j++) {
      const a0 = rFurrow.float(0, TAU);
      const sweep = rFurrow.float(0.7, 2.1);
      ctx.lineWidth = lw(0.05 * mm);
      ctx.strokeStyle = rgba(look.fibreDark, look.dark ? 0.3 : 0.25);
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + sweep);
      ctx.stroke();
      ctx.strokeStyle = rgba(look.fibreLight, 0.1);
      ctx.beginPath();
      ctx.arc(cx, cy, r + 0.06 * mm, a0, a0 + sweep);
      ctx.stroke();
    }
  }

  // central heterochromia: a yellow-brown pupillary zone in about half of light irides, ending at the collarette
  if (natural && !look.dark) {
    const strong = rColl.chance(0.5);
    const al = strong ? rColl.float(0.35, 0.6) : rColl.float(0.06, 0.16);
    softPaint(ctx, { x: cx - collR * 1.3, y: cy - collR * 1.3, w: collR * 2.6, h: collR * 2.6 }, 0.14 * mm, (b) => {
      b.beginPath();
      smoothClosedPath(b, cpts);
      b.clip();
      const hz = b.createRadialGradient(cx, cy, pr, cx, cy, collR + span * 0.1);
      hz.addColorStop(0, rgba([154, 122, 62], al * 0.7));
      hz.addColorStop(0.55, rgba([154, 122, 62], al));
      hz.addColorStop(1, rgba([154, 122, 62], al * 0.5));
      b.fillStyle = hz;
      b.fillRect(cx - R, cy - R, R * 2, R * 2);
    }, 1, 'source-over', 'low');
  }

  // 6 · collarette: soft shadow on its outer side, then a pale ridge of uneven prominence
  const collW = Math.min(1, span / (4 * mm)) * mm;
  ctx.strokeStyle = rgba(look.fibreDark, look.dark ? 0.2 : 0.15);
  ctx.lineWidth = lw(0.4 * collW);
  ctx.beginPath();
  smoothClosedPath(ctx, cpts.map(([x, y]) => [cx + (x - cx) * 1.045, cy + (y - cy) * 1.045] as [number, number]));
  ctx.stroke();
  ctx.beginPath();
  smoothClosedPath(ctx, cpts);
  ctx.strokeStyle = rgba(look.collar, look.dark ? 0.22 : 0.24);
  ctx.lineWidth = lw(0.36 * collW);
  ctx.stroke();
  const ridge = mix(look.collar, [255, 255, 255], look.dark ? 0.1 : 0.3);
  const per = Math.round(cpts.length / lobes);
  for (let i = 0; i < lobes; i++) {
    // each arcade catches the light differently; some are barely there
    const al = (look.dark ? 0.3 : 0.42) * rColl.float(0.15, 1);
    const i0 = i * per + rColl.int(0, 2);
    const i1 = Math.min(cpts.length, i0 + per - rColl.int(0, 3));
    ctx.strokeStyle = rgba(ridge, al);
    ctx.lineWidth = lw(rColl.float(0.09, 0.2) * collW);
    ctx.beginPath();
    for (let j = i0; j <= i1; j++) {
      const [x, y] = cpts[j % cpts.length]!;
      if (j === i0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 7 · pigment: freckles on natural irides, jewel flecks on collectible ones
  if (natural) {
    const freckles = look.dark ? rFleck.int(0, 2) : rFleck.int(0, 4);
    for (let i = 0; i < freckles; i++) {
      const a = rFleck.float(0, TAU);
      const r = pr + span * rFleck.float(0.3, 0.85);
      const s = rFleck.float(0.1, 0.25) * mm;
      const [x, y] = at(a, r);
      const c: RGB = look.dark ? [44, 24, 12] : [112, 74, 38];
      const fg = ctx.createRadialGradient(x, y, 0, x, y, s * 1.5);
      fg.addColorStop(0, rgba(c, 0.7));
      fg.addColorStop(0.6, rgba(c, 0.5));
      fg.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(x, y, s * 1.5, 0, TAU);
      ctx.fill();
    }
  } else {
    const flecks = 6 + rFleck.int(0, 10);
    for (let i = 0; i < flecks; i++) {
      const a = rFleck.float(0, TAU);
      const r = rFleck.chance(0.6) ? rFleck.float(pr * 1.15, collR * 1.15) : rFleck.float(collR, R * 0.9);
      const s = rFleck.float(1.2, 3.8) * k;
      const isDark = rFleck.chance(0.35);
      const c = isDark ? shade(look.ruff, 1.4) : look.fleck;
      const [x, y] = at(a, r);
      const fg = ctx.createRadialGradient(x, y, 0, x, y, s * 1.6);
      fg.addColorStop(0, rgba(c, isDark ? 0.75 : 0.85));
      fg.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(x, y, s * 1.6, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < 26 && look.extras.length; i++) {
      const a = rFleck.float(0, TAU);
      const r = rFleck.float(pr * 1.2, R * 0.9);
      ctx.fillStyle = rgba(look.extras[i % look.extras.length]!, 0.8);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, rFleck.float(1, 2.6) * k, 0, TAU);
      ctx.fill();
    }
  }
  if (o.nevus) {
    // a flat, darker patch 1.5–3 mm across with a feathered, slightly irregular border, placed in
    // the lower 270° so the upper lid never hides it
    const a = -Math.PI / 4 + rNevus.float(0.05, 0.95) * Math.PI * 1.5;
    const rx = Math.min(rNevus.float(0.85, 1.3) * mm, span * 0.34);
    const ry = rx * rNevus.float(0.68, 0.86);
    const [nx, ny] = at(a, pr + span * 0.58);
    const col: RGB = look.dark ? [24, 13, 8] : [60, 36, 22];
    const blob = (s: number): [number, number][] => {
      const r2 = createRng((o.seed ^ 0x4e45) >>> 0);
      const pts: [number, number][] = [];
      for (let i = 0; i < 14; i++) {
        const q = (i / 14) * TAU;
        const j = 1 + r2.float(-0.2, 0.2);
        const lx = Math.cos(q) * rx * j * s;
        const ly = Math.sin(q) * ry * j * s;
        pts.push([nx + lx * Math.cos(a) - ly * Math.sin(a), ny + lx * Math.sin(a) + ly * Math.cos(a)]);
      }
      return pts;
    };
    for (const [s, al] of [[1.22, 0.22], [1.1, 0.32], [1, 0.86]] as const) {
      ctx.beginPath();
      smoothClosedPath(ctx, blob(s));
      ctx.fillStyle = rgba(col, al);
      ctx.fill();
    }
    // the stroma pattern still shows faintly through it
    ctx.save();
    ctx.beginPath();
    smoothClosedPath(ctx, blob(1));
    ctx.clip();
    for (let i = 0; i < 9; i++) {
      const aa = a + rNevus.float(-0.5, 0.5) * (rx / (pr + span * 0.58));
      fibre(rNevus, aa, pr + span * 0.25, pr + span * 0.9, 0.05 * mm, look.dark ? look.fibreLight : shade(col, 1.5), 0.2);
    }
    ctx.restore();
  }

  // 8 · limbal darkening: the dark ring is in the iris periphery, soft, 0.4–0.8 mm
  const lg = ctx.createRadialGradient(cx, cy, R - 0.85 * mm, cx, cy, R);
  lg.addColorStop(0, rgba(look.limbal, 0));
  lg.addColorStop(0.55, rgba(look.limbal, 0.32));
  lg.addColorStop(1, rgba(look.limbal, 0.6));
  ctx.fillStyle = lg;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // texture: break the vector look with noise (blotches and grain in one tile)
  noiseFill(ctx, 'mixed', cx - R, cy - R, R * 2, R * 2, Math.max(0.6, k * 0.85), 0.17);

  // 9 · pupillary margin: slight shading, new vessels, ruff
  const pz = ctx.createRadialGradient(cx, cy, pr, cx, cy, pr + span * 0.14);
  pz.addColorStop(0, rgba(look.ruff, 0.34));
  pz.addColorStop(1, rgba(look.ruff, 0));
  ctx.fillStyle = pz;
  ctx.beginPath();
  ctx.arc(cx, cy, pr + span * 0.16, 0, TAU);
  ctx.fill();

  if (o.rubeosis) {
    // fine, tortuous, branching new vessels on the iris surface, starting at the pupil margin
    const red: RGB = look.dark ? [226, 64, 58] : [190, 40, 45];
    const w = Math.max(1.1, 0.05 * mm);
    ctx.strokeStyle = rgba(red, 0.85);
    const walk = (a0: number, r0: number, n: number, width: number, depth: number) => {
      let a = a0;
      let r = r0;
      let turn = rNvi.float(-0.05, 0.05);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      const forks: [number, number, number][] = [];
      for (let j = 0; j < n; j++) {
        turn = turn * 0.6 + rNvi.float(-0.07, 0.07);
        a += turn * (pr / r + 0.4);
        r += span * rNvi.float(0.01, 0.04);
        if (r > R * 0.9) break;
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        if (depth < 2 && j > 1 && rNvi.chance(0.2)) forks.push([a, r, Math.max(3, n - j)]);
      }
      ctx.stroke();
      for (const [fa, fr, fn] of forks) walk(fa + (rNvi.chance(0.5) ? 0.04 : -0.04), fr, fn, Math.max(0.9, width * 0.8), depth + 1);
    };
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU + rNvi.float(-0.08, 0.08);
      walk(a, pr * 1.01, rNvi.chance(0.25) ? rNvi.int(10, 17) : rNvi.int(4, 9), w, 0);
    }
    // tufts at the margin
    ctx.fillStyle = rgba(red, 0.8);
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = rNvi.float(0, TAU);
      const [x, y] = at(a, pr + span * rNvi.float(0.01, 0.04));
      const rr = Math.max(0.9, rNvi.float(0.05, 0.1) * mm);
      ctx.moveTo(x + rr, y);
      ctx.arc(x, y, rr, 0, TAU);
    }
    ctx.fill();
  }

  // pupillary ruff: a thin dark band following the pupil margin, finely crenellated
  const shape = o.pupilShape ?? 'round';
  const ruffW = Math.max(1.1, rRuff.float(0.11, 0.16) * mm);
  const NR = 112;
  const radii = pupilRadii(pr, shape, o.seed, NR);
  const rpts: [number, number][] = [];
  for (let i = 0; i < NR; i++) {
    const a = (i / NR) * TAU;
    const bump = (i % 2 === 0 ? 1 : 0.76) + rRuff.float(-0.08, 0.08);
    rpts.push(at(a, radii[i]! + ruffW * bump));
  }
  ctx.beginPath();
  smoothClosedPath(ctx, rpts);
  ctx.fillStyle = rgba(look.ruff, 0.95);
  ctx.fill();

  // 10 · pupil
  ctx.beginPath();
  pupilPath(ctx, cx, cy, pr, shape, o.seed);
  const pg = ctx.createRadialGradient(cx, cy - pr * 0.2, 0, cx, cy, pr);
  pg.addColorStop(0, '#07080c');
  pg.addColorStop(0.8, '#040406');
  pg.addColorStop(1, '#0b0705');
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.restore();
}

// ── texture cache ─────────────────────────────────────────────────────────────
interface CacheEntry { canvas: HTMLCanvasElement | OffscreenCanvas; key: string }
const cache: CacheEntry[] = [];
const CACHE_MAX = 36;

/** Effective device-pixel scale of the current transform (DPR × zoom × fore-shortening), bucketed. */
export function transformScale(ctx: CanvasRenderingContext2D): number {
  let k = 1;
  try {
    const m = ctx.getTransform?.();
    if (m) k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  } catch {
    k = 1;
  }
  if (!Number.isFinite(k) || k <= 0) k = 1;
  // buckets of 0.25 keep the cache small while staying crisp
  return Math.max(1, Math.min(6, Math.ceil(k * 4 - 0.15) / 4));
}

const MAX_TEX = 2048;

/**
 * Cached iris texture painted at device resolution. `scale` is the device
 * pixels per CSS pixel the texture will be drawn at (see transformScale);
 * the texture is (2R+2)·k px square and must be drawn back into a
 * (2R+2)-unit square — use drawIrisTexture(). `pupilR` is bucketed to ~0.5px.
 */
export function irisTexture(R: number, pupilR: number, o: IrisPaintOptions, scale = 1): HTMLCanvasElement | OffscreenCanvas | null {
  const Rq = Math.max(4, Math.round(R));
  const k = Math.max(1, Math.min(scale, MAX_TEX / (Rq * 2 + 2)));
  const kq = Math.round(k * 4) / 4;
  const pq = Math.round(pupilR * 2) / 2;
  const key = [Rq, kq, pq, o.color, o.seed, o.pupilShape ?? 'round', o.rubeosis ? 1 : 0, o.nevus ? 1 : 0, (o.palette ?? []).join(','), o.exotic ?? 0].join('|');
  const hit = cache.findIndex((c) => c.key === key);
  if (hit >= 0) {
    const [e] = cache.splice(hit, 1);
    cache.push(e!);
    return e!.canvas;
  }
  const RK = Rq * kq;
  const size = Math.ceil(RK * 2 + 2 * kq);
  const off = makeCanvas(size, size);
  if (!off) return null;
  paintIris(off.ctx, RK + kq, RK + kq, RK, pq * (RK / R), o);
  cache.push({ canvas: off.canvas, key });
  if (cache.length > CACHE_MAX) cache.shift();
  return off.canvas;
}

/**
 * Draw a crisp cached iris centred at (cx,cy) with outer radius R in the
 * current coordinate system, building the texture at the device scale.
 * Returns false when no texture could be made (caller paints directly).
 */
export function drawIrisTexture(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, pupilR: number, o: IrisPaintOptions): boolean {
  const tex = irisTexture(R, pupilR, o, transformScale(ctx));
  if (!tex) return false;
  const Rq = Math.max(4, Math.round(R));
  const half = (Rq + 1) * (R / Rq);
  const prev = ctx.imageSmoothingQuality;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tex as CanvasImageSource, cx - half, cy - half, half * 2, half * 2);
  ctx.imageSmoothingQuality = prev;
  return true;
}
