import { useEffect, useRef, useState } from 'preact/hooks';
import type { ClinicalCase, GameServices, MiniGameModule, MiniGameResult } from '@core';
import { pickStrings, TEST_CATALOG, unitsOf } from '@core';
import { Button, Icon, Modal, isIconName, type RecordingContext } from '@ui-kit';
import { S } from './strings';
import { testName } from './logic';

/** True when an error's stack or source file points into a mini-game plugin. */
export function isMiniGameError(stack?: string, file?: string): boolean {
  return /\/minigames\//.test(`${stack ?? ''} ${file ?? ''}`);
}

export interface TestStageProps {
  services: GameServices;
  kase: ClinicalCase;
  /** The instrument being used; null = closed */
  mg: MiniGameModule | null;
  reduced: boolean;
  techOk: boolean;
  onResult: (result: MiniGameResult, stageEl: HTMLElement | null) => void;
  onTech: (mg: MiniGameModule) => void;
  onClose: () => void;
  /** The mounted game opened / closed its how-to overlay (the exam room holds the case clock meanwhile). */
  onTutorial?: (open: boolean) => void;
  /**
   * The emergency countdown of a timed case (text from the exam room's one clock). It stands still
   * while the player is hands-on in here, and says so: a frozen number alone would look broken.
   */
  clock?: { text: string; paused: 'examining' | 'held' | null };
}

/**
 * Hosts one mini-game in a large modal stage. Owns the mount / cleanup lifecycle:
 * `done` is honoured once, cleanup always runs, and a game that throws in mount()
 * never takes the scene down — the player can skip or ask the technician.
 *
 * A result is safe from the first Record: a game built on ui-kit's guidance hands its result over
 * through `onRecord` the moment the player records, and shows its review afterwards. The stage keeps
 * that result and delivers it however the review ends: its Done button (`done`), the close button,
 * Escape, the backdrop or system Back. Nothing after Record can lose it, and it is delivered once.
 */
export function TestStage({ services, kase, mg, reduced, techOk, onResult, onTech, onClose, onTutorial, clock }: TestStageProps) {
  // The modal mounts its body a beat after `open` flips, so track the host element in state.
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ onResult, onTutorial });
  latest.current = { onResult, onTutorial };
  /** Hands over a result that was recorded but whose review is still open; set while a game is mounted. */
  const deliverRecorded = useRef<() => boolean>(() => false);
  /** False once the whole exam room is going away: then the result is written without the flourish. */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // Keep the last instrument around so the title doesn't vanish during the exit animation.
  const last = useRef<MiniGameModule | null>(null);
  if (mg) last.current = mg;
  const shown = mg ?? last.current;

  useEffect(() => {
    if (!mg || !el) return;
    setFailed(false);
    let alive = true;
    let finished = false;
    let recorded: MiniGameResult | null = null;
    let cleanup: (() => void) | undefined;
    const deliver = (result: MiniGameResult) => {
      if (finished) return;
      finished = true;
      const withId = { ...result, testId: result.testId ?? mg.id };
      if (mounted.current) latest.current.onResult(withId, el.closest<HTMLElement>('.lm-modal__panel'));
      else {
        // The exam room itself is closing with a recorded review still open: keep the result.
        try { services.session.recordTest(withId); } catch (err) { console.error('[exam] recordTest on leave', err); }
      }
    };
    deliverRecorded.current = () => {
      if (!recorded || finished) return false;
      deliver(recorded);
      return true;
    };
    // Mount on the next task, never inside Preact's render/effect flush: Preact may flush pending
    // effects at the start of a re-render, and a game that calls render() synchronously there would
    // corrupt the outer component's hook state ("Hook can only be invoked from render methods").
    const start = () => {
    if (!alive) return;
    try {
      const ctx: RecordingContext = {
          testId: mg.id,
          patient: kase.patient,
          findings: kase.findings,
          mode: 'case',
          difficulty: (kase.difficulty - 1) / 4,
          rng: services.rng.fork(kase.id + mg.id),
          audio: services.audio,
          fx: services.fx,
          reducedMotion: reduced,
          locale: services.locale,
          units: unitsOf(services.settings.get()),
          onTutorial: (open) => {
            if (alive) latest.current.onTutorial?.(!!open);
          },
          // First Record: the result is final and kept from here on (see the note on this component).
          onRecord: (result) => {
            if (alive && !finished && !recorded && result) recorded = result;
          },
      };
      cleanup = mg.mount(el, ctx, (result) => {
        if (finished || !alive) return;
        const final = recorded ?? result;
        if (final) deliver(final);
      });
    } catch (err) {
      console.error(`[exam] ${mg.id} failed to start`, err);
      setFailed(true);
    }
    };
    const timer = setTimeout(start, 0);
    // A game that throws later (timers, async work) must not leave the player stuck on a dead stage.
    const fromGame = isMiniGameError;
    const onError = (e: ErrorEvent) => {
      if (alive && !finished && fromGame(e.error?.stack, e.filename)) setFailed(true);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (alive && !finished && fromGame((e.reason as Error | undefined)?.stack)) setFailed(true);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      // Closed with a recorded review still open (any way other than its Done button): chart it now.
      deliverRecorded.current();
      deliverRecorded.current = () => false;
      alive = false;
      // A game torn down with its how-to overlay still open must not leave the clock held.
      latest.current.onTutorial?.(false);
      try {
        cleanup?.();
      } catch (err) {
        console.error(`[exam] ${mg.id} cleanup threw`, err);
      }
      el.replaceChildren();
    };
  }, [mg, el]);

  const info = shown ? TEST_CATALOG[shown.id] : undefined;
  const t = pickStrings(S, services.locale);
  return (
    <Modal
      open={!!mg}
      onClose={() => { if (!deliverRecorded.current()) onClose(); }}
      size="stage"
      flush
      icon={shown && isIconName(shown.id) ? shown.id : undefined}
      eyebrow={
        clock ? (
          <span class="exm-stage-eyebrow">
            <span>{t.stageExamining(info?.minutes)}</span>
            <span
              class={`exm-stage-clock${clock.paused ? ' is-paused' : ''}`}
              role="timer"
              aria-label={t.timeLeftLabel(clock.paused)}
              data-testid="exm-stage-clock"
              data-paused={clock.paused ?? undefined}
            >
              <Icon name={clock.paused ? 'pause' : 'alert'} size={13} />
              <b class="lm-num">{clock.text}</b>
              {clock.paused && <span class="exm-stage-clock__why">{t.clockPaused(clock.paused)}</span>}
            </span>
          </span>
        ) : (
          t.stageExamining(info?.minutes)
        )
      }
      title={kase.patient.name}
      ariaLabel={shown ? t.stageAria(testName(shown.id, shown, services.locale), kase.patient.name) : t.stageInstrument}
      class="exm-stage-modal"
    >
      <div class="exm-stage-host-wrap">
        <div ref={setEl} class="exm-stage-host" dir="ltr" data-testid="exm-stage-host" />
        {failed && mg && (
          <div class="exm-stage-failed" role="alert">
            <Icon name="warning" size={34} />
            <h3>{t.stageFailedTitle}</h3>
            <p>{t.stageFailedBody(techOk)}</p>
            <div class="exm-stage-failed__actions">
              {techOk && (
                <Button variant="primary" icon="user" onClick={() => onTech(mg)}>
                  {t.techFull}
                </Button>
              )}
              <Button variant="glass" onClick={onClose}>{t.stageSkip}</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
