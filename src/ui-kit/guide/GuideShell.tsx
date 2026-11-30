import type { ComponentChildren, JSX, Ref } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { EYES, isRtl, type Eye, type Locale, type MiniGameContext } from '@core';
import { Button } from '../components/Button';
import { Icon, type IconName } from '../icons/Icon';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { cx } from '../lib/cx';
import { GuideScroll, fitsInScroll, revealInScroll } from './GuideScroll';
import type { HowTo } from './hooks';
import { eyeComplete, groupSteps, openSteps, type Guide, type GuideEye, type GuideStep } from './model';
import { installGuideProbe } from './probe';
import { guideStrings, type GuideStrings } from './strings';
import './guide.css';

/** Text direction of guidance and control text in an edition (clinical views stay `ltr`). */
export const guideDir = (locale: Locale): 'rtl' | 'ltr' => (isRtl(locale) ? 'rtl' : 'ltr');

/**
 * Mark the control(s) a step is done with: `<div {...guideTarget(`${eye}:lens`)}>`. While that step
 * is next, the shell rings the control and scrolls it into view inside its `GuideScroll`.
 * Several ids mark a control shared by several steps.
 */
export function guideTarget(...stepIds: string[]): { 'data-guide-step': string } {
  return { 'data-guide-step': stepIds.join(' ') };
}

/** A step-advancing action (Lock, Continue, Confirm…). It lives in the pinned action bar, never in a scrolling panel. */
export interface GuideAction {
  label: string;
  onPress: () => void;
  icon?: IconName;
  /** Id of the step this action completes. The button is the azure primary while that step is next. */
  step?: string;
  /**
   * Ids of the steps that must be done before this action can go ahead. While one is open the button
   * shows as blocked with "First: <those steps>" beside it; pressing it points at the first of them
   * instead of calling `onPress`. Prefer this to `blocked`: the reason then comes from the step model.
   */
  needs?: readonly string[];
  /** Any other reason the action cannot go ahead right now, as one short sentence. */
  blocked?: string | null;
}

export interface GuideShellProps {
  /** The mini-game context (language, reduced motion, sound). */
  ctx: Pick<MiniGameContext, 'locale' | 'reducedMotion' | 'audio'>;
  /** The instrument's name and icon. */
  title: string;
  icon?: IconName;
  /** `buildGuide(...)` of this render: the single source of every piece of guidance. */
  guide: Guide;
  /** `useHowTo(...)`. The shell draws the "How to" button (and answers the `?` key). */
  howTo: HowTo;
  /** The how-to overlay itself, shown while `howTo.open`: `<Tutorial onClose={howTo.close} />`. */
  tutorial: ComponentChildren;
  /** Called when the player records: at once when nothing is missing, else after "Record anyway". */
  onRecord: () => void;
  /** The OD / OS switch, for tests done one eye at a time. Also powers the "Go to the left eye" hand-over. */
  eye?: { value: Eye; onChange: (eye: Eye) => void; disabled?: boolean };
  /** The step-advancing action of the present state (null when there is none). */
  action?: GuideAction | null;
  /** A quiet extra action: "Start this eye again", "Re-measure OD". */
  secondary?: GuideAction | null;
  /** A compact readout at the start of the action bar (results so far). Shown only where there is room: never instructions. */
  status?: ComponentChildren;
  /** The instrument view. It never scrolls, so the view and the pinned actions are always on screen together. */
  view?: ComponentChildren;
  /** The controls. They scroll inside a `GuideScroll` beside (desktop) or under (phone) the view. */
  children?: ComponentChildren;
  /** Render `children` as the whole body instead (own layout). Every scrolling region inside must then be a `GuideScroll`. */
  custom?: boolean;
  /** Accessible name of the controls region. */
  controlsLabel?: string;
  /** A review / quiz overlay of the game (after Record). While present, everything under it is inert. */
  overlay?: ComponentChildren;
  /** The game takes no input right now (animating between eyes…): actions and the eye switch are disabled. */
  busy?: boolean;
  class?: string;
  rootRef?: Ref<HTMLDivElement>;
  onKeyDown?: (e: KeyboardEvent) => void;
  /** Key releases inside the test (held-key controls). Unlike `onKeyDown`, passed on even while a card covers the test. */
  onKeyUp?: (e: KeyboardEvent) => void;
}

