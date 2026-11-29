import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { createServices, type GameServices } from '@core';
import { ServicesProvider } from '@ui-kit';
import economy from '../index';
import { economyFor, type Economy } from '../store';
import { CrateOpening } from './CrateOpening';

/**
 * The crate theatre is a full-screen overlay, not a ui-kit Modal: the browser / Android Back button
 * must do what Escape does (skip the shake, otherwise leave the theatre), never change scene.
 */

let host: HTMLDivElement;
let services: GameServices;
let store: Economy;
let uninstall: () => void;
let closed: number;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
  services = createServices({ initialScene: 'hub', seed: 'crates' });
  uninstall = economy.install(services) ?? (() => {});
  store = economyFor(services);
  store.earnCrate('case', 'test');
  store.earnCrate('case', 'test');
  services.router.go('boutique');
  closed = 0;
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
  uninstall();
  vi.useRealTimers();
});

const Theatre = () => (closed ? null : <CrateOpening services={services} store={store} onClose={() => { closed++; show(); }} />);
function show() {
  act(() => render(<ServicesProvider services={services}><Theatre /></ServicesProvider>, host));
}
const theatre = () => document.querySelector('.eco-open');
const back = () => {
  let handled = false;
  act(() => void (handled = services.router.systemBack()));
  return handled;
};

describe('crate opening: system Back', () => {
  it('closes the theatre and stays in the boutique', () => {
    show();
    expect(theatre()).not.toBeNull();
    expect(back()).toBe(true);
    expect(closed).toBe(1);
    expect(theatre()).toBeNull();
    expect(services.router.current.get().id).toBe('boutique');
    expect(store.state.get().crates).toHaveLength(2); // nothing was opened
    // The theatre is gone: Back is an ordinary Back again.
    back();
    expect(services.router.current.get().id).toBe('hub');
  });

  it('during the shake it skips to the reveal, like Escape, and never loses the crate', () => {
    show();
    act(() => (document.querySelector('.eco-open [data-autofocus]') as HTMLElement).click()); // Open
    expect(theatre()?.className).toContain('shaking');
    expect(back()).toBe(true); // skips the shake
    expect(closed).toBe(0);
    act(() => void vi.advanceTimersByTime(600)); // the burst plays out, the drop is revealed
    expect(store.state.get().crates).toHaveLength(1);
    expect(store.state.get().cratesOpened).toBe(1);
    expect(back()).toBe(true); // now it leaves the theatre
    expect(closed).toBe(1);
    expect(services.router.current.get().id).toBe('boutique');
  });
});
