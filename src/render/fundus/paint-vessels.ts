/**
 * Retinal vessel painting. Every vessel is filled as ONE tapered polygon with
 * smooth (Catmull-Rom → Bézier) edges, so there are no polyline kinks, joint
 * beads or blunt caps at any zoom; vessels of a kind and order are unioned
 * into a single fill per layer so translucent layers never double up where
 * trunks share a course. A blood column is built from nested fills — a faint
 * penumbra, the body, a darker axial core (veins) and the central light reflex
 * — with no blur filter and no outline. Also: venous beading, AV nicking (the
 * vein tapers and vanishes either side of a crossing arteriole), copper wiring
 * (a broad copper reflex INSIDE a still-red column) and CRAO box-carring.
 */
import { createRng } from '@core';
import { smoothOpenPath } from '../eye/color';
import type { FundusLayout } from './layout';
import { U } from './types';
import type { Vessel } from './vessels';

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];
export type Displace = (x: number, y: number) => Pt;

/** Arc length at each point. */
export function arcLengths(pts: readonly Pt[]): number[] {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return s;
}

/**
 * Append a tapered ribbon (closed sub-path) along `pts` with full widths `w`.
 * The start gets a round cap; the end a round cap scaled to its width (so a
 * tip tapered to ~0 ends in a point).
 */
export function taperPath(ctx: Ctx, pts: readonly Pt[], w: readonly number[]): void {
  const n = pts.length;
  if (n < 2) return;
  const left: Pt[] = [];
  const right: Pt[] = [];
  const tang: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(n - 1, i + 1)]!;
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    tang.push(t);
    const h = w[i]! / 2;
    const nx = -Math.sin(t) * h;
    const ny = Math.cos(t) * h;
    left.push([pts[i]![0] + nx, pts[i]![1] + ny]);
    right.push([pts[i]![0] - nx, pts[i]![1] - ny]);
  }
  ctx.moveTo(left[0]![0], left[0]![1]);
  smoothOpenPath(ctx, left, false);
  const te = tang[n - 1]!;
  ctx.arc(pts[n - 1]![0], pts[n - 1]![1], w[n - 1]! / 2, te + Math.PI / 2, te - Math.PI / 2, true);
  smoothOpenPath(ctx, right.slice().reverse(), false);
  const ts = tang[0]!;
  ctx.arc(pts[0]![0], pts[0]![1], w[0]! / 2, ts - Math.PI / 2, ts - Math.PI * 1.5, true);
  ctx.closePath();
}

/** Calibre modifiers: venous beading and AV nicking. */
function calibre(L: FundusLayout, v: Vessel, vi: number, s: readonly number[]): number[] {
  const out = v.w.slice();
  if (v.kind !== 'vein') return out;
  if (L.beads.length) {
    for (const b of L.beads) {
      // sausage-like dilatations and constrictions, one every 2–3 vessel widths
      let period = 0;
      for (let i = 0; i < out.length; i++) {
        const [x, y] = v.pts[i]!;
        const dd = Math.hypot(x - b.x, y - b.y);
        if (dd >= b.r) continue;
        if (!period) period = Math.max(0.2 * U, v.w[i]! * 2.8);
        const env = Math.sin((1 - dd / b.r) * Math.PI * 0.5);
        out[i] = out[i]! * (1 + 0.42 * Math.sin((s[i]! / period) * Math.PI * 2) * env);
      }
    }
  }
  if (L.post.vessels.avNicking) {
    const ratio = Math.max(0.35, Math.min(1, L.post.vessels.avRatio));
    for (const c of L.tree.crossings) {
      if (c.vein !== vi || !c.arteryOver) continue;
      const s0 = s[c.idx]!;
      // Gunn's sign: the vein is hidden for ~1.5 arteriole widths and tapers to a point either side
      const gap = Math.max(0.05 * U, v.w[c.idx]! * ratio * 0.75);
      const ramp = Math.max(v.w[c.idx]! * 2.6, 0.2 * U);
      for (let i = 0; i < out.length; i++) {
        const d = Math.abs(s[i]! - s0);
        if (d >= gap + ramp) continue;
        const t = Math.max(0, (d - gap) / ramp);
        out[i] = out[i]! * (0.06 + 0.94 * t * t * (3 - 2 * t));
      }
    }
  }
  return out;
}

/** Tip taper over the last stretch of a vessel so small branches fade to a point. */
function tipTaper(s: readonly number[], depth: number): number[] {
  const total = s[s.length - 1] || 1;
  const span = Math.min(total * (depth === 0 ? 0.12 : 0.3), 1.2 * U);
  return s.map((si) => {
    const rem = total - si;
    if (rem >= span) return 1;
    const t = rem / span;
    return 0.12 + 0.88 * t * t * (3 - 2 * t);
  });
}

