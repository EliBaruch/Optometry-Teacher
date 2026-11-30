import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type Locale, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import modules from './index';
import { convergenceScenario, motilityScenario } from './practice';

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const mod = (id: 'motility' | 'convergence') => modules.find((m) => m.id === id)!;
let observers: { disconnected: boolean }[];

type Opts = { mode?: 'case' | 'practice'; locale?: Locale; normal?: boolean; onRecord?: (r: MiniGameResult) => void };
function ctxFor(id: 'motility' | 'convergence', o: Opts = {}): RecordingContext {
  const rng = createRng('mount-' + id);
  const sc = (id === 'motility' ? motilityScenario : convergenceScenario)(rng.fork('s'), 0.5);
  return {
    testId: id, patient: sc.patient, findings: o.normal ? buildFindings(30) : sc.findings, mode: o.mode ?? 'case', difficulty: 0.5, rng,
    audio: nullAudio, fx: nullFx, reducedMotion: true, locale: o.locale ?? 'en', onRecord: o.onRecord,
  } as MiniGameContext as RecordingContext;
}
const click = (host: HTMLElement, text: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const key = (host: HTMLElement, k: string) => host.querySelector('.lm-guide')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => {
  observers = [];
  try { localStorage.setItem('lumen.motility.tutorial.v1', '1'); localStorage.setItem('lumen.convergence.tutorial.v1', '1'); } catch { /* ignore */ }
  vi.stubGlobal('ResizeObserver', class { rec = { disconnected: false }; constructor() { observers.push(this.rec); } observe() {} unobserve() {} disconnect() { this.rec.disconnected = true; } });
  // jsdom has no canvas: the eye painter must cope with a null context
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('mount lifecycle', () => {
  for (const m of modules) {
    it(`${m.id}: mounts in the guidance shell and the cleanup leaves the host empty`, async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const cleanup = m.mount(host, ctxFor(m.id as 'motility' | 'convergence'), vi.fn());
      await flush(40);
      expect(host.querySelector('.lm-guide.mot-root')).not.toBeNull();
      expect(host.querySelector('[data-testid="guide-next"]')).not.toBeNull();
      cleanup();
      expect(host.childElementCount).toBe(0);
      expect(host.classList.contains('mot-host')).toBe(false);
      expect(observers.every((o) => o.disconnected)).toBe(true);
      host.remove();
    });
  }
});

describe('motility: the nine positions', () => {
  for (const locale of ['en', 'he'] as const) {
    it(`${locale}: all nine positions are on the stage, patient's right on the examiner's left (clinical orientation, not mirrored)`, async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const cleanup = mod('motility').mount(host, ctxFor('motility', { locale }), vi.fn());
      await flush(40);
      const stage = host.querySelector<HTMLElement>('.mot-stage')!;
      expect(stage.getAttribute('dir')).toBe('ltr');
      const at = (id: string) => host.querySelector<HTMLElement>(`#mot-${id}`)!.style;
      expect([...host.querySelectorAll('.mot-node')]).toHaveLength(9);
      // 4 and 6 (the middle row's sides) are exactly where the keypad layout puts them
      expect([at('right').left, at('right').top]).toEqual(['10%', '50%']);
      expect([at('left').left, at('left').top]).toEqual(['90%', '50%']);
      expect(host.querySelector('#mot-right b')!.textContent).toBe('4');
      expect(host.querySelector('#mot-left b')!.textContent).toBe('6');
      expect(host.querySelector('#mot-upRight b')!.textContent).toBe('7');
      expect(host.querySelector('#mot-downLeft b')!.textContent).toBe('3');
      // the charts keep the same spatial order in both editions
      for (const g of host.querySelectorAll('.mot-chart__grid')) expect(g.getAttribute('dir')).toBe('ltr');
      cleanup();
    });
  }

  it('the nine positions are drawn above the eyes (on a phone the eyes fill the stage and hid 4 and 6)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = mod('motility').mount(host, ctxFor('motility'), vi.fn());
    await flush(40);
    const kids = [...host.querySelector('.mot-stage')!.children];
    const eyes = kids.findIndex((e) => e.classList.contains('mot-eyes'));
    const nodes = kids.map((e, i) => (e.classList.contains('mot-node') ? i : -1)).filter((i) => i >= 0);
    expect(eyes).toBeGreaterThan(-1);
    expect(nodes.every((i) => i > eyes)).toBe(true);
    cleanup();
  });
});

