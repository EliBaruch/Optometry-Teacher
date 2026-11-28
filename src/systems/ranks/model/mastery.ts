import { COMPETENT_AT, MASTERED_AT, masteryStars, type DiagnosisCategory, type DiagnosisId, type LearningPort } from '@core';
import type { DxRecord } from './state';

/**
 * Mastery stars per diagnosis (0–3). Stars reflect *durable* memory from the
 * spaced-repetition model, not just a single good day:
 *   ★     Recognised — diagnosed correctly at least once
 *   ★★    Competent  — spaced mastery ≥ 0.35 (≈ two spaced successes) and a best grade of B or better
 *   ★★★   Mastered   — spaced mastery ≥ 0.8 (several successes over weeks) and a best grade of A or S
 * Memory fades when reviews lapse, so stars can dim; the record of the best
 * stars ever earned is kept and shown as "due for review" (never revoked).
 *
 * The rule itself (thresholds and grade gates) lives in core (`masteryStars`), because the Codex
 * page shows the same stars and scenes cannot import a system. `rec.correct` only counts
 * diagnoses backed by their work-up: a blind correct guess earns no star (see reduce.ts).
 */
export const STAR_LABEL = ['Undiscovered', 'Recognised', 'Competent', 'Mastered'] as const;
export { COMPETENT_AT, MASTERED_AT };

export function starsFor(rec: DxRecord | undefined, mastery: number): number {
  return masteryStars({ everCorrect: !!rec && rec.correct > 0, mastery, best: rec?.best ?? null });
}

export function starsOf(learning: LearningPort, rec: DxRecord | undefined, id: DiagnosisId): number {
  let m = 0;
  try {
    m = learning.mastery(id);
  } catch {
    m = 0;
  }
  return starsFor(rec, m);
}

/** Player-facing category names for the constellation map (ordered). */
export const CATEGORY_ORDER: DiagnosisCategory[] = [
  'refractive', 'binocular', 'anterior', 'cornea', 'glaucoma', 'lens', 'retina', 'neuro', 'systemic', 'normal',
];
export const CATEGORY_LABEL: Record<DiagnosisCategory, string> = {
  refractive: 'Refraction',
  binocular: 'Binocular Vision',
  anterior: 'Anterior Segment',
  cornea: 'Cornea',
  glaucoma: 'Glaucoma',
  lens: 'Lens',
  retina: 'Retina',
  neuro: 'Neuro-ophthalmology',
  systemic: 'Systemic & Vascular',
  normal: 'Healthy Eyes',
};
/** Constellation names — the star-chart motif of the observatory. */
export const CONSTELLATION_NAME: Record<DiagnosisCategory, string> = {
  refractive: 'The Lens Maker',
  binocular: 'The Twins',
  anterior: 'The Veil',
  cornea: 'The Crystal',
  glaucoma: 'The Pressure Well',
  lens: 'The Pearl',
  retina: 'The Great Web',
  neuro: 'The Messenger',
  systemic: 'The Wanderer',
  normal: 'The Clear Sky',
};
