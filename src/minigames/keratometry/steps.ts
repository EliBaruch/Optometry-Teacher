/**
 * What each step of a keratometry reading has ACHIEVED, for the guidance. Pure.
 * A step is done when its result exists (image in focus, instrument on a principal meridian,
 * the signs superimposed), never because its control was touched. "Achieved" uses the game's own
 * scoring tolerances (scoring.ts), so a ticked step is one the debrief will not call missed.
 */
import type { Keratometry } from '@core';
import { axisDiff, FOCUS, normalizeK, type Instrument, type MireGrade } from './optics';
import { axisTolerance, kTolerance } from './scoring';

export interface EyeSteps {
  focus: boolean;
  axis: boolean;
  h: boolean;
  v: boolean;
  mires: boolean;
}

export interface EyeState {
  ins: Instrument;
  /** instrument focus − the eye's focus, mm */
  focusErr: number;
  mires: MireGrade | null;
  touched: { focus: boolean; rot: boolean; h: boolean; v: boolean };
}

const EPS = 1e-9;

export function eyeSteps(truthRaw: Keratometry, s: EyeState): EyeSteps {
  const k = normalizeK(truthRaw);
  const tol = axisTolerance(k.k2 - k.k1);
  // distance (deg) from the instrument's horizontal pointer to the flat and to the steep meridian
  const toFlat = axisDiff(s.ins.theta, k.axisK1);
  const toSteep = axisDiff(s.ins.theta, k.axisK1 + 90);
  // a cornea too spherical for an axis to mean anything is on a principal meridian at any rotation
  const axis = tol === null || Math.min(toFlat, toSteep) <= tol + EPS;
  // each drum measures the principal meridian its pointer sits nearest to
  const hTarget = toFlat <= toSteep ? k.k1 : k.k2;
  const vTarget = toFlat <= toSteep ? k.k2 : k.k1;
  const kTol = kTolerance(k.mires);
  // an untouched drum is not a measurement (scoring gives no K credit without one)
  const drums = s.touched.h || s.touched.v;
  return {
    focus: Math.abs(s.focusErr) <= FOCUS.tolerance + EPS,
    axis,
    h: drums && Math.abs(s.ins.pH - hTarget) <= kTol + EPS,
    v: drums && Math.abs(s.ins.pV - vTarget) <= kTol + EPS,
    mires: s.mires !== null,
  };
}
