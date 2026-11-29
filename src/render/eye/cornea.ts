/**
 * Everything on or behind the cornea, drawn in the cornea's local frame
 * (origin = corneal centre, units = px, already foreshortened by the caller):
 * lens opacities seen through the pupil, AC levels (hypopyon / hyphaema),
 * corneal opacities, and fluorescein staining under cobalt blue.
 *
 * Paint only: every lesion sits where `features.ts` puts it, under every light.
 * Soft edges come from stacked translucent fills or one shadowBlur per fill, never ctx.filter.
 */
import { createRng } from '@core';
import { mix, rgba, smoothClosedPath, type RGB } from './color';
import { coneSpot, dendriteBranches, kpDots, lesionSpot, pannusVessels, stainGeometry, type Pt } from './features';
import { nasalSign } from './geometry';
import { pupilPath } from './iris';
import type { EyeState } from './types';

const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Fluorescein under cobalt: yellow-green core and its green bloom. */
const FLUO_CORE: RGB = [200, 255, 106];
const FLUO_GLOW: RGB = [124, 252, 0];

/** Lens findings visible through the pupil. */
export function drawLensInPupil(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number, pupilR: number, bright: number): void {
  if (s.lensType === 'none' && !s.iol) return;
  const o = clamp01(s.lensOpacity);
  ctx.save();
  ctx.beginPath();
  pupilPath(ctx, 0, 0, pupilR, s.pupilShape ?? 'round', s.irisSeed);
  ctx.clip();
  const rng = createRng(s.irisSeed ^ 0x1e45);
  if (s.lensType === 'nuclear') {
    // early nuclear sclerosis is a grey-green opalescence; it yellows, then browns (brunescence)
    const k = Math.min(1, o * 1.35);
    const c0 = mix([178, 184, 158], [200, 150, 70], k);
    const c1 = mix([150, 158, 136], [160, 106, 46], k);
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, pupilR * 1.05);
    gr.addColorStop(0, rgba(c0, (0.3 + o * 0.52) * bright));
    gr.addColorStop(0.6, rgba(c1, (0.22 + o * 0.45) * bright));
    gr.addColorStop(1, rgba(mix(c1, [70, 50, 30], 0.4), 0.18 * o * bright));
    ctx.fillStyle = gr;
    ctx.fillRect(-pupilR, -pupilR, pupilR * 2, pupilR * 2);
    // a soft opalescent sheen off the dense nucleus
    const sh = ctx.createRadialGradient(-pupilR * 0.25, -pupilR * 0.3, 0, -pupilR * 0.25, -pupilR * 0.3, pupilR * 0.7);
    sh.addColorStop(0, rgba([235, 232, 210], 0.1 * o * bright));
    sh.addColorStop(1, rgba([235, 232, 210], 0));
    ctx.fillStyle = sh;
    ctx.fillRect(-pupilR, -pupilR, pupilR * 2, pupilR * 2);
  } else if (s.lensType === 'cortical') {
    drawCorticalSpokes(ctx, s, pxmm, o, bright, rng);
  } else if (s.lensType === 'psc') {
    // granular "breadcrumb" plaque at the posterior pole: subtle in direct light
    const r = pxmm * (0.9 + o * 0.9);
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    gr.addColorStop(0, rgba([212, 208, 186], (0.26 + o * 0.3) * bright));
    gr.addColorStop(0.7, rgba([212, 208, 186], (0.12 + o * 0.12) * bright));
    gr.addColorStop(1, rgba([212, 208, 186], 0));
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 56; i++) {
      const a = rng.float(0, TAU);
      const d = Math.sqrt(rng.next()) * r * 0.9;
      const tint: RGB = i % 5 === 0 ? [214, 230, 206] : i % 7 === 0 ? [236, 214, 180] : [238, 234, 218];
      ctx.fillStyle = rgba(tint, rng.float(0.18, 0.55) * bright);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d, pxmm * rng.float(0.025, 0.06), 0, TAU);
      ctx.fill();
    }
  }
  if (s.iol) drawIol(ctx, s, pxmm, bright);
  ctx.restore();
}

