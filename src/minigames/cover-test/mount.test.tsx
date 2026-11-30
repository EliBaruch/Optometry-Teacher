import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { makeScenario } from './practice';
import coverTest from './index';

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let rafs: Set<number>;
const realRaf = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
const realCancel = globalThis.cancelAnimationFrame?.bind(globalThis) ?? ((id: number) => clearTimeout(id));
const KEY = 'lumen.cover-test.tutorial.v1';

function ctxFor(mode: 'case' | 'practice', locale: 'en' | 'he' = 'en'): MiniGameContext {
  const sc = makeScenario(createRng(3), 0.5);
  return { testId: 'cover-test', patient: sc.patient, findings: sc.findings, mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion: true, locale };
}
const click = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';

beforeEach(() => {
  rafs = new Set();
  try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ }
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

describe('cover test in the guidance shell', () => {
  it('opens on the first step of Distance; the Lock call action says why it waits, at the control', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = coverTest.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.cvt-root')).toBeTruthy();
    expect(next(host)).toContain('Distance: cover and uncover each eye');
    expect(next(host)).toContain('1 to 2 seconds');
    const lock = host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(lock.textContent).toContain('Lock call');
    expect(lock.disabled).toBe(false);
    expect(lock.getAttribute('aria-disabled')).toBe('true');
    const why = host.querySelector('[data-testid="guide-why"]')!;
    expect(why.textContent).toContain('First: Distance: cover and uncover each eye');
    expect(lock.getAttribute('aria-describedby')).toBe(why.id);
    cleanup();
  });

  it('Record is pressable at once, lists Distance and Near, and "Keep examining" calls nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const results: MiniGameResult[] = [];
    const cleanup = coverTest.mount(host, ctxFor('case'), (r) => results.push(r));
    await flush(60);
    const rec = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(rec.disabled).toBe(false);
    rec.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Distance: lock your call');
    expect(gate.textContent).toContain('Near: cover and uncover each eye');
    click(host, /^Keep examining$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('.cvt-overlay')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('"Record anyway" with nothing done records at once, scores nothing, and Done closes once', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const errors = vi.spyOn(console, 'error');
    const cleanup = coverTest.mount(host, ctx, (r) => done.push(r));
    await flush(60);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    // the host holds the result before the review is closed
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBe(0);
    expect(done).toHaveLength(0);
    expect(host.textContent).toContain('Findings recorded');
    expect(host.textContent).toContain('Not tested');
    click(host, /^Done$/);
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    expect(errors).not.toHaveBeenCalled();
    cleanup();
  });

  it('practice: the quiz is in the review, whose only way out is Done', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const done: MiniGameResult[] = [];
    const cleanup = coverTest.mount(host, ctxFor('practice'), (r) => done.push(r));
    await flush(60);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    expect(host.querySelectorAll('[role=radio].cvt-opt').length).toBeGreaterThan(1);
    expect([...host.querySelectorAll('button')].filter((b) => /^(Finish|Send to chart|Add to chart)$/.test(b.textContent ?? ''))).toHaveLength(0);
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    cleanup();
  });

  it('naming "No movement" drops the prism step and the prism bar (COV-2)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = coverTest.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.cvt-prism')).toBeTruthy();
    click(host, /^No movement$/);
    await flush(30);
    expect(host.querySelector('.cvt-prism')).toBeNull();
    expect(host.querySelector('.lm-guide__panel')!.textContent).toContain('No movement means no prism is needed');
    host.querySelector<HTMLButtonElement>('[data-testid="guide-steps"]')!.click();
    await flush(30);
    const list = host.querySelector('[data-testid="guide-checklist"]')!.textContent ?? '';
    expect(list).toContain('Distance: name what you saw');
    expect(list).not.toContain('Distance: neutralise the movement with prism');
    expect(list).toContain('Near: neutralise the movement with prism');
    cleanup();
  });

  it('the how-to opens the first time and the "How to" button reopens it', async () => {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = coverTest.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.cvt-card')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    expect(host.querySelector('.cvt-card')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    expect(host.querySelector('.cvt-card')).toBeTruthy();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, RTL controls, LTR instrument', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = coverTest.mount(host, ctxFor('case', 'he'), () => {});
    await flush(60);
    expect(next(host)).toContain('רחוק: כסו וחשפו כל עין');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect(host.querySelector('.cvt-stage')).toBeTruthy();
    cleanup();
    await flush(60);
    expect(rafs.size).toBe(0);
  });

  it('the findings of a normal chart are untouched by recording (findings equal the report)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const findings = buildFindings(30);
    const done: MiniGameResult[] = [];
    const cleanup = coverTest.mount(host, { ...ctxFor('case'), findings }, (r) => done.push(r));
    await flush(60);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    click(host, /^Done$/);
    await flush(30);
    expect(done[0]!.findings).toEqual(coverTest.report(findings, ctxFor('case').patient));
    cleanup();
  });
});
