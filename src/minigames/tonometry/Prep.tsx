/** Preparation: instil anaesthetic, then load fluorescein (hold the strip to the lid). */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Eye, PatientFindings } from '@core';
import { Button, GuideWhy, Icon, guideTarget } from '@ui-kit';
import { EyeCanvas, eyeStateFromFindings } from '@render';
import { DYE_BAND, dyeState } from './optics';
import { useT } from './locale';

/**
 * Holding the fluorescein strip to the lid: press and hold the button (or hold F) and the tear film
 * takes up dye until it is let go. Runs only while `active` (the prep step is on screen).
 */
export function useStripHold(p: { numbed: boolean; dye: number; onDye: (v: number) => void; active: boolean }) {
  const [holding, setHolding] = useState(false);
  const hold = useRef(false);
  const live = useRef(p);
  live.current = p;
  useEffect(() => {
    if (!p.active) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (hold.current && live.current.numbed) live.current.onDye(Math.min(1, live.current.dye + dt * 0.5));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const stop = () => { hold.current = false; setHolding(false); };
    const kd = (e: KeyboardEvent) => { if ((e.key === 'f' || e.key === 'F') && live.current.numbed) { hold.current = true; setHolding(true); } };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    window.addEventListener('keyup', stop);
    window.addEventListener('keydown', kd);
    return () => {
      cancelAnimationFrame(raf);
      stop();
      window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop); window.removeEventListener('keyup', stop); window.removeEventListener('keydown', kd);
    };
  }, [p.active]);
  const start = () => {
    if (!live.current.numbed) return;
    hold.current = true;
    setHolding(true);
  };
  return { holding, start };
}

/** The instrument view of the prep step: the eye, the drop and the strip (clinical space, never mirrored). */
export function PrepView({ findings, eye, dye, reduced, drop, holding }: { findings: PatientFindings; eye: Eye; dye: number; reduced: boolean; drop: boolean; holding: boolean }) {
  const state = eyeStateFromFindings(findings, eye, { lighting: dye > 0.02 ? 'cobalt' : 'room' });
  return (
    <div class="tn-prepview" dir="ltr">
      <div class="tn-prep__eye" aria-hidden="true">
        <EyeCanvas state={state} width={520} height={360} reducedMotion={reduced} blink />
        <div class="tn-prep__lake" style={{ opacity: Math.min(1, dye * 1.3) }} />
        {drop && <span class="tn-prep__drop" />}
        {holding && <span class="tn-prep__strip" />}
        <span class="tn-scope__eye">{eye}</span>
      </div>
    </div>
  );
}

export interface PrepStepsProps {
  numbed: boolean;
  dye: number;
  onHold: () => void;
  onBlot: () => void;
}

/** The prep controls. The drop itself and "Cobalt light on" are the shell's pinned actions. */
export function PrepSteps(p: PrepStepsProps) {
  const t = useT();
  const WORD = { thin: t.wordThin, good: t.wordGood, thick: t.wordThick } as const;
  const st = dyeState(p.dye);
  return (
    <div class="tn-prep__steps">
      <div class={`tn-step ${p.numbed ? 'is-done' : 'is-now'}`} {...guideTarget('numb')}>
        <span class="tn-step__n">{p.numbed ? <Icon name="check" /> : '1'}</span>
        <div>
          <h4>{t.numbTitle}</h4>
          <p class={p.numbed ? undefined : 'tn-step__more'}>{p.numbed ? t.instilled : t.numbBody}</p>
        </div>
      </div>
      <div class={`tn-step ${!p.numbed ? 'is-locked' : p.dye > 0.15 ? 'is-done' : 'is-now'}`} {...guideTarget('dye')}>
        <span class="tn-step__n">2</span>
        <div>
          <h4>{t.stripTitle}</h4>
          <p class="tn-step__more">{t.stripBody}</p>
          <div class="tn-gauge" dir="ltr" role="meter" aria-label={t.dyeMeter} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.dye * 100)}>
            <span class="tn-gauge__band" style={{ left: `${DYE_BAND.lo * 100}%`, width: `${(DYE_BAND.hi - DYE_BAND.lo) * 100}%` }} />
            <span class="tn-gauge__fill" style={{ width: `${p.dye * 100}%` }} />
          </div>
          <p class={`tn-gauge__word is-${st}`}>{p.dye < 0.02 ? t.noDye : WORD[st]}</p>
          <div class="tn-step__btns">
            <Button
              variant="glass" size="sm" sfx={false} class="tn-strip"
              aria-disabled={p.numbed ? undefined : 'true'} aria-describedby={p.numbed ? undefined : 'tn-strip-why'}
              onPointerDown={(e) => { p.onHold(); (e.currentTarget as HTMLElement).focus(); }}
              onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { p.onHold(); e.preventDefault(); } }}
            >
              <Icon name="fluorescein" /> {t.holdStrip}
            </Button>
            {p.dye > 0.5 && <Button variant="ghost" size="sm" sfx={false} onClick={p.onBlot}>{t.blotExcess}</Button>}
          </div>
          {!p.numbed && <GuideWhy id="tn-strip-why">{t.needNumb}</GuideWhy>}
        </div>
      </div>
    </div>
  );
}
