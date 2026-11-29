import { describe, expect, it } from 'vitest';
import {
  advanceRun, beginRun, buildFindings, createServices, dayKey, memoryStorage, restorePlay, trackPlay,
  type ClinicalCase, type GameServices, type ModeModule, type RewardGrant, type ScoreBreakdown, type StorageAdapter,
} from '@core';
import streaks, { isStreaksActive, streaksOf } from './index';
import { EMPTY_COMBO, freshCombo, resumeCombo } from './combo';
import { SLOT, sanitize } from './state';

const DAY = 86_400_000;
const T0 = new Date(2026, 2, 2, 10).getTime();

function score(correct: boolean, over: Partial<ScoreBreakdown> = {}): ScoreBreakdown {
  return {
    total: correct ? 1200 : 300, max: 1300, grade: correct ? 'A' : 'F', perfect: false, diagnosisCorrect: correct, urgencyCorrect: correct,
    correctDiagnosisId: 'poag', chosenDiagnosisId: correct ? 'poag' : 'dry-eye', parts: [], essentialMissed: correct ? [] : ['tonometry'],
    unnecessaryTests: [], keyQuestionsAsked: 2, keyQuestionsTotal: 2, skillAvg: 0.8, elapsedSec: 100, parSec: 120, ...over,
  };
}

function setup() {
  let now = T0;
  const services = createServices({ now: () => now });
  const log = { rewards: [] as RewardGrant[], xp: [] as number[], coins: [] as number[], achievements: [] as string[], toasts: [] as string[] };
  services.bus.on('reward:granted', (r) => log.rewards.push(r));
  services.bus.on('xp:grant', (e) => log.xp.push(e.amount));
  services.bus.on('currency:grant', (e) => log.coins.push(e.amount));
  services.bus.on('achievement:unlocked', (e) => log.achievements.push(e.id));
  services.bus.on('toast', (e) => log.toasts.push(e.message));
  const off = streaks.install(services);
  const finish = (correct: boolean, modeId = 'shift', over: Partial<ScoreBreakdown> = {}) =>
    services.bus.emit('case:completed', { caseId: `c${Math.random()}`, modeId, score: score(correct, over) });
  return { services, log, off, finish, advance: (days: number) => (now += days * DAY) };
}

const ctlOf = (s: GameServices) => streaksOf(s)!;

