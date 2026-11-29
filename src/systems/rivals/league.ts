/**
 * Pure league logic: persisted state shape, per-case points (driven by learning quality),
 * standings, overtakes and the weekly reset. No services, no DOM — fully unit-tested.
 */
import type { ScoreBreakdown } from '@core';
import { ROSTER, type Rival, type RivalId } from './roster';
import type { RivalCaseResult } from './sim';
import { boardPointsAt, dayKey, isoWeekStart, sampleTimes, weekEnd, weekKey, weekStart } from './week';

export const PLAYER_ID = 'you';
export type EntrantId = RivalId | typeof PLAYER_ID;

/** Full-credit patients per day; beyond this the board still counts, at a gentler rate. */
export const DAILY_FULL_CREDIT = 8;
export const LATE_CREDIT = 0.4;

export interface Comparison {
  caseId: string;
  at: number;
  player: {
    total: number;
    max: number;
    grade: ScoreBreakdown['grade'];
    timeSec: number;
    diagnosisCorrect: boolean;
    /** What the player called it (older saves may lack it). */
    chosenDiagnosisId?: string;
  };
  points: number;
  rivals: RivalCaseResult[];
}

export interface WeekSummary {
  weekKey: string;
  rank: number;
  field: number;
  points: number;
  cases: number;
  delivered: boolean;
}

/** Board progress during one shift/run, for the run summary. */
export interface RunTally {
  modeId: string;
  startedAt: number;
  points: number;
  cases: number;
  /** Patients where the player out-scored every colleague. */
  best: number;
  /** Colleagues passed on the board during the run (most recent last, unique). */
  passed: RivalId[];
  rankBefore: number;
}

export interface RivalsState {
  weekKey: string;
  joinedAt: number;
  /** Adapts colleagues' pace to the player's level (bounded). */
  scale: number;
  points: number;
  cases: number;
  correct: number;
  /** Cumulative points after each case this week, for the sparkline. */
  log: { t: number; p: number }[];
  day: string;
  dayCases: number;
  h2h: Partial<Record<RivalId, { w: number; l: number }>>;
  /** Last rank the player was shown (for "you slipped to #3" nudges). */
  lastRank: number;
  trend: { dir: 'up' | 'down'; at: number } | null;
  lastNudgeAt: number;
  last: Comparison | null;
  lastWeek: WeekSummary | null;
  bestRank: number | null;
  weeksPlayed: number;
  achievements: string[];
  run: RunTally | null;
}

export const STATE_VERSION = 1;

export function initialState(now: number): RivalsState {
  return {
    weekKey: weekKey(now),
    joinedAt: now,
    scale: 0.55,
    points: 0,
    cases: 0,
    correct: 0,
    log: [],
    day: dayKey(now),
    dayCases: 0,
    h2h: {},
    lastRank: 0,
    trend: null,
    lastNudgeAt: 0,
    last: null,
    lastWeek: null,
    bestRank: null,
    weeksPlayed: 0,
    achievements: [],
    run: null,
  };
}

/* ── A save can be hand-edited, imported from elsewhere or damaged ───────────────────────────── */

const GRADES: readonly ScoreBreakdown['grade'][] = ['S', 'A', 'B', 'C', 'D', 'F'];
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A finite number ≥ 0 (anything else reads as `fallback`). */
const amount = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
const whole = (v: unknown, fallback = 0): number => Math.floor(amount(v, fallback));
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const isGrade = (v: unknown): v is ScoreBreakdown['grade'] => GRADES.includes(v as ScoreBreakdown['grade']);
const isRival = (v: unknown): v is RivalId => typeof v === 'string' && ROSTER.some((r) => r.id === v);

function cleanRivalResult(v: unknown): RivalCaseResult | null {
  if (!isRec(v) || !isRival(v.rivalId) || !isGrade(v.grade)) return null;
  const slip = isRec(v.slip) && typeof v.slip.kind === 'string' && typeof v.slip.text === 'string' && typeof v.slip.lesson === 'string'
    ? ({ kind: v.slip.kind, text: v.slip.text, lesson: v.slip.lesson } as RivalCaseResult['slip'])
    : undefined;
  return {
    rivalId: v.rivalId, total: amount(v.total), max: amount(v.max), grade: v.grade, timeSec: amount(v.timeSec),
    diagnosisCorrect: v.diagnosisCorrect === true, urgencyCorrect: v.urgencyCorrect === true, chosenDiagnosisId: text(v.chosenDiagnosisId),
    tests: strings(v.tests) as RivalCaseResult['tests'],
    ...(slip ? { slip } : {}),
  };
}

