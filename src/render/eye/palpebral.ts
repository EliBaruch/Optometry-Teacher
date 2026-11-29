/**
 * The inferior fornix and palpebral conjunctiva, exposed when the examiner draws
 * the lower lid down — and the two signs that separate the conjunctivitides there:
 *
 *  · papillae (bacterial, allergic): a red, velvety mosaic of tiny tiles split by
 *    pale fibrous septa, each tile with a central vascular tuft;
 *  · follicles (viral, chlamydial, drug): pale grey-white translucent "rice grains",
 *    avascular in the middle with vessels running round and up over their base,
 *    most numerous in the fornix.
 *
 * Giant papillae (GPC / VKC) are an UPPER tarsal sign, seen only on everting the upper lid; they are
 * never painted here. A pulled-down lower lid with `giantPapillae` shows the fine papillary reaction.
 *
 * Placement is pure and deterministic (exported for tests); drawing happens inside
 * the palpebral fissure clip, after the globe.
 */
import { createRng } from '@core';
import { mix, rgba, smoothClosedPath, smoothOpenPath, type RGB } from './color';
import { lidYAt, type EyeGeometry } from './geometry';
import type { EyeState } from './types';

const TAU = Math.PI * 2;

export interface Bump { x: number; y: number; r: number; ry: number; tilt: number }

/** Fraction of the way from the fornix (0) to the lid margin (1) at a screen point; NaN outside the band. */
export function bandDepth(g: EyeGeometry, x: number, y: number): number {
  if (!g.fornix) return NaN;
  const yf = lidYAt(g.fornix, x);
  const yl = lidYAt(g.lower, x);
  if (yl - yf < g.pxmm * 0.9) return NaN;
  const v = (y - yf) / (yl - yf);
  return v >= 0 && v <= 1 ? v : NaN;
}

function bandBox(g: EyeGeometry): { x0: number; x1: number; y0: number; y1: number } {
  const F = g.fornix ?? g.lower;
  const xs = g.lower.map((p) => p[0]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...F.map((p) => p[1])), y1: Math.max(...g.lower.map((p) => p[1])) };
}

/** Papillae: a jittered hexagonal mosaic over the tarsal part of the band. */
export function papillaSites(g: EyeGeometry, seed: number, giant = false): Bump[] {
  if (!g.fornix) return [];
  const rng = createRng(seed ^ 0x9a91);
  const { pxmm } = g;
  const step = pxmm * (giant ? 1.25 : 0.46);
  const { x0, x1, y0, y1 } = bandBox(g);
  const out: Bump[] = [];
  let row = 0;
  for (let y = y0; y <= y1; y += step * 0.87, row++) {
    for (let x = x0 + (row % 2 ? step / 2 : 0); x <= x1; x += step) {
      const px = x + rng.float(-0.22, 0.22) * step;
      const py = y + rng.float(-0.22, 0.22) * step;
      const v = bandDepth(g, px, py);
      if (!(v >= 0.12 && v <= 0.96)) continue;
      const r = step * rng.float(0.46, 0.56) * (giant ? 0.95 : 0.94 + v * 0.12);
      out.push({ x: px, y: py, r, ry: r * rng.float(0.82, 0.98), tilt: rng.float(-0.4, 0.4) });
    }
  }
  return out;
}

/** Follicles: scattered pale domes, densest along the fornix, elongated along it. */
export function follicleSites(g: EyeGeometry, seed: number): Bump[] {
  if (!g.fornix) return [];
  const rng = createRng(seed ^ 0xf011);
  const { pxmm } = g;
  const { x0, x1, y0, y1 } = bandBox(g);
  const out: Bump[] = [];
  let guard = 0;
  while (out.length < 64 && guard++ < 6000) {
    const x = rng.float(x0, x1);
    const y = rng.float(y0, y1);
    const v = bandDepth(g, x, y);
    if (!(v >= 0.06 && v <= 0.8)) continue;
    // density falls off toward the margin
    if (!rng.chance(1.05 - v * 1.05)) continue;
    const r = pxmm * rng.float(0.4, 0.68) * (1.08 - v * 0.4);
    if (out.some((b) => Math.hypot((b.x - x) / 1.4, b.y - y) < (b.r + r) * 0.9)) continue;
    // long axis follows the fornix
    const i = Math.max(0, Math.min(g.fornix.length - 2, Math.round(((x - g.fornix[0]![0]) / (g.fornix[g.fornix.length - 1]![0] - g.fornix[0]![0])) * (g.fornix.length - 1))));
    const a = g.fornix[Math.min(i, g.fornix.length - 2)]!;
    const b = g.fornix[Math.min(i + 1, g.fornix.length - 1)]!;
    out.push({ x, y, r, ry: r * rng.float(0.58, 0.74), tilt: Math.atan2(b[1] - a[1], b[0] - a[0]) + rng.float(-0.15, 0.15) });
  }
  return out;
}

