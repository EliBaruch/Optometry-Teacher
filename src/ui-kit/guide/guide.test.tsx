/**
 * Mini-game guidance: the step model, the shell built on it, the record-once contract and the rules
 * mini-game stylesheets must keep. See docs/DESIGN_SYSTEM.md, "Mini-game guidance".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { nullAudio, type Eye, type Locale, type MiniGameContext, type MiniGameResult } from '@core';
import { buildGuide, eyeComplete, groupSteps, openSteps, type GuideStepInput } from './model';
import { GUIDE_STRINGS, guideStrings } from './strings';
import { useHowTo, useRecordOnce, type HowTo, type RecordingContext, type RecordOnce } from './hooks';
import { fitsInScroll, revealInScroll } from './GuideScroll';
import { GuideShell, GuideWhy, ReviewDone, guideTarget, nextLine, type GuideAction } from './GuideShell';
import { probeGuide } from './probe';

const step = (id: string, done: boolean, extra: Partial<GuideStepInput> = {}): GuideStepInput => ({ id, label: `Do ${id}`, done, ...extra });
const eyeSteps = (eye: Eye, done: number): GuideStepInput[] =>
  ['look', 'lock', 'confirm'].map((k, i) => ({ id: `${eye}:${k}`, eye, label: `${k} it`, detail: `How to ${k}.`, done: i < done }));

describe('buildGuide (the step model)', () => {
  it('marks the first unfinished step as current and the rest done / to do', () => {
    const g = buildGuide({ steps: [step('a', true), step('b', false), step('c', false)] });
    expect(g.steps.map((s) => s.status)).toEqual(['done', 'current', 'todo']);
    expect(g.current?.id).toBe('b');
    expect([g.done, g.total, g.complete]).toEqual([1, 3, false]);
    expect(g.missing.map((s) => s.id)).toEqual(['b', 'c']);
  });

  it('a step is never current once it is done, however it was reached', () => {
    const g = buildGuide({ steps: [step('a', true), step('b', true), step('c', false)], current: 'a' });
    expect(g.current?.id).toBe('c');
  });

  it('per eye: stays on the eye on the instrument, then hands over, then says "now the other eye"', () => {
    // OD is on the instrument and has work left
    let g = buildGuide({ steps: [...eyeSteps('OD', 1), ...eyeSteps('OS', 0)], eye: 'OD' });
    expect([g.current?.id, g.handover, g.arrived]).toEqual(['OD:lock', null, false]);
    // the player went to OS first: guidance follows the eye on the instrument, not the list order
    g = buildGuide({ steps: [...eyeSteps('OD', 0), ...eyeSteps('OS', 1)], eye: 'OS' });
    expect([g.current?.id, g.handover]).toEqual(['OS:lock', null]);
    // OD finished, still on OD: hand over to OS
    g = buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 0)], eye: 'OD' });
    expect([g.current, g.handover]).toEqual([null, 'OS']);
    expect(eyeComplete(g, 'OD')).toBe(true);
    // now on OS with nothing done there yet: "Now the left eye"
    g = buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 0)], eye: 'OS' });
    expect([g.current?.id, g.arrived]).toEqual(['OS:look', true]);
    // one OS step later it is an ordinary "Next" again
    g = buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 1)], eye: 'OS' });
    expect(g.arrived).toBe(false);
    // all done
    g = buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 3)], eye: 'OS' });
    expect([g.current, g.handover, g.complete, g.missing.length]).toEqual([null, null, true, 0]);
  });

  it('`eyesFirst`: a whole-test step listed after the eyes waits for the other eye; one listed before them does not', () => {
    const after = (od: number, os: number) => [...eyeSteps('OD', od), ...eyeSteps('OS', os), step('quiz', false), step('both', false, { eye: 'OU' })];
    // default: with OD finished the next reachable step is the quiz, before the left eye was examined
    expect(buildGuide({ steps: after(3, 0), eye: 'OD' }).current?.id).toBe('quiz');
    // eyesFirst: hand over to OS instead, and nothing is current
    let g = buildGuide({ steps: after(3, 0), eye: 'OD', eyesFirst: true });
    expect([g.current, g.handover, g.arrived]).toEqual([null, 'OS', false]);
    expect(g.steps.find((s) => s.id === 'quiz')!.status).toBe('todo');
    // the same when the player started on OS and finished it first
    g = buildGuide({ steps: after(0, 3), eye: 'OS', eyesFirst: true });
    expect([g.current, g.handover]).toEqual([null, 'OD']);
    // with work left on the eye on the instrument it stays there; once both eyes are done the quiz is next
    expect(buildGuide({ steps: after(1, 0), eye: 'OS', eyesFirst: true }).current?.id).toBe('OS:look');
    expect(buildGuide({ steps: after(3, 3), eye: 'OS', eyesFirst: true }).current?.id).toBe('quiz');
    // a whole-test step listed first (numb, dye) is still asked for first
    const before = [step('numb', false, { eye: 'OU' }), ...eyeSteps('OD', 0), ...eyeSteps('OS', 0)];
    expect(buildGuide({ steps: before, eye: 'OS', eyesFirst: true }).current?.id).toBe('numb');
    // a step the game asks for explicitly is still honoured
    expect(buildGuide({ steps: after(3, 0), eye: 'OD', eyesFirst: true, current: 'quiz' }).current?.id).toBe('quiz');
  });

  it('optional steps are listed but never missing, and never block completion', () => {
    const g = buildGuide({ steps: [step('a', true), step('ou', false, { optional: true })] });
    expect(g.complete).toBe(true);
    expect(g.missing).toEqual([]);
    expect(g.current).toBeNull();
    expect([g.done, g.total]).toEqual([1, 1]);
    expect(g.steps[1]!.status).toBe('todo');
  });

  it('`current` lets a free-order test follow the player, but only onto an unfinished step', () => {
    const steps = [step('disc', false), step('vessels', false), step('macula', false)];
    expect(buildGuide({ steps, current: 'macula' }).current?.id).toBe('macula');
    expect(buildGuide({ steps, current: 'nope' }).current?.id).toBe('disc');
  });

  it('refuses duplicate ids and unknown step references (a typo must not pass silently)', () => {
    expect(() => buildGuide({ steps: [step('a', false), step('a', false)] })).toThrow(/duplicate/);
    const g = buildGuide({ steps: [step('a', false)] });
    expect(() => openSteps(g, ['b'])).toThrow(/unknown step/);
    expect(openSteps(g, ['a']).map((s) => s.id)).toEqual(['a']);
    expect(openSteps(g, undefined)).toEqual([]);
  });

  it('groups by eye in list order and knows an untouched eye', () => {
    const g = buildGuide({ steps: [...eyeSteps('OD', 2), ...eyeSteps('OS', 0), step('call', false)], eye: 'OD' });
    const groups = groupSteps(g.steps);
    expect(groups.map((x) => [x.eye, x.done, x.total, x.untouched])).toEqual([['OD', 2, 3, false], ['OS', 0, 3, true], [null, 0, 1, true]]);
  });
});

describe('the fixed words', () => {
  it('the next-step line comes from the model and the fixed words only, in both editions', () => {
    for (const locale of ['en', 'he'] as Locale[]) {
      const t = guideStrings(locale);
      const mid = nextLine(buildGuide({ steps: [...eyeSteps('OD', 1), ...eyeSteps('OS', 0)], eye: 'OD' }), t);
      expect(mid).toMatchObject({ tone: 'step', eyebrow: t.next, eye: 'OD', label: 'lock it', detail: 'How to lock.' });
      const hand = nextLine(buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 0)], eye: 'OD' }), t);
      expect(hand).toMatchObject({ tone: 'eye', eye: 'OS', label: t.nowEye.OS, detail: t.eyeFinished.OD });
      const arrived = nextLine(buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 0)], eye: 'OS' }), t);
      expect(arrived).toMatchObject({ tone: 'eye', eyebrow: t.nowEye.OS, eye: 'OS', label: 'look it' });
      const done = nextLine(buildGuide({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 3)], eye: 'OS' }), t);
      expect(done).toMatchObject({ tone: 'done', eyebrow: t.allDone, label: t.allDoneDetail });
    }
    expect(GUIDE_STRINGS.en.nowEye.OS).toBe('Now the left eye');
    expect(GUIDE_STRINGS.he.nowEye.OS).toBe('עכשיו עין שמאל');
  });

  it('Hebrew is Hebrew, and nobody is titled a doctor in either edition', () => {
    const call = (fn: (...a: unknown[]) => unknown): string => {
      try { return String(fn(1, 2)); } catch { return String(fn(['שלב'])); }
    };
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : typeof o === 'function' ? [call(o as (...a: unknown[]) => unknown)] : o && typeof o === 'object' ? Object.values(o).flatMap(flat) : []);
    for (const s of flat(GUIDE_STRINGS.he)) expect(s, s).toMatch(/[֐-׿]/);
    for (const s of [...flat(GUIDE_STRINGS.he), ...flat(GUIDE_STRINGS.en)]) expect(s).not.toMatch(/\bDoctor\b|\bDr\.|\bDoc\b|דוקטור|ד״ר/);
  });
});

// ───────────────────────── the shell

let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  render(null, host);
  host.remove();
  try { localStorage.clear(); } catch { /* ignore */ }
});

