import { useCallback, useMemo, useRef, useState } from 'preact/hooks';
import type { MiniGameContext, MiniGameDone, MiniGameResult } from '@core';
import { useTutorialPause } from '../hooks/useTutorialPause';

// ───────────────────────── how-to

export interface HowTo {
  /** The how-to overlay is on screen. Treat the game as paused while it is. */
  open: boolean;
  /** Open it again (the shell's "How to" button and the `?` key call this). */
  show: () => void;
  /** Close it; the first close also remembers that the player has seen it. */
  close: () => void;
  /** Milliseconds the how-to has been open so far. Subtract it from the test time, so reading never costs speed. */
  heldMs: () => number;
}

const seen = (key: string): boolean => {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
};
const markSeen = (key: string): void => {
  try { localStorage.setItem(key, '1'); } catch { /* private mode */ }
};

/**
 * The how-to of a mini-game: opens by itself the first time (per `storageKey`), can be reopened at
 * any time, and holds the case clock while it is open (`useTutorialPause`). Pass the result to
 * `<GuideShell howTo>`; the shell draws the button, always in the same place.
 * `storageKey: null` shows the how-to every time the test opens.
 */
export function useHowTo(ctx: Pick<MiniGameContext, 'onTutorial'> | undefined, storageKey: string | null): HowTo {
  const [open, setOpen] = useState(() => storageKey === null || !seen(storageKey));
  useTutorialPause(ctx, open);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const clock = useRef({ total: 0, since: open ? now() : -1 });
  const show = useCallback(() => {
    if (clock.current.since < 0) clock.current.since = now();
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    if (storageKey !== null) markSeen(storageKey);
    if (clock.current.since >= 0) {
      clock.current.total += now() - clock.current.since;
      clock.current.since = -1;
    }
    setOpen(false);
  }, [storageKey]);
  const heldMs = useCallback(() => clock.current.total + (clock.current.since >= 0 ? now() - clock.current.since : 0), []);
  return useMemo(() => ({ open, show, close, heldMs }), [open, show, close, heldMs]);
}

// ───────────────────────── record once

/**
 * A host that can take the result the moment the player records it (the exam room) adds `onRecord`
 * to the context it mounts the game with. Games never read it: they call `useRecordOnce`.
 */
export type RecordingContext = MiniGameContext & { onRecord?: (result: MiniGameResult) => void };

export interface RecordOnce {
  /** The result has been handed over; the test is over and only its review remains. */
  recorded: boolean;
  /**
   * Call at the FIRST Record, with the final result. From here the result is safe: however the
   * review is closed, the host writes it to the chart. Later calls are ignored.
   */
  record: (result: MiniGameResult) => void;
  /**
   * Call from the review's one "Done" button: closes the test. `amended` is for practice only,
   * where a quiz after Record may change the score; it is ignored once a host has taken the result.
   */
  finish: (amended?: MiniGameResult) => void;
}

/**
 * The one way a mini-game hands its result to its host. `record(result)` at the first Record,
 * `finish()` from the review's Done; `done` is called exactly once, by `finish`.
 */
export function useRecordOnce(ctx: MiniGameContext, done: MiniGameDone): RecordOnce {
  const [recorded, setRecorded] = useState(false);
  const st = useRef<{ result: MiniGameResult | null; told: boolean; finished: boolean }>({ result: null, told: false, finished: false });
  const record = useCallback((result: MiniGameResult) => {
    if (st.current.result) return;
    st.current.result = result;
    const sink = (ctx as RecordingContext).onRecord;
    if (sink) {
      st.current.told = true;
      sink(result);
    }
    setRecorded(true);
  }, [ctx]);
  const finish = useCallback((amended?: MiniGameResult) => {
    const s = st.current;
    if (s.finished) return;
    const result = s.told ? s.result : amended ?? s.result;
    if (!result) throw new Error('[guide] finish() before record(): call record(result) at the first Record');
    s.finished = true;
    done(result);
  }, [done]);
  return useMemo(() => ({ recorded, record, finish }), [recorded, record, finish]);
}
