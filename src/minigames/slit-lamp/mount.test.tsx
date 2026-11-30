/**
 * The slit lamp and fluorescein in the shared guidance frame: the step model (every scored part is a
 * step, the everted lid is known), Record through the shell's gate, the result recorded at the first
 * Record, one Done, and the how-to reopened from the shell.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFindings, createRng, nullAudio, nullFx, type Eye, type MiniGameContext, type MiniGameResult } from '@core';
import { buildGuide, guideStrings, nextLine, type RecordingContext } from '@ui-kit';

vi.mock('./painter', () => ({ createPainter: () => ({ paint: () => {}, dispose: () => {} }) }));
vi.mock('./fluo-paint', () => ({ createFluoPainter: () => ({ paint: () => {}, dispose: () => {} }) }));

import { fluorescein, slitLamp } from './index';
import { makeFluoScenario } from './fluo-practice';
import { makeSlitScenario } from './practice';
import { LID_SECONDS, slitSteps, vhCharted } from './SlitLamp';
import { fluoSteps } from './Fluorescein';
import { freshEye, VIEW_SECONDS, type FluoEye } from './fluo-model';
import { COVER_SECONDS, defaultSetting, emptyCoverage, scoreSession, type Coverage, type Tag } from './model';
import { SL } from './strings';
import { REGION_IDS } from './vocab';

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let rafs: Set<number>;
const realRaf = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
const realCancel = globalThis.cancelAnimationFrame?.bind(globalThis) ?? ((id: number) => clearTimeout(id));

function ctxFor(id: 'slit-lamp' | 'fluorescein', mode: 'case' | 'practice', locale: 'en' | 'he' = 'en'): MiniGameContext {
  const sc = id === 'slit-lamp' ? makeSlitScenario(createRng(7), 0.5) : makeFluoScenario(createRng(7), 0.5);
  return { testId: id, patient: sc.patient, findings: sc.findings, mode, difficulty: 0.5, rng: createRng(5), audio: nullAudio, fx: nullFx, reducedMotion: true, locale };
}
const btn = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll('button')].find((x) => text.test((x.textContent ?? '').trim()));
const click = (host: HTMLElement, text: RegExp) => {
  const b = btn(host, text);
  if (!b) throw new Error(`no button ${text}`);
  b.click();
};
const next = (host: HTMLElement) => host.querySelector('[data-testid="guide-next"]')!.textContent ?? '';
const mount = (m: typeof slitLamp, ctx: MiniGameContext, done: (r: MiniGameResult) => void = () => {}) => {
  const host = document.createElement('div');
  document.body.append(host);
  return { host, cleanup: m.mount(host, ctx, done) };
};

beforeEach(() => {
  rafs = new Set();
  try {
    localStorage.setItem('lumen.slit-lamp.tutorial.v1', '1');
    localStorage.setItem('lumen.fluorescein.tutorial.v1', '1');
  } catch { /* ignore */ }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id: number = realRaf((t) => { rafs.delete(id); cb(t); });
    rafs.add(id);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); realCancel(id); });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

// ───────────────────────── the step model (pure)

const full = (): Coverage => Object.fromEntries(REGION_IDS.map((r) => [r, COVER_SECONDS[r] + 1])) as Coverage;
const vhTag = (eye: Eye, grade = '3'): Tag => ({ id: 1, eye, x: 0, y: 0, sign: 'chamber/van-herick', grade, siteId: `${eye}:chamber/van-herick`, result: 'correct', credit: 1 });

