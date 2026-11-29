/**
 * The ocular never shows a black strip: at every magnification and every pan the lamp allows,
 * the crop of the world bitmap plus the continued skin beyond its painted edge covers the whole
 * view, and every source rect lies inside the painted part of the bitmap.
 */
import { describe, expect, it } from 'vitest';
import { eyeGeometry, eyeState } from '@render';
import { cropBlits, PAN_LIMIT, skinAreaOf, type Blit } from './geo';
import { MAGS, ZOOM } from './model';

const WS = 1200; // the painter's world bitmap
const D = 480; // ocular diameter, px
const geo = eyeGeometry(WS, WS, eyeState());
const area = skinAreaOf(geo.cy, geo.pxmm, WS);
const EDGE = { inset: 16, size: 16 };

function blitsFor(mag: (typeof MAGS)[number], px: number, py: number) {
  const side = WS / ZOOM[mag];
  return cropBlits(geo.ix + px * geo.pxmm - side / 2, geo.iy + py * geo.pxmm - side / 2, side, area, D, EDGE);
}
const covers = (b: Blit, x: number, y: number) => x >= b.dx - 1e-6 && x <= b.dx + b.dw + 1e-6 && y >= b.dy - 1e-6 && y <= b.dy + b.dh + 1e-6;

describe('slit-lamp view crop', () => {
  it('the painted skin spans ±16 mm about the eye, inside the bitmap', () => {
    expect(area.y).toBeGreaterThan(0);
    expect(area.y + area.h).toBeLessThanOrEqual(WS);
    expect(area.h / geo.pxmm).toBeGreaterThan(31.5);
  });

  const pans: [number, number][] = [];
  for (const x of [-PAN_LIMIT.x, 0, PAN_LIMIT.x]) for (const y of [-PAN_LIMIT.y, 0, PAN_LIMIT.y]) pans.push([x, y]);

  for (const mag of MAGS) {
    it(`covers the whole ocular at ${mag}× for every pan extreme (no black strip)`, () => {
      for (const [px, py] of pans) {
        const { blits, outer } = blitsFor(mag, px, py);
        expect(blits.length).toBeGreaterThan(0);
        for (let i = 0; i <= 24; i++) {
          for (let j = 0; j <= 24; j++) {
            const x = (i / 24) * D;
            const y = (j / 24) * D;
            if (!blits.some((b) => covers(b, x, y))) throw new Error(`${mag}× pan ${px},${py}: (${x},${y}) is uncovered`);
          }
        }
        blits.forEach((b, k) => {
          const lo = k < outer ? EDGE.inset : 0;
          expect(b.sx).toBeGreaterThanOrEqual(area.x + lo - 1e-9);
          expect(b.sy).toBeGreaterThanOrEqual(area.y + lo - 1e-9);
          expect(b.sx + b.sw).toBeLessThanOrEqual(area.x + area.w - lo + 1e-9);
          expect(b.sy + b.sh).toBeLessThanOrEqual(area.y + area.h - lo + 1e-9);
          expect(b.sw).toBeGreaterThan(0);
          expect(b.sh).toBeGreaterThan(0);
        });
      }
    });
  }

  it('a crop inside the painted skin is drawn as one plain blit', () => {
    const { blits, outer } = blitsFor(25, 0, 0);
    expect(outer).toBe(0);
    expect(blits).toHaveLength(1);
    expect(blits[0]!.dx).toBeCloseTo(0);
    expect(blits[0]!.dw).toBeCloseTo(D);
  });

  it('a far downward pan at 10× continues the skin below the painted edge', () => {
    const { blits, outer } = blitsFor(10, 0, PAN_LIMIT.y);
    expect(outer).toBeGreaterThan(0);
    const inner = blits[blits.length - 1]!;
    expect(inner.dy + inner.dh).toBeLessThan(D); // the bitmap alone would stop short of the rim
    expect(blits.slice(0, outer).some((b) => b.dy + b.dh >= D)).toBe(true);
  });
});

describe('fluorescein view crop', () => {
  it('uses the slit lamp crop: the whole view is covered at every magnification and pan extreme, from painted skin only', async () => {
    const { fluoWorldBlits } = await import('./fluo-paint');
    const pans: [number, number][] = [];
    for (const x of [-PAN_LIMIT.x, 0, PAN_LIMIT.x]) for (const y of [-PAN_LIMIT.y, 0, 1.2, PAN_LIMIT.y]) pans.push([x, y]);
    for (const mag of MAGS) {
      for (const [px, py] of pans) {
        const { blits, outer } = fluoWorldBlits({ x: px, y: py }, mag, D);
        // Exactly the draw list the slit lamp builds for the same view.
        expect(blits).toEqual(blitsFor(mag, px, py).blits);
        expect(outer).toBe(blitsFor(mag, px, py).outer);
        for (let i = 0; i <= 24; i++) {
          for (let j = 0; j <= 24; j++) {
            const x = (i / 24) * D;
            const y = (j / 24) * D;
            if (!blits.some((b) => covers(b, x, y))) throw new Error(`fluorescein ${mag}× pan ${px},${py}: (${x},${y}) is uncovered`);
          }
        }
        // No blit reads the transparent rows above and below the painted skin (that was the black strip).
        for (const b of blits) {
          expect(b.sy).toBeGreaterThanOrEqual(area.y - 1e-9);
          expect(b.sy + b.sh).toBeLessThanOrEqual(area.y + area.h + 1e-9);
          expect(b.sx).toBeGreaterThanOrEqual(-1e-9);
          expect(b.sx + b.sw).toBeLessThanOrEqual(WS + 1e-9);
        }
      }
    }
    // Panned right down at 10× the view reaches past the bitmap: the skin is continued to the rim.
    const low = fluoWorldBlits({ x: 0, y: PAN_LIMIT.y }, 10, D);
    expect(low.outer).toBeGreaterThan(0);
    expect(low.blits.slice(0, low.outer).some((b) => b.dy + b.dh >= D)).toBe(true);
  });
});
