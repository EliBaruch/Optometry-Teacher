/**
 * Measurement units shown to the player: one switch (`Settings.units`) for visual acuity and every
 * distance the game prints.
 *
 *   'metric' (the default, in both editions): Snellen at 6 m (6/6, 6/12…), distances in m / cm.
 *            This is how acuity is written in Israel (and the UK, Europe, Australia…).
 *   'us'     : Snellen at 20 ft (20/20, 20/40…), distances in ft / in.
 *
 * CANONICAL FORMS (what data holds; convert only when text reaches the screen):
 *   - Clinical data (`PatientFindings.va`) is logMAR. Format it with `formatAcuity`.
 *   - Text (case and diagnosis prose, chart values written by mini-games, rival lessons) writes acuity as
 *     a Snellen fraction. Either notation is understood; existing content is mostly written in feet
 *     ("20/40", "20/25-2") and some of it in both ("6/12 (20/40)"). `convertAcuityText` turns any of
 *     these into the chosen notation at display time, so a stored string (a saved chart row) follows
 *     the switch when the player changes it later.
 *
 * Equivalents are the standard published Snellen equivalents, never a computed decimal
 * (20/32 is 6/9.5, not 6/9.6; 20/63 is 6/19, not 6/18.9).
 *
 * Pure, no DOM.
 */
import type { ClinicalCase, Diagnosis } from './case';
import type { Locale } from './i18n';

export type UnitSystem = 'metric' | 'us';
export const UNIT_SYSTEMS: readonly UnitSystem[] = ['metric', 'us'];
/** Israeli (metric) units unless the player chooses US notation in Settings. */
export const DEFAULT_UNITS: UnitSystem = 'metric';

export function isUnitSystem(v: unknown): v is UnitSystem {
  return v === 'metric' || v === 'us';
}

/** The unit system of a settings record (or anything holding `units`): anything unknown reads as the default. */
export function unitsOf(s: { units?: unknown } | null | undefined): UnitSystem {
  return isUnitSystem(s?.units) ? s.units : DEFAULT_UNITS;
}

// ───────────────────────── Snellen equivalents

/**
 * Feet denominator (test distance 20 ft) → metres denominator (6 m). Every denominator the game uses
 * must be here: `tests/units-content.test.ts` fails when content uses one that is not.
 */
export const SNELLEN_EQUIVALENTS: Readonly<Record<string, string>> = {
  '10': '3',
  '12.5': '3.8',
  '15': '4.5',
  '16': '4.8',
  '20': '6',
  '25': '7.5',
  '30': '9',
  '32': '9.5',
  '40': '12',
  '50': '15',
  '60': '18',
  '63': '19',
  '70': '21',
  '80': '24',
  '100': '30',
  '120': '36',
  '125': '38',
  '160': '48',
  '200': '60',
  '250': '75',
  '320': '95',
  '400': '120',
  '800': '240',
};

const METRES_TO_FEET: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SNELLEN_EQUIVALENTS).map(([ft, m]) => [m, ft]),
);

/** A denominator as written ("12.5", "40"), so "40.0" and "40" are the same line. */
const denom = (d: number | string): string => String(Number(d));

/** The metres denominator for a feet denominator (40 → "12"), or undefined when it is not a known line. */
export function metresDenominator(feet: number | string): string | undefined {
  return SNELLEN_EQUIVALENTS[denom(feet)];
}

/** The feet denominator for a metres denominator ("12" → "40"), or undefined when it is not a known line. */
export function feetDenominator(metres: number | string): string | undefined {
  return METRES_TO_FEET[denom(metres)];
}

/**
 * A Snellen line given by its feet denominator, in the chosen notation: snellen(40, 'metric') = "6/12",
 * snellen(40, 'us') = "20/40". A denominator with no standard equivalent is written in feet unchanged.
 */
export function snellen(feet: number | string, units: UnitSystem): string {
  const d = denom(feet);
  if (units === 'metric') {
    const m = SNELLEN_EQUIVALENTS[d];
    if (m) return `6/${m}`;
  }
  return `20/${d}`;
}

// ───────────────────────── logMAR → chart line

/** Snellen lines one logMAR step (0.1) apart, feet denominators, best to worst. */
export const SNELLEN_LINES_FEET: readonly number[] = [10, 12.5, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400];

export type LowVisionLevel = 'CF' | 'HM' | 'LP' | 'NLP';

/** Worse than this, the 20/400 (6/120) optotype cannot be read and acuity is recorded off the chart. */
export const OFF_CHART_LOGMAR = 1.35;

