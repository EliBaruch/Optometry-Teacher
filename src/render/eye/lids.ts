/**
 * Periocular skin, lid margins, lashes and the shadows / tear meniscus the lids throw onto the
 * globe. The skin (texture, pores, wrinkles, crease, oedema) is static and painted once into a
 * cached layer; margins, lashes, shadows and the meniscus follow the lids every frame and are kept
 * to a handful of batched paths.
 */
import { createRng, type Rng } from '@core';
import { hexToRgb, mix, noiseFill, rgba, shade, smoothClosedPath, smoothOpenPath, softPaint, softStroke, type RGB } from './color';
import { eyeGeometry, type EyeGeometry } from './geometry';
import { drawChemosisFold } from './globe';
import { drawLayer, type Rect } from './layers';
import type { EyeState } from './types';

const TAU = Math.PI * 2;
type Pt = [number, number];

// ── lid curves for painting ────────────────────────────────────────────────────
const curveCache = new WeakMap<EyeGeometry, { upper: Pt[]; lower: Pt[] }>();

/**
 * The lid margins as painted. The geometry's 27-point curves meet in a sharp point at the medial
 * canthus; here that end is resampled along the lids' own curve so the canthus is rounded (lacus
 * lacrimalis). Paint only: hit-testing keeps using g.upper / g.lower.
 */
export function lidCurves(g: EyeGeometry): { upper: Pt[]; lower: Pt[] } {
  const hit = curveCache.get(g);
  if (hit) return hit;
  const round = (inner: Pt, c: Pt): Pt[] =>
    [0.45, 0.72, 0.9, 0.975].map((f) => [inner[0] + (c[0] - inner[0]) * f, c[1] + (inner[1] - c[1]) * Math.pow(1 - f, 0.52)] as Pt);
  const up = g.upper;
  const lo = g.lower;
  const upper: Pt[] = [...up.slice(0, -1), ...round(up[up.length - 2]!, up[up.length - 1]!), up[up.length - 1]!];
  const lower: Pt[] = [lo[0]!, ...round(lo[1]!, lo[0]!).reverse(), ...lo.slice(1)];
  const out = { upper, lower };
  curveCache.set(g, out);
  return out;
}

export function fissurePath(ctx: CanvasRenderingContext2D, g: EyeGeometry): void {
  const { upper, lower } = lidCurves(g);
  smoothOpenPath(ctx, upper);
  smoothOpenPath(ctx, lower, false);
  ctx.closePath();
}

export function fillAll(ctx: CanvasRenderingContext2D, g: EyeGeometry): void {
  ctx.fillRect(g.cx - g.pxmm * 24, g.cy - g.pxmm * 16, g.pxmm * 48, g.pxmm * 32);
}

const offset = (pts: ReadonlyArray<readonly [number, number]>, dy: number): Pt[] => pts.map(([x, y]) => [x, y + dy] as Pt);

const lerpPt = (pts: ReadonlyArray<readonly [number, number]>, u: number): Pt => {
  const f = Math.max(0, Math.min(1, u)) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const k = f - i;
  return [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * k, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * k];
};

// ── skin ───────────────────────────────────────────────────────────────────────

