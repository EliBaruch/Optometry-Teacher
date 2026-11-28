import type { GameServices } from './services';

/**
 * Shared run flow used by several scenes (hub, results, run summary) so they
 * never import each other:  hub → beginRun → exam → results → advanceRun → … → run-summary
 */

/** Start a run of the given mode and send the first patient to the exam room. Returns false if locked/empty. */
export function beginRun(services: GameServices, modeId: string): boolean {
  const mode = services.registries.modes.get(modeId);
  if (!mode) return false;
  if (mode.locked?.(services)) return false;
  closeOpenRun(services);
  services.run.start(mode, `${modeId}:${services.clock.now()}`);
  return advanceRun(services);
}

/**
 * One run at a time. A run still open when another is started (the player went back to the hub
 * mid-shift and picked a different session) is closed first, exactly as if they had left the exam
 * room: the patient on the chair is abandoned and 'mode:ended' is emitted for the old run.
 */
function closeOpenRun(services: GameServices): void {
  if (!services.run.state.get()) return;
  const s = services.session.state.get();
  if (s && !s.submitted && !s.failed) {
    try {
      services.session.fail('abandoned');
    } catch (err) {
      console.error('[flow] could not close the open case', err);
    }
  }
  services.run.end();
  services.session.clear();
}

/** Scenes a run moves through. Moving between them replaces the route: Back never returns into a finished patient. */
const RUN_SCENES: readonly string[] = ['exam', 'results'];

/** Go to a run scene: from another run scene it takes its place in the history, from anywhere else it is pushed. */
function enterRunScene(services: GameServices, id: string, params: Record<string, unknown>): void {
  if (RUN_SCENES.includes(services.router.current.get().id)) services.router.replace(id, params);
  else services.router.go(id, params);
}

/**
 * Move to the next patient of the current run, or to the run summary when the
 * run is over. Returns true if a new patient was started.
 */
export function advanceRun(services: GameServices): boolean {
  const mode = services.run.mode();
  if (!mode) {
    services.router.go('hub');
    return false;
  }
  const kase = services.run.next();
  if (!kase) {
    const snapshot = services.run.end();
    services.session.clear();
    enterRunScene(services, 'run-summary', { modeId: snapshot?.modeId ?? mode.id, snapshot });
    return false;
  }
  services.session.clear();
  services.bus.emit('patient:arriving', { caseId: kase.id, modeId: mode.id });
  services.session.start(kase, mode.id, kase.emergency?.timeLimitSec ?? mode.rules.timeLimitSec);
  enterRunScene(services, 'exam', { caseId: kase.id, modeId: mode.id });
  return true;
}

/**
 * Mode id of a case played on its own, outside any run (Codex "practise", deep links).
 * Run-only momentum (combos, fee momentum) must not build from it: nothing ever resets it there.
 */
export const SINGLE_MODE = 'single';

/** Play a single specific case outside any run (codex "replay", deep links). */
export function playSingleCase(services: GameServices, caseId: string): boolean {
  const kase = services.registries.cases.get(caseId);
  if (!kase) return false;
  services.session.clear();
  services.session.start(kase, SINGLE_MODE, kase.emergency?.timeLimitSec);
  enterRunScene(services, 'exam', { caseId: kase.id, modeId: SINGLE_MODE });
  return true;
}

/** Abandon the current run and return to the hub. */
export function abandonRun(services: GameServices): void {
  services.run.end();
  services.session.clear();
  services.router.go('hub');
}