const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const byId = (id: string) => q<HTMLElement>(`[data-testid="${id}"]`);
const click = (el: Element | null) => act(() => { if (!el) throw new Error('missing element'); (el as HTMLElement).click(); });
const HOW: HowTo = { open: false, show: () => {}, close: () => {}, heldMs: () => 0 };

function mountShell(over: {
  locale?: Locale; steps: GuideStepInput[]; eye?: Eye; action?: GuideAction | null; secondary?: GuideAction | null;
  onRecord?: () => void; onEye?: (e: Eye) => void; howTo?: HowTo; overlay?: preact.ComponentChildren; body?: preact.ComponentChildren; onKeyDown?: (e: KeyboardEvent) => void;
}) {
  const ctx = { locale: over.locale ?? 'en', reducedMotion: true, audio: nullAudio } as const;
  const guide = buildGuide({ steps: over.steps, eye: over.eye });
  act(() => render(
    <GuideShell ctx={ctx} title="Retinoscope" icon="retinoscopy" guide={guide} howTo={over.howTo ?? HOW} tutorial={<div class="t-howto">how to</div>}
      onRecord={over.onRecord ?? (() => {})} eye={over.eye ? { value: over.eye, onChange: over.onEye ?? (() => {}) } : undefined}
      action={over.action} secondary={over.secondary} view={<canvas />} overlay={over.overlay} onKeyDown={over.onKeyDown}>
      {over.body ?? <div {...guideTarget('b')} class="t-ctl">control of b</div>}
    </GuideShell>, host));
  return guide;
}

