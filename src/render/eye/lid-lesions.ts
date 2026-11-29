/**
 * Focal lid lesions on the upper lid, each drawn so a student can tell them apart:
 *
 *  · vesicles (herpes zoster / simplex): clusters of small tense clear blisters, some
 *    cloudy or umbilicated, others already crusted, on a blotchy erythematous base;
 *  · hordeolum (stye): tender, diffuse red swelling of the lid at the margin, fading into
 *    oedematous pink skin, with a small yellow pus point at a lash root;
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
    const spread = pxmm * rng.float(1.0, 1.6);
    patches.push({ x: mx, y: my, rx: spread * 1.9, ry: spread * 1.35 });
    const n = rng.int(9, 15);
    for (let i = 0; i < n; i++) {
      const a = rng.float(0, TAU);
      const d = Math.sqrt(rng.next()) * spread;
      const x = mx + Math.cos(a) * d * 1.35;
      const y = my + Math.sin(a) * d * 0.9;
      if (y > lidYAt(g.upper, x) - pxmm * 0.9) continue; // stay on the skin, off the margin
      const r = pxmm * rng.float(0.18, 0.42);
      if (vesicles.some((v) => Math.hypot(v.x - x, v.y - y) < (v.r + r) * 0.85)) continue;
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
  // a confluent dusky flush over the lid joins the clusters
  if (patches.length > 1) {
    const xs = patches.map((p) => p.x);
    const ys = patches.map((p) => p.y);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    ctx.fillStyle = 'rgba(200,80,78,0.28)';
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, mx, my, (Math.max(...xs) - Math.min(...xs)) / 2 + pxmm * 3.8, pxmm * 5, 16, 0.18));
    ctx.fill();
  }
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
    // drawn a little fuller than the site radius so each cluster reads as confluent grouped blisters
    const { x, y } = v;
    const r = v.r * 1.3;
    if (v.kind === 'crust' || v.kind === 'haemorrhagic-crust') {
      const pts = blob(rng, x, y, r * 1.25, r * 1.0, 10, 0.32);
      ctx.beginPath();
      smoothClosedPath(ctx, pts);
      const hem = v.kind === 'haemorrhagic-crust';
      const gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r * 1.3);
      gr.addColorStop(0, hem ? 'rgb(120,34,30)' : 'rgb(206,152,82)');
      gr.addColorStop(0.6, hem ? 'rgb(84,18,18)' : 'rgb(164,100,46)');
      gr.addColorStop(1, hem ? 'rgb(58,10,12)' : 'rgb(116,62,30)');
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
    gr.addColorStop(0, cloudy ? 'rgba(250,240,206,0.95)' : 'rgba(255,250,240,0.7)');
    gr.addColorStop(0.6, cloudy ? 'rgba(238,216,158,0.9)' : 'rgba(246,212,198,0.38)');
    gr.addColorStop(1, cloudy ? 'rgba(212,174,110,0.88)' : 'rgba(222,146,136,0.6)');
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
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.2, r * 0.11, -0.6, 0, TAU);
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
  ctx.fillStyle = rgba(shade(tone, 0.55), 0.26);
  ctx.beginPath();
  ctx.ellipse(x + r * 0.15, y + r * 0.32, r * 1.1, r * 0.85, 0, 0, TAU);
  ctx.fill();
  if ('filter' in ctx) ctx.filter = 'none';
  // firm, smooth, rounded lump under normal-coloured skin: the skin rises over it and
  // blends back into the lid at its edges (no outline, no redness)
  const pts = blob(rng, x, y, r * 1.12, r * 0.92, 16, 0.04);
  ctx.beginPath();
  smoothClosedPath(ctx, pts);
  const gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.38, r * 0.05, x, y, r * 1.12);
  gr.addColorStop(0, rgba(shade(mix(tone, [250, 236, 214], 0.14), 1.05), 0.9));
  gr.addColorStop(0.5, rgba(mix(tone, [240, 222, 200], 0.06), 0.8));
  gr.addColorStop(0.82, rgba(shade(tone, 0.94), 0.5));
  gr.addColorStop(1, rgba(shade(tone, 0.9), 0));
  ctx.fillStyle = gr;
  ctx.fill();
  // terminator shadow on the lower-right flank
  const sh = ctx.createRadialGradient(x - r * 0.45, y - r * 0.5, r * 0.9, x - r * 0.2, y - r * 0.25, r * 1.5);
  sh.addColorStop(0, rgba(shade(tone, 0.6), 0));
  sh.addColorStop(0.5, rgba(shade(tone, 0.62), 0.2));
  sh.addColorStop(1, rgba(shade(tone, 0.6), 0));
  ctx.fillStyle = sh;
  ctx.beginPath();
  smoothClosedPath(ctx, pts);
  ctx.fill();
  // stretched-skin sheen
  if ('filter' in ctx) ctx.filter = `blur(${(pxmm * 0.12).toFixed(1)}px)`;
  ctx.fillStyle = 'rgba(255,250,240,0.18)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.3, y - r * 0.38, r * 0.5, r * 0.26, -0.5, 0, TAU);
  ctx.fill();
  if ('filter' in ctx) ctx.filter = 'none';
  ctx.restore();
}

function drawHordeolumSwelling(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm } = g;
  const { x, r, marginY } = lumpAt(g, s.irisSeed, 'hordeolum');
  const tone: RGB = hexToRgb(s.skinTone ?? '#d3a183');
  const cy = marginY - r * 0.5;
  ctx.save();
  // wide, soft erythema (r ≈ 5 mm) of the oedematous lid round the infected follicle
  const R = pxmm * 5.2;
  const halo = ctx.createRadialGradient(x, cy, r * 0.3, x, cy, R);
  halo.addColorStop(0, 'rgba(214,86,74,0.5)');
  halo.addColorStop(0.45, 'rgba(214,92,80,0.24)');
  halo.addColorStop(1, 'rgba(214,92,80,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x - R, cy - R, R * 2, R * 2);
  // a low, tense dome of flushed lid skin at the margin: matte, no glossy sphere
  const body = blob(createRng(s.irisSeed ^ 0x40d), x, cy, r * 1.35, r * 0.85, 14, 0.08);
  ctx.beginPath();
  smoothClosedPath(ctx, body);
  const gr = ctx.createRadialGradient(x - r * 0.2, cy - r * 0.25, r * 0.1, x, cy, r * 1.35);
  gr.addColorStop(0, rgba(mix(tone, [228, 112, 98], 0.55), 0.7));
  gr.addColorStop(0.6, rgba(mix(tone, [214, 100, 90], 0.45), 0.45));
  gr.addColorStop(1, rgba(mix(tone, [214, 100, 90], 0.4), 0));
  ctx.fillStyle = gr;
  ctx.fill();
  // stretched skin: one broad, faint highlight and a soft shade on the lower flank
  const hl = ctx.createRadialGradient(x - r * 0.35, cy - r * 0.4, 0, x - r * 0.35, cy - r * 0.4, r * 0.75);
  hl.addColorStop(0, 'rgba(255,238,226,0.14)');
  hl.addColorStop(1, 'rgba(255,238,226,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(x - r * 1.2, cy - r * 1.2, r * 1.7, r * 1.6);
  ctx.restore();
}

function drawPusPoint(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { pxmm } = g;
  const { x, marginY } = lumpAt(g, s.irisSeed, 'hordeolum');
  const y = marginY - pxmm * 0.35;
  const pr = pxmm * 0.28;
  ctx.save();
  const ring = ctx.createRadialGradient(x, y, pr * 0.6, x, y, pr * 2);
  ring.addColorStop(0, 'rgba(196,52,48,0.5)');
  ring.addColorStop(1, 'rgba(196,52,48,0)');
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(x, y, pr * 2, 0, TAU);
  ctx.fill();
  const gr = ctx.createRadialGradient(x - pr * 0.3, y - pr * 0.3, 0, x, y, pr);
  gr.addColorStop(0, 'rgb(252,242,196)');
  gr.addColorStop(0.6, 'rgb(240,210,120)');
  gr.addColorStop(1, 'rgba(220,180,90,0.85)');
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(x, y, pr, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.ellipse(x - pr * 0.35, y - pr * 0.4, pr * 0.26, pr * 0.15, -0.5, 0, TAU);
  ctx.fill();
  // the lash it grows from emerges through the pus point
  ctx.strokeStyle = 'rgba(30,18,12,0.85)';
  ctx.lineWidth = Math.max(0.6, pxmm * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + pxmm * 0.15, y - pxmm * 0.9, x + pxmm * 0.5, y - pxmm * 1.8);
  ctx.stroke();
  ctx.restore();
}
