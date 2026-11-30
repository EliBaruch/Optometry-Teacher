import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, type Eye, type MiniGameContext, type MiniGameResult, type PatientFindings, type SfxId } from '@core';
import { GuideShell, Icon, Kbd, useHowTo, useRecordOnce, guideTarget, type GuideAction } from '@ui-kit';
import { FundusView, type FundusMark, type FundusViewport } from '@render';
import { LensDial } from './Dial';
import { Debrief, QuizCard, Review } from './Debrief';
import { ExamPanel } from './ExamSide';
import { DiscForm, VesselForm, VitreousForm } from './Forms';
import { MarkerLayer, ViewStore, type Marker } from './Markers';
import { Radial, type RadialChoice } from './Radial';
import { ReflexChoices, ReflexView } from './Reflex';
import { TUTORIAL_KEY, Tutorial } from './Tutorial';
import { buildChallenge } from './practice';
import { ophGuide } from './steps';
import { reportFor } from './report';
import { LocaleContext, useT } from './locale';
import { strs, fix } from './strings';
import {
  focusBlur, focusNeeded, matchTag, scoreEye, scoreExam, seedFor, tolerance, truthFor,
  type EyeScore, type EyeTruth, type EyeWork, type ReflexChoice, type Tag,
} from './model';

type Phase = 'reflex' | 'exam' | 'review';
type Mode = 'direct' | 'indirect';
type SheetId = 'disc' | 'vessels' | 'vitreous' | null;

const emptyWork = (): EyeWork => ({ reflex: null, disc: null, vessels: null, vitreous: null, tags: [], misfires: 0 });
const MEDIA: Record<string, { blur: number; bright: number }> = {
  normal: { blur: 0, bright: 1 }, dull: { blur: 0.8, bright: 0.9 }, asymmetric: { blur: 0.8, bright: 0.9 }, absent: { blur: 2.6, bright: 0.62 }, leukocoria: { blur: 3.2, bright: 0.7 },
};

export interface GameProps {
  ctx: MiniGameContext;
  finish: (r: MiniGameResult) => void;
}