/**
 * Cortical cataract: feathery grey-white spokes from the lens equator pointing at the centre,
 * irregular in width and length, clustered inferonasally (where they usually start).
 */
function drawCorticalSpokes(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number, o: number, bright: number, rng: ReturnType<typeof createRng>): void {
  const R = 4.4 * pxmm;
  const infNasal = Math.atan2(1, nasalSign(s.eye));
  const n = 8 + Math.round(o * 10);
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = rng.chance(0.62) ? infNasal + rng.float(-0.95, 0.95) : rng.float(0, TAU);
    const tip = R * rng.float(Math.max(0.15, 0.5 - o * 0.3), 0.75);
    const w = rng.float(0.07, 0.26) * (0.8 + o * 0.4);
    const ta = a + rng.float(-0.06, 0.06);
    // the wedge: a soft translucent veil, densest at the equator
    ctx.beginPath();
    ctx.moveTo(Math.cos(a - w) * R, Math.sin(a - w) * R);
    ctx.quadraticCurveTo(Math.cos(a - w * 0.35) * (R + tip) * 0.5, Math.sin(a - w * 0.35) * (R + tip) * 0.5, Math.cos(ta) * tip, Math.sin(ta) * tip);
    ctx.quadraticCurveTo(Math.cos(a + w * 0.35) * (R + tip) * 0.5, Math.sin(a + w * 0.35) * (R + tip) * 0.5, Math.cos(a + w) * R, Math.sin(a + w) * R);
    ctx.closePath();
    const gr = ctx.createRadialGradient(0, 0, tip, 0, 0, R);
    gr.addColorStop(0, rgba([228, 228, 222], 0));
    gr.addColorStop(0.25, rgba([230, 230, 224], (0.25 + o * 0.3) * bright));
    gr.addColorStop(1, rgba([238, 238, 232], (0.36 + o * 0.4) * bright));
    ctx.fillStyle = gr;
    ctx.fill();
    // feathered strands inside the spoke, of uneven length
    const strands = 2 + rng.int(0, 3);
    for (let k = 0; k < strands; k++) {
      const sa = a + w * rng.float(-0.7, 0.7);
      const end = tip + (R - tip) * rng.float(0, 0.45);
      const bend = rng.float(-0.05, 0.05);
      ctx.strokeStyle = rgba([244, 244, 238], rng.float(0.25, 0.5) * (0.7 + o * 0.5) * bright);
      ctx.lineWidth = Math.max(0.5, pxmm * rng.float(0.03, 0.08));
      ctx.beginPath();
      ctx.moveTo(Math.cos(sa) * R, Math.sin(sa) * R);
      ctx.quadraticCurveTo(Math.cos(sa + bend) * (R + end) * 0.5, Math.sin(sa + bend) * (R + end) * 0.5, Math.cos(sa + bend * 1.6) * end, Math.sin(sa + bend * 1.6) * end);
      ctx.stroke();
    }
  }
  // background greyish cortex
  ctx.fillStyle = rgba([182, 182, 176], 0.07 * o * bright);
  ctx.fillRect(-R, -R, R * 2, R * 2);
}