const EYE_ORDER: readonly Eye[] = EYES;

/**
 * The frame every mini-game is built in. Top: the instrument's name, the next-step line, the eye
 * switch, the step counter (opens the checklist) and "How to". Middle: the instrument view and the
 * controls. Bottom, pinned: the step action, with the reason when it is blocked, and Record, which
 * is always pressable and lists what is missing before it records.
 */
export function GuideShell(p: GuideShellProps) {
  const { ctx, guide, howTo } = p;
  const locale = ctx.locale;
  const t = guideStrings(locale);
  const dir = guideDir(locale);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ownRoot = useRef<HTMLDivElement | null>(null);
  const [list, setList] = useState(false);
  const [gate, setGate] = useState(false);
  const [nudge, setNudge] = useState(0);
  const [said, setSaid] = useState('');
  const recordBtn = useRef<HTMLDivElement>(null);
  const stepsBtn = useRef<HTMLButtonElement>(null);
  const covered = howTo.open || gate || p.overlay != null;
  const play = (id: 'click' | 'select' | 'error' | 'back') => {
    try { ctx.audio.play(id, { volume: 0.5 }); } catch { /* sound never breaks the UI */ }
  };
  const setRoot = (el: HTMLDivElement | null) => {
    ownRoot.current = el;
    const r = p.rootRef;
    if (typeof r === 'function') r(el);
    else if (r) (r as { current: HTMLDivElement | null }).current = el;
  };

  // scripted play-tests measure the guidance through window.__lumenGuideProbe()
  useEffect(installGuideProbe, []);
  const sayTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(sayTimer.current), []);

  // ── the control of the next step: ringed, and brought into view when the step changes, when a
  // different control becomes the one it needs, and when that control (or the region around it)
  // changes size or moves, until the player scrolls the region by hand.
  const curId = guide.current?.id ?? null;
  const revealed = useRef<{ id: string | null; els: HTMLElement[]; manual: boolean }>({ id: null, els: [], manual: false });
  const watch = useRef<{ stop: () => void } | null>(null);
  const targetsOf = (id: string): HTMLElement[] =>
    Array.from(ownRoot.current?.querySelectorAll<HTMLElement>('[data-guide-step]') ?? []).filter((el) => (el.getAttribute('data-guide-step') ?? '').split(/\s+/).includes(id));
  const reveal = (els: HTMLElement[]) => revealInScroll(els, { smooth: !ctx.reducedMotion });
  useEffect(() => () => watch.current?.stop(), []);
  useEffect(() => {
    const root = ownRoot.current;
    if (!root) return;
    const want = curId && !covered ? targetsOf(curId) : [];
    root.querySelectorAll('[data-guide-current]').forEach((el) => { if (!want.includes(el as HTMLElement)) el.removeAttribute('data-guide-current'); });
    want.forEach((el) => el.setAttribute('data-guide-current', ''));
    const seen = revealed.current;
    const same = seen.id === curId && seen.els.length === want.length && want.every((el, i) => el === seen.els[i]);
    if (same) return;
    watch.current?.stop();
    watch.current = null;
    if (!want.length) {
      // nothing to show (covered, or the step has no control): shown afresh once it has one again
      revealed.current = { id: curId, els: [], manual: false };
      return;
    }
    // A new step starts fresh; a new control within the same step is shown even after a scroll by hand.
    revealed.current = { id: curId, els: want, manual: false };
    reveal(want);
    watch.current = watchTargets(want, () => {
      if (!revealed.current.manual) reveal(revealed.current.els);
    }, () => { revealed.current.manual = true; });
    if (import.meta.env?.DEV) {
      const fit = fitsInScroll(want);
      if (fit && !fit.fits) console.warn(`[guide] the controls of step "${curId}" need ${fit.need}px but their scroll region shows ${fit.room}px: the player cannot see them together`);
    }
  });

  // ── the how-to: focus goes into it when it opens (its own button, so Escape and Enter work at once)
  // and back to the test when it closes, wherever it was opened from. A how-to that is already open
  // when the test mounts (first run) counts as opening: the host's dialog takes focus for its close
  // button after we mount, so the move is repeated on the next frame.
  const howToWas = useRef(false);
  useEffect(() => {
    const root = ownRoot.current;
    const was = howToWas.current;
    howToWas.current = howTo.open;
    if (!root || typeof document === 'undefined') return;
    const main = root.querySelector('.lm-guide__main');
    if (howTo.open && !was) {
      const intoHowTo = () => {
        if (!howToWas.current || !root.isConnected) return;
        const active = document.activeElement as HTMLElement | null;
        // focus already inside the how-to (a game that focuses its own button): leave it
        if (active && active !== root && root.contains(active) && !main?.contains(active)) return;
        const inside = Array.from(root.children).filter((c) => c !== main && !c.classList.contains('lm-guide__gate'));
        const pick = (sel: string) => inside.map((c) => (c.matches(sel) ? c : c.querySelector(sel))).find(Boolean) as HTMLElement | undefined;
        const el = pick('[autofocus]') ?? pick('.lm-btn--primary') ?? pick(FOCUSABLE);
        (el ?? root).focus({ preventScroll: true });
      };
      intoHowTo();
      if (typeof requestAnimationFrame === 'function') {
        const raf = requestAnimationFrame(intoHowTo);
        return () => cancelAnimationFrame(raf);
      }
    } else if (!howTo.open && was) {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) root.focus({ preventScroll: true });
    }
    return undefined;
  }, [howTo.open]);

  // ── actions
  const handover: GuideAction | null = guide.handover && p.eye
    ? { label: `${t.goToEye[guide.handover]} (${guide.handover})`, icon: 'arrow-right', onPress: () => p.eye!.onChange(guide.handover!) }
    : null;
  const action = p.action ?? handover;
  const reasonOf = (a: GuideAction): { text: string; first: GuideStep | null } | null => {
    const open = openSteps(guide, a.needs);
    if (open.length) return { text: t.first(open.map((s) => s.label)), first: open[0]! };
    return a.blocked ? { text: a.blocked, first: null } : null;
  };
  const reason = action ? reasonOf(action) : null;
  const secondaryReason = p.secondary ? reasonOf(p.secondary) : null;
  // the reason of a blocked quiet action is shown the same way, unless it says the same as the primary's
  const secondaryWhy = secondaryReason && secondaryReason.text !== reason?.text ? secondaryReason : null;
  const nudged = useRef<'action' | 'secondary'>('action');
  const press = (a: GuideAction) => {
    if (p.busy) return;
    const why = reasonOf(a);
    if (!why) {
      a.onPress();
      return;
    }
    play('error');
    nudged.current = a === p.secondary ? 'secondary' : 'action';
    setNudge((n) => n + 1);
    setSaid('');
    // re-announce even when the same reason is pressed twice
    clearTimeout(sayTimer.current);
    sayTimer.current = setTimeout(() => setSaid(why.text), 30);
    const target = why.first ? targetsOf(why.first.id)[0] : undefined;
    if (target) {
      revealInScroll(target, { smooth: !ctx.reducedMotion });
      target.removeAttribute('data-guide-nudge');
      void target.offsetWidth;
      target.setAttribute('data-guide-nudge', '');
    }
  };
  const record = () => {
    if (p.busy) return;
    play('click');
    if (guide.missing.length) setGate(true);
    else p.onRecord();
  };
  const primaryAction = !!action && !reason && !guide.complete && (action.step === undefined || action.step === curId);

  // ── checklist popover
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!list) return;
    const away = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!listRef.current?.contains(n) && !stepsBtn.current?.contains(n)) setList(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [list]);
  useEffect(() => { if (covered) setList(false); }, [covered]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && list) {
      e.stopPropagation();
      e.preventDefault();
      setList(false);
      stepsBtn.current?.focus();
      return;
    }
    // Escape closes the how-to, not the whole stage behind it
    if (e.key === 'Escape' && howTo.open) {
      e.stopPropagation();
      e.preventDefault();
      play('back');
      howTo.close();
      ownRoot.current?.focus({ preventScroll: true });
      return;
    }
    const tgt = e.target as HTMLElement | null;
    const typing = !!tgt?.closest?.('input, textarea, select, [contenteditable="true"]');
    if (e.key === '?' && !covered && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      play('select');
      howTo.show();
      return;
    }
    if (!gate) p.onKeyDown?.(e);
  };

  const groups = groupSteps(guide.steps);
  const eyeGroups = groups.filter((g) => g.eye !== null);
  const line = nextLine(guide, t);
  const mainProps = covered ? { inert: true } : {};

  return (
    <div ref={setRoot} class={cx('lm-guide', p.class)} dir={dir} lang={locale} tabIndex={-1} onKeyDown={onKeyDown} onKeyUp={p.onKeyUp ? (e) => p.onKeyUp!(e) : undefined}
      data-guide-now={curId ?? undefined} data-guide-layout={p.custom ? 'custom' : p.view != null ? 'split' : 'single'}>
      <div class="lm-guide__main" {...(mainProps as JSX.HTMLAttributes<HTMLDivElement>)}>
        <header class="lm-guide__head">
          <div class="lm-guide__title">{p.icon && <Icon name={p.icon} />}<span>{p.title}</span></div>

          <div class={cx('lm-guide__next', `is-${line.tone}`)} role="status" aria-live="polite" aria-atomic="true" data-testid="guide-next">
            <p class="lm-guide__lead" key={`${line.eyebrow}|${line.label}`}>
              <span class="lm-guide__eyebrow">{line.tone === 'done' && <Icon name="check" />}{line.eyebrow}</span>
              {line.eye && <bdi class="lm-guide__eyetag" dir="ltr">{line.eye}</bdi>}
              <strong class="lm-guide__label">{line.label}</strong>
            </p>
            {line.detail && <p class="lm-guide__detail" key={line.detail}>{line.detail}</p>}
          </div>

          <div class="lm-guide__tools">
            {p.eye && (
              <div class="lm-guide__eyes" role="radiogroup" aria-label={t.eyeGroup} dir="ltr">
                {EYE_ORDER.map((e) => {
                  const fin = eyeComplete(guide, e);
                  return (
                    <button key={e} type="button" role="radio" aria-checked={p.eye!.value === e} class={cx('lm-guide__eyebtn', p.eye!.value === e && 'is-on')}
                      aria-label={`${t.eyeName[e]} (${e})${fin ? `, ${t.eyeFinishedTag}` : ''}`}
                      disabled={p.eye!.disabled || p.busy} onClick={() => { if (p.eye!.value !== e) p.eye!.onChange(e); }}>
                      {e}{fin && <Icon name="check" class="lm-guide__eyeok" />}
                    </button>
                  );
                })}
              </div>
            )}
            <button ref={stepsBtn} type="button" class={cx('lm-guide__steps', guide.complete && 'is-complete')} aria-expanded={list} aria-controls={`${uid}-list`}
              aria-label={t.stepsAria(guide.done, guide.total)} onClick={() => { play('select'); setList((v) => !v); }} data-testid="guide-steps">
              <span class="lm-guide__pips" aria-hidden="true" dir="ltr">
                {(eyeGroups.length ? groups : [{ eye: null, steps: guide.steps }]).map((g, i) => (
                  <span key={i} class="lm-guide__pipgroup">
                    {g.eye && <b>{g.eye}</b>}
                    {g.steps.filter((s) => !s.optional).map((s) => <i key={s.id} class={`is-${s.status}`} />)}
                  </span>
                ))}
              </span>
              <span class="lm-guide__count" aria-hidden="true"><bdi dir="ltr">{guide.done}/{guide.total}</bdi></span>
              <svg class="lm-guide__caret" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6 8 10.5 12.5 6" /></svg>
            </button>
            <button type="button" class="lm-guide__help" aria-label={t.howToAria} title={t.howToAria} onClick={() => { play('select'); howTo.show(); }} data-testid="guide-howto">
              <span class="lm-guide__helpmark" aria-hidden="true">?</span><span class="lm-guide__helptext">{t.howTo}</span>
            </button>
          </div>

          {list && (
            <div ref={listRef} id={`${uid}-list`} class="lm-guide__list" role="region" aria-label={t.checklistTitle} data-testid="guide-checklist">
              <div class="lm-guide__listhead">
                <h3>{t.checklistTitle}</h3>
                <span class="lm-guide__listcount">{t.count(guide.done, guide.total)}</span>
                <button type="button" class="lm-guide__listclose" aria-label={t.close} onClick={() => { setList(false); stepsBtn.current?.focus(); }}><Icon name="close" /></button>
              </div>
              <Checklist guide={guide} t={t} />
            </div>
          )}
        </header>

        <div class="lm-guide__body" dir="ltr">
          {p.custom ? p.children : (
            <>
              {p.view != null && <div class="lm-guide__view">{p.view}</div>}
              <GuideScroll locale={locale} class="lm-guide__controls" portClass="lm-guide__panel" ariaLabel={p.controlsLabel} dir={dir}>{p.children}</GuideScroll>
            </>
          )}
        </div>

        <footer class="lm-guide__bar">
          {p.status != null && <div class="lm-guide__status">{p.status}</div>}
          <div class={cx('lm-guide__actions', (reason || secondaryWhy) && 'has-why')}>
            {p.secondary && (
              <Button class={cx('lm-guide__secondary', secondaryReason && 'is-blocked')} variant="ghost" size="sm" icon={secondaryReason ? 'lock' : p.secondary.icon} sfx={false} disabled={p.busy}
                aria-disabled={secondaryReason ? 'true' : undefined} aria-describedby={secondaryReason ? `${uid}-${secondaryWhy ? 'why2' : 'why'}` : undefined}
                onClick={() => press(p.secondary!)} data-testid="guide-secondary">{p.secondary.label}</Button>
            )}
            {secondaryWhy && (
              <p id={`${uid}-why2`} class="lm-guide__why lm-guide__why--secondary" key={`s${nudged.current === 'secondary' ? nudge : 0}`} data-nudged={nudge && nudged.current === 'secondary' ? '1' : undefined} data-testid="guide-why-secondary">
                <Icon name="info" /> <span>{secondaryWhy.text}</span>
              </p>
            )}
            {reason && (
              <p id={`${uid}-why`} class="lm-guide__why" key={`a${nudged.current === 'action' ? nudge : 0}`} data-nudged={nudge && nudged.current === 'action' ? '1' : undefined} data-testid="guide-why">
                <Icon name="info" /> <span>{reason.text}</span>
              </p>
            )}
            {action && (
              <Button class={cx('lm-guide__action', reason && 'is-blocked')} variant={primaryAction ? 'primary' : 'glass'} icon={reason ? 'lock' : action.icon} sfx={false}
                aria-disabled={reason || p.busy ? 'true' : undefined} aria-describedby={reason ? `${uid}-why` : undefined} onClick={() => press(action)} data-testid="guide-action">
                {action.label}
              </Button>
            )}
            <div ref={recordBtn} class="lm-guide__recordwrap">
              <Button class="lm-guide__record" variant={guide.complete ? 'primary' : 'glass'} icon="check" sfx={false} aria-label={t.record}
                aria-haspopup={guide.missing.length ? 'dialog' : undefined} aria-disabled={p.busy ? 'true' : undefined} onClick={record} data-testid="guide-record">
                <span class="lm-guide__recordfull">{t.record}</span><span class="lm-guide__recordshort">{t.recordShort}</span>
              </Button>
            </div>
          </div>
        </footer>
        <p class="lm-sr-only" role="alert">{said}</p>
      </div>

      {gate && (
        <RecordGate guide={guide} t={t} onKeep={() => { play('back'); setGate(false); }} onRecord={() => { play('click'); setGate(false); p.onRecord(); }} />
      )}
      {howTo.open ? p.tutorial : p.overlay}
    </div>
  );
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Calls `onChange` (once a frame at most) when one of the targets, or the scroll region around them,
 * changes size or moves within it; calls `onManual` when the player scrolls that region by hand.
 */