export function Game({ ctx, finish }: GameProps) {
  const loc = ctx.locale ?? 'en';
  const tr = strs(loc);
  const f = (x: string) => fix(loc, x);
  const EYE_NAME = tr.eyeName;
  const t0 = useRef(performance.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const store = useRef(new ViewStore()).current;
  const lastPtr = useRef<{ x: number; y: number; t: number } | null>(null);
  const nextId = useRef(1);
  const recordTol = useRef(0.01);
  const [, setTick] = useState(0);
  const rerender = () => setTick((n) => n + 1);

  const truths = useMemo<Record<Eye, EyeTruth>>(
    () => ({ OD: truthFor(ctx.findings, 'OD', seedFor(ctx.patient.name, 'OD')), OS: truthFor(ctx.findings, 'OS', seedFor(ctx.patient.name, 'OS')) }),
    [],
  );
  const work = useRef<Record<Eye, EyeWork>>({ OD: emptyWork(), OS: emptyWork() });
  const discAt = useRef<Record<Eye, { x: number; y: number } | null>>({ OD: null, OS: null });
  const practice = ctx.mode === 'practice';
  const challenge = useMemo(() => (practice ? buildChallenge(ctx.findings, ctx.rng.fork('oph-challenge'), loc) : null), []);

  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUTORIAL_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, finish);

  const [phase, setPhase] = useState<Phase>('reflex');
  const [eye, setEye] = useState<Eye>('OD');
  const [mode, setMode] = useState<Mode>('direct');
  const [redFree, setRedFree] = useState(false);
  const [dial, setDial] = useState(0);
  const [lit, setLit] = useState(false);
  /** The player has swept this eye and says its tagging is complete (the per-eye "Finish OD"). */
  const [finished, setFinished] = useState<Record<Eye, boolean>>({ OD: false, OS: false });
  const [radial, setRadial] = useState<{ x: number; y: number; wx: number; wy: number; W: number; H: number; group: string | null } | null>(null);
  const [sheet, setSheet] = useState<SheetId>(null);
  const [toast, setToast] = useState<{ text: string; k: number } | null>(null);
  const [size, setSize] = useState({ w: 520, h: 520 });
  const [jump, setJump] = useState<FundusViewport | null>(null);
  const [scores, setScores] = useState<Record<Eye, EyeScore> | null>(null);
  const [exam, setExam] = useState({ accuracy: 0, perfect: false });
  const [choice, setChoice] = useState<string | null>(null);

  const play = (id: SfxId, opts?: { volume?: number; pitch?: number }) => {
    try {
      ctx.audio.play(id, opts);
    } catch {
      /* audio never breaks the game */
    }
  };
  const w = work.current[eye];
  const truth = truths[eye];
  // room for the silver ring (15 px) around the scope inside the view, which never scrolls
  const S = Math.max(160, Math.min(640, Math.floor(Math.min(size.w, size.h)) - 34));
  const lensR = Math.round((0.36 - 0.08 * Math.max(0, Math.min(1, ctx.difficulty))) * S);
  const inverted = mode === 'indirect';

  // ── layout measurement (the scope fills the view, which never scrolls)
  useEffect(() => {
    const el = areaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        setSize((o) => (Math.abs(o.w - r.width) < 2 && Math.abs(o.h - r.height) < 2 ? o : { w: r.width, h: r.height }));
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [phase]);

  // ── feedback on the view about what just happened (never what to do next: that is the next-step line)
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast?.k]);
  const say = (text: string) => setToast({ text, k: (toast?.k ?? 0) + 1 });

  // ── view helpers
  const startView = (m: Mode): FundusViewport => ({ cx: store.v.cx, cy: store.v.cy, zoom: m === 'direct' ? 2.4 : 1 });
  const initialView = useMemo<FundusViewport>(() => startView(mode), [eye, mode, phase === 'review']);
  const switchMode = (m: Mode) => {
    if (m === mode || phase !== 'exam') return;
    setMode(m);
    setJump(null);
    setRadial(null);
    play('lens-click', { pitch: m === 'direct' ? 1 : 0.85 });
    say(f(m === 'direct' ? tr.modeDirectMsg : tr.modeIndirectMsg));
  };
  /** Only the player changes eye (the shell's OD | OS switch, or its "Go to the left eye" hand-over). */
  const switchEye = (e: Eye) => {
    if (e === eye) return;
    setEye(e);
    setRadial(null);
    setSheet(null);
    store.set({ cx: 0.5, cy: 0.5, zoom: phase === 'review' ? 1 : store.v.zoom });
    setJump(phase === 'review' ? { cx: 0.5, cy: 0.5, zoom: 1 } : null);
    play('lens-click', { pitch: e === 'OD' ? 1 : 1.12 });
  };
  const zoomBy = (k: number) => {
    const v = store.v;
    setJump({ cx: v.cx, cy: v.cy, zoom: Math.max(mode === 'direct' ? 1.8 : 1, Math.min(mode === 'direct' ? 6 : 3, v.zoom * k)) });
    play('dial', { volume: 0.4, pitch: k > 1 ? 1.2 : 0.85 });
  };
  const recentre = () => {
    setJump({ cx: 0.5, cy: 0.5, zoom: mode === 'direct' ? 2.4 : 1 });
    play('whoosh', { volume: 0.25 });
  };

  // ── tapping the fundus
  const onTap = (e: { x: number; y: number; marks: FundusMark[] }) => {
    if (phase !== 'exam' || sheet || howTo.open) return;
    const v = store.v;
    if (mode === 'direct' && Math.hypot(e.x - v.cx, e.y - v.cy) * S * v.zoom > lensR) {
      say(tr.insideCircle);
      return;
    }
    const rect = rootRef.current?.getBoundingClientRect();
    const arect = areaRef.current?.getBoundingClientRect();
    const p = lastPtr.current;
    const W = rect?.width ?? 640;
    const H = rect?.height ?? 480;
    let px = arect && rect ? arect.left - rect.left + arect.width / 2 : W / 2;
    let py = arect && rect ? arect.top - rect.top + arect.height / 2 : H / 2;
    if (rect && p && performance.now() - p.t < 500) {
      px = p.x - rect.left;
      py = p.y - rect.top;
    }
    setRadial({ x: px, y: py, wx: e.x, wy: e.y, W, H, group: null });
    play('lens-click', { volume: 0.5 });
  };

  const nearestTag = (wx: number, wy: number): Tag | null => {
    const tol = tolerance(S, store.v.zoom) * 1.6;
    let best: Tag | null = null;
    let bd = Infinity;
    for (const t of w.tags) {
      const d = Math.hypot(t.x - wx, t.y - wy);
      if (d < tol && d < bd) {
        best = t;
        bd = d;
      }
    }
    return best;
  };

  const flyText = (text: string, color = '#2257f0') => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || !radial) return;
    ctx.fx.floatText(text, rect.left + radial.x, rect.top + radial.y - 24, { color });
  };

  const choose = (c: RadialChoice) => {
    const r = radial;
    if (!r) return;
    if (c.type === 'vessels') {
      setRadial(null);
      setSheet('vessels');
      return;
    }
    if (c.type === 'disc') {
      const d = truth.map.disc;
      if (Math.hypot((r.wx - d.x) / d.rx, (r.wy - d.y) / d.ry) > 2) {
        w.misfires++;
        play('fail', { volume: 0.5 });
        ctx.fx.shake(ctx.reducedMotion ? 0 : 0.2, 160);
        say(tr.notDisc);
        setRadial(null);
        rerender();
        return;
      }
      discAt.current[eye] = { x: r.wx, y: r.wy };
      setRadial(null);
      setSheet('disc');
      return;
    }
    const dup = w.tags.find((t) => t.kind === c.kind && Math.hypot(t.x - r.wx, t.y - r.wy) < tolerance(S, store.v.zoom));
    if (dup) {
      say(tr.alreadyTagged(tr.tags[c.kind].label));
      setRadial(null);
      return;
    }
    w.tags.push({ id: nextId.current++, kind: c.kind, x: r.wx, y: r.wy, tol: tolerance(S, store.v.zoom) });
    play('select');
    flyText(tr.tags[c.kind].label);
    setRadial(null);
    rerender();
  };

  const removeTag = (id: number) => {
    w.tags = w.tags.filter((t) => t.id !== id);
    work.current[eye] = w;
    play('back', { volume: 0.5 });
    rerender();
  };
  const removeNear = () => {
    if (!radial) return;
    const t = nearestTag(radial.wx, radial.wy);
    if (t) removeTag(t.id);
    setRadial(null);
  };

  const light = () => {
    setLit(true);
    play('flashlight');
  };
  const toFundus = () => {
    setPhase('exam');
    play('lens-click');
    if (EYES.some((e) => truths[e].obscured)) say(tr.denseOpacity);
  };
  /** "Finish OD": the player has swept this eye and tagged what they can name. No eye change follows by itself. */
  const finishEye = () => {
    setFinished((p) => ({ ...p, [eye]: true }));
    setRadial(null);
    play('success', { pitch: 1.1 });
  };

  // ── Record (called by the shell: at once when nothing is missing, or after "Record anyway")
  const quizOk = (): boolean => challenge?.options.find((o) => o.id === choice)?.correct ?? false;
  const record = () => {
    if (phase === 'review') return;
    recordTol.current = tolerance(S, 2);
    const s = {} as Record<Eye, EyeScore>;
    for (const e of EYES) s[e] = scoreEye(truths[e], work.current[e], recordTol.current);
    const timeMs = Math.max(0, performance.now() - t0.current - howTo.heldMs());
    const ex = scoreExam(EYES.map((e) => s[e]), timeMs);
    const ok = quizOk();
    const accuracy = challenge ? 0.65 * ex.accuracy + 0.35 * (ok ? 1 : 0) : ex.accuracy;
    const perfect = ex.perfect && (!challenge || ok);
    setScores(s);
    setExam({ accuracy, perfect });
    setRadial(null);
    setSheet(null);
    play('stamp');
    play('reveal');
    if (perfect) {
      const r = rootRef.current?.getBoundingClientRect();
      if (r) ctx.fx.burst(r.left + r.width / 2, r.top + r.height * 0.4, { kind: 'sparks', count: 32, color: '#2257f0' });
      play('sparkle');
    }
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record({
      testId: 'ophthalmoscopy',
      accuracy: Math.round(accuracy * 1000) / 1000,
      timeMs: Math.round(timeMs),
      findings: reportFor(ctx.findings, ctx.patient, loc),
      perfect,
    });
    setJump({ cx: 0.5, cy: 0.5, zoom: 1 });
    store.set({ cx: 0.5, cy: 0.5, zoom: 1 });
    setPhase('review');
  };
  const done = () => chart.finish();

  const jumpTo = (e: Eye, id: string) => {
    if (e !== eye) setEye(e);
    const t = truths[e];
    let pos = { x: 0.5, y: 0.5 };
    if (id === 'macula') pos = t.map.fovea;
    else if (id === 'det') pos = t.map.lesions.find((m) => m.type === 'retinal-detachment') ?? pos;
    else pos = t.map.lesions.find((m) => `les:${m.source}` === id) ?? pos;
    setJump({ cx: pos.x, cy: pos.y, zoom: id === 'det' ? 1 : 2.2 });
    play('whoosh', { volume: 0.3 });
  };

  // ── keyboard shortcuts (the shell owns "?", Escape for the how-to, and the Record gate)
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || phase !== 'exam') return;
    const t = e.target as HTMLElement | null;
    if (t?.closest('.oph-radial, .oph-sheet, .oph-tutorial, .oph-dial__knob') || t?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'f') {
      setRedFree((v) => !v);
      play('lens-click', { pitch: 1.2 });
      e.preventDefault();
    } else if (k === 'm') {
      switchMode(mode === 'direct' ? 'indirect' : 'direct');
      e.preventDefault();
    }
  };

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate
  const calls = { OD: work.current.OD.reflex, OS: work.current.OS.reflex };
  const guide = ophGuide({ eye, phase, lit, sheet, work: work.current, truths, finished, quiz: !!challenge, quizAnswered: choice !== null, t: tr, fix: f });

  // ── the pinned step action of this state (null when this eye is finished: the shell offers "Go to the left eye")
  const action: GuideAction | null = phase === 'reflex'
    ? (!lit ? { label: tr.shineLight, icon: 'ophthalmoscopy', step: 'reflex', onPress: light }
      : { label: tr.lookFundus, icon: 'arrow-right', needs: ['reflex'], onPress: toFundus })
    : phase === 'exam' && !finished[eye]
      ? { label: f(tr.finishEye(eye)), icon: 'check', step: `${eye}:lesions`, needs: [`${eye}:disc`, `${eye}:vessels`, `${eye}:macula`], onPress: finishEye }
      : null;

  // ── derived visuals
  const needed = focusNeeded(ctx.findings, eye);
  const focusPx = mode === 'direct' && phase === 'exam' ? focusBlur(dial, needed) : 0;
  const media = MEDIA[ctx.findings.redReflex[eye]] ?? MEDIA.normal!;
  const scale = S / 430;
  const filter = `blur(${((focusPx + media.blur) * scale).toFixed(2)}px) brightness(${media.bright})`;

  const tagMarkers: Marker[] = w.tags.map((tg) => ({ id: `t${tg.id}`, x: tg.x, y: tg.y, label: tr.tags[tg.kind].short, tone: 'tag' }));
  const d = discAt.current[eye];
  if (w.disc && d) tagMarkers.push({ id: 'disc', x: d.x, y: d.y, label: f(tr.discMarker(w.disc.cdr.toFixed(2))), tone: 'disc' });

  const sharpness = 1 - Math.min(1, focusBlur(dial, needed) / 6);
  const focusCue = mode === 'direct' && phase === 'exam' && !howTo.open && focusBlur(dial, needed) >= 1;
  const closeTutorial = () => {
    howTo.close();
    rootRef.current?.focus({ preventScroll: true });
  };

  const view = phase === 'reflex' ? (
    <ReflexView findings={ctx.findings} patient={ctx.patient} lit={lit} reducedMotion={ctx.reducedMotion} />
  ) : phase === 'exam' ? (
    <div class="oph-scope-area" ref={areaRef} {...guideTarget(`${eye}:disc`, `${eye}:macula`, `${eye}:lesions`)}>
      <div
        class={`oph-scope oph-scope--${mode}`}
        dir="ltr"
        style={{ width: `${S}px`, height: `${S}px` }}
        onPointerUpCapture={(e) => { lastPtr.current = { x: e.clientX, y: e.clientY, t: performance.now() }; }}
        data-testid="oph-scope"
      >
        <div class="oph-scope__img" style={{ filter, transition: ctx.reducedMotion ? 'none' : 'filter 160ms ease-out' }}>
          <FundusView
            key={`${eye}-${mode}`}
            post={ctx.findings.posterior[eye]}
            eye={eye}
            seed={truth.seed}
            width={S}
            height={S}
            lensView={mode === 'direct' ? { radius: lensR / S, follow: 'center' } : false}
            inverted={inverted}
            redFree={redFree}
            initialView={initialView}
            view={jump ?? undefined}
            minZoom={mode === 'direct' ? 1.8 : 1}
            maxZoom={mode === 'direct' ? 6 : 3}
            reducedMotion={ctx.reducedMotion}
            onViewChange={(v) => store.set(v)}
            onTap={onTap}
            label={tr.fundusLabel(EYE_NAME[eye], mode === 'direct')}
          />
        </div>
        <MarkerLayer store={store} size={S} inverted={inverted} markers={tagMarkers} clipRadius={mode === 'direct' ? lensR * 0.98 : S / 2 - 6} />
      </div>
      <span class="oph-scope__eye" aria-hidden="true">{eye}</span>
      {toast && <div class="oph-toast" role="status" key={toast.k}>{toast.text}</div>}
      {focusCue && (
        <div class="oph-hint is-cue" role="status" data-testid="oph-focus-cue"><Icon name="target" size={14} /> {tr.focusCue}</div>
      )}
    </div>
  ) : (
    <div class="oph-scope-area" aria-hidden="true" />
  );

  const showQuiz = !!challenge && phase === 'exam' && (guide.current?.id === 'quiz' || choice !== null || EYES.every((e) => finished[e]));
  const controls = phase === 'reflex' ? (
    <div {...guideTarget('reflex')}>
      <ReflexChoices calls={calls} lit={lit} onCall={(e: Eye, c: ReflexChoice) => { work.current[e].reflex = c; play('select'); rerender(); }} />
    </div>
  ) : phase === 'exam' ? (
    <>
      <div class="oph-toolbar" role="toolbar" aria-label={tr.instrument}>
        <div class="oph-seg2" role="group" aria-label={tr.instrument}>
          <button type="button" class={mode === 'direct' ? 'is-on' : ''} aria-pressed={mode === 'direct'} onClick={() => switchMode('direct')} data-testid="oph-mode-direct">{tr.direct}</button>
          <button type="button" class={mode === 'indirect' ? 'is-on' : ''} aria-pressed={mode === 'indirect'} onClick={() => switchMode('indirect')} data-testid="oph-mode-indirect">{f(tr.indirect)}</button>
        </div>
        <LensDial value={dial} cue={focusCue} disabled={mode !== 'direct'} sharpness={sharpness} onChange={(v) => { setDial(v); play('dial', { pitch: 0.8 + (v + 10) / 24 }); }} />
        <button type="button" class={`oph-tool${redFree ? ' is-on' : ''}`} aria-pressed={redFree} aria-label={tr.redFreeAria} onClick={() => { setRedFree((v) => !v); play('lens-click', { pitch: 1.2 }); }} data-testid="oph-redfree" title={tr.redFreeTitle}>
          <i class="oph-tool__swatch" /> <span class="oph-tool__label">{tr.redFree}</span> <Kbd>F</Kbd>
        </button>
        <div class="oph-zoom" role="group" aria-label={tr.zoom} dir="ltr">
          <button type="button" aria-label={tr.zoomOut} onClick={() => zoomBy(1 / 1.4)}><Icon name="minus" size={16} /></button>
          <button type="button" aria-label={tr.recentre} data-zoom="recentre" onClick={recentre}><Icon name="target" size={16} /></button>
          <button type="button" aria-label={tr.zoomIn} onClick={() => zoomBy(1.4)}><Icon name="plus" size={16} /></button>
        </div>
      </div>
      <ExamPanel eye={eye} work={w} onSheet={setSheet} onRemove={removeTag} />
      {showQuiz && challenge && <QuizCard challenge={challenge} choice={choice} onPick={(id) => { setChoice(id); play('select'); }} />}
    </>
  ) : null;

  // overlays inside the test: the tag wheel and the grading sheets (they cover the test while open)
  const inTest = phase === 'exam' ? (
    radial ? (
      <Radial
        x={radial.x}
        y={radial.y}
        stageW={radial.W}
        stageH={radial.H}
        group={radial.group}
        nearTag={!!nearestTag(radial.wx, radial.wy)}
        reducedMotion={ctx.reducedMotion}
        onGroup={(g) => { setRadial({ ...radial, group: g }); play('tick', { volume: 0.4 }); }}
        onChoose={choose}
        onRemoveNear={removeNear}
        onClose={() => setRadial(null)}
      />
    ) : sheet === 'disc' ? (
      <DiscForm
        eye={eye}
        initial={w.disc}
        onTick={(v) => play('dial', { volume: 0.35, pitch: 0.7 + v })}
        onCancel={() => setSheet(null)}
        onSave={(c) => {
          w.disc = c;
          setSheet(null);
          play('select');
          ctx.fx.floatText(`C/D ${c.cdr.toFixed(2)}`, window.innerWidth / 2, window.innerHeight / 2.4, { color: '#2257f0' });
          rerender();
        }}
      />
    ) : sheet === 'vessels' ? (
      <VesselForm initial={w.vessels} onCancel={() => setSheet(null)} onSave={(c) => { w.vessels = c; setSheet(null); play('select'); rerender(); }} />
    ) : sheet === 'vitreous' ? (
      <VitreousForm initial={w.vitreous} onCancel={() => setSheet(null)} onSave={(c) => { w.vitreous = c; setSheet(null); play('select'); rerender(); }} />
    ) : null
  ) : null;

  const review = phase === 'review' && scores ? (
    <Review
      onDone={done}
      fundus={<RevealFundus findings={ctx.findings} truths={truths} work={work.current} scores={scores} eye={eye} onEye={switchEye} jump={jump} store={store} tol={recordTol.current} reducedMotion={ctx.reducedMotion} />}
    >
      <Debrief scores={scores} truths={truths} work={work.current} accuracy={exam.accuracy} perfect={exam.perfect} challenge={challenge} choice={choice} onJump={jumpTo} />
    </Review>
  ) : null;

  return (
    <LocaleContext.Provider value={loc}>
      <GuideShell
        ctx={ctx} class={`oph oph--${phase}${ctx.reducedMotion ? ' is-reduced' : ''}`} rootRef={rootRef} onKeyDown={onKey}
        title={tr.title} icon="ophthalmoscopy"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial reducedMotion={ctx.reducedMotion} onClose={closeTutorial} />}
        eye={{ value: eye, onChange: switchEye }}
        action={action} onRecord={record}
        view={view} controlsLabel={tr.controls} busy={phase === 'review'}
        overlay={review ?? inTest}
      >
        {controls}
      </GuideShell>
    </LocaleContext.Provider>
  );
}

