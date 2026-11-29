/**
 * Gallery runtime: persisted state + bus wiring. Logic only (no UI), so it is
 * fully testable with createServices().
 */
import {
  createRng, hashString, pickStrings, signal,
  type Diagnosis, type GameEvents, type GameServices, type Signal,
} from '@core';
import { collectibleDiagnoses, newlyCompletedSets, wingOf } from './catalog';
import { S, wingText } from './strings';
import {
  DEFAULT_IRIS, FRAME_TIERS, FRAME_XP, INITIAL_STATE, acquire, setReward, glimpse, markAllSeen, markSeen, newMilestones, oddsFor, rollRarity,
  sanitizeState, type CollectionState, type Pull,
} from './model';

export const SYSTEM_ID = 'collection';
export const SAVE_KEY = 'sys:collection';
export const SAVE_VERSION = 1;
export const GALLERY_COLOR = '#ff6ec7';
export const RARITY_HEX = { common: '#b6c2d9', rare: '#579bfc', epic: '#a25ddc', legendary: '#ffcb00' } as const;
export const RARITY_NAME = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' } as const;
export { DEFAULT_IRIS };

export interface CollectionStore {
  services: GameServices;
  state: Signal<CollectionState>;
  /** False after uninstall: widgets render nothing (registries cannot unregister). */
  active: Signal<boolean>;
  /** Every collectible card in Gallery order: diagnoses that have at least one case. */
  catalog(): Diagnosis[];
  diagnosis(id: string): Diagnosis | undefined;
  markSeen(dx: string): void;
  markAllSeen(): void;
}

export interface StoreOptions {
  /** Inject a roll in [0,1) for tests; default is a seeded roll per case. */
  roll?: (caseId: string, at: number) => number;
}

export function createStore(services: GameServices): CollectionStore {
  const state = services.save.slot<CollectionState>(SAVE_KEY, INITIAL_STATE, { version: SAVE_VERSION });
  // The save service only checks the top-level types; the cards themselves are checked here, once,
  // so no Gallery view ever meets a wrong-typed field (a damaged save used to crash the Gallery).
  const loaded = state.get();
  const clean = sanitizeState(loaded);
  if (JSON.stringify(clean) !== JSON.stringify(loaded)) state.set(clean);
  return {
    services,
    state,
    active: signal(true),
    catalog: () => collectibleDiagnoses(services.registries.diagnoses.all(), services.registries.cases.all()),
    diagnosis: (id) => services.registries.diagnoses.get(id),
    markSeen: (dx) => state.update((s) => markSeen(s, dx)),
    markAllSeen: () => state.update((s) => markAllSeen(s)),
  };
}

const defaultRoll = (caseId: string, at: number) => createRng(hashString(`collection|${caseId}|${at}`)).next();

/**
 * Handle one completed case. Returns the pull, or null when no card was earned: the diagnosis was
 * missed, or it was a guess (right answer, no essential test done: no star, no trophy, no card).
 */
export function onCaseCompleted(store: CollectionStore, ev: GameEvents['case:completed'], opts: StoreOptions = {}): Pull | null {
  const { services } = store;
  const { bus, registries, clock } = services;
  const t = pickStrings(S, services.locale);
  const { score, caseId } = ev;
  const dxId = score.correctDiagnosisId;
  const at = clock.now();
  if (!score.diagnosisCorrect || score.guessed) {
    // No card, no chip, no set progress: only the silhouette, and the results screen says why.
    store.state.update((s) => glimpse(s, dxId, caseId, at, score.diagnosisCorrect && !!score.guessed));
    return null;
  }
  const kase = registries.cases.get(caseId);
  const dx = registries.diagnoses.get(dxId);
  const irisColor = kase?.patient.avatar.irisColor ?? DEFAULT_IRIS;
  const odds = oddsFor(score.grade, score.perfect, dx?.rarity);
  const rarity = rollRarity(odds, (opts.roll ?? defaultRoll)(caseId, at));
  const seed = hashString(`${caseId}|${irisColor}`);
  const prev = store.state.get();
  const { state: afterPull, pull } = acquire(prev, dxId, {
    caseId, patient: kase?.patient.name ?? t.visitingPatient, irisColor, grade: score.grade, rarity, at, seed,
  });
  let next = afterPull;

  const name = dx?.name ?? dxId;
  const frameUp = pull.frameAfter !== pull.frameBefore;
  bus.emit('reward:granted', {
    source: SYSTEM_ID,
    label: t.rewardLabel(name),
    value: pull.isNew ? t.rewardNew : frameUp ? t.rewardFrame(t.frame[pull.frameAfter]) : pull.rarityUp ? t.rewardRarityUp(t.rarity[rarity]) : t.rewardShine(pull.shineGained),
    icon: 'gem',
    color: RARITY_HEX[rarity],
    rarity,
  });
  if (frameUp) {
    // Sum every tier crossed (a big S duplicate can jump more than one).
    const from = FRAME_TIERS.indexOf(pull.frameBefore);
    const to = FRAME_TIERS.indexOf(pull.frameAfter);
    const xp = FRAME_TIERS.slice(from + 1, to + 1).reduce((s, t) => s + FRAME_XP[t], 0);
    if (xp > 0) bus.emit('xp:grant', { amount: xp, reason: t.xpPolished(name, t.frame[pull.frameAfter]) });
  }

  // Sets and milestones count collectible cards only (diagnoses with a patient), so each can be finished.
  const all = store.catalog();
  for (const set of newlyCompletedSets(next, all)) {
    const { xp, coins } = setReward(set.total);
    const w = wingText(t, set.category);
    next = { ...next, completedSets: [...next.completedSets, set.category] };
    pull.setCompleted = set.category;
    bus.emit('xp:grant', { amount: xp, reason: t.xpSet(w.wing) });
    bus.emit('currency:grant', { amount: coins, reason: t.xpSet(w.wing) });
    bus.emit('reward:granted', {
      source: SYSTEM_ID, label: t.setRewardLabel(w.wing), value: `+${xp} XP`, icon: 'trophy', color: set.info.color, rarity: 'epic',
    });
    bus.emit('achievement:unlocked', {
      id: `collection:set:${set.category}`,
      title: t.setAchTitle(w.wing),
      description: t.setAchDesc(w.label, set.total),
      icon: 'trophy',
      system: SYSTEM_ID,
    });
    bus.emit('toast', { message: t.setToast(w.wing), icon: 'trophy', tone: 'epic' });
  }

  for (const m of newMilestones(next, all.length)) {
    next = { ...next, achievements: [...next.achievements, m.id] };
    bus.emit('achievement:unlocked', { id: `collection:${m.id}`, title: t.milestones[m.id]?.title ?? m.title, description: t.milestones[m.id]?.description ?? m.description, icon: m.icon, system: SYSTEM_ID });
  }

  next = { ...next, lastPull: { ...pull } };
  store.state.set(next);
  return next.lastPull;
}

/** Subscribe the store to the bus. Returns the unsubscribe function. */
export function wireStore(store: CollectionStore, opts: StoreOptions = {}): () => void {
  const offs = [store.services.bus.on('case:completed', (ev) => void onCaseCompleted(store, ev, opts))];
  return () => offs.forEach((off) => off());
}

/** Accent for a diagnosis's wing (falls back to the Gallery rose). */
export function accentFor(dx: Diagnosis | undefined): string {
  return wingOf(dx?.category).color;
}
