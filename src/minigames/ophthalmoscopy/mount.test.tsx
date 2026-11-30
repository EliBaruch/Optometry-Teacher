import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { practiceScenario } from './practice';
import ophthalmoscopy from './index';

type Listener = EventListenerOrEventListenerObject;
const live = new Map<string, number>();
const idOf = (o: unknown, k: '__id' | '__lid') => {
  const t = o as Record<string, number>;
  return t[k] ?? (t[k] = Math.random());
};
let rafs: Set<number>;
const realRaf = globalThis.requestAnimationFrame.bind(globalThis);
const realCancel = globalThis.cancelAnimationFrame.bind(globalThis);
const origAdd = EventTarget.prototype.addEventListener;
const origRemove = EventTarget.prototype.removeEventListener;
const origGetContext = HTMLCanvasElement.prototype.getContext;

/** A permissive 2D context: every method is a no-op, gradients accept colour stops, pixel reads return blank data. */
function fakeCtx(): unknown {
  const store: Record<string, unknown> = {};
  const grad = { addColorStop() {} };
  return new Proxy(store, {
    get(t, k: string) {
      if (k in t) return t[k];
      if (k === 'createImageData' || k === 'getImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) });
      if (k.startsWith('create')) return () => grad;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'canvas') return document.createElement('canvas');
      return () => undefined;
    },
    set(t, k: string, v) {
      t[k] = v;
      return true;
    },
  });
}

function ctxFor(mode: 'case' | 'practice', locale: 'en' | 'he' = 'en'): MiniGameContext {
  const sc = practiceScenario(createRng(11), 0.4);
  return { testId: 'ophthalmoscopy', patient: sc.patient, findings: sc.findings, mode, difficulty: 0.4, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion: true, locale };
}
const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const click = (host: HTMLElement, sel: string) => {
  const b = host.querySelector<HTMLElement>(sel);
  if (!b) throw new Error(`nothing matches ${sel}`);
  b.click();
};

