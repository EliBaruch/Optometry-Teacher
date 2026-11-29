import type { CaseText, ClinicalCase, Diagnosis, DiagnosisText, GameServices, Locale, MiniGameModule, ModeModule, SceneModule, SystemModule } from '@core';
import { applyCaseText, applyDiagnosisText } from '@core';
import { DISABLED_PLUGINS } from './plugins.config';

type Mod = Record<string, unknown>;
type Loader = () => Promise<Mod>;

/*
 * Plugins are discovered by folder convention and loaded independently:
 * a plugin that fails to load or register is logged and skipped — it can
 * never take the rest of the game down with it.
 */
/** Localised content overlays: src/content/<locale>/{cases,diagnoses}/**. English needs none. */
const TEXT_GLOBS: Partial<Record<Locale, { cases: Record<string, () => Promise<Mod>>; diagnoses: Record<string, () => Promise<Mod>> }>> = {
  he: {
    cases: import.meta.glob<Mod>(['../content/he/cases/**/*.ts', '!**/*.test.ts']),
    diagnoses: import.meta.glob<Mod>(['../content/he/diagnoses/**/*.ts', '!**/*.test.ts']),
  },
};

async function loadText<T>(globs: Record<string, () => Promise<Mod>>): Promise<T[]> {
  const settled = await Promise.allSettled(Object.values(globs).map((l) => l()));
  return settled.flatMap((r) => {
    if (r.status === 'rejected') { console.error('[discover] text overlay failed to load', r.reason); return []; }
    const exp = r.value.default;
    return exp === undefined ? [] : ((Array.isArray(exp) ? exp : [exp]) as T[]);
  });
}

const GLOBS = {
  diagnoses: import.meta.glob<Mod>(['../content/diagnoses/**/*.ts', '!**/*.test.ts']),
  cases: import.meta.glob<Mod>(['../content/cases/**/*.ts', '!**/*.test.ts']),
  minigames: import.meta.glob<Mod>(['../minigames/*/index.ts', '../minigames/*/index.tsx']),
  scenes: import.meta.glob<Mod>(['../scenes/*/index.ts', '../scenes/*/index.tsx']),
  modes: import.meta.glob<Mod>('../modes/*/index.ts'),
  systems: import.meta.glob<Mod>(['../systems/*/index.ts', '../systems/*/index.tsx']),
};

export type PluginKind = keyof typeof GLOBS;

