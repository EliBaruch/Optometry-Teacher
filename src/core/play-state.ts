import type { RunSnapshot } from './mode';
import type { GameServices } from './services';
import type { CaseSession } from './session';
import type { Signal } from './signal';

/**
 * The shift in progress, kept across a reload.
 *
 * The run (which patients were seen, score, lives) and the case on the chair (questions asked, tests,
 * chart, hints, suspects, clocks, the rewards already shown) are written to their own save slot as
 * they change and put back at boot, so a reload, or a phone that drops a backgrounded tab, never
 * costs the player a shift. Nothing is granted by a restore: rewards are paid when a case is signed
 * off, and a restored case is never signed off again. A run that has just ended is kept while its
 * report is on screen, so a reload there shows the report again.
 */

export const PLAY_SLOT = 'core:play';
export const PLAY_VERSION = 1;

export interface SavedPlay {
  /** Clock time this record was written: the last moment the page is known to have been running. */
  at: number;
  run: RunSnapshot | null;
  session: CaseSession | null;
  /**
   * Set once the patient on the chair has been reported to the run (the results screen does that
   * when it opens): the attempt it belongs to and the run as it stood just before. A reload on the
   * results screen puts the run back to `before`, so the screen reports the same patient once more
   * with the same outcome instead of counting them twice.
   */
  undo?: { key: string; before: RunSnapshot };
  /**
   * The run that has just ended, kept only while its end-of-run report is on screen (no run, no case),
   * so a reload there shows the report again instead of dropping the player on the title screen.
   */
  summary?: RunSnapshot;
}

/** Where the player should land after a restore. */
export type RestoredPlay =
  /** A patient is on the chair: back to the exam room (the clock stays held until they resume). */
  | { kind: 'exam'; caseId: string; modeId: string }
  /** The case was already signed off or timed out: back to its results. */
  | { kind: 'results'; caseId: string; modeId: string; timeout: boolean }
  /** Between patients: the run is open, the next patient has not been called yet. */
  | { kind: 'run'; modeId: string }
  /** The run had just ended and its report was on screen: back to the report (nothing is granted again). */
  | { kind: 'summary'; modeId: string; snapshot: RunSnapshot };

/** The end-of-run report scene (see flow.advanceRun). */
const SUMMARY_SCENE = 'run-summary';

/** Identity of one attempt at a case (the same string the results screen uses to report once). */
export const attemptKey = (s: Pick<CaseSession, 'caseId' | 'startedAt'>): string => `${s.caseId}@${s.startedAt}`;

export function playSlot(services: GameServices): Signal<SavedPlay | null> {
  return services.save.slot<SavedPlay | null>(PLAY_SLOT, null, { version: PLAY_VERSION });
}

const seen = (r: RunSnapshot) => r.completed.length + r.failed.length;

/**
 * Keep the save slot in step with the live run and case. Call once per services container; the
 * returned function stops tracking. Safe before any plugin is registered.
 */
export function trackPlay(services: GameServices): () => void {
  const slot = playSlot(services);
  let undo: SavedPlay['undo'];
  const write = () => {
    const run = services.run.state.get();
    const session = services.session.state.get();
    if (!run && !session) {
      undo = undefined;
      // Nothing in progress. If the end-of-run report is on screen, remember the run it reports.
      const route = services.router.current.get();
      const summary = route.id === SUMMARY_SCENE ? sanitizeRun(route.params.snapshot) : null;
      if (summary) {
        if (slot.get()?.summary?.seed !== summary.seed) slot.set({ at: services.clock.now(), run: null, session: null, summary });
      } else if (slot.get() !== null) slot.set(null);
      return;
    }
    if (undo && (!run || !session || attemptKey(session) !== undo.key)) undo = undefined;
    slot.set({ at: services.clock.now(), run, session, ...(undo ? { undo } : {}) });
  };
  // After the current call stack: every handler of the same event has run by then.
  const flushSoon = () => void Promise.resolve().then(() => services.save.flush());
  const offs = [
    services.run.state.subscribe((next, prev) => {
      const session = services.session.state.get();
      // One more patient counted for the same run = the results screen has just reported the case on the chair.
      if (prev && next && next.seed === prev.seed && seen(next) === seen(prev) + 1 && session) undo = { key: attemptKey(session), before: prev };
      write();
    }),
    services.session.state.subscribe(write),
    services.router.current.subscribe(write),
    // A case that has just been signed off (or lost) is written straight away, together with every
    // reward its systems granted in the same breath, so a crash cannot leave "paid but still open".
    services.bus.on('case:completed', flushSoon),
    services.bus.on('case:failed', flushSoon),
  ];
  return () => offs.forEach((off) => off());
}

/**
 * Put the saved run and case back (call at boot, after modes and cases are registered).
 * Returns where the player should land, or null when there was nothing to restore. A record
 * that no longer fits the game (unknown mode or case, damaged data) is dropped quietly.
 */