function bandPath(ctx: CanvasRenderingContext2D, g: EyeGeometry): void {
  smoothOpenPath(ctx, g.fornix!);
  smoothOpenPath(ctx, [...g.lower].reverse(), false);
  ctx.closePath();
}

/** Inside the fissure clip, after the globe. */
export function drawPalpebralConj(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  if (!g.fornix) return;
  const { pxmm } = g;
  const red = Math.max(s.redness, s.papillae || s.follicles ? 0.55 : 0);
  const rng = createRng((s.irisSeed * 131) ^ 0x7a50);
  const base: RGB = mix([226, 136, 132], [204, 74, 80], red);
  const { x0, x1, y0, y1 } = bandBox(g);

  // bulbar conjunctiva just above the fold flushes toward the fornix
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba([196, 70, 76], 0.18 + red * 0.25);
  ctx.lineWidth = pxmm * 1.6;
  if ('filter' in ctx) ctx.filter = `blur(${(pxmm * 0.5).toFixed(1)}px)`;
  ctx.beginPath();
  smoothOpenPath(ctx, g.fornix.slice(2, -2).map(([x, y]) => [x, y - pxmm * 0.5] as [number, number]));
  ctx.stroke();
  if ('filter' in ctx) ctx.filter = 'none';
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  bandPath(ctx, g);
  ctx.fillStyle = rgba(base);
  ctx.fill();
  ctx.clip();

  // velvet: fine stipple of lighter and darker specks
  for (let i = 0; i < 1400; i++) {
    const x = rng.float(x0, x1);
    const y = rng.float(y0, y1);
    ctx.fillStyle = rng.chance(0.5) ? rgba([255, 200, 195], rng.float(0.05, 0.14)) : rgba([150, 30, 45], rng.float(0.05, 0.14));
    ctx.fillRect(x, y, pxmm * 0.07, pxmm * 0.07);
  }

  // meibomian glands seen through the tarsal conjunctiva: pale yellow streaks at right angles to the margin
  const obscured = s.papillae ? 0.35 : s.follicles ? 0.6 : 1;
  for (let i = 3; i < g.lower.length - 3; i++) {
    for (const k of [0, 0.5]) {
      const a = g.lower[i]!;
      const b = g.lower[i + 1]!;
      const f = g.fornix[i]!;
      const x = a[0] + (b[0] - a[0]) * k;
      const yl = a[1] + (b[1] - a[1]) * k;
      const h = (yl - f[1]) * rng.float(0.42, 0.6);
      if (h < pxmm * 0.6) continue;
      ctx.strokeStyle = rgba([246, 222, 168], 0.22 * obscured);
      ctx.lineWidth = pxmm * 0.13;
      ctx.beginPath();
      ctx.moveTo(x, yl - pxmm * 0.25);
      ctx.quadraticCurveTo(x + rng.float(-0.15, 0.15) * pxmm, yl - h * 0.5, x + rng.float(-0.2, 0.2) * pxmm, yl - h);
      ctx.stroke();
    }
  }

  // palpebral vessels: run from the fornix toward the margin, branching
  const foll = s.follicles ? follicleSites(g, s.irisSeed) : [];
  const vessel = (x: number, y: number, h: number, len: number, w: number, depth: number) => {
    const pts: [number, number][] = [[x, y]];
    for (let i = 0; i < 12; i++) {
      h += rng.float(-0.35, 0.35);
      let nx = x + Math.cos(h) * len / 12;
      let ny = y + Math.sin(h) * len / 12;
      // skirt the follicles: vessels run round them, not over their crowns
      for (const b of foll) {
        const d = Math.hypot(nx - b.x, ny - b.y);
        const rr = b.r * 1.2;
        if (d < rr && d > 0) { nx = b.x + ((nx - b.x) / d) * rr; ny = b.y + ((ny - b.y) / d) * rr; }
      }
      x = nx;
      y = ny;
      pts.push([x, y]);
      if (depth < 1 && rng.chance(0.15)) vessel(x, y, h + rng.float(-1, 1), len * 0.45, w * 0.6, depth + 1);
    }
    ctx.lineWidth = w;
    ctx.beginPath();
    smoothOpenPath(ctx, pts);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba([150, 22, 40], 0.35 + red * 0.3);
  for (let i = 0; i < 22 + red * 18; i++) {
    const j = rng.int(3, g.fornix.length - 4);
    const [fx, fy] = g.fornix[j]!;
    vessel(fx + rng.float(-0.5, 0.5) * pxmm, fy, Math.PI / 2 + rng.float(-0.6, 0.6), pxmm * rng.float(1.5, 3.2), pxmm * rng.float(0.05, 0.1) * (1 + red * 0.6), 0);
  }

  if (s.papillae) drawPapillae(ctx, g, s);
  if (s.follicles) drawFollicles(ctx, g, foll, rng.fork('fv'));

  // depth of the fold: shadow along the fornix
  ctx.lineCap = 'round';
  if ('filter' in ctx) ctx.filter = `blur(${(pxmm * 0.35).toFixed(1)}px)`;
  ctx.strokeStyle = 'rgba(70,10,24,0.55)';
  ctx.lineWidth = pxmm * 0.7;
  ctx.beginPath();
  smoothOpenPath(ctx, g.fornix);
  ctx.stroke();
  if ('filter' in ctx) ctx.filter = 'none';
  // wet sheen
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = pxmm * 0.12;
  for (let i = 0; i < 3; i++) {
    const a = rng.float(0.2, 0.55);
    const seg = g.fornix.slice(Math.round(g.fornix.length * a), Math.round(g.fornix.length * (a + 0.2)));
    const v = rng.float(0.3, 0.7);
    ctx.beginPath();
    smoothOpenPath(ctx, seg.map(([x, y]) => [x, y + (lidYAt(g.lower, x) - y) * v] as [number, number]));
    ctx.stroke();
  }
  ctx.restore();
}

function drawPapillae(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  // the lower tarsus only ever shows fine papillae (giant ones belong to the upper tarsal plate)
  const tiles = papillaSites(g, s.irisSeed, false);
  const rng = createRng(s.irisSeed ^ 0x7111);
  const fade = (t: Bump) => {
    const v = bandDepth(g, t.x, t.y);
    return Number.isNaN(v) ? 0 : Math.max(0, Math.min(1, (v - 0.14) / 0.18, (0.97 - v) / 0.12));
  };
  // pale fibrous septa show in the narrow gaps between the tiles
  ctx.save();
  ctx.beginPath();
  bandPath(ctx, g);
  ctx.fillStyle = 'rgba(238,186,182,0.55)';
  ctx.fill();
  for (const t of tiles) {
    ctx.globalAlpha = fade(t);
    const pts: [number, number][] = [];
    const n = 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + t.tilt;
      const j = 1 + rng.float(-0.14, 0.1);
      pts.push([t.x + Math.cos(a) * t.r * 0.92 * j, t.y + Math.sin(a) * t.ry * 0.92 * j]);
    }
    ctx.beginPath();
    smoothClosedPath(ctx, pts);
    const hue = rng.float(-1, 1);
    const gr = ctx.createRadialGradient(t.x - t.r * 0.25, t.y - t.ry * 0.3, t.r * 0.05, t.x, t.y, t.r);
    // velvety, low-contrast tiles
    gr.addColorStop(0, rgba([220 + hue * 8, 100 + hue * 10, 104]));
    gr.addColorStop(0.7, rgba([204 + hue * 8, 70 + hue * 8, 78]));
    gr.addColorStop(1, rgba([188, 56, 68]));
    ctx.fillStyle = gr;
    ctx.fill();
    // central vascular tuft: a red core with fine capillaries fanning out like an umbrella
    ctx.strokeStyle = 'rgba(130,8,30,0.55)';
    ctx.lineWidth = Math.max(0.5, t.r * 0.06);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + rng.float(-0.4, 0.4);
      const L = rng.float(0.45, 0.7);
      ctx.moveTo(t.x, t.y);
      ctx.quadraticCurveTo(t.x + Math.cos(a + 0.3) * t.r * L * 0.5, t.y + Math.sin(a + 0.3) * t.ry * L * 0.5, t.x + Math.cos(a) * t.r * L, t.y + Math.sin(a) * t.ry * L);
    }
    ctx.stroke();
    const c = Math.max(0.9, t.r * 0.2);
    const core = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, c * 1.6);
    core.addColorStop(0, 'rgba(118,0,22,1)');
    core.addColorStop(0.6, 'rgba(140,10,34,0.85)');
    core.addColorStop(1, 'rgba(160,20,40,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(t.x, t.y, c * 1.6, 0, TAU);
    ctx.fill();
    // a wet catch-light here and there (velvety, not glassy)
    if (rng.chance(0.3)) {
      ctx.fillStyle = 'rgba(255,236,236,0.4)';
      ctx.beginPath();
      ctx.ellipse(t.x - t.r * 0.4, t.y - t.ry * 0.45, t.r * 0.18, t.ry * 0.09, -0.5, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawFollicles(ctx: CanvasRenderingContext2D, g: EyeGeometry, sites: Bump[], rng: ReturnType<typeof createRng>): void {
  const { pxmm } = g;
  for (const b of sites) {
    // translucent: the red conjunctiva shows through; plumper and paler toward the fornix
    const v = bandDepth(g, b.x, b.y);
    const k = Number.isNaN(v) ? 1 : Math.max(0.7, Math.min(1.15, 1.2 - v * 0.6));
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.tilt);
    // raised: soft shadow under the lower edge
    ctx.fillStyle = 'rgba(100,20,34,0.14)';
    ctx.beginPath();
    ctx.ellipse(0, b.ry * 0.28, b.r * 1.06, b.ry * 1.02, 0, 0, TAU);
    ctx.fill();
    // translucent grey-white dome (like a grain of boiled rice), pinker toward the base
    const gr = ctx.createRadialGradient(-b.r * 0.15, -b.ry * 0.2, b.r * 0.05, 0, 0, b.r);
    gr.addColorStop(0, `rgba(236,226,218,${(0.52 * k).toFixed(3)})`);
    gr.addColorStop(0.55, `rgba(226,206,202,${(0.42 * k).toFixed(3)})`);
    gr.addColorStop(0.85, `rgba(220,160,160,${(0.28 * k).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(212,120,126,0.04)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.r, b.ry, 0, 0, TAU);
    ctx.fill();
    // faint grey core (lymphoid germinal centre)
    ctx.fillStyle = 'rgba(176,182,196,0.12)';
    ctx.beginPath();
    ctx.ellipse(b.r * 0.05, b.ry * 0.05, b.r * 0.5, b.ry * 0.45, 0, 0, TAU);
    ctx.fill();
    // vessels arise at the base and sweep up over the sides, never across the crown
    ctx.strokeStyle = 'rgba(160,26,44,0.7)';
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a0 = rng.float(0, TAU);
      const span = rng.float(0.7, 1.4);
      ctx.lineWidth = Math.max(0.6, pxmm * rng.float(0.04, 0.06));
      ctx.strokeStyle = 'rgba(160,26,44,0.6)';
      ctx.beginPath();
      ctx.ellipse(0, 0, b.r * rng.float(1.0, 1.1), b.ry * rng.float(1.0, 1.12), 0, a0, a0 + span);
      ctx.stroke();
      // a fine twig climbing a little way up the side, fading out
      const tx = Math.cos(a0 + span * 0.5) * b.r;
      const ty = Math.sin(a0 + span * 0.5) * b.ry;
      ctx.lineWidth = Math.max(0.5, pxmm * 0.03);
      ctx.strokeStyle = 'rgba(176,52,66,0.3)';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx * 0.85, ty * 0.78, tx * 0.72, ty * 0.7);
      ctx.stroke();
    }
    // glistening: a small specular dot on the crown
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-b.r * 0.28, -b.ry * 0.38, b.r * 0.11, b.ry * 0.08, -0.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}
