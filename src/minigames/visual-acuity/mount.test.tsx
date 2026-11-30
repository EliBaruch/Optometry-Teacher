import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, type MiniGameContext, type MiniGameResult, type PatientFindings, type UnitSystem } from '@core';
import type { RecordingContext } from '@ui-kit';
import modules from './index';

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function ctx(id: string, over: { findings?: PatientFindings; units?: UnitSystem; locale?: 'en' | 'he'; mode?: 'case' | 'practice' } = {}): MiniGameContext {
  return {
    testId: id as MiniGameContext['testId'],
    patient: { name: 'Test Patient', age: 40, sex: 'F', occupation: 'x', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
    findings: over.findings ?? buildFindings(40),
    mode: over.mode ?? 'case', difficulty: 0, rng: createRng('mount'),
    audio: { play: vi.fn() } as unknown as MiniGameContext['audio'],
    fx: { burst: vi.fn(), shake: vi.fn(), floatText: vi.fn() } as unknown as MiniGameContext['fx'],
    reducedMotion: true, locale: over.locale ?? 'en',
    ...(over.units ? { units: over.units } : {}),
  };
}
const btn = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
const click = (host: HTMLElement, text: RegExp) => {
  const b = btn(host, text);
  if (!b) throw new Error(`no button ${text}: ${[...host.querySelectorAll('button')].map((x) => x.textContent).join(' | ')}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const action = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]');
const smaller = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[aria-label="Smaller line"]')!;

/** Read down the chart from the top until the shell asks to chart the threshold. */
async function findThreshold(host: HTMLElement, chartStep: RegExp) {
  for (let i = 0; i < 14 && !chartStep.test(next(host)); i++) {
    action(host)!.click(); // "Ask to read …"
    await flush(10);
    if (chartStep.test(next(host))) break;
    smaller(host).click();
    await flush(10);
  }
  // the threshold is proven on the line below it: step back up to the smallest line read
  smaller(host).parentElement!.querySelector<HTMLButtonElement>('[aria-label="Bigger line"]')!.click();
  await flush(10);
}

beforeEach(() => {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  }
  try {
    localStorage.setItem('lumen:visual-acuity:tutorial-seen', '1');
    localStorage.setItem('lumen:pinhole:tutorial-seen', '1');
  } catch { /* ignore */ }
});
afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('visual-acuity module mount', () => {
  it('exports both modules', () => {
    expect(modules.map((m) => m.id)).toEqual(['visual-acuity', 'pinhole']);
  });
  for (const m of modules) {
    it(`${m.id}: mounts in the guidance shell, Record is pressable at once, and cleans up the DOM`, async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const done = vi.fn<(r: MiniGameResult) => void>();
      const cleanup = m.mount(host, ctx(m.id), done);
      await flush(20);
      expect(host.querySelector('.va-root.lm-guide')).toBeTruthy();
      const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
      expect(record.disabled).toBe(false);
      expect(record.getAttribute('aria-disabled')).toBeNull();
      expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
      // no "Chart" look-alike inside the panel: charting is the pinned step action only
      expect([...host.querySelectorAll('.lm-guide__panel button')].some((b) => /^Chart\b/.test(b.textContent ?? ''))).toBe(false);
      expect(done).not.toHaveBeenCalled();
      cleanup();
      expect(host.children.length).toBe(0);
    });
  }
});

describe('visual acuity guidance', { timeout: 30_000 }, () => {
  it('Record with nothing done lists both eyes; "Keep examining" loses nothing', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = vi.fn();
    const cleanup = modules[0]!.mount(host, ctx('visual-acuity'), done);
    await flush(20);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(20);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    expect(gate.textContent).not.toContain('Measure both eyes together'); // optional, never asked for
    click(host, /^Keep examining$/);
    await flush(20);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(done).not.toHaveBeenCalled();
    cleanup();
  });

  it('a full run: cover, read to the threshold, chart; then move the occluder for OS; Record charts at once, Done closes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const recorded: MiniGameResult[] = [];
    const done = vi.fn<(r: MiniGameResult) => void>();
    const findings = buildFindings(40, { va: { OD: { uncorrected: 0.3 }, OS: { uncorrected: 0 } } });
    const c: RecordingContext = { ...ctx('visual-acuity', { findings }), onRecord: (r) => recorded.push(r) };
    const cleanup = modules[0]!.mount(host, c, done);
    await flush(20);
    expect(next(host)).toContain('Cover OS and uncover OD');
    action(host)!.click();
    await flush(20);
    expect(next(host)).toContain('Find the smallest line read');
    expect(action(host)!.textContent).toContain('Ask to read 6/120');
    await findThreshold(host, /Chart the threshold line/);
    expect(next(host)).toContain('Chart the threshold line');
    expect(action(host)!.textContent).toMatch(/^Chart OD 6\//);
    action(host)!.click();
    await flush(20);
    // hand-over: nothing switches by itself; the shell offers the left eye
    expect(next(host)).toContain('Now the left eye');
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(20);
    // VA-2: the first OS step says, in words, to move the occluder before reading
    expect(next(host)).toContain('Cover OD and uncover OS');
    expect(next(host)).toContain('Move the occluder before reading');
    // charting now is blocked with the reason at the button, never silently
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(20);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Left eye');
    expect(gate.textContent).not.toContain('Right eye');
    click(host, /^Record anyway$/);
    await flush(20);
    expect(recorded).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Findings recorded');
    expect(host.querySelector('.va-review')!.textContent).toContain('not charted');
    click(host, /^Done$/);
    await flush(20);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0]).toEqual(recorded[0]);
    // OD charted, OS not: half the score at most
    expect(recorded[0]!.accuracy).toBeLessThanOrEqual(0.5);
    cleanup();
  });

  it('moving the occluder away sends the guidance back to it; OU charting blocked says why at the button', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanup = modules[0]!.mount(host, ctx('visual-acuity'), vi.fn());
    await flush(20);
    action(host)!.click(); // cover OS
    await flush(20);
    await findThreshold(host, /Chart the threshold line/);
    // uncover OS again: the chart step is blocked and the next step returns to the occluder
    host.querySelector<HTMLButtonElement>('.va-eyehit[aria-label*="(OS)"]')!.click();
    await flush(20);
    expect(next(host)).toContain('Cover OS and uncover OD');
    // OU (optional) with one eye covered: the pinned Chart is blocked, with the reason beside it
    host.querySelector<HTMLButtonElement>('.va-eyehit[aria-label*="(OS)"]')!.click(); // cover OS again
    await flush(20);
    host.querySelector<HTMLButtonElement>('[data-testid="va-slot-OU"]')!.click();
    await flush(20);
    expect(next(host)).toContain('Measure both eyes together');
    expect(action(host)!.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('Uncover both eyes first');
    cleanup();
  });

  it('VA-4: when the top line is not read, the step says to go off the chart', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const findings = buildFindings(40, { va: { OD: { uncorrected: 1.9 }, OS: { uncorrected: 0 } } });
    const cleanup = modules[0]!.mount(host, ctx('visual-acuity', { findings }), vi.fn());
    await flush(20);
    action(host)!.click(); // cover OS
    await flush(20);
    action(host)!.click(); // ask: the top line
    await flush(20);
    expect(next(host)).toContain('counting fingers, then hand motion, then light perception');
    cleanup();
  });

  it('Record with nothing done, then "Record anyway": no crash, scores zero', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = vi.fn<(r: MiniGameResult) => void>();
    const cleanup = modules[0]!.mount(host, ctx('visual-acuity'), done);
    await flush(20);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(20);
    click(host, /^Record anyway$/);
    await flush(20);
    click(host, /^Done$/);
    await flush(20);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0].accuracy).toBe(0);
    cleanup();
  });

  it('units: metric by default, US notation when the setting says so', async () => {
    for (const [units, re, not] of [[undefined, /6\/120/, /20\/400/], ['us', /20\/400/, /6\/120/]] as const) {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const cleanup = modules[0]!.mount(host, ctx('visual-acuity', units ? { units } : {}), vi.fn());
      await flush(20);
      const lcd = host.querySelector('.va-lcd')!.textContent ?? '';
      expect(lcd).toMatch(re);
      expect(lcd).not.toMatch(not);
      expect(lcd).toContain(units === 'us' ? '20 ft' : '6 m');
      cleanup();
      host.remove();
    }
  });

  it('the how-to opens the first time and the "How to" button reopens it', async () => {
    try { localStorage.removeItem('lumen:visual-acuity:tutorial-seen'); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanup = modules[0]!.mount(host, ctx('visual-acuity'), vi.fn());
    await flush(20);
    expect(host.querySelector('.va-tut')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(20);
    expect(host.querySelector('.va-tut')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(20);
    expect(host.querySelector('.va-tut')).toBeTruthy();
    cleanup();
  });
});

describe('pinhole guidance', { timeout: 30_000 }, () => {
  it('PH-1: flip, read through the pinhole, judge, then chart; a blocked Chart names the verdict step', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const findings = buildFindings(40, { va: { OD: { uncorrected: 0.6 }, OS: { uncorrected: 0 } } });
    const cleanup = modules[1]!.mount(host, ctx('pinhole', { findings }), vi.fn());
    await flush(20);
    expect(next(host)).toContain('Put the pinhole in front of the eye');
    action(host)!.click(); // flip
    await flush(20);
    expect(next(host)).toContain('Find the smallest line read through the pinhole');
    // read from the top down to a proven pinhole line
    for (let i = 0; i < 4; i++) host.querySelector<HTMLButtonElement>('[aria-label="Bigger line"]')!.click();
    await flush(10);
    await findThreshold(host, /Judge the pinhole result/);
    expect(next(host)).toContain('Judge the pinhole result');
    expect(next(host)).toContain('Two lines or more better: improves');
    const chart = action(host)!;
    expect(chart.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('First: Judge the pinhole result');
    host.querySelector<HTMLButtonElement>('[data-testid="va-verdict-improves"]')!.click();
    await flush(20);
    expect(next(host)).toContain('Chart the pinhole result');
    expect(action(host)!.getAttribute('aria-disabled')).toBeNull();
    expect(action(host)!.textContent).toContain('improves');
    cleanup();
  });

  it('"Not needed" asks only for the chart entry', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanup = modules[1]!.mount(host, ctx('pinhole'), vi.fn());
    await flush(20);
    host.querySelector<HTMLButtonElement>('[data-testid="va-verdict-not-needed"]')!.click();
    await flush(20);
    expect(next(host)).toContain('Chart the pinhole result');
    expect(action(host)!.textContent).toBe('Chart PH OD: not needed');
    action(host)!.click();
    await flush(20);
    expect(next(host)).toContain('Now the left eye');
    cleanup();
  });
});
