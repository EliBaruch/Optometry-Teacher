/**
 * The economy store: persisted wallet, crates and wardrobe + all bus wiring.
 * One store per GameServices (WeakMap) so install() is idempotent and UI can
 * find it without globals.
 */
import { SINGLE_MODE, pickStrings, signal, type GameServices, type Rng, type ScoreBreakdown, type Signal } from '@core';
import {
  CRATES, DAILY_PRACTICE_CAP, DEFAULT_EQUIPPED, ECONOMY_COLOR, COIN, MAX_UNOPENED, RARITY_ORDER, STARTER_ITEMS, isMomentumMilestone,
  itemById, type CrateKind, type ItemKind, type Rarity,
} from './catalog';
import { caseFee, dayKey, lateShiftAdjust, practiceFee, rollCrate, type CrateContent, type CrateDrop, type FeeResult } from './logic';
import { applyTheme, removeThemeLayer } from './theme';
import { S } from './strings';
import { crateText, itemText } from './text';

export const SYSTEM_ID = 'economy';
export const SLOT = 'sys:economy';
export const SLOT_VERSION = 1;
/** Lumens paid instead of a crate when crate storage is full (counts toward the daily full-rate allowance). */
export const STORAGE_FULL_PAYOUT = 60;

/** Today's ledger. `seen` and `crated` are optional so saves written before they existed still load. */
export interface DayLedger {
  key: string;
  caseCoins: number;
  practiceCoins: number;
  /** Completions per case today: the Nth same-day replay of one case pays × 0.5^(N−1). */
  seen?: Record<string, number>;
  /** Cases that already yielded a crate today (at most one crate per case per day). */
  crated?: string[];
}

export interface StoredCrate {
  id: string;
  kind: CrateKind;
  seed: number;
  earnedAt: number;
  reason: string;
}

export interface DropRecord {
  kind: CrateKind;
  rarity: Rarity;
  content: CrateDrop['content'];
  at: number;
}

export interface EconomyState {
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  crates: StoredCrate[];
  crateSeq: number;
  cratesOpened: number;
  pity: number;
  hintTokens: number;
  owned: string[];
  equipped: Record<ItemKind, string>;
  day: DayLedger;
  drops: DropRecord[];
  flags: string[];
  maxRank: number;
  /**
   * What the run in progress has built up, mirrored here as it changes so a reload mid-shift pays
   * exactly what the shift would have paid (re-armed on 'mode:resumed' and on 'case:started' with
   * `resumed`). Optional: saves written before it existed still load.
   */
  live?: LiveRun;
}

/** In-run state of the economy that must survive a reload. */
export interface LiveRun {
  /** Fee momentum: correct, worked-up diagnoses in a row in the current run. */
  streak: number;
  /** The case on the chair and how many of its hints a consult note has covered. */
  hints: { caseId: string; covered: number };
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** The saved in-run state, whatever shape the save holds (a damaged value reads as "nothing built up"). */
export function readLive(raw: unknown): LiveRun {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { streak?: unknown; hints?: unknown };
  const h = (r.hints && typeof r.hints === 'object' ? r.hints : {}) as { caseId?: unknown; covered?: unknown };
  return { streak: count(r.streak), hints: { caseId: typeof h.caseId === 'string' ? h.caseId : '', covered: count(h.covered) } };
}

export const initialState = (): EconomyState => ({
  balance: 0,
  lifetimeEarned: 0,
  lifetimeSpent: 0,
  crates: [],
  crateSeq: 0,
  cratesOpened: 0,
  pity: 0,
  hintTokens: 0,
  owned: [...STARTER_ITEMS],
  equipped: { ...DEFAULT_EQUIPPED },
  day: { key: '', caseCoins: 0, practiceCoins: 0 },
  drops: [],
  flags: [],
  maxRank: 1,
});

/* ── A save can be hand-edited, imported from elsewhere or damaged ───────────────────────────── */

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))] : []);
const isCrateKind = (v: unknown): v is CrateKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(CRATES, v);
const isRarity = (v: unknown): v is Rarity => RARITY_ORDER.includes(v as Rarity);

function cleanContent(v: unknown): CrateContent | null {
  if (!isRec(v)) return null;
  if (v.type === 'coins') return { type: 'coins', amount: count(v.amount), ...(typeof v.converted === 'string' ? { converted: v.converted } : {}) };
  if (v.type === 'hints') return { type: 'hints', amount: count(v.amount) };
  if (v.type === 'cosmetic' && typeof v.itemId === 'string') return { type: 'cosmetic', itemId: v.itemId };
  return null;
}