/** The review's fundus: the whole picture, unblurred, with your tags (found / false) and what was missed. */
function RevealFundus(p: {
  findings: PatientFindings; truths: Record<Eye, EyeTruth>; work: Record<Eye, EyeWork>; scores: Record<Eye, EyeScore>;
  eye: Eye; onEye: (e: Eye) => void; jump: FundusViewport | null; store: ViewStore; tol: number; reducedMotion: boolean;
}) {
  const tr = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [S, setS] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const n = Math.max(160, Math.min(560, Math.floor(Math.min(r.width, r.height - 44)) - 34));
        setS((o) => (Math.abs(o - n) < 2 ? o : n));
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);
  const truth = p.truths[p.eye];
  const w = p.work[p.eye];
  const found = new Set(p.scores[p.eye].tags.found);
  const markers: Marker[] = [];
  for (const t of w.tags) {
    const m = matchTag(truth, t, p.tol);
    markers.push({ id: `t${t.id}`, x: t.x, y: t.y, label: tr.tags[t.kind].short, tone: m.itemId ? 'found' : 'false' });
  }
  for (const it of truth.items) {
    if (found.has(it.id)) continue;
    const pos = it.id === 'macula' ? truth.map.fovea : it.id === 'det' ? truth.map.lesions.find((m) => m.type === 'retinal-detachment') : truth.map.lesions.find((m) => `les:${m.source}` === it.id);
    if (pos) markers.push({ id: `m${it.id}`, x: pos.x, y: pos.y, label: tr.missedMarker(tr.tags[it.kind].short), tone: 'missed' });
  }
  return (
    <div class="oph-reveal" ref={ref}>
      <div class="oph-reveal__eyes" role="group" aria-label={tr.reviewEyes} dir="ltr">
        {EYES.map((e) => (
          <button key={e} type="button" class={`oph-reveal__eye${p.eye === e ? ' is-on' : ''}`} aria-pressed={p.eye === e} onClick={() => p.onEye(e)} data-testid={`oph-review-eye-${e}`}>{e}</button>
        ))}
      </div>
      <div class="oph-scope oph-scope--indirect" dir="ltr" style={{ width: `${S}px`, height: `${S}px` }}>
        <div class="oph-scope__img">
          <FundusView
            key={`review-${p.eye}`}
            post={p.findings.posterior[p.eye]}
            eye={p.eye}
            seed={truth.seed}
            width={S}
            height={S}
            lensView={false}
            inverted={false}
            initialView={{ cx: 0.5, cy: 0.5, zoom: 1 }}
            view={p.jump ?? undefined}
            minZoom={1}
            maxZoom={3}
            reducedMotion={p.reducedMotion}
            onViewChange={(v) => p.store.set(v)}
            label={tr.fundusLabel(tr.eyeName[p.eye], false)}
          />
        </div>
        <MarkerLayer store={p.store} size={S} inverted={false} markers={markers} clipRadius={S / 2 - 6} />
      </div>
    </div>
  );
}
