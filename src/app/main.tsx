import { render } from 'preact';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
// Hebrew edition typography (unicode-range subsets: only downloaded when Hebrew glyphs render)
import '@fontsource-variable/heebo';
import { browserStorage, createServices, isLocale, isRtl, restorePlay, signal, trackPlay, type GameServices, type Locale } from '@core';
import { APP_TEXT } from './strings';
import { ServicesProvider } from '@ui-kit';
import { createAudio } from '@audio';
import { createFx } from '@render';
import { attachLearning, createLearning } from '@learning';
import { discoverPlugins, onlyScenes } from './discover';
import { afterFirstFrame, firstPaint } from './first-paint';
import { Shell } from './Shell';
import { dismissTopDialog, installBackGuard } from './history';
import { claimPlay, holdClockWhileHidden, keepSaveSafe } from './lifecycle';
import './app.css';

/**
 * Composition root — the ONLY place that knows concrete implementations.
 * Swap any adapter here (e.g. createAudio -> nullAudio) without touching modules.
 */
async function boot() {
  const root = document.getElementById('app')!;
  const fxLayer = document.getElementById('fx-layer')!;

  const locale = editionLocale();
  applyEdition(locale);
  const services = createServices({ storage: browserStorage(), seed: Date.now(), locale });
  services.audio = createAudio();
  services.fx = createFx(fxLayer, root, { reducedMotion: () => services.settings.get().reducedMotion });
  services.learning = createLearning(services.save, services.clock.now);
  attachLearning(services);

  const applySettings = () => {
    const s = services.settings.get();
    services.audio.setVolumes({ master: s.masterVolume, sfx: s.sfxVolume, music: s.musicVolume });
    document.documentElement.classList.toggle('reduced-motion', s.reducedMotion);
    document.documentElement.classList.toggle('high-contrast', s.highContrast);
  };
  services.settings.subscribe(applySettings);
  applySettings();

  const unlock = () => services.audio.unlock();
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  watchHostBadge();
  // The case clock never runs while the player cannot see the game (sandbox previews included).
  holdClockWhileHidden(services);
  const sandbox = new URLSearchParams(location.search).get('sandbox');
  if (sandbox) {
    const { mountSandbox } = await import('./sandbox/Sandbox');
    await mountSandbox(root, services, sandbox);
    (window as unknown as { __lumen: unknown }).__lumen = services;
    return;
  }

  // Render first: the opening screen paints from its own scene chunk, and everything else loads
  // right after that first frame instead of in front of it (see firstPaint).
  const loading = signal(true);
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    // Browser / Android Back stays inside the game (see ./history).
    installBackGuard({ history: window.history, target: window, onBack: () => services.router.systemBack(() => dismissTopDialog()) });
    render(
      <ServicesProvider services={services}>
        <Shell loading={loading} />
      </ServicesProvider>,
      root,
    );
  };

  const first = firstPaint(services);
  let skip: ReadonlySet<string> | undefined;
  if (first) {
    skip = (await discoverPlugins(services, { filter: onlyScenes(first) })).loaded;
    show();
    await afterFirstFrame();
  }
  const { report } = await discoverPlugins(services, { skip });
  console.info('[lumen] plugins', report);
  // Registered after the plugins so it runs after their own "page is going away" handlers.
  keepSaveSafe(services);
  await resumeShift(services);
  if (!services.registries.scenes.has(services.router.current.get().id)) {
    const fallback = services.registries.scenes.has('hub') ? 'hub' : services.registries.scenes.all()[0]?.id;
    if (fallback) services.router.replace(fallback);
  }
  loading.set(false);
  show();
  services.bus.emit('app:ready', {});
  // Debug handle for QA / e2e tests (set once every plugin is registered).
  (window as unknown as { __lumen: unknown }).__lumen = services;
}

/**
 * A shift in progress survives a reload: the run and the patient on the chair are kept in the save
 * as they change and put back here, and the player lands where they were (exam room with the clock
 * held, the results they were reading, the report of the run that had just ended, or the hub between
 * patients). Only the tab that owns the shift restores it: a second tab opened meanwhile starts clean
 * and takes over once the first is gone.
 */
async function resumeShift(services: GameServices) {
  const owner = await claimPlay(() => trackPlay(services));
  if (!owner) return;
  let restored: ReturnType<typeof restorePlay> = null;
  try {
    restored = restorePlay(services);
  } catch (err) {
    console.error('[lumen] could not restore the shift in progress', err);
  }
  trackPlay(services);
  if (!restored) return;
  const scenes = services.registries.scenes;
  if (restored.kind === 'exam' && scenes.has('exam')) services.router.replace('exam', { caseId: restored.caseId, modeId: restored.modeId });
  else if (restored.kind === 'results' && scenes.has('results')) {
    services.router.replace('results', { caseId: restored.caseId, modeId: restored.modeId, ...(restored.timeout ? { timeout: true } : {}) });
  } else if (restored.kind === 'summary' && scenes.has('run-summary')) {
    services.router.replace('run-summary', { modeId: restored.modeId, snapshot: restored.snapshot });
  } else if (scenes.has('hub')) services.router.replace('hub');
}

/**
 * Some hosts (e.g. Netlify's free-tier badge) inject a fixed overlay in the bottom-right corner.
 * Rather than hide their attribution, reserve a footer strip for it so it can never cover game UI.
 */
function watchHostBadge() {
  const selector = '#nl-badge-frame';
  const apply = () => {
    const badge = document.querySelector<HTMLElement>(selector);
    const h = badge ? Math.ceil(badge.getBoundingClientRect().height) : 0;
    document.documentElement.classList.toggle('has-host-badge', h > 0);
    document.documentElement.style.setProperty('--host-badge-h', `${h}px`);
  };
  apply();
  const sizes = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
  let watched: Element | null = null;
  const obs = new MutationObserver(() => {
    const badge = document.querySelector(selector);
    if (badge && badge !== watched) {
      watched = badge;
      sizes?.observe(badge);
    }
    apply();
  });
  obs.observe(document.body, { childList: true });
  window.addEventListener('resize', apply);
}

/** The edition is fixed at build time (VITE_LOCALE); `?lang=` overrides it for development. */
function editionLocale(): Locale {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  if (isLocale(fromUrl)) return fromUrl;
  const fromBuild = import.meta.env.VITE_LOCALE as unknown;
  return isLocale(fromBuild) ? fromBuild : 'en';
}

function applyEdition(locale: Locale) {
  const t = APP_TEXT[locale];
  const html = document.documentElement;
  html.lang = locale;
  html.dir = isRtl(locale) ? 'rtl' : 'ltr';
  document.title = t.title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', t.description);
  html.style.setProperty('--host-badge-text', JSON.stringify(t.badgeStrip));
}

void boot();