/**
 * The economy slice as loaded from the save, with every field the wallet, the boutique, the crate
 * theatre and the fee maths read given the type they expect. What can be read is kept (lumens,
 * crates, wardrobe); what cannot falls back to the value a new save has. Starter items are always
 * owned and nothing unowned or unknown stays equipped.
 */
export function sanitizeState(raw: unknown): EconomyState {
  const init = initialState();
  if (!isRec(raw)) return init;
  const crates: StoredCrate[] = [];
  for (const c of Array.isArray(raw.crates) ? raw.crates : []) {
    if (!isRec(c) || typeof c.id !== 'string' || !c.id || !isCrateKind(c.kind) || crates.some((x) => x.id === c.id)) continue;
    crates.push({ id: c.id, kind: c.kind, seed: count(c.seed) || 1, earnedAt: count(c.earnedAt), reason: typeof c.reason === 'string' ? c.reason : '' });
  }
  // New crates are named c<crateSeq + 1>: never hand out an id that is already on the shelf.
  const highest = crates.reduce((m, c) => Math.max(m, /^c\d+$/.test(c.id) ? Number(c.id.slice(1)) : 0), 0);
  const owned = [...new Set([...STARTER_ITEMS, ...strings(raw.owned)])];
  const equipped = { ...DEFAULT_EQUIPPED } as Record<ItemKind, string>;
  if (isRec(raw.equipped)) {
    for (const k of Object.keys(equipped) as ItemKind[]) {
      const id = raw.equipped[k];
      if (typeof id === 'string' && owned.includes(id) && itemById(id)?.kind === k) equipped[k] = id;
    }
  }
  const d = isRec(raw.day) ? raw.day : {};
  const seen: Record<string, number> = {};
  if (isRec(d.seen)) for (const [k, n] of Object.entries(d.seen)) if (count(n) > 0) seen[k] = count(n);
  const day: DayLedger = { key: typeof d.key === 'string' ? d.key : '', caseCoins: count(d.caseCoins), practiceCoins: count(d.practiceCoins) };
  if (d.seen !== undefined) day.seen = seen;
  if (d.crated !== undefined) day.crated = strings(d.crated);
  const drops: DropRecord[] = [];
  for (const r of Array.isArray(raw.drops) ? raw.drops : []) {
    const content = isRec(r) ? cleanContent(r.content) : null;
    if (isRec(r) && content && isCrateKind(r.kind) && isRarity(r.rarity)) drops.push({ kind: r.kind, rarity: r.rarity, content, at: count(r.at) });
  }
  return {
    balance: count(raw.balance),
    lifetimeEarned: count(raw.lifetimeEarned),
    lifetimeSpent: count(raw.lifetimeSpent),
    crates,
    crateSeq: Math.max(count(raw.crateSeq), highest),
    cratesOpened: count(raw.cratesOpened),
    pity: count(raw.pity),
    hintTokens: count(raw.hintTokens),
    owned,
    equipped,
    day,
    drops: drops.slice(0, 12),
    flags: strings(raw.flags),
    maxRank: Math.max(1, count(raw.maxRank)),
    ...(raw.live !== undefined ? { live: readLive(raw.live) } : {}),
  };
}

/** What the results screen shows for the case just finished. */
export interface CaseReceipt {
  caseId: string;
  fee: FeeResult;
  grade: ScoreBreakdown['grade'];
  coveredHints: number;
  crates: StoredCrate[];
  streak: number;
}

export interface GainPulse {
  delta: number;
  seq: number;
  reason: string;
}

export type BuyResult = 'ok' | 'owned' | 'funds' | 'unknown';

export class Economy {
  readonly state: Signal<EconomyState>;
  readonly lastCase = signal<CaseReceipt | null>(null);
  readonly gain = signal<GainPulse | null>(null);
  readonly active = signal(false);
  private seeds: Rng;
  private gainSeq = 0;
  private streak = 0;
  private hints = { caseId: '', covered: 0 };
  private offs: (() => void)[] = [];
  private previewing: string | null = null;

  get t() {
    return pickStrings(S, this.services.locale);
  }

  constructor(readonly services: GameServices) {
    this.state = services.save.slot<EconomyState>(SLOT, initialState(), { version: SLOT_VERSION });
    this.seeds = services.rng.fork('economy:crates');
    // Repair a save that lost starter items, has an unowned item equipped, or holds wrong-typed
    // fields (the save service only checks the top-level types).
    this.state.set(sanitizeState(this.state.get()));
  }

