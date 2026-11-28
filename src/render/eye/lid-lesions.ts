/**
 * Focal lid lesions on the upper lid, each drawn so a student can tell them apart:
 *
 *  · vesicles (herpes zoster / simplex): clusters of small tense clear blisters, some
 *    cloudy or umbilicated, others already crusted, on a blotchy erythematous base;
 *  · hordeolum (stye): hot, red, glossy swelling that points AT the lid margin, with a
 *    yellow pus point at a lash root, the margin pushed down beneath it;
 *  · chalazion: a firm, round, skin-coloured nodule IN the tarsus, a few mm above the
 *    margin, smooth and quiet (no redness), casting its own small shadow.
 *
 * Placement is pure (exported for tests). `drawLidLesionsUnder` runs after the skin,
 * before the lashes; `drawLidLesionsOver` after the lashes.
 */
import { createRng } from '@core';
import { hexToRgb, mix, rgba, shade, smoothClosedPath, type RGB } from './color';
import { lidLumpSpot } from './features';
import { lidYAt, type EyeGeometry } from './geometry';
import type { EyeState } from './types';

const TAU = Math.PI * 2;

export type VesicleKind = 'clear' | 'cloudy' | 'umbilicated' | 'crust' | 'haemorrhagic-crust';
export interface Vesicle { x: number; y: number; r: number; kind: VesicleKind }
export interface Patch { x: number; y: number; rx: number; ry: number }

/** Vesicle clusters on the upper-lid skin (px), and the erythematous patches beneath them. */
export function vesicleSites(g: EyeGeometry, seed: number): { vesicles: Vesicle[]; patches: Patch[] } {
  const rng = createRng(seed ^ 0x7e51c);
  const { pxmm, cx, nasal } = g;
  const vesicles: Vesicle[] = [];
  const patches: Patch[] = [];
  const clusters = 5;
  for (let c = 0; c < clusters; c++) {
    // spread across the lid, a little more nasal (V1 supratrochlear / infratrochlear territory)
    const mx = cx + nasal * pxmm * (-8 + (16 * (c + rng.float(0.1, 0.9))) / clusters + 1);
    const margin = lidYAt(g.upper, mx);
    const my = margin - pxmm * rng.float(2.2, c % 2 ? 7.5 : 4.5);
    const spread = pxmm * rng.float(1.3, 2.1);
    patches.push({ x: mx, y: my, rx: spread * 1.5, ry: spread * 1.05 });
    const n = rng.int(5, 9);
    for (let i = 0; i < n; i++) {
      const a = rng.float(0, TAU);
      const d = Math.sqrt(rng.next()) * spread;
      const x = mx + Math.cos(a) * d * 1.3;
      const y = my + Math.sin(a) * d * 0.85;
      if (y > lidYAt(g.upper, x) - pxmm * 0.9) continue; // stay on the skin, off the margin
      const r = pxmm * rng.float(0.22, 0.5);
      if (vesicles.some((v) => Math.hypot(v.x - x, v.y - y) < (v.r + r) * 0.95)) continue;
      const k = rng.next();
      const kind: VesicleKind = k < 0.42 ? 'clear' : k < 0.6 ? 'umbilicated' : k < 0.75 ? 'cloudy' : k < 0.92 ? 'crust' : 'haemorrhagic-crust';
      vesicles.push({ x, y, r, kind });
    }
  }
  return { vesicles, patches };
}

/** Screen position (px) and radius of a lid lump. */
export function lumpAt(g: EyeGeometry, seed: number, kind: 'hordeolum' | 'chalazion'): { x: number; y: number; r: number; marginY: number } {
  const sp = lidLumpSpot(seed, kind);
  const x = g.cx + sp.nasalX * g.nasal * g.pxmm;
  const marginY = lidYAt(g.upper, x);
  return { x, y: marginY - sp.aboveMargin * g.pxmm, r: sp.r * g.pxmm, marginY };
}

function blob(rng: ReturnType<typeof createRng>, x: number, y: number, rx: number, ry: number, n = 12, jit = 0.25): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const k = 1 + rng.float(-jit, jit);
    pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]);
  }
  return pts;
}

