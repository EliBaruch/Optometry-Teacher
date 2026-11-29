/**
 * The everted upper lid: giant papillae are painted on the superior tarsal plate and nowhere else,
 * and an eye whose state does not ask for eversion is painted exactly as before.
 */
import { describe, expect, it } from 'vitest';
import { buildFindings } from '@core';
import { drawEye } from './draw';
import { eyeStateFromFindings } from './findings';
import { EVERT_DOWNGAZE, eyeGeometry } from './geometry';
import { cobbleSites, drawEvertedTarsus, tarsalDepth } from './tarsal';
import { eyeState, type EyeState } from './types';

interface Call { op: string; args: unknown[]; fill?: unknown }

function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string | symbol, unknown> = { fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1 };
  const gradient = { addColorStop: () => undefined };
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    has: (_t, k) => k !== 'filter' && k !== 'roundRect',
    get: (_t, k) => {
      if (k in state) return state[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => gradient;
      if (k === 'createPattern' || k === 'getTransform' || k === 'roundRect') return undefined;
      return (...args: unknown[]) => { calls.push({ op: String(k), args, fill: state.fillStyle }); };
    },
    set: (_t, k, v) => { state[k] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const W = 1200;
const H = 700;
const paint = (s: EyeState) => { const r = recorder(); drawEye(r.ctx, W, H, s, 0); return JSON.stringify(r.calls); };

describe('an eye that is not everted is untouched', () => {
  it('findings never ask for eversion: the new field is absent from the mapped state', () => {
    for (const conjunctiva of [['giant-papillae'], ['papillae'], ['follicles'], ['normal']] as const) {
      const s = eyeStateFromFindings(buildFindings(20, { anterior: { OD: { conjunctiva: [...conjunctiva] } } }), 'OD');
      expect('upperLidEverted' in s).toBe(false);
      expect(s.giantPapillae).toBe(conjunctiva[0] === 'giant-papillae');
    }
  });

  it('keeps the geometry of every existing state (lid in place, lid drawn down, any gaze)', () => {
    for (const patch of [{}, { lowerLidDown: 1 }, { lidAperture: 0.6, gaze: { x: 0.4, y: -0.3 } }, { hordeolum: true, lidSwelling: 0.6 }] as Partial<EyeState>[]) {
      const s = eyeState({ ...patch, irisSeed: 9 });
      const g = eyeGeometry(W, H, s);
      expect(g.tarsus).toBeNull();
      expect(eyeGeometry(W, H, { ...s, upperLidEverted: 0 })).toEqual(g);
    }
    // the resting lid positions are the documented ones
    const g = eyeGeometry(W, H, eyeState());
    const peak = (pts: [number, number][], pick: (...v: number[]) => number) => (pick(...pts.map((p) => p[1])) - g.cy) / g.pxmm;
    expect(peak(g.upper, Math.min)).toBeCloseTo(-4.55, 1);
    expect(peak(g.lower, Math.max)).toBeCloseTo(5.5, 1);
  });

  it('paints the same picture with the field unset or zero, and never paints the tarsal plate', () => {
    for (const patch of [{ giantPapillae: true, papillae: true }, { lowerLidDown: 1, papillae: true, giantPapillae: true }, { follicles: true, lowerLidDown: 1 }] as Partial<EyeState>[]) {
      const s = eyeState({ ...patch, irisSeed: 5 });
      const ref = paint(s);
      expect(ref.length).toBeGreaterThan(1000);
      expect(paint({ ...s, upperLidEverted: 0 })).toBe(ref);
      expect(paint({ ...s, upperLidEverted: 1 })).not.toBe(ref);
    }
    const r = recorder();
    drawEvertedTarsus(r.ctx, eyeGeometry(W, H, eyeState({ giantPapillae: true })), eyeState({ giantPapillae: true }));
    expect(r.calls.length).toBe(0);
  });
});

describe('the everted upper lid', () => {
  const s = eyeState({ upperLidEverted: 1, irisSeed: 5 });
  const g = eyeGeometry(W, H, s);
  const mm = (p: [number, number]) => [(p[0] - g.cx) / g.pxmm, (p[1] - g.cy) / g.pxmm];

  it('flips the lid: the margin lies above the fold, the fold bounds the fissure, the eye looks down', () => {
    expect(g.tarsus).not.toBeNull();
    const { margin, fold } = g.tarsus!;
    expect(fold).toBe(g.upper);
    expect(margin.length).toBe(fold.length);
    const mid = Math.floor(margin.length / 2);
    expect(mm(margin[mid]!)[1]!).toBeLessThan(mm(fold[mid]!)[1]! - 6); // a plate of 6 mm or more centrally
    expect(mm(fold[mid]!)[1]!).toBeGreaterThan(-4.55); // the fold hangs lower than the resting lid margin
    // both edges are pinned at the canthi
    expect(margin[0]).toEqual(fold[0]);
    expect(margin[margin.length - 1]).toEqual(fold[fold.length - 1]);
    // down-gaze: the cornea has moved down, and an explicit steeper gaze is respected
    expect(g.iy).toBeGreaterThan(g.cy + g.pxmm * 3);
    expect(g.iy).toBe(eyeGeometry(W, H, eyeState({ gaze: { x: 0, y: EVERT_DOWNGAZE } })).iy);
    expect(eyeGeometry(W, H, { ...s, gaze: { x: 0, y: 0.9 } }).iy).toBeGreaterThan(g.iy);
  });

  it('measures depth across the plate from the lash line (0) to the fold (1)', () => {
    const x = g.cx;
    const top = g.tarsus!.margin[13]![1];
    const bottom = g.tarsus!.fold[13]![1];
    expect(tarsalDepth(g, x, (top + bottom) / 2)).toBeGreaterThan(0.3);
    expect(tarsalDepth(g, x, (top + bottom) / 2)).toBeLessThan(0.7);
    expect(Number.isNaN(tarsalDepth(g, x, bottom + g.pxmm))).toBe(true);
    expect(Number.isNaN(tarsalDepth(eyeGeometry(W, H, eyeState()), x, top))).toBe(true);
  });

  it('places giant papillae as cobblestones of 1 mm or more, deterministically, clear of the margin', () => {
    const a = cobbleSites(g, 5);
    expect(a).toEqual(cobbleSites(g, 5));
    expect(a).not.toEqual(cobbleSites(g, 6));
    expect(a.length).toBeGreaterThan(40);
    const across = a.map((c) => (c.r * 2) / g.pxmm);
    expect(across.reduce((x, y) => x + y, 0) / across.length).toBeGreaterThan(1);
    expect(Math.max(...across)).toBeLessThan(3);
    for (const c of a) {
      const v = tarsalDepth(g, c.x, c.y);
      expect(v).toBeGreaterThan(0.12);
      expect(c.poly.length).toBeGreaterThanOrEqual(3);
    }
    expect(cobbleSites(eyeGeometry(W, H, eyeState()), 5)).toEqual([]);
  });

  it('paints cobblestones only when giant papillae are present, a different plate for each finding', () => {
    const plate = (patch: Partial<EyeState>) => {
      const st = { ...s, ...patch };
      const r = recorder();
      drawEvertedTarsus(r.ctx, eyeGeometry(W, H, st), st);
      return r.calls;
    };
    const normal = plate({});
    const fine = plate({ papillae: true });
    const giant = plate({ giantPapillae: true });
    const foll = plate({ follicles: true });
    expect(normal.length).toBeGreaterThan(500);
    const pics = [normal, fine, giant, foll].map((c) => JSON.stringify(c));
    expect(new Set(pics).size).toBe(4);
    // cobble tops are the only pale salmon fills on the plate
    expect(fine.length).toBeGreaterThan(normal.length + 1000);
    expect(giant.length).toBeGreaterThan(normal.length);
  });

  it('draws in every lighting without ctx.filter or roundRect', () => {
    for (const lighting of ['room', 'penlight', 'slit', 'cobalt', 'dim'] as const) {
      expect(() => drawEye(recorder().ctx, 800, 450, { ...s, lighting, giantPapillae: true, papillae: true, follicles: true, discharge: 'stringy', hordeolum: true, lidMarginRed: true })).not.toThrow();
    }
  });
});
