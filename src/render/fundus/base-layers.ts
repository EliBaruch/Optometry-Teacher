/**
 * Cached layers of the normal fundus that every case inherits. Each is built
 * once (per seed / eye / tone where it varies) and then costs one draw call
 * per paint, so panning and zooming never rebuild them:
 *  - pigment clouds: slight, very low-frequency unevenness of the RPE;
 *  - the detail tile: a seamless world-space stipple that stays sharp at any zoom;
 *  - the choroid: light vessel ribbons over dark intervascular pigment;
 *  - the nerve-fibre layer: striations along the real arcuate fibre paths.
 * No canvas (tests, very old browsers) → the builders return null and the
 * painter simply skips that layer.
 */
import { createRng } from '@core';
import { fbm, hash2, makeCanvas, smoothOpenPath } from '../eye/color';
import type { FundusLayout } from './layout';
import { U } from './types';

export type Layer = HTMLCanvasElement | OffscreenCanvas;

function remember<K, V>(cache: Map<K, V>, max: number, key: K, value: V): V {
  // oldest entry out first: the maps stay small however many patients are shown
  while (cache.size >= max) cache.delete(cache.keys().next().value as K);
  cache.set(key, value);
  return value;
}

// ── pigment clouds ────────────────────────────────────────────────────────────
const cloudCache = new Map<number, Layer | null>();
export function cloudLayer(seed: number): Layer | null {
  if (cloudCache.has(seed)) return cloudCache.get(seed)!;
  const N = 160;
  const c = makeCanvas(N, N);
  let out: Layer | null = null;
  if (c && typeof c.ctx.createImageData === 'function') {
    const img = c.ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = fbm(x / 22, y / 22, seed, 3) * 0.62 + fbm(x / 7, y / 7, seed + 3, 3) * 0.38;
      const i = (y * N + x) * 4;
      const g = Math.round(v * 255);
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
    c.ctx.putImageData(img, 0, 0);
    out = c.canvas;
  }
  return remember(cloudCache, 8, seed, out);
}

// ── detail tile ───────────────────────────────────────────────────────────────
const TILE = 256;
let detailTile: Layer | null | undefined;
let detailPat: CanvasPattern | null = null;

function buildDetailTile(): Layer | null {
  const c = makeCanvas(TILE, TILE);
  if (!c || typeof c.ctx.createImageData !== 'function') return null;
  const N = TILE;
  const white = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) white[y * N + x] = hash2(x, y, 9173);
  const at = (x: number, y: number) => white[((y + N) % N) * N + ((x + N) % N)]!;
  // a coarser lattice (wrapping) so the grains clump a little, as pigment granules do
  const lat = (x: number, y: number, cell: number, seed: number) => {
    const n = N / cell;
    const fx = x / cell;
    const fy = y / cell;
    const xi = Math.floor(fx);
    const yi = Math.floor(fy);
    const u = fx - xi;
    const v = fy - yi;
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    const h = (i: number, j: number) => hash2(((i % n) + n) % n, ((j % n) + n) % n, seed);
    return (h(xi, yi) * (1 - su) + h(xi + 1, yi) * su) * (1 - sv) + (h(xi, yi + 1) * (1 - su) + h(xi + 1, yi + 1) * su) * sv;
  };
  const img = c.ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // 3×3 binomial of white noise: grains one to two texels across
    const b = (at(x, y) * 4 + (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) * 2 + at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) / 16;
    const v = 0.5 + (b - 0.5) * 2.0 + (lat(x, y, 4, 71) - 0.5) * 0.16;
    const g = Math.max(0, Math.min(255, Math.round(v * 255)));
    const i = (y * N + x) * 4;
    img.data[i] = g;
    img.data[i + 1] = g;
    img.data[i + 2] = g;
    img.data[i + 3] = 255;
  }
  c.ctx.putImageData(img, 0, 0);
  return c.canvas;
}