  /* ── lifecycle ──────────────────────────────────────────────────────── */

  start(): void {
    if (this.active.get()) return;
    const { bus } = this.services;
    this.offs = [
      bus.on('case:started', (e) => {
        // The same patient after a reload: the hints a consult note already covered still count.
        const saved = e.resumed ? readLive(this.state.get().live).hints : null;
        this.hints = saved && saved.caseId === e.caseId ? saved : { caseId: e.caseId, covered: 0 };
        this.remember();
      }),
      bus.on('hint:used', (e) => this.onHint(e.caseId)),
      bus.on('case:completed', (e) => this.onCaseCompleted(e.caseId, e.score, e.modeId)),
      bus.on('case:failed', () => {
        this.streak = 0;
        this.remember();
      }),
      bus.on('mode:started', () => {
        this.streak = 0;
        this.remember();
      }),
      // The same run after a reload: its fee momentum carries on (nothing is paid or counted here).
      bus.on('mode:resumed', () => {
        this.streak = readLive(this.state.get().live).streak;
      }),
      bus.on('practice:completed', (e) => this.onPractice(e.result.accuracy)),
      bus.on('currency:grant', (e) => {
        const n = Math.round(Number(e.amount));
        if (Number.isFinite(n) && n > 0) this.credit(n, e.reason || this.t.reasonGift);
      }),
      bus.on('rank:changed', (e) => this.onRank(e.level, e.title)),
      this.state.subscribe((s, prev) => {
        if (s.equipped.theme !== prev.equipped.theme && !this.previewing) applyTheme(s.equipped.theme);
      }),
    ];
    applyTheme(this.state.get().equipped.theme);
    this.active.set(true);
  }

  stop(): void {
    this.offs.forEach((off) => off());
    this.offs = [];
    this.previewing = null;
    removeThemeLayer();
    this.active.set(false);
  }

  /* ── wallet ─────────────────────────────────────────────────────────── */

  get balance(): number {
    return this.state.get().balance;
  }

  /** Pay lumens. `quiet` skips the wallet's coin-burst (the caller calls pulse() at its own dramatic moment). */
  credit(amount: number, reason: string, quiet = false): void {
    if (amount <= 0) return;
    this.state.update((s) => ({ ...s, balance: s.balance + amount, lifetimeEarned: s.lifetimeEarned + amount }));
    this.services.bus.emit('currency:changed', { balance: this.balance, delta: amount });
    if (!quiet) this.pulse(amount, reason);
  }

  /** Make the wallet celebrate a gain (count-up, coin burst, sound). */
  pulse(delta: number, reason: string): void {
    if (delta > 0) this.gain.set({ delta, seq: ++this.gainSeq, reason });
  }

  private spend(amount: number): boolean {
    if (amount < 0 || this.balance < amount) return false;
    this.state.update((s) => ({ ...s, balance: s.balance - amount, lifetimeSpent: s.lifetimeSpent + amount }));
    this.services.bus.emit('currency:changed', { balance: this.balance, delta: -amount });
    return true;
  }

  /** Mirror the in-run state into the save (only when it changed). */
  private remember(): void {
    const s = this.state.get();
    const saved = readLive(s.live);
    const { streak, hints } = this;
    if (s.live && saved.streak === streak && saved.hints.caseId === hints.caseId && saved.hints.covered === hints.covered) return;
    this.state.set({ ...s, live: { streak, hints: { ...hints } } });
  }

  private rollDay(): EconomyState['day'] {
    const key = dayKey(this.services.clock.now());
    const s = this.state.get();
    if (s.day.key === key) return s.day;
    const day: DayLedger = { key, caseCoins: 0, practiceCoins: 0, seen: {}, crated: [] };
    this.state.set({ ...s, day });
    return day;
  }

  /* ── boutique ───────────────────────────────────────────────────────── */

  owns(id: string): boolean {
    return this.state.get().owned.includes(id);
  }

  buy(id: string): BuyResult {
    const item = itemById(id);
    if (!item) return 'unknown';
    if (this.owns(id)) return 'owned';
    if (!this.spend(item.price)) return 'funds';
    this.state.update((s) => ({ ...s, owned: [...s.owned, id] }));
    this.flag('first-purchase', this.t.flagBoutique, this.t.flagBoutiqueText(itemText(item, this.services.locale).name), 'gem');
    return 'ok';
  }

  equip(id: string): boolean {
    const item = itemById(id);
    if (!item || !this.owns(id)) return false;
    this.previewing = null;
    this.state.update((s) => ({ ...s, equipped: { ...s.equipped, [item.kind]: id } }));
    applyTheme(this.state.get().equipped.theme);
    return true;
  }

