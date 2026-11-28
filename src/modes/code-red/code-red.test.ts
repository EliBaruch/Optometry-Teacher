import { describe, expect, it } from 'vitest';
import { beginRun, buildFindings, createServices, nullLearning, type ClinicalCase, type GameServices, type RunSnapshot, type Urgency } from '@core';
import codeRed, { CODE_RED_FALLBACK_SEC, FINALE_SPREAD, finaleCase, isCodeRed, isTrueEmergency, urgentSlot } from './index';

const BANNED = /\b(sins?|deadly|vices?|pride|greed|envy|gluttony|lust|wrath|sloth|confess\w*|holy)\b/i;
const findings = buildFindings(60);
const mk = (id: string, urgency: Urgency, difficulty: ClinicalCase['difficulty'] = 2, timer?: number): ClinicalCase => ({
  id, difficulty, urgency, diagnosis: id, tags: [], chiefComplaint: '…', history: [], findings, essentialTests: [], helpfulTests: [],
  differentials: [], management: '', teachingPoints: [], ...(timer ? { emergency: { timeLimitSec: timer } } : {}),
  patient: { name: id, age: 60, sex: 'X', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
});
const snap = (completed: string[] = [], failed: string[] = [], seed = 's'): RunSnapshot =>
  ({ modeId: 'code-red', completed, failed, totalScore: 0, lives: null, combo: 0, seed });
function svc(cases: ClinicalCase[], seen = 0): GameServices {
  const s = createServices();
  s.learning = { ...nullLearning, stats: () => ({ seen, mastered: 0, due: 0 }) };
  cases.forEach((c) => s.registries.cases.register(c));
  return s;
}
const board = [
  mk('crao', 'emergency', 3, 120), mk('rd', 'emergency', 3, 150), mk('aac', 'emergency', 4, 120),
  mk('ulcer', 'urgent', 2), mk('uveitis', 'urgent', 2), mk('optic-neuritis', 'urgent', 3),
  mk('myopia', 'routine', 1), mk('dry-eye', 'soon', 1),
];

describe('code-red mode', () => {
  it('has neutral copy, 4 patients and a fallback timer', () => {
    expect(`${codeRed.title} ${codeRed.tagline}`).not.toMatch(BANNED);
    expect(codeRed.rules.length).toBe(4);
    expect(codeRed.rules.timeLimitSec).toBe(CODE_RED_FALLBACK_SEC);
  });

  it('classifies emergencies and same-day urgents', () => {
    expect(board.filter(isCodeRed).map((c) => c.id)).toEqual(['crao', 'rd', 'aac', 'ulcer', 'uveitis', 'optic-neuritis']);
  });

  it('is locked with a friendly reason until 3 patients are completed', () => {
    const s = svc(board);
    const reason = codeRed.locked!(s)!;
    expect(reason).toMatch(/3 more patients/);
    expect(reason).not.toMatch(BANNED);
    s.bus.emit('case:completed', { caseId: 'a', modeId: 'shift', score: {} as never });
    s.bus.emit('case:completed', { caseId: 'b', modeId: 'shift', score: {} as never });
    expect(codeRed.locked!(s)).toMatch(/1 more patient /);
    s.bus.emit('case:completed', { caseId: 'c', modeId: 'shift', score: {} as never });
    expect(codeRed.locked!(s)).toBeUndefined();
  });

  it('also unlocks from learning stats (cases played before tracking began)', () => {
    expect(codeRed.locked!(svc(board, 3))).toBeUndefined();
  });

  it('stays locked when no emergency cases exist', () => {
    expect(codeRed.locked!(svc([mk('myopia', 'routine')], 5))).toMatch(/quiet/);
  });

  it('only serves emergencies, never repeats, and saves a true emergency for the finale', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const s = svc(board, 5);
      s.run.start(codeRed, seed);
      const picked: ClinicalCase[] = [];
      for (let k = s.run.next(); k; k = s.run.next()) {
        picked.push(k);
        s.run.report(k.id, { diagnosisCorrect: true, total: 800 } as never);
      }
      expect(picked).toHaveLength(4);
      expect(picked.every(isCodeRed)).toBe(true);
      expect(new Set(picked.map((c) => c.id)).size).toBe(4);
      expect(picked[3]!.urgency).toBe('emergency');
      expect(picked[0]!.urgency).toBe('urgent');
    }
  });

  function play(cases: ClinicalCase[], seed: string): ClinicalCase[] {
    const s = svc(cases, 5);
    s.run.start(codeRed, seed);
    const picked: ClinicalCase[] = [];
    for (let k = s.run.next(); k; k = s.run.next()) {
      picked.push(k);
      s.run.report(k.id, { diagnosisCorrect: true, total: 800 } as never);
    }
    return picked;
  }

  it('fills at least 3 of 4 slots with true emergencies whenever 3+ exist, and builds to a hard finale', () => {
    const many = [
      ...board,
      mk('gca', 'emergency', 4, 120), mk('cn3', 'emergency', 3, 120), mk('keratitis', 'urgent', 4, 150),
      mk('stroke', 'emergency', 4, 150), mk('horner', 'emergency', 5, 150), mk('pvd', 'urgent', 2), mk('wet-amd', 'urgent', 3),
    ];
    const finales = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const picked = play(many, `seed-${i}`);
      expect(picked).toHaveLength(4);
      expect(picked.filter(isTrueEmergency).length).toBeGreaterThanOrEqual(3); // at most one urgent warm-up
      const finale = picked[3]!;
      expect(isTrueEmergency(finale)).toBe(true);
      expect(finale.difficulty).toBeGreaterThanOrEqual(4); // the hardest tier: top (5) − 1
      // The run builds to its finale: no emergency before it is harder.
      expect(Math.max(...picked.slice(0, 3).filter(isTrueEmergency).map((c) => c.difficulty))).toBeLessThanOrEqual(finale.difficulty);
      finales.add(finale.id);
      const small = play(board, `seed-${i}`);
      expect(small.filter(isTrueEmergency).length).toBeGreaterThanOrEqual(3);
    }
    expect(finales.size).toBeGreaterThanOrEqual(3); // not the same closing patient every run
  });

  it('counts a case with its own emergency timer as a true emergency', () => {
    const k = mk('keratitis', 'urgent', 4, 150);
    expect(isTrueEmergency(k)).toBe(true);
    expect(isTrueEmergency(mk('pvd', 'urgent', 2))).toBe(false);
  });

  it('when emergencies are short, urgent cases fill in first and the hardest emergency still closes the run', () => {
    const two = [mk('crao', 'emergency', 3, 120), mk('aac', 'emergency', 4, 120), mk('ulcer', 'urgent', 2), mk('pvd', 'urgent', 2), mk('cn6', 'urgent', 3)];
    for (const seed of ['a', 'b', 'c', 'd']) {
      const picked = play(two, seed);
      expect(picked).toHaveLength(4);
      expect(picked.filter(isTrueEmergency)).toHaveLength(2);
      expect(picked.slice(0, 2).some(isTrueEmergency)).toBe(false); // the fillers are the warm-ups
      expect(picked[3]!.id).toBe('aac');
    }
  });

  it('never shows the same diagnosis twice in a run while another patient is available', () => {
    const twin = (id: string, dx: string, urgency: Urgency, difficulty: ClinicalCase['difficulty'], timer?: number): ClinicalCase => ({ ...mk(id, urgency, difficulty, timer), diagnosis: dx });
    const twins = [
      twin('aac-1', 'aac', 'emergency', 4, 120), twin('aac-2', 'aac', 'emergency', 4, 120),
      twin('rd-1', 'rd', 'emergency', 3, 120), twin('rd-2', 'rd', 'emergency', 4, 120),
      twin('crao', 'crao', 'emergency', 3, 120), twin('gca', 'gca', 'emergency', 4, 120),
      twin('uv-1', 'uveitis', 'urgent', 3), twin('uv-2', 'uveitis', 'urgent', 2),
    ];
    const seen = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const picked = play(twins, `twins-${i}`);
      expect(picked).toHaveLength(4);
      expect(new Set(picked.map((c) => c.diagnosis)).size).toBe(4);
      picked.forEach((c) => seen.add(c.id));
    }
    expect(seen.size).toBe(twins.length); // both patients of every diagnosis still get their turn
    // With nobody else left, a second patient of a diagnosis is better than an empty chair.
    const only = [twin('aac-1', 'aac', 'emergency', 4, 120), twin('aac-2', 'aac', 'emergency', 4, 120)];
    expect(play(only, 'x').map((c) => c.id).sort()).toEqual(['aac-1', 'aac-2']);
  });

  it('picks a stable finale even when several share the top difficulty', () => {
    const tied = [mk('a', 'emergency', 4, 120), mk('b', 'emergency', 4, 120), mk('c', 'emergency', 4, 120)];
    const f = finaleCase(tied, 'seed')!;
    expect(finaleCase(tied.filter((c) => c === f || c.id !== tied.find((x) => x !== f)!.id), 'seed')).toBe(f);
  });

  it('carries no internal design label', () => {
    expect(codeRed.drive).toBeUndefined();
  });

  it('ends early (null) when the emergency board is clear, and with no cases', () => {
    const s = svc(board, 5);
    expect(codeRed.pickNext(s, snap(['crao', 'rd', 'aac'], ['ulcer', 'uveitis', 'optic-neuritis']))).toBeNull();
    expect(codeRed.pickNext(svc([]), snap())).toBeNull();
  });

  it('keeps a case’s own timer and uses the fallback only when it has none (core flow)', () => {
    const s = svc([mk('ulcer', 'urgent', 1)], 5);
    s.registries.modes.register(codeRed);
    expect(beginRun(s, 'code-red')).toBe(true);
    expect(s.session.state.get()?.timeLimitSec).toBe(CODE_RED_FALLBACK_SEC);

    const s2 = svc([mk('crao', 'emergency', 1, 90)], 5);
    s2.registries.modes.register(codeRed);
    beginRun(s2, 'code-red');
    expect(s2.session.state.get()?.timeLimitSec).toBe(90);
  });
});

