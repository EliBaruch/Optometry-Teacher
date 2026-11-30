import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult } from '@core';
import { EyeCanvas, eyeStateFromFindings, type EyeState } from '@render';
import { Button, GuideShell, GuideWhy, Kbd, buildGuide, guideTarget, useHowTo, useRecordOnce, type GuideAction } from '@ui-kit';
import { pickStrings } from '@core';
import { fix, S } from './strings';
import { LocaleContext } from './locale';
import { Gauge, G_STEP } from './Gauge';
import { Tutorial } from './Tutorial';
import { Debrief } from './Debrief';
import { profiles, PupilSim, trueSize, type Cond, type Room } from './model';
import { Engine, type Live } from './engine';
import { emptyDom, measureField, paintFrame, type Dom } from './paint';
import { keyHandler } from './keys';
import { buildSteps } from './steps';
import { assess, DWELL_FULL_S, emptyMeasures, goodSwings, SWINGS_NEEDED, truthCall, type Assessment, type Call, type Measures, type Swing, type Tech } from './scoring';
import { explain, makeChallenge } from './practice';
import { reportFor } from './report';

const TUT_KEY = 'lumen.pupils.tutorial.v1';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const GAP = 14;
const EYE_COLOR: Record<Eye, string> = { OD: '#9ec2ff', OS: '#7fe3ff' };
const SETTLED_S = 1.2;
const EYE_ASPECT = 0.54;
const GOOD_SIZE_MM = 0.3;
const FAR_SIZE_MM = 0.6;
const UI_TICK_MS = 130;
const REDUCED_PAINT_MS = 110;
const MIN_EYE_W = 110;
const MAX_EYE_W = 520;
/** The penlight counts as "on this eye" for a size reading above this coverage (as before). */
const PEN_ON_EYE = 0.15;
const FEEDBACK_MS = 4200;

interface Layout { eyeW: number; eyeH: number; stack: boolean }
interface Ui { settled: boolean; lit: Eye | null; dwell: number; nearS: number; penOnGaugeEye: boolean }
type Tone = 'ok' | 'warn' | 'info';
type Asked = 'swing' | 'near' | 'grade';