/** The static skin picture for an open eye, in canvas coordinates. */
function paintSkin(c: CanvasRenderingContext2D, g: EyeGeometry, tone: RGB, swell: number, seed: number, rect: Rect): void {
  const { pxmm: u, cx, cy, nasal } = g;
  const { upper, lower } = lidCurves(g);
  const rng = createRng(((seed * 613) ^ 0x51c) >>> 0);
  const fill = () => c.fillRect(rect.x, rect.y, rect.w, rect.h);
  c.lineCap = 'round';
  c.lineJoin = 'round';

  // base tone: warm, a little deeper in the orbit round the eye
  const base = c.createRadialGradient(cx, cy - u * 2, u * 4, cx, cy, u * 22);
  base.addColorStop(0, rgba(shade(tone, 0.88)));
  base.addColorStop(0.45, rgba(tone));
  base.addColorStop(1, rgba(shade(tone, 1.05)));
  c.fillStyle = base;
  fill();
  // orbital hollow: deepest nasally under the brow
  const hollow = c.createRadialGradient(cx + nasal * u * 6, cy - u * 4, 0, cx + nasal * u * 6, cy - u * 4, u * 14);
  hollow.addColorStop(0, rgba(shade(tone, 0.55), 0.28));
  hollow.addColorStop(1, rgba(shade(tone, 0.55), 0));
  c.fillStyle = hollow;
  fill();
  // tone variation: slightly violet-brown at the medial canthus, pinker toward the lid margins
  const mc = g.medialCanthus;
  const mg = c.createRadialGradient(mc[0], mc[1], 0, mc[0], mc[1], u * 5.5);
  mg.addColorStop(0, rgba(mix(tone, [120, 78, 96], 0.6), 0.3));
  mg.addColorStop(1, rgba(mix(tone, [120, 78, 96], 0.6), 0));
  c.fillStyle = mg;
  fill();
  const span = (x: number) => 1 - Math.pow((x - cx) / (u * 17), 2);
  const crease = upper.map(([x, y]) => [x, y - u * (4.2 + swell * 1.2) * span(x)] as Pt);
  const creaseK = 1 - swell * 0.85;
  const lowFold = lower.map(([x, y]) => [x, y + u * (3.4 + swell * 1.3) * span(x)] as Pt);
  // broad, soft modelling is painted small and upscaled (cheap, and free of banding)
  softPaint(c, rect, u * 0.3, (b) => {
    b.lineCap = 'round';
    b.lineJoin = 'round';
    // pinker toward the lid margins
    const pink = mix(tone, [206, 120, 116], 0.6);
    softStroke(b, offset(lower, u * 1.2), u * 3.4, pink, 0.2, 3);
    softStroke(b, offset(upper, -u * 1.0), u * 3.0, pink, 0.16, 3);
    // brow-bone light above, a soft highlight on the convex lower lid
    softStroke(b, upper.slice(3, -3).map(([x, y]) => [x, y - u * (6.6 + swell) * span(x)] as Pt), u * 3.6, [255, 240, 230], 0.13, 3);
    softStroke(b, lower.slice(4, -4).map(([x, y]) => [x, y + u * 1.9 * span(x)] as Pt), u * 2.2, [255, 240, 230], 0.1, 3);
    // upper-lid crease: the fold above overhangs, so it reads as a shadow with a lit fold above it
    softStroke(b, offset(crease.slice(2, -2), u * 0.55), u * 2.4, shade(tone, 0.5), 0.14 * creaseK, 3);
    softStroke(b, crease.slice(3, -3), u * 1.1, shade(tone, 0.42), 0.3 * creaseK, 3);
    softStroke(b, offset(crease.slice(4, -4), -u * 1.3), u * 1.8, [255, 240, 230], 0.12 * creaseK, 3);
    // pretarsal skin: slightly glossy over the globe
    softStroke(b, offset(upper.slice(5, -5), -u * 1.9), u * 1.9, [255, 240, 230], 0.12, 3);
    // lower-lid fold where the lid meets the cheek
    softStroke(b, lowFold.slice(5, -5), u * 2.0, shade(tone, 0.58), 0.13 + swell * 0.1, 3);
    softStroke(b, offset(lowFold.slice(6, -6), u * 0.9), u * 1.4, [255, 240, 230], 0.07, 3);
  }, 1, 'source-over', 'low');
  softStroke(c, crease.slice(5, -5), u * 0.3, shade(tone, 0.34), 0.26 * creaseK, 2);

  if (swell > 0) {
    // lid oedema: puffy, smooth, tight lids with a pink-violet tint — volume, not outlines
    const sg = c.createRadialGradient(cx, cy, u * 4, cx, cy, u * 15);
    sg.addColorStop(0, rgba([196, 96, 110], 0.3 * swell));
    sg.addColorStop(0.6, rgba([196, 96, 110], 0.2 * swell));
    sg.addColorStop(1, rgba([196, 96, 110], 0));
    c.fillStyle = sg;
    fill();
    softPaint(c, rect, u * 0.9, (b) => {
      // the swollen lids bulge forward: a broad, soft light over each dome …
      for (const [ox, oy, rx, ry, al] of [[nasal * 0.8, -6.4, 15, 5.2, 0.24], [-nasal * 0.6, 8.4, 14, 3.6, 0.18]] as const) {
        b.save();
        b.translate(cx + ox * u, cy + oy * u);
        b.scale(1, ry / rx);
        const hi = b.createRadialGradient(0, 0, 0, 0, 0, u * rx);
        hi.addColorStop(0, rgba([255, 240, 232], al * swell));
        hi.addColorStop(0.5, rgba([255, 240, 232], al * 0.55 * swell));
        hi.addColorStop(1, rgba([255, 240, 232], 0));
        b.fillStyle = hi;
        b.beginPath();
        b.arc(0, 0, u * rx, 0, TAU);
        b.fill();
        b.restore();
      }
      // … and shade where each dome turns under: over the lashes, under the lower bag, and toward the brow
      b.lineCap = 'round';
      softStroke(b, offset(upper.slice(1, -1), -u * 1.0), u * 2.6, shade(tone, 0.4), 0.42 * swell, 3);
      softStroke(b, offset(lower.slice(2, -2), u * 1.5), u * 1.6, shade(tone, 0.5), 0.16 * swell, 2);
      softStroke(b, offset(lowFold.slice(2, -2), u * 1.6), u * 3.0, shade(tone, 0.42), 0.36 * swell, 3);
      softStroke(b, upper.slice(2, -2).map(([x, y]) => [x, y - u * (6.8 + swell) * span(x)] as Pt), u * 3.2, shade(tone, 0.5), 0.2 * swell, 3);
    });
    // taut skin shines
    softStroke(c, upper.slice(10, -12).map(([x, y]) => [x, y - u * 3.0 * span(x)] as Pt), u * 1.6, [255, 255, 255], 0.08 * swell, 3);
  }

  // texture: blotches, grain and pores
  noiseFill(c, 'mixed', rect.x, rect.y, rect.w, rect.h, u * 0.055, 0.1);
  const area = (rect.w * rect.h) / (u * u);
  const pores = Math.min(1500, Math.round(area * 1.5 * (1 - swell * 0.5)));
  const dark = shade(tone, 0.55);
  c.fillStyle = rgba(dark, 0.12);
  c.beginPath();
  const pr = createRng(((seed * 97) ^ 0x90e) >>> 0);
  for (let i = 0; i < pores; i++) {
    const x = rect.x + pr.next() * rect.w;
    const y = rect.y + pr.next() * rect.h;
    const r = u * (0.03 + pr.next() * 0.04);
    c.moveTo(x + r, y);
    c.arc(x, y, r, 0, TAU);
  }
  c.fill();

  // fine wrinkles: horizontal creases under the lower lid, crow's-feet laterally, a few on the upper lid
  const wr = 1 - swell * 0.8;
  const line = shade(tone, 0.5);
  const lite = mix(tone, [255, 244, 236], 0.7);
  const wrinkle = (pts: Pt[], w: number, a: number) => {
    c.lineWidth = Math.max(0.5, w);
    c.strokeStyle = rgba(line, a * wr);
    c.beginPath();
    smoothOpenPath(c, pts);
    c.stroke();
    c.strokeStyle = rgba(lite, a * 0.7 * wr);
    c.beginPath();
    smoothOpenPath(c, offset(pts, Math.max(0.6, w * 1.1)));
    c.stroke();
  };
  for (let i = 0; i < 46; i++) {
    const u0 = rng.float(0.06, 0.8);
    const len = rng.float(0.07, 0.24);
    const drop = u * rng.float(1.5, 6.2);
    const sag = rng.float(-0.25, 0.5) * u;
    const pts: Pt[] = [];
    for (let j = 0; j <= 5; j++) {
      const [x, y] = lerpPt(g.lower, u0 + (len * j) / 5);
      pts.push([x, y + drop * (0.75 + 0.25 * span(x)) + sag * Math.sin((j / 5) * Math.PI) + rng.float(-0.05, 0.05) * u]);
    }
    wrinkle(pts, u * rng.float(0.04, 0.08), rng.float(0.07, 0.14));
  }
  for (let i = 0; i < 12; i++) {
    const u0 = rng.float(0.1, 0.75);
    const len = rng.float(0.1, 0.25);
    const lift = u * rng.float(5.2, 8.5);
    const pts: Pt[] = [];
    for (let j = 0; j <= 5; j++) {
      const [x, y] = lerpPt(g.upper, u0 + (len * j) / 5);
      pts.push([x, y - lift * span(x) + rng.float(-0.05, 0.05) * u]);
    }
    wrinkle(pts, u * rng.float(0.04, 0.07), rng.float(0.05, 0.1));
  }
  const lc = g.lateralCanthus;
  for (let i = 0; i < 8; i++) {
    const a = (nasal > 0 ? Math.PI : 0) + (i / 7 - 0.45) * 1.5 * -nasal + rng.float(-0.08, 0.08);
    const r0 = u * rng.float(0.5, 1.1);
    const r1 = r0 + u * rng.float(1.4, 3.2);
    const bow = rng.float(-0.12, 0.12);
    wrinkle([
      [lc[0] + Math.cos(a) * r0, lc[1] + Math.sin(a) * r0],
      [lc[0] + Math.cos(a + bow) * (r0 + r1) / 2, lc[1] + Math.sin(a + bow) * (r0 + r1) / 2],
      [lc[0] + Math.cos(a + bow * 0.4) * r1, lc[1] + Math.sin(a + bow * 0.4) * r1],
    ], u * rng.float(0.05, 0.09), rng.float(0.08, 0.15));
  }
}

