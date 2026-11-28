import { describe, expect, it } from 'vitest';
import {
  EMPTY_REPEATS, TECH_SKILL_CREDIT, abandonRun, advanceRun, beginRun, buildFindings, createEventBus, createRng, createSaveService, createServices,
  diagnosesWithCases, formatRx, formatSnellen, learningQuality, masteryStars, memoryStorage, noteRepeat, parTimeSec, playableDiagnosisIds,
  repeatFactor, repeatsToday, scoreCase,
  type ClinicalCase, type GameEvents, type MiniGameResult, type ModeModule, type ScoreInput, type TestId,
} from './index';

const kase: ClinicalCase = {
  id: 'test-aac', difficulty: 3, tags: [], chiefComplaint: 'My eye hurts and I see halos',
  patient: { name: 'T', age: 64, sex: 'F', avatar: { skin: 2, hair: 'bob', hairColor: '#999', irisColor: '#553', outfit: '#345' } },
  history: [
    { id: 'h1', category: 'symptoms', q: 'Halos?', a: 'Yes', relevance: 'key' },
    { id: 'h2', category: 'social', q: 'Pets?', a: 'A cat', relevance: 'red-herring' },
  ],
  findings: buildFindings(64, { iop: { OD: 52 } }),
  essentialTests: ['tonometry', 'slit-lamp'], helpfulTests: ['visual-acuity'],
  diagnosis: 'acute-angle-closure', differentials: ['anterior-uveitis'], urgency: 'emergency',
  management: 'Refer', teachingPoints: [],
};

describe('core', () => {
  it('event bus isolates throwing handlers', () => {
    const bus = createEventBus();
    let got = 0;
    bus.on('toast', () => { throw new Error('boom'); });
    bus.on('toast', () => { got++; });
    bus.emit('toast', { message: 'x' });
    expect(got).toBe(1);
  });

  it('rng is deterministic', () => {
    expect(createRng('a').next()).toBe(createRng('a').next());
    expect(createRng('a').next()).not.toBe(createRng('b').next());
  });

  it('buildFindings deep-merges a sparse patch', () => {
    const f = buildFindings(64, { iop: { OD: 52 } });
    expect(f.iop.OD).toBe(52);
    expect(f.iop.OS).toBe(15);
    expect(f.refraction.OD.add).toBe(2.5);
  });

  it('formats acuity and refraction', () => {
    expect(formatSnellen(0)).toBe('20/20');
    expect(formatSnellen(1)).toBe('20/200');
    expect(formatSnellen(0.3)).toBe('20/40');
    expect(formatRx({ sphere: -2.25, cylinder: -0.75, axis: 90 })).toBe('−2.25 −0.75 × 090');
  });

  it('save slots persist and reload', () => {
    const storage = memoryStorage();
    const a = createSaveService(storage, 0);
    a.slot('x', { n: 1 }).set({ n: 5 });
    const b = createSaveService(storage, 0);
    expect(b.slot('x', { n: 1 }).get().n).toBe(5);
  });

  it('scores a perfect case highly and a wrong one low', () => {
    const base = { kase, testsDone: {
      tonometry: { testId: 'tonometry' as const, accuracy: 1, timeMs: 1000, findings: [] },
      'slit-lamp': { testId: 'slit-lamp' as const, accuracy: 1, timeMs: 1000, findings: [] },
    }, askedQuestions: ['h1'], elapsedSec: 30, hintsUsed: 0 };
    const good = scoreCase({ ...base, diagnosisId: 'acute-angle-closure', urgency: 'emergency' });
    expect(good.grade).toBe('S');
    expect(good.perfect).toBe(true);
    const bad = scoreCase({ ...base, diagnosisId: 'anterior-uveitis', urgency: 'routine' });
    expect(bad.diagnosisCorrect).toBe(false);
    expect(['D', 'F']).toContain(bad.grade);
  });

  it('case session emits lifecycle events', () => {
    const s = createServices();
    s.registries.cases.register(kase);
    const seen: string[] = [];
    s.bus.onAny((e) => seen.push(e));
    s.session.start(kase, 'shift');
    s.session.ask('h1');
    s.session.submit('acute-angle-closure', 'emergency');
    expect(seen).toEqual(['case:started', 'history:asked', 'diagnosis:submitted', 'case:completed']);
  });
});

