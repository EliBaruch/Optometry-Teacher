import type { ClinicalCase, DiagnosisId, Urgency } from './case';
import { URGENCIES } from './case';
import type { MiniGameResult, TestId } from './minigame';

export interface ScoreInput {
  kase: ClinicalCase;
  diagnosisId: DiagnosisId;
  urgency: Urgency;
  testsDone: Partial<Record<TestId, MiniGameResult>>;
  askedQuestions: string[];
  elapsedSec: number;
  hintsUsed: number;
  /**
   * Seconds spent inside manually played test stages (instrument + its tutorial).
   * Never counted against Speed: taking care inside an instrument is not slowness.
   */
  stageSec?: number;
}

export interface ScorePart {
  id: 'diagnosis' | 'urgency' | 'workup' | 'efficiency' | 'history' | 'skill' | 'speed';
  label: string;
  points: number;
  max: number;
}

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface ScoreBreakdown {
  total: number;
  max: number;
  grade: Grade;
  perfect: boolean;
  diagnosisCorrect: boolean;
  urgencyCorrect: boolean;
  correctDiagnosisId: DiagnosisId;
  chosenDiagnosisId: DiagnosisId;
  parts: ScorePart[];
  essentialMissed: TestId[];
  unnecessaryTests: TestId[];
  keyQuestionsAsked: number;
  keyQuestionsTotal: number;
  skillAvg: number;
  /** The whole case clock, start to sign-off (held time excluded, time inside instruments included). */
  elapsedSec: number;
  parSec: number;
  /* ── Added by the reward rebalance. Optional so breakdowns built elsewhere stay valid. ── */
  /**
   * Decision time the Speed part was graded on: elapsed minus time inside manually played test stages.
   * The emergency countdown runs on the same time (see session `countdownUsedSec`).
   */
  decisionSec?: number;
  /** Seconds inside manually played test stages (excluded from Speed). */
  stageSec?: number;
  /** Share (0..1) of the essential work-up that was performed; 1 when the case has no essential tests. */
  workupShare?: number;
  /** Essential tests the technician ran instead of the player. */
  essentialByTech?: TestId[];
  /** The points earned an S, but an essential test was run by the technician: the grade is capped at A. */
  techCapped?: boolean;
  /** Correct diagnosis with every essential test skipped: capped at C and not a successful recall. */
  guessed?: boolean;
}

/**
 * Par for the DECISION time (talking to the patient, reading the chart, deciding; time inside a
 * hand-played instrument is never counted). 2:30 for the easiest case up to 5:30 for the hardest:
 * a case holds about 250 words of history to read whatever its difficulty, and a hard work-up takes
 * roughly 2-3x a simple one in a real clinic (a 20-30 min routine sight test against 45-90 min for a
 * complex or dilated examination). Emergencies use their own clock: par is 60% of the countdown.
 */
export const PAR_BASE_SEC = 105;
export const PAR_PER_DIFFICULTY_SEC = 45;
export function parTimeSec(kase: ClinicalCase): number {
  return kase.emergency?.timeLimitSec
    ? Math.round(kase.emergency.timeLimitSec * 0.6)
    : PAR_BASE_SEC + kase.difficulty * PAR_PER_DIFFICULTY_SEC;
}

/**
 * Length of an emergency countdown, in seconds of DECISION time (the countdown stands still inside a
 * hand-played instrument, see session `countdownUsedSec`): the standard clock for timed cases of
 * difficulty 1-3, the long one for difficulty 4-5. Each timed case states its own
 * `emergency.timeLimitSec` in src/content/cases; src/app/countdown.test.tsx keeps them on this rule.
 */
export const EMERGENCY_COUNTDOWN_SEC = 150;
export const EMERGENCY_COUNTDOWN_HARD_SEC = 180;
export function emergencyCountdownSec(difficulty: number): number {
  return difficulty >= 4 ? EMERGENCY_COUNTDOWN_HARD_SEC : EMERGENCY_COUNTDOWN_SEC;
}

/**
 * A test the technician ran is worth exactly half of that test's share of "Test technique",
 * whatever accuracy its result carries. This is the ONE place the halving happens.
 */
export const TECH_SKILL_CREDIT = 0.5;

/** Skill credit (0..1) one test result contributes to "Test technique". */
export function skillCredit(r: MiniGameResult): number {
  return r.autoRun ? TECH_SKILL_CREDIT : r.accuracy;
}

/** A blind correct guess (every essential test skipped) can never grade above this. */
export const GUESS_GRADE_CAP: Grade = 'C';
/** With any essential test run by the technician the grade can never be above this. */
export const TECH_GRADE_CAP: Grade = 'A';

const GRADE_ORDER: readonly Grade[] = ['S', 'A', 'B', 'C', 'D', 'F'];
const capGrade = (g: Grade, cap: Grade): Grade => (GRADE_ORDER.indexOf(g) < GRADE_ORDER.indexOf(cap) ? cap : g);

