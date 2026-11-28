/**
 * Browser / Android Back stays inside the game.
 *
 * The game keeps its own scene stack (core router) and has one URL, so the browser's history is
 * used only as a buffer of "guard" entries in front of the page: pressing Back lands on the guard
 * below, which fires `popstate`, and the game answers with its own back action (close the open
 * instrument or dialog, ask "leave?" in the exam room, go to the previous scene). The URL never
 * changes, so `?lang=` and deep links keep working, and a reload simply finds itself on a guard.
 *
 * Guards are only ever pushed from a user gesture. Browsers deliberately skip history entries a
 * page added on its own (so a page cannot trap its visitor), which is why a few guards are kept in
 * reserve: several Backs in a row are all answered in-game without a tap in between. When the
 * game has nowhere left to go back to (title, or the hub with nothing behind it), the gesture is
 * passed on and leaves the page, as Back from a home screen should.
 */

/** How many consecutive Backs are answered in-game without the player touching the page in between. */
export const GUARD_DEPTH = 3;
const KEY = 'lumenBack';

export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  go(delta?: number): void;
}

export interface BackGuardOptions {
  history: HistoryLike;
  /** Receives `popstate` and the gestures that re-arm the guard (the window). */
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** The game's own back action. Returns false when there is nowhere to go inside the game. */
  onBack: () => boolean;
}

const depthOf = (state: unknown): number => {
  const n = state && typeof state === 'object' ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : -1;
};

/** Install the guard. Returns the remover. */
export function installBackGuard({ history, target, onBack }: BackGuardOptions): () => void {
  /** Depth of the entry we are on: 0 = the page's own entry, 1..GUARD_DEPTH = guards. -1 = not marked yet. */
  let here = depthOf(history.state);
  let leaving = false;

  /** Top the guards up. Only called from a user gesture (see the note above). */
  const arm = () => {
    if (leaving) return;
    try {
      if (here < 0) {
        const cur = history.state && typeof history.state === 'object' ? (history.state as object) : {};
        history.replaceState({ ...cur, [KEY]: 0 }, '');
        here = 0;
      }
      while (here < GUARD_DEPTH) {
        here += 1;
        history.pushState({ [KEY]: here }, '');
      }
    } catch {
      /* history unavailable (sandboxed frame): Back simply behaves as the browser decides */
    }
  };

  const onPop = (e: Event) => {
    const to = depthOf((e as PopStateEvent).state);
    if (to < 0 || leaving) return; // an entry that is not ours (or we are on the way out)
    const from = here;
    here = to;
    if (to >= from) return; // Forward (or the same entry): nothing to undo
    let handled = false;
    try {
      handled = onBack();
    } catch (err) {
      console.error('[history] back action threw', err);
      handled = true;
    }
    if (handled) return;
    // Nowhere to go inside the game: pass the gesture on, past the guards and the page's own entry.
    leaving = true;
    try {
      history.go(-(to + 1));
    } catch {
      /* nothing behind us */
    }
    // If there was no earlier page to go to, nothing happens: stay usable.
    setTimeout(() => { leaving = false; }, 400);
  };

  const opts = { capture: true, passive: true } as AddEventListenerOptions;
  target.addEventListener('popstate', onPop);
  target.addEventListener('pointerdown', arm, opts);
  target.addEventListener('keydown', arm, opts);
  return () => {
    target.removeEventListener('popstate', onPop);
    target.removeEventListener('pointerdown', arm, opts);
    target.removeEventListener('keydown', arm, opts);
  };
}

/**
 * Ask the top-most open ui-kit dialog to close, the same way the Escape key does.
 * Returns true when a dialog took it.
 */
export function dismissTopDialog(doc: Document = document): boolean {
  const panels = doc.querySelectorAll<HTMLElement>('.lm-modal.is-open .lm-modal__panel');
  const panel = panels[panels.length - 1];
  if (!panel) return false;
  const active = doc.activeElement;
  const from = active instanceof HTMLElement && panel.contains(active) ? active : panel;
  const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  from.dispatchEvent(ev);
  return ev.defaultPrevented;
}