/** The off-chart ladder (the same thresholds as the visual-acuity mini-game). */
const LOW_VISION_UP_TO: readonly [LowVisionLevel, number][] = [['CF', 2.15], ['HM', 2.55], ['LP', 2.95], ['NLP', Infinity]];

/** Low-vision level for a logMAR, or null while a chart line can still be read. */
export function lowVisionLevelOf(logmar: number): LowVisionLevel | null {
  if (!(logmar >= OFF_CHART_LOGMAR)) return null;
  return (LOW_VISION_UP_TO.find(([, upTo]) => logmar <= upTo) ?? LOW_VISION_UP_TO[LOW_VISION_UP_TO.length - 1]!)[0];
}

/** Nearest standard chart line (feet denominator) for a logMAR, nearest in log space. */
export function nearestSnellenFeet(logmar: number): number {
  const raw = Math.log10(20) + logmar;
  let best = SNELLEN_LINES_FEET[0]!;
  for (const d of SNELLEN_LINES_FEET) if (Math.abs(Math.log10(d) - raw) < Math.abs(Math.log10(best) - raw)) best = d;
  return best;
}

/**
 * A canonical acuity (logMAR) for the screen: the nearest chart line in the chosen notation
 * ("6/12" / "20/40"), or the off-chart level (CF, HM, LP, NLP), which is the same in both.
 */
export function formatAcuity(logmar: number, units: UnitSystem): string {
  return lowVisionLevelOf(logmar) ?? snellen(nearestSnellenFeet(logmar), units);
}

// ───────────────────────── Distances

/**
 * Standard clinical equivalents (metres ↔ imperial), used both ways. Anything else is converted
 * arithmetically and rounded.
 */
const DISTANCE_EQUIVALENTS: readonly { m: number; imperial: { n: number; unit: 'ft' | 'in' } }[] = [
  { m: 6, imperial: { n: 20, unit: 'ft' } },
  { m: 4, imperial: { n: 13, unit: 'ft' } },
  { m: 3, imperial: { n: 10, unit: 'ft' } },
  { m: 2, imperial: { n: 6, unit: 'ft' } },
  { m: 1.5, imperial: { n: 5, unit: 'ft' } },
  { m: 1, imperial: { n: 3, unit: 'ft' } },
  { m: 0.67, imperial: { n: 26, unit: 'in' } },
  { m: 0.6, imperial: { n: 2, unit: 'ft' } },
  { m: 0.5, imperial: { n: 20, unit: 'in' } },
  { m: 0.4, imperial: { n: 16, unit: 'in' } },
  { m: 0.35, imperial: { n: 14, unit: 'in' } },
  { m: 0.33, imperial: { n: 13, unit: 'in' } },
  { m: 0.3, imperial: { n: 1, unit: 'ft' } },
  { m: 0.25, imperial: { n: 10, unit: 'in' } },
];

const UNIT_WORD: Record<Locale, Record<'m' | 'cm' | 'ft' | 'in', string>> = {
  en: { m: 'm', cm: 'cm', ft: 'ft', in: 'in' },
  he: { m: 'מ׳', cm: 'ס״מ', ft: 'רגל', in: 'אינץ׳' },
};

const trim = (n: number, places: number) => String(Math.round(n * 10 ** places) / 10 ** places);

/**
 * A distance given in metres, for the screen: formatDistance(6, 'metric') = "6 m", formatDistance(6, 'us') = "20 ft",
 * formatDistance(0.67, 'metric') = "67 cm", formatDistance(0.4, 'us') = "16 in". Hebrew unit words with locale 'he'.
 */
export function formatDistance(metres: number, units: UnitSystem, locale: Locale = 'en'): string {
  const w = UNIT_WORD[locale] ?? UNIT_WORD.en;
  if (units === 'metric') return metres >= 1 ? `${trim(metres, 1)} ${w.m}` : `${Math.round(metres * 100)} ${w.cm}`;
  const known = DISTANCE_EQUIVALENTS.find((e) => Math.abs(e.m - metres) < 0.005);
  if (known) return `${known.imperial.n} ${w[known.imperial.unit]}`;
  const inches = metres / 0.0254;
  return inches >= 36 ? `${Math.round(inches / 12)} ${w.ft}` : `${Math.round(inches)} ${w.in}`;
}

/** The distance-acuity test distance: "6 m" or "20 ft". */
export function testDistance(units: UnitSystem, locale: Locale = 'en'): string {
  return formatDistance(6, units, locale);
}