/** Seamless grey stipple, neutral in `overlay`. Fill it under a scaled transform to lock it to the world. */
export function detailPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (detailTile === undefined) detailTile = buildDetailTile();
  if (!detailTile) return null;
  if (!detailPat) {
    try {
      detailPat = ctx.createPattern(detailTile as CanvasImageSource, 'repeat');
    } catch {
      detailPat = null;
    }
  }
  return detailPat;
}

// ── choroid ───────────────────────────────────────────────────────────────────
export const CH_PAD = 0.1;
const choroidCache = new Map<string, Layer | null>();

/**
 * Choroidal vasculature as it shows through thin or lightly pigmented RPE:
 * flat orange ribbons that interlace and drain toward the four vortex veins,
 * with dark pigment in the islands between them. Hidden at the macula. The
 * caller sets its strength (full in a tigroid fundus, a hint otherwise).
 */
export function choroidLayer(L: FundusLayout): Layer | null {
  const tig = L.post.fundusTone === 'tigroid';
  const key = `${tig ? 't' : 'n'}|${L.seed}|${L.a.eye}`;
  if (choroidCache.has(key)) return choroidCache.get(key)!;
  const N = tig ? 1024 : 640;
  const off = makeCanvas(N, N);
  const mask = makeCanvas(N, N);
  if (!off || !mask) return remember(choroidCache, 5, key, null);
  const k = N / (1 + CH_PAD * 2);
  const rng = createRng(L.seed).fork('choroid');
  const { a } = L;
  // 1. the ribbons, unioned on a mask
  const m = mask.ctx;
  m.setTransform(k, 0, 0, k, CH_PAD * k, CH_PAD * k);
  m.lineJoin = 'round';
  m.lineCap = 'round';
  m.strokeStyle = '#fff';
  const vortices: [number, number][] = [[-0.15, -0.15], [1.15, -0.15], [-0.15, 1.15], [1.15, 1.15]];
  const sd = L.seed % 9973;
  /** flow direction: toward the quadrant's vortex vein, meandering */
  const field = (x: number, y: number): number => {
    const vt = vortices[(x < 0.5 ? 0 : 1) + (y < 0.5 ? 0 : 2)]!;
    return Math.atan2(vt[1] - y, vt[0] - x) + (fbm(x * 4.5 + 3, y * 4.5, sd + 31, 2) - 0.5) * 2.6;
  };
  // evenly spaced streamlines: a ribbon runs until it leaves the field or meets
  // another one — where it joins it (the anastomoses that make the mesh)
  const CELL = 0.024;
  const GW = Math.ceil((1 + CH_PAD * 2) / CELL) + 2;
  const occ = new Int16Array(GW * GW);
  const cellOf = (x: number, y: number) => {
    const gx = Math.floor((x + CH_PAD) / CELL) + 1;
    const gy = Math.floor((y + CH_PAD) / CELL) + 1;
    return gx < 0 || gy < 0 || gx >= GW || gy >= GW ? -1 : gy * GW + gx;
  };
  const STEP = 0.009;
  const trace = (x: number, y: number, id: number, back: boolean): [number, number][] => {
    const pts: [number, number][] = [];
    let h = field(x, y) + (back ? Math.PI : 0);
    for (let s = 0; s < 150; s++) {
      let t = field(x, y) + (back ? Math.PI : 0);
      // never double back across a watershed between two vortices
      let d = t - h;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      t = h + Math.max(-0.35, Math.min(0.35, d));
      h = t;
      x += Math.cos(h) * STEP;
      y += Math.sin(h) * STEP;
      const c = cellOf(x, y);
      if (c < 0) break;
      pts.push([x, y]);
      const o = occ[c]!;
      if (o && o !== id) break; // merged into a neighbour
      occ[c] = id;
    }
    return pts;
  };
  const G = 20;
  const span = 1 + CH_PAD * 2;
  const order: [number, number][] = [];
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) order.push([gx, gy]);
  // visit the seed points in a shuffled order so long ribbons form everywhere, not row by row
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  let id = 0;
  for (const [gx, gy] of order) {
    const x = -CH_PAD + ((gx + rng.float(0.15, 0.85)) / G) * span;
    const y = -CH_PAD + ((gy + rng.float(0.15, 0.85)) / G) * span;
    const w = rng.float(0.14, 0.36) * U;
    const c0 = cellOf(x, y);
    if (c0 < 0 || occ[c0]) continue;
    id++;
    occ[c0] = id;
    const fwd = trace(x, y, id, false);
    const bwd = trace(x, y, id, true);
    const pts = bwd.reverse().concat([[x, y]], fwd);
    if (pts.length < 8) continue;
    // every third point is plenty for a smooth, gently waving ribbon
    const thin = pts.filter((_, i) => i % 3 === 0 || i === pts.length - 1);
    m.lineWidth = w;
    m.beginPath();
    smoothOpenPath(m, thin);
    m.stroke();
  }
  // 2. dark intervascular pigment with the ribbons opened in it, then the ribbons' own colour
  const ctx = off.ctx;
  ctx.fillStyle = 'rgba(70,22,8,0.44)';
  ctx.fillRect(0, 0, N, N);
  const soft = 'filter' in ctx;
  if (soft) ctx.filter = `blur(${(0.045 * U * k).toFixed(1)}px)`;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 0.9;
  ctx.drawImage(mask.canvas as CanvasImageSource, 0, 0);
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.globalCompositeOperation = 'source-in';
  m.fillStyle = 'rgb(222,112,50)';
  m.fillRect(0, 0, N, N);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.42;
  ctx.drawImage(mask.canvas as CanvasImageSource, 0, 0);
  if (soft) ctx.filter = 'none';
  // 3. the thick macular pigment (and luteal pigment) hides it at the posterior pole
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.setTransform(k, 0, 0, k, CH_PAD * k, CH_PAD * k);
  const r1 = (tig ? 2.6 : 5.5) * U;
  const g = ctx.createRadialGradient(a.fovea.x, a.fovea.y, 0, a.fovea.x, a.fovea.y, r1);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(tig ? 0.3 : 0.2, 'rgba(0,0,0,0.92)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(a.fovea.x, a.fovea.y, r1, 0, Math.PI * 2);
  ctx.fill();
  // release the scratch mask's bitmap straight away
  mask.canvas.width = 1;
  mask.canvas.height = 1;
  return remember(choroidCache, 5, key, off.canvas);
}