/** Everything about a vessel that does not depend on the view: cached per layout. */
interface Prep {
  v: Vessel;
  s: number[];
  cal: number[];
  tip: number[];
  box: [number, number, number, number];
  /** box-carring blood columns: [s0, s1] arc-length ranges, if segmented */
  columns?: [number, number][];
}
interface Prepared extends Prep {
  pts: Pt[];
  w: number[];
}

/** Which vessels show box-carring and where the blood columns lie. */
function boxCarring(v: Vessel, vi: number, s: readonly number[], seed: number): [number, number][] | undefined {
  if (v.depth > 1) return undefined;
  const rng = createRng(seed).fork(`box-${vi}`);
  const p = v.depth === 0 ? (v.kind === 'artery' ? 0.55 : 0.45) : 0.15;
  if (!rng.chance(p)) return undefined;
  const total = s[s.length - 1]!;
  const a0 = total * rng.float(0.12, 0.3);
  const a1 = Math.min(total * rng.float(0.5, 0.8), a0 + rng.float(2.5, 5) * U);
  const cols: [number, number][] = [[0, a0]];
  let x = a0 + rng.float(0.04, 0.1) * U;
  while (x < a1) {
    const len = rng.float(0.12, 0.55) * U;
    cols.push([x, Math.min(a1, x + len)]);
    x += len + rng.float(0.05, 0.17) * U;
  }
  cols.push([Math.max(x, a1), total]);
  return cols;
}

const prepCache = new WeakMap<FundusLayout, Prep[]>();
function prepare(L: FundusLayout): Prep[] {
  const hit = prepCache.get(L);
  if (hit) return hit;
  const seg = !!L.post.vessels.segmentation;
  const out = L.tree.vessels.map((v, vi): Prep => {
    const s = arcLengths(v.pts as Pt[]);
    const cal = calibre(L, v, vi, s);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let wMax = 0;
    for (let i = 0; i < v.pts.length; i++) {
      const [x, y] = v.pts[i]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (cal[i]! > wMax) wMax = cal[i]!;
    }
    return { v, s, cal, tip: tipTaper(s, v.depth), box: [x0 - wMax, y0 - wMax, x1 + wMax, y1 + wMax], columns: seg ? boxCarring(v, vi, s, L.seed) : undefined };
  });
  prepCache.set(L, out);
  return out;
}

function slice(p: Prepared, s0: number, s1: number): { pts: Pt[]; w: number[] } {
  const pts: Pt[] = [];
  const w: number[] = [];
  for (let i = 0; i < p.pts.length; i++) {
    if (p.s[i]! < s0 || p.s[i]! > s1) continue;
    pts.push(p.pts[i]!);
    w.push(p.w[i]!);
  }
  return { pts, w };
}

export interface VesselPaintOptions {
  onlyKind?: 'artery' | 'vein';
  /** override body colour (e.g. detached retina) */
  tint?: { vein: string; artery: string };
  /** warp the course (e.g. over detachment folds) */
  displace?: Displace;
  /** draw the central light reflexes (default true) */
  reflex?: boolean;
  /** visible world rectangle [x0, y0, x1, y1]: vessels wholly outside it are skipped */
  bounds?: readonly [number, number, number, number];
}

