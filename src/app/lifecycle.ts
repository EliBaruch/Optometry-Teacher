import type { GameServices } from '@core';

/**
 * Page-lifecycle wiring owned by the composition root (core stays free of DOM globals).
 */

/**
 * The case clock only runs while the player can see the game: it is held whenever the tab or app
 * is in the background (and while the page is being put away), and released when it is shown again.
 */
export function holdClockWhileHidden(services: GameServices, doc: Document = document, win: Window = window): () => void {
  const sync = () => (doc.hidden ? services.session.hold('hidden') : services.session.release('hidden'));
  const away = () => services.session.hold('hidden');
  doc.addEventListener('visibilitychange', sync);
  win.addEventListener('pagehide', away);
  win.addEventListener('pageshow', sync);
  sync();
  return () => {
    doc.removeEventListener('visibilitychange', sync);
    win.removeEventListener('pagehide', away);
    win.removeEventListener('pageshow', sync);
  };
}

/**
 * Keep the save safe around the edges of a visit:
 *  - write everything still waiting in the debounce window when the page is hidden or closed, so
 *    the last reward is not lost when a tab is closed quickly (register this AFTER the plugins, so
 *    it runs after their own "page is going away" handlers);
 *  - when another tab writes the save, adopt its changes, so this tab never writes stale data
 *    over newer progress.
 */
export function keepSaveSafe(services: GameServices, doc: Document = document, win: Window = window): () => void {
  const flush = () => services.save.flush();
  const onVis = () => {
    if (doc.hidden) flush();
  };
  const onStorage = (e: StorageEvent) => {
    let ours = true;
    try {
      ours = e.storageArea == null || e.storageArea === win.localStorage;
    } catch {
      /* storage blocked: nothing to sync with */
    }
    if (ours) services.save.sync(e.key);
  };
  doc.addEventListener('visibilitychange', onVis);
  win.addEventListener('pagehide', flush);
  win.addEventListener('storage', onStorage);
  return () => {
    doc.removeEventListener('visibilitychange', onVis);
    win.removeEventListener('pagehide', flush);
    win.removeEventListener('storage', onStorage);
  };
}

interface LockManagerLike {
  request(name: string, options: { ifAvailable?: boolean }, cb: (lock: unknown) => unknown): Promise<unknown>;
}

/**
 * Only one open tab owns the shift in progress. The first tab holds a lock for as long as it lives;
 * a second tab opened meanwhile gets `false` (it must not restore the first tab's patient: the same
 * case could then be signed off twice) and `onLater` is called if the first tab goes away, so the
 * second can start keeping its own shift. Browsers without the Web Locks API always own it.
 */
export function claimPlay(onLater: () => void, nav: { locks?: LockManagerLike } = navigator as never): Promise<boolean> {
  const locks = nav.locks;
  if (!locks || typeof locks.request !== 'function') return Promise.resolve(true);
  const NAME = 'lumen:play';
  const forever = () => new Promise<void>(() => { /* held until the page goes away */ });
  return new Promise<boolean>((resolve) => {
    try {
      void locks
        .request(NAME, { ifAvailable: true }, (lock) => {
          if (lock) {
            resolve(true);
            return forever();
          }
          resolve(false);
          void locks.request(NAME, {}, () => {
            onLater();
            return forever();
          }).catch(() => undefined);
          return undefined;
        })
        .catch(() => resolve(true));
    } catch {
      resolve(true);
    }
  });
}
