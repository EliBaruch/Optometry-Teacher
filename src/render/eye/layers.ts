/**
 * Offscreen layers for the eye painter. The eye is repainted every frame (blinks, micro-saccades,
 * pupil unrest), so everything expensive (skin texture, vessel trees, lesions) is painted once into
 * a cached canvas keyed by what it depends on, then blitted. The cache is bounded by a pixel
 * budget (least recently used layers go first). Without canvas support (tests) painters run directly.
 */
import { makeCanvas, type Rect } from './color';

export type { Rect };
import { transformScale } from './iris';

type Surface = HTMLCanvasElement | OffscreenCanvas;
interface Entry { key: string; canvas: Surface; rect: Rect; k: number; px: number; used: number }

/** Total cached pixels allowed (≈ 4 bytes each). */
const BUDGET_PX = 16e6;
/** Largest single layer. */
const LAYER_MAX_PX = 3.2e6;
/** Most layers kept, whatever their size. */
const MAX_LAYERS = 40;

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
  while ((total > BUDGET_PX || entries.length > MAX_LAYERS) && entries.length > 1) {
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
  /**
   * Nudge the blit by less than half a device pixel so the layer lands exactly on the pixel grid
   * (when its scale matches): an unfiltered copy is several times cheaper than a resampled one.
   */
  snap?: boolean;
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
  // Blit. A layer that lands 1:1 on device pixels needs no filtering at all; otherwise bilinear is
  // enough unless the layer is being minified.
  const wasOn = ctx.imageSmoothingEnabled;
  const prev = ctx.imageSmoothingQuality;
  let exact = false;
  let minify = false;
  let dx = 0;
  let dy = 0;
  try {
    const m = ctx.getTransform?.();
    if (m && m.b === 0 && m.c === 0) {
      const px = hit.rect.x * m.a + m.e;
      const py = hit.rect.y * m.d + m.f;
      const sameScale = Math.abs(m.a - hit.k) < 1e-6 && Math.abs(m.d - hit.k) < 1e-6;
      if (sameScale && opts.snap) {
        dx = (Math.round(px) - px) / m.a;
        dy = (Math.round(py) - py) / m.d;
        exact = true;
      } else exact = sameScale && Math.abs(px - Math.round(px)) < 1e-3 && Math.abs(py - Math.round(py)) < 1e-3;
      minify = Math.min(Math.abs(m.a), Math.abs(m.d)) < hit.k * 0.8;
    }
  } catch {
    /* ignore */
  }
  ctx.imageSmoothingEnabled = !exact;
  ctx.imageSmoothingQuality = minify ? 'high' : 'low';
  ctx.drawImage(hit.canvas as CanvasImageSource, hit.rect.x + dx, hit.rect.y + dy, hit.canvas.width / hit.k, hit.canvas.height / hit.k);
  ctx.imageSmoothingEnabled = wasOn;
  ctx.imageSmoothingQuality = prev;
}
