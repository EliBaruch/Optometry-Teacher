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
  /**
   * Real ms during which the case clock was HELD (tab hidden, a first-time instrument tutorial on
   * screen, the player away from the exam room, the page closed). Held time is not part of the case
   * at all: it counts neither toward `elapsedSec` nor toward stage time (so neither toward Speed nor
   * toward the emergency countdown).
   */
  pausedMs?: number;
  /** Clock time at which the current hold began; undefined while the clock is running. */
  pausedAt?: number;
  /** Diagnoses the player has pinned as suspects, in their order (working notes; never scored). */
  suspects?: string[];
  /** Ids of the hints already given in this case, in order. */
  hintIds?: string[];
  timeLimitSec?: number;
  submitted?: { diagnosisId: DiagnosisId; urgency: Urgency; score: ScoreBreakdown; confidence?: Confidence };
  /** Every 'reward:granted' emitted while this case is active (incl. synchronously on completion). */
  rewards: RewardGrant[];
  failed?: 'timeout' | 'abandoned';
}

/**
 * Why the case clock is held. The clock runs only while no hold is active:
 *  - 'hidden'   the tab / app is in the background;
 *  - 'tutorial' a mini-game's how-to overlay is open (a first lesson never eats an emergency countdown);
 *  - 'away'     the exam room is not on screen (a shift restored after a reload, before the player is back in).
 */
export type ClockHold = 'hidden' | 'tutorial' | 'away';

/**
 * DESIGN SWITCH for the emergency countdown. true: the countdown is a DECISION clock, like Speed: it
 * runs while the player talks to the patient, reads the chart, chooses and stands at the diagnosis
 * board, and stands still while they are hands-on inside an instrument (so the essential tests of an
 * emergency can be done by hand). false: it runs on the whole case clock again, instruments included.
 * Read only in this file (`countdownUsedSec` and the `paused` state of `countdown()`).
 */
export const COUNTDOWN_PAUSES_IN_INSTRUMENTS = true;

/**
 * Seconds of an emergency countdown that have been used, from the case clock and the time inside
 * hand-played instruments. THE definition of the countdown: the timeout, every clock on screen,
 * the heartbeat and the "called in" time all come from it.
 */
export function countdownUsedSec(elapsedSec: number, stageSec = 0): number {
  const elapsed = Math.max(0, elapsedSec);
  return COUNTDOWN_PAUSES_IN_INSTRUMENTS ? Math.max(0, elapsed - Math.max(0, stageSec)) : elapsed;
}

/** One reading of the emergency countdown (see CaseSessionController.countdown). */
export interface CountdownReading {
  limitSec: number;
  /** Seconds used so far (see countdownUsedSec). */
  usedSec: number;
  /** Seconds left; never negative. The exam room times the case out when this reaches 0. */
  remainingSec: number;
  /**
   * Why the countdown is standing still right now, or null while it runs:
   *  - 'examining' the player is hands-on inside an instrument;
   *  - 'held'      the whole case clock is held (see ClockHold).
   */
  paused: 'examining' | 'held' | null;
}