beforeEach(() => {
  live.clear();
  rafs = new Set();
  try { localStorage.clear(); } catch { /* ignore */ }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id: number = realRaf((t) => { rafs.delete(id); cb(t); });
    rafs.add(id);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); realCancel(id); });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  HTMLCanvasElement.prototype.getContext = (() => fakeCtx()) as never;
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, l: Listener, o?: unknown) {
    if (l) live.set(`${idOf(this, '__id')}|${type}|${idOf(l, '__lid')}`, 1);
    return origAdd.call(this, type, l, o as never);
  } as never;
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, l: Listener, o?: unknown) {
    if (l) live.delete(`${idOf(this, '__id')}|${type}|${idOf(l, '__lid')}`);
    return origRemove.call(this, type, l, o as never);
  } as never;
});
afterEach(() => {
  EventTarget.prototype.addEventListener = origAdd;
  EventTarget.prototype.removeEventListener = origRemove;
  HTMLCanvasElement.prototype.getContext = origGetContext;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const byText = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll<HTMLButtonElement>('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}`);
  return b;
};
const press = (host: HTMLElement, text: RegExp) => byText(host, text).click();
const mount = (ctx: MiniGameContext, done: (r: MiniGameResult) => void = () => {}) => {
  const host = document.createElement('div');
  document.body.append(host);
  return { host, cleanup: ophthalmoscopy.mount(host, ctx, done) };
};
const skipHowTo = async (host: HTMLElement) => {
  if (host.querySelector('.oph-tutorial')) click(host, '[data-testid="oph-tutorial-skip"]');
  await flush(30);
};
/** Light the pupils, call both reflexes and go to the fundus. */
const toFundus = async (host: HTMLElement) => {
  press(host, /^Shine the light$/);
  await flush(20);
  for (const e of ['OD', 'OS']) click(host, `[data-testid="oph-reflex-${e}-normal"]`);
  await flush(20);
  press(host, /^Look at the fundus$/);
  await flush(60);
};

describe('ophthalmoscopy mount / cleanup', () => {
  it('shows the how-to, then the red-reflex step, and leaves nothing behind after cleanup', async () => {
    const done = vi.fn();
    const { host, cleanup } = mount(ctxFor('case'), done);
    await flush(60);
    expect(host.querySelector('.oph.lm-guide')).not.toBeNull();
    expect(host.querySelector('.oph-tutorial')).not.toBeNull();
    click(host, '[data-testid="oph-tutorial-skip"]');
    await flush(40);
    expect(host.querySelector('.oph-tutorial')).toBeNull();
    // the first step is the red reflex, and its action is pinned
    expect(next(host)).toContain('Compare the red reflex in both eyes');
    expect(byText(host, /^Shine the light$/).getAttribute('data-testid')).toBe('guide-action');
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
    cleanup();
    await flush(40);
    expect(host.querySelector('.oph-host')).toBeNull();
    expect(host.childElementCount).toBe(0);
    expect(done).not.toHaveBeenCalled();
    expect(live.size).toBe(0);
    expect(rafs.size).toBe(0);
  });

  it('the reflex chips are not silently disabled before the light is on, and "Look at the fundus" says what it needs', async () => {
    const { host, cleanup } = mount(ctxFor('case'));
    await flush(60);
    await skipHowTo(host);
    const chip = host.querySelector<HTMLButtonElement>('[data-testid="oph-reflex-OD-normal"]')!;
    expect(chip.disabled).toBe(false);
    expect(chip.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why-inline"]')!.textContent).toContain('Shine the light first');
    chip.click();
    await flush(20);
    expect(chip.getAttribute('aria-checked')).toBe('false');
    press(host, /^Shine the light$/);
    await flush(20);
    expect(next(host)).toContain('choose what you see in each eye');
    const go = byText(host, /^Look at the fundus$/);
    expect(go.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('First: Compare the red reflex in both eyes');
    go.click();
    await flush(20);
    expect(host.querySelector('[data-testid="oph-scope"]')).toBeNull();
    cleanup();
  });

  it('guidance names every part of the fundus exam, per eye, and hands over to the other eye in words', async () => {
    const { host, cleanup } = mount(ctxFor('case'));
    await flush(60);
    await skipHowTo(host);
    await toFundus(host);
    expect(host.querySelector('[data-testid="oph-scope"]')).not.toBeNull();
    // OPH-3: the disc step says to tap the disc itself
    expect(next(host)).toContain('Find the optic disc and grade it');
    expect(next(host)).toContain('Tap the disc itself');
    // the checklist lists the whole exam for each eye
    click(host, '[data-testid="guide-steps"]');
    await flush(20);
    const list = host.querySelector('[data-testid="guide-checklist"]')!.textContent ?? '';
    for (const label of ['Compare the red reflex in both eyes', 'Find the optic disc and grade it', 'Grade the vessels', 'Assess the macula', 'Tag every lesion, then finish the eye', 'Note the vitreous']) expect(list).toContain(label);
    expect(list).toContain('Right eye');
    expect(list).toContain('Left eye');
    click(host, '[data-testid="guide-steps"]');
    await flush(20);
    // "Finish OD" is pinned and explains what is still open
    const fin = byText(host, /^Finish OD$/);
    expect(fin.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('First: Find the optic disc and grade it · Grade the vessels · Assess the macula');
    // grade the vessels from the panel (the control of that step is ringed)
    click(host, '[data-testid="oph-open-vessels"]');
    await flush(30);
    expect(next(host)).toContain('Find the optic disc');
    click(host, '[data-testid="oph-vesselform-save"]');
    await flush(30);
    expect(host.querySelector('[data-testid="oph-open-vessels"]')!.textContent).toContain('A:V');
    cleanup();
  });

  it('Record is pressable from the first second, lists what is missing, and "Keep examining" loses nothing', async () => {
    const results: MiniGameResult[] = [];
    const { host, cleanup } = mount(ctxFor('case'), (r) => results.push(r));
    await flush(60);
    await skipHowTo(host);
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.disabled).toBe(false);
    expect(record.getAttribute('aria-disabled')).toBeNull();
    record.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!.textContent ?? '';
    expect(gate).toContain('Still to do');
    expect(gate).toContain('Compare the red reflex in both eyes');
    expect(gate).toContain('Right eye');
    expect(gate).toContain('Left eye');
    expect(gate).not.toContain('Note the vitreous');
    press(host, /^Keep examining$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('[data-testid="oph-review"]')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('"Record anyway" with nothing done records at once (unfinished parts score as not done); Done closes once', async () => {
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const { host, cleanup } = mount(ctx, (r) => done.push(r));
    await flush(60);
    await skipHowTo(host);
    click(host, '[data-testid="guide-record"]');
    await flush(30);
    press(host, /^Record anyway$/);
    await flush(60);
    expect(host.querySelector('[data-testid="oph-review"]')).not.toBeNull();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.testId).toBe('ophthalmoscopy');
    expect(recorded[0]!.accuracy).toBeLessThan(0.3);
    expect(recorded[0]!.findings.length).toBeGreaterThan(0);
    expect(done).toHaveLength(0);
    const review = host.querySelector('[data-testid="oph-review"]')!.textContent ?? '';
    expect(review).toContain('Findings recorded');
    expect(review).toContain('not called');
    expect(review).toContain('not graded');
    // no "Finish exam" any more: one plain Done
    expect([...host.querySelectorAll('button')].some((b) => /Finish exam/.test(b.textContent ?? ''))).toBe(false);
    press(host, /^Done$/);
    press(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    cleanup();
  });

  it('the how-to reopens from the "How to" button at any time', async () => {
    const { host, cleanup } = mount(ctxFor('case'));
    await flush(60);
    await skipHowTo(host);
    expect(host.querySelector('.oph-tutorial')).toBeNull();
    click(host, '[data-testid="guide-howto"]');
    await flush(30);
    expect(host.querySelector('.oph-tutorial')).not.toBeNull();
    expect(host.querySelector('.oph-tutorial')!.textContent).toContain('Start with the red reflex');
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, eyes in clinical order', async () => {
    const { host, cleanup } = mount(ctxFor('case', 'he'));
    await flush(60);
    await skipHowTo(host);
    expect(next(host)).toContain('השוו את הרפלקס האדום בשתי העיניים');
    expect(host.querySelector('[data-testid="guide-record"]')!.getAttribute('aria-label')).toBe('רשמו את הממצאים');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    cleanup();
  });
});