/** Pseudophakia: the optic edge, a capsulorhexis margin with faint capsular haze, and the IOL's extra Purkinje reflexes. */
function drawIol(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number, bright: number): void {
  const rng = createRng(s.irisSeed ^ 0x101);
  const opticR = pxmm * 3;
  // anterior capsule beyond the rhexis is faintly fibrosed
  const rhexR = pxmm * 2.55;
  const rim: Pt[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU;
    const r = rhexR * (1 + rng.float(-0.04, 0.04));
    rim.push([Math.cos(a) * r + pxmm * 0.1, Math.sin(a) * r]);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(-pxmm * 5, -pxmm * 5, pxmm * 10, pxmm * 10);
  smoothClosedPath(ctx, rim);
  ctx.fillStyle = rgba([222, 224, 226], 0.07 * bright);
  ctx.fill('evenodd');
  ctx.restore();
  ctx.strokeStyle = rgba([228, 230, 232], 0.22 * bright);
  ctx.lineWidth = Math.max(0.6, pxmm * 0.06);
  ctx.beginPath();
  smoothClosedPath(ctx, rim);
  ctx.stroke();
  // optic edge: a fine ring, catching the light along one side
  ctx.strokeStyle = rgba([200, 220, 245], 0.28 * bright);
  ctx.lineWidth = Math.max(0.7, pxmm * 0.05);
  ctx.beginPath();
  ctx.arc(pxmm * 0.15, 0, opticR, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba([240, 246, 255], 0.35 * bright);
  ctx.lineWidth = Math.max(0.7, pxmm * 0.07);
  ctx.beginPath();
  ctx.arc(pxmm * 0.15, 0, opticR, Math.PI * 1.05, Math.PI * 1.45);
  ctx.stroke();
  // Purkinje III / IV off the IOL surfaces (lit views only)
  if (bright >= 0.7) {
    for (const [x, y, r, a] of [[-1.0, -1.15, 0.2, 0.42], [0.75, 0.85, 0.1, 0.7]] as const) {
      const g = ctx.createRadialGradient(x * pxmm, y * pxmm, 0, x * pxmm, y * pxmm, r * pxmm * 2);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(0.45, `rgba(255,255,255,${a * 0.5})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x * pxmm, y * pxmm, r * pxmm * 2, 0, TAU);
      ctx.fill();
    }
  }
}

/** Opacities and findings on the cornea + AC, white light. */
export function drawCornealFindings(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number, R: number): void {
  // AC levels settle by gravity — draw first (they are behind the cornea)
  if ((s.hyphema ?? 0) > 0) drawHyphaema(ctx, s.hyphema!, pxmm, R);
  if ((s.hypopyon ?? 0) > 0) drawHypopyon(ctx, s.hypopyon!, pxmm, R);

  if (s.pannus) drawPannus(ctx, s, pxmm, R);
  if (s.arcus) drawArcus(ctx, R);
  if (s.fleischerRing) drawFleischer(ctx, s, pxmm);

  if (s.keraticPrecipitates) {
    // grey-white endothelial dots, larger and more confluent low in Arlt's triangle, soft-edged
    for (const d of kpDots(s.irisSeed)) {
      const x = d.x * pxmm;
      const y = d.y * pxmm;
      const r = d.r * pxmm * 1.45;
      const a = 0.45 + Math.min(0.25, d.r * 1.2);
      const gr = ctx.createRadialGradient(x - r * 0.15, y - r * 0.15, 0, x, y, r);
      gr.addColorStop(0, `rgba(232,232,222,${a})`);
      gr.addColorStop(0.55, `rgba(222,222,212,${a * 0.7})`);
      gr.addColorStop(1, 'rgba(222,222,212,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  }

  if (s.ulcer && s.ulcer !== 'none') drawStromalOpacity(ctx, s, s.ulcer, pxmm);
  if (s.dendrite) drawDendriteWhite(ctx, s, pxmm);

  if (s.abrasion) {
    // white light: irregular edge of the epithelial defect catches the light
    const geo = stainGeometry('linear-abrasion', s.irisSeed);
    for (const b of geo.blobs) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = Math.max(0.7, pxmm * 0.05);
      ctx.beginPath();
      smoothClosedPath(ctx, b.pts.map(([x, y]) => [x * pxmm, y * pxmm] as Pt));
      ctx.stroke();
    }
  }

  if (s.foreignBody || s.rustRing) drawForeignBody(ctx, s, pxmm);

  if (s.cornealHaze > 0) {
    // stromal / epithelial oedema: ground-glass veil, maximal centrally
    const hz = Math.min(1, s.cornealHaze);
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, `rgba(205,215,222,${0.55 * hz})`);
    gr.addColorStop(0.8, `rgba(200,210,220,${0.42 * hz})`);
    gr.addColorStop(1, `rgba(200,210,220,${0.15 * hz})`);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fill();
    // epithelial microcysts: a fine bedewing stipple
    const rng = createRng(s.irisSeed ^ 0xed);
    const n = Math.round(320 * hz);
    for (let i = 0; i < n; i++) {
      const a = rng.float(0, TAU);
      const d = Math.sqrt(rng.next()) * R * 0.95;
      const sz = Math.max(0.6, pxmm * rng.float(0.025, 0.045));
      ctx.fillStyle = `rgba(255,255,255,${(rng.float(0.08, 0.2) * hz).toFixed(3)})`;
      ctx.fillRect(Math.cos(a) * d - sz / 2, Math.sin(a) * d - sz / 2, sz, sz);
    }
  }
}

/** Fresh hyphaema: dark red layered blood, denser toward the bottom, a faint red-cell haze above the level. */
function drawHyphaema(ctx: CanvasRenderingContext2D, frac: number, pxmm: number, R: number): void {
  const h = Math.min(0.95, frac) * R * 2;
  const y0 = R - h;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.985, 0, TAU);
  ctx.clip();
  const hz = ctx.createLinearGradient(0, y0 - pxmm * 0.9, 0, y0);
  hz.addColorStop(0, 'rgba(120,30,32,0)');
  hz.addColorStop(1, 'rgba(120,30,32,0.22)');
  ctx.fillStyle = hz;
  ctx.fillRect(-R, y0 - pxmm * 0.9, R * 2, pxmm * 0.9);
  const gr = ctx.createLinearGradient(0, y0, 0, R);
  gr.addColorStop(0, 'rgba(122,26,30,0.84)');
  gr.addColorStop(0.35, 'rgba(104,20,24,0.93)');
  gr.addColorStop(1, 'rgba(84,14,18,0.98)');
  ctx.fillStyle = gr;
  ctx.fillRect(-R, y0, R * 2, h + 2);
  // the flat fluid level: a thin, slightly lighter surface line
  ctx.strokeStyle = 'rgba(150,50,48,0.5)';
  ctx.lineWidth = Math.max(0.8, pxmm * 0.06);
  ctx.beginPath();
  ctx.moveTo(-R, y0);
  ctx.lineTo(R, y0);
  ctx.stroke();
  ctx.restore();
}

/** Hypopyon: ivory layered pus with a flat level, its top 0.3 mm translucent. */
function drawHypopyon(ctx: CanvasRenderingContext2D, frac: number, pxmm: number, R: number): void {
  const h = Math.min(0.95, frac) * R * 2;
  const y0 = R - h;
  const t = Math.min(0.6, (pxmm * 0.3) / h);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.985, 0, TAU);
  ctx.clip();
  const gr = ctx.createLinearGradient(0, y0, 0, R);
  gr.addColorStop(0, 'rgba(239,230,204,0.38)');
  gr.addColorStop(t, 'rgba(239,230,204,0.86)');
  gr.addColorStop(1, 'rgba(230,218,186,0.95)');
  ctx.fillStyle = gr;
  ctx.fillRect(-R, y0, R * 2, h + 2);
  ctx.strokeStyle = 'rgba(250,246,232,0.35)';
  ctx.lineWidth = Math.max(0.6, pxmm * 0.05);
  ctx.beginPath();
  ctx.moveTo(-R, y0);
  ctx.lineTo(R, y0);
  ctx.stroke();
  ctx.restore();
}

/** Superior pannus: grey peripheral haze plus fine vessels crossing the upper limbus onto the cornea. */
function drawPannus(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number, R: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.clip();
  // a crescent of fibrovascular haze, densest at 12 o'clock just inside the limbus
  const hz = ctx.createRadialGradient(0, -R * 1.35, R * 0.35, 0, -R * 1.35, R * 1.08);
  hz.addColorStop(0, 'rgba(214,216,216,0.46)');
  hz.addColorStop(0.45, 'rgba(214,216,216,0.22)');
  hz.addColorStop(1, 'rgba(212,214,214,0)');
  ctx.fillStyle = hz;
  ctx.fillRect(-R, -R, R * 2, R * 1.2);
  ctx.restore();
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const k = R / 5.75; // vessel geometry is in mm of a 5.75 mm cornea
  for (const v of pannusVessels(s.irisSeed)) {
    const pts = v.pts.map(([x, y]) => [x * k, y * k] as Pt);
    // the whole vessel fine and faint, its limbal (outer) part fuller: a taper in two strokes
    ctx.strokeStyle = 'rgba(178,36,44,0.72)';
    ctx.lineWidth = Math.max(0.7, v.width * pxmm * 0.75);
    strokePx(ctx, pts);
    ctx.strokeStyle = 'rgba(168,30,40,0.75)';
    ctx.lineWidth = Math.max(0.9, v.width * pxmm * 1.3);
    strokePx(ctx, pts.slice(0, Math.max(2, Math.ceil(pts.length * 0.55))));
  }
  ctx.restore();
}

/** Arcus: grey-white band, sharp outer edge, clear lucid interval to the limbus, diffuse inner edge; wider at 12 and 6. */
function drawArcus(ctx: CanvasRenderingContext2D, R: number): void {
  const N = 36;
  const outer = R * 0.93;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU;
    const a1 = ((i + 1) / N) * TAU + 0.004;
    const v = Math.abs(Math.sin((a0 + a1) / 2));
    const inner = R * (0.86 - 0.075 * v);
    const a = 0.4 + 0.2 * v;
    const gr = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
    gr.addColorStop(0, 'rgba(226,228,230,0)');
    gr.addColorStop(0.6, `rgba(226,228,230,${(a * 0.85).toFixed(3)})`);
    gr.addColorStop(0.95, `rgba(228,230,232,${a.toFixed(3)})`);
    gr.addColorStop(1, 'rgba(228,230,232,0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(0, 0, outer, a0, a1);
    ctx.arc(0, 0, inner, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }
}

/** Fleischer ring: a fine brown iron line round the cone base, densest inferiorly, often broken above. */
function drawFleischer(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number): void {
  const c = coneSpot(s.irisSeed, nasalSign(s.eye));
  const x = c.x * pxmm;
  const y = c.y * pxmm;
  const r = 2.3 * pxmm;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(150,98,44,0.42)';
  ctx.lineWidth = Math.max(0.8, pxmm * 0.2);
  ctx.beginPath();
  ctx.arc(x, y, r, Math.PI * 0.02, Math.PI * 0.98);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,98,44,0.2)';
  ctx.lineWidth = Math.max(0.7, pxmm * 0.14);
  for (let k = 0; k < 5; k++) {
    const a0 = Math.PI * (1.04 + k * 0.19);
    ctx.beginPath();
    ctx.arc(x, y, r, a0, a0 + Math.PI * 0.12);
    ctx.stroke();
  }
  ctx.restore();
}

/** Ulcer (dense creamy infiltrate with a grey oedema halo) or infiltrate (small grey-white spot, epithelium intact). */
function drawStromalOpacity(ctx: CanvasRenderingContext2D, s: EyeState, kind: 'ulcer' | 'infiltrate', pxmm: number): void {
  const sp = lesionSpot(s.irisSeed, kind);
  const x = sp.x * pxmm;
  const y = sp.y * pxmm;
  const r = sp.r * pxmm;
  const ulcer = kind === 'ulcer';
  const rng = createRng(s.irisSeed ^ 0x77);
  // grey stromal oedema round the infiltrate
  const hr = r * (ulcer ? 1.6 : 1.4);
  const halo = ctx.createRadialGradient(x, y, r * 0.6, x, y, hr);
  halo.addColorStop(0, `rgba(204,208,212,${ulcer ? 0.32 : 0.18})`);
  halo.addColorStop(1, 'rgba(204,208,212,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, hr, 0, TAU);
  ctx.fill();
  // irregular outline, feathered by three stacked fills
  const n = 20;
  const base: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const k = 1 + rng.float(-0.2, 0.2);
    base.push([Math.cos(a) * r * k, Math.sin(a) * r * k]);
  }
  const col: RGB = ulcer ? [239, 231, 200] : [226, 228, 224];
  const m = ulcer ? 1 : 0.72;
  for (const [sc, a] of [[1.45, 0.1], [1.25, 0.2], [1.1, 0.32], [0.95, 0.58]] as const) {
    ctx.beginPath();
    smoothClosedPath(ctx, base.map(([px, py]) => [x + px * sc, y + py * sc] as Pt));
    ctx.fillStyle = rgba(col, a * m);
    ctx.fill();
  }
  // denser centre
  const core = ctx.createRadialGradient(x, y, 0, x, y, r * 0.8);
  core.addColorStop(0, rgba(ulcer ? [246, 240, 214] : [236, 238, 234], 0.75 * m));
  core.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.8, 0, TAU);
  ctx.fill();
  if (ulcer) {
    // the overlying epithelial defect: a dull, slightly excavated bed — a faint shadowed lower rim
    ctx.strokeStyle = 'rgba(150,140,120,0.22)';
    ctx.lineWidth = Math.max(0.8, pxmm * 0.08);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = Math.max(0.6, pxmm * 0.05);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, Math.PI * 1.15, Math.PI * 1.7);
    ctx.stroke();
  }
}

/**
 * White light. HSV dendrite: a subtle grey, fine branching line with small terminal bulbs and broken glints.
 * Pseudodendrite: a coarser raised grey-white plaque that tapers at its ends — no bulbs.
 */
function drawDendriteWhite(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number): void {
  const branches = dendriteBranches(s.irisSeed);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (s.pseudodendrite) {
    for (const b of branches) {
      const pts = b.pts.map(([x, y]) => [x * pxmm, y * pxmm] as Pt);
      const body = pts.slice(0, -1);
      const end = pts.slice(-2);
      const off = (p: Pt[], dx: number, dy: number) => p.map(([x, y]) => [x + dx * pxmm, y + dy * pxmm] as Pt);
      // raised: a faint shadow below, the plaque, a highlight along its top
      ctx.strokeStyle = 'rgba(90,92,98,0.16)';
      ctx.lineWidth = pxmm * 0.2;
      strokePx(ctx, off(body, 0.04, 0.06));
      ctx.strokeStyle = 'rgba(222,224,220,0.55)';
      ctx.lineWidth = pxmm * 0.18;
      strokePx(ctx, body);
      ctx.lineWidth = pxmm * 0.07;
      strokePx(ctx, end);
      ctx.strokeStyle = 'rgba(255,255,255,0.38)';
      ctx.lineWidth = pxmm * 0.05;
      strokePx(ctx, off(body, -0.03, -0.05));
    }
  } else {
    const dash = [pxmm * 0.22, pxmm * 0.38];
    for (const b of branches) {
      const pts = b.pts.map(([x, y]) => [x * pxmm, y * pxmm] as Pt);
      ctx.strokeStyle = 'rgba(200,205,210,0.45)';
      ctx.lineWidth = pxmm * 0.13;
      strokePx(ctx, pts);
      ctx.setLineDash?.(dash);
      ctx.strokeStyle = 'rgba(255,255,255,0.26)';
      ctx.lineWidth = pxmm * 0.05;
      strokePx(ctx, pts);
      ctx.setLineDash?.([]);
      if (b.bulb) {
        const e = pts[pts.length - 1]!;
        ctx.fillStyle = 'rgba(206,211,216,0.45)';
        ctx.beginPath();
        ctx.arc(e[0], e[1], pxmm * 0.13, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/** Metallic foreign body (dark speck) and/or rust ring (mottled brown-orange halo; alone = residual ring). */
function drawForeignBody(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number): void {
  const sp = lesionSpot(s.irisSeed, 'fb');
  const x = sp.x * pxmm;
  const y = sp.y * pxmm;
  const rng = createRng(s.irisSeed ^ 0xfb7);
  const rr = pxmm * (s.rustRing ? 0.75 : 0.42);
  if (s.rustRing) {
    const ring = ctx.createRadialGradient(x, y, 0, x, y, rr);
    ring.addColorStop(0, 'rgba(128,70,32,0.72)');
    ring.addColorStop(0.45, 'rgba(150,85,40,0.66)');
    ring.addColorStop(0.8, 'rgba(150,85,40,0.26)');
    ring.addColorStop(1, 'rgba(150,85,40,0)');
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, TAU);
    ctx.fill();
    // mottled, uneven iron staining toward the edge
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + rng.float(-0.2, 0.2);
      const d = rr * rng.float(0.45, 0.92);
      ctx.fillStyle = `rgba(${rng.chance(0.5) ? '138,76,34' : '160,98,46'},${rng.float(0.15, 0.42).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, pxmm * rng.float(0.07, 0.16), 0, TAU);
      ctx.fill();
    }
    if (!s.foreignBody) {
      // the particle has gone: a small paler crater where it sat
      ctx.fillStyle = 'rgba(206,192,172,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.8, pxmm * 0.12), 0, TAU);
      ctx.fill();
    }
  } else {
    // a fresh particle: only a faint brownish tinge round it
    const t = ctx.createRadialGradient(x, y, 0, x, y, rr);
    t.addColorStop(0, 'rgba(150,90,45,0.32)');
    t.addColorStop(1, 'rgba(150,90,45,0)');
    ctx.fillStyle = t;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, TAU);
    ctx.fill();
  }
  // faint grey infiltrate halo of the reactive stroma
  const halo = ctx.createRadialGradient(x, y, rr * 0.8, x, y, rr * 2.2);
  halo.addColorStop(0, 'rgba(228,230,233,0.22)');
  halo.addColorStop(1, 'rgba(228,230,233,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, rr * 2.2, 0, TAU);
  ctx.fill();
  if (s.foreignBody) {
    const sr = Math.max(1.2, pxmm * 0.19);
    const pts: Pt[] = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const k = 1 + rng.float(-0.25, 0.2);
      pts.push([x + Math.cos(a) * sr * k, y + Math.sin(a) * sr * k]);
    }
    ctx.fillStyle = '#1c130e';
    ctx.beginPath();
    smoothClosedPath(ctx, pts);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.arc(x - pxmm * 0.06, y - pxmm * 0.06, Math.max(0.5, pxmm * 0.045), 0, TAU);
    ctx.fill();
  }
}

function strokePx(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function strokePts(ctx: CanvasRenderingContext2D, pts: Pt[], k: number): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
  ctx.stroke();
}

/**
 * Fluorescein: yellow-green under cobalt blue (call only when lighting === 'cobalt'). Painted over the
 * blue scene (source-over), so it stays yellow-green instead of adding up to cyan: a faint tear-film
 * wash, punctate dots with a soft bloom, and defects with blurred margins where dye seeps into the stroma.
 */
export function drawStain(ctx: CanvasRenderingContext2D, s: EyeState, pxmm: number, R: number, t: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.02, 0, TAU);
  ctx.clip();
  // fluorescent precorneal tear film (thins & shimmers), a little thicker inferiorly
  const sh = 0.012 * Math.sin(t * 1.3);
  const tf = ctx.createLinearGradient(0, -R, 0, R);
  tf.addColorStop(0, rgba([150, 255, 80], 0.1 + sh));
  tf.addColorStop(0.6, rgba([150, 255, 80], 0.14 + sh));
  tf.addColorStop(1, rgba([150, 255, 80], 0.2));
  ctx.fillStyle = tf;
  ctx.fillRect(-R, -R, R * 2, R * 2);

  const patterns = new Set([s.stain]);
  if (s.dendrite && s.stain === 'none') patterns.add('dendritic');
  if (s.abrasion && s.stain === 'none') patterns.add('linear-abrasion');
  if (s.ulcer === 'ulcer' && s.stain === 'none') patterns.add('round-ulcer');
  if (s.punctateKeratitis && s.stain === 'none') patterns.add('diffuse-punctate');
  if (s.foreignBody && s.stain === 'none') patterns.add('focal');
  const pseudo = !!s.pseudodendrite;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of patterns) {
    const geo = stainGeometry(p, s.irisSeed);
    if (geo.dots.length) {
      // one path per layer: the bloom, then the bright cores
      for (const [k, a] of [[2.8, 0.08], [1.8, 0.14]] as const) {
        ctx.beginPath();
        for (const d of geo.dots) {
          const x = d.x * pxmm;
          const y = d.y * pxmm;
          const r = Math.max(1.4, d.r * pxmm * k);
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, TAU);
        }
        ctx.fillStyle = rgba(FLUO_GLOW, a);
        ctx.fill();
      }
      ctx.beginPath();
      for (const d of geo.dots) {
        const x = d.x * pxmm;
        const y = d.y * pxmm;
        const r = Math.max(0.8, d.r * pxmm);
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, TAU);
      }
      ctx.fillStyle = rgba(FLUO_CORE, 0.92);
      ctx.fill();
    }
    // a pseudodendrite stains poorly and patchily, with no terminal bulbs
    const weak = p === 'dendritic' && pseudo;
    for (const l of geo.lines) {
      ctx.setLineDash?.(weak ? [pxmm * 0.45, pxmm * 0.35] : []);
      ctx.strokeStyle = rgba(FLUO_GLOW, weak ? 0.08 : 0.12);
      ctx.lineWidth = Math.max(3, l.width * pxmm * (weak ? 2.2 : 4.2));
      strokePts(ctx, l.pts, pxmm);
      ctx.strokeStyle = rgba(FLUO_GLOW, weak ? 0.1 : 0.2);
      ctx.lineWidth = Math.max(2, l.width * pxmm * (weak ? 1.4 : 2.4));
      strokePts(ctx, l.pts, pxmm);
      ctx.strokeStyle = rgba(FLUO_CORE, weak ? 0.38 : 0.95);
      ctx.lineWidth = Math.max(1, l.width * pxmm * (weak ? 0.55 : 1));
      strokePts(ctx, l.pts, pxmm);
    }
    ctx.setLineDash?.([]);
    if (p === 'dendritic' && !pseudo) {
      for (const b of dendriteBranches(s.irisSeed)) {
        if (!b.bulb) continue;
        const e = b.pts[b.pts.length - 1]!;
        ctx.fillStyle = rgba(FLUO_GLOW, 0.3);
        ctx.beginPath();
        ctx.arc(e[0] * pxmm, e[1] * pxmm, pxmm * 0.36, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba(FLUO_CORE, 0.95);
        ctx.beginPath();
        ctx.arc(e[0] * pxmm, e[1] * pxmm, pxmm * 0.22, 0, TAU);
        ctx.fill();
      }
    }
    for (const b of geo.blobs) {
      const pts = b.pts.map(([x, y]) => [x * pxmm, y * pxmm] as Pt);
      const ulcer = b.soft > 0.3;
      // dye seeping into the stroma blurs the margin: one blurred fill
      ctx.save();
      ctx.shadowColor = rgba(FLUO_GLOW, 0.9);
      ctx.shadowBlur = pxmm * (ulcer ? 0.6 : 0.45);
      ctx.beginPath();
      smoothClosedPath(ctx, pts);
      ctx.fillStyle = rgba(FLUO_GLOW, 0.45);
      ctx.fill();
      ctx.restore();
      // the bright bed sits a little inside the blurred margin
      const c0 = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
      const inset = pts.map(([x, y]) => [c0[0] + (x - c0[0]) * 0.9, c0[1] + (y - c0[1]) * 0.9] as Pt);
      ctx.beginPath();
      smoothClosedPath(ctx, inset);
      ctx.fillStyle = rgba(FLUO_CORE, ulcer ? 0.85 : 0.72);
      ctx.fill();
      if (!ulcer) {
        // dye pools at the raised epithelial edge: the margin is the brightest part
        ctx.beginPath();
        smoothClosedPath(ctx, pts);
        ctx.strokeStyle = rgba([228, 255, 168], 0.32);
        ctx.lineWidth = Math.max(1, pxmm * 0.12);
        ctx.stroke();
      } else {
        // the ulcer bed glows brighter than the film, and the dye diffuses into the surrounding stroma
        const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
        const gr = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], pxmm * 2.4);
        gr.addColorStop(0, rgba(FLUO_GLOW, 0.3));
        gr.addColorStop(1, rgba(FLUO_GLOW, 0));
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(c[0], c[1], pxmm * 2.4, 0, TAU);
        ctx.fill();
      }
    }
  }
  if (s.foreignBody) {
    // the embedded particle itself does not fluoresce: a dark speck inside the green ring
    const sp = lesionSpot(s.irisSeed, 'fb');
    ctx.fillStyle = '#120c08';
    ctx.beginPath();
    ctx.arc(sp.x * pxmm, sp.y * pxmm, Math.max(1.2, pxmm * 0.18), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
