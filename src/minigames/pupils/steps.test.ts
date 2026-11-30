import { describe, expect, it } from 'vitest';
import { buildGuide } from '@ui-kit';
import { buildSteps, callDone, type StepState } from './steps';
import { emptyMeasures, type Swing } from './scoring';

const base: StepState = { room: 'bright', near: false, lit: null, dwell: 0, nearS: 0, measures: emptyMeasures(), swings: [], call: { side: null, grade: null } };
const steps = (o: Partial<StepState> = {}, locale: 'en' | 'he' = 'en') => buildSteps({ ...base, ...o }, locale);
const detail = (id: string, o: Partial<StepState> = {}, locale: 'en' | 'he' = 'en') => steps(o, locale).find((s) => s.id === id)!.detail ?? '';
const good: Swing = { from: 'OD', to: 'OS', dwell: 2.4, transit: 0.5 };

describe('pupil exam steps (PUP-4)', () => {
  it('the order is the list: light, dim, swinging flashlight, near, RAPD call', () => {
    expect(steps().map((s) => s.id)).toEqual(['light', 'dark', 'swing', 'near', 'call']);
    expect(buildGuide({ steps: steps() }).current?.id).toBe('light');
  });

  it('a step is done when its result exists', () => {
    const m = emptyMeasures();
    m.light = { OD: { mm: 3, settled: true } };
    expect(steps({ measures: m }).find((s) => s.id === 'light')!.done).toBe(false);
    m.light.OS = { mm: 3.5, settled: true };
    const l = steps({ measures: m }).find((s) => s.id === 'light')!;
    expect(l.done).toBe(true);
    expect(l.value).toBe('OD 3.0 · OS 3.5');
    expect(steps({ swings: [good, good] }).find((s) => s.id === 'swing')!.done).toBe(false);
    expect(steps({ swings: [good, good, good, { ...good, dwell: 1.5 }] }).find((s) => s.id === 'swing')!.done).toBe(true);
    expect(steps({ swings: [{ ...good, dwell: 1.9 }, { ...good, dwell: 1.9 }, { ...good, dwell: 1.9 }] }).find((s) => s.id === 'swing')!.done).toBe(false);
    expect(steps({ nearS: 1.9 }).find((s) => s.id === 'near')!.done).toBe(false);
    expect(steps({ nearS: 2 }).find((s) => s.id === 'near')!.done).toBe(true);
  });

  it('the RAPD call needs a grade when a side is named', () => {
    expect(callDone({ side: 'none', grade: null })).toBe(true);
    expect(callDone({ side: 'OS', grade: null })).toBe(false);
    expect(callDone({ side: 'OS', grade: 2 })).toBe(true);
    expect(detail('call', { call: { side: 'OS', grade: null } })).toMatch(/grade it/i);
  });
});

describe('pupil exam step details (PUP-5, PUP-6)', () => {
  it('state the hold times the game requires: 2 s on an eye, 2 s for the near target', () => {
    expect(detail('swing', { room: 'dim' })).toMatch(/at least 2 seconds/);
    expect(detail('near', { room: 'dim' })).toMatch(/at least 2 seconds/);
    expect(detail('dark', { room: 'dim' })).toMatch(/Pupils settled/);
    expect(detail('dark', { room: 'dim' })).toMatch(/about a second/);
  });

  it('says "hold longer" WHILE the light is held, then "swing now" once the hold is long enough', () => {
    expect(detail('swing', { room: 'dim', lit: 'OD', dwell: 0 })).toMatch(/Hold the light on OD a little longer/);
    expect(detail('swing', { room: 'dim', lit: 'OD', dwell: 2 })).toMatch(/Long enough. Now swing briskly to OS/);
    expect(detail('swing', { room: 'dim', lit: 'OS', dwell: 2.5 })).toMatch(/to OD/);
    expect(detail('near', { room: 'dim', near: true })).toMatch(/Keep the near target in/);
  });

  it('follows the room and the eye: lights first, then the other eye', () => {
    expect(detail('light', { room: 'dim' })).toMatch(/Press Lights on first/);
    const m = emptyMeasures();
    m.light = { OD: { mm: 3, settled: true } };
    expect(detail('light', { measures: m })).toMatch(/Now OS/);
    expect(detail('dark', { room: 'bright' })).toMatch(/Press Dim room first/);
    expect(detail('swing', { room: 'bright' })).toMatch(/Dim room first/);
    expect(detail('near', { room: 'bright' })).toMatch(/Dim room first/);
    expect(detail('swing', { room: 'dim', near: true })).toMatch(/Take the near target away/);
  });

  it('Hebrew edition: same logic in Hebrew, nobody titled a doctor', () => {
    expect(detail('swing', { room: 'dim', lit: 'OD', dwell: 0 }, 'he')).toContain('עוד קצת');
    expect(detail('swing', { room: 'dim' }, 'he').replace(/[\u2066-\u2069]/g, '')).toContain('2 שניות');
    for (const loc of ['en', 'he'] as const) {
      for (const o of [{}, { room: 'dim' as const }, { room: 'dim' as const, lit: 'OD' as const }]) {
        expect(JSON.stringify(steps(o, loc))).not.toMatch(/\bDoctor\b|\bDr\.|\bDoc\b|דוקטור|ד״ר/);
      }
    }
    expect(steps({}, 'he').every((s) => /[֐-׿]/.test(s.label))).toBe(true);
  });
});