/**
 * Variety over the REAL case registry (loaded with import.meta.glob so the mode itself never depends
 * on content; with the content folders removed there is simply nothing to check).
 */
const caseMods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>(['../../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true });
const REAL = Object.entries(caseMods)
  .filter(([f]) => !f.includes('.test.'))
  .flatMap(([, m]) => (Array.isArray(m.default) ? m.default : m.default ? [m.default] : []));

describe.skipIf(REAL.filter(isCodeRed).length < 8)('code-red line-ups on the real case registry', () => {
  const RUNS = 400;
  function run(seed: string): ClinicalCase[] {
    const s = svc(REAL, 5);
    s.run.start(codeRed, seed);
    const picked: ClinicalCase[] = [];
    for (let k = s.run.next(); k; k = s.run.next()) {
      picked.push(k);
      s.run.report(k.id, { diagnosisCorrect: true, total: 800 } as never);
    }
    return picked;
  }
  // Seeds shaped like the real ones (core's beginRun: "code-red:<start ms>").
  const runs = Array.from({ length: RUNS }, (_, i) => run(`code-red:${1_800_000_000_000 + i * 7919}`));
  const eligible = REAL.filter(isCodeRed);
  const emergencies = REAL.filter(isTrueEmergency);
  const top = Math.max(...emergencies.map((c) => c.difficulty));

  it('every run keeps the shape: four patients, no repeats, mostly true emergencies, a hard true emergency last', () => {
    for (const picked of runs) {
      expect(picked).toHaveLength(4);
      expect(picked.every(isCodeRed)).toBe(true);
      expect(new Set(picked.map((c) => c.id)).size).toBe(4);
      expect(new Set(picked.map((c) => c.diagnosis)).size).toBe(4); // a diagnosis with two patients still appears once per run
      expect(picked.filter(isTrueEmergency).length).toBeGreaterThanOrEqual(3);
      const finale = picked[3]!;
      expect(isTrueEmergency(finale)).toBe(true);
      expect(finale.difficulty).toBeGreaterThanOrEqual(top - FINALE_SPREAD);
      for (const c of picked.slice(0, 3)) if (isTrueEmergency(c)) expect(c.difficulty).toBeLessThanOrEqual(finale.difficulty);
      // An urgent warm-up only ever opens the run (first or second patient).
      expect(picked.slice(2).every(isTrueEmergency)).toBe(true);
      // The ramp: the opening patient is never the hardest tier.
      expect(picked[0]!.difficulty).toBeLessThanOrEqual(3);
    }
  });

  it('runs are varied: many distinct line-ups, several finales, and not the same two openers', () => {
    const lineUps = new Set(runs.map((p) => p.map((c) => c.id).join('>')));
    expect(lineUps.size).toBeGreaterThan(RUNS * 0.6);
    const finales = new Map<string, number>();
    for (const p of runs) finales.set(p[3]!.id, (finales.get(p[3]!.id) ?? 0) + 1);
    const tier = emergencies.filter((c) => c.difficulty >= top - FINALE_SPREAD);
    expect(finales.size).toBe(tier.length); // every case of the hardest tier closes some run
    expect(Math.max(...finales.values())).toBeLessThan(RUNS * 0.5); // and none of them closes most runs
    expect(new Set(runs.map((p) => p[0]!.id)).size).toBeGreaterThanOrEqual(8);
    expect(new Set(runs.map((p) => p[1]!.id)).size).toBeGreaterThanOrEqual(8);
  });

  it('every eligible case is reachable, the urgent ones included', () => {
    const met = new Set(runs.flatMap((p) => p.map((c) => c.id)));
    expect(eligible.filter((c) => !met.has(c.id)).map((c) => c.id)).toEqual([]);
    const withUrgent = runs.filter((p) => p.some((c) => !isTrueEmergency(c))).length;
    expect(withUrgent).toBeGreaterThan(RUNS * 0.4); // a real urgent warm-up, sometimes...
    expect(withUrgent).toBeLessThan(RUNS * 0.8); // ...not always
  });

  it('is the same run for the same seed, and the warm-up slot is decided by the seed alone', () => {
    expect(run('code-red:123').map((c) => c.id)).toEqual(run('code-red:123').map((c) => c.id));
    expect([-1, 0, 1]).toContain(urgentSlot('code-red:123'));
  });
});

