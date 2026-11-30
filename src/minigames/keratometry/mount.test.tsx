import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import keratometry from './index';
import { makeScenario } from './practice';
import { report } from './report';

const TUT = 'lumen.keratometry.tutorial.v1';
const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const realRaf = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
const realCancel = globalThis.cancelAnimationFrame?.bind(globalThis) ?? ((id: number) => clearTimeout(id));
let rafs: Set<number>;

/** A regular with-the-rule cornea: K1 43.00 @ 180, K2 44.50 @ 090. */
const wtr = () => buildFindings(30, { keratometry: { OD: { k1: 43, k2: 44.5, axisK1: 180, mires: 'regular' }, OS: { k1: 43, k2: 44.5, axisK1: 180, mires: 'regular' } } });

function ctxFor(mode: 'case' | 'practice', over: Partial<MiniGameContext> = {}): MiniGameContext {
  const sc = makeScenario(createRng(3), 0.5);
  return { testId: 'keratometry', patient: sc.patient, findings: wtr(), mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion: true, locale: 'en', ...over };
}
const btn = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((x) => text.test(x.textContent ?? '') || text.test(x.getAttribute('aria-label') ?? ''));
const click = (host: HTMLElement, text: RegExp) => {
  const b = btn(host, text);
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};

beforeEach(() => {
  rafs = new Set();
  try { localStorage.setItem(TUT, '1'); } catch { /* ignore */ }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id: number = realRaf((t) => { rafs.delete(id); cb(t); });
    rafs.add(id);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); realCancel(id); });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

async function boot(c: MiniGameContext, done: (r: MiniGameResult) => void = () => {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const cleanup = keratometry.mount(host, c, done);
  await flush(60);
  const next = () => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
  const value = (id: string) => Number(host.querySelector(`#${id}`)!.getAttribute('aria-valuenow'));
  const axis = () => Number((host.querySelector('.kr-rotate__v')!.textContent ?? '').replace(/[^\d]/g, ''));
  /** Press a step button n times. */
  const press = async (label: RegExp, n: number) => {
    for (let i = 0; i < n; i++) click(host, label);
    await flush(10);
  };
  return { host, cleanup, next, value, axis, press };
}

describe('keratometry in the guidance shell', () => {
  it('Record is pressable from the first second, lists both eyes, and "Keep examining" loses nothing', async () => {
    const results: MiniGameResult[] = [];
    const { host, cleanup } = await boot(ctxFor('case'), (r) => results.push(r));
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.disabled).toBe(false);
    expect(record.getAttribute('aria-disabled')).toBeNull();
    record.click();
    await flush(20);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    click(host, /^Keep examining$/);
    await flush(20);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('"Record anyway" with nothing measured: charted at once, scored as not done, one Done', async () => {
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const c: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const { host, cleanup } = await boot(c, (r) => done.push(r));
    click(host, /Record findings/);
    await flush(20);
    click(host, /^Record anyway$/);
    await flush(40);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBe(0);
    expect(recorded[0]!.findings).toEqual(report(c.findings));
    expect(done).toHaveLength(0);
    expect(host.textContent).toContain('Findings recorded');
    expect(btn(host, /Back to the exam|^Finish$/)).toBeUndefined();
    click(host, /^Done$/);
    click(host, /^Done$/);
    await flush(20);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    cleanup();
  });

  it('a step is done when its result exists, never on the first touch (KER-2)', async () => {
    const { host, cleanup, next, value, axis, press } = await boot(ctxFor('practice'));
    expect(next()).toContain('Focus the mires');
    // Lock is pinned and explains what it still needs
    const lock = () => host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(lock().textContent).toContain('Lock OD reading');
    expect(lock().getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('First: Focus the mires');
    // one touch of Focus does not count: the ring is still doubled
    await press(/^Focus \+0\.1 mm$/, 1);
    expect(next()).toContain('Focus the mires');
    expect(next()).toContain('Still doubled');
    // walk the focus until it is actually sharp
    let guard = 0;
    while (next().includes('Focus the mires') && guard++ < 60) await press(value('kr-focus') > 2.9 ? /^Focus −0\.1 mm$/ : /^Focus \+0\.1 mm$/, 1);
    if (next().includes('Focus the mires')) {
      guard = 0;
      while (next().includes('Focus the mires') && guard++ < 60) await press(/^Focus −0\.1 mm$/, 1);
    }
    expect(next()).toContain('Find a principal meridian');
    // one rotation tick is not enough either
    await press(/^Rotate \+1°$/, 1);
    expect(next()).toContain('Find a principal meridian');
    guard = 0;
    while (next().includes('Find a principal meridian') && guard++ < 200) await press(/^Rotate \+1°$/, 1);
    expect([0, 90, 180].some((a) => Math.abs(axis() - a) <= 5)).toBe(true);
    expect(next()).toContain('Superimpose the plus signs');
    // the horizontal drum: one click does not fuse, reaching the meridian's K does
    const hTarget = axis() % 180 <= 5 || axis() >= 175 ? 43 : 44.5;
    await press(/Horiz.* \+0\.125 D$/, 1);
    expect(next()).toContain('Superimpose the plus signs');
    while (value('kr-h') < hTarget - 0.01) await press(/Horiz.* \+0\.125 D$/, 1);
    while (value('kr-h') > hTarget + 0.01) await press(/Horiz.* −0\.125 D$/, 1);
    expect(next()).toContain('Superimpose the minus signs');
    const vTarget = hTarget === 43 ? 44.5 : 43;
    while (value('kr-v') < vTarget - 0.01) await press(/Vert.* \+0\.125 D$/, 1);
    while (value('kr-v') > vTarget + 0.01) await press(/Vert.* −0\.125 D$/, 1);
    expect(next()).toContain('Grade the mires');
    click(host, /^Regular$/);
    await flush(10);
    expect(next()).toContain('Lock the reading');
    expect(lock().getAttribute('aria-disabled')).toBeNull();
    lock().click();
    await flush(10);
    // no automatic eye change: the hand-over is offered in words
    expect(next()).toContain('Now the left eye');
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OD');
    expect(btn(host, /^Re-measure OD$/)).toBeTruthy();
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(10);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OS');
    expect(next()).toContain('Focus the mires');
    // Record now lists only the left eye
    click(host, /Record findings/);
    await flush(20);
    const gate = host.querySelector('[data-testid="guide-gate"]')!.textContent ?? '';
    expect(gate).toContain('Left eye');
    expect(gate).not.toContain('Right eye');
    cleanup();
  }, 30_000);

  it('the how-to opens the first time, and the "How to" button reopens it at any time', async () => {
    try { localStorage.removeItem(TUT); } catch { /* ignore */ }
    const { host, cleanup } = await boot(ctxFor('practice'));
    expect(host.querySelector('.kr-card--tut')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(20);
    expect(host.querySelector('.kr-card--tut')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(20);
    expect(host.querySelector('.kr-card--tut')).toBeTruthy();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, OD | OS not mirrored', async () => {
    const { host, cleanup, next } = await boot(ctxFor('practice', { locale: 'he' }));
    expect(next()).toContain('חדדו את המירות');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    cleanup();
  });

  it('unmounts leaving nothing running', async () => {
    const { host, cleanup } = await boot(ctxFor('practice'));
    expect(host.querySelector('.kr-root')).toBeTruthy();
    cleanup();
    await flush(40);
    expect(host.innerHTML).toBe('');
    expect(host.classList.contains('kr-host')).toBe(false);
    expect(rafs.size).toBe(0);
  });
});