describe('streaks system', () => {
  it('is a plugin with a neutral player-facing name', () => {
    expect(streaks.id).toBe('streaks');
    expect(streaks.name).toBe('Streaks');
  });

  it('builds the combo, pays quality-scaled XP and announces it', () => {
    const { services, log, finish } = setup();
    services.bus.emit('mode:started', { modeId: 'shift' });
    finish(true);
    expect(log.xp).toEqual([]);
    finish(true);
    finish(true);
    expect(ctlOf(services).combo.get().count).toBe(3);
    expect(log.xp.length).toBe(2);
    const combo = log.rewards.filter((r) => r.source === 'streaks' && r.label.startsWith('Combo'));
    expect(combo.map((r) => r.label)).toEqual(['Combo ×1.5 · 2 in a row', 'Combo ×2 · 3 in a row']);
  });

  it('replaying single patients (Codex practice) builds no combo and pays no combo XP', () => {
    const { services, log, finish } = setup();
    for (let i = 0; i < 25; i++) finish(true, 'single');
    expect(ctlOf(services).combo.get().count).toBe(0);
    expect(ctlOf(services).state.get().bestCombo).toBe(0);
    expect(ctlOf(services).state.get().bests.single?.combo ?? 0).toBe(0);
    expect(log.xp).toEqual([]);
    expect(log.rewards.filter((r) => r.label.startsWith('Combo'))).toEqual([]);
    expect(ctlOf(services).echo.get()?.step.outcome).toBe('solo');
    // It still counts as practice for the daily flame, and still tracks a personal best score.
    expect(ctlOf(services).state.get().daily.current).toBe(1);
    expect(ctlOf(services).state.get().bests.single?.caseScore).toBe(1200);
  });

  it('a single patient in the middle of a run leaves the run combo untouched', () => {
    const { services, finish } = setup();
    services.bus.emit('mode:started', { modeId: 'shift' });
    finish(true);
    finish(true);
    finish(true, 'single');
    finish(false, 'single');
    services.bus.emit('case:failed', { caseId: 'solo-timeout', modeId: 'single', reason: 'timeout' });
    expect(ctlOf(services).combo.get()).toMatchObject({ modeId: 'shift', count: 2 });
    finish(true);
    expect(ctlOf(services).combo.get().count).toBe(3);
  });

  it('a blind correct guess is never "solid": it banks no streak freeze', () => {
    const { services, log, finish } = setup();
    // Grade B on paper, but every essential test was skipped.
    for (let i = 0; i < 12; i++) finish(true, 'shift', { grade: 'B', guessed: true });
    expect(ctlOf(services).state.get().daily.freezes).toBe(0);
    expect(ctlOf(services).state.get().daily.freezeProgress).toBe(0);
    expect(log.rewards.some((r) => r.label === 'Streak freeze banked')).toBe(false);
    for (let i = 0; i < 5; i++) finish(true, 'shift', { grade: 'B' });
    expect(ctlOf(services).state.get().daily.freezes).toBe(1);
  });

  it('grants one "combo saved" per run for a thorough, safely triaged miss', () => {
    const { services, log, finish } = setup();
    services.bus.emit('mode:started', { modeId: 'rush' });
    finish(true, 'rush');
    finish(true, 'rush');
    finish(false, 'rush', { urgencyCorrect: true, essentialMissed: [] });
    expect(ctlOf(services).combo.get().count).toBe(2);
    expect(log.rewards.some((r) => r.label.startsWith('Combo saved'))).toBe(true);
    finish(false, 'rush', { urgencyCorrect: true, essentialMissed: [] });
    expect(ctlOf(services).combo.get().count).toBe(0);
    // a new run re-arms the safety net
    services.bus.emit('mode:started', { modeId: 'rush' });
    expect(ctlOf(services).combo.get().graceUsed).toBe(false);
  });

  it('keeps a daily flame, pays milestones in lumens and never punishes a gap', () => {
    const { services, log, finish, advance } = setup();
    for (let d = 0; d < 7; d++) {
      finish(true);
      finish(true);
      if (d < 6) advance(1);
    }
    const st = ctlOf(services).state.get();
    expect(st.daily.current).toBe(7);
    expect(log.coins).toEqual([40, 100]);
    expect(log.achievements).toEqual(['streaks-week']);
    // two quiet days, freezes cover them automatically
    expect(st.daily.freezes).toBeGreaterThanOrEqual(2);
    advance(3);
    finish(true);
    expect(ctlOf(services).state.get().daily.current).toBe(8);
    expect(ctlOf(services).state.get().daily.frozen.length).toBe(2);
  });

  it('a broken streak can be rekindled', () => {
    const { services, finish, advance, log } = setup();
    for (let d = 0; d < 4; d++) {
      finish(true, 'shift', { grade: 'C' });
      advance(1);
    }
    advance(5);
    finish(false);
    expect(ctlOf(services).state.get().daily.current).toBe(1);
    expect(ctlOf(services).state.get().daily.mend?.lost).toBe(4);
    finish(true, 'review');
    expect(ctlOf(services).state.get().daily.current).toBe(5);
    expect(log.rewards.some((r) => r.label === 'Flame rekindled')).toBe(true);
  });

  it('tracks personal bests per mode and reports a new best run', () => {
    const { services, finish, log } = setup();
    services.bus.emit('mode:started', { modeId: 'rush' });
    finish(true, 'rush');
    services.bus.emit('mode:ended', { modeId: 'rush', casesCompleted: 1, totalScore: 1000 });
    expect(ctlOf(services).runEcho.get()).toMatchObject({ isNewBest: true, prevBest: 0 });
    services.bus.emit('mode:started', { modeId: 'rush' });
    finish(true, 'rush', { total: 1250 });
    expect(log.rewards.some((r) => r.label.startsWith('Personal best'))).toBe(true);
    services.bus.emit('mode:ended', { modeId: 'rush', casesCompleted: 1, totalScore: 1400 });
    expect(ctlOf(services).state.get().bests.rush).toMatchObject({ run: 1400, caseScore: 1250 });
    expect(log.toasts.some((t) => t.includes('New personal best'))).toBe(true);
  });

  it('persists to its own slot and survives a reload', () => {
    const { services, finish } = setup();
    finish(true);
    const raw = services.save.slot<{ daily: { lastDay: string } }>(SLOT, { daily: { lastDay: '' } }).get();
    expect(raw.daily.lastDay).toBe(dayKey(T0));
  });

  it('install is idempotent and uninstall unsubscribes everything', () => {
    const { services, off, finish } = setup();
    const off2 = streaks.install(services);
    finish(true);
    finish(true);
    expect(ctlOf(services).combo.get().count).toBe(2);
    off2();
    off();
    expect(isStreaksActive(services)).toBe(false);
    expect(streaksOf(services)).toBeNull();
    expect(() => finish(true)).not.toThrow();
    // widgets stay registered (no unregister in registries) but render nothing
    expect(services.registries.hud.has('streaks:flame')).toBe(true);
  });

  it('never shows internal design words to players', () => {
    const { log, finish, advance, services } = setup();
    services.bus.emit('mode:started', { modeId: 'shift' });
    for (let d = 0; d < 31; d++) {
      for (let i = 0; i < 6; i++) finish(i !== 3, 'shift', i === 3 ? { urgencyCorrect: true, essentialMissed: [] } : {});
      advance(d % 9 === 8 ? 4 : 1);
    }
    services.bus.emit('mode:ended', { modeId: 'shift', casesCompleted: 3, totalScore: 99999 });
    const text = [...log.rewards.map((r) => `${r.label} ${r.value}`), ...log.toasts, streaks.name].join(' ').toLowerCase();
    expect(text).not.toMatch(/\b(sins?|deadly|vice|pride|greed|envy|gluttony|lust|wrath|sloth)\b/);
  });
});

