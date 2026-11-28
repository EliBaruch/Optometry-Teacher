import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUARD_DEPTH, dismissTopDialog, installBackGuard, type HistoryLike } from './history';

/** A minimal browser history: a list of entries, an index, and `popstate` on traversal (never on push/replace). */
function fakeBrowser(before = 1) {
  const target = new EventTarget();
  const entries: { state: unknown; own: boolean }[] = Array.from({ length: before }, () => ({ state: null, own: false }));
  entries.push({ state: null, own: true }); // the game's page
  let index = entries.length - 1;
  let left = false;
  const history: HistoryLike = {
    get state() { return entries[index]!.state; },
    pushState(data) {
      entries.splice(index + 1);
      entries.push({ state: data, own: true });
      index = entries.length - 1;
    },
    replaceState(data) { entries[index]!.state = data; },
    go(delta = 0) {
      const to = index + delta;
      if (to < 0 || to >= entries.length) return; // out of range: nothing happens
      index = to;
      if (!entries[index]!.own) { left = true; return; }
      const ev = new Event('popstate') as Event & { state?: unknown };
      ev.state = entries[index]!.state;
      target.dispatchEvent(ev);
    },
  };
  return {
    history, target,
    back: () => history.go(-1),
    forward: () => history.go(1),
    gesture: () => target.dispatchEvent(new Event('pointerdown')),
    get left() { return left; },
    get depth() { return entries.length - 1 - before; },
    get ahead() { return entries.length - 1 - index; },
  };
}

describe('back guard: browser / Android Back stays inside the game', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('pushes its guards only from a user gesture, and never changes the URL', () => {
    const b = fakeBrowser();
    const push = vi.spyOn(b.history, 'pushState');
    installBackGuard({ history: b.history, target: b.target, onBack: () => true });
    expect(push).not.toHaveBeenCalled(); // nothing on load: a page must not trap a visitor who never touched it
    b.gesture();
    expect(push).toHaveBeenCalledTimes(GUARD_DEPTH);
    for (const call of push.mock.calls) expect(call[2]).toBeUndefined(); // same URL: ?lang= and ?sandbox= are untouched
    b.gesture();
    expect(push).toHaveBeenCalledTimes(GUARD_DEPTH); // already armed
  });

  it('answers Back with the game’s own back action, several times in a row, and re-arms on the next tap', () => {
    const b = fakeBrowser();
    const onBack = vi.fn(() => true);
    installBackGuard({ history: b.history, target: b.target, onBack });
    b.gesture();
    for (let i = 1; i <= GUARD_DEPTH; i++) {
      b.back();
      expect(onBack).toHaveBeenCalledTimes(i);
      expect(b.left).toBe(false);
    }
    b.gesture(); // any tap tops the guards up again
    b.back();
    expect(onBack).toHaveBeenCalledTimes(GUARD_DEPTH + 1);
    expect(b.left).toBe(false);
  });

  it('Forward is harmless: it never triggers a back action', () => {
    const b = fakeBrowser();
    const onBack = vi.fn(() => true);
    installBackGuard({ history: b.history, target: b.target, onBack });
    b.gesture();
    b.back();
    b.forward();
    b.forward();
    expect(onBack).toHaveBeenCalledTimes(1);
    b.back();
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('lets the gesture leave the page when the game has nowhere to go back to', () => {
    const b = fakeBrowser(1);
    installBackGuard({ history: b.history, target: b.target, onBack: () => false });
    b.gesture();
    b.back();
    expect(b.left).toBe(true);
  });

  it('with no earlier page to leave to, an unanswered Back changes nothing and the game stays usable', () => {
    const b = fakeBrowser(0);
    let answer = false;
    const onBack = vi.fn(() => answer);
    installBackGuard({ history: b.history, target: b.target, onBack });
    b.gesture();
    b.back();
    expect(b.left).toBe(false);
    vi.advanceTimersByTime(500);
    answer = true;
    b.gesture();
    b.back();
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('a reload finds itself on a guard and carries on without stacking new entries', () => {
    const b = fakeBrowser();
    const off = installBackGuard({ history: b.history, target: b.target, onBack: () => true });
    b.gesture();
    b.back(); // one guard used
    off(); // the page reloads: same history, new script
    const depthBefore = b.depth;
    const onBack = vi.fn(() => true);
    installBackGuard({ history: b.history, target: b.target, onBack });
    b.gesture();
    expect(b.depth).toBe(depthBefore); // topped up to the same depth, not beyond
    expect(b.ahead).toBe(0);
    b.back();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a back action that throws is contained', () => {
    const b = fakeBrowser();
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installBackGuard({ history: b.history, target: b.target, onBack: () => { throw new Error('boom'); } });
    b.gesture();
    expect(() => b.back()).not.toThrow();
    expect(b.left).toBe(false);
    err.mockRestore();
  });
});

describe('dismissTopDialog', () => {
  it('sends Escape to the top-most open dialog and reports whether it was taken', () => {
    document.body.innerHTML = `
      <div class="lm-modal is-open"><div class="lm-modal__panel" id="a"></div></div>
      <div class="lm-modal is-closing"><div class="lm-modal__panel" id="closing"></div></div>
      <div class="lm-modal is-open"><div class="lm-modal__panel" id="b"><button id="inner">x</button></div></div>`;
    const seen: string[] = [];
    for (const id of ['a', 'closing', 'b']) {
      document.getElementById(id)!.addEventListener('keydown', (e) => {
        seen.push(`${id}:${(e as KeyboardEvent).key}`);
        e.preventDefault();
      });
    }
    expect(dismissTopDialog()).toBe(true);
    expect(seen).toEqual(['b:Escape']);
    document.getElementById('b')!.parentElement!.remove();
    document.getElementById('a')!.replaceWith(Object.assign(document.createElement('div'), { className: 'lm-modal__panel' })); // a dialog that does not close on Escape
    expect(dismissTopDialog()).toBe(false);
    document.body.innerHTML = '';
    expect(dismissTopDialog()).toBe(false);
  });
});
