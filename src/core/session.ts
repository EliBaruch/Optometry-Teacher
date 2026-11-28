import type { ClinicalCase, DiagnosisId, Urgency } from './case';
import type { EventBus, RewardGrant } from './events';
import type { MiniGameResult, RevealedFinding, TestId } from './minigame';
import type { ModeModule, RunSnapshot } from './mode';
import type { Registry } from './registry';
import { scoreCase, type ScoreBreakdown } from './scoring';
import { signal, type ReadSignal } from './signal';
import { TEST_CATALOG } from './tests';

/** Live state of the case currently on the exam chair. */
export type Confidence = 'guessing' | 'fairly-sure' | 'certain';

export interface CaseSession {
  caseId: string;
  modeId: string;
  startedAt: number;
  askedQuestions: string[];
  testsDone: Partial<Record<TestId, MiniGameResult>>;
  chart: RevealedFinding[];
  hintsUsed: number;
  /** In-game clinic minutes consumed */
  clinicMinutes: number;
  /** Real ms spent inside manually played test stages so far (closed stages only). Excluded from Speed. */
  stageMs: number;
  /** Clock time at which the currently open test stage was opened; undefined while no stage is open. */
  stageOpenedAt?: number;
  timeLimitSec?: number;
  submitted?: { diagnosisId: DiagnosisId; urgency: Urgency; score: ScoreBreakdown; confidence?: Confidence };
  /** Every 'reward:granted' emitted while this case is active (incl. synchronously on completion). */
  rewards: RewardGrant[];
  failed?: 'timeout' | 'abandoned';
}

export interface CaseSessionController {
  state: ReadSignal<CaseSession | null>;
  start(kase: ClinicalCase, modeId: string, timeLimitSec?: number): void;
  ask(questionId: string): void;
  recordTest(result: MiniGameResult): void;
  useHint(): void;
  /** confidence: the player's self-rated certainty (metacognition; confident-but-wrong is flagged for review) */
  submit(diagnosisId: DiagnosisId, urgency: Urgency, confidence?: Confidence): ScoreBreakdown;
  fail(reason: 'timeout' | 'abandoned'): void;
  /** Real seconds since the case started (drives the emergency countdown). */
  elapsedSec(): number;
  /** A manually played test stage (instrument or its tutorial) opened: its time must not count against Speed. */
  beginStage(): void;
  /** The open test stage closed (result recorded, skipped or handed to the technician). Safe to call when none is open. */
  endStage(): void;
  /** Seconds inside manually played test stages, including one that is still open. */
  stageSec(): number;
  clear(): void;
}

export function createCaseSession(
  bus: EventBus,
  cases: Registry<ClinicalCase>,
  now: () => number,
): CaseSessionController {
  const state = signal<CaseSession | null>(null);
  const need = () => {
    const s = state.get();
    if (!s) throw new Error('No active case');
    return s;
  };
  bus.on('reward:granted', (r) => {
    const s = state.get();
    if (s) state.set({ ...s, rewards: [...s.rewards, r] });
  });
  const ctl: CaseSessionController = {
    state,
    start(kase, modeId, timeLimitSec) {
      const limit = timeLimitSec ?? kase.emergency?.timeLimitSec;
      state.set({
        caseId: kase.id, modeId, startedAt: now(), askedQuestions: [], testsDone: {}, chart: [],
        hintsUsed: 0, clinicMinutes: 0, stageMs: 0, timeLimitSec: limit, rewards: [],
      });
      bus.emit('case:started', { caseId: kase.id, modeId, emergency: !!limit, timeLimitSec: limit });
    },
    ask(questionId) {
      const s = need();
      if (s.askedQuestions.includes(questionId)) return;
      const kase = cases.require(s.caseId);
      const q = kase.history.find((h) => h.id === questionId);
      state.set({ ...s, askedQuestions: [...s.askedQuestions, questionId], clinicMinutes: s.clinicMinutes + 1 });
      if (q) bus.emit('history:asked', { caseId: s.caseId, questionId, relevance: q.relevance });
    },
    recordTest(result) {
      const s = need();
      const chart = [...s.chart.filter((f) => !result.findings.some((n) => n.label === f.label && n.eye === f.eye)), ...result.findings];
      state.set({
        ...s,
        testsDone: { ...s.testsDone, [result.testId]: result },
        chart,
        clinicMinutes: s.clinicMinutes + (TEST_CATALOG[result.testId]?.minutes ?? 2),
      });
      bus.emit('test:completed', { caseId: s.caseId, result });
    },
    useHint() {
      const s = need();
      state.set({ ...s, hintsUsed: s.hintsUsed + 1 });
    },
    submit(diagnosisId, urgency, confidence) {
      ctl.endStage(); // defensive: a stage left open must not leak into decision time
      const s = need();
      const kase = cases.require(s.caseId);
      const score = scoreCase({
        kase, diagnosisId, urgency, testsDone: s.testsDone, askedQuestions: s.askedQuestions,
        elapsedSec: ctl.elapsedSec(), hintsUsed: s.hintsUsed, stageSec: ctl.stageSec(),
      });
      state.set({ ...s, submitted: { diagnosisId, urgency, score, confidence } });
      bus.emit('diagnosis:submitted', {
        caseId: s.caseId, diagnosisId, correct: score.diagnosisCorrect, urgency, urgencyCorrect: score.urgencyCorrect, confidence,
      });
      bus.emit('case:completed', { caseId: s.caseId, modeId: s.modeId, score });
      return score;
    },
    fail(reason) {
      const s = need();
      state.set({ ...s, failed: reason });
      bus.emit('case:failed', { caseId: s.caseId, modeId: s.modeId, reason });
    },
    elapsedSec() {
      const s = state.get();
      return s ? Math.max(0, (now() - s.startedAt) / 1000) : 0;
    },
    beginStage() {
      const s = state.get();
      if (!s || s.submitted || s.failed || s.stageOpenedAt !== undefined) return;
      state.set({ ...s, stageOpenedAt: now() });
    },
    endStage() {
      const s = state.get();
      if (!s || s.stageOpenedAt === undefined) return;
      state.set({ ...s, stageMs: (s.stageMs ?? 0) + Math.max(0, now() - s.stageOpenedAt), stageOpenedAt: undefined });
    },
    stageSec() {
      const s = state.get();
      if (!s) return 0;
      const open = s.stageOpenedAt !== undefined ? Math.max(0, now() - s.stageOpenedAt) : 0;
      return ((s.stageMs ?? 0) + open) / 1000;
    },
    clear() {
      state.set(null);
    },
  };
  return ctl;
}

