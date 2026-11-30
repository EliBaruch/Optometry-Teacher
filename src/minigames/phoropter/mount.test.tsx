import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, type MiniGameContext, type MiniGameResult, type PatientFindings } from '@core';
import type { RecordingContext } from '@ui-kit';
import phoropter from './index';
import { report } from './report';

const TUT = 'lumen.phoropter.tutorial.v1';

function ctx(mode: 'case' | 'practice', over: Partial<MiniGameContext> = {}): MiniGameContext {
  const patient = { name: 'Test Patient', age: 34, sex: 'F' as const, occupation: 'x', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } };
  return {
    testId: 'phoropter',
    patient: patient as unknown as MiniGameContext['patient'],
    findings: buildFindings(34),
    mode, difficulty: 0.5, rng: createRng('phoropter-mount'),
    audio: { play: vi.fn() } as unknown as MiniGameContext['audio'],
    fx: { burst: vi.fn(), shake: vi.fn(), floatText: vi.fn() } as unknown as MiniGameContext['fx'],
    reducedMotion: true, locale: 'en',
    ...over,
  };
}

/** A myope with enough cylinder for the cross-cylinder to be scored, and a duochrome-worthy BCVA. */
const astig = (): PatientFindings => buildFindings(34, { refraction: { OD: { sphere: -2, cylinder: -1, axis: 180 }, OS: { sphere: -2, cylinder: -1, axis: 180 } } });

const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('nothing to click');
  (el as HTMLElement).click();
};
const byText = (host: HTMLElement, sel: string, text: string | RegExp) =>
  [...host.querySelectorAll<HTMLElement>(sel)].find((e) => (typeof text === 'string' ? e.textContent?.includes(text) : text.test(e.textContent ?? '')));
const flush = async (ms = 50) => { await vi.advanceTimersByTimeAsync(ms); };

