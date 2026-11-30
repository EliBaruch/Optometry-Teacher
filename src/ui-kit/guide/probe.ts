/**
 * A measuring stick for mini-game guidance, for scripted play-tests:
 *
 *   const r = await page.evaluate(() => window.__lumenGuideProbe());
 *   // r.ok, r.problems, r.step, r.next
 *
 * It answers, for the test on screen right now, the questions every conversion must pass at every
 * step and at every viewport, with no scrolling by hand: is the next-step line shown in full; is
 * every control of the current step fully on screen and not covered; are the step action, Record
 * and "How to" on screen. GuideShell installs it on `window` while a test is mounted.
 */

export interface GuideProbe {
  ok: boolean;
  /** Human-readable failures; empty when ok. */
  problems: string[];
  /** Id of the shell's current step, or null when there is none (hand-over, all done). */
  step: string | null;
  /** The text of the next-step line. */
  next: string;
  /** A gate, the how-to or a review covers the test: only the next line was not checked. */
  covered: boolean;
  /** Boxes [left, top, right, bottom] of what was measured. */
  boxes: Record<string, number[]>;
}

type Seen = { ok: boolean; why: string; box: number[] };

/** Fully on screen, inside every scrolling or clipping ancestor, and the top-most thing at its centre. */
export function seen(el: Element): Seen {
  const r = el.getBoundingClientRect();
  const box = [r.left, r.top, r.right, r.bottom].map(Math.round);
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) return { ok: false, why: 'not rendered', box };
  if (r.top < -0.5 || r.left < -0.5 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5) return { ok: false, why: `outside the ${innerWidth}×${innerHeight} screen`, box };
  let fixed = cs.position === 'fixed';
  for (let p = el.parentElement; p && p !== document.documentElement && !fixed; p = p.parentElement) {
    const ps = getComputedStyle(p);
    if (ps.position === 'fixed') fixed = true;
    if (!/(auto|scroll|hidden|clip)/.test(ps.overflowY + ps.overflowX)) continue;
    const pr = p.getBoundingClientRect();
    const bottom = pr.top + p.clientTop + p.clientHeight;
    const right = pr.left + p.clientLeft + p.clientWidth;
    if (r.top < pr.top - 0.5 || r.bottom > bottom + 0.5 || r.left < pr.left - 0.5 || r.right > right + 0.5) {
      return { ok: false, why: `cut off by .${String(p.className).split(' ')[0]} (needs scrolling)`, box };
    }
  }
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (top && !(el === top || el.contains(top) || top.contains(el))) return { ok: false, why: `covered by .${String((top as HTMLElement).className || top.tagName).split(' ')[0]}`, box };
  return { ok: true, why: '', box };
}

export function probeGuide(root: Element | null = document.querySelector('.lm-guide')): GuideProbe {
  const out: GuideProbe = { ok: false, problems: [], step: null, next: '', covered: false, boxes: {} };
  if (!root) {
    out.problems.push('no GuideShell on screen');
    return out;
  }
  // the shell's own current step (a control shared by several steps lists all of their ids)
  out.step = root.getAttribute('data-guide-now') || null;
  const main = root.querySelector('.lm-guide__main');
  out.covered = !!main?.hasAttribute('inert') || !!(main as (HTMLElement & { inert?: boolean }) | null)?.inert;
  const check = (name: string, el: Element | null, required = true) => {
    if (!el) {
      if (required) out.problems.push(`${name}: missing`);
      return;
    }
    const s = seen(el);
    out.boxes[name] = s.box;
    if (!s.ok) out.problems.push(`${name}: ${s.why} ${JSON.stringify(s.box)}`);
  };

  const next = root.querySelector<HTMLElement>('.lm-guide__next');
  out.next = (next?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!next) out.problems.push('next-step line: missing');
  else if (!out.covered) {
    check('next-step line', next);
    for (const n of [next, ...Array.from(next.querySelectorAll<HTMLElement>('*'))]) {
      const cs = getComputedStyle(n);
      const what = `next-step line .${String(n.className).split(' ')[0]}`;
      if (cs.display === 'none' || cs.visibility === 'hidden') out.problems.push(`${what}: hidden`);
      if (cs.textOverflow === 'ellipsis') out.problems.push(`${what}: text-overflow ellipsis`);
      if (cs.display !== 'inline' && cs.overflowX !== 'visible' && n.scrollWidth > n.clientWidth + 1) out.problems.push(`${what}: clipped sideways`);
      if (cs.display !== 'inline' && cs.overflowY !== 'visible' && n.scrollHeight > n.clientHeight + 1) out.problems.push(`${what}: clipped`);
    }
  }
  if (!out.covered) {
    const targets = Array.from(root.querySelectorAll('[data-guide-current]'));
    targets.forEach((t, i) => check(`control ${i + 1} of the current step (.${String((t as HTMLElement).className).split(' ')[0]})`, t));
    check('step action', root.querySelector('.lm-guide__action'), false);
    check('Record', root.querySelector('.lm-guide__record'));
    check('How to', root.querySelector('.lm-guide__help'));
    const view = root.querySelector('.lm-guide__view');
    if (view) check('instrument view', view);
  }
  out.ok = out.problems.length === 0;
  return out;
}

declare global {
  interface Window { __lumenGuideProbe?: typeof probeGuide }
}

/** Called by GuideShell: makes the probe reachable from a play-test script. */
export function installGuideProbe(): void {
  if (typeof window !== 'undefined') window.__lumenGuideProbe = probeGuide;
}
