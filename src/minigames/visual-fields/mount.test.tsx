import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type MiniGameContext, type MiniGameResult } from '@core';
import type { RecordingContext } from '@ui-kit';
import { practiceScenario } from './practice';
import { stepFocus } from './Bowl';
import { grid242, type FieldPoint } from './model';
import type { PointResult, Responder, TestMode } from './patient';
import visualFields from './index';

/** A runner that finishes every probe at once, so a test can plot points without waiting for real flash timing. */
vi.mock('./runner', () => {
  class FakeRunner {
    speed = 1;
    fast = false;
    fastMs = 1;
    private jobs: { eye: 'OD' | 'OS'; result: PointResult }[] = [];
    get busy() { return this.jobs.length > 0; }
    queued() { return this.jobs.map((j) => ({ x: j.result.x, y: j.result.y })); }
    enqueue(r: Responder, p: FieldPoint, mode: TestMode) {
      if (this.jobs.some((j) => j.result.x === p.x && j.result.y === p.y)) return false;
      this.jobs.push({ eye: r.eye, result: { x: p.x, y: p.y, mode, db: 28, seen: true, flashes: 1 } });
      return true;
    }
    cancel() { this.jobs = []; }
    update() {
      const out: unknown[] = this.jobs.map((j) => ({ type: 'result', eye: j.eye, result: j.result }));
      if (out.length) { this.jobs = []; out.push({ type: 'idle' }); }
      return out;
    }
  }
  return { FAST_POINT_MS: 1, Runner: FakeRunner };
});

vi.setConfig({ testTimeout: 30000 });
const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Wait (up to 3 s) until `sel` exists: the shell rings the current control in an effect, a moment after the render. */
const ringed = async (host: HTMLElement, sel: string) => {
  for (let i = 0; i < 60 && !host.querySelector(sel); i++) await flush(50);
  return host.querySelector(sel);
};
const TUT = 'lumen.visual-fields.tutorial.v1';
const realRaf = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);

