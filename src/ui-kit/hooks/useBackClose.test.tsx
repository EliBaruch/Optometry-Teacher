import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { createServices } from '@core';
import { ServicesProvider } from '../context';
import { useBackClose } from './useBackClose';

let host: HTMLDivElement | null = null;
afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
});

function Overlay(props: { open: boolean; onBack: () => void }) {
  useBackClose(props.open, props.onBack);
  return props.open ? <div class="overlay" /> : null;
}

describe('useBackClose', () => {
  it('while active, system Back calls the handler instead of changing scene; inactive or unmounted it is not involved', () => {
    const services = createServices({ initialScene: 'hub' });
    services.router.go('gallery');
    const closeA = vi.fn();
    const closeB = vi.fn();
    host = document.createElement('div');
    document.body.appendChild(host);
    const show = (a: boolean, b: boolean, onA = closeA) =>
      act(() => render(<ServicesProvider services={services}><Overlay open={a} onBack={onA} /><Overlay open={b} onBack={closeB} /></ServicesProvider>, host!));

    show(true, false);
    expect(services.router.systemBack()).toBe(true);
    expect(closeA).toHaveBeenCalledTimes(1);
    expect(services.router.current.get().id).toBe('gallery'); // the scene did not change

    // Two overlays: the one opened last is asked first, and only it.
    show(true, true);
    expect(services.router.systemBack()).toBe(true);
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).toHaveBeenCalledTimes(1);

    // The latest handler is used without re-registering (so order is kept across re-renders).
    const fresh = vi.fn();
    show(true, false, fresh);
    services.router.systemBack();
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(closeA).toHaveBeenCalledTimes(1);

    // Closed: Back is the router's again.
    show(false, false);
    expect(services.router.systemBack()).toBe(true);
    expect(services.router.current.get().id).toBe('hub');
    expect(fresh).toHaveBeenCalledTimes(1);

    // Unmounted while open: the handler is gone too.
    services.router.go('gallery');
    show(true, false);
    act(() => render(null, host!));
    services.router.systemBack();
    expect(services.router.current.get().id).toBe('hub');
    expect(closeA).toHaveBeenCalledTimes(1);
  });

  it('is a no-op outside a services provider', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    expect(() => act(() => render(<Overlay open onBack={() => {}} />, host!))).not.toThrow();
  });
});