/** The last patient's comparison is only a display: if any of it cannot be read, there is none to show. */
function cleanComparison(v: unknown): Comparison | null {
  if (!isRec(v) || typeof v.caseId !== 'string' || !isRec(v.player) || !isGrade(v.player.grade) || !Array.isArray(v.rivals)) return null;
  const rivals = v.rivals.map(cleanRivalResult);
  if (rivals.some((r) => !r)) return null;
  const p = v.player;
  return {
    caseId: v.caseId,
    at: amount(v.at),
    player: {
      total: amount(p.total), max: amount(p.max), grade: p.grade as ScoreBreakdown['grade'], timeSec: amount(p.timeSec), diagnosisCorrect: p.diagnosisCorrect === true,
      ...(typeof p.chosenDiagnosisId === 'string' ? { chosenDiagnosisId: p.chosenDiagnosisId } : {}),
    },
    points: amount(v.points),
    rivals: rivals as RivalCaseResult[],
  };
}

/**
 * The rivals slice as loaded from the save, with every field the board, the sparkline, the results
 * panel and the weekly reset read given the type and range they expect. Readable progress is kept
 * (points, cases, head-to-heads, bests); what cannot be read falls back to a fresh week's value.
 */
export function sanitizeState(raw: unknown, now: number): RivalsState {
  const init = initialState(now);
  if (!isRec(raw)) return init;
  const h2h: RivalsState['h2h'] = {};
  if (isRec(raw.h2h)) {
    for (const [id, v] of Object.entries(raw.h2h)) if (isRival(id) && isRec(v)) h2h[id] = { w: whole(v.w), l: whole(v.l) };
  }
  const trend = isRec(raw.trend) && (raw.trend.dir === 'up' || raw.trend.dir === 'down') ? { dir: raw.trend.dir as 'up' | 'down', at: amount(raw.trend.at) } : null;
  const w = raw.lastWeek;
  const lastWeek: WeekSummary | null = isRec(w) && typeof w.weekKey === 'string'
    ? { weekKey: w.weekKey, rank: Math.max(1, whole(w.rank, 1)), field: Math.max(1, whole(w.field, ROSTER.length + 1)), points: amount(w.points), cases: whole(w.cases), delivered: w.delivered === true }
    : null;
  const r = raw.run;
  const run: RunTally | null = isRec(r) && typeof r.modeId === 'string'
    ? {
      modeId: r.modeId, startedAt: amount(r.startedAt, now), points: amount(r.points), cases: whole(r.cases), best: whole(r.best),
      passed: [...new Set((Array.isArray(r.passed) ? r.passed : []).filter(isRival))], rankBefore: whole(r.rankBefore),
    }
    : null;
  const joined = amount(raw.joinedAt, now);
  return {
    weekKey: typeof raw.weekKey === 'string' && Number.isFinite(isoWeekStart(raw.weekKey)) ? raw.weekKey : init.weekKey,
    joinedAt: joined > 0 ? joined : now,
    // The field strength stays inside the range nextScale() can ever produce.
    scale: Math.min(2.2, Math.max(0.45, amount(raw.scale, init.scale))),
    points: amount(raw.points),
    cases: whole(raw.cases),
    correct: whole(raw.correct),
    // A sparkline point is a moment in time (a positive clock reading) and a score.
    log: (Array.isArray(raw.log) ? raw.log : []).flatMap((e) => (isRec(e) && typeof e.t === 'number' && Number.isFinite(e.t) && e.t > 0 ? [{ t: e.t, p: amount(e.p) }] : [])),
    day: text(raw.day, init.day),
    dayCases: whole(raw.dayCases),
    h2h,
    lastRank: whole(raw.lastRank),
    trend,
    lastNudgeAt: amount(raw.lastNudgeAt),
    last: cleanComparison(raw.last),
    lastWeek,
    bestRank: typeof raw.bestRank === 'number' && Number.isFinite(raw.bestRank) && raw.bestRank >= 1 ? Math.floor(raw.bestRank) : null,
    weeksPlayed: whole(raw.weeksPlayed),
    achievements: [...new Set(strings(raw.achievements))],
    run,
  };
}

/**
 * League points for one case — learning quality only:
 * overall score ratio, plus bonuses for the right diagnosis, the right urgency,
 * a complete essential work-up and a perfect case. Time spent never adds points.
 */
export function basePoints(s: ScoreBreakdown): number {
  const ratio = s.max > 0 ? Math.max(0, Math.min(1, s.total / s.max)) : 0;
  let p = Math.round(100 * ratio);
  if (s.diagnosisCorrect) p += 20;
  if (s.urgencyCorrect) p += 10;
  if (s.essentialMissed.length === 0) p += 10;
  if (s.perfect) p += 20;
  return p;
}