const smooth01 = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function paintVessels(ctx: Ctx, L: FundusLayout, S: number, o: VesselPaintOptions = {}): void {
  const vs = L.post.vessels;
  const minW = 0.6 / S;
  const b = o.bounds;
  const pad = 0.02;
  const prepared: Prepared[] = [];
  for (const p of prepare(L)) {
    if (o.onlyKind && p.v.kind !== o.onlyKind) continue;
    if (p.v.depth === 3 && S < 420) continue; // twigs are a small fraction of a pixel in thumbnails
    if (b && (p.box[2] < b[0] - pad || p.box[0] > b[2] + pad || p.box[3] < b[1] - pad || p.box[1] > b[3] + pad)) continue;
    const floor = minW * (p.v.depth === 0 ? 1 : p.v.depth === 3 ? 0.7 : 0.8);
    prepared.push({
      ...p,
      pts: o.displace ? p.v.pts.map(([x, y]) => o.displace!(x, y)) : (p.v.pts as Pt[]),
      w: p.cal.map((wi, i) => Math.max(floor, wi) * p.tip[i]!),
    });
  }
  const layer = (kind: 'artery' | 'vein', depths: readonly number[], scale: number, style: string, skipSeg = false) => {
    ctx.beginPath();
    for (const p of prepared) {
      if (p.v.kind !== kind || !depths.includes(p.v.depth)) continue;
      if (skipSeg && p.columns) continue;
      taperPath(ctx, p.pts, scale === 1 ? p.w : p.w.map((x) => x * scale));
    }
    ctx.fillStyle = style;
    ctx.fill();
  };
  /**
   * The central light reflex: a ribbon `frac` of the column wide, drawn only
   * where the column is wide enough on screen to hold it (a reflex on a
   * hairline reads as a pale thread with no blood column around it).
   */
  const reflex = (kind: 'artery' | 'vein', depths: readonly number[], frac: number, style: string, minPx: number, trim: number) => {
    ctx.beginPath();
    for (const p of prepared) {
      if (p.v.kind !== kind || !depths.includes(p.v.depth) || p.columns) continue;
      let run: Pt[] = [];
      let rw: number[] = [];
      const flush = () => {
        if (run.length >= 3) taperPath(ctx, run, rw);
        run = [];
        rw = [];
      };
      for (let i = 0; i < p.pts.length; i++) {
        // light reflexes start a little way out of the cup, and fade in
        const g = smooth01(minPx, minPx * 1.7, p.w[i]! * S) * smooth01(trim, trim * 1.5, p.s[i]!);
        if (g <= 0.02) { flush(); continue; }
        run.push(p.pts[i]!);
        rw.push(p.w[i]! * frac * g);
      }
      flush();
    }
    ctx.fillStyle = style;
    ctx.fill();
  };
  const copper = !!vs.copperWiring;
  const congested = !!vs.venousDilation;
  ctx.save();
  for (const kind of ['vein', 'artery'] as const) {
    if (o.onlyKind && kind !== o.onlyKind) continue;
    const vein = kind === 'vein';
    if (!o.tint) {
      // penumbra: the blood column seen through the slightly scattering retina (soft edge, not an outline)
      layer(kind, [0, 1, 2], 1.34, vein ? 'rgba(96,16,8,0.07)' : 'rgba(170,44,22,0.06)');
      layer(kind, [0, 1, 2], 1.15, vein ? 'rgba(104,18,8,0.14)' : 'rgba(180,46,24,0.12)');
    }
    for (const [depth, fade] of [[0, 1], [1, 0.95], [2, 0.86], [3, 0.7]] as const) {
      const body = o.tint
        ? (vein ? o.tint.vein : o.tint.artery)
        : vein
          ? (congested ? `rgba(104,16,10,${fade})` : `rgba(122,24,12,${fade})`)
          : copper
            // sclerosed wall: still a red column, a shade more copper
            ? `rgba(186,72,36,${Math.max(0.94, fade)})`
            : `rgba(196,52,30,${fade})`;
      layer(kind, [depth], 1, body, true);
    }
    // segmented vessels: the pale, near-empty wall, then irregular columns of dark blood
    for (const p of prepared) {
      if (p.v.kind !== kind || !p.columns) continue;
      ctx.beginPath();
      taperPath(ctx, p.pts, p.w.map((x) => x * 1.05));
      ctx.fillStyle = vein ? 'rgba(204,138,118,0.5)' : 'rgba(214,150,126,0.45)';
      ctx.fill();
      ctx.beginPath();
      for (const [a, c] of p.columns) {
        const sl = slice(p, a, c);
        if (sl.pts.length >= 2) taperPath(ctx, sl.pts, sl.w.map((x) => x * 0.92));
      }
      ctx.fillStyle = vein ? 'rgba(96,14,10,0.95)' : 'rgba(156,36,24,0.92)';
      ctx.fill();
    }
    if (o.tint) continue;
    // a round column is thickest, so darkest, along its axis
    if (vein) {
      layer('vein', [0, 1, 2], 0.78, congested ? 'rgba(70,6,6,0.28)' : 'rgba(92,10,6,0.2)', true);
      layer('vein', [0, 1], 0.5, congested ? 'rgba(70,6,6,0.3)' : 'rgba(92,10,6,0.22)', true);
    }
    if (o.reflex === false) continue;
    const trim = (L.a.disc.ry * Math.max(0.3, L.cup.verticalCdr)) * 1.1;
    if (vein) reflex('vein', [0, 1], 0.18, 'rgba(240,150,130,0.25)', 2.2, trim);
    else if (copper) {
      // the thickened wall reflects a broad copper stripe — always narrower than the blood column
      reflex('artery', [0, 1, 2], 0.62, 'rgba(214,128,62,0.5)', 1.5, trim);
      reflex('artery', [0, 1, 2], 0.42, 'rgba(228,160,86,0.85)', 1.5, trim);
    } else {
      reflex('artery', [0, 1, 2], 0.56, 'rgba(226,98,58,0.24)', 1.5, trim);
      reflex('artery', [0, 1, 2], 0.22, 'rgba(255,196,156,0.4)', 1.5, trim);
    }
  }
  ctx.restore();
}
