import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  advanceRun, beginRun, buildFindings, createServices, memoryStorage, restorePlay, trackPlay,
  type ClinicalCase, type EventName, type GameServices, type Grade, type ModeModule, type ScoreBreakdown, type StorageAdapter,
} from '@core';
import economy from './index';
import { DAILY_FULL_RATE, DAILY_PRACTICE_CAP, MAX_UNOPENED } from './catalog';
import { SLOT, STORAGE_FULL_PAYOUT, activeEconomy, economyFor, initialState, readLive, sanitizeState } from './store';
import { DEFAULT_EQUIPPED, STARTER_ITEMS, CATALOG, itemById } from './catalog';

function score(grade: Grade, correct = true, perfect = false): ScoreBreakdown {
  const total = { S: 1250, A: 1080, B: 900, C: 700, D: 400, F: 150 }[grade];
  return {
    total, max: 1300, grade, perfect, diagnosisCorrect: correct, urgencyCorrect: true,
    correctDiagnosisId: 'poag', chosenDiagnosisId: correct ? 'poag' : 'cataract',
    parts: [{ id: 'efficiency', label: 'Efficiency', points: 80, max: 100 }],
    essentialMissed: [], unnecessaryTests: [], keyQuestionsAsked: 1, keyQuestionsTotal: 1, skillAvg: 1, elapsedSec: 60, parSec: 120,
  };
}

function setup(seed = 'test') {
  let now = new Date(2026, 10, 24, 10).getTime();
  const services = createServices({ seed, now: () => now });
  const log: { e: EventName; p: any }[] = [];
  services.bus.onAny((e, p) => log.push({ e, p }));
  const uninstall = economy.install(services);
  return { services, log, uninstall, store: economyFor(services), advance: (ms: number) => void (now += ms) };
}

const HOUR = 3600_000;
/** Complete one case and return the lumens it paid. */
function pay(x: ReturnType<typeof setup>, grade: Grade, id: string, modeId = 'shift', over: Partial<ScoreBreakdown> = {}): number {
  const before = x.store.balance;
  x.services.bus.emit('case:completed', { caseId: id, modeId, score: { ...score(grade), ...over } });
  return x.store.balance - before;
}

