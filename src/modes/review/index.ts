import {
  createRng, leastRecentlyMet, noteMet, pickStrings, pickCase,
  type ClinicalCase, type EventBus, type GameServices, type ModeModule, type RunSnapshot,
} from '@core';
import { S } from './strings';

export const REVIEW_LENGTH = 4;
export const REVIEW_UNLOCK_SEEN = 2;

/** Persisted in save slot 'mode:review'. */
export interface ReviewSave {
  /** Case ids in the order they were last finished (any mode), most recent last. */
  met: string[];
}
export const REVIEW_SAVE_SLOT = 'mode:review';
const tracked = new WeakSet<EventBus>();
const slot = (services: GameServices) => services.save.slot<ReviewSave>(REVIEW_SAVE_SLOT, { met: [] }, { version: 1 });

/**
 * Remember which patients were finished and when, so that a diagnosis with two patients brings
 * back the one the player has not met (or met longest ago). Attached at boot by the install hook,
 * lazily otherwise. Idempotent per bus.
 */
export function ensureTracking(services: GameServices): void {
  if (tracked.has(services.bus)) return;
  tracked.add(services.bus);
  const s = slot(services);
  services.bus.on('case:completed', ({ caseId }) => s.update((v) => ({ ...v, met: noteMet(v.met, caseId) })));
  services.bus.on('case:failed', ({ caseId, reason }) => {
    if (reason === 'timeout') s.update((v) => ({ ...v, met: noteMet(v.met, caseId) }));
  });
}

/**
 * Second Opinion: spaced-repetition review.
 *  1. Diagnoses due in the LearningPort (most overdue first), one case each: when the diagnosis
 *     has two patients, the one not met yet, else the one met longest ago.
 *  2. Otherwise the least-mastered diagnoses the player has already met.
 *  3. Otherwise anything unseen in this run.
 * Never repeats a case within a run; ends early when nothing fresh is left.
 */
function pickNext(services: GameServices, run: RunSnapshot): ClinicalCase | null {
  ensureTracking(services);
  const reg = services.registries.cases;
  const used = new Set([...run.completed, ...run.failed]);
  const fresh = reg.all().filter((c) => !used.has(c.id));
  if (!fresh.length) return null;
  const met = slot(services).get().met;
  const of = (dx: string) => leastRecentlyMet(fresh.filter((c) => c.diagnosis === dx), met);
  const index = run.completed.length + run.failed.length;
  const rng = createRng(`${run.seed}|review|${index}`);
  const usedDx = new Set([...used].map((id) => reg.get(id)?.diagnosis).filter(Boolean));
  const available = new Set(fresh.map((c) => c.diagnosis));

  const due = services.learning.due().filter((d) => !usedDx.has(d) && available.has(d));
  if (due.length) return pickCase(of(due[0]!), rng);

  const ranked = [...available]
    .filter((d) => !usedDx.has(d))
    .map((d) => ({ d, m: services.learning.mastery(d), met: services.learning.seen(d) }))
    .sort((a, b) => a.m - b.m || (a.d < b.d ? -1 : 1));
  const known = ranked.filter((r) => r.met);
  const target = (known.length ? known : ranked)[0]?.d;
  if (target) return pickCase(of(target), rng);
  return pickCase(fresh, rng);
}

const review: ModeModule = {
  id: 'review',
  title: 'Second Opinion',
  tagline: 'Familiar faces return: the diagnoses that once slipped past you, right when memory starts to fade.',
  text: { he: { title: 'חוות דעת שנייה', tagline: 'פנים מוכרות חוזרות: האבחנות שחמקו מכם בפעם הקודמת, דווקא ברגע שהזיכרון מתחיל לדהות.' } },
  icon: 'refresh',
  accent: '#7c3aed',
  order: 50,
  // Design note (internal): low-effort, high-value return visits — the game does the remembering.
  rules: { length: REVIEW_LENGTH, scoreMultiplier: 1, hints: true, autoRun: true },
  pickNext,
  // Tracking must be live from boot, not only once the hub has asked whether the mode is locked.
  install(services) {
    ensureTracking(services);
    return () => undefined;
  },
  locked(services) {
    ensureTracking(services);
    // Two notions of "met", on purpose: the unlock gate counts diagnoses the player
    // has actually worked up (stats().seen, cases completed), whereas pickNext's
    // ranking uses learning.seen(id), which per the LearningPort contract also
    // includes diagnoses only ever *chosen by mistake*, so confusions come back too.
    const seen = services.learning.stats().seen;
    if (seen < REVIEW_UNLOCK_SEEN) {
      const left = REVIEW_UNLOCK_SEEN - seen;
      return pickStrings(S, services.locale).reviewLocked(left);
    }
    return undefined;
  },
};

export default review;