describe('GuideShell', () => {
  it('always shows the next step: label, detail and eye, as a polite live region', () => {
    mountShell({ steps: [...eyeSteps('OD', 1), ...eyeSteps('OS', 0)], eye: 'OD' });
    const next = byId('guide-next')!;
    expect(next.getAttribute('role')).toBe('status');
    expect(next.getAttribute('aria-live')).toBe('polite');
    expect(next.textContent).toContain('Next');
    expect(next.textContent).toContain('OD');
    expect(next.textContent).toContain('lock it');
    expect(next.textContent).toContain('How to lock.');
  });

  it('Record is never disabled: with steps missing it lists exactly those, and records only on "Record anyway"', () => {
    const onRecord = vi.fn();
    mountShell({ steps: [step('a', true), step('b', false), step('c', false), step('ou', false, { optional: true })], onRecord });
    const record = byId('guide-record') as HTMLButtonElement;
    expect(record.disabled).toBe(false);
    click(record);
    const gate = byId('guide-gate')!;
    expect(onRecord).not.toHaveBeenCalled();
    expect(gate.querySelector('[role="alertdialog"]')).toBeTruthy();
    expect(gate.textContent).toContain('Still to do');
    expect(gate.textContent).toContain('Do b');
    expect(gate.textContent).toContain('Do c');
    expect(gate.textContent).not.toContain('Do a');
    expect(gate.textContent).not.toContain('Do ou');
    // the page under the dialog is inert while it is open
    expect(q('.lm-guide__main')!.hasAttribute('inert') || (q('.lm-guide__main') as HTMLElement & { inert?: boolean }).inert).toBeTruthy();
    click(byId('guide-keep'));
    expect(byId('guide-gate')).toBeNull();
    expect(onRecord).not.toHaveBeenCalled();
    click(byId('guide-record'));
    click(byId('guide-record-anyway'));
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(byId('guide-gate')).toBeNull();
  });

  it('Escape in the gate keeps examining and does not reach the stage behind it', () => {
    const onRecord = vi.fn();
    const outer = vi.fn();
    host.addEventListener('keydown', outer);
    mountShell({ steps: [step('a', false)], onRecord });
    click(byId('guide-record'));
    act(() => { q('[role="alertdialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(byId('guide-gate')).toBeNull();
    expect(onRecord).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
    host.removeEventListener('keydown', outer);
  });

  it('with nothing missing Record records at once; an eye never examined is named as a whole', () => {
    const onRecord = vi.fn();
    mountShell({ steps: [step('a', true), step('ou', false, { optional: true })], onRecord });
    click(byId('guide-record'));
    expect(byId('guide-gate')).toBeNull();
    expect(onRecord).toHaveBeenCalledTimes(1);
    mountShell({ steps: [...eyeSteps('OD', 2), ...eyeSteps('OS', 0)], eye: 'OD' });
    click(byId('guide-record'));
    const text = byId('guide-gate')!.textContent!;
    expect(text).toContain('Right eye');
    expect(text).toContain('confirm it');
    expect(text).toContain('Left eye');
    expect(text).toContain('not examined yet');
    expect(text).not.toContain('look it');
  });

  it('a both-eyes (OU) group in the gate lists its missing steps; a single eye never started is named as a whole', () => {
    mountShell({ steps: [step('cover', false, { eye: 'OU' }), step('alt', false, { eye: 'OU' }), ...eyeSteps('OD', 0)], eye: 'OD' });
    click(byId('guide-record'));
    const text = byId('guide-gate')!.textContent!;
    expect(text).toContain('Both eyes');
    expect(text).toContain('Do cover');
    expect(text).toContain('Do alt');
    expect(text).toContain('Right eye');
    expect(text).toContain('not examined yet');
  });

  it('a blocked quiet action shows its reason the same way and does not act', () => {
    const onPress = vi.fn();
    const main = vi.fn();
    mountShell({ steps: [step('a', false), step('b', false)], action: { label: 'Go', onPress: main }, secondary: { label: 'Start again', onPress, blocked: 'Nothing to start again yet.' } });
    const btn = byId('guide-secondary')!;
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    const why = byId('guide-why-secondary')!;
    expect(why.textContent).toContain('Nothing to start again yet.');
    expect(btn.getAttribute('aria-describedby')).toBe(why.id);
    expect(byId('guide-why')).toBeNull();
    click(btn);
    expect(onPress).not.toHaveBeenCalled();
    // one that needs a step names it; a reason that says the same as the primary's is shown once
    mountShell({ steps: [step('a', false)], action: { label: 'Go', onPress: main, needs: ['a'] }, secondary: { label: 'Re-measure', onPress, needs: ['a'] } });
    expect(host.querySelectorAll('.lm-guide__why')).toHaveLength(1);
    expect(byId('guide-secondary')!.getAttribute('aria-describedby')).toBe(byId('guide-why')!.id);
    // unblocked: no reason, and it acts
    mountShell({ steps: [step('a', true)], secondary: { label: 'Re-measure', onPress } });
    expect(byId('guide-why-secondary')).toBeNull();
    expect(byId('guide-secondary')!.hasAttribute('aria-disabled')).toBe(false);
    click(byId('guide-secondary'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('a blocked action says why at the control (and to screen readers) and does not act', () => {
    const onPress = vi.fn();
    const action: GuideAction = { label: 'Confirm', onPress, needs: ['a', 'b'] };
    mountShell({ steps: [step('a', true), step('b', false), step('c', false)], action });
    const btn = byId('guide-action') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    const why = byId('guide-why')!;
    expect(why.textContent).toContain('First: Do b');
    expect(why.textContent).not.toContain('Do a');
    expect(btn.getAttribute('aria-describedby')).toBe(why.id);
    click(btn);
    expect(onPress).not.toHaveBeenCalled();
    // once the step is done the same action goes ahead and the reason is gone
    mountShell({ steps: [step('a', true), step('b', true), step('c', false)], action });
    expect(byId('guide-why')).toBeNull();
    expect(byId('guide-action')!.hasAttribute('aria-disabled')).toBe(false);
    click(byId('guide-action'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('a free-text reason blocks the same way', () => {
    const onPress = vi.fn();
    mountShell({ steps: [step('a', false)], action: { label: 'Record size', onPress, blocked: 'Take the near target away first.' } });
    expect(byId('guide-why')!.textContent).toContain('Take the near target away first.');
    click(byId('guide-action'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('the step action is the primary button only while its own step is next; Record is primary when all is done', () => {
    const action: GuideAction = { label: 'Lock', onPress: () => {}, step: 'b' };
    mountShell({ steps: [step('a', false), step('b', false)], action });
    expect(byId('guide-action')!.className).toContain('lm-btn--glass');
    mountShell({ steps: [step('a', true), step('b', false)], action });
    expect(byId('guide-action')!.className).toContain('lm-btn--primary');
    expect(byId('guide-record')!.className).toContain('lm-btn--glass');
    mountShell({ steps: [step('a', true), step('b', true)], action: null });
    expect(byId('guide-record')!.className).toContain('lm-btn--primary');
  });

  it('"How to" is always there and reopens the how-to; so does the ? key; the open how-to covers the test', () => {
    const show = vi.fn();
    mountShell({ steps: [step('a', false)], howTo: { ...HOW, show } });
    const help = byId('guide-howto')!;
    expect(help.getAttribute('aria-label')).toBe('How to do this test');
    click(help);
    act(() => { q('.lm-guide')!.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })); });
    expect(show).toHaveBeenCalledTimes(2);
    expect(q('.t-howto')).toBeNull();
    const close = vi.fn();
    const outer = vi.fn();
    host.addEventListener('keydown', outer);
    mountShell({ steps: [step('a', false)], howTo: { ...HOW, open: true, close } });
    expect(q('.t-howto')).toBeTruthy();
    // Escape closes the how-to and stops there: the stage behind it stays open
    act(() => { q('.t-howto')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(close).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    host.removeEventListener('keydown', outer);
  });

  it('the reopened how-to takes focus (so Escape closes it) and focus returns to the test when it closes', async () => {
    function Game() {
      const howTo = useHowTo(undefined, 'lumen.test.focus');
      const ctx = { locale: 'en', reducedMotion: true, audio: nullAudio } as const;
      return (
        <GuideShell ctx={ctx} title="T" guide={buildGuide({ steps: [step('a', false)] })} howTo={howTo} onRecord={() => {}}
          tutorial={<div class="t-howto" role="dialog"><p>how to</p><button type="button" class="t-skip" onClick={howTo.close}>Skip</button><button type="button" class="lm-btn--primary t-next">Next</button></div>} />
      );
    }
    localStorage.setItem('lumen.test.focus', '1');
    act(() => render(<Game />, host));
    const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 40)); }); };
    const help = byId('guide-howto')!;
    help.focus();
    click(help);
    await flush();
    expect(q('.t-howto')).toBeTruthy();
    expect(document.activeElement).toBe(q('.t-next'));
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await flush();
    expect(q('.t-howto')).toBeNull();
    expect(document.activeElement).toBe(q('.lm-guide'));
    // closed by the how-to's own button: focus comes back to the test, not <body>
    click(byId('guide-howto'));
    await flush();
    click(q('.t-skip'));
    await flush();
    expect(q('.t-howto')).toBeNull();
    expect(document.activeElement).toBe(q('.lm-guide'));
  });

  it('the checklist opens from the step counter and states every step with its status', () => {
    mountShell({ steps: [step('a', true, { value: '+2.25 D' }), step('b', false), step('ou', false, { optional: true })] });
    const steps = byId('guide-steps')!;
    expect(steps.getAttribute('aria-expanded')).toBe('false');
    expect(steps.textContent).toContain('1/2');
    click(steps);
    expect(steps.getAttribute('aria-expanded')).toBe('true');
    const items = [...byId('guide-checklist')!.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['Do a+2.25 D, Done', 'Do b, Next', 'Do ouOptional, To do']);
    expect(byId('guide-checklist')!.querySelector('[aria-current="step"]')!.textContent).toContain('Do b');
    act(() => { steps.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(byId('guide-checklist')).toBeNull();
  });

  it('an optional step the game asks for next is not labelled "Optional" in the checklist', () => {
    const ctx = { locale: 'en', reducedMotion: true, audio: nullAudio } as const;
    const guide = buildGuide({ steps: [step('sweep', true), step('grade', false, { optional: true })], current: 'grade' });
    act(() => render(<GuideShell ctx={ctx} title="T" guide={guide} howTo={HOW} tutorial={null} onRecord={() => {}} />, host));
    click(byId('guide-steps'));
    const items = [...byId('guide-checklist')!.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['Do sweep, Done', 'Do grade, Next']);
  });

  it('passes key releases to the game', () => {
    const up = vi.fn();
    const ctx = { locale: 'en', reducedMotion: true, audio: nullAudio } as const;
    act(() => render(<GuideShell ctx={ctx} title="T" guide={buildGuide({ steps: [step('a', false)] })} howTo={HOW} tutorial={null} onRecord={() => {}} onKeyUp={up} />, host));
    act(() => { q('.lm-guide')!.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true })); });
    expect(up).toHaveBeenCalledTimes(1);
  });

  it('hand-over: with one eye finished the shell itself offers "Go to the left eye (OS)"', () => {
    const onEye = vi.fn();
    mountShell({ steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 0)], eye: 'OD', onEye });
    expect(byId('guide-next')!.textContent).toContain('Now the left eye');
    const btn = byId('guide-action')!;
    expect(btn.textContent).toContain('Go to the left eye (OS)');
    click(btn);
    expect(onEye).toHaveBeenCalledWith('OS');
    // the eye switch keeps OD on the left in every edition and ticks the finished eye
    const eyes = [...host.querySelectorAll('.lm-guide__eyebtn')];
    expect(eyes.map((b) => b.textContent)).toEqual(['OD', 'OS']);
    expect(q('.lm-guide__eyes')!.getAttribute('dir')).toBe('ltr');
    expect(eyes[0]!.getAttribute('aria-label')).toContain('finished');
  });

  it('marks the control of the next step, and only that one', () => {
    const body = (<><div {...guideTarget('a')} class="t-a" /><div {...guideTarget('b', 'c')} class="t-bc" /></>);
    mountShell({ steps: [step('a', false), step('b', false), step('c', false)], body });
    expect(q('.t-a')!.hasAttribute('data-guide-current')).toBe(true);
    expect(q('.t-bc')!.hasAttribute('data-guide-current')).toBe(false);
    mountShell({ steps: [step('a', true), step('b', true), step('c', false)], body });
    expect(q('.t-a')!.hasAttribute('data-guide-current')).toBe(false);
    expect(q('.t-bc')!.hasAttribute('data-guide-current')).toBe(true);
  });

  it('Hebrew: guidance reads right to left in Hebrew words; the instrument body and OD/OS do not mirror', () => {
    mountShell({ locale: 'he', steps: [...eyeSteps('OD', 3), ...eyeSteps('OS', 0)], eye: 'OD' });
    expect(q('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect(q('.lm-guide__body')!.getAttribute('dir')).toBe('ltr');
    expect(q('.lm-guide__panel')!.getAttribute('dir')).toBe('rtl');
    expect(byId('guide-next')!.textContent).toContain('עכשיו עין שמאל');
    expect(byId('guide-record')!.getAttribute('aria-label')).toBe('רשמו את הממצאים');
    expect(byId('guide-howto')!.textContent).toContain('איך בודקים');
    click(byId('guide-record'));
    expect(byId('guide-gate')!.textContent).toContain('נותר לבצע');
    expect(byId('guide-keep')!.textContent).toContain('ממשיכים לבדוק');
    expect(byId('guide-record-anyway')!.textContent).toContain('רושמים בכל זאת');
  });

  it('a blocked control inside the panel gets the same always-visible reason', () => {
    act(() => render(<><button aria-disabled="true" aria-describedby="why-size">Record size</button><GuideWhy id="why-size">Take the near target away first.</GuideWhy></>, host));
    const why = host.querySelector('#why-size')!;
    expect(why.className).toContain('lm-guide__why');
    expect(why.textContent).toContain('Take the near target away first.');
  });

  it('installs the play-test probe, which reports what it cannot find instead of passing', () => {
    expect(probeGuide(null)).toMatchObject({ ok: false, problems: ['no GuideShell on screen'] });
    mountShell({ steps: [step('a', true), step('b', false)] });
    expect(typeof window.__lumenGuideProbe).toBe('function');
    const r = window.__lumenGuideProbe!();
    expect(r.next).toContain('Do b');
    expect(r.step).toBe('b');
    // the shell's current step, not the first id on a control shared by several steps
    mountShell({ steps: [step('a', true), step('b', false)], body: <div {...guideTarget('a', 'b')} /> });
    expect(window.__lumenGuideProbe!().step).toBe('b');
    mountShell({ steps: [step('a', true), step('b', true)] });
    expect(window.__lumenGuideProbe!().step).toBeNull();
    // the test DOM has no layout, so nothing counts as on screen: the probe must say so, not pass
    expect(r.ok).toBe(false);
  });

  it('a review ends with one plain Done', () => {
    const onDone = vi.fn();
    act(() => render(<ReviewDone locale="en" onDone={onDone} />, host));
    const buttons = host.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toBe('Done');
    expect(host.textContent).toContain('Findings recorded');
    click(buttons[0]!);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────── hooks

function Probe<T>({ use, out }: { use: () => T; out: { current: T | null } }) {
  out.current = use();
  return null;
}
const RESULT: MiniGameResult = { testId: 'retinoscopy', accuracy: 0.8, timeMs: 1000, findings: [] };
const baseCtx = { testId: 'retinoscopy', mode: 'case', locale: 'en' } as unknown as MiniGameContext;

describe('useRecordOnce', () => {
  it('hands the result to the host at the first Record, and done() fires once, from Done', () => {
    const sink = vi.fn();
    const done = vi.fn();
    const ctx: RecordingContext = { ...baseCtx, onRecord: sink };
    const out: { current: RecordOnce | null } = { current: null };
    act(() => render(<Probe use={() => useRecordOnce(ctx, done)} out={out} />, host));
    expect(out.current!.recorded).toBe(false);
    act(() => out.current!.record(RESULT));
    act(() => out.current!.record({ ...RESULT, accuracy: 0 }));
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith(RESULT);
    expect(done).not.toHaveBeenCalled();
    expect(out.current!.recorded).toBe(true);
    // the host already has the result: an amended one is ignored, the review cannot change the chart
    act(() => out.current!.finish({ ...RESULT, accuracy: 0.1 }));
    act(() => out.current!.finish());
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith(RESULT);
  });

  it('without a recording host (practice) Done delivers the result, amended by a quiz when given', () => {
    const done = vi.fn();
    const out: { current: RecordOnce | null } = { current: null };
    act(() => render(<Probe use={() => useRecordOnce(baseCtx, done)} out={out} />, host));
    expect(() => out.current!.finish()).toThrow(/before record/);
    act(() => out.current!.record(RESULT));
    act(() => out.current!.finish({ ...RESULT, accuracy: 0.6 }));
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0].accuracy).toBe(0.6);
  });
});

describe('useHowTo', () => {
  it('opens the first time only, reopens on demand, and reports open/closed to the host clock', () => {
    const onTutorial = vi.fn();
    const out: { current: HowTo | null } = { current: null };
    const mount = () => act(() => render(<Probe use={() => useHowTo({ onTutorial }, 'lumen.test.howto')} out={out} />, host));
    mount();
    expect(out.current!.open).toBe(true);
    expect(onTutorial).toHaveBeenLastCalledWith(true);
    act(() => out.current!.close());
    expect(out.current!.open).toBe(false);
    expect(onTutorial).toHaveBeenLastCalledWith(false);
    act(() => out.current!.show());
    expect(out.current!.open).toBe(true);
    expect(out.current!.heldMs()).toBeGreaterThanOrEqual(0);
    act(() => out.current!.close());
    // a second visit: already seen
    render(null, host);
    mount();
    expect(out.current!.open).toBe(false);
  });
});

// ───────────────────────── keeping a control in view

/** A fake scroll region with real numbers (the test DOM has no layout). */
function fakeScroll(opts: { height: number; content: number; scrollTop: number; boxes: [number, number][] }) {
  const port = document.createElement('div');
  port.className = 'lm-gscroll__port';
  host.appendChild(port);
  let top = opts.scrollTop;
  Object.defineProperty(port, 'clientHeight', { get: () => opts.height });
  Object.defineProperty(port, 'scrollHeight', { get: () => opts.content });
  Object.defineProperty(port, 'scrollTop', { get: () => top, set: (v: number) => { top = v; } });
  port.scrollTo = ((o: ScrollToOptions) => { top = o.top ?? top; }) as typeof port.scrollTo;
  port.getBoundingClientRect = () => ({ top: 100, bottom: 100 + opts.height, left: 0, right: 300, width: 300, height: opts.height, x: 0, y: 100, toJSON: () => ({}) });
  const els = opts.boxes.map(([a, b]) => {
    const el = document.createElement('div');
    port.appendChild(el);
    // a, b are positions inside the content
    el.getBoundingClientRect = () => ({ top: 100 + a - top, bottom: 100 + b - top, left: 0, right: 300, width: 300, height: b - a, x: 0, y: 100 + a - top, toJSON: () => ({}) });
    return el;
  });
  return { port, els, top: () => top };
}

describe('revealInScroll', () => {
  it('leaves a control that is already in view alone', () => {
    const s = fakeScroll({ height: 300, content: 600, scrollTop: 0, boxes: [[10, 120]] });
    expect(revealInScroll(s.els[0]!)).toBe(false);
    expect(s.top()).toBe(0);
  });

  it('scrolls down by the least that shows the control clear of the "More below" cue', () => {
    const s = fakeScroll({ height: 300, content: 600, scrollTop: 0, boxes: [[320, 400]] });
    expect(revealInScroll(s.els[0]!)).toBe(true);
    // bottom (400) sits 32px above the region's bottom edge
    expect(s.top()).toBe(400 - 300 + 32);
  });

  it('a control just above the bottom edge would sit under the cue: it is moved clear', () => {
    const s = fakeScroll({ height: 300, content: 600, scrollTop: 0, boxes: [[200, 290]] });
    expect(revealInScroll(s.els[0]!)).toBe(true);
    expect(s.top()).toBe(22);
  });

  it('goes back to the very top when the control fits from there (no "More above" needed)', () => {
    const s = fakeScroll({ height: 300, content: 600, scrollTop: 250, boxes: [[20, 120]] });
    expect(revealInScroll(s.els[0]!)).toBe(true);
    expect(s.top()).toBe(0);
  });

  it('shows all controls of a step together when they fit, the first one when they cannot', () => {
    const fit = fakeScroll({ height: 300, content: 700, scrollTop: 0, boxes: [[310, 380], [390, 500]] });
    expect(revealInScroll(fit.els)).toBe(true);
    expect(fit.top()).toBe(500 - 300 + 32);
    expect(fitsInScroll(fit.els)).toMatchObject({ fits: true, need: 190, room: 300 - 64 });
    const tall = fakeScroll({ height: 300, content: 900, scrollTop: 0, boxes: [[310, 480], [490, 700]] });
    expect(revealInScroll(tall.els)).toBe(true);
    expect(tall.top()).toBe(480 - 300 + 32);
    expect(fitsInScroll(tall.els)!.fits).toBe(false);
  });

  it('does nothing outside a guidance scroll region', () => {
    const el = document.createElement('div');
    host.appendChild(el);
    expect(revealInScroll(el)).toBe(false);
    expect(fitsInScroll([el])).toBeNull();
  });
});

// ───────────────────────── stylesheet rules (vitest has CSS processing off: read the files from disk)

type NodeFs = { readFileSync(p: string, enc: 'utf8'): string; readdirSync(p: string): string[]; existsSync(p: string): boolean };
type NodeProcess = { cwd(): string; getBuiltinModule?: (id: string) => unknown };
const proc = (globalThis as unknown as { process?: NodeProcess }).process;
const fs = proc?.getBuiltinModule?.('node:fs') as NodeFs | undefined;
const root = `${proc?.cwd() ?? '.'}/src`;
const describeCss = fs ? describe : describe.skip;
const rules = (source: string) => [...source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));

describeCss('guidance stylesheets', () => {
  const guideCss = fs ? fs.readFileSync(`${root}/ui-kit/guide/guide.css`, 'utf8') : '';
  const games = fs ? fs.readdirSync(`${root}/minigames`).filter((d) => fs.existsSync(`${root}/minigames/${d}/index.ts`)) : [];
  const filesOf = (game: string, ext: RegExp) => fs!.readdirSync(`${root}/minigames/${game}`).filter((f) => ext.test(f)).map((f) => ({ file: `minigames/${game}/${f}`, text: fs!.readFileSync(`${root}/minigames/${game}/${f}`, 'utf8') }));
  const usesShell = (game: string) => filesOf(game, /\.tsx$/).some((f) => /\bGuideShell\b/.test(f.text));

  it('the next-step line, the blocked reason and Record are never hidden, clamped or cut with an ellipsis', () => {
    // the element a rule styles is the last compound of its selector
    const guarded = /\.lm-guide__(next|lead|label|detail|eyebrow|why|record|recordwrap|action|help|steps)(?![\w-])[^\s>+~]*$/;
    for (const r of rules(guideCss)) {
      if (!r.sel.split(',').some((s) => guarded.test(s.trim()))) continue;
      expect(r.body, r.sel).not.toMatch(/display:\s*none|visibility:\s*hidden|text-overflow:\s*ellipsis|line-clamp|white-space:\s*nowrap|overflow:\s*hidden|max-height/);
    }
    expect(guideCss).not.toMatch(/text-overflow:\s*ellipsis|line-clamp/);
  });

  it('no mini-game restyles the guidance shell (its stylesheet may only set --lm-guide-* variables)', () => {
    expect(games.length).toBeGreaterThan(10);
    for (const g of games) {
      for (const f of filesOf(g, /\.css$/)) {
        for (const r of rules(f.text)) expect(/\.lm-(guide|gscroll)/.test(r.sel), `${f.file}: "${r.sel}" styles the guidance shell`).toBe(false);
      }
    }
  });

  it('a game built on the shell never sticks a layer over its controls and never makes its own scroll region', () => {
    const converted = games.filter(usesShell);
    expect(converted).toContain('retinoscopy');
    for (const g of converted) {
      for (const f of filesOf(g, /\.css$/)) {
        for (const r of rules(f.text)) {
          expect(/position:\s*sticky/.test(r.body), `${f.file}: "${r.sel}" is sticky: put the instrument in the shell's view slot instead`).toBe(false);
          // overlays shown after Record (review, quiz, how-to cards) may scroll; nothing in the test itself may
          const overlay = /overlay|card|review|debrief|tutorial|howto|quiz/i.test(r.sel);
          if (!overlay) expect(/overflow(-y)?:\s*(auto|scroll)/.test(r.body), `${f.file}: "${r.sel}" scrolls by itself: use <GuideScroll>`).toBe(false);
        }
      }
    }
  });
});
