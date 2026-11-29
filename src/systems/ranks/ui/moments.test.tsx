import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import { createServices, type GameServices } from '@core';
import ranks from '../index';
import { levelInfo, xpAtLevel } from '../model/ladder';

/**
 * The promotion ceremony covers the whole screen and is not a ui-kit Modal: the browser / Android
 * Back button must close it (like Escape), never walk out of the scene underneath.
 */

let services: GameServices;
let uninstall: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  services = createServices({ initialScene: 'hub' });
  uninstall = ranks.install(services) ?? (() => {});
});
afterEach(() => {
  uninstall();
  vi.useRealTimers();
});

/** Enough XP for the first promotion to a new rank. */
function promote() {
  let level = 2;
  while (levelInfo(xpAtLevel(level)).rankIndex === levelInfo(0).rankIndex) level++;
  act(() => services.bus.emit('xp:grant', { amount: xpAtLevel(level) + 1, reason: 'test' }));
  act(() => void vi.advanceTimersByTime(1200));
}
const ceremony = () => document.querySelector('.rk-ceremony');

describe('promotion ceremony: system Back', () => {
  it('closes the ceremony and leaves the scene alone', () => {
    services.router.go('career');
    promote();
    expect(ceremony()).not.toBeNull();
    act(() => void expect(services.router.systemBack()).toBe(true));
    expect(ceremony()?.classList.contains('is-leaving')).toBe(true);
    expect(services.router.current.get().id).toBe('career'); // not back on the hub
    act(() => void vi.advanceTimersByTime(600));
    expect(ceremony()).toBeNull();
    // Gone: the next Back is an ordinary one.
    act(() => void services.router.systemBack());
    expect(services.router.current.get().id).toBe('hub');
  });

  it('on the hub, where Back would leave the game, it only closes the ceremony', () => {
    promote();
    expect(ceremony()).not.toBeNull();
    let handled = false;
    act(() => void (handled = services.router.systemBack()));
    expect(handled).toBe(true); // false would let the gesture leave the page
    act(() => void vi.advanceTimersByTime(600));
    expect(ceremony()).toBeNull();
    expect(services.router.systemBack()).toBe(false);
  });
});