export function Game({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const { audio, fx } = ctx;
  const t = pickStrings(S, ctx.locale);
  const fixL = (s: string) => fix(ctx.locale, s);
  const reduced = ctx.reducedMotion;
  const f = ctx.findings;
  const rng = useMemo(() => ctx.rng.fork('pupils'), []);
  const prof = useMemo(() => profiles(f), []);

  // Sizing in room light is the first step, so the exam opens with the lights on.
  const [room, setRoom] = useState<Room>('bright');
  const [near, setNear] = useState(false);
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [phase, setPhase] = useState<'exam' | 'debrief'>('exam');
  const [eye, setEye] = useState<Eye>('OD');
  const [gauge, setGauge] = useState(4);
  const [measures, setMeasures] = useState<Measures>(emptyMeasures());
  const [swings, setSwings] = useState<Swing[]>([]);
  const [call, setCall] = useState<Call>({ side: null, grade: null });
  const [layout, setLayout] = useState<Layout>({ eyeW: 300, eyeH: 162, stack: false });
  const [ui, setUi] = useState<Ui>({ settled: false, lit: null, dwell: 0, nearS: 0, penOnGaugeEye: false });
  const [feedback, setFeedback] = useState<{ text: string; tone: Tone; k: number } | null>(null);
  // The control whose blocked press the player asked about: its reason shows (a control of a later step stays quiet until then).
  const [asked, setAsked] = useState<Asked | null>(null);
  const [rec, setRec] = useState<{ a: Assessment; tech: Tech } | null>(null);
  const [, setTick] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dom = useRef<Dom>(emptyDom());
  const feedbackK = useRef(0);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gaugeAt = useRef(0);
  const busy = howTo.open || phase !== 'exam';

  const eyeStates = useMemo(() => {
    const mk = (e: Eye): EyeState => ({ ...eyeStateFromFindings(f, e, { lighting: 'dim', irisColor: ctx.patient.avatar.irisColor }), pupilMm: prof[e].dark });
    return { OD: mk('OD'), OS: mk('OS') } as Record<Eye, EyeState>;
  }, []);

  const play = (id: Parameters<typeof audio.play>[0], o?: { volume?: number; pitch?: number }) => audio.play(id, o);
  /** What just happened, on the instrument view. Never an instruction: those are the step's line. */
  const say = (text: string, tone: Tone = 'info') => {
    setFeedback({ text, tone, k: ++feedbackK.current });
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(null), FEEDBACK_MS);
  };
  useEffect(() => () => clearTimeout(feedbackTimer.current), []);

  // The engine is created once; its hooks reach the latest closures through `act`.
  const act = useRef({ onSwing: (_s: Swing) => {}, onCue: () => {} });
  const eng = useMemo(
    () => new Engine(
      new PupilSim(prof, { hippus: reduced ? 0 : 0.08 + 0.14 * ctx.difficulty, phase: rng.float(0, 6) }), eyeStates, reduced,
      { onSwing: (s) => act.current.onSwing(s), onDwellCue: () => act.current.onCue() },
    ),
    [],
  );
  const live = useRef<Live>({ room, near, tutorial: howTo.open, phase, eye, gauge, eyeW: layout.eyeW, eyeH: layout.eyeH, stack: layout.stack });
  live.current = { room, near, tutorial: howTo.open, phase, eye, gauge, eyeW: layout.eyeW, eyeH: layout.eyeH, stack: layout.stack };

  // ───────────── stage fitting: the two eyes get the room the view has left (side by side, or stacked when that is bigger)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      const side = Math.min(MAX_EYE_W, (w - GAP) / 2, h / EYE_ASPECT);
      const stacked = Math.min(MAX_EYE_W, w, (h - GAP) / (2 * EYE_ASPECT));
      const stack = stacked > side * 1.2;
      const eyeW = Math.round(clamp(stack ? stacked : side, MIN_EYE_W, MAX_EYE_W));
      const eyeH = Math.round(Math.min(eyeW * EYE_ASPECT, 290));
      setLayout((p) => (p.eyeW === eyeW && p.eyeH === eyeH && p.stack === stack ? p : { eyeW, eyeH, stack }));
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    fit();
    return () => ro?.disconnect();
  }, []);

  // ───────────── frame loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let uiAt = 0;
    let tickAt = 0;
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      measureField(dom.current, eng);
      const L = live.current;
      eng.update(dt, L);
      paintFrame(dom.current, eng, L, eyeStates);
      if (reduced && now - tickAt > REDUCED_PAINT_MS) { tickAt = now; setTick((n) => n + 1); }
      if (now - uiAt > UI_TICK_MS) {
        uiAt = now;
        const penOn = eng.curEye === L.eye || eng.cov[L.eye] > PEN_ON_EYE;
        const lit = eng.curEye;
        // the swing line only needs to know "still holding" or "long enough": pass the dwell in two steps, not tenths
        const dwell = lit && eng.dwell >= DWELL_FULL_S ? DWELL_FULL_S : 0;
        setUi((u) => (u.settled === eng.stable > SETTLED_S && u.lit === lit && u.dwell === dwell && u.nearS === eng.nearSecs && u.penOnGaugeEye === penOn
          ? u : { settled: eng.stable > SETTLED_S, lit, dwell, nearS: eng.nearSecs, penOnGaugeEye: penOn }));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ───────────── swings
  act.current.onCue = () => play('lens-click', { pitch: 1.4, volume: 0.5 });
  act.current.onSwing = (sw) => {
    const all = [...eng.swings];
    setSwings(all);
    const good = sw.dwell >= DWELL_FULL_S;
    play(good ? 'flashlight' : 'tick', { pitch: good ? 1 : 0.8 });
    const fr = dom.current.field?.getBoundingClientRect();
    if (fr) fx.floatText(good ? t.swing(all.length) : t.tooShort, fr.left + eng.beam.x, fr.top + eng.beam.y - 40, { color: good ? '#2257f0' : '#fdab3d', size: 22 });
    say(good ? t.swingRecorded(all.length) : t.swingNotCounted(all.length, sw.dwell.toFixed(1)), good ? 'ok' : 'warn');
    if (good && sw.transit > 1.6) say(t.swingSlow, 'warn');
    if (good && goodSwings(all) === SWINGS_NEEDED) { play('success'); fx.burst(innerWidth / 2, innerHeight / 2, { kind: 'sparks', count: 20, color: '#2257f0' }); }
  };

  // ───────────── penlight pointer
  const toField = (ev: PointerEvent) => {
    const r = dom.current.field!.getBoundingClientRect();
    return { x: clamp(ev.clientX - r.left, 0, r.width), y: clamp(ev.clientY - r.top, 0, r.height) };
  };
  const onDown = (ev: PointerEvent) => {
    if (live.current.tutorial || live.current.near || live.current.phase !== 'exam') return;
    (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
    eng.dragging = true;
    const p = toField(ev);
    eng.aimAt(p.x, p.y);
    if (live.current.room === 'dim') play('flashlight', { volume: 0.5 });
  };
  const onMove = (ev: PointerEvent) => {
    if (!eng.dragging) return;
    const p = toField(ev);
    eng.aimAt(p.x, p.y);
  };
  const onUp = () => { eng.dragging = false; };

  // ───────────── actions
  const setNearMode = (on: boolean) => {
    // blocked in the room light: the button says why beside it (whyNeedDim)
    if (on && live.current.room === 'bright') { setAsked('near'); return; }
    play(on ? 'whoosh' : 'tick', { pitch: 1.2 });
    live.current.near = on;
    setNear(on);
  };
  const setRoomMode = (r: Room) => {
    if (r === live.current.room) return;
    play(r === 'bright' ? 'whoosh' : 'click');
    if (r === 'bright' && !reduced) fx.flash('#ffffff', 240);
    if (r === 'bright' && live.current.near) setNearMode(false);
    live.current.room = r;
    setRoom(r);
    // the gauge goes to the first eye that still has no size for this lighting
    const first = EYES.find((e) => !measuresRef.current[r === 'bright' ? 'light' : 'dark'][e]);
    if (first && first !== live.current.eye) pickEye(first);
  };
  const pickEye = (e: Eye) => { if (e !== live.current.eye) { play('lens-click', { volume: 0.5 }); live.current.eye = e; setEye(e); } };
  const setG = (v: number) => {
    const L = live.current;
    if (v === L.gauge) return;
    L.gauge = v;
    setGauge(v);
    if (eng.t - gaugeAt.current > 0.04) { gaugeAt.current = eng.t; play('dial', { pitch: 0.85 + v / 14, volume: 0.6 }); }
  };
  const swingOver = () => {
    const L = live.current;
    if (L.tutorial) return;
    if (L.near || L.room !== 'dim') { setAsked('swing'); return; }
    eng.swingOver();
  };
  const aim = (e: Eye) => { const L = live.current; if (L.room === 'dim' && !L.near) eng.aimEye(e); };

  /** Which condition a reading taken now would count for, or null if it cannot be taken. */
  const canMeasure = (): Cond | null => {
    const L = live.current;
    if (L.near) return null;
    if (L.room === 'bright') return 'light';
    return eng.curEye === L.eye || eng.cov[L.eye] > PEN_ON_EYE ? null : 'dark';
  };

  const measuresRef = useRef(measures);
  measuresRef.current = measures;
  const recordSize = () => {
    const L = live.current;
    if (L.phase !== 'exam' || L.tutorial) return;
    const cond = canMeasure();
    if (!cond) return; // the pinned action has said why; this is only the key path
    const mm = L.gauge;
    const err = mm - trueSize(f, L.eye, cond);
    const settled = eng.stable > SETTLED_S;
    const next: Measures = { ...measuresRef.current, [cond]: { ...measuresRef.current[cond], [L.eye]: { mm, settled } } };
    measuresRef.current = next;
    setMeasures(next);
    play('lens-click');
    const fr = rootRef.current?.getBoundingClientRect();
    if (Math.abs(err) <= GOOD_SIZE_MM && settled) {
      play('success', { volume: 0.7 });
      if (fr) fx.burst(fr.left + fr.width / 2, fr.top + fr.height * 0.4, { kind: 'stars', count: 14, color: '#2257f0' });
      say(fixL(t.spotOn(L.eye, t.cond[cond], mm.toFixed(1))), 'ok');
    } else if (!settled) say(fixL(t.stillMoving(L.eye, t.cond[cond], mm.toFixed(1))), 'warn');
    else if (Math.abs(err) > FAR_SIZE_MM) say(fixL(t.looksOff(L.eye, t.cond[cond], mm.toFixed(1), err > 0)), 'warn');
    else say(fixL(t.sizeRecorded(L.eye, t.cond[cond], mm.toFixed(1))), 'ok');
    const other: Eye = L.eye === 'OD' ? 'OS' : 'OD';
    if (!next[cond][other]) pickEye(other);
  };

  /** The Record size key: press the pinned action when there is one (a blocked one then explains itself), else measure again. */
  const pressRecordSize = () => {
    const b = rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]');
    if (b) b.click();
    else recordSize();
  };

  const onKey = useMemo(() => keyHandler({
    active: () => !live.current.tutorial && live.current.phase === 'exam',
    aim, swing: swingOver, record: pressRecordSize,
    toggleRoom: () => setRoomMode(live.current.room === 'bright' ? 'dim' : 'bright'),
    toggleNear: () => setNearMode(!live.current.near),
    gaugeBy: (d) => setG(clamp(live.current.gauge + d * G_STEP, 2, 9)),
    otherEye: () => pickEye(live.current.eye === 'OD' ? 'OS' : 'OD'),
  }), []);
  useEffect(() => { rootRef.current?.focus({ preventScroll: true }); }, []);

  // ───────────── the step model: the one source of the next-step line, the checklist, the reasons and the Record gate
  const stepState = { room, near, lit: ui.lit, dwell: ui.dwell, nearS: ui.nearS, measures, swings, call };
  const guide = buildGuide({ steps: buildSteps(stepState, ctx.locale) });
  const lightDone = guide.steps.find((s) => s.id === 'light')!.done;
  const darkDone = guide.steps.find((s) => s.id === 'dark')!.done;

  // ───────────── the pinned step action: Record size (until both sets of sizes exist)
  const cur = guide.current?.id;
  const sizingStep = cur === 'light' || cur === 'dark' ? cur : room === 'bright' ? 'light' : 'dark';
  const penOnEye = room === 'dim' && !near && ui.penOnGaugeEye;
  const action: GuideAction | null = lightDone && darkDone ? null : {
    label: t.recordSizeFor(eye), icon: 'check', step: sizingStep, onPress: recordSize,
    blocked: near ? t.removeNear : penOnEye ? t.moveAway : null,
  };

  // ───────────── record, then the review
  const techNow = (): Tech => ({ measures, swings, nearSeconds: eng.nearSecs, call, timeMs: Math.round(eng.active * 1000) });
  const challenge = useMemo(() => (ctx.mode === 'practice' && phase === 'debrief' ? makeChallenge(f, rng.fork('quiz'), ctx.locale) : null), [phase]);
  const resultOf = (r: { a: Assessment; tech: Tech }, quiz: boolean | null): MiniGameResult => {
    const accuracy = quiz === null ? r.a.accuracy : r.a.accuracy * 0.75 + (quiz ? 0.25 : 0);
    return {
      testId: 'pupils', accuracy: clamp(accuracy, 0, 1), timeMs: r.tech.timeMs, findings: reportFor(f, ctx.locale),
      perfect: r.a.perfect && (quiz === null || quiz),
    };
  };
  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". Works with nothing done. */
  const record = () => {
    if (busy) return;
    const tech = techNow();
    const a = assess(f, tech);
    const r = { a, tech };
    setRec(r);
    play('stamp');
    play(a.accuracy > 0.65 ? 'success' : 'select');
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record(resultOf(r, null));
    live.current.phase = 'debrief';
    setPhase('debrief');
  };
  /** The review's one Done. In practice the recognition quiz may still amend the score. */
  const finish = (quizCorrect: boolean | null) => {
    if (rec) chart.finish(resultOf(rec, quizCorrect));
  };

  // ───────────── view
  const { eyeW, eyeH, stack } = layout;
  const dimNeeded = room === 'bright';
  const swingWhy = dimNeeded ? t.whyNeedDim : near ? t.whyNearIn : null;
  const nearWhy = dimNeeded && !near;
  const whyText = swingWhy ?? (nearWhy ? t.whyNeedDim : null);
  const calledSide = call.side;
  const gradeOff = calledSide !== 'OD' && calledSide !== 'OS';
  // A blocked control of a later step looks quietly unavailable and keeps its reason for screen readers (aria-describedby);
  // the amber reason shows only beside the control of the current step, or when the player presses the blocked control.
  const showSwingWhy = !!swingWhy && (cur === 'swing' || asked === 'swing');
  const showNearWhy = nearWhy && (cur === 'near' || asked === 'near');
  const whyShown = showSwingWhy || showNearWhy;
  const gradeWhy = calledSide === 'none' ? t.whyGradeNone : t.whyGradeSide;
  const gradeWhyShown = gradeOff && (cur === 'call' || asked === 'grade');
  // the question is over once the control is free again, or when the exam moves on to another step
  useEffect(() => {
    setAsked((a) => (a === 'swing' && !swingWhy) || (a === 'near' && !nearWhy) || (a === 'grade' && !gradeOff) ? null : a);
  }, [!!swingWhy, nearWhy, gradeOff]);
  useEffect(() => { setAsked(null); }, [cur]);

  const view = (
    <section class="pu-view" aria-label={t.title}>
      <div class="pu-fieldwrap" ref={wrapRef}>
        <div
          dir="ltr"
          class={`pu-field${stack ? ' is-stack' : ''}${room === 'bright' ? ' is-bright' : ''}`}
          ref={(el) => { dom.current.field = el; }}
          onPointerDown={onDown as never}
          onPointerMove={onMove as never}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <div class="pu-eyes" style={{ gap: `${GAP}px`, flexDirection: stack ? 'column' : 'row' }}>
            {EYES.map((e) => (
              <div key={e} class={`pu-eye${ui.lit === e ? ' is-lit' : ''}${eye === e ? ' is-active' : ''}`} ref={(el) => { dom.current.eyes[e] = el; }} style={{ width: `${eyeW}px`, height: `${eyeH}px` }}>
                <EyeCanvas state={reduced ? { ...eyeStates[e] } : eyeStates[e]} width={eyeW} height={eyeH} reducedMotion={reduced} blink={!reduced} label={t.eyeName(e)} />
                <svg class="pu-eye__ov" viewBox={`0 0 ${eyeW} ${eyeH}`} aria-hidden="true">
                  <path ref={(el) => { dom.current.gaugePaths[e] = el; }} class="pu-gpath" d="" />
                </svg>
                <button type="button" class="pu-eye__tag" onClick={(ev) => { ev.stopPropagation(); pickEye(e); }} onPointerDown={(ev) => ev.stopPropagation()} aria-pressed={eye === e} aria-label={t.selectEye(e)}>
                  <i style={{ background: EYE_COLOR[e] }} />{e}<small>{t.eyeSide(e)}</small>
                </button>
              </div>
            ))}
          </div>
          <div class={`pu-nearpin${near ? ' is-on' : ''}`} aria-hidden="true"><b>{t.near}</b><i>{ctx.locale === 'he' ? '33 ס״מ' : '33 cm'}</i></div>
          <div class="pu-spot" ref={(el) => { dom.current.spot = el; }} style={{ ['--r' as never]: `${Math.round(eyeW * 0.2)}px` }} aria-hidden="true" />
          <svg class="pu-ring" ref={(el) => { dom.current.ringBox = el; }} width="84" height="84" viewBox="-42 -42 84 84" aria-hidden="true">
            <circle r="36" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="3" />
            <circle ref={(el) => { dom.current.ring = el; }} r="36" fill="none" stroke-width="3.5" stroke-linecap="round" pathLength={100} stroke-dasharray="100" style={{ strokeDashoffset: '100', transform: 'rotate(-90deg)' }} />
          </svg>
          <div class="pu-pen" ref={(el) => { dom.current.pen = el; }} aria-hidden="true"><i /></div>
        </div>
      </div>
      <div class="pu-viewbar" dir="ltr">
        <div class="pu-seg" role="group" aria-label={t.roomLighting}>
          {(['bright', 'dim'] as Room[]).map((r) => (
            <button key={r} type="button" class={`pu-seg__b${room === r ? ' is-on' : ''}`} aria-pressed={room === r} onClick={() => setRoomMode(r)}>{r === 'bright' ? t.lightsOn : t.dimRoom}</button>
          ))}
        </div>
        <div class="pu-actions-row">
          <Button variant="glass" size="sm" icon="arrow-right" sfx={false} aria-disabled={swingWhy ? 'true' : undefined} aria-describedby={swingWhy ? 'pu-why' : undefined}
            onClick={swingOver} {...guideTarget('swing')}>{t.swingLight} <Kbd>Space</Kbd></Button>
          <Button variant={near ? 'primary' : 'glass'} size="sm" icon="eye" sfx={false} aria-pressed={near} aria-disabled={nearWhy ? 'true' : undefined} aria-describedby={nearWhy ? 'pu-why' : undefined}
            onClick={() => setNearMode(!near)} {...guideTarget('near')}>{near ? t.removeNearBtn : t.nearBtn} <Kbd>N</Kbd></Button>
        </div>
      </div>
      <div class="pu-say" aria-live="polite">
        {whyShown && whyText ? <div><GuideWhy id="pu-why">{whyText}</GuideWhy></div>
          : feedback ? <p key={feedback.k} class={`pu-say__t is-${feedback.tone}`}>{feedback.text}</p> : null}
      </div>
      {/* out of the live region and out of sight until it matters; the blocked buttons still point at it */}
      {!whyShown && whyText && <div class="pu-quiet"><GuideWhy id="pu-why">{whyText}</GuideWhy></div>}
      <div class="pu-tracebox">
        <canvas ref={(el) => { dom.current.trace = el; }} class="pu-trace" width={360} height={96} role="img" aria-label={t.traceLabel} />
        <span class="pu-legend" dir="ltr" aria-hidden="true"><i style={{ background: EYE_COLOR.OD }} />OD <i style={{ background: EYE_COLOR.OS }} />OS</span>
      </div>
    </section>
  );

  // the sizes recorded so far (a readout beside the pinned actions; the shell hides it on phones)
  const sized = (['light', 'dark'] as Cond[]).filter((c) => EYES.some((e) => measures[c][e]));
  const status = sized.length ? (
    <div class="pu-status" dir="ltr">
      {sized.map((c) => (
        <span key={c} class="pu-status__c">
          <b>{t.condCap[c]}</b>
          <span class="pu-num"><bdi>{EYES.filter((e) => measures[c][e]).map((e) => `${e} ${measures[c][e]!.mm.toFixed(1)}`).join(' · ')}</bdi></span>
        </span>
      ))}
    </div>
  ) : undefined;

  return (
    <LocaleContext.Provider value={ctx.locale}>
      <GuideShell
        ctx={ctx} class={`pu-root${stack ? ' is-compact' : ''}`} rootRef={rootRef} onKeyDown={onKey}
        title={t.title} icon="pupils"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial onClose={() => { howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
        action={action} onRecord={record}
        status={status} view={view} controlsLabel={t.controls} busy={phase !== 'exam'}
        overlay={phase === 'debrief' && rec ? <Debrief teach={explain(f, ctx.locale)} assessment={rec.a} tech={rec.tech} truthCall={truthCall(f)} challenge={challenge} onFinish={finish} /> : null}
      >
        <section class="pu-panel" aria-label={t.gaugePanel} {...guideTarget('light', 'dark')} data-room={room} data-lit={ui.lit ?? ''}>
          <div class="pu-panel__h"><span class="pu-eyebrow">{t.gaugePanel}</span>
            <div class="pu-seg pu-seg--sm" dir="ltr" role="group" aria-label={t.eyeMeasured}>
              {EYES.map((e) => <button key={e} type="button" class={`pu-seg__b${eye === e ? ' is-on' : ''}`} aria-pressed={eye === e} onClick={() => pickEye(e)}>{e}</button>)}
            </div>
          </div>
          <Gauge value={gauge} onChange={setG} label={t.gaugeLabel(eye)} valueText={t.millimetres} />
          <div class="pu-readrow">
            <div class="pu-lcd"><b class="pu-num">{gauge.toFixed(1)}</b><small>mm</small></div>
            <div class={`pu-settle${ui.settled ? ' is-ok' : ''}`}><i />{ui.settled ? t.settled : t.moving}</div>
          </div>
          <table class="pu-meas" dir="ltr" aria-label={t.recordedSizes}>
            <thead><tr><th /><th>OD</th><th>OS</th></tr></thead>
            <tbody>
              {(['light', 'dark'] as Cond[]).map((c) => (
                <tr key={c}><th>{t.condCap[c]}</th>
                  {EYES.map((e) => <td key={e} class="pu-num">{measures[c][e] ? `${measures[c][e]!.mm.toFixed(1)}` : '·'}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </section>

        <section class="pu-panel" aria-label={t.yourCall}>
          <div class="pu-panel__h"><span class="pu-eyebrow">{t.yourCall}</span></div>
          <p class="pu-note">{t.callQ}</p>
          <div class="pu-panel" {...guideTarget('call')}>
            <div class="pu-seg pu-seg--wide" role="radiogroup" dir="ltr" aria-label={t.rapdSide}>
              {([['none', t.noRapd], ['OD', 'OD'], ['OS', 'OS']] as const).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={calledSide === v} class={`pu-seg__b${calledSide === v ? ' is-on' : ''}`}
                  onClick={() => { play('lens-click', { volume: 0.5 }); setCall({ side: v, grade: v === 'none' ? null : call.grade }); }}>{label}</button>
              ))}
            </div>
            <div class={`pu-grades${gradeOff ? ' is-off' : ''}`} role="radiogroup" dir="ltr" aria-label={t.rapdGrade}>
              {([1, 2, 3, 4] as const).map((g) => (
                <button key={g} type="button" role="radio" aria-checked={call.grade === g} aria-disabled={gradeOff ? 'true' : undefined} aria-describedby={gradeOff ? 'pu-why-grade' : undefined}
                  class={`pu-seg__b${call.grade === g ? ' is-on' : ''}`}
                  onClick={() => { if (gradeOff) { setAsked('grade'); return; } play('tick', { pitch: 0.8 + g * 0.1 }); setCall({ ...call, grade: g }); }}><bdi dir="ltr">{g}+</bdi></button>
              ))}
            </div>
            {/* wrapped: on a phone the shell lays its own reason out as a flex item of the action bar, which must not reach this one */}
            {gradeOff && <div class={gradeWhyShown ? 'pu-why' : 'pu-quiet'}><GuideWhy id="pu-why-grade">{gradeWhy}</GuideWhy></div>}
          </div>
          <p class="pu-note pu-note--dim">{fixL(t.gradeNote)}</p>
        </section>
      </GuideShell>
    </LocaleContext.Provider>
  );
}
