import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DEFAULT_UNITS, EYES, formatDiopters, formatRx, pickStrings, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult } from '@core';
import { AvatarBust } from '@render';
import { GuideShell, Kbd, SpeechBubble, buildGuide, guideTarget, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput } from '@ui-kit';
import { ChartView } from './ChartView';
import { windowFor, type ChartFrame } from './chart';
import { Debrief } from './Debrief';
import { Dial } from './Dial';
import {
  blurKernel, clamp, duochromeResiduals, effectiveResidual, jccRedAxis, jccVector, lensFromRx, lensMagnification, makeEyeModel,
  perceivedVA, seesText, snapLens, toVector, type EyeModel, type JccMode, type Lens,
} from './optics';
import { balance, compareJcc, compareLenses, duochrome, readChart, type Listener } from './patient';
import { Phoropter } from './Phoropter';
import { autorefraction, makeChallenge, type Challenge } from './practice';
import { report } from './report';
import { assess, type Assessment } from './scoring';
import { changedSinceAsk, initSession, recordAsk, setActive, stages, stepAxis, stepCyl, stepSphere, type Battery, type SessionState } from './session';
import { Tutorial } from './Tutorial';
import { LocaleCtx, S } from './strings';

type Present = { kind: 'lens' | 'jcc'; phase: 1 | 2 } | { kind: 'think' };
type Phase = 'measure' | 'debrief';

const TUT_KEY = 'lumen.phoropter.tutorial.v1';

const lensRx = (l: Lens) => formatRx({ sphere: l.sphere, cylinder: l.cyl, axis: l.axis });
const ax3 = (a: number) => String(a).padStart(3, '0');
/** True cylinder from which the cross-cylinder is scored (scoring.protocolScore). */
const SCORED_CYL = 0.5;
/** Best-corrected logMAR worse than this: the duochrome is unreliable and not scored (scoring.protocolScore). */
const DUO_MAX_BEST = 0.3;