describe('slit-lamp steps', () => {
  const t = SL.en;
  const lamp = defaultSetting('OD');
  it('lists every scored part of each eye, Van Herick included, in examination order', () => {
    const s = slitSteps(t, 'OD', emptyCoverage(), { palp: 0, tarsal: 0 }, [], lamp, true);
    expect(s.map((x) => x.id)).toEqual(['OD:lids', 'OD:conj', 'OD:tarsal', 'OD:cornea', 'OD:vh', 'OD:chamber', 'OD:iris', 'OD:lens']);
    expect(s.every((x) => !x.done && !x.optional && x.detail)).toBe(true);
    const vh = s.find((x) => x.id === 'OD:vh')!;
    expect(vh.label).toBe('Grade the angle by Van Herick');
    expect(vh.detail).toMatch(/Thin section.*60°.*temporal limbus.*dark gap.*corneal section/);
  });

  it('a region is done when it has been examined; the conjunctiva also needs the lower lid drawn down', () => {
    const cov = { ...emptyCoverage(), lids: 2, conj: 2 };
    let s = slitSteps(t, 'OD', cov, { palp: 0, tarsal: 0 }, [], lamp, true);
    expect(s.find((x) => x.id === 'OD:lids')!.done).toBe(true);
    const conj = s.find((x) => x.id === 'OD:conj')!;
    expect(conj.done).toBe(false);
    expect(conj.detail).toBe(t.dtConjLower);
    s = slitSteps(t, 'OD', cov, { palp: LID_SECONDS, tarsal: 0 }, [], lamp, true);
    expect(s.find((x) => x.id === 'OD:conj')!.done).toBe(true);
  });

  it('Van Herick is done when a grade is charted in that eye (right or off by a grade), not before', () => {
    expect(vhCharted([vhTag('OS')], 'OD')).toBeUndefined();
    const s = slitSteps(t, 'OD', emptyCoverage(), { palp: 0, tarsal: 0 }, [vhTag('OD', '2')], lamp, true);
    const vh = s.find((x) => x.id === 'OD:vh')!;
    expect([vh.done, vh.value]).toEqual([true, 'Grade 2']);
    const wrong: Tag = { ...vhTag('OD'), result: 'wrong', credit: 0 };
    expect(slitSteps(t, 'OD', emptyCoverage(), { palp: 0, tarsal: 0 }, [wrong], lamp, true).find((x) => x.id === 'OD:vh')!.done).toBe(false);
  });

  it('SL-1: with the upper lid everted the next step is the tarsal plate, then "put the lid back" before the globe', () => {
    const everted = { ...lamp, lidEverted: true };
    const cov = { ...emptyCoverage(), lids: 2, conj: 2 };
    // the tarsal plate is what can be done with the lid everted
    let steps = [...slitSteps(t, 'OD', cov, { palp: 1, tarsal: 0 }, [], everted, true), ...slitSteps(t, 'OS', emptyCoverage(), { palp: 0, tarsal: 0 }, [], everted, false)];
    let g = buildGuide({ steps, eye: 'OD', current: 'OD:tarsal' });
    expect(g.current?.id).toBe('OD:tarsal');
    expect(g.current?.detail).toBe(t.dtTarsalOn);
    // tarsal plate seen, lid still everted: the cornea is next and its detail says to put the lid back first
    steps = [...slitSteps(t, 'OD', cov, { palp: 1, tarsal: 1 }, [], everted, true), ...slitSteps(t, 'OS', emptyCoverage(), { palp: 0, tarsal: 0 }, [], everted, false)];
    g = buildGuide({ steps, eye: 'OD' });
    expect(g.current?.id).toBe('OD:cornea');
    expect(g.current?.detail).toBe(t.dtLidBack);
    // SL-2: the lid is everted EARLY (lids and conjunctiva not done yet): the line stays on the tarsal plate until it is
    // seen, and then says to put the lid back; it never falls back to the ordinary conjunctiva instruction
    const other = slitSteps(t, 'OS', emptyCoverage(), { palp: 0, tarsal: 0 }, [], everted, false);
    for (const [look, expected] of [[0, t.dtTarsalOn], [0.99, t.dtTarsalOn]] as const) {
      steps = [...slitSteps(t, 'OD', emptyCoverage(), { palp: 0, tarsal: look }, [], everted, true), ...other];
      g = buildGuide({ steps, eye: 'OD', current: look >= 1 ? undefined : 'OD:tarsal' });
      expect([g.current?.id, g.current?.detail]).toEqual(['OD:tarsal', expected]);
    }
    steps = [...slitSteps(t, 'OD', emptyCoverage(), { palp: 0, tarsal: LID_SECONDS }, [], everted, true), ...other];
    g = buildGuide({ steps, eye: 'OD' });
    expect(g.current?.id).toBe('OD:lids');
    expect(g.current?.detail).toBe(t.dtLidBack);
    steps = [...slitSteps(t, 'OD', { ...emptyCoverage(), lids: 2 }, { palp: 0, tarsal: LID_SECONDS }, [], everted, true), ...other];
    g = buildGuide({ steps, eye: 'OD' });
    expect([g.current?.id, g.current?.detail]).toEqual(['OD:conj', t.dtLidBack]);
    // lid back in place: the ordinary cornea instruction
    steps = slitSteps(t, 'OD', cov, { palp: 1, tarsal: 1 }, [], lamp, true);
    expect(steps.find((x) => x.id === 'OD:cornea')!.detail).toBe(t.dtCornea);
  });

  it('every new step text exists in Hebrew, in Hebrew, and nobody is titled a doctor', () => {
    const keys = ['stLids', 'dtLids', 'stConj', 'dtConj', 'dtConjLower', 'stTarsal', 'dtTarsal', 'dtTarsalOn', 'stCornea', 'dtCornea', 'stVh', 'dtVh', 'stChamber', 'dtChamber', 'stIris', 'dtIris', 'stLens', 'dtLens', 'dtLidBack', 'whyEverted', 'whyCobalt',
      'fStDye', 'fDtDye', 'fStBlink', 'fDtBlink', 'fStLight', 'fDtLight', 'fDtLook', 'fStPattern', 'fDtPattern', 'fStTbut', 'fDtTbut', 'fDtTbutRun', 'whyBlink', 'whyPattern', 'whyTbutLight', 'tbutStartAct', 'tbutStopAct', 'tbutAgainAct'] as const;
    for (const k of keys) {
      expect(SL.en[k], k).toBeTruthy();
      expect(/[֐-׿]/.test(SL.he[k]), k).toBe(true);
      expect(SL.en[k], k).not.toMatch(/\bDoctor\b|\bDr\.|\bDoc\b/);
      expect(SL.he[k], k).not.toMatch(/דוקטור|ד״ר/);
    }
    // step labels are imperatives without a full stop
    for (const k of keys.filter((x) => /^f?St/.test(x))) expect(SL.en[k], k).not.toMatch(/\.$/);
  });

  it('scoring takes "Record anyway" with nothing done: no crash, nothing counts', () => {
    const f = buildFindings(50);
    const sc = scoreSession([], [], { OD: emptyCoverage(), OS: emptyCoverage() }, 0, 0);
    expect(sc.coverage).toBe(0);
    expect(Number.isFinite(sc.accuracy)).toBe(true);
    expect(f).toBeTruthy();
    const all = scoreSession([], [], { OD: full(), OS: full() }, 0, 0);
    expect(all.coverage).toBe(1);
  });
});