const complete = (s: GameServices, grade: Grade, correct = true, id = 'c1') =>
  s.bus.emit('case:completed', { caseId: id, modeId: 'shift', score: score(grade, correct) });

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe('economy system', () => {
  it('pays a fee on case:completed and announces it', () => {
    const { services, log, store, uninstall } = setup();
    cleanup = uninstall;
    complete(services, 'A');
    expect(store.balance).toBeGreaterThan(0);
    const changed = log.find((l) => l.e === 'currency:changed');
    expect(changed?.p).toEqual({ balance: store.balance, delta: store.balance });
    expect(log.some((l) => l.e === 'reward:granted' && l.p.source === 'economy' && l.p.label === 'Consultation fee')).toBe(true);
    expect(store.lastCase.get()?.fee.total).toBe(store.balance);
  });

  it('awards a crate for an S grade and on momentum milestones', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    complete(services, 'S', true, 'a');
    expect(store.state.get().crates.map((c) => c.kind)).toEqual(['case']);
    complete(services, 'B', true, 'b');
    complete(services, 'B', true, 'c');
    expect(store.state.get().crates.map((c) => c.kind)).toEqual(['case', 'momentum']);
  });

  it('a wrong diagnosis resets momentum but never takes coins away', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    complete(services, 'B');
    complete(services, 'B');
    const before = store.balance;
    complete(services, 'F', false);
    expect(store.balance).toBeGreaterThanOrEqual(before);
    complete(services, 'B');
    expect(store.state.get().crates.some((c) => c.kind === 'momentum')).toBe(false);
  });

  it('handles currency:grant from other systems, ignoring junk', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    services.bus.emit('currency:grant', { amount: 50, reason: 'Daily gift' });
    services.bus.emit('currency:grant', { amount: -999, reason: 'nope' });
    services.bus.emit('currency:grant', { amount: Number.NaN, reason: 'nope' });
    expect(store.balance).toBe(50);
  });

  it('promotion crates only for real rank-ups', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    services.bus.emit('rank:changed', { level: 1, title: 'Student' });
    services.bus.emit('rank:changed', { level: 2, title: 'Intern' });
    services.bus.emit('rank:changed', { level: 2, title: 'Intern' });
    expect(store.state.get().crates.map((c) => c.kind)).toEqual(['promotion']);
  });

  it('opens crates deterministically and applies contents', () => {
    const a = setup('same');
    const b = setup('same');
    for (const x of [a, b]) {
      for (let i = 0; i < 6; i++) x.services.bus.emit('rank:changed', { level: i + 2, title: 'R' });
    }
    const resA = [...Array(6)].map(() => a.store.openCrate()!.drop);
    const resB = [...Array(6)].map(() => b.store.openCrate()!.drop);
    expect(resA).toEqual(resB);
    expect(a.store.state.get().crates).toHaveLength(0);
    expect(a.store.state.get().cratesOpened).toBe(6);
    a.uninstall();
    b.uninstall();
  });

  it('peeking a crate changes nothing on display until the reveal commits it', () => {
    const { services, store, uninstall } = setup('pulse');
    cleanup = uninstall;
    const pulses: number[] = [];
    const changes: number[] = [];
    store.gain.subscribe((g) => g && pulses.push(g.delta));
    services.bus.on('currency:changed', (e) => changes.push(e.delta));
    let paid = 0;
    for (let i = 0; i < 12 && !paid; i++) {
      services.bus.emit('rank:changed', { level: i + 2, title: 'R' });
      const snapshot = store.state.get();
      const peek = store.peekCrate()!;
      // The theatre is shaking: wallet, shelf, receipt and pity are all untouched.
      expect(store.state.get()).toBe(snapshot);
      expect(store.balance).toBe(snapshot.balance);
      expect(store.state.get().crates.some((c) => c.id === peek.crate.id)).toBe(true);
      expect(changes).toEqual([]);
      // Reveal: the committed drop is exactly what was peeked.
      const res = store.openCrate(peek.crate.id, { deferPulse: true })!;
      expect(res.drop).toEqual(peek.drop);
      if (res.drop.content.type === 'coins') {
        paid = res.drop.content.amount;
        expect(store.balance).toBe(snapshot.balance + paid);
        expect(changes).toEqual([paid]);
      }
    }
    expect(paid).toBeGreaterThan(0);
    expect(pulses).toEqual([]); // deferPulse: the theatre fires the celebration itself
    store.pulse(paid, 'Promotion crate');
    expect(pulses).toEqual([paid]);
  });

  it('buys and equips cosmetics; refuses when short of funds', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    expect(store.buy('moonstone')).toBe('funds');
    services.bus.emit('currency:grant', { amount: 500, reason: 't' });
    expect(store.buy('moonstone')).toBe('ok');
    expect(store.buy('moonstone')).toBe('owned');
    expect(store.balance).toBe(50);
    expect(store.equip('moonstone')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('moonstone');
    expect(store.equip('aurora')).toBe(false);
    uninstall();
    cleanup = null;
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('consult notes are spent on hints and raise the fee', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    store.state.update((s) => ({ ...s, hintTokens: 1 }));
    services.bus.emit('case:started', { caseId: 'h', modeId: 'shift', emergency: false });
    services.bus.emit('hint:used', { caseId: 'h' });
    services.bus.emit('hint:used', { caseId: 'h' });
    expect(store.state.get().hintTokens).toBe(0);
    complete(services, 'A', true, 'h');
    expect(store.lastCase.get()?.coveredHints).toBe(1);
  });

  it('install is idempotent and uninstall unsubscribes everything', () => {
    const services = createServices();
    const u1 = economy.install(services);
    const registrations: number[] = [];
    const offs = [services.registries.hud, services.registries.hub, services.registries.scenes].map((r) => r.onChange(() => registrations.push(1)));
    const u2 = economy.install(services);
    expect(registrations).toEqual([]); // second install registers nothing again
    expect(services.registries.hud.all().filter((w) => w.system === 'economy').map((w) => w.id).sort()).toEqual(
      ['economy:receipt', 'economy:wallet', 'economy:wardrobe'],
    );
    services.bus.emit('currency:grant', { amount: 10, reason: 'x' });
    expect(economyFor(services).balance).toBe(10); // not double-paid
    u1();
    u1();
    services.bus.emit('currency:grant', { amount: 10, reason: 'x' });
    expect(economyFor(services).balance).toBe(20); // still installed once
    u2();
    services.bus.emit('currency:grant', { amount: 10, reason: 'x' });
    expect(economyFor(services).balance).toBe(20);
    expect(activeEconomy(services)).toBeNull(); // widgets render nothing now
    offs.forEach((off) => off());
  });

  it('theme preview shows a theme and restores the equipped one', () => {
    const { store, uninstall } = setup();
    cleanup = uninstall;
    const root = document.documentElement;
    store.preview('aurora');
    expect(root.getAttribute('data-theme')).toBe('aurora');
    expect(store.state.get().equipped.theme).toBe('candlelight'); // preview never equips
    store.preview(null);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('caps practice pay per day through the bus', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    const practice = () =>
      services.bus.emit('practice:completed', { testId: 'tonometry', result: { testId: 'tonometry', accuracy: 1, timeMs: 5000, findings: [] } });
    for (let i = 0; i < 40; i++) practice();
    expect(store.balance).toBe(DAILY_PRACTICE_CAP);
    expect(store.state.get().day.practiceCoins).toBe(DAILY_PRACTICE_CAP);
  });

  it('A grades sometimes earn a lucky crate (seeded), B grades never do', () => {
    let lucky = 0;
    for (let i = 0; i < 30; i++) {
      const { services, store, uninstall } = setup(`lucky-${i}`);
      complete(services, 'A', true, 'a');
      lucky += store.state.get().crates.filter((c) => c.kind === 'case').length;
      complete(services, 'B', false, 'b');
      expect(store.state.get().crates.filter((c) => c.kind === 'case').length).toBeLessThanOrEqual(1);
      uninstall();
    }
    expect(lucky).toBeGreaterThan(0);
    expect(lucky).toBeLessThan(15); // ~20%, never every time
  });

  it('pays lumens instead of a crate when storage is full', () => {
    const { store, uninstall } = setup();
    cleanup = uninstall;
    for (let i = 0; i < MAX_UNOPENED; i++) expect(store.earnCrate('case', 'x')).not.toBeNull();
    const before = store.balance;
    expect(store.earnCrate('case', 'overflow')).toBeNull();
    expect(store.state.get().crates).toHaveLength(MAX_UNOPENED);
    expect(store.balance).toBeGreaterThan(before);
  });

  it('the storage-full payout obeys the daily full-rate allowance instead of slipping past it', () => {
    const { store, uninstall } = setup();
    cleanup = uninstall;
    for (let i = 0; i < MAX_UNOPENED; i++) store.earnCrate('case', 'x');
    // Early in the day: paid in full, and counted as today's case income.
    store.earnCrate('case', 'overflow');
    expect(store.balance).toBe(STORAGE_FULL_PAYOUT);
    expect(store.state.get().day.caseCoins).toBe(STORAGE_FULL_PAYOUT);
    // Past the allowance: halved like any other case income.
    store.state.update((s) => ({ ...s, day: { ...s.day, caseCoins: DAILY_FULL_RATE } }));
    const before = store.balance;
    store.earnCrate('case', 'overflow');
    expect(store.balance - before).toBe(STORAGE_FULL_PAYOUT / 2);
    expect(store.state.get().day.caseCoins).toBe(DAILY_FULL_RATE + STORAGE_FULL_PAYOUT / 2);
  });

  it('the Nth completion of the same case on the same day pays half the one before', () => {
    const x = setup();
    cleanup = x.uninstall;
    const first = pay(x, 'B', 'same', 'single');
    const second = pay(x, 'B', 'same', 'single');
    const third = pay(x, 'B', 'same', 'single');
    expect(second).toBe(Math.round(first / 2));
    expect(third).toBe(Math.round(first / 4));
    const fee = x.store.lastCase.get()!.fee;
    expect(fee.lines.at(-1)).toMatchObject({ id: 'repeat', label: 'Same patient again today (×¼)' });
    expect(fee.lines.reduce((a, l) => a + l.amount, 0)).toBe(fee.total);
    // The reward chip on the results screen shows the reduced amount, not the full fee.
    const chips = x.log.filter((l) => l.e === 'reward:granted' && l.p.label === 'Consultation fee').map((l) => l.p.value);
    expect(chips).toEqual([`+${first} ✦`, `+${second} ✦`, `+${third} ✦`]);
    // A different case pays in full; so does the same case on another day.
    expect(pay(x, 'B', 'other', 'single')).toBe(first);
    x.advance(24 * HOUR);
    expect(pay(x, 'B', 'same', 'single')).toBe(first);
    expect(x.store.state.get().day.seen).toEqual({ same: 1 });
  });

  it('replaying one memorised case 25 times cannot farm lumens or crates', () => {
    const x = setup('farm');
    cleanup = x.uninstall;
    const first = pay(x, 'S', 'easy', 'single');
    let total = first;
    for (let i = 1; i < 25; i++) total += pay(x, 'S', 'easy', 'single');
    expect(total).toBeLessThanOrEqual(2 * first + 3); // a halving series (+ rounding), not 25 fees
    // One S crate for the case today, however many S grades followed, and no momentum crates:
    expect(x.store.state.get().crates.map((c) => c.kind)).toEqual(['case']);
    expect(x.store.lastCase.get()!.streak).toBe(0); // single-case play builds no momentum
    expect(x.store.lastCase.get()!.fee.lines.some((l) => l.id === 'momentum')).toBe(false);
    // Tomorrow the same case can earn its crate again.
    x.advance(24 * HOUR);
    pay(x, 'S', 'easy', 'single');
    expect(x.store.state.get().crates.map((c) => c.kind)).toEqual(['case', 'case']);
  });

  it('with storage full, a replayed S case is paid the storage payout once a day, not every time', () => {
    const x = setup();
    cleanup = x.uninstall;
    for (let i = 0; i < MAX_UNOPENED; i++) x.store.earnCrate('case', 'x');
    const first = pay(x, 'S', 'easy', 'single');
    const fee1 = x.store.lastCase.get()!.fee.total;
    expect(first).toBe(fee1 + STORAGE_FULL_PAYOUT);
    const second = pay(x, 'S', 'easy', 'single');
    expect(second).toBe(x.store.lastCase.get()!.fee.total); // the fee only: no second payout
    expect(x.store.state.get().crates).toHaveLength(MAX_UNOPENED);
  });

  it('momentum belongs to a run: single-case play neither builds, uses nor breaks it', () => {
    const x = setup();
    cleanup = x.uninstall;
    x.services.bus.emit('mode:started', { modeId: 'shift' });
    pay(x, 'B', 'r1');
    pay(x, 'B', 'r2');
    expect(x.store.lastCase.get()!.streak).toBe(2);
    // A Codex detour: a correct single case, then a wrong one.
    pay(x, 'B', 's1', 'single');
    expect(x.store.lastCase.get()!.fee.momentumMult).toBe(1);
    x.services.bus.emit('case:completed', { caseId: 's2', modeId: 'single', score: score('F', false) });
    expect(x.store.lastCase.get()!.streak).toBe(2);
    // Back in the run, the third correct call reaches the milestone as if nothing happened.
    pay(x, 'B', 'r3');
    expect(x.store.lastCase.get()!.streak).toBe(3);
    expect(x.store.state.get().crates.map((c) => c.kind)).toEqual(['momentum']);
  });

  it('a blind correct guess does not build momentum', () => {
    const x = setup();
    cleanup = x.uninstall;
    x.services.bus.emit('mode:started', { modeId: 'shift' });
    pay(x, 'B', 'a');
    pay(x, 'B', 'b');
    pay(x, 'C', 'c', 'shift', { guessed: true, total: 700 });
    expect(x.store.lastCase.get()!.streak).toBe(2); // kept, not built: no milestone crate for a guess
    expect(x.store.state.get().crates).toEqual([]);
    pay(x, 'B', 'd');
    expect(x.store.state.get().crates.map((c) => c.kind)).toEqual(['momentum']);
  });

  it('halves fees past the daily full rate, and shows it on the receipt', () => {
    const { services, store, uninstall } = setup();
    cleanup = uninstall;
    store.state.update((s) => ({ ...s, day: { key: '2026-11-24', caseCoins: DAILY_FULL_RATE, practiceCoins: 0 } }));
    complete(services, 'A', true, 'late');
    const fee = store.lastCase.get()!.fee;
    expect(fee.lines.some((l) => l.id === 'late')).toBe(true);
    const full = fee.lines.filter((l) => l.id !== 'late').reduce((a, l) => a + l.amount, 0);
    expect(fee.total).toBe(full - Math.floor(full / 2));
    expect(store.balance).toBe(fee.total);
  });

  it('persists across a reload of the same storage', () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const s1 = createServices({ storage });
    const u = economy.install(s1);
    s1.bus.emit('currency:grant', { amount: 77, reason: 't' });
    vi.advanceTimersByTime(500);
    u();
    const s2 = createServices({ storage });
    const u2 = economy.install(s2);
    expect(economyFor(s2).balance).toBe(77);
    u2();
    vi.useRealTimers();
  });
});

