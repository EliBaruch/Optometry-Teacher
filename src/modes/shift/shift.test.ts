import { describe, expect, it } from 'vitest';
import { buildFindings, createServices, nullLearning, type ClinicalCase, type GameServices, type RunSnapshot } from '@core';
import shift, { REVIEW_SLOT, WARMUP_MAX, nearestDifficulty, shiftWindow, slotRange } from './index';
import { SHIFT_SLOT, experience, lastShiftCases } from './experience';

const BANNED = /\b(sins?|deadly|vices?|pride|greed|envy|gluttony|lust|wrath|sloth|confess\w*|holy)\b/i;
const findings = buildFindings(40);
const mk = (id: string, difficulty: ClinicalCase['difficulty'], diagnosis = id): ClinicalCase => ({
  id, difficulty, diagnosis, tags: [], chiefComplaint: '…', history: [], findings, essentialTests: [], helpfulTests: [],
  differentials: [], urgency: 'routine', management: '', teachingPoints: [],
  patient: { name: id, age: 40, sex: 'X', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
});
const snap = (completed: string[] = [], failed: string[] = [], seed = 's'): RunSnapshot =>
  ({ modeId: 'shift', completed, failed, totalScore: 0, lives: null, combo: 0, seed });

/** `known`: how many of the pool's diagnoses the player currently holds in spaced memory. */
function svc(cases: ClinicalCase[], known = 0): GameServices {
  const s = createServices();
  const held = new Set(cases.slice(0, known).map((c) => c.diagnosis));
  s.learning = { ...nullLearning, mastery: (id) => (held.has(id) ? 0.4 : 0), stats: () => ({ seen: known, mastered: 0, due: 0 }) };
  cases.forEach((c) => s.registries.cases.register(c));
  return s;
}
const score = (o: Record<string, unknown>) => ({ diagnosisCorrect: true, correctDiagnosisId: 'x', total: 900, ...o }) as never;
const ladder = () => [1, 2, 3, 4, 5].flatMap((d) => [0, 1, 2].map((i) => mk(`d${d}-${i}`, d as ClinicalCase['difficulty'])));

/** Play a whole run through the core RunController, every diagnosis correct. */
function playRun(s: GameServices, seed = 'run') {
  s.run.start(shift, seed);
  const picked: ClinicalCase[] = [];
  for (let k = s.run.next(); k; k = s.run.next()) {
    picked.push(k);
    s.run.report(k.id, { diagnosisCorrect: true, total: 900 } as never);
  }
  s.run.end();
  return picked;
}

describe('shift mode', () => {
  it('has player-facing copy without any internal-lens vocabulary', () => {
    expect(shift.title).toBe('Clinic Shift');
    expect(`${shift.title} ${shift.tagline}`).not.toMatch(BANNED);
    expect(shift.drive).toBeUndefined(); // no internal design labels ship to the client
    expect(shift.rules.length).toBe(5);
  });

  it('returns null when there are no cases', () => {
    expect(shift.pickNext(svc([]), snap())).toBeNull();
  });

  it('starts a first-ever shift gently (difficulty 1–2) and ramps within the shift', () => {
    const picked = playRun(svc(ladder()));
    expect(picked).toHaveLength(5);
    expect(picked.every((c) => c.difficulty <= 2)).toBe(true);
    expect(picked[0]!.difficulty).toBe(1);
  });

  it('gets harder with what the player has shown they know, after a warm-up patient', () => {
    const wide = [1, 2, 3, 4, 5].flatMap((d) => Array.from({ length: 8 }, (_, i) => mk(`w${d}-${i}`, d as ClinicalCase['difficulty'])));
    const picked = playRun(svc(wide, 36)); // 36 of 40 diagnoses known: the top window, 3–5
    expect(picked[0]!.difficulty).toBeLessThanOrEqual(WARMUP_MAX); // the first patient is a warm-up
    expect(picked.slice(1).every((c) => c.difficulty >= 3)).toBe(true);
    expect(picked[4]!.difficulty).toBeGreaterThanOrEqual(4);
  });

  it('the ramp is driven by correct diagnoses, not by cases merely completed', () => {
    const s = svc(ladder());
    expect(experience(s)).toBe(0);
    // Wrong answers, blind guesses and replays of one patient add nothing, in any mode.
    for (let i = 0; i < 40; i++) s.bus.emit('case:completed', { caseId: 'd1-0', modeId: 'rush', score: score({ diagnosisCorrect: false, correctDiagnosisId: 'd1-0' }) });
    for (let i = 0; i < 40; i++) s.bus.emit('case:completed', { caseId: 'd1-1', modeId: 'shift', score: score({ correctDiagnosisId: 'd1-1', guessed: true }) });
    expect(experience(s)).toBe(0);
    for (let i = 0; i < 40; i++) s.bus.emit('case:completed', { caseId: 'd1-2', modeId: 'shift', score: score({ correctDiagnosisId: 'd1-2' }) });
    expect(experience(s)).toBe(1); // one diagnosis shown, however often it was replayed
    expect(playRun(s).every((c) => c.difficulty <= 2)).toBe(true); // still the gentle window
    // Distinct correct diagnoses do raise it, and mastered ones count extra.
    for (const id of ['d2-0', 'd2-1', 'd3-0']) s.bus.emit('case:completed', { caseId: id, modeId: 'shift', score: score({ correctDiagnosisId: id }) });
    expect(experience(s)).toBe(4);
    s.learning = { ...s.learning, stats: () => ({ seen: 4, mastered: 2, due: 0 }) };
    expect(experience(s)).toBe(8);
    // A diagnosis with no patient in the clinic never counts.
    s.bus.emit('case:completed', { caseId: 'ghost', modeId: 'shift', score: score({ correctDiagnosisId: 'not-in-pool' }) });
    expect(experience(s)).toBe(8);
  });

  it('a diagnosis that is due for review takes the mid-shift slot whatever the window says', () => {
    const wide = [1, 2, 3, 4, 5].flatMap((d) => Array.from({ length: 8 }, (_, i) => mk(`w${d}-${i}`, d as ClinicalCase['difficulty'])));
    const s = svc(wide, 36); // an experienced player: window 3–5
    s.learning = { ...s.learning, due: () => ['w1-7', 'w2-0'] }; // two EASY diagnoses are overdue
    const run = playRun(s, 'veteran');
    expect(run[0]!.id).toBe('w1-7'); // the most overdue one fits the warm-up
    expect(run[REVIEW_SLOT]!.id).toBe('w2-0'); // the next takes the review slot, far below the 3–5 window
    // If the most overdue one was already seen this shift, the next due one takes the slot.
    expect(shift.pickNext(s, snap(['w3-0', 'w1-7']))?.id).toBe('w2-0');
    // Nothing due: the slot follows the window as usual.
    s.learning = { ...s.learning, due: () => [] };
    expect(shift.pickNext(s, snap(['w3-0', 'w3-1']))!.difficulty).toBeGreaterThanOrEqual(3);
  });

  it('a due diagnosis with two patients brings back the one not met yet, else the one met longest ago', () => {
    const wide = [1, 2, 3, 4, 5].flatMap((d) => Array.from({ length: 8 }, (_, i) => mk(`w${d}-${i}`, d as ClinicalCase['difficulty'])));
    const pair = [mk('twin-a', 4, 'twin-dx'), mk('twin-b', 4, 'twin-dx')];
    const s = svc([...wide, ...pair], 36);
    s.learning = { ...s.learning, due: () => ['twin-dx'] };
    const atReview = (seed: string) => shift.pickNext(s, snap(['w3-0', 'w3-1'], [], seed))!.id;
    // Neither met: either may come (both do, over many shifts).
    expect(new Set(Array.from({ length: 40 }, (_, i) => atReview(`n${i}`)))).toEqual(new Set(['twin-a', 'twin-b']));
    // One met (in any mode): the other one comes back, every time.
    s.bus.emit('case:completed', { caseId: 'twin-a', modeId: 'rush', score: score({ correctDiagnosisId: 'twin-dx' }) });
    for (let i = 0; i < 20; i++) expect(atReview(`a${i}`)).toBe('twin-b');
    // Both met: the one met longest ago.
    s.bus.emit('case:completed', { caseId: 'twin-b', modeId: 'shift', score: score({ correctDiagnosisId: 'twin-dx' }) });
    for (let i = 0; i < 20; i++) expect(atReview(`b${i}`)).toBe('twin-a');
    s.bus.emit('case:failed', { caseId: 'twin-a', modeId: 'code-red', reason: 'timeout' }); // a timeout is a meeting too
    for (let i = 0; i < 20; i++) expect(atReview(`c${i}`)).toBe('twin-b');
    s.bus.emit('case:failed', { caseId: 'twin-b', modeId: 'shift', reason: 'abandoned' }); // walking out is not
    expect(atReview('d')).toBe('twin-b');
    // And one diagnosis never appears twice in a shift, even with two patients.
    for (let i = 0; i < 60; i++) {
      const run = playRun(s, `t${i}`);
      expect(run.filter((c) => c.diagnosis === 'twin-dx').length).toBe(1);
    }
  });

  it('the warm-up favours an easy diagnosis that is due', () => {
    const s = svc(ladder(), 14);
    s.learning = { ...s.learning, due: () => ['d2-2'] };
    expect(shift.pickNext(s, snap())?.id).toBe('d2-2');
  });

  it('avoids the patients of the previous shift while others are available', () => {
    const s = svc(ladder());
    s.registries.modes.register(shift);
    const played = (seed: string) => {
      s.run.start(shift, seed);
      const out: string[] = [];
      for (let k = s.run.next(); k; k = s.run.next()) {
        out.push(k.id);
        s.bus.emit('patient:arriving', { caseId: k.id, modeId: 'shift' }); // core's advanceRun announces every patient
        s.run.report(k.id, { diagnosisCorrect: false, total: 100 } as never); // stay in the gentle window: 6 easy cases, 5 per shift
      }
      s.run.end();
      return out;
    };
    const first = played('one');
    expect(lastShiftCases(s)).toEqual([]); // nothing to avoid during the first shift
    s.run.start(shift, 'two');
    expect(lastShiftCases(s)).toEqual(first);
    // Six difficulty 1–2 cases exist and five were just seen: the one that was not comes first.
    expect(first).not.toContain(s.run.next()!.id);
    s.run.end();
  });

  it('two shifts in a row never share a patient when the clinic has enough of them', () => {
    const wide = [1, 2, 3, 4, 5].flatMap((d) => Array.from({ length: 8 }, (_, i) => mk(`w${d}-${i}`, d as ClinicalCase['difficulty'])));
    for (const known of [0, 12, 36]) {
      const s = svc(wide, known);
      const shiftOf = (seed: string) => {
        s.run.start(shift, seed);
        const out: string[] = [];
        for (let k = s.run.next(); k; k = s.run.next()) {
          out.push(k.id);
          s.bus.emit('patient:arriving', { caseId: k.id, modeId: 'shift' });
          s.run.report(k.id, { diagnosisCorrect: false, total: 100 } as never);
        }
        s.run.end();
        return out;
      };
      let prev = shiftOf('s0');
      for (let i = 1; i < 30; i++) {
        const now = shiftOf(`s${i}`);
        expect(now.filter((id) => prev.includes(id))).toEqual([]);
        prev = now;
      }
    }
  });

  it('never repeats a case while unseen ones remain, and varies diagnoses', () => {
    const cases = ladder();
    for (const seed of ['a', 'b', 'c', 'd']) {
      const picked = playRun(svc(cases, 10), seed);
      expect(new Set(picked.map((c) => c.id)).size).toBe(5);
    }
    const s = svc([mk('x1', 1, 'myopia'), mk('x2', 1, 'myopia'), mk('y1', 1, 'dry-eye')]);
    const next = shift.pickNext(s, snap(['x1']));
    expect(next?.id).toBe('y1');
  });

  it('skips cases already failed in this run too', () => {
    const s = svc([mk('a', 1), mk('b', 1)]);
    expect(shift.pickNext(s, snap([], ['a']))?.id).toBe('b');
  });

  it('falls back to the nearest difficulty when the window is empty', () => {
    const s = svc([mk('a', 1), mk('b', 3), mk('c', 5)]);
    expect(shift.pickNext(s, snap(['a']))?.id).toBe('b');
    expect(nearestDifficulty([mk('x', 4), mk('y', 5)], 1, 2).map((c) => c.id)).toEqual(['x']);
  });

  it('allows a repeat only once the whole pool is exhausted', () => {
    const s = svc([mk('a', 1), mk('b', 1)]);
    expect(shift.pickNext(s, snap(['a', 'b']))).not.toBeNull();
  });

  it('is deterministic for a given run seed', () => {
    const s = svc(ladder(), 10);
    expect(shift.pickNext(s, snap([], [], 'q'))?.id).toBe(shift.pickNext(s, snap([], [], 'q'))?.id);
  });

  it('mid-shift, prefers a diagnosis that is due for review', () => {
    const s = svc(ladder());
    s.learning = { ...s.learning, due: () => ['d2-1'] };
    expect(shift.pickNext(s, snap(['d1-0', 'd1-1']))?.id).toBe('d2-1');
  });

  it('counts completed cases in its own save slot once consulted', () => {
    const s = svc([]);
    expect(shift.locked?.(s)).toBeUndefined();
    s.bus.emit('case:completed', { caseId: 'a', modeId: 'rush', score: {} as never });
    s.bus.emit('case:completed', { caseId: 'b', modeId: 'rush', score: {} as never });
    expect(s.save.slot(SHIFT_SLOT, { casesCompleted: 0 }).get().casesCompleted).toBe(2);
    shift.locked?.(s); // idempotent: no double subscription
    s.bus.emit('case:completed', { caseId: 'c', modeId: 'rush', score: {} as never });
    expect(s.save.slot(SHIFT_SLOT, { casesCompleted: 0 }).get().casesCompleted).toBe(3);
  });

  it('tracks from boot through its install hook, and reads an older save without the new fields', () => {
    const s = createServices();
    // A save written before the ramp change: only the old counter.
    s.save.slot(SHIFT_SLOT, { casesCompleted: 0 }).set({ casesCompleted: 31 });
    [mk('a', 1), mk('b', 5)].forEach((c) => s.registries.cases.register(c));
    const off = shift.install!(s);
    expect(experience(s)).toBe(0); // 31 completions say nothing about what the player knows
    s.bus.emit('case:completed', { caseId: 'a', modeId: 'shift', score: score({ correctDiagnosisId: 'a' }) });
    expect(experience(s)).toBe(1);
    expect(lastShiftCases(s)).toEqual([]);
    off();
  });
});

describe('shift difficulty helpers', () => {
  it('windows widen with experience', () => {
    expect(shiftWindow(0)).toEqual([1, 2]);
    expect(shiftWindow(5)).toEqual([1, 3]);
    expect(shiftWindow(10)).toEqual([2, 4]);
    expect(shiftWindow(20)).toEqual([2, 5]);
    expect(shiftWindow(99)).toEqual([3, 5]);
  });
  it('ramps patient by patient', () => {
    expect(slotRange(1, 2, 0)).toEqual({ min: 1, max: 1 });
    expect(slotRange(1, 2, 4)).toEqual({ min: 1, max: 2 });
    expect(slotRange(2, 5, 4)).toEqual({ min: 4, max: 5 });
  });
  it('the first patient is a warm-up in every window: open to the easiest cases, never above WARMUP_MAX', () => {
    expect(slotRange(2, 4, 0)).toEqual({ min: 1, max: 2 });
    expect(slotRange(2, 5, 0)).toEqual({ min: 1, max: 2 });
    expect(slotRange(3, 5, 0)).toEqual({ min: 1, max: 3 });
    expect(slotRange(3, 5, 1).min).toBeGreaterThanOrEqual(3); // the window proper starts with the second patient
  });
});

/** The real case registry (see the note in the code-red tests). */
const caseMods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>(['../../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true });
const REAL = Object.entries(caseMods)
  .filter(([f]) => !f.includes('.test.'))
  .flatMap(([, m]) => (Array.isArray(m.default) ? m.default : m.default ? [m.default] : []));

describe.skipIf(REAL.length < 20)('clinic shift on the real case registry', () => {
  const easy = REAL.filter((c) => c.difficulty <= 2);

  it('an experienced player still meets every easy case as a warm-up (none drops out of the main mode)', () => {
    const s = svc(REAL, REAL.length); // every diagnosis known: the top window, 3–5
    expect(shiftWindow(experience(s))).toEqual([3, 5]);
    const openers = new Set<string>();
    const all = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const run = playRun(s, `shift:${1_800_000_000_000 + i * 104_729}`);
      expect(run).toHaveLength(5);
      expect(new Set(run.map((c) => c.diagnosis)).size).toBe(5);
      expect(run[0]!.difficulty).toBeLessThanOrEqual(WARMUP_MAX);
      for (const c of run.slice(1)) expect(c.difficulty).toBeGreaterThanOrEqual(3);
      openers.add(run[0]!.id);
      run.forEach((c) => all.add(c.id));
    }
    expect(easy.filter((c) => !openers.has(c.id)).map((c) => c.id)).toEqual([]);
    expect(REAL.filter((c) => !all.has(c.id)).map((c) => c.id)).toEqual([]); // every case in the clinic is reachable
  });

  it('an easy diagnosis that is due comes back to an experienced player the same shift', () => {
    const s = svc(REAL, REAL.length);
    for (const dueCase of easy.slice(0, 6)) {
      s.learning = { ...s.learning, due: () => [dueCase.diagnosis] };
      for (let i = 0; i < 25; i++) {
        const run = playRun(s, `shift:${1_800_000_000_000 + i * 31}`);
        // A diagnosis may have more than one patient: any of them is the review.
        expect(run.filter((c) => c.diagnosis === dueCase.diagnosis)).toHaveLength(1);
      }
    }
  });

  it('every diagnosis appears at most once per shift, also when it has two patients', () => {
    const twoPatients = [...new Set(REAL.map((c) => c.diagnosis))].filter((dx) => REAL.filter((c) => c.diagnosis === dx).length > 1);
    for (const known of [0, 20, REAL.length]) {
      const s = svc(REAL, known);
      for (let i = 0; i < 200; i++) {
        const run = playRun(s, `shift:${i * 977}`);
        expect(new Set(run.map((c) => c.diagnosis)).size).toBe(run.length);
      }
    }
    // (Nothing to check until the content has such diagnoses; the unit test above covers the rule itself.)
    expect(twoPatients.length).toBeGreaterThanOrEqual(0);
  });

  it('a brand-new player starts on the gentle cases only', () => {
    const s = svc(REAL, 0);
    for (let i = 0; i < 40; i++) expect(playRun(s, `shift:${i}`).every((c) => c.difficulty <= 2)).toBe(true);
  });
});