/** Periocular skin (cached layer). `w`/`h` are the canvas size the geometry was built for. */
export function drawSkin(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState, w: number, h: number): void {
  const u = g.pxmm;
  const tone: RGB = hexToRgb(s.skinTone ?? '#d3a183');
  const swell = Math.round(Math.max(0, Math.min(1, s.lidSwelling ?? 0)) * 20) / 20;
  // the skin is painted for the open eye: the crease and folds stay put while the lid margin blinks over them
  const open = s.lidAperture === 1 && !(s.lowerLidDown ?? 0) && !g.tarsus ? g : eyeGeometry(w, h, { ...s, lidAperture: 1, lowerLidDown: 0, upperLidEverted: 0 });
  // same area as fillAll (consumers rely on it), cut to the canvas
  const x0 = Math.max(0, g.cx - u * 24);
  const y0 = Math.max(0, g.cy - u * 16);
  const x1 = Math.min(w, g.cx + u * 24);
  const y1 = Math.min(h, g.cy + u * 16);
  const rect: Rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const key = ['skin', w.toFixed(1), h.toFixed(1), s.eye, tone.join(','), swell, s.irisSeed, s.hordeolum ? 1 : 0].join('|');
  drawLayer(ctx, key, rect, (c, painted) => paintSkin(c, open, tone, swell, s.irisSeed, painted));
}