// ── nerve-fibre layer ─────────────────────────────────────────────────────────
export interface NflFibres {
  /** runs of world points (x0,y0,x1,y1,…) grouped by brightness */
  buckets: { alpha: number; runs: Float32Array[] }[];
  /** typical spacing between neighbouring fibres (world units) where they are densest */
  spacing: number;
}
const NFL_LEVELS = [0.012, 0.022, 0.034, 0.048, 0.066, 0.09];
const nflCache = new Map<string, NflFibres>();

/**
 * Nerve-fibre bundles along their anatomical course: the papillomacular
 * bundle runs straight to the fovea, the temporal fibres arch above and below
 * it and end on the horizontal raphe, the nasal fibres run straight in. They
 * are brightest where the layer is thickest — the superior and inferior poles
 * of the disc and the first two disc diameters of the arcades.
 */
export function nflFibres(L: FundusLayout): NflFibres {
  const key = `${L.seed}|${L.a.eye}|${L.swelling}`;
  const hit = nflCache.get(key);
  if (hit) return hit;
  const { a } = L;
  const rng = createRng(L.seed).fork('nfl');
  const rx = a.disc.rx / U;
  const ry = a.disc.ry / U;
  const rd = (rx + ry) / 2;
  // disc-local millimetres: +x temporal, +y inferior
  const fx = ((a.disc.x - a.fovea.x) * a.nasal) / U;
  const fy = (a.fovea.y - a.disc.y) / U;
  const N = 720;
  const rFull = rd * 5.5;
  const lists: number[][][] = NFL_LEVELS.map(() => []);
  for (let i = 0; i < N; i++) {
    const phi = ((i + rng.next()) / N) * Math.PI * 2 - Math.PI;
    const aa = Math.abs(phi);
    const sg = phi < 0 ? -1 : 1;
    const dx = Math.cos(phi);
    const dy = Math.sin(phi);
    const p0: [number, number] = [rx * dx, ry * dy];
    let p1: [number, number];
    let p2: [number, number];
    let p3: [number, number];
    let M: number;
    if (aa < 0.42) {
      // papillomacular bundle
      const t = aa / 0.42;
      const rho = 0.45 + 0.5 * t;
      const th = sg * t * 1.7;
      p3 = [fx - rho * Math.cos(th), fy + rho * Math.sin(th)];
      const chord = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
      p1 = [p0[0] + dx * chord * 0.35, p0[1] + dy * chord * 0.35];
      p2 = [p0[0] + (p3[0] - p0[0]) * 0.7, p0[1] + (p3[1] - p0[1]) * 0.7 + sg * 0.12 * chord * t];
      M = 9;
    } else if (aa < 1.75) {
      // arcuate fibres: over (or under) the macula, down onto the raphe
      const u = (aa - 0.42) / 1.33;
      const d = 0.5 + 10 * Math.pow(u, 1.6);
      p3 = [fx + d, fy + sg * 0.02];
      const chord = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
      p1 = [p0[0] + dx * chord * 0.4, p0[1] + dy * chord * 0.4];
      p2 = [p3[0] - 0.12 * d, fy + sg * (0.8 + 0.52 * d)];
      M = 22;
    } else {
      // nasal fibres: straight in, fanning a little
      const len = rng.float(5, 9);
      const bend = rng.float(-0.12, 0.12);
      p3 = [p0[0] + Math.cos(phi + bend) * len, p0[1] + Math.sin(phi + bend) * len];
      p1 = [p0[0] + dx * len * 0.33, p0[1] + dy * len * 0.33];
      p2 = [p0[0] + dx * len * 0.66, p0[1] + dy * len * 0.66];
      M = 8;
    }
    // bow-tie: thickest at the vertical poles, thinnest in the papillomacular sector
    const pole = Math.exp(-(((aa - 1.3) / 0.55) ** 2));
    const amp = (aa > 1.3 ? Math.max(0.22, 0.14 + 0.86 * pole) : 0.14 + 0.86 * pole) * rng.float(0.4, 1.35);
    // fibres join the layer at staggered distances, so the striae stay evenly spaced instead of crowding the margin
    const startR = rng.chance(rd / rFull) ? 0 : rng.float(rd, rFull);
    let run: number[] = [];
    let level = -1;
    const flush = () => {
      if (run.length >= 4 && level >= 0) lists[level]!.push(run);
      run = [];
    };
    for (let j = 0; j <= M; j++) {
      const t = j / M;
      const q = 1 - t;
      const x = q * q * q * p0[0] + 3 * q * q * t * p1[0] + 3 * q * t * t * p2[0] + t * t * t * p3[0];
      const y = q * q * q * p0[1] + 3 * q * q * t * p1[1] + 3 * q * t * t * p2[1] + t * t * t * p3[1];
      const r = Math.hypot(x, y);
      const al = r < startR ? 0 : 0.095 * amp * (0.03 + Math.exp(-Math.max(0, r - rd) / 3.4));
      let lv = -1;
      for (let b = 0; b < NFL_LEVELS.length; b++) if (al >= NFL_LEVELS[b]! * 0.8) lv = b;
      const wx = a.disc.x - a.nasal * x * U;
      const wy = a.disc.y + y * U;
      if (lv !== level) {
        // the shared point closes one run and opens the next
        if (level >= 0) run.push(wx, wy);
        flush();
        level = lv;
      }
      if (lv >= 0) run.push(wx, wy);
    }
    flush();
  }
  const out: NflFibres = {
    buckets: NFL_LEVELS.map((alpha, b) => ({ alpha, runs: lists[b]!.map((r) => Float32Array.from(r)) })),
    spacing: ((Math.PI * 2 * rFull) / N) * U,
  };
  return remember(nflCache, 6, key, out);
}
