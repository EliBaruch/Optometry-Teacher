import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import {
  EMERGENCY_COUNTDOWN_SEC, buildFindings, createServices, emergencyCountdownSec, memoryStorage, parTimeSec, restorePlay, trackPlay,
  type ClinicalCase, type GameServices, type MiniGameDone, type MiniGameModule, type SceneProps, type StorageAdapter,
} from '@core';
import { ServicesProvider } from '@ui-kit';
import exam from '../scenes/exam';
import emergencies from '../systems/emergencies';
import { CODE_RED_FALLBACK_SEC } from '../modes/code-red';
import { holdClockWhileHidden } from './lifecycle';

/**
 * The emergency countdown, end to end: the exam bar (exam scene) and the Code Red widget (emergencies
 * system) are two plugins that know nothing of each other, and both must show the session's one
 * countdown at every moment: running, hands-on in an instrument, tab hidden, after a reload.
 */

const Exam = exam.component as preact.FunctionComponent<SceneProps>;
const avatar = { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#223' } as const;
const kase: ClinicalCase = {
  id: 'timed-crao', difficulty: 3, tags: [],
  patient: { name: 'Ada Stone', age: 61, sex: 'F', avatar },
  chiefComplaint: 'My right eye went dark.',
  history: [{ id: 'onset', category: 'onset', q: 'When?', a: 'An hour ago.', relevance: 'key' }],
  findings: buildFindings(61, {}),
  essentialTests: ['tonometry'], helpfulTests: [],
  diagnosis: 'dx-crao', differentials: ['dx-other'], urgency: 'emergency',
  management: '', teachingPoints: [], emergency: { timeLimitSec: 150 },
};

let host: HTMLDivElement;
let services: GameServices;
let storage: StorageAdapter;
let now: number;
let done: MiniGameDone | null;
let uninstall: () => void;
let offHidden: () => void;
let page: { doc: Document & { hidden: boolean }; win: Window };

const tono: MiniGameModule = {
  id: 'tonometry', title: 'Tonometry', instructions: 'Align.', icon: 'tonometry', teaches: [],
  mount(el, _ctx, d) {
    done = d;
    el.textContent = 'tonometer';
    return () => void (done = null);
  },
  report: () => [{ label: 'IOP', value: '14 mmHg', eye: 'OD', flag: 'normal' }],
};

/** A fresh page over the same storage, with the plugins a real boot registers. */
function boot() {
  services = createServices({ now: () => now, storage });
  services.registries.cases.register(kase);
  for (const id of ['dx-crao', 'dx-other']) {
    services.registries.diagnoses.register({ id, name: id, category: 'retina', summary: '', keyFindings: [], typicalUrgency: 'emergency', pearls: [], rarity: 'common' });
  }
  services.registries.minigames.register(tono);
  for (const id of ['hub', 'exam', 'results']) services.registries.scenes.register({ id, component: () => null as never });
  uninstall = emergencies.install(services) ?? (() => {});
  const doc = Object.assign(new EventTarget(), { hidden: false }) as unknown as Document & { hidden: boolean };
  const win = Object.assign(new EventTarget(), { localStorage: {} }) as unknown as Window;
  page = { doc, win };
  offHidden = holdClockWhileHidden(services, doc, win);
}
const setHidden = (hidden: boolean) => {
  page.doc.hidden = hidden;
  act(() => void page.doc.dispatchEvent(new Event('visibilitychange')));
};
const mount = () => {
  act(() => render(<ServicesProvider services={services}><Exam services={services} params={{ caseId: kase.id, modeId: 'single' }} /></ServicesProvider>, host));
  act(() => void vi.advanceTimersByTime(60));
};
const unmount = () => act(() => render(null, host));
/** Let `ms` of real time pass, then let both clocks redraw (the bar ticks every 250 ms, the widget every frame). */
const pass = (ms: number) => {
  now += ms;
  act(() => void vi.advanceTimersByTime(300));
};
const press = (el: Element | null | undefined) => act(() => void (el as HTMLElement).click());
const bar = () => host.querySelector<HTMLElement>('.exm-bar .exm-clock');
const widget = () => host.querySelector<HTMLElement>('.cr-clock');
const read = () => ({ bar: bar()?.textContent, widget: widget()?.querySelector('.cr-clock__digits')?.textContent });
const agree = (expected: string) => expect(read()).toEqual({ bar: expected, widget: expected });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  host = document.createElement('div');
  document.body.appendChild(host);
  now = 1_800_000_000_000;
  storage = memoryStorage();
  done = null;
  boot();
  trackPlay(services);
});
afterEach(() => {
  unmount();
  offHidden();
  uninstall();
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('emergency countdown: the exam bar and the Code Red widget are one clock', () => {
  it('agree while it runs, while it stands still inside an instrument, and when it runs again', () => {
    mount();
    agree('2:30');
    pass(12_000); // taking the history
    agree('2:18');
    expect(widget()?.classList.contains('is-paused')).toBe(false);

    press([...host.querySelectorAll<HTMLElement>('.exm-tool__main')].find((b) => b.textContent?.includes('Tonometry')));
    pass(0);
    pass(10_000); // ten seconds hands-on: neither clock has moved, and both say why
    agree('2:18');
    expect(bar()?.dataset.paused).toBe('examining');
    expect(widget()?.dataset.paused).toBe('examining');
    expect(document.querySelector('[data-testid=exm-stage-clock]')?.textContent).toContain('2:18');
    pass(400_000); // ...nor after far longer than the whole countdown
    agree('2:18');
    expect(services.session.state.get()?.failed).toBeUndefined();

    act(() => void done!({ testId: 'tonometry', accuracy: 0.9, timeMs: 1, findings: [] }));
    act(() => void vi.advanceTimersByTime(600));
    pass(8_000); // back in the room
    agree('2:10');
    expect(bar()?.dataset.paused).toBeUndefined();
    expect(widget()?.dataset.paused).toBeUndefined();
  });

  it('agree after the tab was hidden and after a reload (the bug: 1:54 on the bar, 1:44 on the widget)', () => {
    mount();
    pass(6_000);
    agree('2:24');
    setHidden(true);
    pass(8_000); // eight seconds in another app
    setHidden(false);
    pass(0);
    agree('2:24');
    pass(4_000);
    agree('2:20');

    // Reload: the page goes away, a new one restores the shift, the player says they are back.
    page.win.dispatchEvent(new Event('pagehide'));
    services.save.flush();
    unmount();
    offHidden();
    uninstall();
    now += 90_000; // a minute and a half before the page is opened again
    boot();
    expect(restorePlay(services)).toEqual({ kind: 'exam', caseId: kase.id, modeId: 'single' });
    trackPlay(services);
    mount();
    pass(30_000); // the welcome note is still up: nothing moves
    agree('2:20');
    expect(widget()?.dataset.paused).toBe('held');
    press([...document.querySelectorAll<HTMLElement>('.exm-resume button')].find((b) => b.textContent?.includes('Carry on')));
    pass(0);
    agree('2:20');
    pass(5_000);
    agree('2:15');
    expect(widget()?.dataset.paused).toBeUndefined();
    // The arrival card is not replayed for a patient who never left the chair.
    expect(document.querySelector('.cr-arrival')).toBeNull();
  });

  it('never differ by more than rounding in the last ten seconds, and the widget cannot reach zero before the case times out', () => {
    mount();
    pass(141_000);
    const r = read();
    expect(r.bar).toBe('0:09');
    expect(Math.ceil(parseFloat(r.widget!))).toBe(9); // the widget shows tenths in the final seconds
    pass(8_800);
    expect(services.session.state.get()?.failed).toBeUndefined();
    expect(parseFloat(read().widget!)).toBeGreaterThan(0);
    pass(400);
    expect(services.session.state.get()?.failed).toBe('timeout');
  });
});

describe('emergency countdown lengths', () => {
  type Mod = { default?: unknown };
  const cases = Object.entries(import.meta.glob<Mod>(['../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true }))
    .flatMap(([, m]) => (m.default === undefined ? [] : Array.isArray(m.default) ? m.default : [m.default]) as ClinicalCase[]);
  const timed = cases.filter((c) => c.emergency);

  it('every timed case carries the countdown its difficulty calls for: 150 s up to difficulty 3, 180 s above', () => {
    expect(timed.length).toBeGreaterThanOrEqual(8);
    for (const c of timed) expect(c.emergency!.timeLimitSec, c.id).toBe(emergencyCountdownSec(c.difficulty));
    expect(new Set(timed.map((c) => c.emergency!.timeLimitSec))).toEqual(new Set([150, 180]));
  });

  it('par stays 60% of the countdown, and Code Red falls back to the standard countdown for untimed urgent cases', () => {
    for (const c of timed) expect(parTimeSec(c), c.id).toBe(Math.round(c.emergency!.timeLimitSec * 0.6));
    expect(CODE_RED_FALLBACK_SEC).toBe(EMERGENCY_COUNTDOWN_SEC);
  });
});
