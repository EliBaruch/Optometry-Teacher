import { describe, expect, it, vi } from 'vitest';
import {
  COUNTDOWN_PAUSES_IN_INSTRUMENTS, EMERGENCY_COUNTDOWN_HARD_SEC, EMERGENCY_COUNTDOWN_SEC, PLAY_SLOT, abandonRun, advanceRun, attemptKey,
  beginRun, buildFindings, countdownUsedSec, createRouter, createEventBus, createSaveService, createServices, emergencyCountdownSec,
  leastRecentlyMet, memoryStorage, mergeDefaults, noteMet, playSingleCase, restorePlay, trackPlay,
  type ClinicalCase, type GameEvents, type GameServices, type MiniGameResult, type ModeModule, type RewardGrant, type SavedPlay, type SceneModule,
  type StorageAdapter, type TestId,
} from './index';

/**
 * Reliability: a shift survives a reload, the case clock only runs while the player can play,
 * saves survive a second tab and a quick close, and system Back stays inside the game.
 */

const kase: ClinicalCase = {
  id: 'aac', difficulty: 3, tags: [], chiefComplaint: 'Halos',
  patient: { name: 'Tal Levi', age: 64, sex: 'F', avatar: { skin: 2, hair: 'bob', hairColor: '#999', irisColor: '#553', outfit: '#345' } },
  history: [
    { id: 'h1', category: 'symptoms', q: 'Halos?', a: 'Yes', relevance: 'key' },
    { id: 'h2', category: 'social', q: 'Pets?', a: 'A cat', relevance: 'red-herring' },
  ],
  findings: buildFindings(64, { iop: { OD: 52 } }),
  essentialTests: ['tonometry'], helpfulTests: [],
  diagnosis: 'acute-angle-closure', differentials: ['anterior-uveitis'], urgency: 'emergency',
  management: 'Refer', teachingPoints: [],
};
const second: ClinicalCase = { ...kase, id: 'aac-2' };
const third: ClinicalCase = { ...kase, id: 'aac-3' };
const timed: ClinicalCase = { ...kase, id: 'timed', emergency: { timeLimitSec: 120 } };
const manual = (testId: TestId): MiniGameResult => ({
  testId, accuracy: 0.8, timeMs: 1000, findings: [{ label: 'IOP', value: '52 mmHg', eye: 'OD', flag: 'critical' }],
});
const mode: ModeModule = {
  id: 'mini', title: 'Mini', tagline: '', icon: '', accent: '', order: 1, rules: { length: 3, lives: 3 },
  pickNext: (svc, run) => svc.registries.cases.all().find((c) => !run.completed.includes(c.id) && !run.failed.includes(c.id)) ?? null,
};
const scene = (id: string): SceneModule => ({ id, component: () => null as never });

/** One "page": a services container over shared storage, with the plugins a real boot would register. */
function page(storage: StorageAdapter, clock: { t: number }, opts: { track?: boolean } = {}): GameServices {
  const s = createServices({ storage, now: () => clock.t });
  [kase, second, third, timed].forEach((c) => s.registries.cases.register(c));
  s.registries.modes.register(mode);
  ['hub', 'exam', 'results', 'run-summary'].forEach((id) => s.registries.scenes.register(scene(id)));
  if (opts.track !== false) trackPlay(s);
  return s;
}
/** Close the page the way a browser does (pending writes are flushed on pagehide) and open it again. */
function reload(prev: GameServices, storage: StorageAdapter, clock: { t: number }) {
  prev.session.hold('hidden');
  prev.save.flush();
  const s = page(storage, clock, { track: false });
  const restored = restorePlay(s);
  trackPlay(s);
  return { s, restored };
}
const sec = (clock: { t: number }, n: number) => { clock.t += n * 1000; };