/* ── Scoring must reward the clinical work ───────────────────────────────── */

const part = (b: ReturnType<typeof scoreCase>, id: string) => b.parts.find((p) => p.id === id)!.points;
const manual = (testId: TestId, accuracy: number): MiniGameResult => ({ testId, accuracy, timeMs: 30_000, findings: [] });
const tech = (testId: TestId, accuracy = TECH_SKILL_CREDIT): MiniGameResult => ({ testId, accuracy, timeMs: 0, findings: [], autoRun: true });
/** Everything right except what `over` changes: correct diagnosis and urgency, the key question asked, inside par. */
const run = (over: Partial<ScoreInput>) =>
  scoreCase({ kase, diagnosisId: 'acute-angle-closure', urgency: 'emergency', testsDone: {}, askedQuestions: ['h1'], elapsedSec: 30, hintsUsed: 0, ...over });
const byHand = (accuracy: number) => ({ tonometry: manual('tonometry', accuracy), 'slit-lamp': manual('slit-lamp', accuracy) });
const allTech = { tonometry: tech('tonometry'), 'slit-lamp': tech('slit-lamp') };

describe('scoring: the technician', () => {
  it('a technician-run test is worth exactly half of its skill share, whatever accuracy its result carries', () => {
    expect(TECH_SKILL_CREDIT).toBe(0.5);
    expect(part(run({ testsDone: allTech }), 'skill')).toBe(75); // half of 150, not a quarter
    // The halving happens once, in scoring: the accuracy field of an auto-run result is not used.
    expect(part(run({ testsDone: { tonometry: tech('tonometry', 1), 'slit-lamp': tech('slit-lamp', 0.1) } }), 'skill')).toBe(75);
    // One by hand (perfect), one by the technician: (1 + 0.5) / 2 of the skill part.
    expect(part(run({ testsDone: { tonometry: manual('tonometry', 1), 'slit-lamp': tech('slit-lamp') } }), 'skill')).toBe(113);
  });

  it('an all-technician run can never reach S or a perfect case: it is capped at A', () => {
    const t = run({ testsDone: allTech, elapsedSec: 14 });
    expect(t.total).toBe(1225); // enough points for an S...
    expect(t.total / t.max).toBeGreaterThanOrEqual(0.93);
    expect(t.grade).toBe('A'); // ...but the grade is capped
    expect(t.techCapped).toBe(true);
    expect(t.perfect).toBe(false);
    expect(t.essentialByTech).toEqual(['tonometry', 'slit-lamp']);
  });

  it('one essential test by the technician is enough to cap an otherwise flawless case', () => {
    const mixed = run({ testsDone: { tonometry: manual('tonometry', 1), 'slit-lamp': tech('slit-lamp') } });
    expect(mixed.grade).toBe('A');
    expect(mixed.techCapped).toBe(true);
    expect(mixed.perfect).toBe(false);
    // A helpful (non-essential) test may be delegated without losing the S.
    const helped = run({ testsDone: { ...byHand(1), 'visual-acuity': tech('visual-acuity') } });
    expect(helped.grade).toBe('S');
    expect(helped.techCapped).toBe(false);
    // The cap is only reported when it actually changed the grade.
    const sloppy = run({ testsDone: allTech, askedQuestions: [], urgency: 'urgent' });
    expect(sloppy.grade).not.toBe('S');
    expect(sloppy.techCapped).toBe(false);
  });

  it('doing the tests by hand at a reasonable accuracy always beats the technician', () => {
    const par = parTimeSec(kase);
    const fastTech = run({ testsDone: allTech, elapsedSec: 14 });
    // 60% accuracy, ten slow minutes on the clock, almost all of them inside the instruments.
    const slowCareful = run({ testsDone: byHand(0.6), elapsedSec: 600, stageSec: 600 - (par - 5) });
    expect(slowCareful.total).toBeGreaterThan(fastTech.total);
    expect(slowCareful.grade).toBe('S');
    expect(fastTech.grade).toBe('A');
    for (const acc of [0.55, 0.6, 0.75, 0.9, 1]) {
      expect(run({ testsDone: byHand(acc), elapsedSec: 600, stageSec: 500 }).total).toBeGreaterThan(fastTech.total);
    }
  });

  it('time inside a manually played test stage never counts against Speed', () => {
    const par = parTimeSec(kase);
    const quick = run({ testsDone: byHand(1), elapsedSec: 20 });
    const careful = run({ testsDone: byHand(1), elapsedSec: 20 + 900, stageSec: 900 });
    expect(part(careful, 'speed')).toBe(100);
    expect(careful.total).toBe(quick.total);
    expect(careful.elapsedSec).toBe(920); // the real clock is still reported...
    expect(careful.decisionSec).toBe(20); // ...next to the decision time Speed was graded on
    expect(careful.stageSec).toBe(900);
    // Dawdling OUTSIDE the instruments still costs Speed, exactly as before.
    expect(part(run({ testsDone: byHand(1), elapsedSec: par * 1.5 }), 'speed')).toBe(50);
    expect(part(run({ testsDone: byHand(1), elapsedSec: par * 1.5 + 300, stageSec: 300 }), 'speed')).toBe(50);
    // Nonsense stage time can never push decision time below zero or above the clock.
    expect(run({ testsDone: byHand(1), elapsedSec: 40, stageSec: 9999 }).decisionSec).toBe(0);
  });
});