export interface CaseSessionController {
  state: ReadSignal<CaseSession | null>;
  start(kase: ClinicalCase, modeId: string, timeLimitSec?: number): void;
  ask(questionId: string): void;
  recordTest(result: MiniGameResult): void;
  /** `hintId` (optional) is remembered so a restored case never repeats a hint. */
  useHint(hintId?: string): void;
  /** Remember the player's pinned suspects with the case (so they survive a reload). */
  setSuspects(ids: readonly string[]): void;
  /** confidence: the player's self-rated certainty (metacognition; confident-but-wrong is flagged for review) */
  submit(diagnosisId: DiagnosisId, urgency: Urgency, confidence?: Confidence): ScoreBreakdown;
  fail(reason: 'timeout' | 'abandoned'): void;
  /**
   * Seconds the case clock has run: real time since the case started, minus every hold (see ClockHold).
   * Less stage time it is the decision time, which Speed and the emergency countdown run on.
   */
  elapsedSec(): number;
  /** Decision time: the case clock minus the time inside hand-played instruments. Speed is graded on it. */
  decisionSec(): number;
  /**
   * The emergency countdown of the case on the chair, or null when it has none. The ONE source for
   * every countdown the player sees or hears (exam bar, diagnosis board, Code Red widget, heartbeat)
   * and for the timeout itself: nothing else may work time left out from `startedAt`.
   */
  countdown(): CountdownReading | null;
  /** Hold the case clock for `reason` (idempotent per reason). Safe to call with no case on the chair. */
  hold(reason: ClockHold): void;
  /** Release one hold; the clock runs again once none is left. */
  release(reason: ClockHold): void;
  /** True while any hold is active. */
  held(): boolean;
  /**
   * Put a saved case back on the chair after a reload. The clock is held ('away') from the moment it
   * was last seen running, so time away never counts; nothing is emitted until the player is back in
   * the exam room (the first release of 'away' re-announces the case as 'case:started' with
   * `resumed: true`, so per-case trackers can re-arm without counting it twice).
   */
  restore(saved: CaseSession, lastSeenAt?: number): void;
  /** True for a restored case that the player has not yet resumed. */
  awaitingResume(): boolean;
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
  /** Active holds. 'hidden' outlives a case (the tab is still hidden); the others belong to one case. */
  const holds = new Set<ClockHold>();
  /** A restored case waits here until the player is back in the exam room. */
  let rearm = false;
  const live = (s: CaseSession | null): s is CaseSession => !!s && !s.submitted && !s.failed;
  /** The moment the clocks read: frozen at the start of a hold. */
  const clockNow = (s: CaseSession) => s.pausedAt ?? now();
  bus.on('reward:granted', (r) => {
    const s = state.get();
    // A restored case that is still waiting for the player does not collect rewards earned elsewhere
    // (a gift opened on the hub is not part of this patient's results).
    if (!s || (rearm && live(s))) return;
    state.set({ ...s, rewards: [...s.rewards, r] });
  });
  const ctl: CaseSessionController = {
    state,
    start(kase, modeId, timeLimitSec) {
      const limit = timeLimitSec ?? kase.emergency?.timeLimitSec;
      holds.delete('tutorial');
      holds.delete('away');
      rearm = false;
      const at = now();
      state.set({
        caseId: kase.id, modeId, startedAt: at, askedQuestions: [], testsDone: {}, chart: [],
        hintsUsed: 0, clinicMinutes: 0, stageMs: 0, pausedMs: 0, pausedAt: holds.size ? at : undefined,
        suspects: [], hintIds: [], timeLimitSec: limit, rewards: [],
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
    useHint(hintId) {
      const s = need();
      state.set({ ...s, hintsUsed: s.hintsUsed + 1, hintIds: hintId ? [...(s.hintIds ?? []), hintId] : s.hintIds });
    },
    setSuspects(ids) {
      const s = state.get();
      if (!s) return;
      const next = [...ids];
      const cur = s.suspects ?? [];
      if (cur.length === next.length && cur.every((id, i) => id === next[i])) return;
      state.set({ ...s, suspects: next });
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
      return s ? Math.max(0, (clockNow(s) - s.startedAt - (s.pausedMs ?? 0)) / 1000) : 0;
    },
    decisionSec: () => Math.max(0, ctl.elapsedSec() - ctl.stageSec()),
    countdown() {
      const s = state.get();
      if (!s || !s.timeLimitSec || s.timeLimitSec <= 0) return null;
      const limitSec = s.timeLimitSec;
      const usedSec = Math.min(limitSec, countdownUsedSec(ctl.elapsedSec(), ctl.stageSec()));
      const examining = COUNTDOWN_PAUSES_IN_INSTRUMENTS && s.stageOpenedAt !== undefined;
      const paused = !live(s) ? null : examining ? 'examining' : s.pausedAt !== undefined ? 'held' : null;
      return { limitSec, usedSec, remainingSec: Math.max(0, limitSec - usedSec), paused };
    },
    hold(reason) {
      holds.add(reason);
      const s = state.get();
      if (live(s) && s.pausedAt === undefined) state.set({ ...s, pausedAt: now() });
    },
    release(reason) {
      holds.delete(reason);
      const s = state.get();
      if (!live(s)) return;
      if (!holds.size && s.pausedAt !== undefined) {
        const gap = Math.max(0, now() - s.pausedAt);
        state.set({
          ...s,
          pausedMs: (s.pausedMs ?? 0) + gap,
          pausedAt: undefined,
          // A stage that was open across the hold keeps only the time it was really played.
          stageOpenedAt: s.stageOpenedAt !== undefined ? s.stageOpenedAt + gap : undefined,
        });
      }
      if (reason === 'away' && rearm) {
        rearm = false;
        const cur = state.get();
        if (live(cur)) {
          bus.emit('case:started', {
            caseId: cur.caseId, modeId: cur.modeId, emergency: !!cur.timeLimitSec, timeLimitSec: cur.timeLimitSec, resumed: true,
          });
        }
      }
    },
    held: () => holds.size > 0,
    restore(saved, lastSeenAt) {
      holds.delete('tutorial');
      const done = !!saved.submitted || !!saved.failed;
      rearm = !done;
      if (done) {
        holds.delete('away');
        state.set({ ...saved, pausedAt: undefined, stageOpenedAt: undefined });
        return;
      }
      holds.add('away');
      // The clock stopped when the page was last known to be running this case (never in the future).
      const at = now();
      const seen = Math.min(at, saved.pausedAt ?? lastSeenAt ?? at);
      // A stage that was open when the page closed is closed at that moment: it is simply re-opened.
      const stageMs = (saved.stageMs ?? 0) + (saved.stageOpenedAt !== undefined ? Math.max(0, seen - saved.stageOpenedAt) : 0);
      state.set({ ...saved, stageMs, stageOpenedAt: undefined, pausedMs: saved.pausedMs ?? 0, pausedAt: Math.max(saved.startedAt, seen) });
    },
    awaitingResume: () => rearm && live(state.get()),
    beginStage() {
      const s = state.get();
      if (!s || s.submitted || s.failed || s.stageOpenedAt !== undefined) return;
      state.set({ ...s, stageOpenedAt: clockNow(s) });
    },
    endStage() {
      const s = state.get();
      if (!s || s.stageOpenedAt === undefined) return;
      state.set({ ...s, stageMs: (s.stageMs ?? 0) + Math.max(0, clockNow(s) - s.stageOpenedAt), stageOpenedAt: undefined });
    },
    stageSec() {
      const s = state.get();
      if (!s) return 0;
      const open = s.stageOpenedAt !== undefined ? Math.max(0, clockNow(s) - s.stageOpenedAt) : 0;
      return ((s.stageMs ?? 0) + open) / 1000;
    },
    clear() {
      holds.delete('tutorial');
      holds.delete('away');
      rearm = false;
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
  /**
   * Put a saved run back after a reload, exactly as it stood. Emits 'mode:resumed' (never
   * 'mode:started': nothing about the run starts over).
   */
  restore(mode: ModeModule, snapshot: RunSnapshot): void;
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
    restore(m, snapshot) {
      mode = m;
      exhausted = false;
      state.set({ ...snapshot, modeId: m.id });
      bus.emit('mode:resumed', { modeId: m.id, seen: snapshot.completed.length + snapshot.failed.length });
    },
  };
  return ctl;
}
