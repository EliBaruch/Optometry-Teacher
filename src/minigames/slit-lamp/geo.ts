/** Small geometry helpers shared by the model and the painters (pure). */
import { ZOOM, type Mag } from './model';

export interface Pan { x: number; y: number }
export const PAN_LIMIT = { x: 16, y: 9.5 };

export const clampPan = (p: Pan): Pan => ({
  x: Math.max(-PAN_LIMIT.x, Math.min(PAN_LIMIT.x, p.x)),
  y: Math.max(-PAN_LIMIT.y, Math.min(PAN_LIMIT.y, p.y)),
});

/** Pixels per mm of the on-screen view of diameter `d` px. */
export const viewScale = (d: number, mag: Mag): number => (d / 34) * ZOOM[mag];

export function mmToScreen(x: number, y: number, pan: Pan, d: number, mag: Mag): { x: number; y: number } {
  const s = viewScale(d, mag);
  return { x: d / 2 + (x - pan.x) * s, y: d / 2 + (y - pan.y) * s };
}

export function screenToMm(sx: number, sy: number, pan: Pan, d: number, mag: Mag): { x: number; y: number } {
  const s = viewScale(d, mag);
  return { x: pan.x + (sx - d / 2) / s, y: pan.y + (sy - d / 2) / s };
}

/** One drawImage call: source rect in the world bitmap → destination rect on the view. */
export interface Blit { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }

/** The painted part of a world bitmap, in bitmap px. */
export interface Area { x: number; y: number; w: number; h: number }

/**
 * The painted part of a ws×ws world from drawEye: skin over ±16 mm about the eye centre `cy`
 * (render's fillAll) and the full width; the rows above and below stay transparent.
 */
export function skinAreaOf(cy: number, pxmm: number, ws: number): Area {
  const top = Math.ceil(Math.max(0, cy - 16 * pxmm));
  return { x: 0, y: top, w: ws, h: Math.floor(Math.min(ws, cy + 16 * pxmm)) - top };
}

/**
 * Draw list that fills a d×d view with the square crop (x0, y0, side) of a world bitmap whose
 * painted part is `area`. The world only spans about ±17 mm, but the pan range lets the view go past
 * it (at 10× the window is the whole bitmap, and pulling the lower lid down sends students far below
 * the eye), which used to leave a black strip. The part of the crop inside the painted area is drawn
 * as is; any part beyond an edge continues that edge's skin: a strip `edge.size` px wide taken
 * `edge.inset` px inside that edge (clear of its antialiasing), or the corner patch, stretched to the
 * ocular rim. The outer cells are listed first (`outer` = how many) and reach a pixel under the inner
 * one, so no seam shows. Pure.
 */
export function cropBlits(
  x0: number, y0: number, side: number, area: Area, d: number, edge = { inset: 1, size: 1 },
): { blits: Blit[]; outer: number } {
  const k = d / side;
  type Span = [from: number, to: number, src: number, srcSize: number, kind: -1 | 0 | 1];
  const spans = (a: number, b: number, lo: number, size: number): Span[] => {
    const hi = lo + size;
    const ia = Math.max(lo, Math.min(hi, a));
    const ib = Math.max(lo, Math.min(hi, b));
    const out: Span[] = [];
    if (ia > a) out.push([a, ia, lo + edge.inset, edge.size, -1]);
    if (ib > ia) out.push([ia, ib, ia, ib - ia, 0]);
    if (b > ib) out.push([ib, b, hi - edge.inset - edge.size, edge.size, 1]);
    return out;
  };
  // Along an edge strip, keep the source clear of the perpendicular edges' antialiasing too.
  const inset = (src: number, size: number, lo: number, len: number): [number, number] => {
    const a = Math.max(lo + edge.inset, Math.min(lo + len - edge.inset - edge.size, src));
    const b = Math.max(a + edge.size, Math.min(lo + len - edge.inset, src + size));
    return [a, b - a];
  };
  const outer: Blit[] = [];
  let inner: Blit | null = null;
  for (const [ya, yb, sy0, sh0, ky] of spans(y0, y0 + side, area.y, area.h)) {
    for (const [xa, xb, sx0, sw0, kx] of spans(x0, x0 + side, area.x, area.w)) {
      const [sx, sw] = kx === 0 && ky !== 0 ? inset(sx0, sw0, area.x, area.w) : [sx0, sw0];
      const [sy, sh] = ky === 0 && kx !== 0 ? inset(sy0, sh0, area.y, area.h) : [sy0, sh0];
      let dx = (xa - x0) * k;
      let dy = (ya - y0) * k;
      let dw = (xb - xa) * k;
      let dh = (yb - ya) * k;
      if (kx === 0 && ky === 0) { inner = { sx, sy, sw, sh, dx, dy, dw, dh }; continue; }
      if (kx === -1) dw += 1;
      if (kx === 1) { dx -= 1; dw += 1; }
      if (ky === -1) dh += 1;
      if (ky === 1) { dy -= 1; dh += 1; }
      outer.push({ sx, sy, sw, sh, dx, dy, dw, dh });
    }
  }
  return { blits: inner ? [...outer, inner] : outer, outer: outer.length };
}