// ── shadows, tear film (inside the fissure clip) ───────────────────────────────

/** Shadows the lids cast on the globe + tear meniscus (call inside the fissure clip). */
export function drawLidShadows(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState, t: number): void {
  const { pxmm: u, cx, cy } = g;
  const { upper, lower } = lidCurves(g);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // lid shadows are soft: paint them small and let the upscale blur them (no banding, no ctx.filter)
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (const [x, y] of upper) {
    bx0 = Math.min(bx0, x);
    bx1 = Math.max(bx1, x);
    by0 = Math.min(by0, y);
  }
  for (const [, y] of lower) by1 = Math.max(by1, y);
  softPaint(ctx, { x: bx0 - u, y: by0 - u, w: bx1 - bx0 + u * 2, h: by1 - by0 + u * 2 }, u * 0.14, (b) => {
    b.lineCap = 'round';
    b.lineJoin = 'round';
    // the globe curves away toward the canthi: darker and pinker there (fixed to the orbit)
    b.save();
    b.translate(cx, cy);
    b.scale(1, 0.8);
    const curve = b.createRadialGradient(0, 0, u * 9, 0, 0, u * 17);
    curve.addColorStop(0, 'rgba(184,140,132,0)');
    curve.addColorStop(0.5, 'rgba(184,140,132,0.1)');
    curve.addColorStop(1, 'rgba(160,108,102,0.36)');
    b.fillStyle = curve;
    b.fillRect(-u * 18, -u * 16, u * 36, u * 32);
    b.restore();
    // shadow band of the upper lid and lashes, about 1.8 mm deep
    b.strokeStyle = 'rgba(70,40,35,0.115)';
    for (const wid of [3.7, 2.7, 1.8, 1.0, 0.5]) {
      b.lineWidth = u * wid;
      b.beginPath();
      smoothOpenPath(b, upper);
      b.stroke();
    }
    b.strokeStyle = 'rgba(80,44,40,0.075)';
    for (const wid of [1.5, 0.8]) {
      b.lineWidth = u * wid;
      b.beginPath();
      smoothOpenPath(b, lower);
      b.stroke();
    }
    // canthal shadows
    for (const [c, r, a] of [[g.medialCanthus, 4.2, 0.22], [g.lateralCanthus, 5.0, 0.28]] as const) {
      const gr = b.createRadialGradient(c[0], c[1], 0, c[0], c[1], u * r);
      gr.addColorStop(0, `rgba(72,34,34,${a})`);
      gr.addColorStop(1, 'rgba(72,34,34,0)');
      b.fillStyle = gr;
      b.fillRect(c[0] - u * r, c[1] - u * r, u * r * 2, u * r * 2);
    }
  }, 1, 'source-over', 'low');
  // fine shadows of the lashes on the upper globe
  if (s.lidAperture > 0.2 && !g.tarsus) {
    const set = lashSet(s.irisSeed);
    ctx.fillStyle = 'rgba(40,20,20,0.1)';
    ctx.beginPath();
    for (let i = 0; i < set.upper.length; i += 2) {
      const l = set.upper[i]!;
      const [x, y] = lerpPt(g.upper, l.u);
      const fan = lashFan(g, x, l);
      const len = u * l.len * 0.42;
      lashPoly(ctx, [x, y - u * 0.05], [x + fan * len * 0.25, y + len * 0.55], [x + fan * len * 0.8, y + len], Math.max(0.9, u * l.w * 1.7));
    }
    ctx.fill();
  }

  if ((s.chemosis ?? 0) > 0 && !g.fornix) drawChemosisFold(ctx, g.lower, u, s.chemosis ?? 0, [g.ix, g.iy, g.irisR * g.foreX, g.irisR * g.foreY]);

  // tear meniscus: a wet strip along the lower lid margin, a thinner one under the upper lid
  const watery = s.discharge === 'watery';
  // with the lid drawn away from the globe the meniscus no longer lines its margin
  const men = g.fornix ? 0.35 : 1;
  const mh = watery ? 0.6 : 0.3;
  const body = offset(lower.slice(6, -2), -u * (mh * 0.5 + 0.02));
  ctx.strokeStyle = s.discharge === 'mucopurulent' ? `rgba(232,222,160,${0.4 * men})` : `rgba(200,210,220,${(watery ? 0.36 : 0.25) * men})`;
  ctx.lineWidth = u * mh;
  ctx.beginPath();
  smoothOpenPath(ctx, body);
  ctx.stroke();
  const edge = offset(lower, -u * (mh + 0.04));
  const glint = 0.42 + 0.1 * Math.sin(t * 2.1);
  const n = edge.length;
  softStroke(ctx, edge.slice(8, -5), u * 0.22, [255, 255, 255], 0.2 * men, 2);
  ctx.lineWidth = Math.max(0.6, u * 0.06);
  for (const [f0, f1, k] of [[0.34, 0.5, 1], [0.56, 0.68, 0.7], [0.74, 0.8, 0.5]] as const) {
    ctx.strokeStyle = `rgba(255,255,255,${(glint * k * men).toFixed(3)})`;
    ctx.beginPath();
    smoothOpenPath(ctx, edge.slice(Math.round(n * f0), Math.round(n * f1)));
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = u * 0.15;
  ctx.beginPath();
  smoothOpenPath(ctx, offset(upper.slice(6, -9), u * 0.1));
  ctx.stroke();
  ctx.restore();
}

// ── lashes ─────────────────────────────────────────────────────────────────────
export interface Lash { u: number; row: number; len: number; w: number; fan: number; dip: number; tone: 0 | 1 | 2 }
interface LashSet { upper: Lash[]; lower: Lash[] }
const lashSets = new Map<number, LashSet>();

/** The lash set for a seed (lengths in mm, positions as a fraction of the lid): built once, reused every frame. */
export function lashSet(seed: number): LashSet {
  const hit = lashSets.get(seed);
  if (hit) return hit;
  const rng = createRng(((seed * 31) ^ 0x1a5) >>> 0);
  const build = (from: number, to: number, gap: [number, number], len: [number, number], w: [number, number], maxClump: number, medialFrom: number, spread: number): Lash[] => {
    const out: Lash[] = [];
    // upper lid runs lateral (0) → medial (1); clumps of 1–4 lashes that converge toward their tips
    for (let pos = from; pos < to; pos += rng.float(gap[0], gap[1])) {
      const medial = Math.max(0, (pos - medialFrom) / (1 - medialFrom));
      if (rng.chance(medial * 0.75)) continue;
      const n = Math.min(maxClump, rng.pick([1, 1, 2, 2, 2, 3, 3, 4]));
      const clumpLen = rng.float(len[0], len[1]) * (1 - medial * 0.5) * (pos < from + 0.06 ? 0.75 : 1);
      const clumpFan = rng.float(-0.22, 0.22);
      for (let j = 0; j < n; j++) {
        const d = j - (n - 1) / 2;
        out.push({
          u: pos + d * 0.0065, row: rng.int(0, 2), len: clumpLen * rng.float(0.72, 1.2), w: rng.float(w[0], w[1]),
          fan: clumpFan - d * spread * rng.float(0.6, 1.4), dip: rng.float(0.02, 0.15), tone: rng.pick([0, 0, 1, 1, 2]),
        });
      }
    }
    return out;
  };
  const set: LashSet = {
    upper: build(0.045, 0.95, [0.01, 0.025], [2.5, 4.1], [0.06, 0.095], 4, 0.62, 0.04),
    lower: build(0.1, 0.9, [0.015, 0.042], [0.9, 2.2], [0.035, 0.055], 2, 0.55, 0.14),
  };
  if (lashSets.size >= 32) lashSets.delete(lashSets.keys().next().value as number);
  lashSets.set(seed, set);
  return set;
}

/** Sideways sweep of a lash at screen x: fanned out from the centre of the lid, more so laterally. */
export function lashFan(g: EyeGeometry, x: number, l: Lash): number {
  const hx = (x - g.cx) / (g.pxmm * 15);
  const lat = -g.nasal;
  return hx * 0.95 + lat * Math.max(0, hx * lat) * 0.6 + l.fan;
}

/** Append one tapered, curved lash (root → tip, quadratic through `ctrl`) to the current path. */
export function lashPoly(ctx: CanvasRenderingContext2D, root: Pt, ctrl: Pt, tip: Pt, w: number): void {
  const tx = ctrl[0] - root[0];
  const ty = ctrl[1] - root[1];
  const L = Math.hypot(tx, ty) || 1;
  let nx = (-ty / L) * w * 0.5;
  let ny = (tx / L) * w * 0.5;
  // keep one winding direction so overlapping lashes never cancel under the non-zero rule
  if (nx * (tip[1] - root[1]) - ny * (tip[0] - root[0]) < 0) {
    nx = -nx;
    ny = -ny;
  }
  ctx.moveTo(root[0] + nx, root[1] + ny);
  ctx.quadraticCurveTo(ctrl[0] + nx * 0.7, ctrl[1] + ny * 0.7, tip[0], tip[1]);
  ctx.quadraticCurveTo(ctrl[0] - nx * 0.7, ctrl[1] - ny * 0.7, root[0] - nx, root[1] - ny);
  ctx.closePath();
}

export const LASH_TONES = ['rgba(26,18,14,0.96)', 'rgba(40,28,21,0.92)', 'rgba(58,42,32,0.85)'] as const;

function drawLashes(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState, lowerOuter: Pt[]): void {
  const u = g.pxmm;
  const set = lashSet(s.irisSeed);
  // as the lid closes the lashes swing down over the lower lid
  const o01 = Math.max(0, Math.min(1, (s.lidAperture - 0.05) / 0.4));
  const open = o01 * o01 * (3 - 2 * o01);
  const lift = -0.3 + 1.08 * open;
  // an everted upper lid carries its lashes up with it (the tarsal painter draws them)
  for (let tone = 0; tone < 3 && !g.tarsus; tone++) {
    ctx.fillStyle = LASH_TONES[tone]!;
    ctx.beginPath();
    for (const l of set.upper) {
      if (l.tone !== tone) continue;
      const [x, y0] = lerpPt(g.upper, l.u);
      const y = y0 - u * (0.12 + l.row * 0.13);
      const fan = lashFan(g, x, l);
      const len = u * l.len * (0.78 + 0.22 * open) * (1 - Math.min(0.3, Math.abs(fan) * 0.16));
      const root: Pt = [x, y];
      const ctrl: Pt = [x + fan * len * 0.3, y + len * l.dip * (0.5 + 0.5 * open)];
      const tip: Pt = [x + fan * len * 1.0, y - len * (lift - Math.abs(fan) * 0.18 * open)];
      lashPoly(ctx, root, ctrl, tip, Math.max(0.85, u * l.w));
    }
    ctx.fill();
  }
  // lower lashes: fewer, shorter, finer, pointing down and out
  ctx.fillStyle = 'rgba(52,36,28,0.66)';
  ctx.beginPath();
  for (const l of set.lower) {
    // the lower curve runs medial (0) → lateral (1)
    const [x, y0] = lerpPt(lowerOuter, 1 - l.u);
    const y = y0 - u * (0.1 + l.row * 0.07);
    const hx = (x - g.cx) / (u * 15);
    const fan = hx * 1.25 + l.fan * 0.9;
    const len = u * l.len;
    lashPoly(ctx, [x, y], [x + fan * len * 0.25, y + len * (0.45 + l.dip * 0.3)], [x + fan * len * 0.9, y + len * 0.95], Math.max(0.7, u * l.w));
  }
  ctx.fill();
}

// ── lid margins, lashes, discharge (outside the fissure clip) ──────────────────

export function drawLidMargins(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm: u } = g;
  const { upper, lower } = lidCurves(g);
  const rng = createRng(((s.irisSeed * 31) ^ 0x1a5) >>> 0);
  const tone: RGB = hexToRgb(s.skinTone ?? '#d3a183');
  const red = s.lidMarginRed ? 1 : 0;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // lower lid margin: a wet, pale-pink, flat strip about 1.2 mm deep, seen foreshortened
  const marginW = u * 1.0;
  const lowerOuter = offset(lower, marginW);
  // evenly spaced copies of the lid lines for placing lashes, orifices and flakes
  const lashLine = offset(g.lower, marginW);
  const upLine = g.upper;
  ctx.beginPath();
  smoothOpenPath(ctx, lower);
  smoothOpenPath(ctx, [...lowerOuter].reverse(), false);
  ctx.closePath();
  ctx.fillStyle = rgba(mix(mix(tone, [217, 162, 155], 0.7), [204, 112, 106], red * 0.6), 0.92);
  ctx.fill();
  // wet posterior edge → skin at the lash line (no hard outline on either side)
  softStroke(ctx, offset(lower, u * 0.18), u * 0.45, mix([201, 138, 134], [190, 84, 80], red * 0.8), 0.42, 2);
  softStroke(ctx, lowerOuter, u * 0.9, mix(tone, [214, 150, 140], 0.25 + red * 0.25), 0.62, 3);
  // grey line, then the glossy mucocutaneous junction where the meniscus sits
  ctx.strokeStyle = 'rgba(150,130,130,0.12)';
  ctx.lineWidth = Math.max(0.5, u * 0.07);
  ctx.beginPath();
  smoothOpenPath(ctx, offset(lower.slice(6, -3), u * 0.55));
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = Math.max(0.6, u * 0.07);
  ctx.beginPath();
  smoothOpenPath(ctx, offset(lower.slice(6, -3), u * 0.05));
  ctx.stroke();
  // meibomian orifices: tiny, slightly irregular, unevenly spaced (capped with cream plugs when inflamed)
  const orifices = rng.int(25, 30);
  ctx.fillStyle = red ? 'rgba(236,222,176,0.7)' : 'rgba(240,220,200,0.36)';
  ctx.beginPath();
  for (let i = 0; i < orifices; i++) {
    const [x, y] = lerpPt(g.lower, 0.09 + (0.84 * (i + rng.float(-0.3, 0.3))) / (orifices - 1));
    const r = Math.max(0.5, u * (red ? rng.float(0.05, 0.1) : rng.float(0.035, 0.05)));
    const yy = y + u * (0.32 + rng.float(-0.05, 0.05));
    ctx.moveTo(x + r, yy);
    ctx.arc(x, yy, r, 0, TAU);
  }
  ctx.fill();

  // upper lid margin: thin, mostly hidden behind the lashes (everted: the margin is at the top of the tarsal plate)
  const inPlace = !g.tarsus;
  if (inPlace) {
    if (red) softStroke(ctx, offset(upper, -u * 0.5), u * 1.3, [196, 96, 92], 0.34, 3);
    ctx.strokeStyle = red ? 'rgba(128,52,48,0.7)' : 'rgba(90,58,50,0.62)';
    ctx.lineWidth = u * 0.34;
    ctx.beginPath();
    // the lash-bearing part only: the margin fades out before the medial canthus
    smoothOpenPath(ctx, offset(upper.slice(0, -7), -u * 0.12));
    ctx.stroke();
    softStroke(ctx, offset(upper.slice(-9, -2), -u * 0.1), u * 0.3, red ? [128, 52, 48] : [110, 72, 62], 0.3, 2);
  }
  if (red) {
    // blepharitis: fine telangiectatic vessels crossing the margins
    ctx.strokeStyle = 'rgba(176,36,44,0.55)';
    ctx.lineWidth = Math.max(0.6, u * 0.045);
    ctx.beginPath();
    for (let i = 0; i < 22; i++) {
      const [x, y] = lerpPt(g.lower, rng.float(0.1, 0.92));
      const lean = rng.float(-0.25, 0.25) * u;
      ctx.moveTo(x, y + u * 0.1);
      ctx.quadraticCurveTo(x + lean, y + u * 0.5, x + lean * rng.float(0.6, 1.6), y + u * rng.float(0.8, 1.3));
    }
    for (let i = 0; i < 16 && inPlace; i++) {
      const [x, y] = lerpPt(upLine, rng.float(0.1, 0.9));
      const lean = rng.float(-0.25, 0.25) * u;
      ctx.moveTo(x, y - u * 0.4);
      ctx.quadraticCurveTo(x + lean, y - u * 0.8, x + lean * 1.4, y - u * rng.float(1.0, 1.5));
    }
    ctx.stroke();
  }

  drawLashes(ctx, g, s, lashLine);

  if (red) {
    // scales and collarettes: irregular cream flakes cuffing the lash bases
    const lset = lashSet(s.irisSeed);
    ctx.fillStyle = 'rgba(236,224,186,0.72)';
    ctx.beginPath();
    const flake = (x: number, y: number) => {
      const rx = u * rng.float(0.09, 0.2);
      const ry = u * rng.float(0.05, 0.1);
      ctx.moveTo(x + rx, y);
      ctx.ellipse(x, y, rx, ry, rng.float(-0.6, 0.6), 0, TAU);
    };
    for (let i = 0; i < lset.upper.length && inPlace; i += 2) {
      if (rng.chance(0.45)) continue;
      const [x, y] = lerpPt(upLine, lset.upper[i]!.u);
      flake(x + rng.float(-0.1, 0.1) * u, y - u * rng.float(0.15, 0.5));
    }
    for (let i = 0; i < lset.lower.length; i += 2) {
      if (rng.chance(0.4)) continue;
      const [x, y] = lerpPt(lashLine, 1 - lset.lower[i]!.u);
      flake(x, y + u * rng.float(-0.1, 0.25));
    }
    ctx.fill();
  }

  if (s.discharge === 'watery') {
    // tears caught on the lower lashes
    for (let i = 0; i < 3; i++) {
      const [x, y] = lerpPt(lashLine, 0.3 + i * 0.2 + rng.float(-0.05, 0.05));
      const r = u * rng.float(0.22, 0.34);
      const yy = y + u * rng.float(0.5, 1.0);
      const dg = ctx.createRadialGradient(x - r * 0.3, yy - r * 0.3, 0, x, yy, r);
      dg.addColorStop(0, 'rgba(255,255,255,0.75)');
      dg.addColorStop(0.5, 'rgba(235,242,250,0.28)');
      dg.addColorStop(1, 'rgba(200,215,230,0.08)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.ellipse(x, yy, r * 0.85, r * 1.15, 0, 0, TAU);
      ctx.fill();
    }
  }

  if (s.discharge === 'mucopurulent') {
    // creamy yellow-green pus pooled at the medial canthus and crusting the lashes
    const mc = g.medialCanthus;
    const pool: Pt[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      const k = 1 + rng.float(-0.25, 0.25);
      pool.push([mc[0] - g.nasal * u * 2.3 + Math.cos(a) * u * 1.3 * k, mc[1] + u * 0.35 + Math.sin(a) * u * 0.7 * k]);
    }
    ctx.beginPath();
    smoothClosedPath(ctx, pool);
    const pg = ctx.createRadialGradient(mc[0] - g.nasal * u * 2.5, mc[1] + u * 0.1, 0, mc[0] - g.nasal * u * 2.3, mc[1] + u * 0.35, u * 1.5);
    pg.addColorStop(0, 'rgba(246,238,178,0.97)');
    pg.addColorStop(0.7, 'rgba(222,206,120,0.9)');
    pg.addColorStop(1, 'rgba(200,180,96,0.5)');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,245,0.7)';
    ctx.beginPath();
    ctx.ellipse(mc[0] - g.nasal * u * 2.6, mc[1] + u * 0.05, u * 0.4, u * 0.15, -0.3, 0, TAU);
    ctx.fill();
    // matted, glistening crusts caught in the lashes (irregular, uneven)
    const crust = (x: number, y: number, rx: number, ry: number) => {
      const pts: Pt[] = [];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU;
        const j = 1 + rng.float(-0.3, 0.3);
        pts.push([x + Math.cos(a) * rx * j, y + Math.sin(a) * ry * j]);
      }
      ctx.beginPath();
      smoothClosedPath(ctx, pts);
      ctx.fillStyle = 'rgba(232,214,140,0.6)';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,250,225,0.5)';
      ctx.beginPath();
      ctx.ellipse(x - rx * 0.3, y - ry * 0.25, rx * 0.25, ry * 0.25, 0, 0, TAU);
      ctx.fill();
    };
    for (let i = 0; i < 3; i++) {
      const [x, y] = lerpPt(lashLine, 0.3 + i * 0.2 + rng.float(-0.06, 0.06));
      crust(x, y - u * 0.25, u * rng.float(0.9, 1.6), u * rng.float(0.3, 0.5));
    }
    for (let i = 0; i < 3 && inPlace; i++) {
      const [x, y] = lerpPt(upLine, 0.35 + i * 0.17 + rng.float(-0.05, 0.05));
      crust(x, y - u * 0.5, u * rng.float(0.5, 0.9), u * rng.float(0.2, 0.32));
    }
  }
  ctx.restore();
}