describe('scoring: a guess cannot pass', () => {
  it('Efficiency and Speed pay nothing when no essential work-up was done', () => {
    const blind = scoreCase({ kase, diagnosisId: 'acute-angle-closure', urgency: 'emergency', testsDone: {}, askedQuestions: [], elapsedSec: 5, hintsUsed: 0 });
    expect(part(blind, 'efficiency')).toBe(0);
    expect(part(blind, 'speed')).toBe(0);
    expect(part(blind, 'workup')).toBe(0);
    expect(blind.workupShare).toBe(0);
    expect(blind.total).toBe(700); // diagnosis 500 + urgency 200 and nothing else
    expect(blind.grade).toBe('C');
    expect(blind.guessed).toBe(true);
  });

  it('both scale with the share of the essential work-up performed', () => {
    const half = run({ testsDone: { tonometry: manual('tonometry', 1) } });
    expect(half.workupShare).toBe(0.5);
    expect(part(half, 'workup')).toBe(75);
    expect(part(half, 'efficiency')).toBe(50);
    expect(part(half, 'speed')).toBe(50);
    expect(half.guessed).toBe(false);
    const full = run({ testsDone: byHand(1) });
    expect([part(full, 'efficiency'), part(full, 'speed')]).toEqual([100, 100]);
  });

  it('a correct diagnosis with every essential test skipped lands at C or lower, whatever else was done', () => {
    // The best a guesser can do: every key question, a flawless helpful test, the right urgency, instantly.
    const best = run({ testsDone: { 'visual-acuity': manual('visual-acuity', 1) }, elapsedSec: 1 });
    expect(best.total / best.max).toBeGreaterThanOrEqual(0.65); // the points alone would read as a B
    expect(best.grade).toBe('C');
    expect(best.guessed).toBe(true);
    expect(best.perfect).toBe(false);
    for (const urgency of ['routine', 'soon', 'urgent', 'emergency'] as const) {
      const g = scoreCase({ kase, diagnosisId: 'acute-angle-closure', urgency, testsDone: {}, askedQuestions: [], elapsedSec: 3, hintsUsed: 0 });
      expect(['C', 'D', 'F']).toContain(g.grade);
    }
  });

  it('a case with no essential tests is not a guess and keeps full Efficiency and Speed', () => {
    const open: ClinicalCase = { ...kase, id: 'no-essentials', essentialTests: [], helpfulTests: [] };
    const b = scoreCase({ kase: open, diagnosisId: 'acute-angle-closure', urgency: 'emergency', testsDone: {}, askedQuestions: ['h1'], elapsedSec: 10, hintsUsed: 0 });
    expect(b.workupShare).toBe(1);
    expect(b.guessed).toBe(false);
    expect([part(b, 'workup'), part(b, 'efficiency'), part(b, 'speed')]).toEqual([150, 100, 100]);
  });

  it('a guess is not a successful recall for spaced repetition', () => {
    const blind = run({ testsDone: {}, askedQuestions: [] });
    expect(learningQuality(blind)).toBe(2); // below 3 = a lapse in SM-2
    expect(learningQuality(run({ testsDone: byHand(1) }))).toBe(5);
    expect(learningQuality(run({ testsDone: allTech }))).toBe(4); // capped A: a real, if delegated, work-up
    expect(learningQuality(run({ testsDone: byHand(1), diagnosisId: 'anterior-uveitis' }))).toBeLessThan(2);
  });
});

