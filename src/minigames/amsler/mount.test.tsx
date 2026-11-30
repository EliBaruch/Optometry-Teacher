import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { practiceScenario } from './practice';
import { scoreEye } from './geometry';
import amsler from './index';

vi.setConfig({ testTimeout: 30000 });
const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Wait (up to 3 s) until `sel` exists: the shell rings the current control in an effect, a moment after the render. */
const ringed = async (host: HTMLElement, sel: string) => {
  for (let i = 0; i < 60 && !host.querySelector(sel); i++) await flush(50);
  return host.querySelector(sel);
};
const TUT = 'lumen.amsler.tutorial.v1';

/** A case with a wet-AMD-like finding in OD (wavy lines near fixation) and a normal OS. */
function ctxFor(mode: 'case' | 'practice', locale: 'en' | 'he' = 'en'): MiniGameContext {
  const sc = practiceScenario(createRng(3), 0.5);
  const findings = buildFindings(70, { amsler: { OD: { result: 'metamorphopsia', center: { x: 1, y: -1 }, radius: 3 }, OS: { result: 'normal' } } });
  return { testId: 'amsler', patient: sc.patient, findings, mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion: true, locale };
}
const btn = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
const click = (host: HTMLElement, text: RegExp) => {
  const b = btn(host, text);
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
/** Paint one dab at fixation with the keyboard (the same path a keyboard player uses). */
const dab = (host: HTMLElement) => {
  const cv = host.querySelector<HTMLCanvasElement>('.amsler-card__canvas')!;
  cv.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  cv.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
};

beforeEach(() => {
  try { localStorage.setItem(TUT, '1'); } catch { /* ignore */ }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('amsler mount', () => {
  it('mounts in the shell with the grid in the view slot and the eye switch from the shell', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const errors = vi.spyOn(console, 'error');
    const cleanup = amsler.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.lm-guide__view .amsler-card__canvas')).toBeTruthy();
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
    expect(host.querySelector('.amsler__head, .amsler__foot')).toBeNull();
    cleanup();
    await flush(20);
    expect(host.innerHTML).toBe('');
    expect(errors).not.toHaveBeenCalled();
  });

  it('guidance follows the test: ask, classify, mark, then the other eye; each step has its control', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = amsler.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(next(host)).toContain('Ask the patient to look at the centre dot');
    // the pinned action is the one control of this step; the class buttons say why they wait
    const ask = host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(ask.textContent).toContain('Look at the dot');
    const normal = host.querySelector<HTMLButtonElement>('[data-testid="amsler-class-normal"]')!;
    expect(normal.getAttribute('aria-disabled')).toBe('true');
    expect(normal.disabled).toBe(false);
    expect(host.querySelector('[data-testid="guide-why-inline"]')!.textContent).toContain('Ask the patient to look at the dot first');
    normal.click();
    await flush(20);
    expect(next(host)).toContain('Ask the patient to look at the centre dot');
    ask.click();
    await flush(30);
    expect(next(host)).toContain('Choose what the patient reports');
    expect(host.querySelector('[data-testid="guide-action"]')).toBeNull();
    expect(host.querySelector('[data-testid="guide-why-inline"]')).toBeNull();
    // the step's control is ringed, and the tools only appear once the grid can be marked
    expect(await ringed(host, '.amsler-step[data-guide-current]')).toBeTruthy();
    click(host, /Wavy \/ bent lines/);
    await flush(30);
    expect(next(host)).toContain('Mark the affected area');
    expect(next(host)).toContain('wavy');
    expect(await ringed(host, '.amsler-tools[data-guide-current]')).toBeTruthy();
    dab(host);
    await flush(30);
    expect(next(host)).toContain('Now the left eye');
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toContain('OD');
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toContain('OS');
    expect(next(host)).toContain('Ask the patient to look at the centre dot');
    host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!.click();
    await flush(30);
    click(host, /Straight & complete/);
    await flush(30);
    // a normal grid needs no mark: everything is done
    expect(host.querySelector('[data-testid="guide-steps"]')!.textContent).toContain('5/5');
    expect(next(host)).toContain('All steps done');
    cleanup();
  });

  it('Record is pressable at the start, lists both eyes, and "Keep examining" loses nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const results: MiniGameResult[] = [];
    const cleanup = amsler.mount(host, ctxFor('case'), (r) => results.push(r));
    await flush(60);
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.disabled).toBe(false);
    record.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    click(host, /^Keep examining$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('.amsler-review')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('Record after one eye lists only the other; "Record anyway" charts at once and Done only closes', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const cleanup = amsler.mount(host, ctx, (r) => done.push(r));
    await flush(60);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!.click();
    await flush(30);
    click(host, /Wavy \/ bent lines/);
    await flush(30);
    dab(host);
    await flush(30);
    click(host, /Record findings/);
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Left eye');
    expect(gate.textContent).not.toContain('Right eye');
    click(host, /^Record anyway$/);
    await flush(60);
    // the review is open, the host already holds the result, and Done is the only way out
    expect(host.querySelector('.amsler-review')).toBeTruthy();
    expect(recorded).toHaveLength(1);
    expect(done).toHaveLength(0);
    expect(host.textContent).toContain('Findings recorded');
    expect(host.textContent).toContain('not done');
    for (const label of [/Add to chart/, /Close & chart/, /Finish/]) expect(btn(host, label)).toBeUndefined();
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    cleanup();
  });

  it('Record with nothing done does not crash, scores nothing for the untouched eyes, and charts once', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const errors = vi.spyOn(console, 'error');
    const recorded: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const cleanup = amsler.mount(host, ctx, () => {});
    await flush(60);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBe(0);
    expect(recorded[0]!.perfect).toBe(false);
    expect(recorded[0]!.findings.length).toBeGreaterThan(0);
    expect(errors).not.toHaveBeenCalled();
    // a normal eye nobody examined must not look like a perfectly clean, correct map
    expect(scoreEye({ truth: { result: 'normal' }, marked: new Uint8Array(1600) as never, chosen: null }).score).toBe(0);
    cleanup();
  });

  it('practice: the quiz follows Record, the true result is charted first, and the quiz can still amend a host-less score', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const done: MiniGameResult[] = [];
    const cleanup = amsler.mount(host, ctxFor('practice'), (r) => done.push(r));
    await flush(60);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    expect(host.querySelector('[data-testid="amsler-quiz-0"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="guide-done"]')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="amsler-quiz-0"]')!.click();
    await flush(60);
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    cleanup();
  });

  it('the how-to opens the first time, and the "How to" button reopens it at any time', async () => {
    try { localStorage.removeItem(TUT); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = amsler.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.amsler-tutorial')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    expect(host.querySelector('.amsler-tutorial')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    expect(host.querySelector('.amsler-tutorial')).toBeTruthy();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, no doctor titles', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = amsler.mount(host, ctxFor('case', 'he'), () => {});
    await flush(60);
    expect(next(host)).toContain('בקשו מהמטופל להסתכל על הנקודה שבמרכז');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    expect(host.textContent).not.toMatch(/דוקטור|ד״ר|\bDr\b|Doctor/);
    cleanup();
  });
});
