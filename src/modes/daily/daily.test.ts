import { describe, expect, it } from 'vitest';
import {
  abandonRun, advanceRun, beginRun, buildFindings, createServices, dayKey, memoryStorage, restorePlay, trackPlay,
  type ClinicalCase, type GameServices, type RunSnapshot, type StorageAdapter,
} from '@core';
import daily, { DAILY_SLOT, dailyCaseIds, dailyCases, dailyRecord, runDay } from './index';
import { notePatient, previousDay, type DailySave } from './attempts';

const BANNED = /\b(sins?|deadly|vices?|pride|greed|envy|gluttony|lust|wrath|sloth|confess\w*|holy)\b/i;
const findings = buildFindings(40);
const mk = (id: string, difficulty: ClinicalCase['difficulty'], diagnosis = id): ClinicalCase => ({
  id, difficulty, diagnosis, tags: [], chiefComplaint: '…', history: [], findings, essentialTests: [], helpfulTests: [],
  differentials: [], urgency: 'routine', management: '', teachingPoints: [],
  patient: { name: id, age: 40, sex: 'X', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
});
const pool = Array.from({ length: 20 }, (_, i) => mk(`case-${String(i).padStart(2, '0')}`, ((i % 5) + 1) as ClinicalCase['difficulty']));
const NOV_24 = new Date(2026, 10, 24, 9).getTime();
const snap = (completed: string[] = [], failed: string[] = [], seed = `daily:${NOV_24}`): RunSnapshot =>
  ({ modeId: 'daily', completed, failed, totalScore: 0, lives: null, combo: 0, seed });
function svc(cases: readonly ClinicalCase[], now = NOV_24): GameServices {
  const s = createServices({ now: () => now });
  cases.forEach((c) => s.registries.cases.register(c));
  return s;
}

describe('daily mode', () => {
  it('has neutral copy and 3 patients', () => {
    expect(daily.rules.length).toBe(3);
    expect(`${daily.title} ${daily.tagline}`).not.toMatch(BANNED);
    expect(daily.drive).toBeUndefined(); // no internal design labels ship to the client
  });

  it('is the same for everyone on the same day, whatever the registry order', () => {
    const a = dailyCaseIds(svc(pool));
    const b = dailyCaseIds(svc([...pool].reverse(), NOV_24 + 3 * 3600_000));
    expect(a).toHaveLength(3);
    expect(a).toEqual(b);
  });

  it('changes from day to day', () => {
    const days = Array.from({ length: 7 }, (_, d) => dailyCaseIds(svc(pool, NOV_24 + d * 86_400_000)).join());
    expect(new Set(days).size).toBeGreaterThan(4);
  });

  it('serves a warm-up, a middle and a stretch with distinct diagnoses, easiest first', () => {
    const list = dailyCases(pool, '2026-11-24');
    const d = list.map((c) => c.difficulty);
    expect(d[0]!).toBeLessThanOrEqual(2);
    expect(d[2]!).toBeGreaterThanOrEqual(3);
    expect([...d].sort()).toEqual(d);
    expect(new Set(list.map((c) => c.diagnosis)).size).toBe(3);
  });

  it('pickNext returns the day’s cases in order, then null', () => {
    const s = svc(pool);
    const ids = dailyCaseIds(s);
    expect(daily.pickNext(s, snap())?.id).toBe(ids[0]);
    expect(daily.pickNext(s, snap([ids[0]!]))?.id).toBe(ids[1]);
    expect(daily.pickNext(s, snap([ids[0]!], [ids[1]!]))?.id).toBe(ids[2]);
    expect(daily.pickNext(s, snap([ids[0]!, ids[2]!], [ids[1]!]))).toBeNull();
  });

  it('keeps the round’s patients when it straddles midnight', () => {
    const s = svc(pool, NOV_24 + 86_400_000);
    expect(runDay(s, { seed: `daily:${NOV_24}` })).toBe(dayKey(NOV_24));
    expect(runDay(s, { seed: '2026-01-02' })).toBe('2026-01-02');
    expect(runDay(s, { seed: 'whatever' })).toBe(dayKey(NOV_24 + 86_400_000));
    expect(daily.pickNext(s, snap())?.id).toBe(dailyCaseIds(svc(pool))[0]);
  });

  it('copes with tiny and empty pools', () => {
    const tiny = [mk('a', 1, 'x'), mk('b', 4, 'x')];
    expect(dailyCases(tiny, '2026-11-24').map((c) => c.id).sort()).toEqual(['a', 'b']);
    const s = svc(tiny);
    expect(daily.pickNext(s, snap(['a', 'b']))).toBeNull();
    expect(daily.pickNext(svc([]), snap())).toBeNull();
    expect(daily.locked!(svc([]))).toBeTruthy();
    expect(daily.locked!(s)).toBeUndefined();
  });

  it('locks after one scored round per day, tracks the best score and a daily streak', () => {
    let now = NOV_24;
    const s = createServices({ now: () => now });
    pool.forEach((c) => s.registries.cases.register(c));
    s.registries.modes.register(daily);
    const playRound = (score: number) => {
      expect(daily.locked!(s)).toBeUndefined();
      s.run.start(daily, `daily:${now}`);
      for (let k = s.run.next(); k; k = s.run.next()) {
        s.bus.emit('case:completed', { caseId: k.id, modeId: 'daily', score: {} as never });
        s.run.report(k.id, { diagnosisCorrect: true, total: score / 3 } as never);
      }
      s.run.end();
    };

    playRound(900);
    const reason = daily.locked!(s)!;
    expect(reason).toMatch(/done/);
    expect(reason).toMatch(/tomorrow morning/);
    expect(reason).not.toMatch(BANNED);
    expect(dailyRecord(s)).toMatchObject({ doneToday: true, bestToday: 900, streak: 1 });

    now += 86_400_000; // next day: open again, streak continues
    expect(dailyRecord(s)).toMatchObject({ doneToday: false, bestToday: 0, streak: 1 });
    playRound(600);
    expect(dailyRecord(s).streak).toBe(2);
    expect(daily.locked!(s)).toMatch(/2 days running/);

    now += 3 * 86_400_000; // skipped days: streak lapses
    expect(dailyRecord(s).streak).toBe(0);
  });

  it('does not lock for a round abandoned before any patient, or for other modes', () => {
    const s = svc(pool);
    s.run.start(daily, `daily:${NOV_24}`);
    daily.locked!(s);
    s.run.end();
    s.bus.emit('case:completed', { caseId: 'x', modeId: 'shift', score: {} as never });
    s.bus.emit('mode:ended', { modeId: 'shift', casesCompleted: 1, totalScore: 10 });
    expect(daily.locked!(s)).toBeUndefined();
  });

  it('steps day keys back across month and year ends', () => {
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
  });
});

/** Whole rounds through core's run flow (hub → exam → results → next), the way the game plays them. */
describe('daily rounds: once per patient, credited to the day the round started', () => {
  const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();
  function clinic(start: number, storage: StorageAdapter = memoryStorage()) {
    const clock = { t: start };
    const boot = () => {
      const s = createServices({ now: () => clock.t, storage });
      pool.forEach((c) => s.registries.cases.register(c));
      s.registries.modes.register(daily);
      ['hub', 'exam', 'results', 'run-summary'].forEach((id) => s.registries.scenes.register({ id, component: () => null as never }));
      daily.install!(s); // discovery runs every mode's install hook at boot
      return s;
    };
    return { clock, storage, boot };
  }
  const onChair = (s: GameServices) => s.session.state.get()?.caseId;
  /** Sign the patient on the chair off (correctly) and let the results screen report them to the run. */
  function finish(s: GameServices) {
    const id = onChair(s)!;
    const kase = s.registries.cases.require(id);
    const score = s.session.submit(kase.diagnosis, kase.urgency);
    s.run.report(id, score);
    return id;
  }
  const saved = (s: GameServices) => s.save.slot<DailySave>(DAILY_SLOT, {} as DailySave).get();

  it('marks the round done when the third patient is finished, without waiting for the run to end', () => {
    const { boot } = clinic(at(2026, 11, 24, 9));
    const s = boot();
    expect(beginRun(s, 'daily')).toBe(true);
    const ids = dailyCaseIds(s);
    expect(finish(s)).toBe(ids[0]);
    advanceRun(s);
    expect(finish(s)).toBe(ids[1]);
    advanceRun(s);
    expect(dailyRecord(s).doneToday).toBe(false);
    expect(finish(s)).toBe(ids[2]);
    // The tab is closed on the third results screen: no 'mode:ended' was ever emitted.
    expect(dailyRecord(s)).toMatchObject({ doneToday: true, streak: 1 });
    expect(daily.locked!(s)).toMatch(/done/);
    expect(saved(s).seen).toEqual(ids);
  });

  it('a round cut short continues with the next patient: no patient is served, or paid, twice', () => {
    const { boot, storage } = clinic(at(2026, 11, 24, 9));
    const s = boot();
    const completed: string[] = [];
    s.bus.on('case:completed', (e) => completed.push(e.caseId));
    beginRun(s, 'daily');
    const ids = dailyCaseIds(s);
    finish(s);
    s.save.flush();
    // The page is reloaded on patient 1's results and, for whatever reason, the run is not restored
    // (a different browser profile state, a cleared "shift in progress" record): a fresh page, a fresh run.
    storage.removeItem('lumen:core:play');
    const s2 = boot();
    s2.bus.on('case:completed', (e) => completed.push(e.caseId));
    expect(daily.locked!(s2)).toBeUndefined(); // two patients are still waiting
    expect(beginRun(s2, 'daily')).toBe(true);
    expect(onChair(s2)).toBe(ids[1]); // patient 2, not patient 1 again
    finish(s2);
    advanceRun(s2);
    expect(onChair(s2)).toBe(ids[2]);
    finish(s2);
    expect(advanceRun(s2)).toBe(false); // nobody left: the round is over
    expect(completed).toEqual(ids); // each patient signed off (and so paid) exactly once
    expect(dailyRecord(s2)).toMatchObject({ doneToday: true, streak: 1 });
    expect(beginRun(s2, 'daily')).toBe(false);
  });

  it('a reload mid-round restores the run and serves patient 2 next (with the shift-in-progress restore)', () => {
    const { boot, clock } = clinic(at(2026, 11, 24, 9));
    const s = boot();
    trackPlay(s);
    beginRun(s, 'daily');
    const ids = dailyCaseIds(s);
    finish(s);
    s.save.flush();
    const s2 = boot();
    expect(restorePlay(s2)).toMatchObject({ kind: 'results', caseId: ids[0] });
    trackPlay(s2);
    // The results screen reports patient 1 again as it re-opens (the run was rewound to just before).
    s2.run.report(ids[0]!, s2.session.state.get()!.submitted!.score);
    clock.t += 60_000;
    expect(advanceRun(s2)).toBe(true);
    expect(onChair(s2)).toBe(ids[1]);
    expect(saved(s2).seen).toEqual([ids[0]]);
  });

  it('a round that crosses midnight counts for the day it started, and leaves the new day playable', () => {
    const { boot, clock } = clinic(at(2026, 11, 22, 10));
    const s = boot();
    const playWholeRound = () => {
      expect(beginRun(s, 'daily')).toBe(true);
      finish(s);
      advanceRun(s);
      finish(s);
      advanceRun(s);
      finish(s);
      advanceRun(s);
    };
    playWholeRound(); // 22 Nov
    clock.t = at(2026, 11, 23, 10);
    playWholeRound(); // 23 Nov
    expect(dailyRecord(s).streak).toBe(2);

    clock.t = at(2026, 11, 24, 23, 57); // 24 Nov, three minutes to midnight
    expect(beginRun(s, 'daily')).toBe(true);
    const round = dailyCaseIds(s, '2026-11-24');
    expect(finish(s)).toBe(round[0]);
    advanceRun(s);
    clock.t = at(2026, 11, 25, 0, 1); // past midnight
    expect(finish(s)).toBe(round[1]); // still the 24th's patients
    advanceRun(s);
    clock.t = at(2026, 11, 25, 0, 3);
    expect(finish(s)).toBe(round[2]);
    advanceRun(s);
    expect(saved(s)).toMatchObject({ day: '2026-11-24', done: true, streak: 3, lastDoneDay: '2026-11-24' });
    // It is now the 25th: the streak shows 3 and today's round is open, with today's own patients.
    expect(dailyRecord(s)).toMatchObject({ doneToday: false, streak: 3 });
    expect(daily.locked!(s)).toBeUndefined();
    expect(beginRun(s, 'daily')).toBe(true);
    expect(onChair(s)).toBe(dailyCaseIds(s, '2026-11-25')[0]);
    finish(s);
    advanceRun(s);
    finish(s);
    advanceRun(s);
    finish(s);
    expect(dailyRecord(s)).toMatchObject({ doneToday: true, streak: 4 });
  });

  it('a timed-out patient counts as seen; one the player walked out on is still waiting', () => {
    const { boot } = clinic(at(2026, 11, 24, 9));
    const s = boot();
    beginRun(s, 'daily');
    const ids = dailyCaseIds(s);
    s.session.fail('timeout');
    s.run.report(ids[0]!, null);
    advanceRun(s);
    expect(onChair(s)).toBe(ids[1]);
    s.session.fail('abandoned'); // "Leave the exam room"
    abandonRun(s);
    expect(saved(s).seen).toEqual([ids[0]]);
    expect(daily.locked!(s)).toBeUndefined();
    beginRun(s, 'daily');
    expect(onChair(s)).toBe(ids[1]);
  });

  it('never credits a day twice, and a device clock moved back costs nothing', () => {
    const ids = ['a', 'b', 'c'];
    const play = (v: DailySave, day: string) => ids.reduce((acc, id) => notePatient(acc, day, id, 300, ids), v);
    let v = play({ day: '', seen: [], played: 0, done: false, best: 0, streak: 0 }, '2026-11-24');
    expect(v).toMatchObject({ done: true, streak: 1, best: 900, lastDoneDay: '2026-11-24' });
    expect(play(v, '2026-11-24')).toEqual(v); // the same patients again: nothing changes
    v = play(v, '2026-11-25');
    expect(v.streak).toBe(2);
    const back = play(v, '2026-11-23'); // the clock was set back two days
    expect(back).toMatchObject({ done: true, streak: 2, lastDoneDay: '2026-11-25' });
    expect(play(back, '2026-11-26').streak).toBe(3); // the honest next day still continues the streak
  });
});

