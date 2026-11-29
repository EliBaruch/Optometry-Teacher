/**
 * Offscreen layers for the eye painter. The eye is repainted every frame (blinks, micro-saccades,
 * pupil unrest), so everything expensive (skin texture, vessel trees, lesions) is painted once into
 * a cached canvas keyed by what it depends on, then blitted. The cache is bounded by a pixel
 * budget (least recently used layers go first). Without canvas support (tests) painters run directly.
 */
import { makeCanvas } from './color';
import { transformScale } from './iris';

type Surface = HTMLCanvasElement | OffscreenCanvas;
export interface Rect { x: number; y: number; w: number; h: number }
interface Entry { key: string; canvas: Surface; rect: Rect; k: number; px: number; used: number }

/** Total cached pixels allowed (≈ 4 bytes each). */
const BUDGET_PX = 14e6;
/** Largest single layer. */
const LAYER_MAX_PX = 2.6e6;

const entries: Entry[] = [];
let clock = 0;
let total = 0;

function drop(i: number): void {
  const [e] = entries.splice(i, 1);
  if (!e) return;
  total -= e.px;
  try {
    e.canvas.width = 0;
    e.canvas.height = 0;
  } catch {
    /* ignore */
  }
}

function evict(keep: Entry): void {
  while (total > BUDGET_PX && entries.length > 1) {
    let oldest = -1;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i] === keep) continue;
      if (oldest < 0 || entries[i]!.used < entries[oldest]!.used) oldest = i;
    }
    if (oldest < 0) break;
    drop(oldest);
  }
}

const contains = (a: Rect, b: Rect) => a.x <= b.x + 1e-3 && a.y <= b.y + 1e-3 && a.x + a.w >= b.x + b.w - 1e-3 && a.y + a.h >= b.y + b.h - 1e-3;
const same = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.h - b.h) < 0.01;

export interface LayerOptions {
  /**
   * The layer's content does not depend on `rect` (it is a window onto a larger picture): any
   * cached layer of this key that contains `rect` is reused, and a new one is painted `cover`
   * units larger on every side so that small movements keep hitting it.
   */
  cover?: number;
  /** Resolution multiplier (< 1 for content that is soft anyway). */
  res?: number;
  maxPx?: number;
}

/**
 * Draw `paint` through a cached layer. `paint` works in the current coordinate system and is told
 * the rect it must fill (`rect`, grown by `cover`); `key` must name everything it depends on apart
 * from the rect and the scale.
 */
export function drawLayer(ctx: CanvasRenderingContext2D, key: string, rect: Rect, paint: (c: CanvasRenderingContext2D, painted: Rect) => void, opts: LayerOptions = {}): void {
  if (!(rect.w > 0) || !(rect.h > 0)) return;
  let k = transformScale(ctx) * (opts.res ?? 1);
  const want = opts.cover ? { x: rect.x - opts.cover, y: rect.y - opts.cover, w: rect.w + opts.cover * 2, h: rect.h + opts.cover * 2 } : rect;
  const cap = Math.sqrt((opts.maxPx ?? LAYER_MAX_PX) / (want.w * want.h));
  if (k > cap) k = Math.max(0.05, Math.floor(cap * 20) / 20);
  const full = `${key}|${k}`;
  let hit: Entry | undefined;
  for (const e of entries) {
    if (e.key === full && (opts.cover ? contains(e.rect, rect) : same(e.rect, rect))) {
      hit = e;
      break;
    }
  }
  if (!hit) {
    const off = makeCanvas(Math.ceil(want.w * k), Math.ceil(want.h * k));
    if (!off) {
      ctx.save();
      paint(ctx, want);
      ctx.restore();
      return;
    }
    off.ctx.scale(k, k);
    off.ctx.translate(-want.x, -want.y);
    paint(off.ctx, want);
    // a moved window replaces the older windows of the same picture
    if (opts.cover) for (let i = entries.length - 1; i >= 0; i--) if (entries[i]!.key === full) drop(i);
    hit = { key: full, canvas: off.canvas, rect: want, k, px: off.canvas.width * off.canvas.height, used: 0 };
    entries.push(hit);
    total += hit.px;
    evict(hit);
  }
  hit.used = ++clock;
  const prev = ctx.imageSmoothingQuality;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(hit.canvas as CanvasImageSource, hit.rect.x, hit.rect.y, hit.canvas.width / hit.k, hit.canvas.height / hit.k);
  ctx.imageSmoothingQuality = prev;
}

/** Device pixels per unit of the current transform (not bucketed). */
function deviceScale(ctx: CanvasRenderingContext2D): number {
  try {
    const m = ctx.getTransform?.();
    if (m) {
      const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
      if (Number.isFinite(k) && k > 0) return k;
    }
  } catch {
    /* ignore */
  }
  return 1;
}

/**
 * Paint through a reduced-resolution scratch canvas and composite the result back: a portable
 * blur of about `blur` units (no ctx.filter), and an isolated group for `alpha` / erasing.
 * `paint` is told whether it really is isolated; when it is not (no canvas support) it draws
 * straight onto the target and must not erase. Meant for cached layers, not for every frame.
 */
export function softPaint(
  ctx: CanvasRenderingContext2D, rect: Rect, blur: number, paint: (c: CanvasRenderingContext2D, isolated: boolean) => void,
  alpha = 1, op: GlobalCompositeOperation = 'source-over',
): void {
  const k = deviceScale(ctx);
  const f = Math.max(1, blur * k * 1.7);
  const sc = k / f;
  const pad = Math.ceil(2 / sc * 100) / 100;
  const off = rect.w > 0 && rect.h > 0 ? makeCanvas(Math.ceil((rect.w + pad * 2) * sc), Math.ceil((rect.h + pad * 2) * sc)) : null;
  ctx.save();
  ctx.globalAlpha = ctx.globalAlpha * alpha;
  ctx.globalCompositeOperation = op;
  if (!off) {
    paint(ctx, false);
    ctx.restore();
    return;
  }
  off.ctx.scale(sc, sc);
  off.ctx.translate(-(rect.x - pad), -(rect.y - pad));
  paint(off.ctx, true);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(off.canvas as CanvasImageSource, rect.x - pad, rect.y - pad, off.canvas.width / sc, off.canvas.height / sc);
  ctx.restore();
  try {
    off.canvas.width = 0;
    off.canvas.height = 0;
  } catch {
    /* ignore */
  }
}