describe('fluorescein steps', () => {
  const t = SL.en;
  const g = guideStrings('en');
  const doneEye = (): FluoEye => ({ dyed: true, blinked: true, viewed: VIEW_SECONDS + 0.5, pattern: 'inferior-punctate', tbut: [6.2] });
  it('dye, blink, the blue light, the pattern and the tear break-up time are each a step, all scored', () => {
    const s = fluoSteps(t, 'OD', freshEye(), false, false, 'en');
    expect(s.map((x) => x.id)).toEqual(['OD:dye', 'OD:blink', 'OD:light', 'OD:pattern', 'OD:tbut']);
    expect(s.every((x) => !x.optional)).toBe(true);
    const lit = fluoSteps(t, 'OD', { ...freshEye(), dyed: true, blinked: true }, true, false, 'en');
    expect(lit.find((x) => x.id === 'OD:light')!.detail).toBe(t.fDtLook);
  });

  it('FL-2: with both eyes done the line says so, not "switch eyes and repeat"', () => {
    const steps = [...fluoSteps(t, 'OD', doneEye(), true, false, 'en'), ...fluoSteps(t, 'OS', doneEye(), true, false, 'en')];
    const guide = buildGuide({ steps, eye: 'OS' });
    expect(guide.complete).toBe(true);
    const line = nextLine(guide, g);
    expect(line.tone).toBe('done');
    expect(`${line.eyebrow} ${line.label}`).toBe('All steps done Record the findings to finish.');
    // one eye done: the hand-over names the other eye
    const half = buildGuide({ steps: [...fluoSteps(t, 'OD', doneEye(), true, false, 'en'), ...fluoSteps(t, 'OS', freshEye(), true, false, 'en')], eye: 'OD' });
    expect(nextLine(half, g).label).toBe('Now the left eye');
  });
});

// ───────────────────────── mounted