function watchTargets(els: readonly HTMLElement[], onChange: () => void, onManual: () => void): { stop: () => void } {
  const port = els[0]?.closest<HTMLElement>('.lm-gscroll__port');
  if (!port || typeof window === 'undefined') return { stop: () => {} };
  let frame = 0;
  const soon = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; onChange(); });
  };
  let ro: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(soon);
    ro.observe(port);
    // the direct children of the region: a row appearing above the target moves it
    for (const c of Array.from(port.children)) ro.observe(c);
    for (const el of els) ro.observe(el);
  }
  // a row added straight into the region (not resizing any child) can move the target too
  let mo: MutationObserver | undefined;
  if (typeof MutationObserver !== 'undefined') {
    mo = new MutationObserver((list) => {
      for (const m of list) m.addedNodes.forEach((n) => { if (n instanceof HTMLElement) ro?.observe(n); });
      soon();
    });
    mo.observe(port, { childList: true });
  }
  const wrap = port.parentElement;
  const manual = () => onManual();
  const pointer = (e: Event) => {
    const t = e.target as HTMLElement | null;
    // the scroll bar (the region itself) or a "More above / below" cue
    if (t === port || t?.closest?.('.lm-gscroll__cue')) onManual();
  };
  const key = (e: KeyboardEvent) => {
    if (e.target === port && /^(Page(Up|Down)|Home|End|Arrow(Up|Down)| )$/.test(e.key)) onManual();
  };
  port.addEventListener('wheel', manual, { passive: true });
  port.addEventListener('touchmove', manual, { passive: true });
  port.addEventListener('keydown', key);
  wrap?.addEventListener('pointerdown', pointer, true);
  return {
    stop: () => {
      if (frame) cancelAnimationFrame(frame);
      ro?.disconnect();
      mo?.disconnect();
      port.removeEventListener('wheel', manual);
      port.removeEventListener('touchmove', manual);
      port.removeEventListener('keydown', key);
      wrap?.removeEventListener('pointerdown', pointer, true);
    },
  };
}