describe('save service: tolerant, flushable, shared between tabs', () => {
  it('fills defaults through nested objects and replaces wrong-typed fields with their default', () => {
    const initial = { coins: 10, name: '', on: false, list: [1], nested: { day: null as string | null, n: 0 }, tags: {} as Record<string, number> };
    expect(mergeDefaults(initial, { coins: 'lots', name: 5, on: 'yes', list: 'x', nested: { n: 'three', extra: 1 }, tags: { a: 1 } })).toEqual({
      coins: 10, name: '', on: false, list: [1], nested: { day: null, n: 0, extra: 1 }, tags: { a: 1 },
    });
    // Good values, unknown keys and nullable fields are kept as saved.
    expect(mergeDefaults(initial, { coins: 3, nested: { day: '2026-11-24', n: 2 }, later: true })).toMatchObject({
      coins: 3, name: '', nested: { day: '2026-11-24', n: 2 }, later: true,
    });
    expect(mergeDefaults(initial, null)).toBe(initial);
    expect(mergeDefaults(initial, [1, 2])).toBe(initial);
    expect(mergeDefaults(5, Number.NaN)).toBe(5);
  });

  it('a hand-edited record with the wrong shape loads as defaults instead of breaking its module', () => {
    const storage = memoryStorage();
    storage.setItem('lumen:sys', JSON.stringify({ v: 1, data: { coins: null, owned: 'none' } }));
    storage.setItem('lumen:bad', JSON.stringify(null));
    const save = createSaveService(storage, 0);
    expect(save.slot('sys', { coins: 0, owned: [] as string[] }).get()).toEqual({ coins: 0, owned: [] });
    expect(save.slot('bad', { n: 1 }).get()).toEqual({ n: 1 });
  });

  it('flush() writes what is still waiting in the debounce window', () => {
    vi.useFakeTimers();
    try {
      const storage = memoryStorage();
      const save = createSaveService(storage, 250);
      save.slot('x', { n: 1 }).set({ n: 5 });
      expect(storage.getItem('lumen:x')).toBeNull(); // not yet written
      save.flush();
      expect(JSON.parse(storage.getItem('lumen:x')!)).toEqual({ v: 1, data: { n: 5 } });
      vi.advanceTimersByTime(1000); // nothing left to write twice
      expect(JSON.parse(storage.getItem('lumen:x')!).data.n).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('adopts another tab’s write, so a stale tab cannot wipe newer progress', () => {
    const storage = memoryStorage();
    const tabA = createSaveService(storage, 0);
    const tabB = createSaveService(storage, 0);
    const a = tabA.slot('eco', { coins: 0, gems: 0 });
    const b = tabB.slot('eco', { coins: 0, gems: 0 });
    const seenByB: number[] = [];
    b.subscribe((v) => seenByB.push(v.coins));
    a.set({ coins: 500, gems: 0 });
    tabB.sync('lumen:eco'); // the browser's `storage` event
    expect(b.get().coins).toBe(500);
    expect(seenByB).toEqual([500]);
    b.update((v) => ({ ...v, gems: 1 })); // tab B now builds on tab A's progress
    expect(JSON.parse(storage.getItem('lumen:eco')!).data).toEqual({ coins: 500, gems: 1 });
    tabB.sync('other-site-key');
    tabB.sync('lumen:unknown');
    expect(b.get()).toEqual({ coins: 500, gems: 1 });
  });

  it('a slot with a change of its own still pending keeps it when another tab writes', () => {
    vi.useFakeTimers();
    try {
      const storage = memoryStorage();
      const tabA = createSaveService(storage, 0);
      const tabB = createSaveService(storage, 250);
      tabA.slot('x', { n: 0 });
      const b = tabB.slot('x', { n: 0 });
      b.set({ n: 2 });
      tabA.slot('x', { n: 0 }).set({ n: 1 });
      tabB.sync('lumen:x');
      expect(b.get().n).toBe(2);
      vi.advanceTimersByTime(300);
      expect(JSON.parse(storage.getItem('lumen:x')!).data.n).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reset and import also reset the live slots, so nothing queued can bring the old save back', () => {
    vi.useFakeTimers();
    try {
      const storage = memoryStorage();
      const save = createSaveService(storage, 250);
      const coins = save.slot('eco', { coins: 0 });
      coins.set({ coins: 900 });
      save.flush();
      coins.set({ coins: 950 }); // queued
      save.resetAll();
      expect(coins.get()).toEqual({ coins: 0 });
      vi.advanceTimersByTime(1000);
      save.flush(); // e.g. pagehide right after the reset
      expect(storage.keys().filter((k) => k.startsWith('lumen:'))).toEqual([]);
      save.importAll(JSON.stringify({ 'lumen:eco': JSON.stringify({ v: 1, data: { coins: 42 } }) }));
      expect(coins.get()).toEqual({ coins: 42 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('case clock: only time the player could play counts', () => {
  function live(c: ClinicalCase = timed) {
    const clock = { t: 1_000_000 };
    const s = page(memoryStorage(), clock, { track: false });
    s.session.start(c, 'mini');
    return { s, clock };
  }

  it('a hidden tab holds the clock: no time passes and a timed case cannot expire while away', () => {
    const { s, clock } = live();
    sec(clock, 30);
    s.session.hold('hidden');
    sec(clock, 600); // ten minutes in another app, far beyond the 120 s limit
    expect(s.session.elapsedSec()).toBe(30);
    expect(s.session.held()).toBe(true);
    s.session.release('hidden');
    expect(s.session.elapsedSec()).toBe(30); // back on the paused clock, not on a timeout
    sec(clock, 15);
    expect(s.session.elapsedSec()).toBe(45);
    expect(s.session.state.get()).toMatchObject({ pausedMs: 600_000, pausedAt: undefined });
    const score = s.session.submit(timed.diagnosis, 'emergency');
    expect(score.elapsedSec).toBe(45);
  });

  it('a tutorial inside an instrument holds the countdown, and held time is neither stage time nor decision time', () => {
    const { s, clock } = live();
    sec(clock, 10);
    s.session.beginStage(); // the instrument opens...
    s.session.hold('tutorial'); // ...on its first-time tutorial
    sec(clock, 200);
    expect(s.session.elapsedSec()).toBe(10);
    expect(s.session.stageSec()).toBe(0);
    s.session.release('tutorial');
    sec(clock, 40); // playing the instrument
    s.session.recordTest(manual('tonometry'));
    s.session.endStage();
    sec(clock, 5);
    expect(s.session.elapsedSec()).toBe(55); // the countdown lost 55 s, not 255
    expect(s.session.stageSec()).toBe(40);
    const score = s.session.submit(timed.diagnosis, 'emergency');
    expect(score.elapsedSec).toBe(55);
    expect(score.decisionSec).toBe(15);
  });

  it('holds stack: the clock runs again only when every reason is gone, and a stage closed during a hold is exact', () => {
    const { s, clock } = live();
    s.session.beginStage();
    sec(clock, 20);
    s.session.hold('tutorial');
    s.session.hold('hidden');
    sec(clock, 100);
    s.session.release('tutorial');
    expect(s.session.held()).toBe(true);
    s.session.endStage(); // e.g. the stage is torn down while the tab is hidden
    sec(clock, 100);
    s.session.release('hidden');
    expect(s.session.held()).toBe(false);
    expect(s.session.elapsedSec()).toBe(20);
    expect(s.session.stageSec()).toBe(20);
    // Holding with no case on the chair is harmless, and a case started while hidden starts held.
    s.session.clear();
    s.session.hold('hidden');
    s.session.start(kase, 'mini');
    sec(clock, 50);
    expect(s.session.elapsedSec()).toBe(0);
    s.session.release('hidden');
    sec(clock, 3);
    expect(s.session.elapsedSec()).toBe(3);
  });

  it('the emergency countdown is a decision clock: it stands still inside a hand-played instrument and runs everywhere else', () => {
    const { s, clock } = live(); // 120 s on the clock
    expect(s.session.countdown()).toEqual({ limitSec: 120, usedSec: 0, remainingSec: 120, paused: null });
    sec(clock, 20); // talking to the patient
    expect(s.session.countdown()).toMatchObject({ remainingSec: 100, paused: null });
    s.session.beginStage(); // hands-on inside an instrument...
    sec(clock, 300); // ...for far longer than the whole countdown
    expect(s.session.countdown()).toEqual({ limitSec: 120, usedSec: 20, remainingSec: 100, paused: 'examining' });
    s.session.recordTest(manual('tonometry'));
    s.session.endStage();
    expect(s.session.countdown()).toMatchObject({ remainingSec: 100, paused: null });
    sec(clock, 30); // reading the chart, standing at the diagnosis board: it runs
    expect(s.session.countdown()).toMatchObject({ usedSec: 50, remainingSec: 70, paused: null });
    expect(s.session.decisionSec()).toBe(50);
    expect(s.session.elapsedSec()).toBe(350);
    s.session.hold('hidden'); // a hold stops it too, and says so
    sec(clock, 500);
    expect(s.session.countdown()).toMatchObject({ remainingSec: 70, paused: 'held' });
    s.session.release('hidden');
    // A tutorial inside an instrument is both: it reads as examining.
    s.session.beginStage();
    s.session.hold('tutorial');
    sec(clock, 60);
    expect(s.session.countdown()).toMatchObject({ remainingSec: 70, paused: 'examining' });
    s.session.release('tutorial');
    s.session.endStage();
    sec(clock, 69);
    expect(s.session.countdown()!.remainingSec).toBe(1);
    sec(clock, 500); // nobody timed the case out: the reading stops at zero, never below
    expect(s.session.countdown()).toMatchObject({ usedSec: 120, remainingSec: 0 });
    // A case that is over is not "paused".
    s.session.fail('timeout');
    expect(s.session.countdown()!.paused).toBeNull();
  });

  it('no countdown without a time limit, and one rule says what the countdown has used', () => {
    const { s, clock } = live(kase);
    sec(clock, 40);
    expect(s.session.countdown()).toBeNull();
    s.session.clear();
    expect(s.session.countdown()).toBeNull();
    expect(s.session.decisionSec()).toBe(0);
    expect(COUNTDOWN_PAUSES_IN_INSTRUMENTS).toBe(true);
    expect(countdownUsedSec(100, 40)).toBe(60);
    expect(countdownUsedSec(30, 50)).toBe(0);
    expect(countdownUsedSec(-5)).toBe(0);
    // The countdown lengths: the standard clock up to difficulty 3, the long one above.
    expect([1, 2, 3, 4, 5].map(emergencyCountdownSec)).toEqual([150, 150, 150, 180, 180]);
    expect([EMERGENCY_COUNTDOWN_SEC, EMERGENCY_COUNTDOWN_HARD_SEC]).toEqual([150, 180]);
  });

  it('a finished case is never touched by a hold', () => {
    const { s, clock } = live(kase);
    sec(clock, 5);
    const done = (s.session.submit(kase.diagnosis, 'emergency'), s.session.state.get());
    s.session.hold('hidden');
    s.session.release('hidden');
    expect(s.session.state.get()).toBe(done);
  });
});

describe('a shift in progress survives a reload', () => {
  function playing() {
    const storage = memoryStorage();
    const clock = { t: Date.UTC(2026, 10, 24, 10) };
    const s = page(storage, clock);
    expect(beginRun(s, 'mini')).toBe(true);
    return { storage, clock, s };
  }

  it('restores the same patient with questions, tests, chart, hints, suspects, shift position and attempt seed', () => {
    const { storage, clock, s } = playing();
    const startedAt = s.session.state.get()!.startedAt;
    sec(clock, 20);
    s.session.ask('h1');
    s.session.recordTest(manual('tonometry'));
    s.session.useHint('test:slit-lamp');
    s.session.setSuspects(['acute-angle-closure', 'anterior-uveitis']);
    sec(clock, 10);
    const before = s.session.state.get()!;

    sec(clock, 0);
    const { s: s2, restored } = reload(s, storage, clock);
    expect(restored).toEqual({ kind: 'exam', caseId: 'aac', modeId: 'mini' });
    const back = s2.session.state.get()!;
    expect(back).toMatchObject({
      caseId: 'aac', modeId: 'mini', startedAt, askedQuestions: ['h1'], hintsUsed: 1, hintIds: ['test:slit-lamp'],
      suspects: ['acute-angle-closure', 'anterior-uveitis'], clinicMinutes: before.clinicMinutes,
    });
    expect(back.chart).toEqual(before.chart);
    expect(back.testsDone).toEqual(before.testsDone);
    expect(attemptKey(back)).toBe(attemptKey(before)); // the answer-card order is seeded by it
    expect(s2.run.state.get()).toEqual(s.run.state.get());
    expect(s2.run.mode()?.id).toBe('mini');
  });

  it('time away is not counted, and the case is announced again only when the player is back in the room', () => {
    const { storage, clock, s } = playing();
    sec(clock, 30);
    const { s: s2 } = reload(s, storage, clock);
    const started: GameEvents['case:started'][] = [];
    s2.bus.on('case:started', (e) => started.push(e));
    sec(clock, 3600); // the phone dropped the tab an hour ago
    expect(s2.session.awaitingResume()).toBe(true);
    expect(s2.session.elapsedSec()).toBe(30);
    expect(started).toEqual([]);
    s2.session.release('hidden'); // the page being visible is not enough: the player has not come back in yet
    expect(s2.session.elapsedSec()).toBe(30);
    s2.session.release('away');
    expect(s2.session.awaitingResume()).toBe(false);
    expect(started).toEqual([{ caseId: 'aac', modeId: 'mini', emergency: false, timeLimitSec: undefined, resumed: true }]);
    sec(clock, 12);
    expect(s2.session.elapsedSec()).toBe(42);
    s2.session.hold('away');
    s2.session.release('away');
    expect(started).toHaveLength(1); // re-announced once
  });

  it('a reload inside an instrument keeps the emergency countdown where it stood, before, during and after the welcome back', () => {
    const storage = memoryStorage();
    const clock = { t: Date.UTC(2026, 10, 24, 10) };
    const s = page(storage, clock);
    s.session.start(timed, 'mini'); // 120 s
    sec(clock, 20);
    s.session.beginStage();
    sec(clock, 45); // hands-on when the page goes away
    expect(s.session.countdown()).toMatchObject({ remainingSec: 100, paused: 'examining' });
    const { s: s2 } = reload(s, storage, clock);
    sec(clock, 3600);
    // The instrument is not open any more (its time is kept as stage time); the whole clock is held.
    expect(s2.session.countdown()).toMatchObject({ remainingSec: 100, paused: 'held' });
    expect(s2.session.stageSec()).toBe(45);
    s2.session.release('hidden');
    s2.session.release('away');
    expect(s2.session.countdown()).toMatchObject({ remainingSec: 100, paused: null });
    sec(clock, 10);
    expect(s2.session.countdown()).toMatchObject({ usedSec: 30, remainingSec: 90 });
  });

  it('a crash without any "page hidden" signal still never counts the time away', () => {
    const { storage, clock, s } = playing();
    sec(clock, 30);
    s.session.ask('h1'); // last thing the page wrote
    s.save.flush();
    sec(clock, 500); // the browser is killed at some point in here
    const s2 = page(storage, clock, { track: false });
    expect(restorePlay(s2)?.kind).toBe('exam');
    s2.session.release('away');
    expect(s2.session.elapsedSec()).toBe(30);
  });

  it('a test stage that was open at reload is closed at that moment: its time is kept, the stage is simply re-opened', () => {
    const { storage, clock, s } = playing();
    sec(clock, 10);
    s.session.beginStage();
    sec(clock, 25);
    const { s: s2 } = reload(s, storage, clock);
    sec(clock, 900);
    s2.session.release('away');
    expect(s2.session.state.get()?.stageOpenedAt).toBeUndefined();
    expect(s2.session.stageSec()).toBe(25);
    expect(s2.session.elapsedSec()).toBe(35);
  });

  it('reload on the results screen: the patient is reported to the run exactly once and nothing is paid again', () => {
    const { storage, clock, s } = playing();
    const paid: RewardGrant[] = [];
    // A stand-in engagement system: pays on sign-off, as the real ones do.
    const pay = (svc: GameServices) => svc.bus.on('case:completed', () => {
      const r: RewardGrant = { source: 'core', label: 'Fee', value: '+50' };
      paid.push(r);
      svc.bus.emit('reward:granted', r);
    });
    pay(s);
    s.session.recordTest(manual('tonometry'));
    const score = s.session.submit(kase.diagnosis, 'emergency');
    expect(paid).toHaveLength(1);
    // The results screen opens and reports the case to the run.
    const afterReport = s.run.report('aac', score);
    expect(afterReport.completed).toEqual(['aac']);

    const { s: s2, restored } = reload(s, storage, clock);
    pay(s2);
    expect(restored).toEqual({ kind: 'results', caseId: 'aac', modeId: 'mini', timeout: false });
    expect(paid).toHaveLength(1); // a restore grants nothing
    expect(s2.session.state.get()?.rewards).toEqual([{ source: 'core', label: 'Fee', value: '+50' }]); // still shown
    expect(s2.session.awaitingResume()).toBe(false);
    // The run is back to just before the report; the results screen reports the same patient again.
    expect(s2.run.state.get()?.completed).toEqual([]);
    const again = s2.run.report('aac', s2.session.state.get()!.submitted!.score);
    expect(again).toEqual(afterReport);

    // ...and a second reload on the same screen is just as safe.
    const { s: s3 } = reload(s2, storage, clock);
    expect(s3.run.report('aac', s3.session.state.get()!.submitted!.score)).toEqual(afterReport);
    expect(paid).toHaveLength(1);
    // Next patient: the run moves on from the reported state.
    expect(advanceRun(s3)).toBe(true);
    expect(s3.session.state.get()?.caseId).toBe('aac-2');
    expect(s3.run.state.get()?.completed).toEqual(['aac']);
  });

  it('a reload between sign-off and the results screen reports the case once', () => {
    const { storage, clock, s } = playing();
    s.session.submit(kase.diagnosis, 'emergency');
    const { s: s2, restored } = reload(s, storage, clock);
    expect(restored?.kind).toBe('results');
    expect(s2.run.state.get()?.completed).toEqual([]);
    expect(s2.run.report('aac', s2.session.state.get()!.submitted!.score).completed).toEqual(['aac']);
  });

  it('a timed-out case comes back to its results as a timeout', () => {
    const { storage, clock, s } = playing();
    s.session.fail('timeout');
    expect(reload(s, storage, clock).restored).toEqual({ kind: 'results', caseId: 'aac', modeId: 'mini', timeout: true });
  });

  it('between patients the run comes back on its own', () => {
    const { storage, clock, s } = playing();
    const score = s.session.submit(kase.diagnosis, 'emergency');
    s.run.report('aac', score);
    s.session.clear();
    const { s: s2, restored } = reload(s, storage, clock);
    expect(restored).toEqual({ kind: 'run', modeId: 'mini' });
    expect(s2.run.state.get()?.completed).toEqual(['aac']);
    expect(advanceRun(s2)).toBe(true);
    expect(s2.session.state.get()?.caseId).toBe('aac-2');
  });

  it('announces a restored run as mode:resumed, never as a new mode:started', () => {
    const { storage, clock, s } = playing();
    s.session.hold('hidden');
    s.save.flush();
    const s2 = page(storage, clock, { track: false });
    const events: string[] = [];
    s2.bus.onAny((e) => events.push(e));
    restorePlay(s2);
    expect(events).toContain('mode:resumed');
    expect(events).not.toContain('mode:started');
    expect(events).not.toContain('case:started');
  });

  const stored = (storage: StorageAdapter) => (JSON.parse(storage.getItem(`lumen:${PLAY_SLOT}`) ?? 'null') as { data: SavedPlay | null } | null)?.data ?? null;

  it('leaving the exam room, finishing the run, or closing a single case clears the saved shift', () => {
    const a = playing();
    a.s.save.flush();
    expect(stored(a.storage)?.session?.caseId).toBe('aac');
    a.s.session.fail('abandoned');
    abandonRun(a.s);
    a.s.save.flush();
    expect(stored(a.storage)).toBeNull();
    expect(reload(a.s, a.storage, a.clock).restored).toBeNull();

    const b = playing();
    for (const id of ['aac', 'aac-2', 'aac-3', 'timed']) {
      if (b.s.session.state.get()?.caseId !== id) continue;
      b.s.run.report(id, b.s.session.submit(kase.diagnosis, 'emergency'));
      advanceRun(b.s);
    }
    expect(b.s.run.state.get()).toBeNull(); // three patients: the run ended by itself
    b.s.save.flush();
    // No shift is saved any more: only the report that is on screen (see the report test below)...
    expect(stored(b.storage)).toMatchObject({ run: null, session: null });
    b.s.router.go('hub'); // ...and nothing at all once the player has left it.
    b.s.save.flush();
    expect(stored(b.storage)).toBeNull();

    const c = { storage: memoryStorage(), clock: { t: 5_000_000 } };
    const single = page(c.storage, c.clock);
    playSingleCase(single, 'aac');
    single.save.flush();
    expect(stored(c.storage)?.run).toBeNull();
    expect(reload(single, c.storage, c.clock).restored).toEqual({ kind: 'exam', caseId: 'aac', modeId: 'single' });
    single.session.clear();
    single.save.flush();
    expect(stored(c.storage)).toBeNull();
  });

  it('a reload on the end-of-run report shows the report again (not the title), and grants nothing', () => {
    const { storage, clock, s } = playing(); // a three-patient run
    for (let i = 0; i < 3; i++) {
      const cur = s.session.state.get()!;
      s.run.report(cur.caseId, s.session.submit(kase.diagnosis, 'emergency'));
      advanceRun(s);
    }
    expect(s.router.current.get().id).toBe('run-summary');
    const snapshot = s.router.current.get().params.snapshot;
    expect(snapshot).toMatchObject({ modeId: 'mini', completed: ['aac', 'aac-2', 'aac-3'] });
    s.save.flush();
    expect(stored(storage)).toMatchObject({ run: null, session: null, summary: snapshot });

    const s2 = page(storage, clock, { track: false });
    const events: string[] = [];
    s2.bus.onAny((e) => events.push(e));
    const restored = restorePlay(s2);
    trackPlay(s2);
    expect(restored).toEqual({ kind: 'summary', modeId: 'mini', snapshot });
    expect(s2.run.state.get()).toBeNull(); // the run is over: nothing is resumed, started or ended again
    expect(s2.session.state.get()).toBeNull();
    expect(events).toEqual([]);
    s2.router.replace('run-summary', { modeId: 'mini', snapshot }); // where the app sends the player
    s2.save.flush();
    expect(stored(storage)?.summary).toEqual(snapshot);
    // Leaving the report forgets it: the next visit starts at the front door as usual.
    s2.router.go('hub');
    s2.save.flush();
    expect(stored(storage)).toBeNull();
    expect(restorePlay(page(storage, clock, { track: false }))).toBeNull();
  });

  it('a report that cannot be shown again is dropped quietly', () => {
    const { storage, clock, s } = playing();
    s.save.flush();
    const raw = JSON.parse(storage.getItem(`lumen:${PLAY_SLOT}`)!) as { v: number; data: SavedPlay };
    const put = (data: unknown) => storage.setItem(`lumen:${PLAY_SLOT}`, JSON.stringify({ v: raw.v, data }));
    const run = raw.data.run!;
    put({ at: 1, run: null, session: null, summary: { ...run, modeId: 'gone' } }); // the mode was removed
    expect(restorePlay(page(storage, clock, { track: false }))).toBeNull();
    put({ at: 1, run: null, session: null, summary: { ...run, completed: 'all' } }); // hand-edited
    expect(restorePlay(page(storage, clock, { track: false }))).toBeNull();
    put({ at: 1, run: null, session: null, summary: run });
    expect(restorePlay(page(storage, clock, { track: false }))).toEqual({ kind: 'summary', modeId: 'mini', snapshot: run });
    // A run in progress always wins over a stale report.
    put({ ...raw.data, summary: { ...run, seed: 'old' } });
    expect(restorePlay(page(storage, clock, { track: false }))?.kind).toBe('exam');
    // Starting another run from the report replaces it in the save.
    const live = page(storage, clock);
    live.router.replace('run-summary', { modeId: 'mini', snapshot: run });
    expect(beginRun(live, 'mini')).toBe(true);
    live.save.flush();
    expect(JSON.parse(storage.getItem(`lumen:${PLAY_SLOT}`)!).data.summary).toBeUndefined();
  });

  it('drops a saved shift that no longer fits the game instead of failing', () => {
    const { storage, clock, s } = playing();
    s.save.flush();
    const raw = JSON.parse(storage.getItem(`lumen:${PLAY_SLOT}`)!) as { v: number; data: SavedPlay };
    const put = (data: unknown) => storage.setItem(`lumen:${PLAY_SLOT}`, JSON.stringify({ v: raw.v, data }));
    const boot = () => {
      const p = page(storage, clock, { track: false });
      return { p, restored: restorePlay(p) };
    };
    put({ ...raw.data, session: { ...raw.data.session, caseId: 'gone' } }); // the case was removed: the run survives
    expect(boot().restored).toEqual({ kind: 'run', modeId: 'mini' });
    put({ ...raw.data, run: { ...raw.data.run, modeId: 'gone' } }); // the mode was removed: nothing to go back to
    expect(boot().restored).toBeNull();
    put({ ...raw.data, session: { caseId: 'aac', askedQuestions: 'all' } }); // hand-edited
    expect(boot().restored).toBeNull();
    put('nonsense');
    const last = boot();
    expect(last.restored).toBeNull();
    expect(last.p.session.state.get()).toBeNull();
    expect(last.p.run.state.get()).toBeNull();
  });

  it('rewards earned elsewhere while a restored case waits are not added to its results', () => {
    const { storage, clock, s } = playing();
    const { s: s2 } = reload(s, storage, clock);
    s2.bus.emit('reward:granted', { source: 'core', label: 'Daily gift', value: '+30' });
    expect(s2.session.state.get()?.rewards).toEqual([]);
    s2.session.release('away');
    s2.bus.emit('reward:granted', { source: 'core', label: 'Fee', value: '+50' });
    expect(s2.session.state.get()?.rewards).toHaveLength(1);
  });
});

describe('run flow', () => {
  it('beginRun closes a run that is still open before starting another', () => {
    const clock = { t: 1 };
    const s = page(memoryStorage(), clock, { track: false });
    const other: ModeModule = { ...mode, id: 'other' };
    s.registries.modes.register(other);
    const events: [string, unknown][] = [];
    s.bus.onAny((e, p) => events.push([e, p]));
    beginRun(s, 'mini');
    s.router.replace('hub'); // back at the hub with the shift still open
    expect(beginRun(s, 'other')).toBe(true);
    const names = events.map(([e]) => e);
    expect(names.filter((e) => e === 'mode:ended')).toHaveLength(1);
    expect(events.find(([e]) => e === 'mode:ended')?.[1]).toMatchObject({ modeId: 'mini', finished: false });
    expect(events.find(([e]) => e === 'case:failed')?.[1]).toMatchObject({ caseId: 'aac', reason: 'abandoned' });
    expect(names.indexOf('mode:ended')).toBeLessThan(names.lastIndexOf('mode:started'));
    expect(s.run.state.get()).toMatchObject({ modeId: 'other', completed: [], failed: [] });
    // A locked mode never costs the open run.
    const locked: ModeModule = { ...mode, id: 'locked', locked: () => 'later' };
    s.registries.modes.register(locked);
    expect(beginRun(s, 'locked')).toBe(false);
    expect(s.run.state.get()?.modeId).toBe('other');
  });

  it('moving between the scenes of a run replaces the route, so Back never returns into a finished patient', () => {
    const s = page(memoryStorage(), { t: 1 }, { track: false });
    s.router.replace('hub');
    beginRun(s, 'mini'); // hub → exam (pushed)
    s.router.replace('results', { caseId: 'aac' }); // what the exam room does on sign-off
    s.run.report('aac', { diagnosisCorrect: true, total: 900 } as never);
    advanceRun(s); // results → next exam
    expect(s.router.current.get()).toMatchObject({ id: 'exam', params: { caseId: 'aac-2' } });
    expect(s.router.systemBack()).toBe(true);
    expect(s.router.current.get().id).toBe('hub'); // not the first patient's results or exam room
    expect(s.router.systemBack()).toBe(false); // nothing behind the hub: the gesture may leave the game
  });
});

describe('router: system Back', () => {
  it('asks overlays, then the host’s dialog, then the scene, then goes to the previous scene', () => {
    const router = createRouter(createEventBus(), { id: 'title', params: {} });
    router.go('hub');
    router.go('exam');
    const calls: string[] = [];
    let overlayOpen = true;
    const off = router.intercept((stage) => {
      calls.push(stage);
      if (stage === 'overlay') {
        if (!overlayOpen) return false;
        overlayOpen = false;
        return true;
      }
      return true; // the exam room answers "go back" itself
    });
    expect(router.systemBack(() => { calls.push('dialog'); return false; })).toBe(true);
    expect(calls).toEqual(['overlay']);
    expect(router.systemBack(() => { calls.push('dialog'); return true; })).toBe(true);
    expect(calls).toEqual(['overlay', 'overlay', 'dialog']);
    expect(router.systemBack(() => false)).toBe(true);
    expect(calls.slice(3)).toEqual(['overlay', 'scene']);
    expect(router.current.get().id).toBe('exam'); // never left
    off();
    expect(router.systemBack()).toBe(true);
    expect(router.current.get().id).toBe('hub');
    expect(router.systemBack()).toBe(true);
    expect(router.current.get().id).toBe('title');
    expect(router.systemBack()).toBe(false);
  });

  it('going back to the lobby is going home: Back from there never re-opens a visit that is over', () => {
    const router = createRouter(createEventBus(), { id: 'title', params: {} });
    router.go('hub');
    router.go('exam', { caseId: 'a' });
    router.replace('results', { caseId: 'a' });
    router.go('codex'); // reading up from the results...
    router.back(); // ...and back to them
    expect(router.current.get().id).toBe('results');
    router.go('hub'); // "Back to the clinic"
    expect(router.systemBack()).toBe(true);
    expect(router.current.get().id).toBe('title'); // not the results, not the exam room
    expect(router.systemBack()).toBe(false);

    // Leaving the exam room for the lobby (the visit was abandoned) is the same.
    const r2 = createRouter(createEventBus(), { id: 'hub', params: {} });
    r2.go('codex');
    r2.go('exam', { caseId: 'b' }); // "practise this case" from the codex
    r2.go('hub');
    expect(r2.systemBack()).toBe(false); // home, with nothing behind it

    // A visit restored straight into the exam room after a reload has no lobby behind it yet.
    const r3 = createRouter(createEventBus(), { id: 'exam', params: {} });
    r3.go('hub');
    expect(r3.systemBack()).toBe(false);
    // Ordinary pages still come back as before.
    r3.go('settings');
    expect(r3.systemBack()).toBe(true);
    expect(r3.current.get().id).toBe('hub');
    r3.go('lounge');
    r3.go('hub'); // a page whose own back button "goes to the hub"
    expect(r3.systemBack()).toBe(false);
  });

  it('a scene with nothing behind it goes to the hub, and a throwing interceptor is skipped', () => {
    const router = createRouter(createEventBus(), { id: 'results', params: {} });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    router.intercept(() => { throw new Error('boom'); });
    expect(router.systemBack()).toBe(true);
    expect(router.current.get().id).toBe('hub');
    expect(router.systemBack()).toBe(false);
    err.mockRestore();
  });
});

describe('which patient of a diagnosis to bring back', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  it('keeps a log of cases in the order they were last met', () => {
    expect(noteMet(undefined, 'a')).toEqual(['a']);
    expect(noteMet(['a', 'b'], 'a')).toEqual(['b', 'a']); // met again: moved to the end
    expect(noteMet(['a', 'b', 'c'], 'd', 3)).toEqual(['b', 'c', 'd']); // capped
    expect(noteMet('nonsense' as never, 'a')).toEqual(['a']);
  });
  it('prefers patients never met, else the one met longest ago', () => {
    expect(leastRecentlyMet([a, b, c], [])).toEqual([a, b, c]);
    expect(leastRecentlyMet([a, b, c], ['b'])).toEqual([a, c]);
    expect(leastRecentlyMet([a, b, c], ['c', 'a', 'b'])).toEqual([c]);
    expect(leastRecentlyMet([a, b], noteMet(['a', 'b'], 'a'))).toEqual([b]);
    expect(leastRecentlyMet([a], ['a'])).toEqual([a]);
    expect(leastRecentlyMet([], ['a'])).toEqual([]);
    expect(leastRecentlyMet([a, b], undefined)).toEqual([a, b]);
  });
});
