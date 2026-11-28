import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { buildFindings, createSaveService, createServices, memoryStorage, type ClinicalCase, type SceneModule } from '@core';
import { ServicesProvider } from '@ui-kit';
import { claimPlay, holdClockWhileHidden, keepSaveSafe } from './lifecycle';
import { Shell } from './Shell';
import { APP_TEXT } from './strings';

const kase: ClinicalCase = {
  id: 'k', difficulty: 2, tags: [], chiefComplaint: '', history: [], findings: buildFindings(40), essentialTests: [], helpfulTests: [],
  diagnosis: 'd', differentials: [], urgency: 'emergency', management: '', teachingPoints: [], emergency: { timeLimitSec: 60 },
  patient: { name: 'P', age: 40, sex: 'X', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
};

/** A stand-in document/window pair whose visibility the test controls. */
function fakePage() {
  const doc = Object.assign(new EventTarget(), { hidden: false }) as unknown as Document & { hidden: boolean };
  const win = Object.assign(new EventTarget(), { localStorage: {} }) as unknown as Window;
  const setHidden = (hidden: boolean) => {
    (doc as { hidden: boolean }).hidden = hidden;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { doc, win, setHidden };
}

describe('page lifecycle', () => {
  it('holds the case clock while the tab is hidden, so a timed case cannot expire in the background', () => {
    let t = 1_000;
    const services = createServices({ now: () => t });
    const { doc, win, setHidden } = fakePage();
    const off = holdClockWhileHidden(services, doc, win);
    services.session.start(kase, 'code-red');
    t += 20_000;
    setHidden(true);
    t += 600_000; // ten minutes in another app; the limit is 60 s
    expect(services.session.elapsedSec()).toBe(20);
    setHidden(false);
    expect(services.session.held()).toBe(false);
    t += 5_000;
    expect(services.session.elapsedSec()).toBe(25);
    // The page being put away (reload, close, bfcache) holds it too, and coming back releases it.
    win.dispatchEvent(new Event('pagehide'));
    t += 100_000;
    expect(services.session.elapsedSec()).toBe(25);
    win.dispatchEvent(new Event('pageshow'));
    t += 1_000;
    expect(services.session.elapsedSec()).toBe(26);
    off();
    setHidden(true);
    expect(services.session.held()).toBe(false);
  });

  it('a page that boots in the background starts held', () => {
    const services = createServices();
    const { doc, win } = fakePage();
    (doc as { hidden: boolean }).hidden = true;
    holdClockWhileHidden(services, doc, win);
    expect(services.session.held()).toBe(true);
  });

  it('writes pending saves when the page is hidden or closed, after the plugins’ own handlers', () => {
    vi.useFakeTimers();
    try {
      const storage = memoryStorage();
      const services = createServices({ storage });
      const { doc, win, setHidden } = fakePage();
      const coins = services.save.slot('eco', { coins: 0 });
      // A plugin that notes "last seen" as the page goes away (registered before keepSaveSafe, as at boot).
      win.addEventListener('pagehide', () => coins.update((v) => ({ coins: v.coins + 1 })));
      keepSaveSafe(services, doc, win);
      coins.set({ coins: 120 }); // the last reward, still inside the debounce window
      expect(storage.getItem('lumen:eco')).toBeNull();
      setHidden(true);
      expect(JSON.parse(storage.getItem('lumen:eco')!).data.coins).toBe(120);
      win.dispatchEvent(new Event('pagehide'));
      expect(JSON.parse(storage.getItem('lumen:eco')!).data.coins).toBe(121); // the plugin's own last write made it too
    } finally {
      vi.useRealTimers();
    }
  });

  it('adopts what another tab saved', () => {
    const storage = memoryStorage();
    const services = createServices({ storage });
    const { doc, win } = fakePage();
    keepSaveSafe(services, doc, win);
    const mine = services.save.slot('eco', { coins: 0 });
    createSaveService(storage, 0).slot('eco', { coins: 0 }).set({ coins: 77 }); // the other tab
    win.dispatchEvent(Object.assign(new Event('storage'), { key: 'lumen:eco', storageArea: win.localStorage }));
    expect(mine.get().coins).toBe(77);
    win.dispatchEvent(Object.assign(new Event('storage'), { key: 'lumen:eco', storageArea: {} })); // sessionStorage: not ours
    expect(mine.get().coins).toBe(77);
  });
});

describe('claimPlay: one tab owns the shift in progress', () => {
  /** A tiny Web Locks stand-in shared by "tabs". */
  function lockManager() {
    let held = false;
    const waiting: (() => void)[] = [];
    const grant = (cb: (lock: unknown) => unknown) => {
      held = true;
      void Promise.resolve(cb({})).then(() => {
        held = false;
        waiting.shift()?.();
      });
    };
    return {
      request(_name: string, options: { ifAvailable?: boolean }, cb: (lock: unknown) => unknown) {
        if (!held) grant(cb);
        else if (options.ifAvailable) void cb(null);
        else waiting.push(() => grant(cb));
        return Promise.resolve();
      },
    };
  }

  it('the first tab owns it; a second tab does not, until the first is gone', async () => {
    const locks = lockManager();
    expect(await claimPlay(() => undefined, { locks })).toBe(true);
    const later = vi.fn();
    expect(await claimPlay(later, { locks })).toBe(false);
    expect(later).not.toHaveBeenCalled(); // the first tab is still open
  });

  it('browsers without the Web Locks API always own it, and a failing API is treated the same', async () => {
    expect(await claimPlay(() => undefined, {})).toBe(true);
    expect(await claimPlay(() => undefined, { locks: { request: () => Promise.reject(new Error('denied')) } })).toBe(true);
    expect(await claimPlay(() => undefined, { locks: { request: () => { throw new Error('blocked'); } } })).toBe(true);
  });
});

describe('shell: a scene that crashes never leaves a blank page', () => {
  let host: HTMLDivElement;
  afterEach(() => {
    act(() => render(null, host));
    host.remove();
    vi.restoreAllMocks();
  });

  function shell(locale: 'en' | 'he', scenes: SceneModule[], storage = memoryStorage()) {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const services = createServices({ storage, initialScene: 'hub', locale });
    scenes.forEach((s) => services.registries.scenes.register(s));
    services.settings.update((s) => ({ ...s, reducedMotion: true }));
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<ServicesProvider services={services}><Shell /></ServicesProvider>, host));
    return services;
  }
  const Boom = () => { throw new Error('damaged save'); };
  const button = (action: string) => host.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;

  it('shows a recovery screen with a way back to the clinic', () => {
    const services = shell('en', [{ id: 'hub', component: () => <p>clinic</p> }, { id: 'career', component: Boom }]);
    expect(host.textContent).toContain('clinic');
    act(() => services.router.go('career'));
    const crash = host.querySelector('[data-testid="scene-crash"]')!;
    expect(crash.textContent).toContain(APP_TEXT.en.crashTitle);
    expect(crash.textContent).toContain(APP_TEXT.en.crashBody);
    act(() => button('back').click());
    expect(host.querySelector('[data-testid="scene-crash"]')).toBeNull();
    expect(host.textContent).toContain('clinic');
    expect(services.router.current.get().id).toBe('hub');
  });

  it('when the clinic itself cannot open, the save can be reset from the recovery screen (after a confirmation), keeping the settings', () => {
    const storage = memoryStorage();
    storage.setItem('lumen:sys:economy', JSON.stringify({ v: 1, data: { coins: 'NaN' } }));
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const services = shell('he', [{ id: 'hub', component: Boom }], storage);
    services.settings.update((s) => ({ ...s, playerName: 'נועה' }));
    const crash = host.querySelector('[data-testid="scene-crash"]')!;
    expect(crash.textContent).toContain(APP_TEXT.he.crashTitle);
    act(() => button('back').click()); // the clinic is the broken scene: still the recovery screen, not a blank page
    expect(host.querySelector('[data-testid="scene-crash"]')).not.toBeNull();
    act(() => button('reset').click());
    expect(host.textContent).toContain(APP_TEXT.he.crashConfirm);
    expect(storage.getItem('lumen:sys:economy')).not.toBeNull(); // nothing erased before the player confirms
    act(() => button('erase').click());
    expect(storage.getItem('lumen:sys:economy')).toBeNull();
    expect(JSON.parse(storage.getItem('lumen:settings')!).data.playerName).toBe('נועה');
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('a new route gets a fresh chance', () => {
    const services = shell('en', [{ id: 'hub', component: () => <p>clinic</p> }, { id: 'bad', component: Boom }, { id: 'good', component: () => <p>fine</p> }]);
    act(() => services.router.go('bad'));
    expect(host.querySelector('[data-testid="scene-crash"]')).not.toBeNull();
    act(() => services.router.go('good'));
    expect(host.querySelector('[data-testid="scene-crash"]')).toBeNull();
    expect(host.textContent).toContain('fine');
  });
});
