import { describe, expect, it } from 'vitest';
import { buildGuide } from '@ui-kit';
import { TARGETS, type Target } from './model';
import { EMPTY_DRAFT, NO_SNAP, stepsFor, type Draft, type TgSnap } from './steps';
import { S } from './strings';

const summary = () => '12Δ base-out · esotropia';
const stepsOf = (tg: Target, o: { snap?: Partial<TgSnap>; draft?: Partial<Draft>; call?: boolean; on?: boolean; locale?: 'en' | 'he' } = {}) =>
  stepsFor(tg, { snap: { ...NO_SNAP, ...o.snap }, draft: { ...EMPTY_DRAFT, ...o.draft }, call: o.call ? { kind: 'ortho', dir: 'none', prism: null } : null, onInstrument: o.on ?? true }, o.locale ?? 'en', summary);

describe('cover test step list', () => {
  it('five steps per distance, in the order the test is done; Near is listed too', () => {
    const all = TARGETS.flatMap((tg) => stepsOf(tg, { on: tg === 'distance' }));
    expect(all.map((s) => s.id)).toEqual([
      'distance:cover', 'distance:alt', 'distance:name', 'distance:prism', 'distance:lock',
      'near:cover', 'near:alt', 'near:name', 'near:prism', 'near:lock',
    ]);
    // recording after Distance alone: the gate lists exactly Near's steps
    const g = buildGuide({ steps: TARGETS.flatMap((tg) => stepsOf(tg, {
      on: true,
      snap: tg === 'distance' ? { uOD: true, uOS: true, both: true, alt: 3, neut: true } : {},
      draft: tg === 'distance' ? { kind: 'tropia', dir: 'eso', eye: 'OS' } : {},
      call: tg === 'distance',
    })) });
    expect(g.missing.map((s) => s.id).every((id) => id.startsWith('near:'))).toBe(true);
    expect(g.missing.map((s) => s.label).join('|')).toContain('Near: cover and uncover each eye');
  });

  it('no movement: the prism step is not asked for, and the list can be completed (COV-2)', () => {
    const steps = stepsOf('distance', { snap: { uOD: true, uOS: true, both: true, alt: 2, neut: false }, draft: { kind: 'ortho' }, call: true });
    expect(steps.map((s) => s.id)).not.toContain('distance:prism');
    const g = buildGuide({ steps });
    expect(g.complete).toBe(true);
    expect(g.current).toBeNull();
  });

  it('before the player has named anything, the prism step is listed after naming', () => {
    const ids = stepsOf('distance').map((s) => s.id);
    expect(ids.indexOf('distance:name')).toBeLessThan(ids.indexOf('distance:prism'));
    expect(ids.indexOf('distance:prism')).toBeLessThan(ids.indexOf('distance:lock'));
  });

  it('the hold-then-uncover requirement is in the step detail, and follows which eye is done (COV-5)', () => {
    expect(stepsOf('distance')[0]!.detail).toMatch(/1 to 2 seconds/);
    expect(stepsOf('distance', { snap: { uOD: true } })[0]!.detail).toMatch(/OD done.*cover OS.*1 to 2 seconds.*uncover/);
    expect(stepsOf('distance', { snap: { uOS: true } })[0]!.detail).toMatch(/OS done.*cover OD/);
    expect(stepsOf('distance', { locale: 'he' })[0]!.detail).toContain('שנייה-שתיים');
  });

  it('a step is done when its result exists', () => {
    const s = stepsOf('near', { snap: { uOD: true, uOS: true, both: true, alt: 1 }, draft: { kind: 'phoria' } });
    expect(s.find((x) => x.id === 'near:cover')!.done).toBe(true);
    expect(s.find((x) => x.id === 'near:alt')!.done).toBe(false); // one swing is not enough
    expect(s.find((x) => x.id === 'near:name')!.done).toBe(false); // a phoria still needs its direction
    expect(stepsOf('near', { draft: { kind: 'phoria', dir: 'exo' } }).find((x) => x.id === 'near:name')!.done).toBe(true);
    expect(stepsOf('near', { draft: { kind: 'tropia', dir: 'eso' } }).find((x) => x.id === 'near:name')!.done).toBe(false);
    expect(stepsOf('near', { call: true }).find((x) => x.id === 'near:lock')!.value).toBe('12Δ base-out · esotropia');
  });

  it('on the other distance the only instruction is to switch', () => {
    for (const s of stepsOf('near', { on: false })) expect(s.detail).toContain('Test Near (33 cm)');
    for (const s of stepsOf('distance', { on: false })) expect(s.detail).toContain('Back to Distance (6 m)');
  });

  it('wording: both editions, nobody titled a doctor', () => {
    for (const loc of ['en', 'he'] as const) {
      const text = JSON.stringify(stepsOf('distance', { locale: loc })) + JSON.stringify(stepsOf('near', { locale: loc, on: false }));
      expect(text).not.toMatch(/\bDoctor\b|\bDr\.|\bDoc\b|דוקטור|ד״ר/);
    }
    expect(S.he.stepLock('רחוק')).toMatch(/[֐-׿]/);
  });
});