/** Imperial → metres, through the standard equivalents first. */
function imperialToMetres(n: number, unit: 'ft' | 'in'): number {
  const known = DISTANCE_EQUIVALENTS.find((e) => e.imperial.unit === unit && e.imperial.n === n);
  if (known) return known.m;
  return unit === 'ft' ? n * 0.3048 : n * 0.0254;
}

/** Metres written for text: whole metres when ≥ 1 m (rounded to 0.5), else centimetres rounded to 5 below 1 m. */
function metresText(metres: number): string {
  const known = DISTANCE_EQUIVALENTS.find((e) => Math.abs(e.m - metres) < 0.005);
  if (known) return formatDistance(known.m, 'metric');
  if (metres >= 1) return `${trim(Math.round(metres * 2) / 2, 1)} m`;
  return `${Math.round((metres * 100) / 5) * 5} cm`;
}

// ───────────────────────── Free text

const LRI = '⁦';
const PDI = '⁩';

/**
 * A Snellen fraction inside text: numerator 20 (feet) or 6 (metres), a denominator, and an optional
 * line suffix ("-2", "+1", "−1"). Not part of a longer number, ratio or date ("120/80", "6/12/2024",
 * "1.20/40" are left alone).
 */
const FRACTION = String.raw`(?<![A-Za-z0-9./])(20|6)\/(\d{1,3}(?:\.\d{1,2})?)(?:([+\-−])([1-5])(?![0-9/.]))?(?![0-9/]|\.\d)`;

interface Fraction { feet: string; metres: string; suffix: string }

/** The line a fraction names, or null when it is not a known Snellen line. */
function readFraction(num: string, den: string, sign?: string, n?: string): Fraction | null {
  const d = denom(den);
  const suffix = sign && n ? `${sign}${n}` : '';
  if (num === '20') {
    const m = SNELLEN_EQUIVALENTS[d];
    return m ? { feet: d, metres: m, suffix } : null;
  }
  const ft = METRES_TO_FEET[d];
  return ft ? { feet: ft, metres: d, suffix } : null;
}

const writeFraction = (f: Fraction, units: UnitSystem) => (units === 'metric' ? `6/${f.metres}` : `20/${f.feet}`) + f.suffix;

const ISO = (inner: string) => `${LRI}?${inner}${PDI}?`;
const strip = (s: string) => s.replace(/[⁦⁩]/g, '');
const PAIR = new RegExp(`(${ISO(FRACTION)})\\s*\\(\\s*(${ISO(FRACTION)})\\s*\\)`, 'g');
const SINGLE = new RegExp(FRACTION, 'g');
const SINGLE_ONE = new RegExp(`^${FRACTION}$`);

/** Imperial distances in prose: "3 ft", "20 feet", "16 inches", "14-inch". */
const FT = String.raw`(\d+(?:\.\d+)?)(?:\s|-)?(?:ft|feet|foot)\b`;
const IN = String.raw`(\d+(?:\.\d+)?)(?:\s|-)?(?:inches|inch|in\.)(?![A-Za-z])`;
const M = String.raw`(\d+(?:\.\d+)?)\s?(m|cm)\b`;
const IMPERIAL = new RegExp(`${FT}|${IN}`, 'g');
const DIST_PAIR_METRIC_FIRST = new RegExp(`${M}\\s*\\(\\s*(?:${FT}|${IN})\\s*\\)`, 'g');
const DIST_PAIR_IMPERIAL_FIRST = new RegExp(`(?:${FT}|${IN})\\s*\\(\\s*${M}\\s*\\)`, 'g');

/**
 * Text in the chosen units. Acuity fractions are rewritten in the chosen notation, in either direction
 * ("20/40" ↔ "6/12", suffixes kept: "20/25-2" → "6/7.5-2"); a fraction followed by its own equivalent in
 * brackets ("20/40 (6/12)", "6/12 (20/40)") becomes the one fraction. In metric, imperial distances become
 * metric ("CF at 3 ft" → "CF at 1 m", "16 inches" → "40 cm"); a distance given both ways ("1 m (3 ft)")
 * keeps the chosen one. Counting fingers / hand motion / light perception and line counts are untouched,
 * and so are fractions that are not Snellen lines. Unicode isolates (Hebrew text) are preserved.
 */
