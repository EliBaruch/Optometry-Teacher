import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '@core';
import { cx } from '../lib/cx';
import { prefersReducedMotion } from '../hooks/useReducedMotion';
import { guideStrings } from './strings';

/** Room kept clear at the edges of a scroll region, so a revealed control never sits under a "More below" cue. */
const EDGE = 40;

/**
 * Scroll `el` just far enough inside its nearest guidance scroll region to be fully visible.
 * Never scrolls anything else (not the stage, not the page), and never moves a control that is
 * already in view. Returns true when it had to scroll.
 */
export function revealInScroll(el: HTMLElement, opts: { smooth?: boolean } = {}): boolean {
  const port = el.closest<HTMLElement>('.lm-gscroll__port');
  if (!port) return false;
  const pr = port.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  const top = pr.top + EDGE;
  const bottom = pr.top + port.clientHeight - EDGE;
  let delta = 0;
  if (er.height > bottom - top || er.top < top) delta = er.top - top;
  else if (er.bottom > bottom) delta = er.bottom - bottom;
  if (Math.abs(delta) < 1) return false;
  const target = port.scrollTop + delta;
  const smooth = !!opts.smooth && !prefersReducedMotion();
  if (typeof port.scrollTo === 'function') port.scrollTo({ top: target, behavior: smooth ? 'smooth' : 'auto' });
  else port.scrollTop = target;
  return true;
}

export interface GuideScrollProps {
  locale: Locale;
  children?: ComponentChildren;
  class?: string;
  /** Class for the scrolling element itself (padding, gap, the game's own panel look). */
  portClass?: string;
  ariaLabel?: string;
  /** Text direction of the content (`guideDir(locale)` for control panels; clinical views stay ltr). */
  dir?: 'ltr' | 'rtl';
}

/**
 * The only kind of region in a mini-game that may scroll. While content is hidden above or below it
 * says so with a labelled "More below" / "More above" button (which scrolls one page), and the shell
 * brings the control of the current step into view inside it. Vertical only: controls never scroll
 * sideways.
 */
export function GuideScroll({ locale, children, class: klass, portClass, ariaLabel, dir }: GuideScrollProps) {
  const t = guideStrings(locale);
  const port = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ above: false, below: false });

  useEffect(() => {
    const el = port.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollHeight - el.clientHeight;
      const next = { above: el.scrollTop > 4, below: el.scrollTop < max - 4 };
      setMore((p) => (p.above === next.above && p.below === next.below ? p : next));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
      for (const c of Array.from(el.children)) ro.observe(c);
    }
    // Content that changes without resizing a direct child (a chip row appearing) still counts.
    let mo: MutationObserver | undefined;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(update);
      mo.observe(el, { childList: true, subtree: true });
    }
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, []);

  const page = (dir: 1 | -1) => {
    const el = port.current;
    if (!el) return;
    const top = el.scrollTop + dir * Math.max(80, el.clientHeight * 0.8);
    if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    else el.scrollTop = top;
  };

  return (
    <div class={cx('lm-gscroll', more.above && 'has-above', more.below && 'has-below', klass)} dir={dir}>
      <div ref={port} class={cx('lm-gscroll__port', portClass)} role="group" aria-label={ariaLabel} dir={dir}>{children}</div>
      {more.above && (
        <button type="button" class="lm-gscroll__cue lm-gscroll__cue--up" onClick={() => page(-1)}>
          <Chevron up /> <span>{t.moreAbove}</span>
        </button>
      )}
      {more.below && (
        <button type="button" class="lm-gscroll__cue lm-gscroll__cue--down" onClick={() => page(1)}>
          <Chevron /> <span>{t.moreBelow}</span>
        </button>
      )}
    </div>
  );
}

function Chevron({ up }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d={up ? 'M3.5 10 8 5.5 12.5 10' : 'M3.5 6 8 10.5 12.5 6'} />
    </svg>
  );
}
