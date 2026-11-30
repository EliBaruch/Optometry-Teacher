import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRng, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { makeScenario } from './practice';
import tonometry from './index';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const audio = { play() {}, music() {}, unlock() {}, setVolumes() {} };
const fx = { shake() {}, flash() {}, burst() {}, floatText() {}, hitstop() {}, vignette() {} };
function ctxFor(mode: 'case' | 'practice', locale: 'en' | 'he' = 'en'): MiniGameContext {
  const rng = createRng(3);
  const sc = makeScenario(rng, 0.4);
  return { testId: 'tonometry', patient: sc.patient, findings: sc.findings, mode, difficulty: 0.4, rng, audio, fx, reducedMotion: true, locale } as unknown as MiniGameContext;
}
const btn = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll<HTMLButtonElement>('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}`);
  return b;
};
const press = (host: HTMLElement, text: RegExp) => btn(host, text).click();
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const mount = (ctx: MiniGameContext, done: (r: MiniGameResult) => void = () => {}) => {
  const host = document.createElement('div');
  document.body.append(host);
  return { host, cleanup: tonometry.mount(host, ctx, done) };
};
/** Numb, stain (hold F), and go to the slit lamp. */
const prep = async (host: HTMLElement) => {
  press(host, /^Instil one drop$/);
  await wait(250);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F' }));
  await wait(700);
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'F' }));
  await wait(30);
  press(host, /slit lamp/);
  await wait(40);
};

beforeEach(() => {
  try { localStorage.setItem('lumen.tonometry.tutorial.v1', '1'); } catch { /* ignore */ }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('tonometry in the guidance shell', () => {
  it('prep: Instil and "Cobalt light on" are pinned actions; the strip says why it cannot be used yet', async () => {
    const { host, cleanup } = mount(ctxFor('case'));
    await wait(40);
    expect(next(host)).toContain('Instil the anaesthetic');
    expect(btn(host, /^Instil one drop$/).getAttribute('data-testid')).toBe('guide-action');
    const strip = btn(host, /Hold strip to lid/);
    expect(strip.disabled).toBe(false);
    expect(strip.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why-inline"]')!.textContent).toContain('Instil the anaesthetic first');
    press(host, /^Instil one drop$/);
    await wait(250);
    expect(next(host)).toContain('Stain the tear film with fluorescein');
    const go = btn(host, /slit lamp/);
    expect(go.getAttribute('data-testid')).toBe('guide-action');
    expect(go.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('Hold the strip to the lid first');
    cleanup();
  });

  it('pressing L with the mires off-centre records nothing and says why, at the pinned Lock', async () => {
    const { host, cleanup } = mount(ctxFor('practice'));
    await wait(40);
    await prep(host);
    expect(host.querySelector('.tn-canvas')).not.toBeNull();
    expect(next(host)).toContain('Centre the mires');
    expect(next(host)).toContain('gold target');
    const lock = btn(host, /^Lock OD$/);
    expect(lock.getAttribute('data-testid')).toBe('guide-action');
    expect(lock.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('First: Centre the mires');
    host.querySelector('.lm-guide')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
    await wait(30);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toBe('OD');
    expect(host.querySelector('[data-testid="guide-steps"]')!.textContent).toContain('2/');
    cleanup();
  });

  it('Record is pressable from the start and lists what is missing; "Keep examining" loses nothing', async () => {
    const results: MiniGameResult[] = [];
    const { host, cleanup } = mount(ctxFor('case'), (r) => results.push(r));
    await wait(40);
    const rec = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(rec.disabled).toBe(false);
    rec.click();
    await wait(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!.textContent ?? '';
    expect(gate).toContain('Both eyes');
    expect(gate).toContain('Right eye');
    expect(gate).toContain('Left eye');
    press(host, /^Keep examining$/);
    await wait(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('[data-testid="tn-review"]')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('"Record anyway" with nothing measured records at once and the review ends with one Done', async () => {
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const { host, cleanup } = mount(ctx, (r) => done.push(r));
    await wait(40);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await wait(30);
    press(host, /^Record anyway$/);
    await wait(40);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.testId).toBe('tonometry');
    expect(recorded[0]!.accuracy).toBe(0);
    expect(recorded[0]!.findings.some((x) => x.label === 'IOP')).toBe(true);
    const review = host.querySelector('[data-testid="tn-review"]')!.textContent ?? '';
    expect(review).toContain('Not measured');
    expect(review).toContain('Findings recorded');
    expect([...host.querySelectorAll('button')].some((b) => /Send to chart|^Finish$/.test(b.textContent ?? ''))).toBe(false);
    press(host, /^Done$/);
    press(host, /^Done$/);
    await wait(20);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    cleanup();
  });

  it('the how-to opens the first time and reopens from "How to"', async () => {
    try { localStorage.removeItem('lumen.tonometry.tutorial.v1'); } catch { /* ignore */ }
    const { host, cleanup } = mount(ctxFor('case'));
    await wait(40);
    expect(host.querySelector('.tn-overlay [id="tn-tut-title"]')).not.toBeNull();
    press(host, /^Skip$/);
    await wait(20);
    expect(host.querySelector('[id="tn-tut-title"]')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await wait(20);
    expect(host.querySelector('[id="tn-tut-title"]')).not.toBeNull();
    cleanup();
  });

  it('iCare: no drops or dye; centre, then Shoot is the pinned action', async () => {
    const { host, cleanup } = mount(ctxFor('case'));
    await wait(40);
    press(host, /^iCare$/);
    await wait(40);
    expect(next(host)).toContain('Centre the probe on the cornea');
    expect(next(host)).toContain('dashed gold ring');
    const shoot = btn(host, /^Shoot$/);
    expect(shoot.getAttribute('data-testid')).toBe('guide-action');
    expect(host.querySelector('[data-testid="guide-steps"]')!.textContent).toContain('0/4');
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, eyes in clinical order', async () => {
    const { host, cleanup } = mount(ctxFor('case', 'he'));
    await wait(40);
    expect(next(host)).toContain('טפטפו הרדמה מקומית');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    cleanup();
  });

  it('cleanup empties the host and never calls done', async () => {
    let calls = 0;
    const { host, cleanup } = mount(ctxFor('practice'), () => { calls++; });
    await wait(40);
    expect(host.querySelector('.tn-root')).not.toBeNull();
    cleanup();
    expect(host.childElementCount).toBe(0);
    expect(host.classList.contains('tn-host')).toBe(false);
    expect(calls).toBe(0);
  });
});
