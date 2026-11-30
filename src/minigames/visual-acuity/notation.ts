/**
 * Acuity notation: logMAR <-> Snellen (20/x feet, 6/x metres), the low-vision
 * ladder (CF / HM / LP / NLP) and the normal / abnormal / critical flags.
 * Pure — no DOM.
 */
import {
  OFF_CHART_LOGMAR as CORE_OFF_CHART, SNELLEN_LINES_FEET, formatAcuity, lowVisionLevelOf, nearestSnellenFeet, pickStrings, snellen,
  type Locale, type RevealedFinding, type UnitSystem,
} from '@core';
import { S } from './strings';

/** Standard logMAR-step Snellen denominators (feet), 20/10 .. 20/400 (the table lives in core/units.ts). */
export const FEET_LINES = SNELLEN_LINES_FEET;

export type LowVision = 'CF' | 'HM' | 'LP' | 'NLP';

/**
 * Off-chart ladder, best to worst. `logmar` is the conventional numeric
 * substitute used for analysis; `upTo` is the worst true logMAR that still
 * achieves the level.
 */
export const LOW_VISION: readonly { code: LowVision; name: string; logmar: number; upTo: number }[] = [
  { code: 'CF', name: 'Counts fingers', logmar: 1.9, upTo: 2.15 },
  { code: 'HM', name: 'Hand motion', logmar: 2.3, upTo: 2.55 },
  { code: 'LP', name: 'Light perception', logmar: 2.7, upTo: 2.95 },
  { code: 'NLP', name: 'No light perception', logmar: 3.0, upTo: Infinity },
];

/** Worse than this the 20/400 optotype can't be read from the lane. */
export const OFF_CHART_LOGMAR = CORE_OFF_CHART;

/** Low-vision level for a true logMAR, or null when a chart line is still readable. */
export function lowVisionLevel(logmar: number): LowVision | null {
  return lowVisionLevelOf(logmar);
}

/** Can the patient achieve this ladder level? (CF is easier than HM is easier than LP…) */
export function achievesLevel(logmar: number, level: LowVision): boolean {
  const l = LOW_VISION.find((x) => x.code === level)!;
  return logmar <= l.upTo;
}

/** Nearest standard feet denominator (log-space). */
export function snellenFeet(logmar: number): number {
  return nearestSnellenFeet(logmar);
}

/** The metric fraction of a feet denominator: 40 → "6/12" (standard published equivalents, core/units.ts). */
export function metricFor(feet: number): string {
  const m = snellen(feet, 'metric');
  return m.startsWith('6/') ? m : `6/${Math.round(((feet * 6) / 20) * 10) / 10}`;
}

/** Canonical (chart) form: always feet. The screen uses `formatAcuity(logmar, units)` instead. */
export function formatFeet(logmar: number): string {
  return formatAcuity(logmar, 'us');
}

export function formatMetric(logmar: number): string {
  return formatAcuity(logmar, 'metric');
}

/** A chart line (feet denominator) in the player's notation: 40 → "6/12" or "20/40". */
export function lineIn(feet: number, units: UnitSystem): string {
  return snellen(feet, units);
}

/** "0.30", "−0.10", "0.00" — two decimals, true minus sign. */
export function formatLogmar2(logmar: number): string {
  const v = Math.round(logmar * 100) / 100;
  return (v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
}

/** Chart value: "20/40 (6/12) · logMAR 0.30", or "CF (counts fingers)". */
export function chartValue(logmar: number, locale: Locale = 'en'): string {
  const lv = lowVisionLevel(logmar);
  if (lv) return `${lv} (${pickStrings(S, locale).lowVisionShort[lv]})`;
  const feet = snellenFeet(logmar);
  return `20/${feet} (${metricFor(feet)}) · logMAR ${formatLogmar2(logmar)}`;
}

/**
 * Upper limit of normal monocular distance VA by age (logMAR): worse than this is flagged.
 *   Under 4: 20/50 · age 4: 20/40 · ages 5–6: 20/32 — the AAPOS / AAP age-based optotype referral
 *   criteria (AAPOS Vision Screening Recommendations 2021; AAP Pediatrics 2016;137:e20153596:
 *   36–47 mo 20/50, 48–59 mo 20/40, 60 mo and older 20/32).
 *   Age 7 and older (adult-level acuity is reached by about 6–7): 20/25. Normal adult monocular
 *   distance VA is 20/20 or better; 20/25 is the conventional upper limit of normal, matching the
 *   pinhole "not needed" line here and the phoropter's reduced-BCVA line. 20/40 is a driving
 *   standard, not the limit of normal: an adult reading 20/32 or 20/40 uncorrected has reduced
 *   vision that needs explaining (refraction first, then pinhole).
 */
export function normalLimit(age: number): number {
  if (age < 4) return 0.4; // 20/50
  if (age < 5) return 0.3; // 20/40
  if (age < 7) return 0.2; // 20/32
  return 0.1; // 20/25
}

const EPS = 1e-6;

/** abnormal when worse than the age norm (20/25 from age 7), critical at 20/200 or worse. */
export function acuityFlag(logmar: number, age: number): RevealedFinding['flag'] {
  if (logmar >= 1.0 - EPS) return 'critical';
  if (logmar > normalLimit(age) + EPS) return 'abnormal';
  return 'normal';
}

/** A two-line interocular difference matters in children (amblyopia risk). */
export function interocularConcern(od: number, os: number, age: number): boolean {
  return age < 10 && Math.abs(od - os) >= 0.2 - EPS;
}
