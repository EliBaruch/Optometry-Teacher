import { playSlot, type GameServices } from '@core';

/* Render-first boot (see main.tsx): what to paint before the rest of the game loads, and when to load it. */

/**
 * The scene plugins to paint before anything else loads, or null to load everything first.
 * Only a cold start on the title screen paints early: a save that holds a shift in progress (the
 * play slot, see core/play-state) must land back in the exam room, results or hub without the
 * title flashing first, so it waits for every plugin as before. Reading the slot is synchronous
 * and changes nothing; restoring it is still resumeShift's job.
 */
export function firstPaint(services: GameServices): string[] | null {
  if (services.router.current.get().id !== 'title') return null;
  try {
    if (playSlot(services).get() !== null) return null;
  } catch {
    return null;
  }
  return ['scenes/title'];
}

/** Resolves once the first frame has been painted (or soon, in a tab that is not being drawn). */
export function afterFirstFrame(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      resolve();
    };
    // rAF runs just before the paint; the task queued from it runs just after.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(go, 0));
    // Background tabs get no frames: never let that hold the game back.
    setTimeout(go, 500);
  });
}