export function restorePlay(services: GameServices): RestoredPlay | null {
  const slot = playSlot(services);
  const saved = sanitize(slot.get());
  if (!saved) {
    if (slot.get() !== null) slot.set(null);
    return null;
  }
  const mode = saved.run ? services.registries.modes.get(saved.run.modeId) : undefined;
  let run = saved.run && mode ? saved.run : null;
  let session = saved.session && services.registries.cases.has(saved.session.caseId) ? saved.session : null;
  // A case that belonged to a run which can no longer be restored is dropped with it.
  if (saved.run && !run) session = null;
  const done = !!session && (!!session.submitted || !!session.failed);
  const hasResults = services.registries.scenes.has('results');
  if (done && !hasResults) session = null;
  if (session?.failed === 'abandoned') session = null;
  if (!run && !session) {
    // Nothing in progress, but the report of the run that had just ended was on screen: show it again.
    const summary = !saved.run && !saved.session ? saved.summary : undefined;
    if (summary && services.registries.modes.has(summary.modeId) && services.registries.scenes.has(SUMMARY_SCENE)) {
      return { kind: 'summary', modeId: summary.modeId, snapshot: summary };
    }
    slot.set(null);
    return null;
  }
  // Reload on the results screen: rewind the run to just before this patient was reported; the
  // results screen reports them again as it opens, with exactly the same outcome.
  if (run && session && done && saved.undo && saved.undo.key === attemptKey(session)) run = saved.undo.before;
  if (run && mode) services.run.restore(mode, run);
  if (session) services.session.restore(session, saved.at);
  if (session && done) return { kind: 'results', caseId: session.caseId, modeId: session.modeId, timeout: session.failed === 'timeout' };
  if (session) return { kind: 'exam', caseId: session.caseId, modeId: session.modeId };
  return { kind: 'run', modeId: run!.modeId };
}

/* ── Validation: a save slot can be hand-edited, imported from elsewhere or written by an older build ── */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function sanitizeRun(v: unknown): RunSnapshot | null {
  if (!isObj(v)) return null;
  const { modeId, completed, failed, totalScore, lives, combo, seed } = v;
  if (typeof modeId !== 'string' || typeof seed !== 'string' || !isStrings(completed) || !isStrings(failed)) return null;
  if (!isNum(totalScore) || !isNum(combo) || !(lives === null || isNum(lives))) return null;
  return { modeId, completed, failed, totalScore, lives, combo, seed };
}

function sanitizeSession(v: unknown): CaseSession | null {
  if (!isObj(v)) return null;
  const s = v as Partial<CaseSession> & Record<string, unknown>;
  if (typeof s.caseId !== 'string' || typeof s.modeId !== 'string' || !isNum(s.startedAt)) return null;
  if (!isStrings(s.askedQuestions) || !isObj(s.testsDone) || !Array.isArray(s.chart) || !Array.isArray(s.rewards)) return null;
  if (!isNum(s.hintsUsed) || !isNum(s.clinicMinutes)) return null;
  if (s.submitted !== undefined && !(isObj(s.submitted) && isObj(s.submitted.score) && isNum(s.submitted.score.total) && typeof s.submitted.diagnosisId === 'string')) return null;
  if (s.failed !== undefined && s.failed !== 'timeout' && s.failed !== 'abandoned') return null;
  if (Object.values(s.testsDone).some((r) => !isObj(r) || !Array.isArray(r.findings))) return null;
  return {
    ...(s as CaseSession),
    stageMs: isNum(s.stageMs) ? Math.max(0, s.stageMs) : 0,
    stageOpenedAt: isNum(s.stageOpenedAt) ? s.stageOpenedAt : undefined,
    pausedMs: isNum(s.pausedMs) ? Math.max(0, s.pausedMs) : 0,
    pausedAt: isNum(s.pausedAt) ? s.pausedAt : undefined,
    suspects: isStrings(s.suspects) ? s.suspects : [],
    hintIds: isStrings(s.hintIds) ? s.hintIds : [],
    timeLimitSec: isNum(s.timeLimitSec) && s.timeLimitSec > 0 ? s.timeLimitSec : undefined,
  };
}

function sanitize(v: unknown): SavedPlay | null {
  if (!isObj(v)) return null;
  const run = v.run == null ? null : sanitizeRun(v.run);
  const session = v.session == null ? null : sanitizeSession(v.session);
  // A damaged half spoils the whole record: a case without its run (or the reverse) is not the shift the player left.
  if ((v.run != null && !run) || (v.session != null && !session)) return null;
  const summary = !run && !session ? sanitizeRun(v.summary) : null;
  if (!run && !session && !summary) return null;
  const before = isObj(v.undo) && typeof v.undo.key === 'string' ? sanitizeRun(v.undo.before) : null;
  return {
    // No timestamp = no evidence the clock ever ran: the whole case is treated as held (see session.restore).
    at: isNum(v.at) ? v.at : 0,
    run,
    session,
    ...(before ? { undo: { key: (v.undo as { key: string }).key, before } } : {}),
    ...(summary ? { summary } : {}),
  };
}