/** "../minigames/tonometry/index.ts" -> "minigames/tonometry" */
export function pluginKey(path: string): string {
  return path.replace(/^\.\.\//, '').replace(/\/index\.tsx?$/, '').replace(/\.tsx?$/, '');
}

function enabled(path: string): boolean {
  if (/\.test\.tsx?$/.test(path)) return false;
  const key = pluginKey(path);
  return !DISABLED_PLUGINS.some((d) => key === d || key.startsWith(d + '/'));
}

type Entry = [path: string, loader: Loader];

/** The enabled plugins of one kind that this call should load. */
function pick(kind: PluginKind, only: ((key: string) => boolean) | undefined, skip: ReadonlySet<string>): Entry[] {
  return Object.entries(GLOBS[kind] as Record<string, Loader>).filter(([p]) => {
    if (!enabled(p)) return false;
    const key = pluginKey(p);
    return !skip.has(key) && (!only || only(key));
  });
}

async function load<T>(entries: Entry[]): Promise<{ key: string; item: T }[]> {
  const settled = await Promise.allSettled(entries.map(([, loader]) => loader()));
  const out: { key: string; item: T }[] = [];
  settled.forEach((res, i) => {
    const key = pluginKey(entries[i]![0]);
    if (res.status === 'rejected') {
      console.error(`[discover] plugin ${key} failed to load`, res.reason);
      return;
    }
    const exp = res.value.default;
    if (exp === undefined) return; // helper file without default export
    for (const item of (Array.isArray(exp) ? exp : [exp]) as T[]) out.push({ key, item });
  });
  return out;
}

function safely(key: string, fn: () => void) {
  try {
    fn();
  } catch (err) {
    console.error(`[discover] failed to register ${key}`, err);
  }
}

export interface DiscoveryReport {
  minigames: number;
  systems: number;
  scenes: number;
  modes: number;
  cases: number;
  diagnoses: number;
}

export interface DiscoverOptions {
  /** Restrict which plugins load (sandbox, first paint). A kind left out loads in full. */
  filter?: Partial<Record<PluginKind, (key: string) => boolean>>;
  /**
   * Plugin keys an earlier call already loaded (its `loaded`): they are not loaded or registered
   * again. Boot paints the first scene from a small call, then loads the remainder with this.
   */
  skip?: ReadonlySet<string>;
}

const NONE = (): boolean => false;

/** Only the scene plugins with these keys (e.g. 'scenes/title'): what boot needs to paint the first screen. */
export function onlyScenes(keys: readonly string[]): DiscoverOptions['filter'] {
  return { scenes: (k) => keys.includes(k), diagnoses: NONE, cases: NONE, minigames: NONE, modes: NONE, systems: NONE };
}

export async function discoverPlugins(services: GameServices, opts: DiscoverOptions = {}) {
  const r = services.registries;
  const f = opts.filter ?? {};
  const skip = opts.skip ?? new Set<string>();
  const picked = Object.fromEntries((Object.keys(GLOBS) as PluginKind[]).map((k) => [k, pick(k, f[k], skip)])) as Record<PluginKind, Entry[]>;
  /** Every plugin key this call tried to load (loaded or failed), plus `skip`: pass it on as the next call's `skip`. */
  const loaded = new Set<string>(skip);
  Object.values(picked).forEach((entries) => entries.forEach(([p]) => loaded.add(pluginKey(p))));
  // Localised editions rewrite the words of each case/diagnosis by id; clinical data stays shared.
  // The overlays load alongside the plugins (not after them), and only when this call has content to dress.
  const text = TEXT_GLOBS[services.locale];
  const noText: [CaseText[], DiagnosisText[]] = [[], []];
  const [dx, cs, mg, sc, md, sn, [ct, dt]] = await Promise.all([
    load<Diagnosis>(picked.diagnoses),
    load<ClinicalCase>(picked.cases),
    load<MiniGameModule>(picked.minigames),
    load<SceneModule>(picked.scenes),
    load<ModeModule>(picked.modes),
    load<SystemModule>(picked.systems),
    text && picked.cases.length + picked.diagnoses.length > 0
      ? Promise.all([loadText<CaseText>(text.cases), loadText<DiagnosisText>(text.diagnoses)])
      : Promise.resolve(noText),
  ]);
  const caseText = new Map<string, CaseText>();
  const dxText = new Map<string, DiagnosisText>();
  ct.forEach((t) => caseText.set(t.id, t));
  dt.forEach((t) => dxText.set(t.id, t));
  dx.forEach(({ key, item }) => safely(key, () => r.diagnoses.register(dxText.has(item.id) ? applyDiagnosisText(item, dxText.get(item.id)!) : item)));
  cs.forEach(({ key, item }) => safely(key, () => r.cases.register(caseText.has(item.id) ? applyCaseText(item, caseText.get(item.id)!) : item)));
  mg.forEach(({ key, item }) => safely(key, () => r.minigames.register(item)));
  const uninstalls: (() => void)[] = [];
  md.forEach(({ key, item }) =>
    safely(key, () => {
      r.modes.register(item);
      if (item.install) uninstalls.push(item.install(services));
    }),
  );
  sn.forEach(({ key, item }) =>
    safely(key, () => {
      r.systems.register(item);
      uninstalls.push(item.install(services));
    }),
  );
  // Scenes last: a route already waiting for its scene (see Shell) then opens with every mode,
  // system widget and hub entry in place, rather than filling in after it.
  sc.forEach(({ key, item }) => safely(key, () => r.scenes.register(item)));
  const report: DiscoveryReport = {
    minigames: r.minigames.all().length,
    systems: r.systems.all().length,
    scenes: r.scenes.all().length,
    modes: r.modes.all().length,
    cases: r.cases.all().length,
    diagnoses: r.diagnoses.all().length,
  };
  return { report, loaded: loaded as ReadonlySet<string>, uninstall: () => uninstalls.forEach((u) => u()) };
}
