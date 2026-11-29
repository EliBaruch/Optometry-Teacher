import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { makeScenario } from './practice';
import retinoscopy from './index';

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let rafs: Set<number>;
let observers: { disconnected: boolean }[];
const realRaf = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
const realCancel = globalThis.cancelAnimationFrame?.bind(globalThis) ?? ((id: number) => clearTimeout(id));

function ctxFor(mode: 'case' | 'practice', reducedMotion = false): MiniGameContext {
  const sc = makeScenario(createRng(3), 0.5);
  return { testId: 'retinoscopy', patient: sc.patient, findings: sc.findings, mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion, locale: 'en' };
}
const click = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};

beforeEach(() => {
  rafs = new Set();
  observers = [];
  try { localStorage.setItem('lumen.retinoscopy.tutorial.v1', '1'); } catch { /* ignore */ }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id: number = realRaf((t) => { rafs.delete(id); cb(t); });
    rafs.add(id);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); realCancel(id); });
  vi.stubGlobal('ResizeObserver', class { rec = { disconnected: false }; constructor() { observers.push(this.rec); } observe() {} unobserve() {} disconnect() { this.rec.disconnected = true; } });
  // jsdom has no canvas: give the painter a null context (it must cope)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('retinoscopy mount / cleanup', () => {
  it('mounts, shows the instrument, and unmounts leaving nothing running', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const errors = vi.spyOn(console, 'error');
    const cleanup = retinoscopy.mount(host, ctxFor('practice'), () => {});
    await flush(80);
    expect(host.querySelector('.rt-root')).toBeTruthy();
    expect(host.querySelector('[role="slider"][aria-label="Trial lens power"]')).toBeTruthy();
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
    cleanup();
    await flush(30);
    expect(host.innerHTML).toBe('');
    expect(host.classList.contains('rt-host')).toBe(false);
    expect(rafs.size).toBe(0);
    expect(observers.every((o) => o.disconnected)).toBe(true);
    expect(errors).not.toHaveBeenCalled();
  });

  it('case mode: records the true chart and calls done exactly once', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const findings = buildFindings(30, { refraction: { OD: { sphere: -1.5, cylinder: -0.5, axis: 90 } } });
    const results: MiniGameResult[] = [];
    const ctx = { ...ctxFor('case'), findings };
    const cleanup = retinoscopy.mount(host, ctx, (r) => results.push(r));
    await flush(80);
    // measure OD the quick way: claim no reflex (a legal, if wrong, endpoint) then record
    click(host, /^No reflex$/);
    await flush(40);
    click(host, /Confirm: no reflex/);
    await flush(30);
    // the left eye is untouched: Record does not end the test silently, it says what is missing
    click(host, /Record findings/);
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Still to do');
    expect(gate.textContent).toContain('Left eye');
    expect(gate.textContent).not.toContain('Right eye');
    expect(results).toHaveLength(0);
    click(host, /^Record anyway$/);
    await flush(60);
    click(host, /^Done$/);
    click(host, /^Done$/);
    await flush(30);
    expect(results).toHaveLength(1);
    expect(results[0]!.testId).toBe('retinoscopy');
    expect(results[0]!.findings.find((x) => x.label === 'Ret' && x.eye === 'OD')!.value).toBe('−1.50 −0.50 × 090');
    expect(results[0]!.accuracy).toBeLessThan(0.4);
    cleanup();
  });

  it('Record is pressable from the first second, lists both eyes, and "Keep examining" loses nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const results: MiniGameResult[] = [];
    const cleanup = retinoscopy.mount(host, ctxFor('case'), (r) => results.push(r));
    await flush(80);
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.disabled).toBe(false);
    expect(record.getAttribute('aria-disabled')).toBeNull();
    record.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    click(host, /^Keep examining$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('.rt-overlay')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('the result reaches the host at the first Record, before the review is closed', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const cleanup = retinoscopy.mount(host, ctx, (r) => done.push(r));
    await flush(80);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    // the review is open, nothing has been closed, and the host already holds the result
    expect(host.querySelector('.rt-card--db')).toBeTruthy();
    expect(recorded).toHaveLength(1);
    expect(done).toHaveLength(0);
    expect(host.textContent).toContain('Findings recorded');
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    expect(recorded).toHaveLength(1);
    cleanup();
  });

  it('guidance follows the test: reflex first, each meridian, the working distance, then the other eye', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = retinoscopy.mount(host, ctxFor('practice', true), () => {});
    await flush(80);
    const next = () => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
    const btn = (text: RegExp) => [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
    expect(next()).toContain('Describe the reflex');
    expect(next()).toContain('No reflex');
    click(host, /^Normal$/);
    await flush(30);
    expect(next()).toContain('Neutralise meridian 1 and lock it');
    click(host, /^Lock meridian 1/);
    await flush(30);
    expect(next()).toContain('Neutralise meridian 2 and lock it');
    click(host, /^Lock meridian 2/);
    await flush(30);
    expect(next()).toContain('Subtract the working-distance lens');
    // the working-distance lens starts unselected: Confirm is blocked and says exactly why, at the button
    expect(host.querySelector('.rt-wd .rt-chip.is-on')).toBeNull();
    const gate = btn(/Confirm net Rx/)!;
    expect(gate.disabled).toBe(false);
    expect(gate.getAttribute('aria-disabled')).toBe('true');
    const why = host.querySelector('[data-testid="guide-why"]')!;
    expect(why.textContent).toContain('First: Subtract the working-distance lens');
    expect(gate.getAttribute('aria-describedby')).toBe(why.id);
    gate.click();
    await flush(30);
    expect(next()).toContain('Subtract the working-distance lens');
    click(host, /^\+1\.50$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-why"]')).toBeNull();
    expect(next()).toContain('Confirm the net Rx');
    const go = btn(/Confirm net Rx/)!;
    expect(go.getAttribute('aria-disabled')).toBeNull();
    go.click();
    await flush(30);
    // hand-over: nothing switches by itself; the next line and the pinned action both say "left eye"
    expect(next()).toContain('Now the left eye');
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OD');
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OS');
    expect(next()).toContain('Now the left eye');
    expect(next()).toContain('Describe the reflex');
    cleanup();
  });

  it('an eye called "No reflex" needs only a confirmation', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = retinoscopy.mount(host, ctxFor('practice', true), () => {});
    await flush(80);
    const next = () => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
    click(host, /^No reflex$/);
    await flush(30);
    expect(next()).toContain('Confirm that there is no reflex');
    expect(host.querySelector('[data-testid="guide-steps"]')!.textContent).toContain('1/7');
    click(host, /Confirm: no reflex/);
    await flush(30);
    expect(next()).toContain('Now the left eye');
    cleanup();
  });

  it('the how-to opens the first time, and the "How to" button reopens it at any time', async () => {
    try { localStorage.removeItem('lumen.retinoscopy.tutorial.v1'); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = retinoscopy.mount(host, ctxFor('practice', true), () => {});
    await flush(80);
    expect(host.querySelector('.rt-card--tut')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    expect(host.querySelector('.rt-card--tut')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    expect(host.querySelector('.rt-card--tut')).toBeTruthy();
    // the reflex qualities are explained in the how-to as well
    click(host, /^Next$/);
    await flush(30);
    expect(host.querySelector('.rt-card--tut')!.textContent).toContain('Name the reflex you see');
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = retinoscopy.mount(host, { ...ctxFor('practice', true), locale: 'he' }, () => {});
    await flush(80);
    expect(host.querySelector('[data-testid="guide-next"]')!.textContent).toContain('תארו את הרפלקס');
    expect(host.querySelector('[data-testid="guide-record"]')!.getAttribute('aria-label')).toBe('רשמו את הממצאים');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    cleanup();
  });

  it('respects reduced motion (no auto-sweep) and unmounts cleanly', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = retinoscopy.mount(host, ctxFor('practice', true), () => {});
    await flush(60);
    expect(host.querySelector('.rt-toggle[aria-pressed="true"]')).toBeNull();
    cleanup();
    await flush(120);
    expect(rafs.size).toBe(0);
  });
});