/** Controls a multi-patient run (a clinic shift, rush mode, code red, ...). */
export interface RunController {
  state: ReadSignal<RunSnapshot | null>;
  start(mode: ModeModule, seed: string): void;
  /** Next case for the current run, or null if the run is over */
  next(): ClinicalCase | null;
  /** Report a finished case; returns updated snapshot */
  report(caseId: string, score: ScoreBreakdown | null): RunSnapshot;
  /**
   * End the run and emit 'mode:ended'. The event's `finished` is true only when the run reached its
   * natural end (every patient seen, lives spent, or the mode had no patient left to give).
   */
  end(): RunSnapshot | null;
  mode(): ModeModule | null;
}

export function createRunController(bus: EventBus, getServices: () => import('./services').GameServices): RunController {
  const state = signal<RunSnapshot | null>(null);
  let mode: ModeModule | null = null;
  /** next() found no further patient for the current run. */
  let exhausted = false;
  const over = (s: RunSnapshot): boolean => {
    if (s.lives !== null && s.lives <= 0) return true;
    const len = mode?.rules.length;
    return typeof len === 'number' && s.completed.length + s.failed.length >= len;
  };
  const ctl: RunController = {
    state,
    start(m, seed) {
      mode = m;
      exhausted = false;
      state.set({ modeId: m.id, completed: [], failed: [], totalScore: 0, lives: m.rules.lives ?? null, combo: 0, seed });
      bus.emit('mode:started', { modeId: m.id });
    },
    next() {
      const s = state.get();
      if (!s || !mode) return null;
      if (over(s)) return null;
      const kase = mode.pickNext(getServices(), s);
      if (!kase) exhausted = true;
      return kase;
    },
    report(caseId, score) {
      const s = state.get();
      if (!s) throw new Error('No active run');
      const ok = !!score?.diagnosisCorrect;
      const comboMult = ok && mode?.rules.comboMultiplier ? mode.rules.comboMultiplier(s.combo) : 1;
      const mult = (mode?.rules.scoreMultiplier ?? 1) * comboMult;
      const next: RunSnapshot = {
        ...s,
        completed: ok ? [...s.completed, caseId] : s.completed,
        failed: ok ? s.failed : [...s.failed, caseId],
        totalScore: s.totalScore + Math.round((score?.total ?? 0) * mult),
        lives: s.lives === null ? null : ok ? s.lives : s.lives - 1,
        combo: ok ? s.combo + 1 : 0,
      };
      state.set(next);
      return next;
    },
    end() {
      const s = state.get();
      if (s) {
        bus.emit('mode:ended', {
          modeId: s.modeId, casesCompleted: s.completed.length, totalScore: s.totalScore, finished: exhausted || over(s),
        });
      }
      state.set(null);
      mode = null;
      exhausted = false;
      return s;
    },
    mode: () => mode,
  };
  return ctl;
}