describe('slit lamp in the guidance frame', () => {
  it('mounts in the shell (no own header, footer or region list) and unmounts leaving nothing running', async () => {
    const errors = vi.spyOn(console, 'error');
    const { host, cleanup } = mount(slitLamp, ctxFor('slit-lamp', 'practice'));
    await flush(60);
    expect(host.querySelector('.lm-guide.sl-root')).toBeTruthy();
    expect(host.querySelectorAll('.lm-guide__eyebtn')).toHaveLength(2);
    expect(host.querySelector('.sl-head, .sl-foot, .sl-regions, .sl-rec')).toBeNull();
    // the joystick and the magnification are on the instrument view, not in the scrolling panel
    expect(host.querySelector('.lm-guide__view .sl-stick')).toBeTruthy();
    expect(host.querySelector('.lm-guide__view [aria-label="Magnification"]')).toBeTruthy();
    expect(next(host)).toContain('Scan the lids and lashes');
    cleanup();
    await flush(30);
    expect(host.innerHTML).toBe('');
    expect(rafs.size).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });

  it('SL-4: Record is pressable at once, lists both eyes, "Keep examining" loses nothing; "Record anyway" records at once and Done closes once', async () => {
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('slit-lamp', 'case'), onRecord: (r) => recorded.push(r) };
    const { host, cleanup } = mount(slitLamp, ctx, (r) => done.push(r));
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
    expect(recorded).toHaveLength(0);
    // after a first look at the lids the gate lists exactly what is left in OD, Van Herick included
    for (let i = 0; i < 40 && !next(host).includes('then draw the lower lid down'); i++) await flush(150);
    record.click();
    await flush(30);
    const gate2 = host.querySelector('[data-testid="guide-gate"]')!.textContent ?? '';
    expect(gate2).toContain('Grade the angle by Van Herick');
    expect(gate2).not.toContain('Scan the lids and lashes');
    expect(gate2).toContain('not examined yet');
    click(host, /^Record anyway$/);
    await flush(60);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.testId).toBe('slit-lamp');
    expect(recorded[0]!.accuracy).toBeLessThan(0.2);
    expect(done).toHaveLength(0);
    expect(host.textContent).toContain('Findings recorded');
    expect(host.textContent).toContain('Van Herick');
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(recorded[0]);
    cleanup();
  });

  it('guidance follows the examination: the lids tick, then the conjunctiva asks for the lower lid; everting the lid moves to the tarsal plate', async () => {
    const { host, cleanup } = mount(slitLamp, ctxFor('slit-lamp', 'practice'));
    await flush(60);
    expect(next(host)).toContain('Scan the lids and lashes');
    // diffuse light at 10× covers the lids and the bulbar conjunctiva in about a second (of real time, however slow the frames)
    for (let i = 0; i < 40 && !next(host).includes('Draw the lower lid down and look'); i++) await flush(150);
    await flush(60);
    expect(next(host)).toContain('Examine the conjunctiva, then draw the lower lid down');
    expect(next(host)).toContain('Draw the lower lid down');
    expect(host.querySelector('[data-guide-current] [aria-label="Lower lid"]')).toBeTruthy();
    click(host, /^Everted$/);
    await flush(40);
    expect(next(host)).toContain('Evert the upper lid and inspect the tarsal conjunctiva');
    expect(next(host)).toContain('giant papillae');
    expect(host.querySelector('[data-guide-current] [aria-label="Upper lid"]')).toBeTruthy();
    cleanup();
  });

  it('SL-2: everting the upper lid early keeps the line on the tarsal plate, then says to put the lid back (no flip to the ordinary steps)', async () => {
    const { host, cleanup } = mount(slitLamp, ctxFor('slit-lamp', 'practice'));
    await flush(60);
    click(host, /^Everted$/);
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      await flush(100);
      seen.push(next(host));
    }
    // the ordinary lids and conjunctiva instructions never show while the lid is everted
    expect(seen.some((x) => x.includes('Diffuse light at low power') || x.includes('move across the white of the eye'))).toBe(false);
    expect(seen[0]).toContain('Evert the upper lid and inspect the tarsal conjunctiva');
    // once the tarsal plate has been seen the line asks for the lid back
    const last = seen[seen.length - 1]!;
    if (!last.includes('Evert the upper lid')) expect(last).toContain('First put the upper lid back');
    // the line never goes tarsal -> lid back -> tarsal
    const firstBack = seen.findIndex((x) => x.includes('First put the upper lid back'));
    if (firstBack >= 0) expect(seen.slice(firstBack).every((x) => x.includes('First put the upper lid back'))).toBe(true);
    cleanup();
  });

  it('practice: the quiz follows Record and may still amend the score; the review ends with one Done', async () => {
    const done: MiniGameResult[] = [];
    const { host, cleanup } = mount(slitLamp, ctxFor('slit-lamp', 'practice'), (r) => done.push(r));
    await flush(60);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(30);
    click(host, /^Record anyway$/);
    await flush(40);
    for (let i = 0; i < 8 && host.querySelector('.sl-opt'); i++) {
      host.querySelector<HTMLButtonElement>('.sl-opt')!.click();
      await flush(20);
      host.querySelector<HTMLButtonElement>('.sl-card__actions .lm-btn--primary')!.click();
      await flush(30);
    }
    expect(btn(host, /^(Finish|Add to chart)$/)).toBeUndefined();
    click(host, /^Done$/);
    await flush(30);
    expect(done).toHaveLength(1);
    cleanup();
  });

  it('the how-to opens the first time and the shell\'s "How to" reopens it (the old book button is gone)', async () => {
    try { localStorage.removeItem('lumen.slit-lamp.tutorial.v1'); } catch { /* ignore */ }
    const { host, cleanup } = mount(slitLamp, ctxFor('slit-lamp', 'practice'));
    await flush(60);
    expect(host.querySelector('.sl-card--tut')).toBeTruthy();
    click(host, /^Skip$/);
    await flush(30);
    expect(host.querySelector('.sl-card--tut')).toBeNull();
    expect(host.querySelector('[aria-label="Show the tutorial"]')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="guide-howto"]')!.click();
    await flush(30);
    expect(host.querySelector('.sl-card--tut')).toBeTruthy();
    cleanup();
  });

  it('Hebrew edition: the same guidance in Hebrew, OD / OS not mirrored', async () => {
    const { host, cleanup } = mount(slitLamp, ctxFor('slit-lamp', 'practice', 'he'));
    await flush(60);
    expect(next(host)).toContain('סרקו את העפעפיים והריסים');
    expect(host.querySelector('.lm-guide')!.getAttribute('dir')).toBe('rtl');
    expect([...host.querySelectorAll('.lm-guide__eyebtn')].map((b) => b.textContent)).toEqual(['OD', 'OS']);
    cleanup();
  });
});

