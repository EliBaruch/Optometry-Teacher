/**
 * The four clinical mapping fixes of the anterior-segment realism pass:
 *  1. giant papillae are never painted on the lower palpebral conjunctiva;
 *  2. a pseudodendrite is not painted as an HSV dendrite (no terminal bulbs, weak stain);
 *  3. pannus is superior peripheral vessels crossing the limbus, not a whole-cornea haze;
 *  4. a residual rust ring without a foreign body has no metal speck.
 */
import { describe, expect, it } from 'vitest';
import { buildFindings } from '@core';
import { drawCornealFindings, drawStain } from './cornea';
import { pannusVessels } from './features';
import { eyeStateFromFindings } from './findings';
import { eyeGeometry } from './geometry';
import { drawPalpebralConj } from './palpebral';
import { eyeState, type EyeState } from './types';

interface Call { op: string; args: unknown[]; fill?: unknown; stroke?: unknown }

/** A canvas context stand-in that records every call (with the fill/stroke style current at the time). */
function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string | symbol, unknown> = { fillStyle: '#000', strokeStyle: '#000' };
  const gradient = { addColorStop: () => undefined };
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    has: (_t, k) => k !== 'filter',
    get: (_t, k) => {
      if (k in state) return state[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => gradient;
      return (...args: unknown[]) => { calls.push({ op: String(k), args, fill: state.fillStyle, stroke: state.strokeStyle }); };
    },
    set: (_t, k, v) => { state[k] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const PXMM = 30;
const R = 5.75 * PXMM;
const corneal = (s: EyeState) => { const r = recorder(); drawCornealFindings(r.ctx, s, PXMM, R); return r.calls; };
const stain = (s: EyeState) => { const r = recorder(); drawStain(r.ctx, s, PXMM, R, 0); return r.calls; };
const alphaOf = (style: unknown) => Number(/rgba\([^)]*,\s*([\d.]+)\)/.exec(String(style))?.[1] ?? 1);

describe('giant papillae stay off the lower lid', () => {
  it('maps the sign but paints the pulled-down lower lid exactly as a fine papillary reaction', () => {
    const f = buildFindings(14, { anterior: { OD: { conjunctiva: ['giant-papillae'] } } });
    const s = eyeStateFromFindings(f, 'OD');
    expect(s.giantPapillae).toBe(true);
    const base = eyeState({ lowerLidDown: 1, papillae: true, redness: 0.45, irisSeed: 5 });
    const g = eyeGeometry(1200, 700, base);
    const fine = recorder();
    drawPalpebralConj(fine.ctx, g, base);
    const giant = recorder();
    drawPalpebralConj(giant.ctx, g, { ...base, giantPapillae: true });
    expect(fine.calls.length).toBeGreaterThan(100);
    expect(JSON.stringify(giant.calls)).toBe(JSON.stringify(fine.calls));
  });
});

describe('pseudodendrite is not an HSV dendrite', () => {
  it('maps to a bulb-less, raised, poorly staining branching lesion', () => {
    const f = buildFindings(70, { anterior: { OD: { cornea: ['pseudodendrite'] } } });
    const s = eyeStateFromFindings(f, 'OD');
    expect(s.dendrite).toBe(true);
    expect(s.pseudodendrite).toBe(true);
    const hsv = eyeStateFromFindings(buildFindings(40, { anterior: { OD: { cornea: ['dendrite'] } } }), 'OD');
    expect(hsv.pseudodendrite).toBe(false);
  });

  it('draws terminal bulbs only for the HSV dendrite, in white light and under cobalt', () => {
    const hsv = eyeState({ dendrite: true, irisSeed: 9 });
    const pseudo = { ...hsv, pseudodendrite: true };
    // small arcs only (the cobalt layer clips itself to the cornea with one big arc)
    const arcs = (c: Call[]) => c.filter((x) => x.op === 'arc' && (x.args[2] as number) < R * 0.5).length;
    expect(arcs(corneal(hsv))).toBeGreaterThan(0);
    expect(arcs(corneal(pseudo))).toBe(0);
    const cobalt = { lighting: 'cobalt' as const, stain: 'dendritic' as const };
    expect(arcs(stain({ ...hsv, ...cobalt }))).toBeGreaterThan(0);
    expect(arcs(stain({ ...pseudo, ...cobalt }))).toBe(0);
    // and it stains weakly: the brightest line stroke is much fainter
    const peak = (c: Call[]) => Math.max(...c.filter((x) => x.op === 'stroke').map((x) => alphaOf(x.stroke)));
    expect(peak(stain({ ...pseudo, ...cobalt }))).toBeLessThan(peak(stain({ ...hsv, ...cobalt })) * 0.5);
  });
});

describe('pannus is superior and peripheral', () => {
  it('no longer hazes the whole cornea', () => {
    const s = eyeStateFromFindings(buildFindings(30, { anterior: { OD: { cornea: ['pannus'] } } }), 'OD');
    expect(s.cornealHaze).toBe(0);
    expect(s.pannus).toBe(true);
  });

  it('runs its vessels from beyond the upper limbus 1–3 mm onto the cornea, between 10 and 2 o’clock', () => {
    const vessels = pannusVessels(11);
    expect(vessels.length).toBeGreaterThan(15);
    const trunks = vessels.filter((v) => Math.hypot(...v.pts[0]!) > 5.75);
    expect(trunks.length).toBeGreaterThan(15);
    for (const v of vessels) {
      for (const [x, y] of v.pts) {
        expect(y).toBeLessThan(-1.5); // superior
        expect(Math.atan2(y, x)).toBeLessThan(-Math.PI / 2 + 1.3);
        expect(Math.atan2(y, x)).toBeGreaterThan(-Math.PI / 2 - 1.3);
      }
    }
    for (const v of trunks) {
      const tip = Math.hypot(...v.pts[v.pts.length - 1]!);
      expect(tip).toBeLessThan(5.75 - 0.5);
      expect(tip).toBeGreaterThan(5.75 - 3.05);
    }
  });
});

describe('a residual rust ring has no metal speck', () => {
  const speck = (c: Call[]) => c.some((x) => x.op === 'fill' && (x.fill === '#1c130e' || x.fill === '#120c08'));

  it('keeps the ring but not the foreign body when only the ring is charted', () => {
    const ring = eyeStateFromFindings(buildFindings(40, { anterior: { OD: { cornea: ['rust-ring'] } } }), 'OD');
    expect(ring.rustRing).toBe(true);
    expect(ring.foreignBody).toBe(false);
    const both = eyeStateFromFindings(buildFindings(40, { anterior: { OD: { cornea: ['foreign-body', 'rust-ring'] } } }), 'OD');
    expect(both.foreignBody).toBe(true);
    expect(both.rustRing).toBe(true);
  });

  it('paints the speck only with a foreign body, in white light and under cobalt', () => {
    const ring = eyeState({ rustRing: true, irisSeed: 4 });
    const fb = { ...ring, foreignBody: true };
    expect(corneal(ring).length).toBeGreaterThan(0);
    expect(speck(corneal(ring))).toBe(false);
    expect(speck(corneal(fb))).toBe(true);
    expect(speck(stain({ ...ring, lighting: 'cobalt' }))).toBe(false);
    expect(speck(stain({ ...fb, lighting: 'cobalt', stain: 'focal' }))).toBe(true);
  });
});
