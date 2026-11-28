import { signal, type ReadSignal } from './signal';
import type { EventBus } from './events';

export interface Route {
  id: string;
  params: Record<string, unknown>;
}

export type BackInterceptor = (stage: 'overlay' | 'scene') => boolean;

export interface Router {
  current: ReadSignal<Route>;
  go(id: string, params?: Record<string, unknown>): void;
  /** Replace current route without pushing history */
  replace(id: string, params?: Record<string, unknown>): void;
  back(): void;
  /**
   * Let a scene answer the SYSTEM Back gesture (browser / Android Back button) itself. The handler
   * is asked twice at most and returns true when it dealt with the gesture:
   *  - 'overlay': close whatever the scene has open on top of itself (an instrument, a board);
   *  - 'scene':   the scene's own answer to "go back" (the exam room asks "leave?" instead of walking out).
   * The most recently added handler is asked first. Returns the remover.
   */
  intercept(handler: BackInterceptor): () => void;
  /**
   * The system Back gesture, in order: the scenes' overlays, then `dismiss` (the host's generic
   * "close the top dialog"), then the scenes' own answer, then the previous scene; from a scene
   * with nothing behind it, the hub. Returns false when there is nowhere to go inside the game
   * (title or hub with an empty history), so the host may let the gesture leave the page.
   */
  systemBack(dismiss?: () => boolean): boolean;
}

/** Scenes that have nothing behind them: Back from here leaves the game. */
const ROOT_SCENES: readonly string[] = ['title', 'hub'];
/** The clinic lobby. Going there is "going home": it never piles up on top of where the player has been. */
const HOME = 'hub';
/** Scenes of a patient visit. Once left for the lobby they are over: Back never leads into them again. */
const VISIT_SCENES: readonly string[] = ['exam', 'results', 'run-summary'];

export function createRouter(bus: EventBus, initial: Route = { id: 'title', params: {} }): Router {
  const current = signal<Route>(initial);
  const stack: Route[] = [];
  const interceptors: BackInterceptor[] = [];
  const set = (r: Route) => {
    current.set(r);
    bus.emit('scene:changed', { id: r.id, params: r.params });
  };
  return {
    current,
    go(id, params = {}) {
      const from = current.get();
      if (id === HOME) {
        // Home again: forget everything since the last time the player was there (a finished visit,
        // the pages opened from it), so Back from the lobby can never re-open a patient who has left.
        const last = stack.map((r) => r.id).lastIndexOf(HOME);
        if (last >= 0) stack.length = last;
        else if (from.id !== HOME && !VISIT_SCENES.includes(from.id)) stack.push(from);
      } else {
        stack.push(from);
        if (stack.length > 50) stack.shift();
      }
      set({ id, params });
    },
    replace(id, params = {}) {
      set({ id, params });
    },
    back() {
      const prev = stack.pop();
      set(prev ?? { id: 'hub', params: {} });
    },
    intercept(handler) {
      interceptors.push(handler);
      return () => {
        const i = interceptors.lastIndexOf(handler);
        if (i >= 0) interceptors.splice(i, 1);
      };
    },
    systemBack(dismiss) {
      const ask = (stage: 'overlay' | 'scene'): boolean => {
        for (let i = interceptors.length - 1; i >= 0; i--) {
          try {
            if (interceptors[i]!(stage)) return true;
          } catch (err) {
            console.error('[router] back interceptor threw', err);
          }
        }
        return false;
      };
      if (ask('overlay')) return true;
      try {
        if (dismiss?.()) return true;
      } catch (err) {
        console.error('[router] dismiss threw', err);
      }
      if (ask('scene')) return true;
      const prev = stack.pop();
      if (prev) {
        set(prev);
        return true;
      }
      if (ROOT_SCENES.includes(current.get().id)) return false;
      set({ id: 'hub', params: {} });
      return true;
    },
  };
}
