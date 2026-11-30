import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '@core';
import { cx } from '../lib/cx';
import { prefersReducedMotion } from '../hooks/useReducedMotion';
import { guideStrings } from './strings';

/** Room a "More above" / "More below" cue takes at an edge: a revealed control never sits under one. */
const CUE = 32;

/**
 * Scroll the control(s) of a step just far enough inside their guidance scroll region to be fully
 * visible, clear of the "More below" / "More above" cues. Given several controls it shows all of
 * them when they fit together, otherwise the first. It never scrolls anything else (not the stage,
 * not the page) and never moves a control that is already in view. Returns true when it scrolled.
 */
export function revealInScroll(target: HTMLElement | readonly HTMLElement[], opts: { smooth?: boolean } = {}): boolean {
  const all = (Array.isArray(target) ? target : [target]) as readonly HTMLElement[];
  const first = all[0];
  const port = first?.closest<HTMLElement>('.lm-gscroll__port');
  if (!first || !port) return false;
  const pr = port.getBoundingClientRect();
  const height = port.clientHeight;
  const max = Math.max(0, port.scrollHeight - height);
  const boxOf = (els: readonly HTMLElement[]) => {
    const rs = els.map((e) => e.getBoundingClientRect());
    // positions inside the scrolled content
    return { top: Math.min(...rs.map((r) => r.top)) - pr.top + port.scrollTop, bottom: Math.max(...rs.map((r) => r.bottom)) - pr.top + port.scrollTop };
  };
  const mine = all.filter((e) => e.closest('.lm-gscroll__port') === port);
  let box = boxOf(mine);
  if (box.bottom - box.top > height - 2 * CUE) box = boxOf([first]);
  // where the region would have to be scrolled for the box to clear a cue at either edge
  const visibleAt = (at: number) => box.top >= at + (at > 4 ? CUE : 0) && box.bottom <= at + height - (at < max - 4 ? CUE : 0);
  if (visibleAt(port.scrollTop)) return false;
  const clampTo = (v: number) => Math.min(max, Math.max(0, v));
  const tall = box.bottom - box.top > height - 2 * CUE;
  // Above the visible band (or too tall to fit): bring its top in, from the very top when it fits there
  // (then no "More above" cue is needed). Below the band: scroll down by the least that shows all of it.
  const next = tall || box.top < port.scrollTop + CUE
    ? (visibleAt(0) ? 0 : clampTo(box.top - CUE))
    : clampTo(box.bottom - height + CUE);
  if (Math.abs(next - port.scrollTop) < 1) return false;
  const smooth = !!opts.smooth && !prefersReducedMotion();
  if (typeof port.scrollTo === 'function') port.scrollTo({ top: next, behavior: smooth ? 'smooth' : 'auto' });
  else port.scrollTop = next;
  return true;
}

/**
 * Do the controls of a step fit their scroll region together (clear of both cues)? When they do not,
 * the player cannot see everything the step needs at once: make the controls more compact.
 * `null` when there is nothing to measure.
 */
export function fitsInScroll(targets: readonly HTMLElement[]): { fits: boolean; need: number; room: number } | null {
  const port = targets[0]?.closest<HTMLElement>('.lm-gscroll__port');
  if (!port || !port.clientHeight) return null;
  const rs = targets.filter((e) => e.closest('.lm-gscroll__port') === port).map((e) => e.getBoundingClientRect());
  const need = Math.round(Math.max(...rs.map((r) => r.bottom)) - Math.min(...rs.map((r) => r.top)));
  const scrolls = port.scrollHeight > port.clientHeight + 4;
  const room = port.clientHeight - (scrolls ? 2 * CUE : 0);
  return { fits: need <= room, need, room };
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