describe('streaks: a reload mid-shift changes nothing', () => {
  const mkCase = (id: string): ClinicalCase => ({
    id, difficulty: 2, tags: [], chiefComplaint: 'Blur',
    patient: { name: 'Tal Levi', age: 50, sex: 'F', avatar: { skin: 2, hair: 'bob', hairColor: '#999', irisColor: '#553', outfit: '#345' } },
    history: [], findings: buildFindings(50), essentialTests: [], helpfulTests: [],
    diagnosis: 'poag', differentials: ['cataract'], urgency: 'routine', management: '', teachingPoints: [],
  });
  const mode: ModeModule = {
    id: 'rush', title: 'Rush', tagline: '', icon: '', accent: '', order: 1, rules: { length: 'endless', lives: 3 },
    pickNext: (svc, run) => svc.registries.cases.all().find((c) => !run.completed.includes(c.id) && !run.failed.includes(c.id)) ?? null,
  };
  /** One "page" over shared storage, with the plugins a real boot registers before it restores the shift. */
  function page(storage: StorageAdapter) {
    const services = createServices({ storage, now: () => T0 });
    ['a', 'b', 'c', 'd', 'e'].forEach((id) => services.registries.cases.register(mkCase(id)));
    services.registries.modes.register(mode);
    ['hub', 'exam', 'results', 'run-summary'].forEach((id) => services.registries.scenes.register({ id, component: () => null as never }));
    const log = { rewards: [] as RewardGrant[], xp: [] as number[] };
    services.bus.on('reward:granted', (r) => log.rewards.push(r));
    services.bus.on('xp:grant', (e) => log.xp.push(e.amount));
    streaks.install(services);
    return { services, log };
  }
  /** What the results screen does for the patient on the chair, then on to the next one. */
  const signOff = (s: GameServices, correct = true) => s.session.submit(correct ? 'poag' : 'cataract', 'routine');
  const reportAndNext = (s: GameServices) => {
    const cur = s.session.state.get()!;
    s.run.report(cur.caseId, cur.submitted?.score ?? null);
    return advanceRun(s);
  };
  function reload(prev: GameServices, storage: StorageAdapter) {
    prev.session.hold('hidden');
    prev.save.flush();
    const next = page(storage);
    const restored = restorePlay(next.services);
    trackPlay(next.services);
    return { ...next, restored };
  }

  it('the combo HUD still shows the combo after a reload in the exam room, and the next patient builds on it', () => {
    const storage = memoryStorage();
    const p1 = page(storage);
    trackPlay(p1.services);
    expect(beginRun(p1.services, 'rush')).toBe(true);
    signOff(p1.services);
    reportAndNext(p1.services);
    signOff(p1.services);
    reportAndNext(p1.services); // the third patient is on the chair, combo of 2
    expect(ctlOf(p1.services).combo.get()).toMatchObject({ modeId: 'rush', count: 2, cases: 2 });
    expect(p1.log.rewards.map((r) => r.label)).toEqual(['Combo ×1.5 · 2 in a row']);

    const p2 = reload(p1.services, storage);
    expect(p2.restored).toMatchObject({ kind: 'exam', caseId: 'c' });
    expect(ctlOf(p2.services).combo.get()).toEqual(ctlOf(p1.services).combo.get());
    expect(p2.log).toEqual({ rewards: [], xp: [] }); // re-arming pays and announces nothing
    p2.services.session.release('hidden');
    p2.services.session.release('away'); // the player carries on
    expect(p2.log).toEqual({ rewards: [], xp: [] });
    signOff(p2.services);
    expect(ctlOf(p2.services).combo.get()).toMatchObject({ count: 3, best: 3, cases: 3 });
    expect(p2.log.rewards.map((r) => r.label)).toEqual(['Combo ×2 · 3 in a row']); // exactly what an unbroken shift pays
  });

  it('a reload on a patient\'s results never counts that patient twice, and the grace already spent stays spent', () => {
    const storage = memoryStorage();
    const p1 = page(storage);
    trackPlay(p1.services);
    beginRun(p1.services, 'rush');
    signOff(p1.services);
    reportAndNext(p1.services);
    signOff(p1.services);
    reportAndNext(p1.services);
    // A thorough, safely triaged miss: the once-per-run "combo saved".
    p1.services.session.submit('cataract', 'routine');
    expect(ctlOf(p1.services).combo.get()).toMatchObject({ count: 2, graceUsed: true, cases: 3 });
    const cur = p1.services.session.state.get()!;
    p1.services.run.report(cur.caseId, cur.submitted!.score); // the results screen is open

    const p2 = reload(p1.services, storage);
    expect(p2.restored).toMatchObject({ kind: 'results', caseId: 'c' });
    expect(ctlOf(p2.services).combo.get()).toEqual({ modeId: 'rush', count: 2, best: 2, graceUsed: true, cases: 3 });
    reportAndNext(p2.services); // the results screen reports the same patient again and moves on
    expect(ctlOf(p2.services).combo.get()).toMatchObject({ count: 2, cases: 3 });
    expect(p2.log).toEqual({ rewards: [], xp: [] });
    p2.services.session.submit('cataract', 'routine'); // a second miss: no second grace after the reload
    expect(ctlOf(p2.services).combo.get()).toMatchObject({ count: 0, graceUsed: true, cases: 4 });
  });

  it('a page with no shift to restore shows no combo, and the saved combo is cleared when the run ends', () => {
    const storage = memoryStorage();
    const p1 = page(storage);
    trackPlay(p1.services);
    beginRun(p1.services, 'rush');
    signOff(p1.services);
    expect(p1.services.save.slot(SLOT, null as never).get()).toMatchObject({ combo: { modeId: 'rush', count: 1 } });
    p1.services.run.end();
    p1.services.session.clear();
    expect((p1.services.save.slot(SLOT, null as never).get() as { combo?: unknown }).combo).toBeUndefined();
    const p2 = reload(p1.services, storage);
    expect(p2.restored).toBeNull();
    expect(ctlOf(p2.services).combo.get()).toEqual(EMPTY_COMBO);
  });

  it('only a combo that belongs to the restored run is put back, and a damaged one is read safely', () => {
    const saved = { modeId: 'rush', count: 2, best: 3, graceUsed: true, cases: 4 };
    expect(resumeCombo(saved, 'rush', 4)).toBe(saved);
    expect(resumeCombo(saved, 'rush', 3)).toBe(saved); // closed on the results of patient 4
    expect(resumeCombo(saved, 'shift', 4)).toEqual({ ...freshCombo('shift'), cases: 4 });
    expect(resumeCombo(saved, 'rush', 1)).toEqual({ ...freshCombo('rush'), cases: 1 });
    expect(resumeCombo(undefined, 'rush', 2)).toEqual({ ...freshCombo('rush'), cases: 2 });
    expect(sanitize({ combo: { modeId: 'rush', count: '2', best: null, graceUsed: 'yes', cases: 2.7 } }).combo)
      .toEqual({ modeId: 'rush', count: 0, best: 0, graceUsed: false, cases: 2 });
    expect(sanitize({ combo: { modeId: 7 } }).combo).toBeUndefined();
    expect(sanitize({ combo: 'x' }).combo).toBeUndefined();
    expect(sanitize({ combo: { modeId: 'rush', count: 4, best: 1 } }).combo).toMatchObject({ count: 4, best: 4 });
  });
});