export function Game({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const loc = ctx.locale;
  const units = ctx.units ?? DEFAULT_UNITS;
  const t = pickStrings(S, loc);
  const f = ctx.findings;
  const models = useMemo<Record<Eye, EyeModel>>(() => ({
    OD: makeEyeModel(f.refraction.OD, f.va.OD.bestCorrected, f.accommodation.amplitudeD.OD, f.va.OD.uncorrected),
    OS: makeEyeModel(f.refraction.OS, f.va.OS.bestCorrected, f.accommodation.amplitudeD.OS, f.va.OS.uncorrected),
  }), []);
  const truths = useMemo<Record<Eye, Lens>>(() => ({ OD: snapLens(lensFromRx(f.refraction.OD)), OS: snapLens(lensFromRx(f.refraction.OS)) }), []);
  const start = useMemo<Record<Eye, Lens>>(() => {
    const r = ctx.rng.fork('autorefraction');
    return { OD: autorefraction(truths.OD, ctx.patient.age, ctx.difficulty, r), OS: autorefraction(truths.OS, ctx.patient.age, ctx.difficulty, r) };
  }, []);
  const listener = useMemo<Listener>(() => ({ rng: ctx.rng.fork('patient'), difficulty: ctx.difficulty, locale: loc }), []);
  const challenge = useMemo<Challenge | null>(() => (ctx.mode === 'practice' ? makeChallenge(f, ctx.rng.fork('challenge'), loc) : null), []);
  const first = ctx.patient.name.split(' ')[0] ?? ctx.patient.name;
  /** Spectacles come off behind the refractor. */
  const avatarSpec = useMemo(() => ({ ...ctx.patient.avatar, glasses: 'none' as const }), []);

  const [s, setS] = useState<SessionState>(() => initSession(start, models));
  const live = useRef(s);
  live.current = s;
  const [present, setPresent] = useState<Present | null>(null);
  const [flipKey, setFlipKey] = useState(0);
  const [speech, setSpeech] = useState({ id: 0, text: t.greeting(first) });
  const [note, setNote] = useState<string | null>(null);
  /** The eye last refracted on its own: where the OD | OS switch points while both eyes are balanced (OU). */
  const [lastEye, setLastEye] = useState<Eye>('OD');
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [phase, setPhase] = useState<Phase>('measure');
  const [result, setResult] = useState<Assessment | null>(null);
  const timers = useRef<number[]>([]);
  const t0 = useRef(performance.now());
  const recordedMs = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);

  const later = (ms: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      timers.current = timers.current.filter((x) => x !== id);
      fn();
    }, ms);
    timers.current.push(id);
  };
  const clearTimers = () => { timers.current.forEach((x) => clearTimeout(x)); timers.current = []; };
  useEffect(() => clearTimers, []);
  useEffect(() => { if (!howTo.open && phase === 'measure') rootRef.current?.focus({ preventScroll: true }); }, [howTo.open]);

  const say = (text: string) => setSpeech((p) => ({ id: p.id + 1, text }));
  const flash = (text: string) => {
    setNote(text);
    later(2600, () => setNote((n) => (n === text ? null : n)));
  };
  const busy = present !== null || phase !== 'measure' || howTo.open;
  const phaseMs = ctx.reducedMotion ? 420 : 760;
  const single: Eye | null = s.active === 'OU' ? null : s.active;

  // ── dial handlers
  const onSphere = (n: number) => {
    if (busy) return;
    setS((p) => stepSphere(p, n, models));
    ctx.audio.play('lens-click', { pitch: n > 0 ? 1.08 : 0.94, volume: 0.7 });
  };
  const onCyl = (n: number) => {
    if (busy || !single) return;
    const r = stepCyl(live.current, n, models);
    setS(r.state);
    ctx.audio.play('lens-click', { pitch: 1.2, volume: 0.6 });
    if (r.seShift) flash(t.flashSphere(formatDiopters(r.seShift)));
  };
  const onAxis = (n: number, fine: boolean) => {
    if (busy || !single) return;
    setS((p) => stepAxis(p, n, fine));
    ctx.audio.play('dial', { pitch: fine ? 1.25 : 1, volume: 0.6 });
  };
  const nudge = (eye: Eye, n: number) => {
    if (busy) return;
    setS((p) => stepSphere(p, n, models, eye));
    ctx.audio.play('lens-click', { pitch: n > 0 ? 1.08 : 0.94, volume: 0.7 });
  };

  const setBattery = (b: Battery) => {
    if (busy || live.current.active === b) return;
    if (b !== 'OU') setLastEye(b);
    setS((p) => setActive(p, b));
    ctx.audio.play('whoosh', { volume: 0.5 });
  };
  const setJcc = (m: JccMode | null) => {
    if (busy || !single) return;
    setS((p) => ({ ...p, jcc: m, duo: m ? false : p.duo }));
    ctx.audio.play(m ? 'whoosh' : 'click', { volume: 0.5, pitch: m ? 1.2 : 1 });
  };
  const toggleDuo = () => {
    if (busy || !single) return;
    setS((p) => ({ ...p, duo: !p.duo, jcc: p.duo ? p.jcc : null }));
    ctx.audio.play('select');
  };
  const togglePrism = () => {
    if (busy || s.active !== 'OU') return;
    setS((p) => ({ ...p, prism: !p.prism }));
    ctx.audio.play('dial');
  };

  // ── questions
  const answerLater = (fn: () => void, ms = ctx.reducedMotion ? 200 : 420) => {
    setPresent({ kind: 'think' });
    later(ms, () => {
      setPresent(null);
      fn();
      ctx.audio.play('pop', { volume: 0.5 });
    });
  };

  const ask = () => {
    if (busy) return;
    const st = live.current;
    const one: Eye | null = st.active === 'OU' ? null : st.active;
    if (one && st.duo) {
      setS((p) => recordAsk(p, 'duochrome'));
      answerLater(() => say(duochrome(models[one], st.lenses[one], listener).text));
      return;
    }
    if (!one && st.prism) {
      setS((p) => recordAsk(p, 'balance'));
      answerLater(() => say(balance(models, st.lenses, listener).text));
      return;
    }
    if (one && st.jcc) {
      const mode = st.jcc;
      setPresent({ kind: 'jcc', phase: 1 });
      setFlipKey((k) => k + 1);
      ctx.audio.play('click', { pitch: 1.3 });
      later(phaseMs, () => {
        setPresent({ kind: 'jcc', phase: 2 });
        setFlipKey((k) => k + 1);
        ctx.audio.play('click', { pitch: 1.1 });
        later(phaseMs, () => {
          setPresent(null);
          setS((p) => recordAsk(p, mode === 'axis' ? 'jcc-axis' : 'jcc-power'));
          say(compareJcc(models[one], st.lenses[one], mode, listener).text);
          ctx.audio.play('pop', { volume: 0.5 });
        });
      });
      return;
    }
    // a comparison needs a change: the pinned action says so before it gets here (`blocked`)
    if (!changedSinceAsk(st)) return;
    setPresent({ kind: 'lens', phase: 1 });
    ctx.audio.play('lens-click');
    later(phaseMs, () => {
      setPresent({ kind: 'lens', phase: 2 });
      ctx.audio.play('lens-click', { pitch: 1.1 });
      later(phaseMs, () => {
        setPresent(null);
        const eye: Eye = one ?? (perceivedVA(models.OD, st.lenses.OD) <= perceivedVA(models.OS, st.lenses.OS) ? 'OD' : 'OS');
        say(compareLenses(models[eye], st.base[eye], st.lenses[eye], listener).text);
        setS((p) => recordAsk(p, 'lens'));
        ctx.audio.play('pop', { volume: 0.5 });
      });
    });
  };

  const read = () => {
    if (busy) return;
    const st = live.current;
    const one: Eye | null = st.active === 'OU' ? null : st.active;
    setS((p) => recordAsk(p, 'read'));
    const va = one ? perceivedVA(models[one], st.lenses[one]) : Math.min(perceivedVA(models.OD, st.lenses.OD), perceivedVA(models.OS, st.lenses.OS)) - 0.02;
    answerLater(() => say(readChart(va, listener.rng, loc).text), ctx.reducedMotion ? 200 : 600);
  };

  // ── recording
  const resultOf = (a: Assessment, challengeCorrect: boolean | null): MiniGameResult => {
    const accuracy = challengeCorrect === null ? a.accuracy : 0.75 * a.accuracy + 0.25 * (challengeCorrect ? 1 : 0);
    return {
      testId: ctx.testId,
      accuracy: Math.round(accuracy * 1000) / 1000,
      timeMs: Math.round(recordedMs.current),
      findings: report(ctx.findings, ctx.patient, loc),
      perfect: a.perfect && challengeCorrect !== false,
    };
  };
  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". Works with nothing done. */
  const record = () => {
    if (phase !== 'measure' || howTo.open) return;
    // a question still being asked is simply dropped
    clearTimers();
    setPresent(null);
    recordedMs.current = Math.max(0, performance.now() - t0.current - howTo.heldMs());
    const st = live.current;
    const a = assess(
      st.lenses, truths, st.proto,
      { OD: { trueCyl: -truths.OD.cyl, best: models.OD.best }, OS: { trueCyl: -truths.OS.cyl, best: models.OS.best } },
      st.balanceChecked,
    );
    setResult(a);
    ctx.audio.play(a.perfect ? 'success' : 'reveal');
    const r = chartRef.current?.getBoundingClientRect();
    if (r) {
      ctx.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind: a.perfect ? 'stars' : 'sparks', count: a.perfect ? 40 : 18, color: '#8fb0ff' });
      if (a.perfect) ctx.fx.floatText(t.perfectFloat, r.left + r.width / 2, r.top - 10, { color: '#8fb0ff' });
    }
    // The result is final here and goes to the chart now.
    chart.record(resultOf(a, null));
    // Case mode has no review: the findings are charted and the test closes.
    if (ctx.mode === 'case') chart.finish();
    else setPhase('debrief');
  };
  /** The review's Done. In practice the recognition check may still amend the score. */
  const finish = (challengeCorrect: boolean | null) => {
    if (result) chart.finish(resultOf(result, challengeCorrect));
  };

  // ── what the patient sees
  const frame = useMemo<ChartFrame>(() => {
    const haze = (e: Eye) => clamp((models[e].best - 0.15) * 0.6, 0, 0.45);
    if (!single) {
      if (s.prism) {
        const k = (e: Eye) => blurKernel(models[e], effectiveResidual(models[e], s.lenses[e]).eff);
        return { layout: 'balance', a: k('OD'), b: k('OS'), scale: 1, haze: Math.max(haze('OD'), haze('OS')) * 0.6, dim: 0 };
      }
      const eye: Eye = perceivedVA(models.OD, s.lenses.OD) <= perceivedVA(models.OS, s.lenses.OS) ? 'OD' : 'OS';
      const r = effectiveResidual(models[eye], s.lenses[eye]);
      return { layout: 'full', a: blurKernel(models[eye], r.eff), scale: lensMagnification(toVector(s.lenses[eye]).M), haze: haze(eye), dim: clamp(r.acc / 1.5, 0, 1), win: windowFor(perceivedVA(models[eye], s.lenses[eye])) };
    }
    const lens = present?.kind === 'lens' && present.phase === 1 ? s.base[single] : s.lenses[single];
    const scale = lensMagnification(toVector(lens).M);
    if (s.duo) {
      const d = duochromeResiduals(models[single], lens);
      return { layout: 'duochrome', a: blurKernel(models[single], d.red), b: blurKernel(models[single], d.green), scale, haze: haze(single), dim: 0, win: 2 };
    }
    const flip = present?.kind === 'jcc' ? present.phase : 1;
    const extra = s.jcc ? jccVector(jccRedAxis(s.jcc, lens.axis, flip)) : undefined;
    const r = effectiveResidual(models[single], lens, extra);
    return { layout: 'full', a: blurKernel(models[single], r.eff), scale, haze: haze(single), dim: clamp(r.acc / 1.5, 0, 1), win: windowFor(perceivedVA(models[single], s.lenses[single])) };
  }, [s.lenses, s.base, s.active, s.duo, s.jcc, s.prism, present]);

  const vaNow = single ? perceivedVA(models[single], s.lenses[single]) : Math.min(perceivedVA(models.OD, s.lenses.OD), perceivedVA(models.OS, s.lenses.OS));
  const expression = present ? 'neutral' : vaNow > 0.55 ? 'squint' : vaNow < 0.05 ? 'happy' : 'neutral';
  const badge = present && present.kind !== 'think' ? (present.phase === 1 ? '1' : '2') : null;
  const jccRed = single && s.jcc ? jccRedAxis(s.jcc, s.lenses[single].axis, present?.kind === 'jcc' ? present.phase : 1) : null;
  const askLabel = single && s.duo ? t.askDuo : !single && s.prism ? t.askBalance : single && s.jcc ? t.askJcc : t.askLens;
  const lens = single ? s.lenses[single] : s.lenses.OD;
  const questions = s.proto.OD.asks + s.proto.OS.asks;
  const sees = seesText(vaNow, units);

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate
  const toolOff = (e: Eye): string => (s.active !== e ? '' : s.jcc ? t.firstOffJcc : s.duo ? t.firstOffDuo : '');
  const stepsOf = (e: Eye): GuideStepInput[] => {
    const st = stages(s, e);
    const p = s.proto[e];
    const here = s.active === e;
    const l = s.lenses[e];
    const plusAdded = l.sphere > s.start[e].sphere + 1e-9;
    const out: GuideStepInput[] = [
      { id: `${e}:fog`, eye: e, label: t.stepFog, done: st.fog, detail: toolOff(e) + (plusAdded ? t.detailFogMore : t.detailFog) },
      { id: `${e}:sphere`, eye: e, label: t.stepUnfog, done: st.sphere, detail: toolOff(e) + t.detailUnfog },
    ];
    // The cross-cylinder is listed whenever there is cylinder to refine: in the trial lens, or enough in the eye to be scored.
    const scoredCyl = -truths[e].cyl >= SCORED_CYL;
    if (scoredCyl || l.cyl < 0 || p.jccAxisFlips > 0 || p.jccPowerFlips > 0) {
      const noCyl = l.cyl === 0;
      const axisDetail = noCyl ? t.detailCylCheck : here && s.jcc === 'axis' ? t.detailAxisOn : t.detailAxisOff;
      out.push(
        { id: `${e}:axis`, eye: e, label: t.stepAxis, done: st.axis, optional: !scoredCyl, detail: axisDetail, value: st.axis && l.cyl < 0 ? `${ax3(l.axis)}°` : undefined },
        { id: `${e}:power`, eye: e, label: t.stepPower, done: st.power, optional: !scoredCyl, detail: here && s.jcc === 'power' ? t.detailPowerOn : t.detailPowerOff, value: st.power ? formatDiopters(l.cyl) : undefined },
      );
    }
    out.push({
      id: `${e}:duo`, eye: e, label: t.stepDuo, done: st.duo, optional: models[e].best > DUO_MAX_BEST,
      detail: here && s.duo ? t.detailDuoOn : t.detailDuoOff, value: st.duo ? lensRx(l) : undefined,
    });
    return out;
  };
  const balanceStep: GuideStepInput = {
    id: 'OU:balance', eye: 'OU', label: t.stepBalance, optional: true, done: s.balanceChecked,
    detail: s.active === 'OU' ? (s.prism ? t.detailBalanceOn : t.detailBalance) : undefined,
  };
  const guide = buildGuide({
    steps: [...EYES.flatMap(stepsOf), balanceStep],
    eye: single ?? lastEye,
    ...(single ? {} : { current: 'OU:balance' }),
  });

  // ── the pinned step action: it always belongs to the CURRENT step of the guide (the one the Next line names).
  // A question to the patient is pinned only when the step's own tool is set up for it; while the step is done with a
  // control in the panel (the Sphere dial to fog, the JCC tabs, the Duochrome or Prism switch) there is no competing
  // primary action and no reason but the step's own.
  const cur = guide.current;
  const curKind = cur ? cur.id.slice(cur.id.indexOf(':') + 1) : null;
  const noCylNow = single !== null && s.lenses[single].cyl === 0;
  const lensAsk = !(single && (s.duo || s.jcc)) && !(!single && s.prism);
  const toolReady = (kind: string | null): boolean => {
    if (!single) return kind === 'balance' && s.prism;
    if (kind === 'sphere') return !s.jcc && !s.duo;
    if (kind === 'axis') return s.jcc === (noCylNow ? 'power' : 'axis');
    if (kind === 'power') return s.jcc === 'power';
    if (kind === 'duo') return s.duo;
    return false; // fog: Sphere + is the step; nothing to ask yet
  };
  const askStep = !cur ? undefined : cur.id;
  /** With no step left the question of whatever is set up stays available (quiet: nothing is current). */
  const askable = !cur || toolReady(curKind);
  const action: GuideAction | null = (single && guide.handover) || !askable ? null : {
    label: askLabel, icon: 'eye', step: askStep, onPress: ask,
    blocked: lensAsk && !changedSinceAsk(s) ? t.flashChange : null,
  };
  const secondary: GuideAction = { label: t.readChart, icon: 'eye', onPress: read };

  /** A / Enter: press the pinned action, so a blocked question explains itself the same way as a click. */
  const pressAction = () => {
    const b = rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]');
    // no pinned action = the current step is done with a control in the panel: the shortcut does nothing
    if (b && action) b.click();
  };

  // ── keyboard shortcuts (scoped to the game root)
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || phase !== 'measure') return;
    const k = e.key.toLowerCase();
    const map: Record<string, () => void> = {
      a: pressAction, r: read, d: toggleDuo, p: togglePrism,
      j: () => setJcc(s.jcc === null ? 'axis' : s.jcc === 'axis' ? 'power' : null),
      e: () => setBattery(s.active === 'OD' ? 'OS' : s.active === 'OS' ? 'OU' : 'OD'),
      '+': () => onSphere(1), '=': () => onSphere(1), '-': () => onSphere(-1), _: () => onSphere(-1),
    };
    const fn = map[k];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  const status = (
    <div class="php-status" dir="ltr">
      {EYES.map((e) => (
        <span key={e} class={`php-status__e${s.active === e || s.active === 'OU' ? ' is-on' : ''}`}>
          <b>{e}</b> <span class="php-num">{lensRx(s.lenses[e])}</span>
        </span>
      ))}
      <span class="php-status__q php-num" title={t.qTitle} dir="auto">{questions} {t.qShort}</span>
    </div>
  );

  const view = (
    <section class="php-view" aria-label={t.patientSection}>
      <div class="php-patient">
        <div class="php-patient__avatar">
          <AvatarBust spec={avatarSpec} age={ctx.patient.age} sex={ctx.patient.sex} expression={expression} size={64} animated reducedMotion={ctx.reducedMotion} external={{ squinting: expression === 'squint' }} label={t.patientAria(ctx.patient.name)} />
        </div>
        <div class="php-patient__say" aria-live="polite" dir={loc === 'he' ? 'rtl' : 'ltr'}>
          {present?.kind === 'think' ? (
            <div class="php-thinking" aria-label={t.looking}><span /><span /><span /></div>
          ) : present ? (
            <p class="php-you">{present.phase === 1 ? t.youOne : t.youTwo}</p>
          ) : (
            <SpeechBubble key={speech.id} text={speech.text} speaker={first} tail={loc === 'he' ? 'right' : 'left'} voice={false} speed={ctx.reducedMotion ? 400 : 130} />
          )}
        </div>
      </div>
      <div class="php-view__label" dir={loc === 'he' ? 'rtl' : 'ltr'}>
        <span class="php-eyebrow">{t.viewLabel(s.active, s.duo, s.prism)}</span>
        <span class="php-view__va" title={t.seesTitle}>{t.seesWord} <b class="php-num" dir="ltr">{sees}</b></span>
      </div>
      <div class="php-view__chart" ref={chartRef}>
        <ChartView frame={frame} reducedMotion={ctx.reducedMotion} badge={badge} caption={`≈ ${sees}`} units={units} />
        {/* What just happened (the sphere following the cylinder): on the view, which never scrolls away. */}
        {note && <p class="php-view__note" role="status" dir={loc === 'he' ? 'rtl' : 'ltr'} key={note}>{note}</p>}
      </div>
    </section>
  );

  return (
    <LocaleCtx.Provider value={loc}>
      <GuideShell
        ctx={ctx} class={`php-root${ctx.reducedMotion ? ' is-reduced' : ''}`} rootRef={rootRef} onKeyDown={onKey}
        title={t.title} icon="phoropter"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial onClose={() => { howTo.close(); ctx.audio.play('select'); rootRef.current?.focus({ preventScroll: true }); }} />}
        eye={single ? { value: single, onChange: (e) => setBattery(e) } : undefined}
        action={action} secondary={secondary} onRecord={record}
        status={status} view={view} controlsLabel={t.controls} busy={phase !== 'measure'}
        overlay={phase === 'debrief' && result ? (
          <Debrief
            assessment={result} finals={s.lenses} truths={truths} models={models} protocol={s.proto}
            challenge={challenge} audio={ctx.audio} units={units} onDone={finish}
          />
        ) : null}
      >
        <div class="php-slip" title={t.slipTitle}>
          <span class="php-slip__k">{t.slipLabel}</span>
          <span class="php-slip__vs" dir="ltr">{EYES.map((e) => <span key={e} class="php-slip__v"><b>{e}</b> {lensRx(s.start[e])}</span>)}</span>
        </div>

        {/* The refractor head mirrors the dials and shows the cross-cylinder's red dot. On a phone it is
            left out: every value it shows is also on the dials, and the red dot in the cross-cylinder line. */}
        <div class="php-head" aria-hidden="true">
          <Phoropter
            lenses={s.lenses}
            active={s.active}
            occluded={{ OD: s.active === 'OS', OS: s.active === 'OD' }}
            jcc={s.jcc}
            jccRed={jccRed}
            flipKey={flipKey}
            prism={s.prism && s.active === 'OU'}
            badge={badge}
          />
        </div>

        {single ? (
          <>
            <div class="php-dials">
              <div class="php-dialwrap" {...guideTarget(`${single}:fog`, `${single}:sphere`, `${single}:duo`)}>
                <Dial id="php-sph" label={t.sphere} size="lg" value={lens.sphere} min={-20} max={20} rotation={lens.sphere * 4 * 15} display={formatDiopters(lens.sphere)} onStep={(n) => onSphere(n)} disabled={busy} sub={t.sphereSub} />
              </div>
              <div class="php-dialwrap" {...guideTarget(`${single}:power`)}>
                <Dial id="php-cyl" label={t.cylinder} value={lens.cyl} min={-8} max={0} rotation={lens.cyl * 4 * 20} display={lens.cyl < 0 ? formatDiopters(lens.cyl) : '0.00'} onStep={(n) => onCyl(-n)} disabled={busy} sub={t.cylSub} accent="#c4b5fd" />
              </div>
              <div class="php-dialwrap" {...guideTarget(`${single}:axis`)}>
                <Dial id="php-axis" fine label={t.axis} value={lens.axis} min={1} max={180} rotation={90 - lens.axis} dragSign={-1} mark="line" display={`${ax3(lens.axis)}°`} onStep={onAxis} disabled={busy || lens.cyl === 0} sub={lens.cyl === 0 ? t.axisNoCyl : t.axisSub} accent="#7dd3fc" />
              </div>
            </div>
            {/* the cross-cylinder and duochrome switches; also the control of the sphere steps while a tool must be turned off first */}
            <div class="php-tools" {...guideTarget(`${single}:axis`, `${single}:power`, `${single}:duo`, ...(s.jcc || s.duo ? [`${single}:fog`, `${single}:sphere`] : []))}>
              <div class="php-seg php-seg--sm" role="group" aria-label={t.crossCyl} dir="ltr">
                <span class="php-seg__k">JCC</span>
                {([[null, t.off], ['axis', t.axisBtn], ['power', t.power]] as const).map(([m, l]) => (
                  <button key={l} type="button" class={`php-seg__b${s.jcc === m ? ' is-on' : ''}`} aria-pressed={s.jcc === m} onClick={() => setJcc(m)} disabled={busy}>{l}</button>
                ))}
              </div>
              <button type="button" class={`php-toggle php-toggle--duo${s.duo ? ' is-on' : ''}`} aria-pressed={s.duo} onClick={toggleDuo} disabled={busy}>
                <span class="php-duo-swatch" aria-hidden="true" /> {t.duochrome} <Kbd>D</Kbd>
              </button>
              {/* where the red dot sits on each flip (the refractor head shows it too, but not on a phone).
                  The line keeps its place while JCC is off, so switching JCC on never pushes the switches out of view. */}
              <p class={`php-jccdots${s.jcc ? '' : ' is-off'}`} dir="ltr" aria-hidden={s.jcc ? undefined : 'true'}>
                <i aria-hidden="true" /> <bdi dir={loc === 'he' ? 'rtl' : 'ltr'}>{t.jccDots(ax3(jccRedAxis(s.jcc ?? 'axis', lens.axis, 1)), ax3(jccRedAxis(s.jcc ?? 'axis', lens.axis, 2)))}</bdi>
              </p>
            </div>
            <div class="php-ou">
              <button type="button" class="php-toggle" onClick={() => setBattery('OU')} disabled={busy}>{t.ouEnter}</button>
            </div>
          </>
        ) : (
          <>
            <div class="php-ou php-ou--back" dir="ltr">
              {EYES.map((e) => <button key={e} type="button" class="php-toggle" onClick={() => setBattery(e)} disabled={busy}><bdi dir={loc === 'he' ? 'rtl' : 'ltr'}>{t.ouLeave(e)}</bdi></button>)}
            </div>
            <div class="php-balance" {...guideTarget('OU:balance')}>
              <div class="php-dialwrap">
                <Dial id="php-sph-ou" label={t.sphereOu} size="lg" value={s.lenses.OD.sphere} min={-20} max={20} rotation={s.lenses.OD.sphere * 60} display={t.bothEyes} onStep={(n) => onSphere(n)} disabled={busy} sub={t.fogTogether} />
              </div>
              <div class="php-nudges" dir="ltr">
                {EYES.map((e) => (
                  <div class="php-nudge" key={e}>
                    <span class="php-nudge__eye">{e}</span>
                    <button type="button" onClick={() => nudge(e, -1)} disabled={busy} aria-label={t.nudgeMinus(e)}>−0.25</button>
                    <output class="php-num">{formatDiopters(s.lenses[e].sphere)}</output>
                    <button type="button" onClick={() => nudge(e, 1)} disabled={busy} aria-label={t.nudgePlus(e)}>+0.25</button>
                  </div>
                ))}
              </div>
              <button type="button" class={`php-toggle${s.prism ? ' is-on' : ''}`} aria-pressed={s.prism} onClick={togglePrism} disabled={busy}>
                {t.prism} <Kbd>P</Kbd>
              </button>
            </div>
          </>
        )}
      </GuideShell>
    </LocaleCtx.Provider>
  );
}