  /** Temporarily show a theme (null restores the equipped one). */
  preview(id: string | null): void {
    this.previewing = id;
    applyTheme(id ?? this.state.get().equipped.theme);
  }

  /* ── crates ─────────────────────────────────────────────────────────── */

  earnCrate(kind: CrateKind, reason: string): StoredCrate | null {
    if (this.state.get().crates.length >= MAX_UNOPENED) {
      // No room for the crate: pay lumens instead. The payout is case income like any other, so it
      // counts toward (and is halved beyond) today's full-rate allowance instead of slipping past it.
      const day = this.rollDay();
      const pay = STORAGE_FULL_PAYOUT + lateShiftAdjust(STORAGE_FULL_PAYOUT, day.caseCoins);
      this.state.update((st) => ({ ...st, day: { ...st.day, caseCoins: st.day.caseCoins + pay } }));
      this.credit(pay, this.t.reasonStorage);
      return null;
    }
    const s = this.state.get();
    const crate: StoredCrate = {
      id: `c${s.crateSeq + 1}`, kind, seed: this.seeds.int(1, 0x7fffffff), earnedAt: this.services.clock.now(), reason,
    };
    this.state.set({ ...s, crateSeq: s.crateSeq + 1, crates: [...s.crates, crate] });
    return crate;
  }

  /**
   * What a crate holds, WITHOUT opening it: nothing in the state changes, so the
   * wallet, purse, shelf and receipt stay exactly as they were while the opening
   * theatre plays. Rolls are pure, so openCrate() later yields the same drop.
   */
  peekCrate(id?: string): { crate: StoredCrate; drop: CrateDrop } | null {
    const s = this.state.get();
    const crate = id ? s.crates.find((c) => c.id === id) : s.crates[0];
    if (!crate) return null;
    return { crate, drop: rollCrate(crate.seed, crate.kind, s.pity, s.owned) };
  }

  /**
   * Open a crate (first unopened when no id). Applies the contents and returns them.
   * The theatre peeks first and only commits at the reveal; with `deferPulse`
   * the wallet's coin-burst is skipped so the caller can fire it itself.
   */
  openCrate(id?: string, opts?: { deferPulse?: boolean }): { crate: StoredCrate; drop: CrateDrop } | null {
    const peek = this.peekCrate(id);
    if (!peek) return null;
    const { crate, drop } = peek;
    const s = this.state.get();
    const c = drop.content;
    this.state.set({
      ...s,
      crates: s.crates.filter((x) => x.id !== crate.id),
      cratesOpened: s.cratesOpened + 1,
      pity: drop.pity,
      hintTokens: s.hintTokens + (c.type === 'hints' ? c.amount : 0),
      owned: c.type === 'cosmetic' && !s.owned.includes(c.itemId) ? [...s.owned, c.itemId] : s.owned,
      drops: [{ kind: crate.kind, rarity: drop.rarity, content: c, at: this.services.clock.now() }, ...s.drops].slice(0, 12),
    });
    if (c.type === 'coins') this.credit(c.amount, crateText(crate.kind, this.services.locale).name, !!opts?.deferPulse);
    this.flag('first-crate', this.t.flagCrate, this.t.flagCrateText, 'crate');
    if (drop.rarity === 'legendary') this.flag('legendary', this.t.flagLegend, this.t.flagLegendText, 'crown');
    return { crate, drop };
  }

  /* ── event handlers ─────────────────────────────────────────────────── */

  private onHint(caseId: string): void {
    const s = this.state.get();
    if (s.hintTokens <= 0) return;
    if (this.hints.caseId !== caseId) this.hints = { caseId, covered: 0 };
    this.hints.covered++;
    this.state.set({ ...s, hintTokens: s.hintTokens - 1 });
    this.remember();
    this.services.bus.emit('toast', { message: this.t.consultNoteToast, icon: 'book', tone: 'info' });
  }

