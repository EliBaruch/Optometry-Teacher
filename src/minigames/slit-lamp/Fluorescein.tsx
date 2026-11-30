import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { EYES, hashString, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult, type StainPattern } from '@core';
import {
  Button, GuideShell, GuideWhy, buildGuide, guideDir, guideTarget, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput,
} from '@ui-kit';
import { eyeStateFromFindings, stainGeometry } from '@render';
import { BLINK_SECONDS, freshEye, observedPatternCredit, PATTERNS, scoreFluo, stainObserved, tbutCredit, tbutTolerance, VIEW_SECONDS, type FluoEye, type FluoScore } from './fluo-model';
import { createFluoPainter, type FluoPainter } from './fluo-paint';
import { makeFluoChallenge } from './fluo-practice';
import { clampPan, viewScale, type Pan } from './geo';
import { MAGS, type Mag } from './model';
import { Challenge, Debrief, Tutorial, type DebriefItem, type TutStep } from './Overlays';
import { fluoReportFor, stainText, tbutOf, TBUT_NORMAL } from './report';
import { iso, slT, type SlStrings } from './strings';

const TUT_KEY = 'lumen.fluorescein.tutorial.v1';
const TUT_KEYS = [['D', 'B'], ['C', 'Y'], ['T']];
const MAX_READS = 3;
/** Longest frame gap (s) counted as time spent looking. */
const LOOK_DT_MAX = 0.25;

interface Toast { text: string; tone: 'good' | 'warn' | 'bad' | 'info'; key: number }
interface Timer { running: boolean; t0: number }

/**
 * The fluorescein steps of one eye, from the test's own state. Every scored part is a step: the
 * technique (dye, blink, view under cobalt + barrier), the pattern and the tear break-up time.
 * `lit`: cobalt and barrier are on now; `timing`: a reading is running on this eye.
 */
export function fluoSteps(t: SlStrings, e: Eye, fe: FluoEye, lit: boolean, timing: boolean, locale: 'en' | 'he'): GuideStepInput[] {
  const mean = fe.tbut.length ? fe.tbut.reduce((a, b) => a + b, 0) / fe.tbut.length : null;
  return [
    { id: `${e}:dye`, eye: e, label: t.fStDye, detail: t.fDtDye, done: fe.dyed },
    { id: `${e}:blink`, eye: e, label: t.fStBlink, detail: t.fDtBlink, done: fe.blinked },
    { id: `${e}:light`, eye: e, label: t.fStLight, detail: lit ? t.fDtLook : t.fDtLight, done: fe.viewed >= VIEW_SECONDS },
    { id: `${e}:pattern`, eye: e, label: t.fStPattern, detail: t.fDtPattern, done: !!fe.pattern, value: fe.pattern ? stainText(fe.pattern, locale).short : undefined },
    {
      id: `${e}:tbut`, eye: e, label: t.fStTbut, detail: timing ? t.fDtTbutRun : t.fDtTbut, done: fe.tbut.length > 0,
      value: mean === null ? undefined : `${iso(locale, `${mean.toFixed(1)} ${t.secUnit}`)}`,
    },
  ];
}

function Glyph({ p, seed }: { p: StainPattern; seed: number }) {
  const g = stainGeometry(p, seed);
  const k = 7.4;
  const pt = (x: number, y: number) => `${(x * k).toFixed(1)},${(y * k).toFixed(1)}`;
  return (
    <svg viewBox="-46 -46 92 92" class="sl-glyphsvg" aria-hidden="true">
      <circle r={42} class="sl-glyphsvg__c" />
      {p === 'none' && <circle r={18} class="sl-glyphsvg__faint" />}
      {g.blobs.map((b, i) => <polygon key={`b${i}`} points={b.pts.map(([x, y]) => pt(x, y)).join(' ')} class="sl-glyphsvg__fill" />)}
      {g.lines.map((l, i) => <polyline key={`l${i}`} points={l.pts.map(([x, y]) => pt(x, y)).join(' ')} class="sl-glyphsvg__line" style={{ strokeWidth: Math.max(2, l.width * k * 1.3) }} />)}
      {p === 'dendritic' && g.lines.map((l, i) => { const e = l.pts[l.pts.length - 1]!; return <circle key={`e${i}`} cx={e[0] * k} cy={e[1] * k} r={3.2} class="sl-glyphsvg__fill" />; })}
      {g.dots.map((d, i) => <circle key={`d${i}`} cx={d.x * k} cy={d.y * k} r={Math.max(1.6, d.r * k * 1.4)} class="sl-glyphsvg__fill" />)}
    </svg>
  );
}

