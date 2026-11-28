import { describe, expect, it } from 'vitest';
import { buildFindings } from '@core';
import { FieldPainter, mireShift, RING_R } from './painter';
import { apparentOffset, endpointOf, mireWidth } from './optics';

interface Arc { x: number; y: number; r: number; lw: number }

/** A 2D context stand-in that records every arc with the line width it was stroked at. */
function mockCtx() {
  const arcs: Arc[] = [];
  const grad = { addColorStop() {} };
  const state: Record<string, unknown> = { lineWidth: 1 };
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k === 'arc') return (x: number, y: number, r: number) => arcs.push({ x, y, r, lw: t.lineWidth as number });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
      if (k in t) return t[k as string];
      return () => {};
    },
    set(t, k, v) { t[k as string] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, arcs };
}

const S = 600;
const DYE = 0.5;
const scene = (offset: number) => ({ t: 0, cx: 0, cy: 0, offset, dye: DYE, blink: 0, shot: 0, reduced: true });

/** Horizontal gap between the inner edges of the two semicircles: > 0 apart, 0 touching, < 0 overlapping. */
function innerGap(offset: number): number {
  const { ctx, arcs } = mockCtx();
  new FieldPainter().draw(ctx, S, buildFindings(40), 'OD', 'goldmann', scene(offset));
  const r = RING_R * S;
  const w = mireWidth(DYE) * r;
  // the two mire strokes (not the glow, not the thin reticle) at the ring radius
  const mires = arcs.filter((a) => Math.abs(a.r - r) < 1e-6 && Math.abs(a.lw - w) < 1e-6);
  expect(mires).toHaveLength(2);
  const [upper, lower] = mires as [Arc, Arc]; // drawn upper half first
  const ri = r - w / 2;
  // upper arc's left limb inner edge minus lower arc's right limb inner edge
  return (upper.x - ri) - (lower.x + ri);
}

describe('Goldmann mire geometry', () => {
  it('too little force: apart; at the true IOP: touching; too much force: overlapping', () => {
    const below = innerGap(apparentOffset(10, 18, 0, 0));
    const at = innerGap(apparentOffset(18, 18, 0, 0));
    const above = innerGap(apparentOffset(26, 18, 0, 0));
    expect(below).toBeGreaterThan(5);
    expect(Math.abs(at)).toBeLessThan(1e-6);
    expect(above).toBeLessThan(-5);
  });

  it('the drawn gap agrees in sign with endpointOf for every offset', () => {
    for (let off = -12; off <= 12; off += 0.5) {
      const gap = innerGap(off);
      const ep = endpointOf(off);
      if (ep === 'apart') expect(gap).toBeGreaterThan(0);
      if (ep === 'overlap') expect(gap).toBeLessThan(0);
    }
  });

  it('more force always brings the arcs closer, and they never swap sides', () => {
    let prev = Infinity;
    for (let off = -40; off <= 80; off += 2) {
      const P = mireShift(off, DYE, S);
      expect(P).toBeLessThanOrEqual(prev);
      expect(P).toBeGreaterThanOrEqual(0);
      prev = P;
    }
  });
});
