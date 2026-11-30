import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { makeScenario } from './practice';
import pupils from './index';

type Listener = EventListenerOrEventListenerObject;
const live = new Map<string, number>();
const keyOf = (t: unknown, type: string, l: Listener) => {
  const id = (t as { __id?: number }).__id ?? ((t as { __id?: number }).__id = Math.random());
  return `${id}|${type}|${(l as { __lid?: number }).__lid ?? ((l as { __lid?: number }).__lid = Math.random())}`;
};
/** Pending animation frames (requested, neither run nor cancelled). */
let rafs: Set<number>;
let observers: { disconnected: boolean }[];
const realRaf = globalThis.requestAnimationFrame.bind(globalThis);
const realCancel = globalThis.cancelAnimationFrame.bind(globalThis);
const origAdd = EventTarget.prototype.addEventListener;
const origRemove = EventTarget.prototype.removeEventListener;

function ctxFor(mode: 'case' | 'practice', reducedMotion = false): MiniGameContext {
  const sc = makeScenario(createRng(3), 0.5, 'rapd');
  return { testId: 'pupils', patient: sc.patient, findings: sc.findings, mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion, locale: 'en' };
}
const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Let preact effects (scheduled after paint) and a few real frames run. */
const settle = () => flush(220);
const click = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};