export function gradeFor(ratio: number, diagnosisCorrect: boolean): Grade {
  if (!diagnosisCorrect) return ratio >= 0.35 ? 'D' : 'F';
  if (ratio >= 0.93) return 'S';
  if (ratio >= 0.8) return 'A';
  if (ratio >= 0.65) return 'B';
  if (ratio >= 0.5) return 'C';
  return 'D';
}

/** Pure scoring function — the single source of truth for case grading. */
export function scoreCase(input: ScoreInput): ScoreBreakdown {
  const { kase } = input;
  const done = Object.keys(input.testsDone) as TestId[];
  const diagnosisCorrect = input.diagnosisId === kase.diagnosis;
  const uDist = Math.abs(URGENCIES.indexOf(input.urgency) - URGENCIES.indexOf(kase.urgency));
  const urgencyCorrect = uDist === 0;

  const essentialMissed = kase.essentialTests.filter((t) => !done.includes(t));
  const essentialByTech = kase.essentialTests.filter((t) => input.testsDone[t]?.autoRun);
  // Share of the essential work-up performed. Efficiency and Speed are only earned on the work
  // that was done: skipping the work-up is neither efficient nor fast, it is a guess.
  const workupShare = kase.essentialTests.length ? 1 - essentialMissed.length / kase.essentialTests.length : 1;
  const relevant = new Set<TestId>([...kase.essentialTests, ...kase.helpfulTests]);
  const unnecessaryTests = done.filter((t) => !relevant.has(t));

  const keyQs = kase.history.filter((h) => h.relevance === 'key');
  const keyAsked = keyQs.filter((h) => input.askedQuestions.includes(h.id)).length;

  const results = Object.values(input.testsDone).filter(Boolean) as MiniGameResult[];
  const skillAvg = results.length ? results.reduce((s, r) => s + skillCredit(r), 0) / results.length : 0;

  const par = parTimeSec(kase);
  const stageSec = Math.max(0, Math.min(input.elapsedSec, input.stageSec ?? 0));
  const decisionSec = Math.max(0, input.elapsedSec - stageSec);
  const speedRatio = Math.max(0, Math.min(1, (par * 2 - decisionSec) / par));

  const parts: ScorePart[] = [
    { id: 'diagnosis', label: 'Diagnosis', points: diagnosisCorrect ? 500 : 0, max: 500 },
    { id: 'urgency', label: 'Triage urgency', points: uDist === 0 ? 200 : uDist === 1 ? 80 : 0, max: 200 },
    {
      id: 'workup',
      label: 'Essential work-up',
      points: Math.round(150 * workupShare),
      max: 150,
    },
    {
      id: 'efficiency',
      label: 'Efficiency',
      points: Math.round(Math.max(0, 100 - unnecessaryTests.length * 25 - input.hintsUsed * 20) * workupShare),
      max: 100,
    },
    { id: 'history', label: 'History taking', points: keyQs.length ? Math.round((100 * keyAsked) / keyQs.length) : 100, max: 100 },
    { id: 'skill', label: 'Test technique', points: Math.round(150 * skillAvg), max: 150 },
    { id: 'speed', label: 'Speed', points: diagnosisCorrect ? Math.round(100 * speedRatio * workupShare) : 0, max: 100 },
  ];
  const total = parts.reduce((s, p) => s + p.points, 0);
  const max = parts.reduce((s, p) => s + p.max, 0);
  let grade = gradeFor(total / max, diagnosisCorrect);
  // A correct call with none of the essential work-up behind it is a guess, however the other parts add up.
  const guessed = diagnosisCorrect && kase.essentialTests.length > 0 && essentialMissed.length === kase.essentialTests.length;
  if (guessed) grade = capGrade(grade, GUESS_GRADE_CAP);
  // An S (and a perfect case) needs the player's own hands on every essential test.
  const techCapped = grade === 'S' && essentialByTech.length > 0;
  if (techCapped) grade = TECH_GRADE_CAP;
  return {
    total,
    max,
    grade,
    perfect:
      diagnosisCorrect && urgencyCorrect && essentialMissed.length === 0 && unnecessaryTests.length === 0 &&
      essentialByTech.length === 0 && grade === 'S',
    diagnosisCorrect,
    urgencyCorrect,
    correctDiagnosisId: kase.diagnosis,
    chosenDiagnosisId: input.diagnosisId,
    parts,
    essentialMissed,
    unnecessaryTests,
    keyQuestionsAsked: keyAsked,
    keyQuestionsTotal: keyQs.length,
    skillAvg,
    elapsedSec: input.elapsedSec,
    parSec: par,
    decisionSec,
    stageSec,
    workupShare,
    essentialByTech,
    techCapped,
    guessed,
  };
}

/** SM-2 style quality from a case outcome, for the learning module. */
export function learningQuality(s: ScoreBreakdown): number {
  if (!s.diagnosisCorrect) return s.grade === 'D' ? 1 : 0;
  // Right answer, no essential work-up: not a successful recall (SM-2 treats < 3 as a lapse).
  if (s.guessed) return 2;
  if (s.grade === 'S') return 5;
  if (s.grade === 'A') return 4;
  return 3;
}