/** Stringy mucus (allergic): one to three ropy, semi-opaque white strands in the lower fornix — inside the fissure clip. */
export function drawStringyMucus(ctx: CanvasRenderingContext2D, g: EyeGeometry): void {
  const { pxmm: u } = g;
  const rng: Rng = createRng(0x5791);
  const base = g.fornix ?? g.lower;
  const strands: { pts: Pt[]; w: number }[] = [];
  for (let k = 0; k < 3; k++) {
    const a = 0.14 + k * 0.24 + rng.float(-0.04, 0.04);
    const seg = base.slice(Math.round(base.length * a), Math.round(base.length * (a + rng.float(0.2, 0.3))));
    if (seg.length < 3) continue;
    // lying in the meniscus, one end lifting onto the bulbar conjunctiva
    const lift = u * (g.fornix ? 0.3 : rng.float(0.5, 0.9));
    const rise = k === 1 ? u * rng.float(1.2, 2.0) : u * rng.float(0.2, 0.7);
    const pts: Pt[] = [];
    for (let i = 0; i < seg.length; i++) {
      const q = i / (seg.length - 1);
      const [x, y] = seg[i]!;
      pts.push([x + rng.float(-0.15, 0.15) * u, y - lift - rise * q * q + Math.sin(i * 1.3 + k) * u * 0.18]);
    }
    strands.push({ pts, w: u * rng.float(0.28, 0.42) });
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const st of strands) for (const [x, y] of st.pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  if (!strands.length) return;
  softPaint(ctx, { x: x0 - u, y: y0 - u, w: x1 - x0 + u * 2, h: y1 - y0 + u * 2 }, u * 0.05, (b) => {
    b.lineCap = 'round';
    b.lineJoin = 'round';
    for (const st of strands) {
      softStroke(b, st.pts, st.w * 1.7, [150, 138, 128], 0.14, 2);
      softStroke(b, st.pts, st.w, [245, 245, 240], 0.7, 3);
      // ropy: it thickens into beads here and there
      b.fillStyle = 'rgba(246,246,240,0.5)';
      for (let i = 1; i < st.pts.length - 1; i += 2) {
        const [x, y] = st.pts[i]!;
        b.beginPath();
        b.ellipse(x, y, st.w * rng.float(0.7, 1.3), st.w * rng.float(0.4, 0.62), rng.float(-0.4, 0.4), 0, TAU);
        b.fill();
      }
    }
  });
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = Math.max(0.6, u * 0.04);
  for (const st of strands) {
    const m = st.pts.length >> 1;
    ctx.beginPath();
    smoothOpenPath(ctx, offset(st.pts.slice(Math.max(0, m - 2), m + 2), -st.w * 0.2));
    ctx.stroke();
  }
  ctx.restore();
}
