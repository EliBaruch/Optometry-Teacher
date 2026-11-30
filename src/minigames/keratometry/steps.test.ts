import { describe, expect, it } from 'vitest';
import type { Keratometry } from '@core';
import { FOCUS } from './optics';
import { assessEye } from './scoring';
import { eyeSteps, type EyeState } from './steps';

const K = (k1: number, k2: number, axisK1: number, mires: Keratometry['mires'] = 'regular'): Keratometry => ({ k1, k2, axisK1, mires });
const state = (over: Partial<EyeState['ins']> = {}, rest: Partial<EyeState> = {}): EyeState => ({
  ins: { focus: 0, theta: 180, pH: 43, pV: 43, ...over },
  focusErr: 0,
  mires: null,
  touched: { focus: true, rot: true, h: true, v: true },
  ...rest,
});

describe('keratometry steps: done when achieved, by the scoring tolerances', () => {
  it('focus is done only inside the focus tolerance', () => {
    const k = K(43, 44.5, 180);
    expect(eyeSteps(k, state({}, { focusErr: FOCUS.tolerance })).focus).toBe(true);
    expect(eyeSteps(k, state({}, { focusErr: FOCUS.tolerance + 0.05 })).focus).toBe(false);
  });
  it('the axis is found on either principal meridian, within the cylinder-dependent tolerance', () => {
    const k = K(43, 44.5, 180); // 1.5 D: 5°
    expect(eyeSteps(k, state({ theta: 4 })).axis).toBe(true);
    expect(eyeSteps(k, state({ theta: 94 })).axis).toBe(true);
    expect(eyeSteps(k, state({ theta: 10 })).axis).toBe(false);
    // a spherical cornea has no axis to find
    expect(eyeSteps(K(43, 43.125, 30), state({ theta: 75 })).axis).toBe(true);
  });
  it('the drums are done at the K of the meridian they measure, never untouched', () => {
    const k = K(43, 44.5, 180);
    expect(eyeSteps(k, state({ theta: 180, pH: 43, pV: 44.5 }))).toMatchObject({ h: true, v: true });
    // rotated onto the steep meridian, the drums swap targets
    expect(eyeSteps(k, state({ theta: 90, pH: 44.5, pV: 43 }))).toMatchObject({ h: true, v: true });
    expect(eyeSteps(k, state({ theta: 180, pH: 43.25, pV: 44.5 })).h).toBe(false);
    expect(eyeSteps(k, state({ pH: 43, pV: 44.5 }, { touched: { focus: true, rot: true, h: false, v: false } })).h).toBe(false);
  });
  it('wavy mires that never fuse can still be measured, as the scoring allows', () => {
    const k = K(46, 49, 170, 'irregular');
    expect(eyeSteps(k, state({ theta: 170, pH: 46.25, pV: 48.75 }))).toMatchObject({ h: true, v: true, axis: true });
  });
  it('a reading whose steps are all done is scored as in focus, on axis and within K tolerance', () => {
    const k = K(42.5, 45, 15);
    const s = state({ theta: 15, pH: 42.5, pV: 45 }, { mires: 'regular', focusErr: 0.05 });
    const st = eyeSteps(k, s);
    expect(Object.values(st).every(Boolean)).toBe(true);
    const a = assessEye('OD', k, { ins: s.ins, focusErr: s.focusErr, mires: 'regular', touched: s.touched });
    expect(a.perfect).toBe(true);
  });
});