describe('motility: guidance, Record and grading', () => {
  it('the next-step line starts with the sweep and says how long to rest on a position', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = mod('motility').mount(host, ctxFor('motility'), vi.fn());
    await flush(40);
    expect(next(host)).toContain('Move the wand to all nine positions');
    expect(next(host)).toContain('about half a second');
    // the one hint line is gone: nothing but the shell says what to do next
    expect(host.querySelector('.mot-head__hint, .mot-tabs, .mot-toast')).toBeNull();
    cleanup();
  });

  it('Record with nothing done is pressable, lists only the sweep (grading is never "missing"), and "Keep examining" loses nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const cleanup = mod('motility').mount(host, ctxFor('motility', { onRecord: (r) => recorded.push(r) }), vi.fn());
    await flush(40);
    const rec = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(rec.disabled).toBe(false);
    rec.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Still to do');
    expect(gate.textContent).toContain('Move the wand to all nine positions');
    expect(gate.textContent).not.toContain('Grade only what moved abnormally');
    click(host, /^Keep examining$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(recorded).toHaveLength(0);
    cleanup();
  });

  it('"Record anyway" with nothing done does not crash; the result reaches the host at Record, and done fires once, from Done', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const cleanup = mod('motility').mount(host, ctxFor('motility', { onRecord: (r) => recorded.push(r) }), (r) => done.push(r));
    await flush(40);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    expect(host.textContent).toContain('Findings recorded');
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.testId).toBe('motility');
    expect(Number.isFinite(recorded[0]!.accuracy)).toBe(true);
    expect(recorded[0]!.perfect).toBe(false);
    expect(done).toHaveLength(0);
    // the review has exactly one closing button
    expect([...host.querySelectorAll('.mot-overlay button')].filter((b) => /^(Done|Finish|Write to chart)$/.test(b.textContent?.trim() ?? ''))).toHaveLength(1);
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    cleanup();
  });

  it('a normal patient: sweep the nine positions and Record goes straight through, without touching a single grading cell', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const cleanup = mod('motility').mount(host, ctxFor('motility', { normal: true, onRecord: (r) => recorded.push(r) }), vi.fn());
    await flush(40);
    // every cell starts quiet and says it is not changed (recorded as full)
    const cells = [...host.querySelectorAll<HTMLElement>('.mot-chart__grid button')];
    expect(cells).toHaveLength(16);
    expect(cells.every((c) => c.classList.contains('is-untouched') && /full, not changed/.test(c.getAttribute('aria-label') ?? ''))).toBe(true);
    const idOf: Record<string, string> = { 7: 'upRight', 8: 'up', 9: 'upLeft', 4: 'right', 5: 'primary', 6: 'left', 1: 'downRight', 2: 'down', 3: 'downLeft' };
    // the wand must rest on a position (about 0.4 s) before it counts: wait for the tick, not for a fixed time
    const rest = async (k: string) => {
      key(host, k);
      for (let t = 0; t < 60 && !host.querySelector(`#mot-${idOf[k]}.is-seen`); t++) await flush(100);
      expect(host.querySelector(`#mot-${idOf[k]}.is-seen`)).not.toBeNull();
    };
    for (const k of ['7', '8']) await rest(k);
    expect(next(host)).toMatch(/[67] positions left/);
    for (const k of ['9', '4', '5', '6', '1', '2', '3']) await rest(k);
    await flush(60);
    // the sweep is done: the next step is the optional grading, and it says an all-full examination just needs Record
    expect(next(host)).toContain('Grade only what moved abnormally');
    expect(next(host)).toContain('just press Record');
    expect(host.querySelector('[data-testid="guide-steps"]')!.textContent).toContain('1/1');
    click(host, /Record findings/);
    await flush(60);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBeGreaterThan(0.95);
    expect(recorded[0]!.perfect).toBe(true);
    cleanup();
  }, 30000);

  it('grading a cell fills and marks it; untouched cells stay quiet; the step says how many were graded; a missed deficit still scores as wrong', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const findings = buildFindings(60, { motility: { versions: { left: { OD: 0, OS: -3 }, upLeft: { OD: 0, OS: -2 }, downLeft: { OD: 0, OS: -2 } } } });
    const recorded: MiniGameResult[] = [];
    const ctx = { ...ctxFor('motility', { onRecord: (r) => recorded.push(r) }), findings } as RecordingContext;
    const cleanup = mod('motility').mount(host, ctx, vi.fn());
    await flush(40);
    const grades = () => [...host.querySelectorAll<HTMLElement>('.mot-strip__row button')];
    // before a cell is chosen the grade buttons say why they do nothing
    expect(grades()[0]!.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why-inline"]')!.textContent).toContain('To grade a position, tap it on the OD or OS chart');
    const os = host.querySelectorAll<HTMLElement>('.mot-chart__grid')[1]!;
    const cell = [...os.querySelectorAll<HTMLElement>('button')].find((b) => /OS left gaze/.test(b.getAttribute('aria-label') ?? ''))!;
    cell.click();
    await flush(20);
    grades().find((b) => b.textContent === '−3')!.click();
    await flush(30);
    const after = [...host.querySelectorAll<HTMLElement>('.mot-chart__grid')[1]!.querySelectorAll<HTMLElement>('button')].find((b) => /OS left gaze/.test(b.getAttribute('aria-label') ?? ''))!;
    expect(after.classList.contains('is-edited')).toBe(true);
    expect(after.getAttribute('data-g')).toBe('-3');
    expect(host.querySelectorAll('.mot-cellc.is-edited')).toHaveLength(1);
    expect(host.querySelectorAll('.mot-cellc.is-untouched')).toHaveLength(15);
    // record everything else as untouched: the missed underactions score as wrong
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(60);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBeLessThan(0.75);
    cleanup();
  });

  it('the how-to opens the first time, and "How to" reopens it at any time', async () => {
    try { localStorage.removeItem('lumen.motility.tutorial.v1'); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = mod('motility').mount(host, ctxFor('motility'), vi.fn());
    await flush(40);
    expect(host.querySelector('.mot-card--tut')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    expect(host.querySelector('.mot-card--tut')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    click(host, /^Next$/);
    await flush(30);
    click(host, /^Next$/);
    await flush(30);
    expect(host.querySelector('.mot-card--tut')!.textContent).toContain('Grade only what is abnormal');
    expect(host.querySelector('.mot-help')).toBeNull();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, with the grading rule', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = mod('motility').mount(host, ctxFor('motility', { locale: 'he' }), vi.fn());
    await flush(40);
    expect(next(host)).toContain('העבירו את השרביט בכל תשעת המצבים');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect(host.querySelector('[data-testid="guide-record"]')!.getAttribute('aria-label')).toBe('רשמו את הממצאים');
    cleanup();
  });
});

describe('convergence: one step per phase', () => {
  /** Hold-free tap of the arrow keys: each press nudges the target 1 cm. */
  const taps = (host: HTMLElement, k: 'ArrowLeft' | 'ArrowRight', n: number) => {
    for (let i = 0; i < n; i++) {
      key(host, k);
      window.dispatchEvent(new KeyboardEvent('keyup', { key: k }));
    }
  };

  it('Record with nothing done lists every step, "Record anyway" does not crash and scores them as not done', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const cleanup = mod('convergence').mount(host, ctxFor('convergence', { onRecord: (r) => recorded.push(r) }), (r) => done.push(r));
    await flush(40);
    click(host, /Record findings/);
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!.textContent!;
    for (const s of ['Bring the target in until one eye drifts out', 'Move the target away until the eyes are straight again', 'Bring the letters in until they stay blurred']) expect(gate).toContain(s);
    click(host, /^Record anyway$/);
    await flush(60);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBeLessThan(0.2);
    expect(recorded[0]!.perfect).toBe(false);
    expect(host.textContent).toContain('not measured');
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    cleanup();
  });

  it('each phase is its own step with its own action name; a blocked action says why; the other eye is handed over in words', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const cleanup = mod('convergence').mount(host, ctxFor('convergence', { normal: true, onRecord: (r) => recorded.push(r) }), (r) => done.push(r));
    await flush(40);
    const action = () => host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    const why = () => host.querySelector('[data-testid="guide-why"]')?.textContent ?? '';
    // break: named, and blocked while both eyes are still fused
    expect(next(host)).toContain('Bring the target in until one eye drifts out');
    expect(action().textContent).toContain('Mark break point');
    expect(action().getAttribute('aria-disabled')).toBe('true');
    expect(why()).toContain('Both eyes are still fused');
    // the how-to's own button replaces the old info button
    expect(host.querySelector('.mot-help')).toBeNull();
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(0);
    taps(host, 'ArrowLeft', 38);
    await flush(900);
    expect(action().getAttribute('aria-disabled')).toBeNull();
    action().click();
    await flush(40);
    // recovery: a different step and a different name, blocked while one eye is still out
    expect(next(host)).toContain('Move the target away until the eyes are straight again');
    expect(action().textContent).toContain('Mark recovery point');
    expect(action().getAttribute('aria-disabled')).toBe('true');
    expect(why()).toContain('One eye is still out');
    taps(host, 'ArrowRight', 14);
    await flush(900);
    expect(action().getAttribute('aria-disabled')).toBeNull();
    action().click();
    await flush(40);
    // push-up: the eye switch appears, one eye at a time
    expect(next(host)).toContain('Bring the letters in until they stay blurred');
    expect(next(host)).toContain('OD');
    expect(action().textContent).toContain('Mark blur point');
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
    action().click();
    await flush(40);
    expect(next(host)).toContain('Now the left eye');
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toContain('OD');
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(40);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toContain('OS');
    expect(action().textContent).toContain('Mark blur point');
    action().click();
    await flush(40);
    expect(next(host)).toContain('All steps done');
    // everything is marked: Record goes straight through
    click(host, /Record findings/);
    await flush(60);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(recorded).toHaveLength(1);
    expect(Number.isFinite(recorded[0]!.accuracy)).toBe(true);
    expect(done).toHaveLength(0);
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    cleanup();
  }, 20000);

  it('Hebrew edition: the same step names in Hebrew', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = mod('convergence').mount(host, ctxFor('convergence', { locale: 'he' }), vi.fn());
    await flush(40);
    expect(next(host)).toContain('קרבו את המטרה עד שעין אחת סוטה החוצה');
    expect(host.querySelector('[data-testid="guide-action"]')!.textContent).toContain('סמנו נקודת שבירה');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    cleanup();
  });

  it('the how-to reopens from the shell button', async () => {
    try { localStorage.removeItem('lumen.convergence.tutorial.v1'); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = mod('convergence').mount(host, ctxFor('convergence'), vi.fn());
    await flush(40);
    expect(host.querySelector('.mot-card--tut')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    expect(host.querySelector('.mot-card--tut')).toBeTruthy();
    cleanup();
  });
});