export function Fluorescein({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const f = ctx.findings;
  const locale = ctx.locale;
  const t = slT(locale);
  const dir = guideDir(locale);
  const tut: TutStep[] = t.fTut.map((st, i) => ({ ...st, keys: TUT_KEYS[i] }));
  const secs = (n: number, d = 1) => `${n.toFixed(d)} ${t.secUnit}`;
  const practice = ctx.mode === 'practice';
  const reduced = ctx.reducedMotion || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const world = useMemo(() => {
    const iris = ctx.patient.avatar.irisColor;
    const mk = (eye: Eye) => {
      const seed = (hashString(`${ctx.patient.name}|${eye}`) % 9000) + 100;
      return { seed, base: eyeStateFromFindings(f, eye, { irisColor: iris, irisSeed: seed, lighting: 'room' }) };
    };
    return { OD: mk('OD'), OS: mk('OS') };
  }, []);
  const questions = useMemo(() => (practice ? makeFluoChallenge(f, ctx.rng.fork('fluo-challenge'), locale) : []), []);

  const howTo = useHowTo(ctx, TUT_KEY);
  const chart = useRecordOnce(ctx, done);

  const S = useRef({
    eye: 'OD' as Eye,
    mag: 16 as Mag,
    pan: { x: 0, y: 1.2 } as Pan,
    eyes: { OD: freshEye(), OS: freshEye() } as Record<Eye, FluoEye>,
    dyeAt: { OD: -1, OS: -1 } as Record<Eye, number>,
    blinkAt: { OD: -1, OS: -1 } as Record<Eye, number>,
    spreadAt: { OD: -1, OS: -1 } as Record<Eye, number>,
    timer: { OD: { running: false, t0: 0 }, OS: { running: false, t0: 0 } } as Record<Eye, Timer>,
    cobalt: false,
    barrier: false,
    d: 480,
    t0: performance.now(),
    busy: false,
    last: { OD: 0, OS: 0 } as Record<Eye, number>,
  });
  const [eye, setEyeState] = useState<Eye>('OD');
  const [eyes, setEyes] = useState(S.current.eyes);
  const [mag, setMagState] = useState<Mag>(16);
  const [cobalt, setCobaltState] = useState(false);
  const [barrier, setBarrierState] = useState(false);
  const [clock, setClock] = useState(0);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [phase, setPhase] = useState<'exam' | 'challenge' | 'debrief'>('exam');
  const [right, setRight] = useState<boolean[]>([]);
  const [final, setFinal] = useState<{ score: FluoScore; eyes: Record<Eye, FluoEye>; timeMs: number } | null>(null);
  const [dim, setDim] = useState({ d: 480 });
  const [stripOff, setStripOff] = useState<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef(0);
  const timers = useRef<number[]>([]);
  const busy = howTo.open || phase !== 'exam';
  S.current.busy = busy;
  const lastSfx = useRef(0);
  /** Test time: from opening to Record, less the time the how-to was on screen. */
  const elapsed = () => Math.max(0, performance.now() - S.current.t0 - howTo.heldMs());

  const sfx = (id: Parameters<typeof ctx.audio.play>[0], pitch = 1, volume = 0.5) => {
    const now = performance.now();
    if ((id === 'tick' || id === 'dial') && now - lastSfx.current < 60) return;
    lastSfx.current = now;
    ctx.audio.play(id, { pitch, volume });
  };
  /** Feedback on what just happened, on the eyepiece (never what to do next: that is the step line). */
  const say = (text: string, tone: Toast['tone'] = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ text, tone, key: performance.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  };
  const later = (ms: number, fn: () => void) => {
    const id = window.setTimeout(() => { timers.current = timers.current.filter((x) => x !== id); fn(); }, ms);
    timers.current.push(id);
  };
  const sync = () => setEyes({ OD: { ...S.current.eyes.OD }, OS: { ...S.current.eyes.OS } });
  const cur = () => S.current.eyes[S.current.eye];

  // ── actions
  const instil = () => {
    const s = S.current;
    if (s.busy) return;
    if (s.dyeAt[s.eye] >= 0) { say(t.oneDrop, 'info'); return; }
    const now = performance.now();
    s.dyeAt[s.eye] = now;
    cur().dyed = true;
    sync();
    sfx('whoosh', 1.1, 0.5);
    later(reduced ? 0 : 1100, () => { sfx('pop', 1.3, 0.6); const r = canvasRef.current?.getBoundingClientRect(); if (r) ctx.fx.burst(r.left + r.width * 0.55, r.top + r.height * 0.78, { kind: 'sparks', count: 14, color: '#ffe066' }); });
    say(t.instilled, 'good');
  };
  const doBlink = () => {
    const s = S.current;
    if (s.busy) return;
    if (s.dyeAt[s.eye] < 0) { sfx('error', 1, 0.3); return; } // the reason is written beside the button
    const tNow = performance.now();
    s.blinkAt[s.eye] = tNow;
    if (s.timer[s.eye].running) setRunning(false);
    s.timer[s.eye] = { running: false, t0: 0 };
    if (s.spreadAt[s.eye] < 0) {
      s.spreadAt[s.eye] = tNow;
      cur().blinked = true;
      sync();
      sfx('sparkle', 1, 0.4);
      say(t.spread, 'good');
    } else sfx('tick', 0.9, 0.3);
  };
  const setCobalt = (v: boolean) => {
    if (S.current.busy) return;
    S.current.cobalt = v; setCobaltState(v); sfx('lens-click', v ? 1.1 : 0.8);
    if (v && S.current.dyeAt[S.current.eye] < 0) say(t.cobaltNoDye, 'info');
  };
  const setBarrier = (v: boolean) => { if (S.current.busy) return; S.current.barrier = v; setBarrierState(v); sfx('lens-click', v ? 1.3 : 0.9); };
  const setMag = (m: Mag) => { if (S.current.busy) return; S.current.mag = m; setMagState(m); sfx('lens-click', 1 + MAGS.indexOf(m) * 0.1); };
  const switchEye = (e: Eye) => {
    if (e === S.current.eye || S.current.busy) return;
    S.current.eye = e;
    S.current.pan = { x: 0, y: 1.2 };
    setEyeState(e);
    setRunning(S.current.timer[e].running);
    sfx('lens-click', 0.7);
  };
  const pickPattern = (p: StainPattern) => {
    if (S.current.busy) return;
    // a stain can only be named once it has been seen: dye in, blinked, viewed under cobalt + barrier (the reason is beside the grid)
    if (!stainObserved(cur())) { sfx('error', 1, 0.4); return; }
    cur().pattern = p;
    sync();
    sfx('select', 1.1, 0.5);
  };
  const ready = () => { const s = S.current; return s.dyeAt[s.eye] >= 0 && s.spreadAt[s.eye] >= 0 && s.cobalt && s.barrier; };
  const startTimer = () => {
    const s = S.current;
    if (s.busy || s.timer[s.eye].running || !ready() || cur().tbut.length >= MAX_READS) return;
    const tNow = performance.now();
    s.blinkAt[s.eye] = tNow;
    s.timer[s.eye] = { running: true, t0: tNow + BLINK_SECONDS * 1000 };
    setRunning(true);
    sfx('countdown', 1.2, 0.4);
  };
  const stopTimer = () => {
    const s = S.current;
    const tm = s.timer[s.eye];
    if (!tm.running) return;
    const el = Math.max(0, (performance.now() - tm.t0) / 1000);
    s.timer[s.eye] = { running: false, t0: tm.t0 };
    setRunning(false);
    cur().tbut = [...cur().tbut, Math.round(el * 10) / 10];
    s.last[s.eye] = el;
    sync();
    sfx('stamp', 1.1, 0.5);
    say(t.recorded(el.toFixed(1)), 'good');
    const stoppedEye = s.eye;
    later(reduced ? 0 : 700, () => { S.current.blinkAt[stoppedEye] = performance.now(); });
  };

  // ── layout
  useEffect(() => {
    const el = stageRef.current!;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const d = Math.max(150, Math.floor(Math.min(r.width - 8, r.height - 8)));
      S.current.d = d;
      setDim({ d });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── loop
  useEffect(() => {
    const canvas = canvasRef.current!;
    const painter: FluoPainter = createFluoPainter(canvas);
    let raf = 0;
    let last = performance.now();
    let lastClock = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      // Time spent looking counts in real time, so a slow device examines as fast as a quick one;
      // the cap only keeps a pause (a hidden tab) from counting.
      const seen = Math.max(0, Math.min(LOOK_DT_MAX, (now - last) / 1000));
      last = now;
      const s = S.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(s.d * dpr)) { canvas.width = Math.round(s.d * dpr); canvas.height = Math.round(s.d * dpr); }
      const e = s.eye;
      const tm = s.timer[e];
      const truth = tbutOf(f.anterior[e]);
      // view time under cobalt + barrier with dye spread
      if (!s.busy && s.cobalt && s.barrier && s.spreadAt[e] >= 0 && now - s.spreadAt[e] > 1600) {
        const fe = s.eyes[e];
        if (fe.viewed < VIEW_SECONDS + 1) { fe.viewed += seen; if (fe.viewed >= VIEW_SECONDS && fe.viewed - seen < VIEW_SECONDS) { setEyes({ OD: { ...s.eyes.OD }, OS: { ...s.eyes.OS } }); sfx('sparkle', 1.2, 0.35); say(t.glows, 'good'); } }
      }
      let elapsedS = 0;
      if (tm.t0 > 0) elapsedS = Math.max(0, (now - tm.t0) / 1000);
      if (tm.running && elapsedS > truth + 9) {
        // the patient could not hold any longer
        stopTimerFrom(elapsedS);
      }
      if (now - lastClock > 90) { lastClock = now; setClock(tm.running ? elapsedS : 0); }
      const breakAge = tm.t0 > 0 && elapsedS >= truth && s.blinkAt[e] <= tm.t0 ? elapsedS - truth : -1;
      painter.paint({
        base: world[e].base, stain: f.anterior[e].fluorescein, d: s.d, mag: s.mag, pan: s.pan, now, dyeAt: s.dyeAt[e], blinkAt: s.blinkAt[e],
        spreadAt: s.spreadAt[e], cobalt: s.cobalt, barrier: s.barrier, breakAge, seed: world[e].seed, reduced, hasTimer: tm.running,
      });
    };
    const stopTimerFrom = (el: number) => {
      const s = S.current;
      const e = s.eye;
      s.timer[e] = { running: false, t0: s.timer[e].t0 };
      setRunning(false);
      s.eyes[e].tbut = [...s.eyes[e].tbut, Math.round(el * 10) / 10];
      setEyes({ OD: { ...s.eyes.OD }, OS: { ...s.eyes.OS } });
      say(t.forcedBlink, 'warn');
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); painter.dispose(); };
  }, []);

  /** T / Space: Stop while timing; otherwise press the pinned timing action, so a blocked one explains itself. */
  const timeKey = () => {
    if (S.current.timer[S.current.eye].running) { stopTimer(); return; }
    const root = rootRef.current;
    if (timeAction) root?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click();
    else if (secondary) root?.querySelector<HTMLButtonElement>('.lm-guide__secondary')?.click();
  };
  // ── keyboard (keydown comes through the shell, which keeps "?" for the how-to and Escape for its overlays)
  const onKey = (e: KeyboardEvent) => {
    if (S.current.busy || e.ctrlKey || e.metaKey || e.altKey) return;
    const tgt = e.target as HTMLElement;
    if (tgt?.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'd') instil();
    else if (k === 'b') doBlink();
    else if (k === 'c') setCobalt(!S.current.cobalt);
    else if (k === 'y') setBarrier(!S.current.barrier);
    else if (k === 'e') switchEye(S.current.eye === 'OD' ? 'OS' : 'OD');
    else if (k === 'm') setMag(MAGS[(MAGS.indexOf(S.current.mag) + 1) % 3]!);
    else if (k === 't' || k === ' ') { e.preventDefault(); timeKey(); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      const st = 0.9;
      S.current.pan = clampPan({ x: S.current.pan.x + (k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0), y: S.current.pan.y + (k === 'ArrowUp' ? -st : k === 'ArrowDown' ? st : 0) });
      e.preventDefault();
    }
  };
  useEffect(() => () => { clearTimeout(toastTimer.current); timers.current.forEach(clearTimeout); }, []);
  useEffect(() => { if (!howTo.open) rootRef.current?.focus({ preventScroll: true }); }, [howTo.open]);

  // ── drag the strip onto the eye
  const dragStrip = useRef<{ x: number; y: number } | null>(null);
  const onStripDown = (e: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
    if (busy) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStrip.current = { x: e.clientX, y: e.clientY };
    setStripOff({ x: 0, y: 0 });
  };
  const onStripMove = (e: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
    const d = dragStrip.current;
    if (d) setStripOff({ x: e.clientX - d.x, y: e.clientY - d.y });
  };
  const onStripUp = (e: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
    const d = dragStrip.current;
    dragStrip.current = null;
    setStripOff(null);
    if (!d) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    const r = canvasRef.current!.getBoundingClientRect();
    const onEye = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < r.width / 2;
    if (moved < 6 || onEye) instil();
  };

  // ── pan the view by dragging
  const drag = useRef<{ x: number; y: number; pan: Pan } | null>(null);

  // ── the step model
  const fe = eyes[eye];
  const lit = cobalt && barrier;
  const steps = EYES.flatMap((e) => fluoSteps(t, e, eyes[e], lit, e === eye && running, locale));
  const guide = buildGuide({ steps, eye });
  const rawEl = running ? clock : 0;
  const lastRead = fe.tbut[fe.tbut.length - 1];
  const mean = fe.tbut.length ? fe.tbut.reduce((a, b) => a + b, 0) / fe.tbut.length : null;
  const observed = stainObserved(fe);

  // ── the pinned timing action: Stop while a reading runs; Start once the dye is in and blinked
  const timeAction: GuideAction | null = running
    ? { label: t.tbutStopAct, icon: 'pause', step: `${eye}:tbut`, onPress: stopTimer }
    : !fe.tbut.length && fe.blinked
      ? { label: t.tbutStartAct, icon: 'play', step: `${eye}:tbut`, needs: [`${eye}:dye`, `${eye}:blink`], blocked: lit ? null : t.whyTbutLight, onPress: startTimer }
      : null;
  const secondary: GuideAction | null = !running && fe.tbut.length > 0 && fe.tbut.length < MAX_READS
    ? { label: t.tbutAgainAct, icon: 'refresh', blocked: lit ? null : t.whyTbutLight, onPress: startTimer }
    : null;

  // ── recording
  const resultOf = (score: FluoScore, timeMs: number, quiz: boolean[] | null): MiniGameResult => {
    const withQuiz = practice && questions.length > 0 && quiz !== null;
    const accuracy = withQuiz ? score.accuracy * 0.65 + (quiz!.filter(Boolean).length / questions.length) * 0.35 : score.accuracy;
    return {
      testId: 'fluorescein',
      accuracy: Math.max(0, Math.min(1, accuracy)),
      timeMs: Math.round(timeMs),
      findings: fluoReportFor(f, locale),
      perfect: score.perfect && (!withQuiz || quiz!.every(Boolean)),
    };
  };
  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". */
  const record = () => {
    if (busy) return;
    const s = S.current;
    for (const e of EYES) if (s.timer[e].running) s.timer[e] = { running: false, t0: s.timer[e].t0 };
    setRunning(false);
    const snapshot = { OD: { ...s.eyes.OD }, OS: { ...s.eyes.OS } };
    const timeMs = elapsed();
    const score = scoreFluo(f, snapshot);
    setFinal({ score, eyes: snapshot, timeMs });
    sfx('stamp', 1, 0.6);
    chart.record(resultOf(score, timeMs, null));
    setPhase(practice && questions.length ? 'challenge' : 'debrief');
  };
  const finish = () => { if (final) chart.finish(resultOf(final.score, final.timeMs, right)); };

  const debrief = useMemo<{ heading: string; items: DebriefItem[] }[] | null>(() => {
    if (phase !== 'debrief' || !final) return null;
    return EYES.map((e) => {
      const a = f.anterior[e];
      const fe2 = final.eyes[e];
      const pc = observedPatternCredit(a.fluorescein, fe2);
      const tb = tbutOf(a);
      const tc = tbutCredit(tb, fe2.tbut);
      const m = fe2.tbut.length ? fe2.tbut.reduce((x, y) => x + y, 0) / fe2.tbut.length : null;
      const tech: string[] = [];
      if (!fe2.dyed) tech.push(t.noDye);
      else if (!fe2.blinked) tech.push(t.noBlink);
      if (fe2.viewed < VIEW_SECONDS) tech.push(t.tooLittleView);
      const st = stainText(a.fluorescein, locale);
      const fix = (v: string) => iso(locale, v);
      return {
        heading: e === 'OD' ? t.rightEye : t.leftEye,
        items: [
          { label: st.label, status: pc >= 1 ? 'found' : pc > 0 ? 'partial' : 'missed', note: pc >= 1 ? fix(st.meaning) : fix(t.youChose(fe2.pattern ? stainText(fe2.pattern, locale).short : t.nothing, st.meaning)) },
          { label: fix(t.tbutLine(tb, tb < TBUT_NORMAL)), status: tc >= 1 ? 'found' : tc > 0 ? 'partial' : 'missed', note: m === null ? t.notTimed : fix(t.youMeasured(m.toFixed(1), tbutTolerance(tb).toFixed(1))) },
          { label: t.technique, status: tech.length ? 'partial' : 'found', note: tech.length ? tech.join('; ') : undefined },
        ] as DebriefItem[],
      };
    });
  }, [phase, final]);

  const whyBlink = `fl-why-blink-${eye}`;
  const whyPattern = `fl-why-pattern-${eye}`;

  const instrument = (
    <div class="sl-view">
      <div class="sl-stage" ref={stageRef}>
        <div class="sl-ocular" style={{ width: `${dim.d}px`, height: `${dim.d}px` }}>
          <canvas
            ref={canvasRef}
            class="sl-canvas sl-canvas--grab"
            style={{ width: `${dim.d}px`, height: `${dim.d}px` }}
            tabIndex={0}
            role="img"
            aria-label={t.microscopeAria}
            onPointerDown={(e) => { if (busy) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, pan: { ...S.current.pan } }; }}
            onPointerMove={(e) => { const d = drag.current; if (!d) return; const sc = viewScale(S.current.d, S.current.mag); S.current.pan = clampPan({ x: d.pan.x - (e.clientX - d.x) / sc, y: d.pan.y - (e.clientY - d.y) / sc }); }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            onWheel={(e) => { if (busy) return; e.preventDefault(); const i = MAGS.indexOf(S.current.mag) + (e.deltaY < 0 ? 1 : -1); if (i >= 0 && i < 3) setMag(MAGS[i]!); }}
          />
          <div class="sl-hud" dir="ltr">
            <bdi class="sl-num">{`${mag}×`}</bdi><i /><span>{cobalt ? t.cobaltHud : t.whiteHud}</span>{barrier && <><i /><span>{t.barrierHud}</span></>}
          </div>
          <span class="sl-ocular__eye" aria-hidden="true">{eye}</span>
          {(running || lastRead !== undefined) && (
            <div class={`sl-watch${running ? ' is-running' : ''}`} aria-live="off">
              <b>{(running ? rawEl : lastRead ?? 0).toFixed(1)}</b><small>{t.secUnit}</small>
            </div>
          )}
          {toast && <div class={`sl-toast sl-toast--${toast.tone}`} key={toast.key} role="status" dir={dir}>{toast.text}</div>}
        </div>
      </div>
      <div class="sl-side">
        <div class="sl-side__mag">
          <span class="sl-sec__t" dir={dir}>{t.magnification}</span>
          <div class="sl-seg sl-seg--sm sl-seg--vert" role="radiogroup" aria-label={t.magnification} dir="ltr">
            {[...MAGS].reverse().map((m) => <button key={m} type="button" role="radio" aria-checked={mag === m} class={`sl-seg__b${mag === m ? ' is-on' : ''}`} disabled={busy} onClick={() => setMag(m)}><bdi class="sl-num">{`${m}×`}</bdi></button>)}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <GuideShell
      ctx={ctx} class="sl-root sl-root--fluo" rootRef={rootRef} onKeyDown={onKey}
      title={t.fTitle} icon="fluorescein"
      guide={guide}
      howTo={howTo}
      tutorial={<Tutorial locale={locale} eyebrow={t.fTitle} steps={tut} cta={t.fCta} onClose={() => { howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
      eye={{ value: eye, onChange: switchEye }}
      action={timeAction}
      secondary={secondary}
      onRecord={record}
      view={instrument}
      controlsLabel={t.fControlsAria}
      busy={phase !== 'exam'}
      overlay={
        phase === 'challenge' ? <Challenge locale={locale} questions={questions} audio={ctx.audio as never} onFinish={(r) => { setRight(r); setPhase('debrief'); }} />
          : phase === 'debrief' && debrief && final ? (
            <Debrief
              locale={locale}
              title={t.fDebriefTitle}
              accuracy={resultOf(final.score, final.timeMs, practice && questions.length ? right : null).accuracy}
              perfect={final.score.perfect}
              groups={debrief}
              stats={[
                { label: t.patternsRight, value: `${EYES.filter((e) => observedPatternCredit(f.anterior[e].fluorescein, final.eyes[e]) >= 1).length}/2` },
                { label: t.tbutInRange, value: `${EYES.filter((e) => tbutCredit(tbutOf(f.anterior[e]), final.eyes[e].tbut) >= 1).length}/2` },
              ]}
              challenge={practice && questions.length ? { right: right.filter(Boolean).length, total: questions.length } : undefined}
              onDone={finish}
            />
          ) : null
      }
    >
      <section class="sl-sec">
        <h4 class="sl-sec__t">{t.stepDye} <em class={fe.dyed ? 'is-ok' : ''}>{fe.dyed ? (fe.blinked ? t.dyeSpread : t.dyeInstilled) : t.dyeNone}</em></h4>
        <div class="sl-dye">
          <button
            type="button"
            class={`sl-strip${stripOff ? ' is-drag' : ''}`}
            style={stripOff ? { transform: `translate(${stripOff.x}px, ${stripOff.y}px) rotate(-8deg)`, transition: 'none' } : undefined}
            onPointerDown={onStripDown} onPointerMove={onStripMove} onPointerUp={onStripUp} onPointerCancel={() => { dragStrip.current = null; setStripOff(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); instil(); } }}
            disabled={busy}
            aria-label={t.stripAria}
            {...guideTarget(`${eye}:dye`)}
          >
            <i class="sl-strip__paper" /><i class="sl-strip__tip" /><span>{t.dragToEye}</span>
          </button>
          <div class="sl-dye__blink" {...guideTarget(`${eye}:blink`)}>
            <Button variant="glass" size="sm" onClick={doBlink} disabled={busy} icon="refresh" aria-disabled={fe.dyed ? undefined : 'true'} aria-describedby={fe.dyed ? undefined : whyBlink}>{t.blink}</Button>
          </div>
        </div>
        {!fe.dyed && <GuideWhy id={whyBlink} class="sl-why">{t.whyBlink}</GuideWhy>}
      </section>

      <section class="sl-sec" {...guideTarget(`${eye}:light`)}>
        <h4 class="sl-sec__t">{t.stepLight}</h4>
        <div class="sl-toggles">
          <button type="button" role="switch" aria-checked={cobalt} class={`sl-sw${cobalt ? ' is-on' : ''}`} onClick={() => setCobalt(!cobalt)} disabled={busy}><i class="sl-swatch sl-swatch--cobalt" />{t.cobaltBtn}<kbd>C</kbd></button>
          <button type="button" role="switch" aria-checked={barrier} class={`sl-sw sl-sw--yellow${barrier ? ' is-on' : ''}`} onClick={() => setBarrier(!barrier)} disabled={busy}><i class="sl-swatch sl-swatch--yellow" />{t.barrierBtn}<kbd>Y</kbd></button>
        </div>
      </section>

      <section class="sl-sec" {...guideTarget(`${eye}:pattern`)}>
        <h4 class="sl-sec__t">{t.stepPattern} <em class={fe.pattern ? 'is-ok' : ''}>{fe.pattern ? stainText(fe.pattern, locale).short : t.choose}</em></h4>
        <div class="sl-patterns" role="radiogroup" aria-label={t.patternAria} aria-disabled={observed ? undefined : 'true'} aria-describedby={observed ? undefined : whyPattern}>
          {PATTERNS.map((p) => (
            <button key={p} type="button" role="radio" aria-checked={fe.pattern === p} class={`sl-pat${fe.pattern === p ? ' is-on' : ''}${observed ? '' : ' is-locked'}`} onClick={() => pickPattern(p)} disabled={busy} title={stainText(p, locale).label}>
              <Glyph p={p} seed={world[eye].seed} />
              <span>{stainText(p, locale).card}</span>
            </button>
          ))}
        </div>
        {!observed && <GuideWhy id={whyPattern} class="sl-why">{t.whyPattern}</GuideWhy>}
      </section>

      <section class="sl-sec" {...guideTarget(`${eye}:tbut`)}>
        <h4 class="sl-sec__t">{t.stepTbut}{mean !== null && <em class="is-ok">{t.mean(mean.toFixed(1))}</em>}</h4>
        <div class="sl-tbut">
          <div class={`sl-stopwatch${running ? ' is-running' : ''}`}><b>{(running ? rawEl : lastRead ?? 0).toFixed(1)}</b><small>{t.secUnit}</small></div>
          <div class="sl-reads" aria-label={t.readingsAria}>{[0, 1, 2].map((i) => <span key={i} class={fe.tbut[i] !== undefined ? 'is-on' : ''}>{fe.tbut[i] !== undefined ? secs(fe.tbut[i]!) : '—'}</span>)}</div>
        </div>
      </section>
    </GuideShell>
  );
}
