import type { EventBus, GameServices } from '@core';

/** Persisted in save slot 'mode:shift'. */
export interface ShiftSave {
  /** Cases completed in any mode since this tracker first saw the bus (kept for older readers; no longer drives difficulty). */
  casesCompleted: number;
  /** Diagnoses the player has made correctly, with a work-up, at least once (distinct ids, any mode). */
  correct: string[];
  /** Case ids served in the shift now being played (or the most recent one). */
  thisShift: string[];
  /** Case ids served in the shift before that: avoided while alternatives exist, so two shifts in a row feel different. */
  lastShift: string[];
}

export const SHIFT_SLOT = 'mode:shift';
const EMPTY: ShiftSave = { casesCompleted: 0, correct: [], thisShift: [], lastShift: [] };
const tracked = new WeakSet<EventBus>();

function slot(services: GameServices) {
  return services.save.slot<ShiftSave>(SHIFT_SLOT, EMPTY, { version: 1 });
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * Follow the bus: correct diagnoses (for the difficulty ramp) and which cases each shift served.
 * Attached at boot by the mode's install hook, and lazily by locked() / pickNext() for containers
 * that never install modes (tests). Idempotent per bus.
 */
export function ensureTracking(services: GameServices): void {
  if (tracked.has(services.bus)) return;
  tracked.add(services.bus);
  const s = slot(services);
  services.bus.on('case:completed', ({ score }) =>
    s.update((v) => {
      const correct = list(v.correct);
      // A correct diagnosis with no essential test behind it is a guess, not something the player has shown they know.
      const earned = !!score?.diagnosisCorrect && !score.guessed && !!score.correctDiagnosisId && !correct.includes(score.correctDiagnosisId);
      return { ...v, casesCompleted: (v.casesCompleted || 0) + 1, correct: earned ? [...correct, score.correctDiagnosisId] : correct };
    }),
  );
  // A new shift begins: what was "this shift" becomes "the last shift". (A shift restored after a
  // reload is the same shift: core announces it as 'mode:resumed', never 'mode:started'.)
  services.bus.on('mode:started', ({ modeId }) => {
    if (modeId === 'shift') s.update((v) => ({ ...v, lastShift: list(v.thisShift).length ? list(v.thisShift) : list(v.lastShift), thisShift: [] }));
  });
  services.bus.on('patient:arriving', ({ caseId, modeId }) => {
    if (modeId === 'shift') s.update((v) => (list(v.thisShift).includes(caseId) ? v : { ...v, thisShift: [...list(v.thisShift), caseId] }));
  });
}

/** Case ids of the player's previous shift (empty before the second shift). */
export function lastShiftCases(services: GameServices): string[] {
  ensureTracking(services);
  return list(slot(services).get().lastShift);
}

/**
 * What the player has shown they can do, used to size the difficulty window:
 * the number of diagnoses (among those that have a patient) they have made correctly at least once
 * or currently hold in spaced memory, plus a bonus for every mastered diagnosis.
 * Wrong answers, blind guesses and replays of the same patient add nothing.
 */
export function experience(services: GameServices): number {
  ensureTracking(services);
  const own = new Set(list(slot(services).get().correct));
  const playable = new Set(services.registries.cases.all().map((c) => c.diagnosis));
  let known = 0;
  for (const dx of playable) if (own.has(dx) || services.learning.mastery(dx) > 0) known++;
  return known + services.learning.stats().mastered * 2;
}