describe('economy: a reload mid-shift earns exactly what the shift would have earned', () => {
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
  const T = new Date(2026, 10, 24, 10).getTime();
  function page(storage: StorageAdapter, seed = 'reload') {
    const services = createServices({ storage, seed, now: () => T });
    ['a', 'b', 'c', 'd'].forEach((id) => services.registries.cases.register(mkCase(id)));
    services.registries.modes.register(mode);
    ['hub', 'exam', 'results', 'run-summary'].forEach((id) => services.registries.scenes.register({ id, component: () => null as never }));
    const uninstall = economy.install(services);
    return { services, store: economyFor(services), uninstall };
  }
  const signOff = (s: GameServices, correct = true) => s.session.submit(correct ? 'poag' : 'cataract', 'routine');
  const reportAndNext = (s: GameServices) => {
    const cur = s.session.state.get()!;
    s.run.report(cur.caseId, cur.submitted?.score ?? null);
    return advanceRun(s);
  };
  function reload(prev: ReturnType<typeof page>, storage: StorageAdapter, seed?: string) {
    prev.services.session.hold('hidden');
    prev.services.save.flush();
    prev.uninstall();
    const next = page(storage, seed);
    const restored = restorePlay(next.services);
    trackPlay(next.services);
    return { ...next, restored };
  }
  /** Play three patients in one run; `reloadAfter` reloads the page with that many signed off. */
  function shift(reloadAfter: number | null) {
    const storage = memoryStorage();
    let p = page(storage);
    trackPlay(p.services);
    beginRun(p.services, 'rush');
    const fees: number[] = [];
    for (let i = 0; i < 3; i++) {
      if (i === reloadAfter) {
        p = reload(p, storage);
        p.services.session.release('hidden');
        p.services.session.release('away');
      }
      signOff(p.services);
      const r = p.store.lastCase.get()!;
      fees.push(r.fee.total);
      if (i < 2) reportAndNext(p.services);
    }
    const out = { fees, streak: p.store.lastCase.get()!.streak, mult: p.store.lastCase.get()!.fee.momentumMult, crates: p.store.state.get().crates.map((c) => c.kind), balance: p.store.balance };
    p.uninstall();
    return out;
  }

  it('fee momentum carries across a reload: the same fees, the same milestone crate, the same balance', () => {
    const straight = shift(null);
    expect(straight.streak).toBe(3);
    expect(straight.mult).toBeCloseTo(1.1); // two prior correct calls
    expect(straight.crates).toContain('momentum'); // the three-in-a-row milestone
    for (const at of [1, 2]) {
      const reloaded = shift(at);
      expect(reloaded.fees, `reload after ${at}`).toEqual(straight.fees);
      expect(reloaded.streak).toBe(3);
      expect(reloaded.crates.filter((k) => k === 'momentum')).toEqual(['momentum']);
      expect(reloaded.balance).toBe(straight.balance);
    }
  });

  it('a reload on the results screen does not pay or count that patient again', () => {
    const storage = memoryStorage();
    const p1 = page(storage);
    trackPlay(p1.services);
    beginRun(p1.services, 'rush');
    signOff(p1.services);
    reportAndNext(p1.services);
    signOff(p1.services);
    const cur = p1.services.session.state.get()!;
    p1.services.run.report(cur.caseId, cur.submitted!.score);
    const balance = p1.store.balance;
    const p2 = reload(p1, storage);
    expect(p2.restored).toMatchObject({ kind: 'results', caseId: 'b' });
    expect(p2.store.balance).toBe(balance);
    reportAndNext(p2.services); // the results screen reports the same patient again, then the next arrives
    expect(p2.store.balance).toBe(balance);
    signOff(p2.services);
    expect(p2.store.lastCase.get()).toMatchObject({ streak: 3 });
    expect(p2.store.lastCase.get()!.fee.momentumMult).toBeCloseTo(1.1);
    p2.uninstall();
  });

  it('hints already covered by a consult note stay covered after a reload, and no note is spent twice', () => {
    const storage = memoryStorage();
    const p1 = page(storage);
    trackPlay(p1.services);
    p1.store.state.update((s) => ({ ...s, hintTokens: 2 }));
    beginRun(p1.services, 'rush');
    p1.services.session.useHint('test:x');
    p1.services.bus.emit('hint:used', { caseId: 'a' });
    expect(p1.store.state.get().hintTokens).toBe(1);
    expect(readLive(p1.store.state.get().live).hints).toEqual({ caseId: 'a', covered: 1 });

    const p2 = reload(p1, storage);
    expect(p2.store.state.get().hintTokens).toBe(1);
    p2.services.session.release('hidden');
    p2.services.session.release('away'); // 'case:started' with resumed: true
    expect(p2.store.state.get().hintTokens).toBe(1);
    signOff(p2.services);
    const receipt = p2.store.lastCase.get()!;
    expect(receipt.coveredHints).toBe(1);
    expect(receipt.fee.lines.some((l) => l.id === 'consult')).toBe(true);
    // The next patient starts with nothing covered.
    reportAndNext(p2.services);
    expect(readLive(p2.store.state.get().live).hints).toEqual({ caseId: 'b', covered: 0 });
    p2.uninstall();
  });

  it('a page with no shift to restore starts with no momentum, and a damaged record reads as nothing built up', () => {
    const storage = memoryStorage();
    const p1 = page(storage);
    trackPlay(p1.services);
    beginRun(p1.services, 'rush');
    signOff(p1.services);
    reportAndNext(p1.services);
    signOff(p1.services);
    expect(readLive(p1.store.state.get().live).streak).toBe(2);
    // The run is closed (the player left); a new page then starts a new run.
    p1.services.run.end();
    p1.services.session.clear();
    const p2 = reload(p1, storage);
    expect(p2.restored).toBeNull();
    beginRun(p2.services, 'rush');
    signOff(p2.services);
    expect(p2.store.lastCase.get()!.fee.momentumMult).toBe(1);
    expect(p2.store.lastCase.get()!.streak).toBe(1);
    p2.uninstall();
    expect(readLive(undefined)).toEqual({ streak: 0, hints: { caseId: '', covered: 0 } });
    expect(readLive({ streak: '4', hints: [] })).toEqual({ streak: 0, hints: { caseId: '', covered: 0 } });
    expect(readLive({ streak: 2.9, hints: { caseId: 7, covered: -3 } })).toEqual({ streak: 2, hints: { caseId: '', covered: 0 } });
  });
});