/** happy-dom has no 2D canvas: give the chart painter an inert context. */
function fakeContext(): CanvasRenderingContext2D {
  const store: Record<string, unknown> = {};
  return new Proxy(store, {
    get: (t, k: string) => (k in t ? t[k] : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => undefined),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

describe('phoropter in the guidance shell', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem(TUT, '1');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fakeContext()) as never);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); document.body.innerHTML = ''; });

  async function boot(c: MiniGameContext) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = vi.fn<(r: MiniGameResult) => void>();
    const winAdd = vi.spyOn(window, 'addEventListener');
    const winRem = vi.spyOn(window, 'removeEventListener');
    const docAdd = vi.spyOn(document, 'addEventListener');
    const docRem = vi.spyOn(document, 'removeEventListener');
    const cleanup = phoropter.mount(host, c, done);
    await flush();
    const next = () => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
    const action = () => host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]');
    /** The step buttons beside a knob: `stepBtn('Sphere', '+')`. */
    const stepBtn = (label: string, sign: '+' | '−') => host.querySelector<HTMLButtonElement>(`[aria-label="${label} ${sign === '+' ? 'up' : 'down'}"]`)!;
    /** Ask the patient the pinned question and let them answer. */
    const askNow = async () => { click(action()); await flush(2500); };
    return { host, done, cleanup, next, action, stepBtn, askNow, leaks: () => winAdd.mock.calls.length - winRem.mock.calls.length + docAdd.mock.calls.length - docRem.mock.calls.length };
  }

  it('Record is pressable from the first second, lists both eyes, and "Keep examining" loses nothing', async () => {
    const { host, done, cleanup } = await boot(ctx('case'));
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.disabled).toBe(false);
    expect(record.getAttribute('aria-disabled')).toBeNull();
    expect(record.textContent).toContain('Record findings');
    click(record);
    await flush();
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Still to do');
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    click(byText(host, 'button', 'Keep examining'));
    await flush();
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(done).not.toHaveBeenCalled();
    cleanup();
  });

  it('case mode: "Record anyway" with nothing done charts the result at once and calls done() exactly once', async () => {
    const recorded: MiniGameResult[] = [];
    const c: RecordingContext = { ...ctx('case'), onRecord: (r) => recorded.push(r) };
    const { host, done, cleanup, leaks } = await boot(c);
    click(host.querySelector('[data-testid="guide-record"]'));
    await flush();
    click(byText(host, 'button', 'Record anyway'));
    await flush();
    expect(recorded).toHaveLength(1);
    expect(done).toHaveBeenCalledTimes(1);
    const r = done.mock.calls[0]![0];
    expect(r).toEqual(recorded[0]);
    expect(r.testId).toBe('phoropter');
    expect(r.findings).toEqual(report(c.findings, c.patient));
    // nothing was refracted: a low score, never a crash
    expect(r.accuracy).toBeGreaterThanOrEqual(0);
    expect(r.accuracy).toBeLessThan(0.75);
    cleanup();
    expect(host.children.length).toBe(0);
    expect(host.classList.contains('php-host')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(leaks()).toBeLessThanOrEqual(0);
  });

  it('practice: the result reaches the host at the first Record; the review ends with one Done', async () => {
    const recorded: MiniGameResult[] = [];
    const c: RecordingContext = { ...ctx('practice'), onRecord: (r) => recorded.push(r) };
    const { host, done, cleanup } = await boot(c);
    click(host.querySelector('[data-testid="guide-record"]'));
    await flush();
    click(byText(host, 'button', 'Record anyway'));
    await flush();
    expect(recorded).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(host.querySelector('.php-result')).toBeTruthy();
    expect(byText(host, 'button', /^Finish$/)).toBeUndefined();
    click(byText(host, 'button', 'Recognition check'));
    await flush();
    expect(host.querySelector('.php-challenge')).toBeTruthy();
    click(host.querySelector('.php-opt'));
    await flush();
    expect(host.textContent).toContain('Findings recorded');
    click(byText(host, 'button', /^Done$/));
    click(byText(host, 'button', /^Done$/));
    await flush();
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0]).toEqual(recorded[0]);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('guidance follows the protocol, and moves on while the cross-cylinder or duochrome is still on', async () => {
    const { host, cleanup, next, action, stepBtn, askNow } = await boot(ctx('practice', { findings: astig() }));
    expect(next()).toContain('Fog the eye');
    expect(next()).toContain('Sphere +');
    // the current step is done with the Sphere dial: no competing question is pinned, and no reason is shown
    expect(action()).toBeNull();
    expect(host.querySelector('[data-testid="guide-why"]')).toBeNull();
    // fog: the step is done when the eye IS fogged, not when Sphere + is first pressed
    let presses = 0;
    while (next().includes('Fog the eye') && presses < 16) {
      click(stepBtn('Sphere', '+'));
      presses++;
      await flush(10);
      if (presses === 1 && next().includes('Fog the eye')) expect(next()).toContain('Not fogged yet');
    }
    expect(next()).toContain('Unfog to the clearest sphere');
    // unfog: the question IS the step's action
    expect(action()!.textContent).toContain('One or two?');
    // unfog: two comparisons
    // (the first "one" is the lens of the last question: change until the question is open)
    for (let i = 0; i < 2; i++) {
      do {
        click(stepBtn('Sphere', '−'));
        await flush(10);
      } while (action()!.getAttribute('aria-disabled') === 'true');
      await askNow();
      if (i === 0) {
        // asked, nothing changed since: blocked, and the reason at the button is this step's own
        expect(next()).toContain('Unfog to the clearest sphere');
        expect(action()!.getAttribute('aria-disabled')).toBe('true');
        expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('Change the lens first');
      }
    }
    expect(next()).toContain('Refine the cylinder axis');
    expect(next()).toContain('Set JCC to Axis');
    // the step is done with the JCC tabs: no pinned question, no stale reason from the sphere step
    expect(action()).toBeNull();
    expect(host.querySelector('[data-testid="guide-why"]')).toBeNull();
    click(byText(host, '.php-tools button', /^Axis$/));
    await flush(10);
    expect(next()).toContain('turn Axis toward the red dot');
    expect(action()!.textContent).toContain('Flip');
    expect(action()!.getAttribute('aria-disabled')).toBeNull();
    expect(host.querySelector('.php-jccdots')!.textContent).toMatch(/flip 1 at \d{3}°/);
    await askNow();
    // PHO-1: the axis is done while JCC is still on Axis: the line moves on and names the switch
    expect(next()).toContain('Refine the cylinder power');
    expect(next()).toContain('Set JCC to Power');
    expect(action()).toBeNull();
    click(byText(host, '.php-tools button', /^Power$/));
    await flush(10);
    expect(action()!.textContent).toContain('Flip');
    await askNow();
    expect(next()).toContain('Check the endpoint on the duochrome');
    expect(next()).toContain('Turn the Duochrome on');
    expect(action()).toBeNull();
    click(byText(host, '.php-tools button', 'Duochrome'));
    await flush(10);
    expect(next()).toContain('Red or green?');
    expect(action()!.textContent).toContain('Red or green?');
    await askNow();
    // hand-over in words; nothing switches by itself
    expect(next()).toContain('Now the left eye');
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OD');
    click(byText(host, 'button', 'Go to the left eye (OS)'));
    await flush(10);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OS');
    // the duochrome is still on from OD: the first step of OS says to turn it off
    expect(next()).toContain('Fog the eye');
    expect(next()).toContain('Turn the Duochrome off first');
    // Record now lists only the left eye
    click(host.querySelector('[data-testid="guide-record"]'));
    await flush();
    const gate = host.querySelector('[data-testid="guide-gate"]')!.textContent ?? '';
    expect(gate).toContain('Left eye');
    expect(gate).not.toContain('Right eye');
    click(byText(host, 'button', 'Keep examining'));
    await flush();
    cleanup();
  }, 30_000);

  it('acuity follows the units setting: metric by default, US on request', async () => {
    const a = await boot(ctx('practice'));
    expect(a.host.querySelector('.php-view__va')!.textContent).toMatch(/6\/\d/);
    expect(a.host.querySelector('.php-view__va')!.textContent).not.toMatch(/20\/\d/);
    a.cleanup();
    const b = await boot(ctx('practice', { units: 'us' }));
    expect(b.host.querySelector('.php-view__va')!.textContent).toMatch(/20\/\d/);
    b.cleanup();
  });

  it('the how-to opens the first time, and the "How to" button reopens it at any time', async () => {
    localStorage.removeItem(TUT);
    const { host, cleanup } = await boot(ctx('practice'));
    expect(host.querySelector('.php-tut')).toBeTruthy();
    click(byText(host, 'button', 'Skip'));
    await flush();
    expect(host.querySelector('.php-tut')).toBeNull();
    click(host.querySelector('[data-testid="guide-howto"]'));
    await flush();
    expect(host.querySelector('.php-tut')).toBeTruthy();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, OD | OS not mirrored', async () => {
    const { host, cleanup, next } = await boot(ctx('practice', { locale: 'he' }));
    expect(next()).toContain('ערפלו את העין');
    expect(host.querySelector('[data-testid="guide-record"]')!.getAttribute('aria-label')).toBe('רשמו את הממצאים');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    cleanup();
  });

  it('cleanup mid-question leaves no pending timers or DOM', async () => {
    const { host, cleanup, done, stepBtn, action } = await boot(ctx('case'));
    click(stepBtn('Sphere', '+'));
    await flush(10);
    click(action());
    await flush(5);
    cleanup();
    expect(host.children.length).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    await flush(3000);
    expect(done).not.toHaveBeenCalled();
  });
});
