import type { ClinicalCase, Diagnosis, DiagnosisId } from './case';
import type { Grade } from './scoring';

/**
 * Small pure rules shared by several engagement systems and scenes, so that they agree
 * without importing each other: which diagnoses count toward completion, how a replayed
 * case pays, and how many mastery stars a diagnosis shows.
 */

/* ── Diagnoses that have a patient ───────────────────────────────────────── */

/** Ids of the diagnoses that are the answer of at least one registered case. */
export function playableDiagnosisIds(cases: readonly Pick<ClinicalCase, 'diagnosis'>[]): Set<DiagnosisId> {
  return new Set(cases.map((c) => c.diagnosis));
}

/**
 * The diagnoses a player can actually meet: those with at least one registered case.
 * Every completion total (trophies, gallery sets, milestones, "x of y" counters) counts
 * these only, so a diagnosis that has no patient yet can never make a goal unreachable.
 */
export function diagnosesWithCases<D extends Pick<Diagnosis, 'id'>>(diagnoses: readonly D[], cases: readonly Pick<ClinicalCase, 'diagnosis'>[]): D[] {
  const ids = playableDiagnosisIds(cases);
  return diagnoses.filter((d) => ids.has(d.id));
}

/* ── Replaying the same case on the same day ─────────────────────────────── */

/** Completions per case on one local day (a system keeps its own copy in its own save slice). */
export interface RepeatLog {
  /** Local day key (see dayKey) the counts belong to. */
  day: string;
  byCase: Record<string, number>;
}

export const EMPTY_REPEATS: RepeatLog = { day: '', byCase: {} };

/** How many times `caseId` was already completed on `day`. A different day counts from zero. */
export function repeatsToday(log: RepeatLog | undefined, day: string, caseId: string): number {
  if (!log || log.day !== day) return 0;
  const n = log.byCase?.[caseId];
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Record one more completion of `caseId` on `day` (yesterday's counts are dropped). */
export function noteRepeat(log: RepeatLog | undefined, day: string, caseId: string): RepeatLog {
  const byCase = log && log.day === day ? log.byCase ?? {} : {};
  return { day, byCase: { ...byCase, [caseId]: repeatsToday(log, day, caseId) + 1 } };
}

/**
 * Reward multiplier for a case already completed `prior` times today: the Nth completion of the
 * same case on the same day pays × 0.5^(N−1). The first completion of a day, and any other case,
 * pays in full, so spaced repetition stays fully rewarded and only same-day grinding fades.
 */
export function repeatFactor(prior: number): number {
  const n = Number.isFinite(prior) ? Math.max(0, Math.floor(prior)) : 0;
  return Math.pow(0.5, n);
}

/* ── Which patient of a diagnosis to bring back ──────────────────────────── */

/** How many case ids a "met" log keeps. */
export const MET_LOG_MAX = 300;

/**
 * A "met" log: case ids in the order they were last met, most recent last (a module keeps its own
 * copy in its own save slice). Meeting a case again moves it to the end.
 */
export function noteMet(log: readonly string[] | undefined, caseId: string, max = MET_LOG_MAX): string[] {
  const rest = (Array.isArray(log) ? log : []).filter((id) => typeof id === 'string' && id !== caseId);
  return [...rest, caseId].slice(-max);
}

/**
 * When a diagnosis has more than one patient, the ones to bring back first: those never met,
 * else the single patient met longest ago. With one candidate (or none) the list is returned as is.
 */
export function leastRecentlyMet<T extends { id: string }>(cases: readonly T[], log: readonly string[] | undefined): T[] {
  if (cases.length <= 1) return [...cases];
  const order = Array.isArray(log) ? log : [];
  const never = cases.filter((c) => !order.includes(c.id));
  if (never.length) return never;
  let oldest = cases[0]!;
  for (const c of cases) if (order.lastIndexOf(c.id) < order.lastIndexOf(oldest.id)) oldest = c;
  return [oldest];
}

/* ── Mastery stars ───────────────────────────────────────────────────────── */

/** Spaced mastery (0..1) needed for the second star. */
export const COMPETENT_AT = 0.35;
/** Spaced mastery (0..1) needed for the third star. */
export const MASTERED_AT = 0.8;

export interface MasteryStarInput {
  /** The diagnosis has been made correctly (with its work-up) at least once. */
  everCorrect: boolean;
  /** LearningPort.mastery(id), 0..1. */
  mastery: number;
  /**
   * Best grade ever earned on this diagnosis. `undefined` = the caller cannot know it (the Codex
   * only sees the learning port), in which case the grade gates are not applied.
   */
  best?: Grade | null;
}

/**
 * Mastery stars (0..3) for one diagnosis. The single rule behind the Career map and the Codex page:
 *   ★     diagnosed correctly at least once
 *   ★★    spaced mastery ≥ COMPETENT_AT, and a best grade of B or better
 *   ★★★   spaced mastery ≥ MASTERED_AT, and a best grade of A or S
 */
export function masteryStars({ everCorrect, mastery, best }: MasteryStarInput): 0 | 1 | 2 | 3 {
  if (!everCorrect) return 0;
  const m = Number.isFinite(mastery) ? mastery : 0;
  const gate = (ok: readonly Grade[]) => best === undefined || (best !== null && ok.includes(best));
  if (m >= MASTERED_AT && gate(['S', 'A'])) return 3;
  if (m >= COMPETENT_AT && gate(['S', 'A', 'B'])) return 2;
  return 1;
}
