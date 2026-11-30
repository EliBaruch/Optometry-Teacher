import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, type MiniGameContext, type MiniGameResult, type PatientFindings } from '@core';
import type { RecordingContext } from '@ui-kit';
import mod from './index';

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Wait for the patient (answers ~0.5 s after a plate is held; slower on a busy machine). */
async function until(cond: () => boolean, ms = 8000) {
  for (let t = 0; t < ms && !cond(); t += 50) await flush(50);
}
const deutan = buildFindings(30, { colorVision: { OD: { type: 'deutan', severity: 'moderate' }, OS: { type: 'deutan', severity: 'moderate' } } });
const neuritis = buildFindings(29, {
  va: { OS: { uncorrected: 0.7, bestCorrected: 0.7 } },
  colorVision: { OS: { type: 'acquired-red-green', severity: 'moderate', redDesaturation: true } },
});

function ctx(findings: PatientFindings = deutan, locale: 'en' | 'he' = 'en'): MiniGameContext {
  return {
    testId: 'color-vision',
    patient: { name: 'Test Patient', age: 30, sex: 'M', occupation: 'x', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
    findings, mode: 'case', difficulty: 0.5, rng: createRng('cv-mount'),
    audio: { play: vi.fn() } as unknown as MiniGameContext['audio'],
    fx: { burst: vi.fn(), shake: vi.fn(), floatText: vi.fn() } as unknown as MiniGameContext['fx'],
    reducedMotion: true, locale,
  };
}
const click = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}: ${[...host.querySelectorAll('button')].map((x) => x.textContent).join(' | ')}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const action = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
/** Press the pinned "Show plate N" until the plate steps of the eye on the instrument are done. */
async function showPlates(host: HTMLElement) {
  for (let i = 0; i < 14 && /Show plate/.test(action(host)?.textContent ?? ''); i++) {
    if (action(host).getAttribute('aria-disabled') !== 'true') action(host).click();
    await flush(30);
    // a plate counts once the patient has answered it: wait until the pinned action is free again
    await until(() => action(host)?.getAttribute('aria-disabled') !== 'true');
  }
}

beforeEach(() => {
  try { localStorage.setItem('lumen:color-vision:tutorial-seen', '1'); } catch { /* ignore */ }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('colour vision in the guidance shell', { timeout: 30_000 }, () => {
  it('mounts, Record is pressable at once and lists both eyes; "Keep examining" loses nothing', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = vi.fn();
    const cleanup = mod.mount(host, ctx(), done);
    await flush(30);
    expect(host.querySelector('.cv-root.lm-guide')).toBeTruthy();
    expect(next(host)).toContain('Show the demonstration plate');
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.getAttribute('aria-disabled')).toBeNull();
    record.click();
    await flush(20);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    expect(gate.textContent).toContain('Name the type of colour vision');
    // the red cap is not scored for a congenital deutan: listed as optional, never asked for
    expect(gate.textContent).not.toContain('red cap');
    click(host, /^Keep examining$/);
    await flush(20);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(done).not.toHaveBeenCalled();
    cleanup();
    expect(host.innerHTML).toBe('');
  });

  it('CV-4: a plate counts only once answered, and the pinned action says so while the patient looks', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanup = mod.mount(host, ctx(), vi.fn());
    await flush(30);
    // plate D is on the book and the patient has not answered yet
    expect(action(host).getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('a plate counts once it is answered');
    await until(() => next(host).includes('Show three screening plates'));
    expect(next(host)).toContain('Show three screening plates');
    expect(next(host)).toContain('marked ★');
    expect(next(host)).toContain('0 of 3');
    expect(host.querySelectorAll('.cv-sheet__star').length).toBe(7);
    cleanup();
  });

  it('a full run: plates for OD, hand-over, plates for OS, interpretation before Record; result at Record, Done once', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const recorded: MiniGameResult[] = [];
    const done = vi.fn<(r: MiniGameResult) => void>();
    const c: RecordingContext = { ...ctx(), onRecord: (r) => recorded.push(r) };
    const cleanup = mod.mount(host, c, done);
    await flush(30);
    await showPlates(host);
    expect(next(host)).toContain('Now the left eye');
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    expect(next(host)).toContain('Show the demonstration plate');
    await showPlates(host);
    expect(next(host)).toContain('Name the type of colour vision');
    host.querySelector<HTMLButtonElement>('[data-testid="cv-type-deutan"]')!.click();
    await flush(20);
    expect(next(host)).toContain('Name the affected eye');
    host.querySelector<HTMLButtonElement>('[data-testid="cv-eye-OU"]')!.click();
    await flush(20);
    expect(next(host)).toContain('All steps done');
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(40);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBeGreaterThan(0.85);
    expect(done).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Findings recorded');
    expect(host.textContent).not.toContain('Close & chart');
    click(host, /^Done$/);
    await flush(20);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0]).toEqual(recorded[0]);
    cleanup();
  });

  it('CV-5: when the case calls for it, the red cap is a required step, and its tab opens for it', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanup = mod.mount(host, ctx(neuritis), vi.fn());
    await flush(30);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(20);
    expect(host.querySelector('[data-testid="guide-gate"]')!.textContent).toContain('Compare red saturation with the red cap');
    click(host, /^Keep examining$/);
    await flush(20);
    await showPlates(host);
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    await showPlates(host);
    expect(next(host)).toContain('Compare red saturation with the red cap');
    await until(() => !!host.querySelector('.cv-capview'), 2000);
    expect(host.querySelector('.cv-capview')).toBeTruthy(); // the red-cap tool opened for the step
    // CV-6: the match dial is not silently disabled before both eyes have seen the cap
    expect(host.querySelector('.cv-capmatch [data-testid="guide-why-inline"]')!.textContent).toContain('Show the cap to both eyes first');
    action(host).click(); // show to OD
    await flush(20);
    action(host).click(); // show to OS
    await flush(20);
    expect(next(host)).toContain('Match the red the duller eye sees');
    action(host).click(); // record match
    await flush(20);
    expect(next(host)).toContain('Name the type of colour vision');
    await until(() => !host.querySelector('.cv-capview'), 2000);
    expect(host.querySelector('.cv-capview')).toBeNull(); // back to the plates for the interpretation
    cleanup();
  });

  it('"Record anyway" with nothing done: no crash, the review closes with Done', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = vi.fn<(r: MiniGameResult) => void>();
    const cleanup = mod.mount(host, ctx(), done);
    await flush(30);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(20);
    click(host, /^Record anyway$/);
    await flush(30);
    expect(host.textContent).toContain('not answered');
    click(host, /^Done$/);
    await flush(20);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0].accuracy).toBeLessThan(0.2);
    cleanup();
  });

  it('the how-to reopens; Hebrew edition gives the same guidance in Hebrew', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanup = mod.mount(host, ctx(deutan, 'he'), vi.fn());
    await flush(30);
    expect(next(host)).toContain('הציגו את לוח ההדגמה');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(20);
    expect(host.querySelector('.cv-tut')).toBeTruthy();
    cleanup();
  });
});