function ctxFor(mode: 'case' | 'practice', locale: 'en' | 'he' = 'en'): MiniGameContext {
  const sc = practiceScenario(createRng(3), 0.5);
  const findings = buildFindings(60, { fields: { OD: 'left-hemianopia', OS: 'left-hemianopia' } });
  return { testId: 'visual-fields', patient: sc.patient, findings, mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion: true, locale };
}
const btn = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll('button')].find((x) => text.test(x.textContent ?? ''));
const click = (host: HTMLElement, text: RegExp) => {
  const b = btn(host, text);
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const KEYS: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
/** The arrow keys that walk the bowl's focus from one 30-2 location to another (shortest walk). */
function keysBetween(from: FieldPoint, to: FieldPoint): string[] {
  const key = (p: FieldPoint) => `${p.x},${p.y}`;
  const seen = new Map<string, string[]>([[key(from), []]]);
  const queue = [from];
  while (queue.length) {
    const p = queue.shift()!;
    if (key(p) === key(to)) return seen.get(key(p))!;
    for (const [name, [dx, dy]] of Object.entries(KEYS)) {
      const q = stepFocus(p, dx, dy);
      if (!seen.has(key(q))) { seen.set(key(q), [...seen.get(key(p))!, name]); queue.push(q); }
    }
  }
  throw new Error('unreachable location');
}
/** Plot `n` distinct points on the eye on the instrument, through the bowl's keyboard path (the focus starts at 3° / 3°). */
const probe = async (host: HTMLElement, n: number) => {
  const dish = host.querySelector<HTMLElement>('[data-testid="vf-bowl"]')!;
  const key = (k: string) => dish.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  let at: FieldPoint = { x: 3, y: 3 };
  for (const to of [{ x: 3, y: 3 }, ...grid242('OD').filter((p) => !(p.x === 3 && p.y === 3))].slice(0, n)) {
    for (const k of keysBetween(at, to)) { key(k); await flush(5); }
    at = to;
    key('Enter');
    await flush(25);
  }
};

beforeEach(() => {
  try { localStorage.setItem(TUT, '1'); } catch { /* ignore */ }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => realRaf(cb));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('visual fields mount', () => {
  it('mounts in the shell with the bowl in the view slot, no tabs, and unmounts cleanly', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const errors = vi.spyOn(console, 'error');
    const cleanup = visualFields.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.lm-guide__view [data-testid="vf-bowl"]')).toBeTruthy();
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
    expect(host.querySelector('.vf-tabs, .vf__head, .vf__foot')).toBeNull();
    cleanup();
    await flush(20);
    expect(host.innerHTML).toBe('');
    expect(errors).not.toHaveBeenCalled();
  });

  it('the next-step line states the test with its useful-test advice, then hands over, then asks for the patterns and the site', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = visualFields.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(next(host)).toContain('Test at least 6 points in the right eye');
    // VF-4: what makes a useful test is in the step detail, not only in the how-to
    expect(next(host)).toContain('all four quadrants');
    expect(next(host)).toContain('edge');
    expect(next(host)).toContain('blind spot about 15° temporal');
    // Interpret is blocked at the pinned bar, with the reason in words (never a silently dead button)
    const action = host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(action.textContent).toContain('Interpret fields');
    expect(action.disabled).toBe(false);
    expect(action.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('First: Test at least 6 points in the right eye');
    await probe(host, 6);
    expect(host.querySelector('[data-testid="guide-steps"]')!.textContent).toContain('1/5');
    expect(next(host)).toContain('Test at least 6 points in the left eye');
    // the eye is handed over in words, as the pinned action
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    expect(host.querySelector('.lm-guide__eyebtn.is-on')!.textContent).toContain('OS');
    await probe(host, 6);
    expect(next(host)).toContain('Name the pattern in the right eye');
    expect(next(host)).toContain('press “Interpret fields” below');
    cleanup();
  });

  it('interpretation: patterns per eye, then the lesion on the pathway; the pathway is the ringed control for the last step', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = visualFields.mount(host, ctxFor('case'), () => {});
    await flush(60);
    await probe(host, 6);
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    await probe(host, 6);
    const go = host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(go.textContent).toContain('Interpret fields');
    expect(go.getAttribute('aria-disabled')).toBeNull();
    go.click();
    await flush(40);
    expect(host.querySelector('.vf-printwrap')).toBeNull();
    expect(next(host)).toContain('Name the pattern in the right eye');
    expect(await ringed(host, '.vf-section[data-guide-current]')).toBeTruthy();
    click(host, /Hemianopia/);
    await flush(30);
    // a family with sides is not named until the side is: no silent default
    expect(next(host)).toContain('Name the pattern in the right eye');
    // the side row is now the control the step needs (the whole picker is taller than a small phone's controls region)
    expect(await ringed(host, '.vf-picker__sides[data-guide-current]')).toBeTruthy();
    expect(host.querySelector('.vf-section[data-guide-current]')).toBeNull();
    expect(host.querySelector('.vf-picker__sides')!.classList.contains('vf-picker__sides--four')).toBe(false);
    host.querySelector<HTMLButtonElement>('[data-testid="vf-side-left"]')!.click();
    await flush(30);
    expect(next(host)).toContain('Name the pattern in the left eye');
    // the instrument eye still has no pattern named for the other eye: the pinned action hands over
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    click(host, /Hemianopia/);
    await flush(30);
    host.querySelector<HTMLButtonElement>('[data-testid="vf-side-left"]')!.click();
    await flush(30);
    expect(next(host)).toContain('Place the lesion on the visual pathway');
    const target = (await ringed(host, '.vf-section--path[data-guide-current]'))!;
    expect(target.querySelector('[data-testid="vf-loc-retro-right"]')).toBeTruthy();
    host.querySelector<HTMLButtonElement>('[data-testid="vf-loc-retro-right"]')!.click();
    await flush(30);
    expect(next(host)).toContain('All steps done');
    cleanup();
  });

  it('a family with four sides keeps them in one row, the side row carries the step target, and the long name can break', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = visualFields.mount(host, ctxFor('case'), () => {});
    await flush(60);
    await probe(host, 6);
    click(host, /^Go to the left eye \(OS\)$/);
    await flush(30);
    await probe(host, 6);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!.click();
    await flush(40);
    const tile = host.querySelector<HTMLButtonElement>('[data-testid="vf-family-quadrantanopia"]')!;
    expect(tile.textContent).toContain('Quadrant\u00ADanopia');
    expect(tile.textContent!.replace(/\u00AD/g, '')).toContain('Quadrantanopia');
    tile.click();
    await flush(30);
    const sides = host.querySelector('.vf-picker__sides')!;
    expect(sides.classList.contains('vf-picker__sides--four')).toBe(true);
    expect(sides.querySelectorAll('button')).toHaveLength(4);
    expect(sides.querySelectorAll('button small')).toHaveLength(4); // the anatomical names stay in the page for screen readers
    expect(await ringed(host, '.vf-picker__sides[data-guide-current]')).toBeTruthy();
    cleanup();
  });

  it('Record is pressable from the start, lists every step, and "Keep examining" loses nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const results: MiniGameResult[] = [];
    const cleanup = visualFields.mount(host, ctxFor('case'), (r) => results.push(r));
    await flush(60);
    const record = host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!;
    expect(record.disabled).toBe(false);
    record.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    expect(gate.textContent).toContain('Place the lesion on the visual pathway');
    click(host, /^Keep examining$/);
    await flush(30);
    expect(host.querySelector('[data-testid="guide-gate"]')).toBeNull();
    expect(host.querySelector('.vf-review')).toBeNull();
    expect(results).toHaveLength(0);
    cleanup();
  });

  it('Record anyway with nothing done: no crash, scores nothing, charts at once; Done only closes (once)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const errors = vi.spyOn(console, 'error');
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('case'), onRecord: (r) => recorded.push(r) };
    const cleanup = visualFields.mount(host, ctx, (r) => done.push(r));
    await flush(60);
    click(host, /Record findings/);
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(80);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.accuracy).toBe(0);
    expect(recorded[0]!.perfect).toBe(false);
    expect(done).toHaveLength(0);
    expect(host.querySelector('.vf-review')).toBeTruthy();
    expect(host.textContent).toContain('Findings recorded');
    for (const label of [/Add to chart/, /Close & chart/, /^Finish$/]) expect(btn(host, label)).toBeUndefined();
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    expect(errors).not.toHaveBeenCalled();
    cleanup();
  });

  it('the how-to opens the first time, and the "How to" button reopens it at any time', async () => {
    try { localStorage.removeItem(TUT); } catch { /* ignore */ }
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = visualFields.mount(host, ctxFor('case'), () => {});
    await flush(60);
    expect(host.querySelector('.vf-tutorial')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    expect(host.querySelector('.vf-tutorial')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    expect(host.querySelector('.vf-tutorial')).toBeTruthy();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, no doctor titles', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const cleanup = visualFields.mount(host, ctxFor('case', 'he'), () => {});
    await flush(60);
    expect(next(host)).toContain('בדקו לפחות 6 נקודות בעין ימין');
    expect(next(host)).toContain('15°');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect(host.textContent).not.toMatch(/דוקטור|ד״ר|\bDr\b|Doctor/);
    cleanup();
  });
});
