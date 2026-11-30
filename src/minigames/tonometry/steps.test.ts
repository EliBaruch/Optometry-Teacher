import { describe, expect, it } from 'vitest';
import type { Eye } from '@core';
import { tonGuide, type TonGuideInput } from './steps';
import { S, fix } from './strings';
import type { EyeMeasure } from './scoring';

const m = (eye: Eye, reading: number): EyeMeasure => ({ eye, method: 'goldmann', reading, truth: reading, centreErr: 0, dye: 0.5, contactS: 5 });
const input = (over: Partial<TonGuideInput> = {}, locale: 'en' | 'he' = 'en'): TonGuideInput => ({
  method: 'goldmann', phase: 'prep', eye: 'OD', numbed: false, dye: 0, measures: {}, centred: { OD: false, OS: false }, centreErr: 0.6,
  shots: { OD: [], OS: [] }, quiz: false, quizAnswered: false, t: S[locale] as TonGuideInput['t'], fix: (s) => fix(locale, s), ...over,
});

describe('tonometry step model', () => {
  it('Goldmann: anaesthetic and dye first (both eyes), then centre and lock each eye', () => {
    const g = tonGuide(input());
    expect(g.steps.map((s) => s.id)).toEqual(['numb', 'dye', 'OD:centre', 'OD:lock', 'OS:centre', 'OS:lock']);
    expect(g.current!.id).toBe('numb');
  });

  it('the lock step says what to do next from the live picture (re-centre, dye, then turn the drum)', () => {
    const base = { phase: 'measure' as const, numbed: true, dye: 0.5, centred: { OD: true, OS: false } };
    expect(tonGuide(input({ ...base, centreErr: 0.05 })).current!.detail).toContain('Turn the drum');
    expect(tonGuide(input({ ...base, centreErr: 0.3 })).current!.detail).toContain('drifted off the gold target');
    expect(tonGuide(input({ ...base, centreErr: 0.05, dye: 0.9 })).current!.detail).toContain('too thick');
  });

  it('after one eye is locked the shell hands over to the other eye; nothing switches by itself (TON-5)', () => {
    const g = tonGuide(input({ phase: 'measure', numbed: true, dye: 0.5, measures: { OD: m('OD', 16) }, centred: { OD: true, OS: false } }));
    expect(g.current).toBeNull();
    expect(g.handover).toBe('OS');
    expect(g.missing.map((s) => s.id)).toEqual(['OS:centre', 'OS:lock']);
    expect(g.steps.find((s) => s.id === 'OD:lock')!.value).toBe('16 mmHg');
  });

  it('iCare: no anaesthetic or dye steps; six accepted shots per eye', () => {
    const g = tonGuide(input({ method: 'icare', phase: 'measure' }));
    expect(g.steps.map((s) => s.id)).toEqual(['OD:centre', 'OD:shots', 'OS:centre', 'OS:shots']);
    expect(g.current!.detail).toContain('dashed gold ring');
  });

  it('practice: the pressure question comes after both eyes', () => {
    const half = tonGuide(input({ phase: 'measure', numbed: true, measures: { OD: m('OD', 16) }, centred: { OD: true, OS: false }, quiz: true }));
    expect(half.handover).toBe('OS');
    const both = tonGuide(input({ phase: 'measure', numbed: true, eye: 'OS', measures: { OD: m('OD', 16), OS: m('OS', 17) }, centred: { OD: true, OS: true }, quiz: true }));
    expect(both.current!.id).toBe('quiz');
  });

  it('the words name the gold target the painter draws (TON-3), in both editions', () => {
    for (const loc of ['en', 'he'] as const) {
      const t = S[loc];
      expect(t.detailCentre).toMatch(loc === 'en' ? /gold target/ : /מטרה הזהובה/);
      expect(t.detailIcareCentre).toMatch(loc === 'en' ? /dashed gold ring/ : /הטבעת הזהובה המקווקווה/);
    }
  });
});
