import { useEffect } from 'preact/hooks';
import type { MiniGameContext } from '@core';

/**
 * Tell the host whenever a mini-game's how-to overlay is on screen, so the exam room can hold the
 * case clock (a first lesson must never eat an emergency countdown). Every mini-game calls this once
 * with its "tutorial is open" flag; closing the overlay, or unmounting the game with it still open,
 * reports it closed. A no-op where the host does not listen (arcade practice).
 */
export function useTutorialPause(ctx: Pick<MiniGameContext, 'onTutorial'> | undefined, open: boolean): void {
  const notify = ctx?.onTutorial;
  useEffect(() => {
    if (!open || !notify) return;
    notify(true);
    return () => notify(false);
  }, [open, notify]);
}
