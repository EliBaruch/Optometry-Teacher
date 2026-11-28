import { createRng, leastRecentlyMet, pickCase, type ClinicalCase, type GameServices, type ModeModule, type RunSnapshot } from '@core';
import { ensureTracking, experience, lastShiftCases, metCases } from './experience';

export const SHIFT_LENGTH = 5;
/** The patient of a shift (0-based) whose slot goes to a diagnosis that is due for review, whatever its difficulty. */
export const REVIEW_SLOT = 2;
/** The first patient is a warm-up: never harder than this, and always open to the easiest cases. */
export const WARMUP_MAX = 3;

/**
 * Difficulty window [lo, hi] for a shift, from what the player has shown they can do
 * (≈ distinct diagnoses made correctly, see experience()). The very first shifts are gentle: 1–2.
 */
export function shiftWindow(xp: number): [number, number] {
  if (xp < 3) return [1, 2];
  if (xp < 8) return [1, 3];
  if (xp < 16) return [2, 4];
  if (xp < 30) return [2, 5];
  return [3, 5];
}

/**
 * Within a shift, patients ramp from the low end of the window to the top. The first patient is a
 * warm-up whatever the window: it can always draw from the easiest cases (so no case ever drops out
 * of the main mode for an experienced player) and is never harder than WARMUP_MAX.
 */
export function slotRange(lo: number, hi: number, index: number, length = SHIFT_LENGTH): { min: number; max: number } {
  if (index <= 0) return { min: 1, max: Math.max(1, Math.min(WARMUP_MAX, lo)) };
  const t = length <= 1 ? 1 : Math.min(1, index / (length - 1));
  const target = lo + Math.round((hi - lo) * t);
  return { min: Math.max(lo, target - 1), max: target };
}

function pickNext(services: GameServices, run: RunSnapshot): ClinicalCase | null {
  const reg = services.registries.cases;
  const pool = reg.all();
  if (!pool.length) return null;
  const index = run.completed.length + run.failed.length;
  const [lo, hi] = shiftWindow(experience(services));
  const { min, max } = slotRange(lo, hi, index);
  const rng = createRng(`${run.seed}|shift|${index}`);
  const used = new Set([...run.completed, ...run.failed]);

  const fresh = pool.filter((c) => !used.has(c.id));
  // Pool exhausted: the contract allows a repeat rather than an empty shift.
  if (!fresh.length) return pickCase(pool, rng, { minDifficulty: min, maxDifficulty: max });

  // Interleaving: avoid a second patient with the same diagnosis in one shift.
  const usedDx = new Set([...used].map((id) => reg.get(id)?.diagnosis).filter(Boolean));
  const varied = fresh.filter((c) => !usedDx.has(c.diagnosis));
  const open = varied.length ? varied : fresh;
  // Two shifts in a row should not feel the same: skip last shift's patients while others are available.
  const recent = new Set(lastShiftCases(services));
  const unseen = open.filter((c) => !recent.has(c.id));

  // Spaced retrieval: mid-shift, a diagnosis that is due for review takes the slot whatever its
  // difficulty (most overdue first), so nothing the player needs to see again is ever out of reach.
  // A diagnosis with two patients brings back the one the player has not met, or met longest ago.
  const due = services.learning.due();
  if (index === REVIEW_SLOT && due.length) {
    for (const dx of due) {
      const mine = open.filter((c) => c.diagnosis === dx);
      if (mine.length) return rng.pick(leastRecentlyMet(mine, metCases(services)));
    }
  }

  // Someone new is preferred as long as they are in the window or one step from it; a patient far
  // off the right difficulty is a worse answer than seeing a familiar face again.
  const off = (c: ClinicalCase) => (c.difficulty < min ? min - c.difficulty : c.difficulty > max ? c.difficulty - max : 0);
  let candidates = nearestDifficulty(unseen.length ? unseen : open, min, max);
  if (unseen.length && off(candidates[0]!) > 1) {
    const all = nearestDifficulty(open, min, max);
    if (off(all[0]!) < off(candidates[0]!)) candidates = all;
  }
  // The warm-up also favours a due diagnosis when one fits its window (the most overdue first).
  if (index === 0) {
    for (const dx of due) {
      const mine = candidates.filter((c) => c.diagnosis === dx && c.difficulty >= min && c.difficulty <= max);
      if (mine.length) return rng.pick(leastRecentlyMet(mine, metCases(services)));
    }
  }
  return pickCase(candidates, rng, { minDifficulty: min, maxDifficulty: max });
}

/**
 * Cases inside [min, max]; if none, those closest to the window — so a small
 * pool degrades gracefully (a 3 rather than a 5 when a 1–2 was wanted).
 */
export function nearestDifficulty(cases: readonly ClinicalCase[], min: number, max: number): ClinicalCase[] {
  const dist = (c: ClinicalCase) => (c.difficulty < min ? min - c.difficulty : c.difficulty > max ? c.difficulty - max : 0);
  const best = Math.min(...cases.map(dist));
  return cases.filter((c) => dist(c) === best);
}

const shift: ModeModule = {
  id: 'shift',
  title: 'Clinic Shift',
  tagline: 'Five patients, one bright clinic day. Every chart tells a story.',
  text: { he: { title: 'משמרת במרפאה', tagline: 'חמישה מטופלים, יום אחד במרפאה. מאחורי כל תיק מסתתר סיפור.' } },
  icon: 'eye',
  accent: '#2257f0',
  order: 10,
  // Design note (internal): the craft of a well-run clinic — visible competence growing shift by shift.
  rules: { length: SHIFT_LENGTH, scoreMultiplier: 1, hints: true, autoRun: true },
  pickNext,
  // Counting must be live from boot (a shift restored after a reload finishes a patient before the hub is shown).
  install(services) {
    ensureTracking(services);
    return () => undefined;
  },
  locked(services) {
    ensureTracking(services);
    return undefined;
  },
};

export default shift;