describe('fluorescein in the guidance frame', () => {
  it('steps follow the test, blocked controls say why beside them, and the timer is the pinned action', async () => {
    const { host, cleanup } = mount(fluorescein, ctxFor('fluorescein', 'practice'));
    await flush(60);
    expect(host.querySelector('.sl-head, .sl-foot')).toBeNull();
    expect(next(host)).toContain('Instil one drop of fluorescein');
    // Blink and the pattern grid cannot be used yet: pressable, with the reason beside them
    const blink = btn(host, /^Blink$/)!;
    expect(blink.disabled).toBe(false);
    expect(blink.getAttribute('aria-disabled')).toBe('true');
    expect(host.textContent).toContain('Instil the dye first.');
    expect(host.textContent).toContain('Look at the stain first:');
    expect(host.querySelector('[data-testid="guide-action"]')).toBeNull();
    host.querySelector<HTMLButtonElement>('.sl-strip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush(30);
    expect(next(host)).toContain('Ask the patient to blink');
    click(host, /^Blink$/);
    await flush(30);
    expect(next(host)).toContain('View the eye under cobalt blue with the yellow barrier');
    // the timer is the pinned step action; without the blue light it says why
    const start = host.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')!;
    expect(start.textContent).toContain('Start timing');
    expect(start.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[data-testid="guide-why"]')!.textContent).toContain('Switch on cobalt blue and the barrier first.');
    cleanup();
  });

  it('Record with nothing done opens the gate; "Record anyway" records and the review ends with Done', async () => {
    const recorded: MiniGameResult[] = [];
    const done: MiniGameResult[] = [];
    const ctx: RecordingContext = { ...ctxFor('fluorescein', 'case'), onRecord: (r) => recorded.push(r) };
    const { host, cleanup } = mount(fluorescein, ctx, (r) => done.push(r));
    await flush(60);
    host.querySelector<HTMLButtonElement>('[data-testid="guide-record"]')!.click();
    await flush(30);
    const gate = host.querySelector('[data-testid="guide-gate"]')!;
    expect(gate.textContent).toContain('Right eye');
    expect(gate.textContent).toContain('Left eye');
    click(host, /^Record anyway$/);
    await flush(60);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.testId).toBe('fluorescein');
    expect(recorded[0]!.accuracy).toBe(0);
    click(host, /^Done$/);
    await flush(30);
    expect(done).toEqual(recorded);
    cleanup();
  });
});