  private onCaseCompleted(caseId: string, score: ScoreBreakdown, modeId?: string): void {
    const day = this.rollDay();
    const kase = this.services.registries.cases.get(caseId);
    const covered = this.hints.caseId === caseId ? this.hints.covered : 0;
    // Momentum belongs to a run. A case played on its own (Codex practice) neither uses, builds nor
    // breaks it: nothing ever resets the streak there, so replays could ride it for ever.
    const solo = modeId === SINGLE_MODE;
    const prior = solo ? 0 : this.streak;
    const repeats = day.seen?.[caseId] ?? 0;
    const fee = caseFee({
      score, difficulty: kase?.difficulty, priorStreak: prior, coveredHints: covered, earnedToday: day.caseCoins, repeats,
      locale: this.services.locale,
    });
    // A blind correct guess keeps the streak where it was: only real work builds it, only a miss breaks it.
    if (!solo) this.streak = !score.diagnosisCorrect ? 0 : score.guessed ? prior : prior + 1;
    const built = !solo && score.diagnosisCorrect && !score.guessed;
    this.hints = { caseId: '', covered: 0 };

    this.state.update((s) => ({
      ...s,
      day: { ...s.day, caseCoins: s.day.caseCoins + fee.total, seen: { ...s.day.seen, [caseId]: repeats + 1 } },
    }));
    this.credit(fee.total, this.t.reasonFee);
    const { bus } = this.services;
    bus.emit('reward:granted', {
      source: SYSTEM_ID, label: this.t.reasonFee, value: `+${fee.total} ${COIN}`, icon: 'coin', color: ECONOMY_COLOR,
      rarity: score.grade === 'S' ? 'rare' : 'common',
    });

    const crates: StoredCrate[] = [];
    // At most one crate per case per local day (its storage-full payout included): the first
    // completion that earns one takes it, replays of the same patient earn no more until tomorrow.
    let crated = (day.crated ?? []).includes(caseId);
    const add = (kind: CrateKind, reason: string) => {
      if (crated) return;
      crated = true;
      this.state.update((s) => ({ ...s, day: { ...s.day, crated: [...(s.day.crated ?? []), caseId] } }));
      const c = this.earnCrate(kind, reason);
      if (c) crates.push(c);
    };
    if (score.grade === 'S') add('case', this.t.reasonExemplary);
    else if (score.grade === 'A' && score.diagnosisCorrect && !crated && this.seeds.chance(0.2)) add('case', this.t.reasonExcellent);
    if (built && isMomentumMilestone(this.streak)) add('momentum', this.t.reasonStreak(this.streak));
    for (const c of crates) {
      bus.emit('reward:granted', {
        source: SYSTEM_ID, label: crateText(c.kind, this.services.locale).name, value: this.t.newTag, icon: 'crate', color: CRATES[c.kind].trim,
        rarity: c.kind === 'case' ? 'rare' : 'epic',
      });
    }
    if (crates.length) bus.emit('toast', { message: this.t.crateToast(crateText(crates[0]!.kind, this.services.locale).name, crates[0]!.reason), icon: 'crate', tone: 'epic' });
    this.remember();
    this.lastCase.set({ caseId, fee, grade: score.grade, coveredHints: covered, crates, streak: this.streak });
  }

  private onPractice(accuracy: number): void {
    const day = this.rollDay();
    const pay = practiceFee(accuracy, day.practiceCoins, DAILY_PRACTICE_CAP);
    if (pay <= 0) return;
    this.state.update((s) => ({ ...s, day: { ...s.day, practiceCoins: s.day.practiceCoins + pay } }));
    this.credit(pay, this.t.reasonPractice);
  }

  private onRank(level: number, title: string): void {
    const s = this.state.get();
    if (!Number.isFinite(level) || level <= Math.max(1, s.maxRank)) return;
    this.state.set({ ...s, maxRank: level });
    const c = this.earnCrate('promotion', this.t.reasonPromo(title));
    if (!c) return;
    this.services.bus.emit('reward:granted', {
      source: SYSTEM_ID, label: crateText('promotion', this.services.locale).name, value: this.t.newTag, icon: 'crate', color: CRATES.promotion.trim, rarity: 'epic',
    });
    this.services.bus.emit('toast', { message: this.t.promoToast(title), icon: 'crate', tone: 'epic' });
  }

  private flag(key: string, title: string, description: string, icon: string): void {
    const s = this.state.get();
    if (s.flags.includes(key)) return;
    this.state.set({ ...s, flags: [...s.flags, key] });
    this.services.bus.emit('achievement:unlocked', { id: `economy:${key}`, title, description, icon, system: SYSTEM_ID });
  }
}

/* ── per-services registry ────────────────────────────────────────────── */

const stores = new WeakMap<GameServices, Economy>();

export function economyFor(services: GameServices): Economy {
  let e = stores.get(services);
  if (!e) stores.set(services, (e = new Economy(services)));
  return e;
}

/** The store only while the system is installed (UI renders nothing otherwise). */
export function activeEconomy(services: GameServices): Economy | null {
  const e = stores.get(services);
  return e && e.active.get() ? e : null;
}