describe('case session: stage time', () => {
  function clocked() {
    let t = 1_000_000;
    const s = createServices({ now: () => t });
    s.registries.cases.register(kase);
    return { s, tick: (sec: number) => { t += sec * 1000; } };
  }

  it('accumulates time inside test stages and grades Speed on decision time only', () => {
    const { s, tick } = clocked();
    s.session.start(kase, 'shift');
    s.session.ask('h1');
    tick(20);
    s.session.beginStage();
    s.session.beginStage(); // a second open is ignored
    tick(400);
    expect(s.session.stageSec()).toBe(400); // an open stage is counted live
    s.session.recordTest(manual('tonometry', 0.8));
    s.session.endStage();
    s.session.endStage(); // closing twice is harmless
    tick(10);
    s.session.beginStage();
    tick(300);
    s.session.recordTest(manual('slit-lamp', 0.8));
    s.session.endStage();
    tick(15);
    expect(s.session.elapsedSec()).toBe(745);
    expect(s.session.stageSec()).toBe(700);
    const score = s.session.submit('acute-angle-closure', 'emergency');
    expect(score.elapsedSec).toBe(745);
    expect(score.decisionSec).toBe(45);
    expect(part(score, 'speed')).toBe(100);
  });

  it('a stage still open at sign-off is closed first, and no session means no-ops', () => {
    const { s, tick } = clocked();
    expect(() => { s.session.beginStage(); s.session.endStage(); }).not.toThrow();
    expect(s.session.stageSec()).toBe(0);
    s.session.start(kase, 'shift');
    s.session.beginStage();
    tick(500);
    const score = s.session.submit('acute-angle-closure', 'emergency');
    expect(score.stageSec).toBe(500);
    expect(score.decisionSec).toBe(0);
    expect(s.session.state.get()?.stageOpenedAt).toBeUndefined();
    // A technician run opens no stage: all of its time is decision time.
    s.session.clear();
    s.session.start(kase, 'shift');
    tick(14);
    s.session.recordTest(tech('tonometry'));
    expect(s.session.submit('acute-angle-closure', 'emergency').decisionSec).toBe(14);
  });
});

describe("run controller: 'mode:ended' says whether the run was finished", () => {
  const second: ClinicalCase = { ...kase, id: 'test-aac-2' };
  function setup(length: number | 'endless' = 2, lives?: number) {
    const s = createServices();
    s.registries.cases.register(kase);
    s.registries.cases.register(second);
    const mode: ModeModule = {
      id: 'mini', title: 'Mini', tagline: '', icon: '', accent: '', order: 1, rules: { length, lives },
      pickNext: (svc, run) => svc.registries.cases.all().find((c) => !run.completed.includes(c.id) && !run.failed.includes(c.id)) ?? null,
    };
    s.registries.modes.register(mode);
    const ended: GameEvents['mode:ended'][] = [];
    s.bus.on('mode:ended', (e) => ended.push(e));
    return { s, ended };
  }
  const good = { diagnosisCorrect: true, total: 1000 } as never;

  it('true when every patient was seen', () => {
    const { s, ended } = setup(2);
    expect(beginRun(s, 'mini')).toBe(true);
    s.run.report(kase.id, good);
    expect(advanceRun(s)).toBe(true);
    s.run.report(second.id, good);
    expect(advanceRun(s)).toBe(false); // no patient left: the run ends by itself
    expect(ended).toEqual([{ modeId: 'mini', casesCompleted: 2, totalScore: 2000, finished: true }]);
  });

  it('false when the player walks out mid-run', () => {
    const { s, ended } = setup(2);
    beginRun(s, 'mini');
    s.run.report(kase.id, good);
    abandonRun(s);
    expect(ended).toEqual([{ modeId: 'mini', casesCompleted: 1, totalScore: 1000, finished: false }]);
  });

  it('true when lives ran out or the mode had no patient left to give, false for a fresh run', () => {
    const lives = setup('endless', 1);
    beginRun(lives.s, 'mini');
    lives.s.run.report(kase.id, { diagnosisCorrect: false, total: 100 } as never);
    lives.s.run.end();
    expect(lives.ended[0]!.finished).toBe(true);

    const dry = setup('endless');
    beginRun(dry.s, 'mini');
    dry.s.run.report(kase.id, good);
    advanceRun(dry.s);
    dry.s.run.report(second.id, good);
    advanceRun(dry.s); // pool exhausted
    expect(dry.ended[0]!.finished).toBe(true);

    const fresh = setup(2);
    beginRun(fresh.s, 'mini');
    fresh.s.run.end();
    expect(fresh.ended[0]!.finished).toBe(false);
    // The flag never leaks from one run into the next.
    beginRun(dry.s, 'mini');
    dry.s.run.end();
    expect(dry.ended[1]!.finished).toBe(false);
  });
});