interface Line { tone: 'step' | 'eye' | 'done'; eyebrow: string; eye: GuideEye | null; label: string; detail: string | null }

/** The next-step line, from the model and the fixed words only. */
export function nextLine(guide: Guide, t: GuideStrings): Line {
  const cur = guide.current;
  if (cur) {
    const single = cur.eye === 'OD' || cur.eye === 'OS' ? cur.eye : null;
    return {
      tone: guide.arrived ? 'eye' : 'step',
      eyebrow: guide.arrived && single ? t.nowEye[single] : t.next,
      eye: cur.eye ?? null,
      label: cur.label,
      detail: cur.detail ?? null,
    };
  }
  if (guide.handover) {
    return { tone: 'eye', eyebrow: t.next, eye: guide.handover, label: t.nowEye[guide.handover], detail: guide.eye ? t.eyeFinished[guide.eye] : null };
  }
  return { tone: 'done', eyebrow: t.allDone, eye: null, label: t.allDoneDetail, detail: null };
}

function StepMark({ step }: { step: GuideStep }) {
  return (
    <span class={`lm-guide__mark is-${step.status}`} aria-hidden="true">
      {step.status === 'done' ? <Icon name="check" /> : null}
    </span>
  );
}

function Checklist({ guide, t }: { guide: Guide; t: GuideStrings }) {
  const groups = groupSteps(guide.steps);
  const titled = groups.length > 1 || groups.some((g) => g.eye !== null);
  return (
    <div class="lm-guide__groups">
      {groups.map((g) => (
        <section key={g.eye ?? 'all'} class="lm-guide__group">
          {titled && (
            <h4>
              <span>{g.eye ? t.eyeName[g.eye] : t.general}</span>
              {g.eye && <bdi class="lm-guide__eyetag" dir="ltr">{g.eye}</bdi>}
              <span class="lm-guide__groupcount">{t.count(g.done, g.total)}</span>
            </h4>
          )}
          <ol role="list">
            {g.steps.map((s) => (
              <li key={s.id} class={`lm-guide__item is-${s.status}`} aria-current={s.status === 'current' ? 'step' : undefined}>
                <StepMark step={s} />
                <span class="lm-guide__itemlabel">{s.label}</span>
                {s.value && <bdi class="lm-guide__itemvalue">{s.value}</bdi>}
                {/* an optional step the game asks for next is not labelled optional there */}
                {s.optional && s.status !== 'current' && <span class="lm-guide__opt">{t.optional}</span>}
                <span class="lm-sr-only">, {t.status[s.status]}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** "Still to do": exactly what is missing, then Keep examining (the safe default) or Record anyway. */
function RecordGate({ guide, t, onKeep, onRecord }: { guide: Guide; t: GuideStrings; onKeep: () => void; onRecord: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  useFocusTrap(card, true, '[data-guide-keep]');
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const groups = groupSteps(guide.steps).filter((g) => g.steps.some((s) => !s.done && !s.optional));
  const titled = groups.some((g) => g.eye !== null);
  return (
    <div class="lm-guide__gate" data-testid="guide-gate">
      <div ref={card} class="lm-guide__gatecard" role="alertdialog" aria-modal="true" aria-labelledby={`${uid}-t`} aria-describedby={`${uid}-d`} tabIndex={-1}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onKeep(); } }}>
        <p class="lm-guide__gateeyebrow">{t.count(guide.done, guide.total)}</p>
        <h3 id={`${uid}-t`}>{t.stillToDo}</h3>
        <div id={`${uid}-d`}>
          <p class="lm-guide__gatelead">{t.gateLead}</p>
          <div class="lm-guide__gatelist">
            {groups.map((g) => {
              const open = g.steps.filter((s) => !s.done && !s.optional);
              // a single eye never started is named as a whole; a both-eyes (OU) group always lists its steps
              const whole = (g.eye === 'OD' || g.eye === 'OS') && g.untouched && open.length === g.total && g.total > 1;
              return (
                <section key={g.eye ?? 'all'} class="lm-guide__gategroup">
                  {titled && (
                    <h4>
                      <span>{g.eye ? t.eyeName[g.eye] : t.general}</span>
                      {g.eye && <bdi class="lm-guide__eyetag" dir="ltr">{g.eye}</bdi>}
                      {whole && <em>{t.notExamined(g.eye!)}</em>}
                    </h4>
                  )}
                  {!whole && (
                    <ul role="list">
                      {open.map((s) => <li key={s.id}><span class="lm-guide__mark is-todo" aria-hidden="true" />{s.label}</li>)}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
        <div class="lm-guide__gateactions">
          <Button variant="ghost" sfx={false} onClick={onRecord} data-testid="guide-record-anyway">{t.recordAnyway}</Button>
          <Button variant="primary" icon="arrow-right" sfx={false} onClick={onKeep} data-guide-keep="" data-testid="guide-keep">{t.keepExamining}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The reason a control INSIDE the panel cannot be used right now, in the same look and place as the
 * shell's own: directly beside that control, always visible. Keep the control pressable
 * (`aria-disabled="true"`, never `disabled`) and point at this note: `aria-describedby={id}`.
 */
export function GuideWhy({ id, children, class: klass }: { id: string; children: ComponentChildren; class?: string }) {
  return (
    <p id={id} class={cx('lm-guide__why', 'lm-guide__why--inline', klass)} data-testid="guide-why-inline">
      <Icon name="info" /> <span>{children}</span>
    </p>
  );
}

/**
 * The end of every review / debrief after Record: a "Findings recorded" tag and ONE plain "Done".
 * Nothing after Record may be needed to save the result, and no other button may end the review.
 */
export function ReviewDone({ locale, onDone, class: klass }: { locale: Locale; onDone: () => void; class?: string }) {
  const t = guideStrings(locale);
  return (
    <div class={cx('lm-guide-done', klass)} dir={guideDir(locale)}>
      <span class="lm-guide-done__tag"><Icon name="check" /> {t.recorded}</span>
      <Button variant="primary" icon="check" onClick={onDone} autoFocus data-testid="guide-done">{t.done}</Button>
    </div>
  );
}