export function drawLidLesionsUnder(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  if (s.vesicles) drawVesicles(ctx, g, s);
  if (s.chalazion) drawChalazion(ctx, g, s);
  if (s.hordeolum) drawHordeolumSwelling(ctx, g, s);
}

export function drawLidLesionsOver(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  if (s.hordeolum) drawPusPoint(ctx, g, s);
}

function drawVesicles(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm } = g;
  const { vesicles, patches } = vesicleSites(g, s.irisSeed);
  const rng = createRng(s.irisSeed ^ 0x51ed);
  ctx.save();
  // erythematous, slightly raised base: blotchy, irregular, merging
  if ('filter' in ctx) ctx.filter = `blur(${(pxmm * 0.35).toFixed(1)}px)`;
  for (const p of patches) {
    ctx.fillStyle = 'rgba(204,62,62,0.42)';
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, p.x, p.y, p.rx, p.ry, 14, 0.3));
    ctx.fill();
    ctx.fillStyle = 'rgba(176,40,48,0.25)';
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, p.x + rng.float(-0.5, 0.5) * pxmm, p.y, p.rx * 0.6, p.ry * 0.6, 10, 0.3));
    ctx.fill();
  }
  if ('filter' in ctx) ctx.filter = 'none';
  for (const v of vesicles) {
    const { x, y, r } = v;
    if (v.kind === 'crust' || v.kind === 'haemorrhagic-crust') {
      const pts = blob(rng, x, y, r * 1.25, r * 1.0, 10, 0.32);
      ctx.beginPath();
      smoothClosedPath(ctx, pts);
      const hem = v.kind === 'haemorrhagic-crust';
      const gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r * 1.3);
      gr.addColorStop(0, hem ? 'rgb(140,46,36)' : 'rgb(214,160,84)');
      gr.addColorStop(0.6, hem ? 'rgb(96,22,20)' : 'rgb(170,104,48)');
      gr.addColorStop(1, hem ? 'rgb(70,14,14)' : 'rgb(120,66,30)');
      ctx.fillStyle = gr;
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,30,20,0.45)';
      ctx.lineWidth = Math.max(0.6, pxmm * 0.04);
      ctx.stroke();
      // cracked, granular surface
      ctx.fillStyle = 'rgba(255,230,180,0.35)';
      for (let k = 0; k < 3; k++) ctx.fillRect(x + rng.float(-0.6, 0.4) * r, y + rng.float(-0.6, 0.2) * r, r * 0.22, r * 0.12);
      continue;
    }
    // red areola round each blister
    ctx.fillStyle = 'rgba(196,52,56,0.45)';
    ctx.beginPath();
    ctx.arc(x, y + r * 0.08, r * 1.3, 0, TAU);
    ctx.fill();
    // tense dome: clear fluid (or cloudy, turning pustular)
    const cloudy = v.kind === 'cloudy';
    const gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r);
    gr.addColorStop(0, cloudy ? 'rgba(252,244,210,0.98)' : 'rgba(255,252,240,0.9)');
    gr.addColorStop(0.6, cloudy ? 'rgba(240,220,160,0.95)' : 'rgba(246,226,206,0.7)');
    gr.addColorStop(1, cloudy ? 'rgba(214,176,110,0.9)' : 'rgba(226,168,150,0.75)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,56,52,0.45)';
    ctx.lineWidth = Math.max(0.6, pxmm * 0.035);
    ctx.stroke();
    if (v.kind === 'umbilicated') {
      ctx.fillStyle = 'rgba(150,90,70,0.55)';
      ctx.beginPath();
      ctx.arc(x + r * 0.05, y + r * 0.05, r * 0.2, 0, TAU);
      ctx.fill();
    }
    // bright catch-light: the blister is tense and wet
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.35, y - r * 0.4, r * 0.24, r * 0.15, -0.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawChalazion(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm } = g;
  const { x, y, r } = lumpAt(g, s.irisSeed, 'chalazion');
  const tone: RGB = hexToRgb(s.skinTone ?? '#d3a183');
  const rng = createRng(s.irisSeed ^ 0xc4a);
  ctx.save();
  // its own cast shadow, below and to the side (light from the upper left)
  if ('filter' in ctx) ctx.filter = `blur(${(pxmm * 0.45).toFixed(1)}px)`;
  ctx.fillStyle = rgba(shade(tone, 0.45), 0.5);
  ctx.beginPath();
  ctx.ellipse(x + r * 0.22, y + r * 0.3, r * 1.08, r * 0.95, 0, 0, TAU);
  ctx.fill();
  if ('filter' in ctx) ctx.filter = 'none';
  // firm, smooth, well-circumscribed dome in normal skin colour (a touch paler where stretched)
  const pts = blob(rng, x, y, r * 1.05, r * 0.92, 16, 0.05);
  ctx.beginPath();
  smoothClosedPath(ctx, pts);
  const gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.05);
  gr.addColorStop(0, rgba(shade(mix(tone, [250, 236, 214], 0.25), 1.12)));
  gr.addColorStop(0.55, rgba(mix(tone, [240, 220, 196], 0.12)));
  gr.addColorStop(0.9, rgba(shade(tone, 0.86)));
  gr.addColorStop(1, rgba(shade(tone, 0.74)));
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = rgba(shade(tone, 0.62), 0.35);
  ctx.lineWidth = Math.max(0.6, pxmm * 0.06);
  ctx.stroke();
  // stretched-skin sheen
  ctx.fillStyle = 'rgba(255,250,240,0.35)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.38, r * 0.2, -0.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawHordeolumSwelling(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm } = g;
  const { x, r, marginY } = lumpAt(g, s.irisSeed, 'hordeolum');
  const cy = marginY - r * 0.55;
  ctx.save();
  // surrounding cellulitic flush fading into the lid
  const halo = ctx.createRadialGradient(x, cy, r * 0.4, x, cy, r * 3.2);
  halo.addColorStop(0, 'rgba(212,72,64,0.55)');
  halo.addColorStop(0.5, 'rgba(212,82,72,0.25)');
  halo.addColorStop(1, 'rgba(212,82,72,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x - r * 3.5, cy - r * 3.5, r * 7, r * 7);
  // hot, tense, glossy swelling sitting on the margin
  const gr = ctx.createRadialGradient(x - r * 0.3, cy - r * 0.35, r * 0.1, x, cy, r * 1.2);
  gr.addColorStop(0, 'rgba(236,128,112,0.95)');
  gr.addColorStop(0.55, 'rgba(214,80,70,0.9)');
  gr.addColorStop(1, 'rgba(196,64,60,0)');
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.ellipse(x, cy, r * 1.25, r * 0.95, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,236,226,0.4)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.35, cy - r * 0.35, r * 0.4, r * 0.18, -0.4, 0, TAU);
  ctx.fill();
  void pxmm;
  ctx.restore();
}