describe('shared progress rules', () => {
  it('counts only diagnoses that have a patient', () => {
    const dx = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const cases = [{ diagnosis: 'a' }, { diagnosis: 'c' }, { diagnosis: 'c' }];
    expect(diagnosesWithCases(dx, cases).map((d) => d.id)).toEqual(['a', 'c']);
    expect([...playableDiagnosisIds(cases)]).toEqual(['a', 'c']);
    expect(diagnosesWithCases(dx, [])).toEqual([]);
  });

  it('the Nth completion of the same case on the same day pays × 0.5^(N−1)', () => {
    expect([0, 1, 2, 3].map(repeatFactor)).toEqual([1, 0.5, 0.25, 0.125]);
    expect(repeatFactor(-3)).toBe(1);
    expect(repeatFactor(Number.NaN)).toBe(1);
    let log = EMPTY_REPEATS;
    expect(repeatsToday(log, '2026-11-28', 'x')).toBe(0);
    log = noteRepeat(log, '2026-11-28', 'x');
    log = noteRepeat(log, '2026-11-28', 'x');
    log = noteRepeat(log, '2026-11-28', 'y');
    expect(repeatsToday(log, '2026-11-28', 'x')).toBe(2);
    expect(repeatsToday(log, '2026-11-28', 'y')).toBe(1); // another case pays in full
    expect(repeatsToday(log, '2026-11-29', 'x')).toBe(0); // another day pays in full
    expect(noteRepeat(log, '2026-11-29', 'x')).toEqual({ day: '2026-11-29', byCase: { x: 1 } });
    expect(repeatsToday(undefined, '2026-11-28', 'x')).toBe(0); // saves written before the log existed
    expect(EMPTY_REPEATS).toEqual({ day: '', byCase: {} }); // never mutated
  });

  it('mastery stars follow one rule: correct once, then spaced mastery with a good enough best grade', () => {
    expect(masteryStars({ everCorrect: false, mastery: 1, best: 'S' })).toBe(0);
    expect(masteryStars({ everCorrect: true, mastery: 0, best: 'C' })).toBe(1);
    expect(masteryStars({ everCorrect: true, mastery: 0.34, best: 'S' })).toBe(1);
    expect(masteryStars({ everCorrect: true, mastery: 0.35, best: 'B' })).toBe(2);
    expect(masteryStars({ everCorrect: true, mastery: 0.9, best: 'C' })).toBe(1);
    expect(masteryStars({ everCorrect: true, mastery: 0.8, best: 'B' })).toBe(2);
    expect(masteryStars({ everCorrect: true, mastery: 0.8, best: 'A' })).toBe(3);
    // A caller that cannot know the best grade (the Codex) gets the same mastery thresholds.
    expect([0.1, 0.34, 0.35, 0.79, 0.8].map((mastery) => masteryStars({ everCorrect: true, mastery }))).toEqual([1, 1, 2, 2, 3]);
    expect(masteryStars({ everCorrect: true, mastery: Number.NaN, best: 'S' })).toBe(1);
  });
});