/** Points after the gentle daily taper (index = patients already completed today). */
export function casePoints(s: ScoreBreakdown, casesToday: number): number {
  const base = basePoints(s);
  return casesToday < DAILY_FULL_CREDIT ? base : Math.round(base * LATE_CREDIT);
}

export interface Standing {
  id: EntrantId;
  points: number;
  rank: number;
  rival?: Rival;
}

/** Board at time `now`. Ties go to the player (kindness over pedantry). */
export function standings(state: RivalsState, now: number, roster: readonly Rival[] = ROSTER): Standing[] {
  const rows: Standing[] = roster.map((r) => ({ id: r.id, points: boardPointsAt(r, now, state.scale, state.joinedAt), rank: 0, rival: r }));
  rows.push({ id: PLAYER_ID, points: state.points, rank: 0 });
  rows.sort((a, b) => b.points - a.points || (a.id === PLAYER_ID ? -1 : b.id === PLAYER_ID ? 1 : 0));
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

export function playerRank(rows: Standing[]): number {
  return rows.find((r) => r.id === PLAYER_ID)?.rank ?? rows.length;
}

/** The entrant directly above the player (undefined when the player leads). */
export function nextAbove(rows: Standing[]): Standing | undefined {
  const i = rows.findIndex((r) => r.id === PLAYER_ID);
  return i > 0 ? rows[i - 1] : undefined;
}

/** Rivals that were ahead before and are now behind the player. */
export function overtaken(before: Standing[], after: Standing[]): Rival[] {
  const pb = before.find((r) => r.id === PLAYER_ID)!;
  const pa = after.find((r) => r.id === PLAYER_ID)!;
  const out: Rival[] = [];
  for (const row of before) {
    if (!row.rival || row.rank >= pb.rank) continue;
    const now = after.find((r) => r.id === row.id)!;
    if (now.rank > pa.rank) out.push(row.rival);
  }
  return out.sort((a, b) => b.weeklyTarget - a.weeklyTarget);
}

/** Next week's field strength: follows the player's level, smoothly and within bounds. */
export function nextScale(prev: RivalsState): number {
  if (prev.cases === 0) return Math.max(0.45, prev.scale * 0.85);
  const target = Math.min(2.2, Math.max(0.45, prev.points / 2300));
  return Math.round((prev.scale * 0.5 + target * 0.5) * 1000) / 1000;
}

/** Division name for the current field strength. */
export function divisionName(scale: number): string {
  if (scale < 0.75) return 'Spark Division';
  if (scale < 1.05) return 'Prism Division';
  return 'Aurora Division';
}

/** 0 = Lantern, 1 = Prism, 2 = Aurora (for per-edition names). */
export function divisionIndex(scale: number): 0 | 1 | 2 {
  return scale < 0.75 ? 0 : scale < 1.05 ? 1 : 2;
}

/**
 * Close the old week if the calendar moved FORWARD into a later week. Returns the same object
 * when nothing changed. A clock that moves backwards (timezone change, corrected clock) never
 * wipes or re-archives a week. The final board is taken at the old week's end.
 */
export function rollWeek(state: RivalsState, now: number, roster: readonly Rival[] = ROSTER): RivalsState {
  if (weekStart(now) <= isoWeekStart(state.weekKey)) return state;
  const wk = weekKey(now);
  let lastWeek: WeekSummary | null = null;
  let bestRank = state.bestRank;
  let weeksPlayed = state.weeksPlayed;
  if (state.cases > 0) {
    const endT = weekEnd(isoWeekStart(state.weekKey)) - 1;
    const rows = standings(state, endT, roster);
    const rank = playerRank(rows);
    lastWeek = { weekKey: state.weekKey, rank, field: rows.length, points: state.points, cases: state.cases, delivered: false };
    bestRank = bestRank === null ? rank : Math.min(bestRank, rank);
    weeksPlayed += 1;
  }
  return {
    ...state,
    weekKey: wk,
    scale: nextScale(state),
    points: 0,
    cases: 0,
    correct: 0,
    log: [],
    day: dayKey(now),
    dayCases: 0,
    h2h: {},
    lastRank: 0,
    trend: null,
    last: state.last,
    lastWeek: lastWeek ?? state.lastWeek,
    bestRank,
    weeksPlayed,
  };
}

/** Coins for the closing board (small, learning-driven since points are). Zero for very light weeks. */
export function weekReward(w: WeekSummary): number {
  if (w.cases < 3) return 0;
  if (w.rank === 1) return 150;
  if (w.rank <= 3) return 80;
  return 40;
}

/** Apply a finished case. Pure: returns the new state plus what changed. */
export function applyCase(
  state: RivalsState,
  now: number,
  caseId: string,
  score: ScoreBreakdown,
  rivals: RivalCaseResult[],
  roster: readonly Rival[] = ROSTER,
  modeId?: string,
): { state: RivalsState; points: number; before: Standing[]; after: Standing[]; passed: Rival[]; bestOnCase: boolean } {
  let s = rollWeek(state, now, roster);
  const today = dayKey(now);
  const casesToday = s.day === today ? s.dayCases : 0;
  const before = standings(s, now, roster);
  const pts = casePoints(score, casesToday);

  const h2h = { ...s.h2h };
  for (const r of rivals) {
    const cur = h2h[r.rivalId] ?? { w: 0, l: 0 };
    if (score.total > r.total) h2h[r.rivalId] = { ...cur, w: cur.w + 1 };
    else if (score.total < r.total) h2h[r.rivalId] = { ...cur, l: cur.l + 1 };
  }

  s = {
    ...s,
    points: s.points + pts,
    cases: s.cases + 1,
    correct: s.correct + (score.diagnosisCorrect ? 1 : 0),
    log: [...s.log, { t: now, p: s.points + pts }].slice(-200),
    day: today,
    dayCases: casesToday + 1,
    h2h,
    last: {
      caseId,
      at: now,
      player: {
        total: score.total,
        max: score.max,
        grade: score.grade,
        // Decision time, like the colleagues' (time inside hand-played instruments is not counted).
        timeSec: score.decisionSec ?? score.elapsedSec,
        diagnosisCorrect: score.diagnosisCorrect,
        chosenDiagnosisId: score.chosenDiagnosisId,
      },
      points: pts,
      rivals,
    },
  };
  const after = standings(s, now, roster);
  const passed = overtaken(before, after);
  const rank = playerRank(after);
  const bestOnCase = rivals.length > 0 && score.diagnosisCorrect && rivals.every((r) => score.total > r.total);
  let run = s.run;
  if (run && modeId && run.modeId === modeId) {
    const ids = passed.map((r) => r.id);
    run = {
      ...run,
      points: run.points + pts,
      cases: run.cases + 1,
      best: run.best + (bestOnCase ? 1 : 0),
      passed: [...run.passed.filter((id) => !ids.includes(id)), ...ids],
    };
  }
  s = {
    ...s,
    lastRank: rank,
    trend: passed.length ? { dir: 'up', at: now } : s.trend,
    run,
  };
  return { state: s, points: pts, before, after, passed, bestOnCase };
}

/** A shift/run begins: start a fresh tally (the board itself carries on). */
export function startRun(state: RivalsState, now: number, modeId: string, roster: readonly Rival[] = ROSTER): RivalsState {
  const s = rollWeek(state, now, roster);
  return { ...s, run: { modeId, startedAt: now, points: 0, cases: 0, best: 0, passed: [], rankBefore: s.cases ? playerRank(standings(s, now, roster)) : 0 } };
}

/**
 * Has a colleague moved ahead since the player last looked? Returns who (for a gentle nudge),
 * at most once per `cooldownMs`, and only once the player has joined the week's race.
 */
export function checkSlipped(
  state: RivalsState,
  now: number,
  cooldownMs = 4 * 3_600_000,
  roster: readonly Rival[] = ROSTER,
): { state: RivalsState; passedBy?: Standing; gap?: number } {
  if (state.cases === 0) return { state };
  const rows = standings(state, now, roster);
  const rank = playerRank(rows);
  if (state.lastRank === 0 || rank <= state.lastRank) {
    return rank === state.lastRank ? { state } : { state: { ...state, lastRank: rank } };
  }
  const next = { ...state, lastRank: rank, trend: { dir: 'down' as const, at: now } };
  if (now - state.lastNudgeAt < cooldownMs) return { state: next };
  const above = nextAbove(rows);
  return {
    state: { ...next, lastNudgeAt: now },
    passedBy: above,
    gap: above ? above.points - state.points : undefined,
  };
}

export interface BoardSeries {
  id: EntrantId;
  color: string;
  points: { t: number; p: number }[];
}

/** Everyone's points through the week so far (player's line steps up at each finished case). */
export function boardSeries(state: RivalsState, now: number, roster: readonly Rival[] = ROSTER, samples = 42): BoardSeries[] {
  const times = sampleTimes(now, samples);
  const out: BoardSeries[] = roster.map((r) => ({
    id: r.id,
    color: r.color,
    points: times.map((t) => ({ t, p: boardPointsAt(r, t, state.scale, state.joinedAt) })),
  }));
  const you: { t: number; p: number }[] = [{ t: weekStart(now), p: 0 }];
  for (const e of state.log) if (e.t <= now) you.push({ t: e.t, p: e.p });
  you.push({ t: now, p: state.points });
  out.push({ id: PLAYER_ID, color: '#2257f0', points: you });
  return out;
}
