import { describe, expect, it } from 'vitest';
import { createServices, memoryStorage, PLAY_SLOT, PLAY_VERSION } from '@core';
import { firstPaint } from './first-paint';

/* Boot paints the title before loading the rest only when that cannot flash the title over a shift in progress. */
describe('firstPaint', () => {
  it('a cold start on the title paints the title scene alone first', () => {
    expect(firstPaint(createServices({ storage: memoryStorage() }))).toEqual(['scenes/title']);
  });

  it('a save holding a shift in progress loads everything first, so the player lands back where they were', () => {
    const storage = memoryStorage();
    storage.setItem(`lumen:${PLAY_SLOT}`, JSON.stringify({ v: PLAY_VERSION, data: { at: 1, run: null, session: null, summary: { modeId: 'shift' } } }));
    const services = createServices({ storage });
    expect(firstPaint(services)).toBeNull();
    // Only read: nothing is restored or written by the check.
    expect(services.run.state.get()).toBeNull();
    expect(storage.getItem(`lumen:${PLAY_SLOT}`)).toContain('"summary"');
  });

  it('a first route other than the title loads everything first', () => {
    expect(firstPaint(createServices({ storage: memoryStorage(), initialScene: 'hub' }))).toBeNull();
  });
});