const KEY = 'lumen.pupils.tutorial.v1';
beforeEach(() => {
  try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ }
  live.clear();
  rafs = new Set();
  observers = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id: number = realRaf((t) => { rafs.delete(id); cb(t); });
    rafs.add(id);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); realCancel(id); });
  vi.stubGlobal('ResizeObserver', class { rec = { disconnected: false }; constructor() { observers.push(this.rec); } observe() {} unobserve() {} disconnect() { this.rec.disconnected = true; } });
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, l: Listener, o?: unknown) {
    if (l) live.set(keyOf(this, type, l), 1);
    return origAdd.call(this, type, l, o as never);
  } as never;
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, l: Listener, o?: unknown) {
    if (l) live.delete(keyOf(this, type, l));
    return origRemove.call(this, type, l, o as never);
  } as never;
});
afterEach(() => {
  EventTarget.prototype.addEventListener = origAdd;
  EventTarget.prototype.removeEventListener = origRemove;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('pupils mount / cleanup', () => {
  it('leaves no listeners, frames, observers or DOM behind after cleanup', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const done = vi.fn();
    const cleanup = pupils.mount(host, ctxFor('case'), done);
    await settle();
    expect(host.querySelector('.pu-root')).not.toBeNull();
    expect(rafs.size).toBeGreaterThan(0); // the exam loop is running
    expect(observers.length).toBeGreaterThan(0);
    cleanup();
    expect(host.innerHTML).toBe('');
    expect(host.classList.contains('pu-host')).toBe(false);
    expect(observers.every((o) => o.disconnected)).toBe(true);
    await settle(); // preact's own post-paint frames may still drain; the exam loop must not respawn
    expect(rafs.size).toBe(0);
    const survivors = [...live.keys()].filter((k) => {
      const id = k.split('|')[0];
      return [window, document, document.body, host].some((t) => String((t as { __id?: number }).__id) === id);
    });
    expect(survivors).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it('cleanup is safe to call twice', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = pupils.mount(host, ctxFor('case'), vi.fn());
    await settle();
    cleanup();
    expect(() => cleanup()).not.toThrow();
    await settle();
    expect(rafs.size).toBe(0);
  });

  it('opens in the room the first step needs (lights on), on the first step', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = pupils.mount(host, ctxFor('case'), vi.fn());
    await settle();
    expect(host.querySelector('.pu-field')!.classList.contains('is-bright')).toBe(true);
    const next = host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
    expect(next).toContain('Measure both pupils with the room lights on');
    expect(host.querySelector('[data-testid="guide-action"]')!.textContent).toContain('Lock OD size');
    cleanup();
  });

  it('Record with nothing done opens the gate, shows no answers, and "Keep examining" calls nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const results: MiniGameResult[] = [];
    const cleanup = pupils.mount(host, ctxFor('case'), (r) => results.push(r));
    await settle();
    const rec = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(rec.disabled).toBe(false);
    rec.click();
    await flush();
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Measure both pupils with the room lights on');
    expect(gate.textContent).toContain('Call the RAPD: side and grade');
    expect(host.querySelector('.pu-overlay')).toBeNull(); // the true sizes and the RAPD answer are not revealed yet
    click(host, /^keep examining$/i);
    await flush();
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('.pu-overlay')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('"Record anyway" with nothing done: the result reaches the host at Record, Done closes once, nothing crashes', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const results: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const errors = vi.spyOn(console, 'error');
    const cleanup = pupils.mount(host, ctx, (r) => results.push(r));
    await settle();
    click(host, /record findings/i);
    await flush();
    click(host, /^record anyway$/i);
    await flush(60);
    expect(recorded).toHaveLength(1);
    expect(results).toHaveLength(0);
    expect(host.textContent).toContain('Findings recorded');
    expect([...host.querySelectorAll('button')].some((b) => /^finish$/i.test(b.textContent ?? ''))).toBe(false);
    click(host, /^done$/i);
    click(host, /^done$/i);
    await flush();
    expect(results).toHaveLength(1);
    expect(results[0]!.testId).toBe('pupils');
    expect(results[0]!.accuracy).toBeGreaterThanOrEqual(0);
    expect(results[0]!.accuracy).toBeLessThanOrEqual(1);
    expect(results[0]).toEqual(recorded[0]);
    expect(results[0]!.perfect).toBe(false);
    expect(results[0]!.findings).toEqual(pupils.report(ctx.findings, ctx.patient));
    expect(errors).not.toHaveBeenCalled();
    cleanup();
  });

  it('practice mode asks a recognition question inside the review, which ends with Done', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const results: MiniGameResult[] = [];
    const cleanup = pupils.mount(host, ctxFor('practice'), (r) => results.push(r));
    await settle();
    click(host, /record findings/i);
    await flush();
    click(host, /^record anyway$/i);
    await flush();
    expect(host.querySelectorAll('[role=radio].pu-quiz__opt').length).toBeGreaterThan(1);
    (host.querySelectorAll('[role=radio].pu-quiz__opt')[0] as HTMLElement).click();
    await flush();
    click(host, /^done$/i);
    expect(results).toHaveLength(1);
    expect(results[0]!.perfect).toBe(false); // nothing was measured
    cleanup();
  });

  it('PUP-3: with the near target in, Lock size says why at the control; the room needs dimming for Near and Swing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = pupils.mount(host, ctxFor('case'), vi.fn());
    await settle();
    // lights on: Swing light and Near target wait for a later step; the reason is kept for screen readers, not shown in amber
    const swing = [...host.querySelectorAll<HTMLButtonElement>('.pu-actions-row button')].find((b) => /Swing light/.test(b.textContent ?? ''))!;
    expect(swing.getAttribute('aria-disabled')).toBe('true');
    expect(swing.getAttribute('aria-describedby')).toBe('pu-why');
    expect(host.querySelector('#pu-why')!.textContent).toContain('Dim room first');
    click(host, /^dim room$/i);
    await flush();
    click(host, /^near target/i);
    await flush();
    const action = host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(action.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('Take the near target away');
    cleanup();
  });

  it('a control of a later step stays quiet on the first screen; its reason shows when pressed, or when its step is the current one', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = pupils.mount(host, ctxFor('case'), vi.fn());
    await settle();
    const reasonShown = () => host.querySelector('.pu-say #pu-why') !== null;
    const grade1 = () => [...host.querySelectorAll<HTMLButtonElement>('.pu-grades button')][0]!;
    // step 1 (lights on): no amber reason beside Swing light, Near target or the grades; the reasons stay in the page for aria-describedby
    expect(host.querySelector('[data-testid="guide-next"]')!.textContent).toContain('Measure both pupils with the room lights on');
    expect(host.querySelector('.lm-guide__bar [data-testid="guide-why"]')).toBeNull();
    expect(reasonShown()).toBe(false);
    expect(host.querySelector('#pu-why')).not.toBeNull();
    expect(host.querySelector('#pu-why')!.closest('.pu-quiet')).not.toBeNull();
    expect(host.querySelector('#pu-why-grade')!.closest('.pu-quiet')).not.toBeNull();
    expect(host.querySelector('#pu-why-grade')!.textContent!.trim()).toBe('Choose the eye with the defect first.');
    expect(grade1().getAttribute('aria-disabled')).toBe('true');
    expect(grade1().getAttribute('aria-describedby')).toBe('pu-why-grade');
    // pressing a blocked control says why, at the control
    click(host, /Swing light/);
    await flush();
    expect(reasonShown()).toBe(true);
    expect(host.querySelector('.pu-say #pu-why')!.textContent!.trim()).toBe('Swing light and Near target need the dim room: press Dim room first.');
    expect(host.querySelector('.pu-quiet #pu-why')).toBeNull();
    // the question ends when the control is free
    click(host, /^dim room$/i);
    await flush();
    expect(reasonShown()).toBe(false);
    click(host, /^lights on$/i);
    await flush();
    expect(reasonShown()).toBe(false);
    click(host, /^near target/i);
    await flush();
    expect(reasonShown()).toBe(true);
    click(host, /^dim room$/i);
    await flush();
    grade1().click();
    await flush();
    expect(host.querySelector('.pu-why #pu-why-grade')!.textContent!.trim()).toBe('Choose the eye with the defect first.');
    expect(host.querySelector('.pu-quiet #pu-why-grade')).toBeNull();
    cleanup();
  });

  it('the reason beside the control of the current step is shown whenever that control is blocked (swing in a lit room)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = pupils.mount(host, ctxFor('case'), vi.fn());
    await settle();
    const lock = () => click(host, /^lock o[ds] size$/i);
    lock(); await flush(); lock(); await flush(); // lights on: both sizes
    click(host, /^dim room$/i);
    await flush();
    lock(); await flush(); lock(); await flush(); // dim room: both sizes
    expect(host.querySelector('[data-testid="guide-next"]')!.textContent).not.toContain('lights on');
    click(host, /^lights on$/i);
    await flush();
    // the swing step is current and its control is blocked in the lit room: the reason is there, in words
    expect(host.querySelector('[data-testid="guide-next"]')!.textContent).toMatch(/swing/i);
    expect(host.querySelector('.pu-say #pu-why')!.textContent).toContain('press Dim room first');
    cleanup();
  });

  it('the how-to opens the first time, and the "How to" button reopens it', async () => {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = pupils.mount(host, ctxFor('case'), vi.fn());
    await settle();
    expect(host.querySelector('.pu-card')).toBeTruthy();
    click(host, /skip/i);
    await flush();
    expect(host.querySelector('.pu-card')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush();
    expect(host.querySelector('.pu-card')).toBeTruthy();
    cleanup();
  });

  it('reduced motion mounts and cleans up without errors', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cleanup = pupils.mount(host, { ...ctxFor('case', true), findings: buildFindings(30) }, vi.fn());
    await flush();
    await settle();
    cleanup();
    await settle();
    expect(err).not.toHaveBeenCalled();
    expect(rafs.size).toBe(0);
  });
});
