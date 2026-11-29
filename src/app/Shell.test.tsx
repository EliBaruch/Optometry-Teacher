import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { createServices, memoryStorage, signal, type Locale, type Signal } from '@core';
import { ServicesProvider } from '@ui-kit';
import { Shell } from './Shell';
import { APP_TEXT } from './strings';

/*
 * Boot paints the title before the rest of the game has loaded (see main.tsx). A player who leaves
 * the title in that moment waits on a calm placeholder, never on the "not installed" error.
 */
describe('shell while plugins are still loading', () => {
  let host: HTMLDivElement;
  afterEach(() => {
    act(() => render(null, host));
    host.remove();
    vi.restoreAllMocks();
  });

  function shell(locale: Locale, loading?: Signal<boolean>) {
    const services = createServices({ storage: memoryStorage(), initialScene: 'title', locale });
    services.registries.scenes.register({ id: 'title', component: () => <h1>title screen</h1> });
    services.settings.update((s) => ({ ...s, reducedMotion: true }));
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<ServicesProvider services={services}><Shell loading={loading} /></ServicesProvider>, host));
    return services;
  }
  const wait = () => host.querySelector('[data-testid="scene-wait"]');

  it('a route whose scene has not registered yet waits on a placeholder, then opens the scene when it arrives', () => {
    const loading = signal(true);
    const services = shell('en', loading);
    expect(host.textContent).toContain('title screen');
    act(() => services.router.go('hub'));
    expect(wait()).not.toBeNull();
    expect(wait()!.getAttribute('role')).toBe('status');
    expect(host.textContent).toContain(APP_TEXT.en.sceneLoading);
    expect(host.textContent).not.toContain('not installed');
    act(() => services.registries.scenes.register({ id: 'hub', component: () => <p>clinic hub</p> }));
    expect(wait()).toBeNull();
    expect(host.textContent).toContain('clinic hub');
    act(() => loading.set(false));
    expect(host.textContent).toContain('clinic hub');
  });

  it('the placeholder speaks Hebrew in the Hebrew edition', () => {
    const services = shell('he', signal(true));
    act(() => services.router.go('settings'));
    expect(wait()!.textContent).toContain(APP_TEXT.he.sceneLoading);
    expect(APP_TEXT.he.sceneLoading).toMatch(/[֐-׿]/);
  });

  it('once loading is over, a scene that never arrived is reported as missing', () => {
    const loading = signal(true);
    const services = shell('en', loading);
    act(() => services.router.go('hub'));
    expect(wait()).not.toBeNull();
    act(() => loading.set(false));
    expect(wait()).toBeNull();
    expect(host.textContent).toContain('Scene “hub” is not installed');
  });

  it('without a loading signal (everything registered up front) a missing scene is reported straight away', () => {
    const services = shell('en');
    act(() => services.router.go('hub'));
    expect(wait()).toBeNull();
    expect(host.textContent).toContain('Scene “hub” is not installed');
  });
});
