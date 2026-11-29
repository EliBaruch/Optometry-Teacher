import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import {
  buildFindings, createServices, memoryStorage, restorePlay, trackPlay,
  type ClinicalCase, type GameEvents, type GameServices, type MiniGameContext, type MiniGameDone, type MiniGameModule, type SceneProps,
  type StorageAdapter,
} from '@core';
import { ServicesProvider } from '@ui-kit';
import exam from './index';
import { chipText, hintTextOf } from './ExamScene';
import { boardOrder } from './logic';
import { S } from './strings';

/**
 * The exam room and reliability: a reloaded shift comes back as it was with the clock held, the
 * clock stops for tutorials and while the room is off screen, and system Back never walks out.
 */

const Exam = exam.component as preact.FunctionComponent<SceneProps>;
const avatar = { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#223' } as const;
const kase: ClinicalCase = {
  id: 'test-glaucoma', difficulty: 3, tags: ['painful'],
  patient: { name: 'Ada Stone', age: 61, sex: 'F', occupation: 'Baker', personality: 'Cheerful.', avatar },
  chiefComplaint: 'My eye hurts and the lights have halos.',
  history: [
    { id: 'onset', category: 'onset', q: 'When did it start?', a: 'Last night.', relevance: 'key' },
    { id: 'fam', category: 'family', q: 'Anyone in the family with eye problems?', a: 'My mother was blind in one eye.', relevance: 'helpful' },
  ],
  findings: buildFindings(61, {}),
  essentialTests: ['tonometry'], helpfulTests: [],
  diagnosis: 'dx-acg', differentials: ['dx-uveitis', 'dx-conj'], urgency: 'emergency',
  management: '', teachingPoints: [],
};

let host: HTMLDivElement;
let services: GameServices;
let storage: StorageAdapter;
let now: number;
let game: { ctx: MiniGameContext; done: MiniGameDone } | null;

const tono: MiniGameModule = {
  id: 'tonometry', title: 'Tonometry', instructions: 'Align.', icon: 'tonometry', teaches: [],
  mount(el, ctx, done) {
    game = { ctx, done };
    el.textContent = 'tonometer';
    return () => void (game = null);
  },
  report: () => [{ label: 'IOP', value: '52 mmHg', eye: 'OD', flag: 'critical' }],
};

/** A fresh page over the same storage (what a reload gives the player). */
function boot(locale: 'en' | 'he' = 'en'): GameServices {
  const s = createServices({ now: () => now, storage, locale });
  s.registries.cases.register(kase);
  for (const [id, name, category] of [['dx-acg', 'Acute angle closure', 'glaucoma'], ['dx-uveitis', 'Anterior uveitis', 'anterior'], ['dx-conj', 'Conjunctivitis', 'anterior']] as const) {
    s.registries.diagnoses.register({ id, name, category, summary: '', keyFindings: [], typicalUrgency: 'urgent', pearls: [], rarity: 'common' });
  }
  s.registries.minigames.register(tono);
  for (const id of ['hub', 'exam', 'results']) s.registries.scenes.register({ id, component: () => null as never });
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  host = document.createElement('div');
  document.body.appendChild(host);
  now = 1_000_000;
  storage = memoryStorage();
  services = boot();
  trackPlay(services);
  game = null;
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = (params: Record<string, unknown> = { caseId: kase.id, modeId: 'single' }) => {
  act(() => render(<ServicesProvider services={services}><Exam services={services} params={params} /></ServicesProvider>, host));
  act(() => void vi.advanceTimersByTime(50));
};
const unmount = () => act(() => render(null, host));
const press = (el: Element | null | undefined) => act(() => void (el as HTMLElement).click());
const byText = (sel: string, text: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((b) => b.textContent?.includes(text));
const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const clockText = () => host.querySelector('[role=timer]')?.textContent ?? '';
const session = () => services.session.state.get()!;
/** Close the page as a browser does, open it again, restore, and show the scene the app would route to. */
function reload(locale: 'en' | 'he' = 'en') {
  services.session.hold('hidden');
  services.save.flush();
  unmount();
  services = boot(locale);
  const restored = restorePlay(services);
  trackPlay(services);
  if (restored?.kind === 'exam') mount({ caseId: restored.caseId, modeId: restored.modeId });
  return restored;
}
const resumeButton = () => byText('.exm-resume button', S.en.resumeGo);

describe('exam room after a reload', () => {
  it('shows the same patient, questions, chart, hint, suspects and answer-card order, with a friendly way back in', () => {
    mount();
    const startedAt = session().startedAt;
    press(byText('.exm-q', 'When did it start?'));
    press(byText('.exm-tool__tech', '') ?? host.querySelector('.exm-tool__tech')); // the technician runs tonometry
    tick(800);
    press(host.querySelector('button[aria-label^="Ask a colleague"]'));
    press(byText('.exm-suspects button', 'Pin a suspect'));
    tick(100);
    press(byText('.exm-opt', 'Anterior uveitis'));
    press(byText('.exm-opt', 'Conjunctivitis'));
    tick(100);
    const before = session();
    expect(before.askedQuestions).toEqual(['onset']);
    expect(before.testsDone.tonometry?.autoRun).toBe(true);
    expect(before.hintsUsed).toBe(1);
    expect(before.suspects).toEqual(['dx-uveitis', 'dx-conj']);
    const order = boardOrder(kase, startedAt);
    now += 45_000;

    expect(reload()).toEqual({ kind: 'exam', caseId: kase.id, modeId: 'single' });
    // A clear, friendly way back in: the room is there, the clock is held until the player says so.
    expect(document.querySelector('.exm-resume')?.textContent).toContain(S.en.resumeTitle);
    expect(document.querySelector('.exm-resume')?.textContent).toContain('Ada is still in the chair');
    expect(services.session.held()).toBe(true);
    const back = session();
    expect(back).toMatchObject({ caseId: kase.id, startedAt, askedQuestions: ['onset'], hintsUsed: 1, hintIds: before.hintIds, suspects: ['dx-uveitis', 'dx-conj'] });
    expect(back.chart).toEqual(before.chart);
    // The room shows it all again.
    expect(host.textContent).toContain('Last night.'); // the answer, back in the conversation log
    expect(host.textContent).toContain('52 mmHg'); // the chart row
    expect([...host.querySelectorAll('.exm-pin__name')].map((n) => n.textContent)).toEqual(['Anterior uveitis', 'Conjunctivitis']);
    expect(host.textContent).toContain(hintTextOf(before.hintIds![0]!, 'en')!); // the hint that was given, not a new one
    press(resumeButton());
    tick(300);
    expect(document.querySelector('.exm-resume.is-open')).toBeNull();
    press(byText('button', 'Diagnose'));
    tick(100);
    expect([...document.querySelectorAll<HTMLInputElement>('.exm-board input[name=dx]')].map((r) => r.value)).toEqual(order);
  });

  it('the clock is held from the moment the page went away until the player carries on', () => {
    services.session.start(kase, 'code-red', 120);
    mount({ caseId: kase.id, modeId: 'code-red' });
    now += 30_000;
    tick(300);
    expect(clockText()).toContain('1:30');
    reload();
    now += 3_600_000; // an hour later
    tick(1000);
    expect(session().failed).toBeUndefined(); // no timeout waiting behind the welcome note
    expect(clockText()).toContain('1:30');
    const started: GameEvents['case:started'][] = [];
    services.bus.on('case:started', (e) => started.push(e));
    press(resumeButton());
    tick(300);
    expect(services.session.held()).toBe(false);
    expect(started).toEqual([{ caseId: kase.id, modeId: 'code-red', emergency: true, timeLimitSec: 120, resumed: true }]);
    now += 10_000;
    tick(300);
    expect(clockText()).toContain('1:20');
    // The countdown still ends the case, but only after time the player really had on screen.
    now += 81_000;
    tick(500);
    expect(session().failed).toBe('timeout');
    expect(services.router.current.get()).toMatchObject({ id: 'results', params: { timeout: true } });
  });

  it('greets in Hebrew in the Hebrew edition', () => {
    mount();
    reload('he');
    const note = document.querySelector('.exm-resume')!;
    expect(note.textContent).toContain(S.he.resumeTitle);
    expect(note.textContent).toContain(S.he.resumeGo);
    expect(S.he.resumeBody('עדה', 'F', true)).toContain('השעון נעצר');
    expect(S.en.resumeBody('Ada', 'F', false)).toContain('not counted');
  });
});

describe('exam room clock', () => {
  it('a tutorial inside an instrument holds the whole case clock; playing the instrument only stops the countdown', () => {
    services.session.start(kase, 'code-red', 60);
    mount({ caseId: kase.id, modeId: 'code-red' });
    now += 10_000;
    press(byText('.exm-tool__main', 'Tonometry'));
    tick(100);
    expect(typeof game?.ctx.onTutorial).toBe('function');
    act(() => game!.ctx.onTutorial!(true)); // the game opens its first-time tutorial
    now += 300_000; // five minutes reading it: five times the whole countdown
    tick(1000);
    expect(session().failed).toBeUndefined();
    expect(services.session.elapsedSec()).toBe(10);
    expect(services.session.stageSec()).toBe(0);
    act(() => game!.ctx.onTutorial!(false));
    now += 20_000; // now the instrument is being played: stage time, which the countdown does not count
    tick(300);
    expect(services.session.elapsedSec()).toBe(30);
    expect(services.session.stageSec()).toBe(20);
    expect(services.session.countdown()).toMatchObject({ remainingSec: 50, paused: 'examining' });
  });

  it('the countdown stands still, and says so, while hands-on in an instrument; it runs on the board; timeout comes from decision time only', () => {
    services.session.start(kase, 'code-red', 60);
    mount({ caseId: kase.id, modeId: 'code-red' });
    const bar = () => host.querySelector<HTMLElement>('.exm-bar .exm-clock')!;
    const stageClock = () => document.querySelector<HTMLElement>('[data-testid=exm-stage-clock]');
    now += 10_000;
    tick(300);
    expect(bar().textContent).toBe('0:50');
    expect(bar().classList.contains('is-paused')).toBe(false);
    expect(stageClock()).toBeNull();

    press(byText('.exm-tool__main', 'Tonometry'));
    tick(300);
    now += 600_000; // ten careful minutes at the tonometer: ten times the whole countdown
    tick(1000);
    expect(session().failed).toBeUndefined();
    // Both clocks the player can see read the same, unmoved time, and both show the paused state.
    expect(bar().textContent).toBe('0:50');
    expect(bar().classList.contains('is-paused')).toBe(true);
    expect(bar().getAttribute('aria-label')).toBe(S.en.timeLeftLabel('examining'));
    expect(stageClock()?.textContent).toContain('0:50');
    expect(stageClock()?.textContent).toContain(S.en.clockPaused('examining'));
    expect(stageClock()?.dataset.paused).toBe('examining');

    act(() => void game!.done({ testId: 'tonometry', accuracy: 0.9, timeMs: 600_000, findings: [] }));
    tick(600);
    expect(bar().classList.contains('is-paused')).toBe(false);
    expect(bar().textContent).toBe('0:50');

    press(byText('button', 'Diagnose'));
    tick(100);
    now += 20_000; // thinking at the diagnosis board: the countdown runs
    tick(300);
    expect(document.querySelector('.exm-board .exm-clock')?.textContent).toBe('0:30');
    expect(bar().textContent).toBe('0:30');
    expect(session().failed).toBeUndefined();
    now += 29_000;
    tick(300);
    expect(session().failed).toBeUndefined(); // 59 s of decision time, 659 s on the wall clock
    now += 2_000;
    tick(500);
    expect(session().failed).toBe('timeout');
    expect(services.router.current.get()).toMatchObject({ id: 'results', params: { timeout: true } });
  });

  it('says the clock is paused in Hebrew in the Hebrew edition', () => {
    unmount();
    services = boot('he');
    services.session.start(kase, 'code-red', 60);
    mount({ caseId: kase.id, modeId: 'code-red' });
    press(byText('.exm-tool__main', '') ?? host.querySelector('.exm-tool__main'));
    tick(300);
    const chip = document.querySelector<HTMLElement>('[data-testid=exm-stage-clock]');
    expect(chip?.textContent).toContain(S.he.clockPaused('examining'));
    expect(S.he.clockPaused('examining')).toMatch(/[\u0590-\u05FF]/);
    expect(S.he.timeLeftLabel(null)).toBe(S.he.timeLeft);
    expect(S.en.timeLeftLabel(null)).toBe(S.en.timeLeft);
  });

  it('a stage closed with its tutorial still open does not leave the clock held', () => {
    services.session.start(kase, 'code-red', 60);
    mount({ caseId: kase.id, modeId: 'code-red' });
    press(byText('.exm-tool__main', 'Tonometry'));
    tick(100);
    act(() => game!.ctx.onTutorial!(true));
    expect(services.session.held()).toBe(true);
    act(() => void services.router.systemBack()); // Back closes the instrument
    tick(500);
    expect(document.querySelector('.exm-stage-modal.is-open')).toBeNull();
    expect(services.session.held()).toBe(false);
  });

  it('runs only while the exam room is on screen', () => {
    services.session.start(kase, 'code-red', 60);
    mount({ caseId: kase.id, modeId: 'code-red' });
    now += 5_000;
    unmount(); // some other scene is shown with the patient still on the chair
    expect(services.session.held()).toBe(true);
    now += 500_000;
    mount({ caseId: kase.id, modeId: 'code-red' });
    expect(document.querySelector('.exm-resume')).toBeNull(); // not a reload: no welcome note, straight back in
    expect(services.session.held()).toBe(false);
    expect(services.session.elapsedSec()).toBe(5);
    expect(session().failed).toBeUndefined();
  });
});

describe('exam room: system Back', () => {
  it('closes the instrument, then the diagnosis board, and otherwise asks before leaving', () => {
    mount();
    services.router.replace('exam', { caseId: kase.id, modeId: 'single' });
    press(byText('.exm-tool__main', 'Tonometry'));
    tick(100);
    expect(document.querySelector('.exm-stage-modal.is-open')).not.toBeNull();
    act(() => void expect(services.router.systemBack()).toBe(true));
    tick(500);
    expect(document.querySelector('.exm-stage-modal.is-open')).toBeNull();
    expect(session().stageOpenedAt).toBeUndefined();

    press(byText('button', 'Diagnose'));
    tick(100);
    expect(document.querySelector('.exm-board')).not.toBeNull();
    act(() => void services.router.systemBack());
    tick(100);
    expect(document.querySelector('.exm-board')).toBeNull();

    act(() => void expect(services.router.systemBack()).toBe(true));
    tick(100);
    expect(document.body.textContent).toContain(S.en.leaveTitle); // the same question as the back arrow
    expect(services.router.current.get().id).toBe('exam'); // never walked out
    expect(session().failed).toBeUndefined();
    press(byText('.lm-modal button', S.en.leaveStay));
    tick(400);
    expect(session().failed).toBeUndefined();
  });

  it('does nothing once the diagnosis is signed off: Back cannot submit twice or abandon a finished case', () => {
    mount();
    const completed: unknown[] = [];
    services.bus.on('case:completed', (e) => completed.push(e));
    press(byText('button', 'Diagnose'));
    tick(100);
    const board = document.querySelector('.exm-board')!;
    const radios = (name: string) => [...board.querySelectorAll<HTMLInputElement>(`input[name=${name}]`)];
    act(() => void radios('dx')[0]!.click());
    act(() => void radios('urgency')[0]!.click());
    act(() => void radios('conf')[0]!.click());
    press(board.querySelector('.exm-board__foot button'));
    expect(session().submitted).toBeDefined();
    act(() => void expect(services.router.systemBack()).toBe(true)); // while the stamp lands
    act(() => void services.router.systemBack());
    tick(2200);
    expect(completed).toHaveLength(1);
    expect(session().failed).toBeUndefined();
    expect(services.router.current.get().id).toBe('results');
    // From the results (the shell has swapped the exam room out), Back goes to the hub, never into the finished exam room.
    unmount();
    act(() => void services.router.systemBack());
    expect(services.router.current.get().id).toBe('hub');
  });
});

describe('"chart updated" chips', () => {
  const RLI = '⁧';
  const LRI = '⁦';
  const PDI = '⁩';
  it('a Hebrew value that mixes words and numbers is isolated right-to-left, like its chart row', () => {
    expect(chipText('לשכה קדמית', '+1 תאים, +0.5 פלייר', 'he')).toBe(`לשכה קדמית ${RLI}+1 תאים, +0.5 פלייר${PDI}`);
    expect(chipText('ממצא', 'עכירות קלה', 'he')).toBe(`ממצא ${RLI}עכירות קלה${PDI}`);
  });
  it('a pure number / Latin value stays left-to-right, and English chips are untouched', () => {
    expect(chipText('IOP', '52 mmHg', 'he')).toBe(`IOP ${LRI}52 mmHg${PDI}`);
    expect(chipText('חדות ראייה', '20/40', 'he')).toBe(`חדות ראייה ${LRI}20/40${PDI}`);
    expect(chipText('IOP', '52 mmHg', 'en')).toBe('IOP 52 mmHg');
  });
});
