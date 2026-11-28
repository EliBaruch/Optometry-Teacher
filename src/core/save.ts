import { signal, type Signal } from './signal';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys(): string[];
}

export function memoryStorage(): StorageAdapter {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    keys: () => [...m.keys()],
  };
}

export function browserStorage(): StorageAdapter {
  try {
    const ls = window.localStorage;
    const probe = '__probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return {
      getItem: (k) => ls.getItem(k),
      setItem: (k, v) => {
        try { ls.setItem(k, v); } catch { /* quota / private mode */ }
      },
      removeItem: (k) => ls.removeItem(k),
      keys: () => Object.keys(ls),
    };
  } catch {
    return memoryStorage();
  }
}

const PREFIX = 'lumen:';

interface Envelope<T> { v: number; data: T }

export interface SaveService {
  /**
   * A persisted, namespaced state slice. Each module owns its own namespace,
   * e.g. 'sys:economy'. `version` + `migrate` allow schema evolution per module.
   */
  slot<T>(namespace: string, initial: T, opts?: { version?: number; migrate?: (old: unknown, oldVersion: number) => T }): Signal<T>;
  exportAll(): string;
  importAll(json: string): void;
  resetAll(): void;
  /** Write every pending (debounced) change now: call when the page is being hidden or closed. */
  flush(): void;
  /**
   * Storage was changed from outside this service (another tab wrote `key`; no key = anything may
   * have changed): re-read the affected slots so this tab never writes stale data over newer progress.
   * A slot with a change of its own still waiting to be written keeps it (that write follows and wins).
   */
  sync(key?: string | null): void;
}

interface SlotEntry {
  sig: Signal<unknown>;
  /** Read the slot's value from storage (defaults filled in, wrong-typed fields replaced). */
  load(): unknown;
}

export function createSaveService(storage: StorageAdapter, debounceMs = 250): SaveService {
  const slots = new Map<string, SlotEntry>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const versions = new Map<string, number>();
  /** True while a slot is being set from storage: such a change must not be written back. */
  let adopting = false;

  const write = (ns: string) => {
    const entry = slots.get(ns);
    if (!entry) return;
    const env: Envelope<unknown> = { v: versions.get(ns) ?? 1, data: entry.sig.get() };
    storage.setItem(PREFIX + ns, JSON.stringify(env));
  };
  const cancel = (ns: string) => {
    clearTimeout(timers.get(ns));
    timers.delete(ns);
  };
  /** Replace a slot's in-memory value with what storage holds, without writing it back. */
  const adopt = (ns: string) => {
    const entry = slots.get(ns);
    if (!entry) return;
    const next = entry.load();
    if (same(next, entry.sig.get())) return;
    adopting = true;
    try {
      entry.sig.set(next);
    } finally {
      adopting = false;
    }
  };

  const service: SaveService = {
    slot<T>(namespace: string, initial: T, opts?: { version?: number; migrate?: (old: unknown, oldVersion: number) => T }) {
      const existing = slots.get(namespace);
      if (existing) return existing.sig as Signal<T>;
      const version = opts?.version ?? 1;
      versions.set(namespace, version);
      const load = (): T => {
        const raw = storage.getItem(PREFIX + namespace);
        if (!raw) return initial;
        try {
          const env = JSON.parse(raw) as Envelope<T> | null;
          if (!env || typeof env !== 'object') return initial;
          if (env.v === version) return mergeDefaults(initial, env.data);
          if (opts?.migrate) return opts.migrate(env.data, env.v);
        } catch {
          /* corrupted — start fresh */
        }
        return initial;
      };
      const sig = signal<T>(load());
      sig.subscribe(() => {
        if (adopting) return;
        cancel(namespace);
        if (debounceMs <= 0) write(namespace);
        else timers.set(namespace, setTimeout(() => { timers.delete(namespace); write(namespace); }, debounceMs));
      });
      slots.set(namespace, { sig: sig as Signal<unknown>, load });
      return sig;
    },
    exportAll() {
      service.flush();
      const out: Record<string, unknown> = {};
      for (const k of storage.keys()) if (k.startsWith(PREFIX)) out[k] = storage.getItem(k);
      return JSON.stringify(out);
    },
    importAll(json) {
      const data = JSON.parse(json) as Record<string, string>;
      for (const [k, v] of Object.entries(data)) {
        if (!k.startsWith(PREFIX)) continue;
        // The imported record replaces whatever this slot was about to write.
        cancel(k.slice(PREFIX.length));
        storage.setItem(k, v);
      }
      service.sync();
    },
    resetAll() {
      // Nothing still queued may land after the wipe, and live slots go back to their defaults so a
      // later write from this page can never resurrect the erased progress.
      for (const ns of [...timers.keys()]) cancel(ns);
      for (const k of storage.keys()) if (k.startsWith(PREFIX)) storage.removeItem(k);
      service.sync();
    },
    flush() {
      for (const ns of [...timers.keys()]) {
        cancel(ns);
        write(ns);
      }
    },
    sync(key) {
      if (key != null) {
        if (!key.startsWith(PREFIX)) return;
        const ns = key.slice(PREFIX.length);
        if (!timers.has(ns)) adopt(ns);
        return;
      }
      for (const ns of slots.keys()) if (!timers.has(ns)) adopt(ns);
    },
  };
  return service;
}

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A saved value shaped like `initial`: fields added to `initial` after the save was written are
 * filled in, and a field whose saved value has the wrong type (a hand-edited or foreign save)
 * falls back to its default instead of breaking the module that reads it. Applied through nested
 * objects; unknown keys are kept (records keyed by id, optional fields). A `null`/absent default
 * says nothing about the type, so whatever was saved for it is kept.
 */
export function mergeDefaults<T>(initial: T, saved: unknown): T {
  if (initial === null || initial === undefined) return (saved === undefined ? initial : saved) as T;
  if (Array.isArray(initial)) return (Array.isArray(saved) ? saved : initial) as T;
  if (typeof initial === 'object') {
    if (!isRecord(saved)) return initial;
    const out: Record<string, unknown> = { ...saved };
    for (const [k, def] of Object.entries(initial as Record<string, unknown>)) out[k] = k in saved ? mergeDefaults(def, saved[k]) : def;
    return out as T;
  }
  if (typeof initial === 'number') return (typeof saved === 'number' && Number.isFinite(saved) ? saved : initial) as T;
  return (typeof saved === typeof initial ? saved : initial) as T;
}