function drawPusPoint(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm } = g;
  const { x, marginY } = lumpAt(g, s.irisSeed, 'hordeolum');
  const y = marginY - pxmm * 0.45;
  const pr = pxmm * 0.42;
  ctx.save();
  ctx.fillStyle = 'rgba(190,40,40,0.75)';
  ctx.beginPath();
  ctx.ellipse(x, y, pr * 1.6, pr * 1.35, 0, 0, TAU);
  ctx.fill();
  const gr = ctx.createRadialGradient(x - pr * 0.3, y - pr * 0.3, 0, x, y, pr);
  gr.addColorStop(0, 'rgb(255,250,210)');
  gr.addColorStop(0.6, 'rgb(244,214,110)');
  gr.addColorStop(1, 'rgb(214,170,70)');
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(x, y, pr, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(x - pr * 0.35, y - pr * 0.4, pr * 0.3, pr * 0.18, -0.5, 0, TAU);
  ctx.fill();
  // the lash it grows from emerges through the pus point
  ctx.strokeStyle = 'rgba(30,18,12,0.9)';
  ctx.lineWidth = Math.max(0.7, pxmm * 0.1);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + pxmm * 0.3, y - pxmm * 1.2, x + pxmm * 0.9, y - pxmm * 2.4);
  ctx.stroke();
  ctx.restore();
}