export function convertAcuityText(text: string, units: UnitSystem): string {
  if (!text || !/\d/.test(text)) return text;
  let out = text;
  if (out.includes('/')) {
    out = out.replace(PAIR, (whole, a: string, n1: string, d1: string, s1: string | undefined, k1: string | undefined, _b: string, n2: string, d2: string, s2: string | undefined, k2: string | undefined) => {
      const fa = readFraction(n1, d1, s1, k1);
      const fb = readFraction(n2, d2, s2, k2);
      if (!fa || !fb || n1 === n2 || fa.feet !== fb.feet) return whole; // not one line said twice: convert each below
      const open = a.startsWith(LRI) ? LRI : '';
      const close = a.endsWith(PDI) ? PDI : '';
      // A suffix written on either half belongs to the line.
      return `${open}${writeFraction({ ...fa, suffix: fa.suffix || fb.suffix }, units)}${close}`;
    });
    out = out.replace(SINGLE, (whole, n: string, d: string, s: string | undefined, k: string | undefined) => {
      const f = readFraction(n, d, s, k);
      return f ? writeFraction(f, units) : whole;
    });
  }
  if (/[a-z]/i.test(out)) {
    out = out.replace(DIST_PAIR_METRIC_FIRST, (whole, mn: string, mu: string, ftn?: string, inn?: string) =>
      units === 'metric' ? `${mn} ${mu}` : ftn ? `${ftn} ft` : inn ? `${inn} in` : whole);
    out = out.replace(DIST_PAIR_IMPERIAL_FIRST, (whole, ftn: string | undefined, inn: string | undefined, mn: string, mu: string) =>
      units === 'metric' ? `${mn} ${mu}` : ftn ? `${ftn} ft` : inn ? `${inn} in` : whole);
    if (units === 'metric') {
      out = out.replace(IMPERIAL, (_whole, ftn?: string, inn?: string) =>
        metresText(ftn ? imperialToMetres(Number(ftn), 'ft') : imperialToMetres(Number(inn), 'in')));
    }
  }
  return out;
}

/** True when a whole string is one Snellen line (either notation, optional suffix), e.g. "20/25-2" or "6/12". */
export function isSnellenFraction(text: string): boolean {
  const m = strip(text.trim()).match(SINGLE_ONE);
  return !!m && !!readFraction(m[1]!, m[2]!, m[3], m[4]);
}

/**
 * Every acuity-like fraction in a text with no standard equivalent ("20/90", "6/13"): the content gate
 * uses this so a denominator without a table entry can never reach the screen unconverted.
 */
export function unknownAcuities(text: string): string[] {
  const out: string[] = [];
  for (const m of strip(text).matchAll(SINGLE)) if (!readFraction(m[1]!, m[2]!, m[3], m[4])) out.push(m[0]);
  return out;
}

// ───────────────────────── Whole content items

const cases: Record<UnitSystem, WeakMap<ClinicalCase, ClinicalCase>> = { metric: new WeakMap(), us: new WeakMap() };
const dxs: Record<UnitSystem, WeakMap<Diagnosis, Diagnosis>> = { metric: new WeakMap(), us: new WeakMap() };

/**
 * A case with every player-facing text field in the chosen units (clinical data, ids and the object's
 * shape untouched). Cached per case object, so it is cheap to call on every render.
 */
export function caseInUnits(kase: ClinicalCase, units: UnitSystem): ClinicalCase {
  const hit = cases[units].get(kase);
  if (hit) return hit;
  const c = (s: string) => convertAcuityText(s, units);
  const out: ClinicalCase = {
    ...kase,
    patient: {
      ...kase.patient,
      ...(kase.patient.occupation !== undefined ? { occupation: c(kase.patient.occupation) } : {}),
      ...(kase.patient.personality !== undefined ? { personality: c(kase.patient.personality) } : {}),
    },
    chiefComplaint: c(kase.chiefComplaint),
    ...(kase.triageNote !== undefined ? { triageNote: c(kase.triageNote) } : {}),
    history: kase.history.map((h) => ({ ...h, q: c(h.q), a: c(h.a) })),
    management: c(kase.management),
    teachingPoints: kase.teachingPoints.map(c),
    ...(kase.redFlags ? { redFlags: kase.redFlags.map(c) } : {}),
  };
  cases[units].set(kase, out);
  return out;
}

/** A diagnosis with its summary, key findings and pearls in the chosen units. Cached per object. */
export function diagnosisInUnits(d: Diagnosis, units: UnitSystem): Diagnosis {
  const hit = dxs[units].get(d);
  if (hit) return hit;
  const c = (s: string) => convertAcuityText(s, units);
  const out: Diagnosis = {
    ...d,
    name: c(d.name),
    ...(d.aka ? { aka: d.aka.map(c) } : {}),
    summary: c(d.summary),
    keyFindings: d.keyFindings.map(c),
    pearls: d.pearls.map(c),
  };
  dxs[units].set(d, out);
  return out;
}