describe('economy: a damaged save is repaired on load', () => {
  /** A wallet with real history: lumens, crates on the shelf, an opened crate, a purchase. */
  function good() {
    const x = setup('repair');
    x.store.credit(5000, 'test');
    x.store.earnCrate('case', 'Exemplary work');
    x.store.earnCrate('momentum', 'Three in a row');
    x.store.earnCrate('promotion', 'Promoted');
    x.store.openCrate();
    const paid = CATALOG.find((i) => i.price > 0 && i.price <= 2000)!;
    expect(x.store.buy(paid.id)).toBe('ok');
    x.store.equip(paid.id);
    complete(x.services, 'S', true, 'a');
    const state = JSON.parse(JSON.stringify(x.store.state.get()));
    x.uninstall();
    return { state, paid };
  }

  it('a healthy wallet comes through unchanged', () => {
    const { state } = good();
    expect(sanitizeState(state)).toEqual(state);
    expect(sanitizeState(initialState())).toEqual(initialState());
  });

  it('wrong-typed fields get usable values; lumens, crates and the wardrobe that can be read are kept', () => {
    const { state, paid } = good();
    const bad = JSON.parse(JSON.stringify(state));
    // What a "strings → numbers" / "arrays → objects" damaged save looks like (this crashed the boutique).
    bad.owned = [7, paid.id, 7, 'no-such-item', ''];
    bad.equipped = { theme: 7, frame: 'no-such-item', nameplate: paid.kind === 'nameplate' ? paid.id : 'not-owned-anywhere' };
    bad.crates = [{ ...state.crates[0], kind: 7 }, state.crates[1], state.crates[1], 'crate', { id: 'c9', kind: 'case', seed: 'x', earnedAt: null, reason: 4 }];
    bad.day = { key: 4, caseCoins: '9', practiceCoins: -3, seen: { a: 2, b: 'x', c: -1 }, crated: { a: 1 } };
    bad.drops = [{ ...state.drops[0], rarity: 'shiny' }, { kind: 'case', rarity: 'rare', content: { type: 'cosmetic', itemId: 9 }, at: 1 }, { kind: 'case', rarity: 'rare', content: { type: 'coins', amount: '40' }, at: 'x' }];
    bad.flags = { a: 1 };
    bad.balance = '12';
    bad.pity = -4;
    bad.hintTokens = 2.9;
    bad.maxRank = { nope: true };
    bad.crateSeq = 0;
    bad.live = { streak: 'x', hints: 3 };
    const out = sanitizeState(bad);
    expect(out.owned).toEqual([...STARTER_ITEMS, paid.id, 'no-such-item']); // unknown ids are harmless strings; junk is dropped
    for (const k of Object.keys(DEFAULT_EQUIPPED) as (keyof typeof DEFAULT_EQUIPPED)[]) {
      expect(itemById(out.equipped[k])?.kind, k).toBe(k); // always a real, owned item of the right kind
      expect(out.owned).toContain(out.equipped[k]);
    }
    expect(out.crates.map((c) => c.id)).toEqual([state.crates[1].id, 'c9']); // unreadable and duplicate crates are dropped
    expect(out.crates[1]).toEqual({ id: 'c9', kind: 'case', seed: 1, earnedAt: 0, reason: '' });
    expect(out.crateSeq).toBe(9); // the next crate can never reuse an id that is on the shelf
    expect(out.day).toEqual({ key: '', caseCoins: 0, practiceCoins: 0, seen: { a: 2 }, crated: [] });
    expect(out.drops).toEqual([{ kind: 'case', rarity: 'rare', content: { type: 'coins', amount: 0 }, at: 0 }]);
    expect(out).toMatchObject({ flags: [], balance: 0, pity: 0, hintTokens: 2, maxRank: 1, live: { streak: 0, hints: { caseId: '', covered: 0 } } });
    expect(out.lifetimeEarned).toBe(state.lifetimeEarned);
    for (const junk of [null, 7, 'x', []]) expect(sanitizeState(junk)).toEqual(initialState());
  });

  it('the store loads a damaged slice clean, writes the repair back and keeps paying', () => {
    const { state } = good();
    const storage = memoryStorage();
    const bad = JSON.parse(JSON.stringify(state));
    bad.owned = 7;
    bad.equipped = [];
    bad.day.crated = { a: 1 }; // case:completed used to throw on `.includes`
    bad.drops = [{ kind: 7 }];
    storage.setItem(`lumen:${SLOT}`, JSON.stringify({ v: 1, data: bad }));
    const services = createServices({ storage, now: () => new Date(2026, 10, 24, 10).getTime() });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const uninstall = economy.install(services);
    const store = economyFor(services);
    expect(store.state.get().owned).toEqual(STARTER_ITEMS);
    expect(store.state.get().equipped).toEqual(DEFAULT_EQUIPPED);
    expect(store.balance).toBe(state.balance);
    expect(store.state.get().crates).toHaveLength(state.crates.length);
    const before = store.balance;
    complete(services, 'S', true, 'fresh');
    expect(store.balance).toBeGreaterThan(before);
    expect(errors).not.toHaveBeenCalled(); // no handler threw
    services.save.flush();
    expect(JSON.parse(storage.getItem(`lumen:${SLOT}`)!).data.day.crated).toContain('fresh');
    uninstall();
    errors.mockRestore();
  });
});
