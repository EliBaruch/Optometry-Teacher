import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, otherEye, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult, type SfxId } from '@core';
import { GuideShell, Kbd, buildGuide, guideDir, guideStrings, revealInScroll, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput } from '@ui-kit';
import { Bowl, type BowlLiveRef } from './Bowl';
import { Console } from './Console';
import { InterpretPane } from './Panes';
import { Printout } from './Printout';
import { Review } from './Review';
import { Tutorial } from './Tutorial';
import type { EyeWork, VfScores } from './types';
import { livePlotSize, readPlotSize, useBox } from './usePrintSize';
import { FAMILY_SIDES, localise, patternOf, type Localisation, type Pattern } from './interpret';
import { grid242, pointKey, type FieldPoint } from './model';
import { makeResponder, MAX_DB, type Responder, type TestMode } from './patient';
import { reportFor, fieldOf } from './report';
import { iso, vfT } from './strings';
import { VfLocale } from './useVf';
import { FAST_POINT_MS, Runner } from './runner';
import { classifyScore, localisationScore, MIN_POINTS, scoreExam, techniqueScore, type TechniqueScore } from './scoring';

type Phase = 'test' | 'interpret' | 'debrief';

const TUT_KEY = 'lumen.visual-fields.tutorial.v1';

/** A pattern is named when its family is chosen and, for a family with sides, the side too. */
const patternDone = (p: Pattern | null): boolean => !!p && (FAMILY_SIDES[p.family].length === 0 || !!p.side);

export interface GameProps {
  ctx: MiniGameContext;
  done: MiniGameDone;
}

export function Game({ ctx, done }: GameProps) {
  const locale = ctx.locale;
  const t = vfT(locale);
  const g = guideStrings(locale);
  const t0 = useRef(performance.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const plotsRef = useRef<HTMLDivElement>(null);
  const stimRef = useRef<HTMLSpanElement>(null);
  const meterRef = useRef<HTMLSpanElement>(null);
  const practice = ctx.mode === 'practice';

  const runner = useMemo(() => new Runner(ctx.rng.fork('vf-runner')), []);
  const responders = useMemo<Record<Eye, Responder>>(
    () => ({
      OD: makeResponder(fieldOf(ctx.findings, 'OD'), 'OD', ctx.patient.age, ctx.difficulty),
      OS: makeResponder(fieldOf(ctx.findings, 'OS'), 'OS', ctx.patient.age, ctx.difficulty),
    }),
    [],
  );
  const work = useRef<Record<Eye, EyeWork>>({
    OD: { results: new Map(), catches: { trials: 0, losses: 0 }, stimuli: 0 },
    OS: { results: new Map(), catches: { trials: 0, losses: 0 }, stimuli: 0 },
  });
  const live = useRef<BowlLiveRef>({ flash: null, buzzAt: -1e9, queued: [] });

  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  // Plotted-point counts live in React state so every control that depends on them re-renders.
  const [counts, setCounts] = useState<Record<Eye, number>>({ OD: 0, OS: 0 });
  const [eye, setEye] = useState<Eye>('OD');
  const [phase, setPhase] = useState<Phase>('test');
  const [mode, setMode] = useState<TestMode>('threshold');
  const [offset, setOffset] = useState(6);
  const [view, setView] = useState<'grey' | 'numeric'>('grey');
  const [sweeping, setSweeping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [glance, setGlance] = useState<{ x: number; y: number } | null>(null);
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [picks, setPicks] = useState<Record<Eye, Pattern | null>>({ OD: null, OS: null });
  const [loc, setLoc] = useState<Localisation | null>(null);
  const [scores, setScores] = useState<VfScores | null>(null);
  const [examTime, setExamTime] = useState(0);
  const timers = useRef<number[]>([]);
  const stage = useBox(rootRef);
  const plotsBox = useBox(plotsRef, phase);
  const printSize = phase === 'test' ? livePlotSize(stage) : readPlotSize(plotsBox);

  const play = (id: SfxId, opts?: { volume?: number; pitch?: number }) => {
    try {
      ctx.audio.play(id, opts);
    } catch {
      /* audio never breaks the game */
    }
  };
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(() => () => {
    timers.current.forEach((x) => clearTimeout(x));
    runner.cancel();
  }, []);

  const truthLoc = useMemo(
    () => localise(patternOf(fieldOf(ctx.findings, 'OD'), 'OD'), patternOf(fieldOf(ctx.findings, 'OS'), 'OS')),
    [],
  );
  const w = work.current[eye];
  const remaining242 = grid242(eye).filter((p) => !w.results.has(pointKey(p))).length;
  const enoughFor = (e: Eye) => counts[e] >= MIN_POINTS;
  const canInterpret = EYES.every(enoughFor);
  const inTest = phase === 'test' && !howTo.open;

  // ── engine tick (called by the bowl's RAF)
  const onFrame = (now: number) => {
    const events = runner.update(now);
    if (!events.length) return;
    let changed = false;
    for (const ev of events) {
      if (ev.type === 'flash') {
        live.current.flash = { flash: ev.flash, at: ev.at, until: ev.until };
        work.current[ev.eye].stimuli += ev.n ?? 1;
        play('tick', { volume: 0.07, pitch: 1.8 });
        const lum = 1 - Math.min(MAX_DB, ev.flash.db) / MAX_DB;
        if (stimRef.current) stimRef.current.textContent = `${ev.flash.db} dB`;
        if (meterRef.current) meterRef.current.style.transform = `scaleX(${0.06 + 0.94 * lum})`;
      } else if (ev.type === 'buzz') {
        live.current.buzzAt = now;
        play('pop', { volume: 0.22, pitch: 0.9 + ctx.rng.next() * 0.15 });
      } else if (ev.type === 'catch') {
        const c = work.current[ev.eye].catches;
        c.trials++;
        if (ev.lost) {
          c.losses++;
          // the eye darts toward the stimulus: a fixation loss
          setGlance({ x: ev.eye === 'OD' ? -0.35 : 0.35, y: 0.05 });
          later(() => setGlance(null), 420);
        }
        changed = true;
      } else if (ev.type === 'result') {
        work.current[ev.eye].results.set(pointKey(ev.result), ev.result);
        setFresh(pointKey(ev.result));
        setCounts((c) => ({ ...c, [ev.eye]: work.current[ev.eye].results.size }));
        changed = true;
      } else if (ev.type === 'idle') {
        runner.speed = 1;
        runner.fast = false;
        setSweeping(false);
        setBusy(false);
        setCounts({ OD: work.current.OD.results.size, OS: work.current.OS.results.size });
      }
    }
    live.current.queued = runner.queued();
    if (changed) bump();
  };

  const test = (p: FieldPoint) => {
    if (!inTest || sweeping) return;
    if (runner.enqueue(responders[eye], p, mode, offset)) {
      live.current.queued = runner.queued();
      setBusy(true);
      play('lens-click', { volume: 0.4, pitch: 1.25 });
    }
  };

  const sweep = () => {
    if (!inTest || runner.busy) return;
    const pts = grid242(eye).filter((p) => !w.results.has(pointKey(p)));
    if (!pts.length) return;
    runner.fast = true;
    runner.fastMs = ctx.reducedMotion ? 90 : FAST_POINT_MS;
    for (const p of pts) runner.enqueue(responders[eye], p, 'threshold', offset);
    live.current.queued = runner.queued();
    setSweeping(true);
    setBusy(true);
    play('whoosh', { volume: 0.35 });
  };

  const stop = () => {
    runner.cancel();
    runner.speed = 1;
    runner.fast = false;
    live.current.queued = [];
    setSweeping(false);
    setBusy(false);
    setCounts({ OD: work.current.OD.results.size, OS: work.current.OS.results.size });
    play('back', { volume: 0.5 });
  };

  const stopRunner = () => {
    runner.cancel();
    runner.speed = 1;
    runner.fast = false;
    live.current.queued = [];
    live.current.flash = null;
    setSweeping(false);
    setBusy(false);
  };

  const switchEye = (e: Eye) => {
    if (e === eye) return;
    if (phase === 'test') stopRunner();
    setEye(e);
    setFresh(null);
    play('lens-click', { pitch: e === 'OD' ? 1 : 1.12 });
  };

  const changeMode = (m: TestMode) => {
    if (m === mode) return;
    setMode(m);
    play('lens-click', { pitch: m === 'screen' ? 0.9 : 1.05 });
  };

  const toInterpret = () => {
    if (!canInterpret || phase !== 'test') return;
    stopRunner();
    setEye('OD');
    setFresh(null);
    setPhase('interpret');
    play('reveal', { volume: 0.6 });
  };
  const backToTest = () => {
    if (phase !== 'interpret') return;
    setPhase('test');
    play('back', { volume: 0.5 });
  };

  const pickPattern = (p: Pattern) => {
    setPicks((cur) => ({ ...cur, [eye]: p }));
    play('select');
  };

  const pickLoc = (l: Localisation) => {
    setLoc(l);
    play('select', { pitch: 1.1 });
  };

  const resultOf = (s: VfScores, timeMs: number): MiniGameResult => ({
    testId: 'visual-fields',
    accuracy: Math.round(s.exam.accuracy * 1000) / 1000,
    timeMs: Math.round(timeMs),
    findings: reportFor(ctx.findings, locale),
    perfect: s.exam.perfect,
  });

  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". Works with nothing done. */
  const record = () => {
    if (phase === 'debrief') return;
    stopRunner();
    const technique = {} as Record<Eye, TechniqueScore>;
    const classify = {} as Record<Eye, number>;
    for (const e of EYES) {
      const truth = fieldOf(ctx.findings, e);
      // an eye with no points, a pattern not named or no site chosen scores as not done (0), never an error
      technique[e] = techniqueScore([...work.current[e].results.values()], truth, e);
      classify[e] = classifyScore(picks[e], patternOf(truth, e));
    }
    const exam = scoreExam({ technique, classify, localisation: localisationScore(loc, truthLoc) });
    const s: VfScores = { technique, classify, exam };
    const time = Math.max(0, performance.now() - t0.current - howTo.heldMs());
    setScores(s);
    setExamTime(time);
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record(resultOf(s, time));
    setPhase('debrief');
    play('stamp');
    later(() => play(exam.classify >= 0.999 && loc === truthLoc ? 'success' : 'fail', { volume: 0.7 }), 260);
    const r = rootRef.current?.getBoundingClientRect();
    if (exam.perfect && r) {
      ctx.fx.burst(r.left + r.width / 2, r.top + r.height * 0.4, { kind: 'sparks', count: 30, color: '#5c87ff' });
      play('sparkle');
    } else if (loc !== truthLoc) {
      ctx.fx.shake(ctx.reducedMotion ? 0 : 0.3, 220);
    }
    if (practice && r) {
      const ok = loc === truthLoc;
      ctx.fx.floatText(ok ? t.floatOk : t.floatNo, r.left + r.width / 2, r.top + r.height * 0.4, { color: ok ? '#059669' : '#e11d48' });
    }
  };

  /** The review's one Done. */
  const finish = () => {
    if (scores) chart.finish(resultOf(scores, examTime));
  };

  // shortcuts (when focus is inside the game and no card is open)
  const onKey = (e: KeyboardEvent): boolean => {
    if (e.ctrlKey || e.metaKey || e.altKey || howTo.open || phase === 'debrief') return false;
    const k = e.key.toLowerCase();
    if (phase === 'test') {
      if (k === 't') changeMode('threshold');
      else if (k === 's') changeMode('screen');
      else if (k === 'a') (sweeping ? stop() : sweep());
      else if (k === 'g') setView((v) => (v === 'grey' ? 'numeric' : 'grey'));
      else if (k === '[' && mode === 'screen') setOffset((o) => Math.max(2, o - 1));
      else if (k === ']' && mode === 'screen') setOffset((o) => Math.min(16, o + 1));
      else return false;
    } else if (k === 'g') setView((v) => (v === 'grey' ? 'numeric' : 'grey'));
    else return false;
    e.preventDefault();
    return true;
  };
  /** The shell passes every key that bubbles up; the bowl, the knob and typing handle their own. */
  const onShellKey = (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement | null;
    if (tg?.closest('.vf-dial__knob, .vf-bowl__dish, .vf-review, .vf-tutorial')) return;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
    onKey(e);
  };

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate.
  // Order = the recommended order: test both eyes, name each eye's pattern, then place the lesion.
  const waiting = phase === 'test';
  const steps: GuideStepInput[] = [
    ...EYES.map((e): GuideStepInput => ({
      id: `${e}:test`, eye: e, label: t.stepTest(MIN_POINTS, t.eyeName[e]), detail: t.detailTest(counts[e], MIN_POINTS),
      done: counts[e] >= MIN_POINTS, value: iso(locale, `${counts[e]} ${t.pts}`),
    })),
    ...EYES.map((e): GuideStepInput => ({
      id: `${e}:pattern`, eye: e, label: t.stepPattern(t.eyeName[e]), detail: waiting ? t.detailPatternWait : t.detailPattern,
      done: patternDone(picks[e]), value: patternDone(picks[e]) ? t.famLabel[picks[e]!.family] : undefined,
    })),
    { id: 'loc', label: t.stepLoc, detail: waiting ? t.detailLocWait : t.detailLoc, done: !!loc, value: loc ? t.locLabel[loc] : undefined },
  ];
  // Guidance follows the eye on the instrument while it still has work in this phase; else it points at the other eye.
  const openHere = (e: Eye) => (phase === 'test' ? counts[e] < MIN_POINTS : !patternDone(picks[e]));
  // (Both eyes plotted but still on the bowl: the next step is the first eye's pattern, whichever eye the bowl shows.)
  const guideEye: Eye = phase === 'test' && canInterpret
    ? (EYES.find((e) => !patternDone(picks[e])) ?? eye)
    : openHere(eye) ? eye : openHere(otherEye(eye)) ? otherEye(eye) : eye;
  const guide = buildGuide({ steps, eye: guideEye });
  // The pathway joins the list once both patterns are named, and then stays (a later change of pattern must not make it flicker away).
  const shown = useRef(false);
  if (EYES.every((e) => patternDone(picks[e])) || loc) shown.current = true;
  const pathwayShown = shown.current;
  const cur = guide.current;
  const curEye = cur?.eye === 'OD' || cur?.eye === 'OS' ? cur.eye : null;

  // Choosing a family adds a row (the sides) under the list, and finishing the pattern makes the lesion the next
  // step: the shell reveals a control once, when the step changes, before that row has settled the layout. So once
  // it has, bring the control of the next step into view again: the side row and the pathway never wait below the fold.
  const curId = guide.current?.id ?? null;
  useEffect(() => {
    if (!curId || phase !== 'interpret') return;
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => {
        const els = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-guide-step]') ?? []).filter((el) => (el.getAttribute('data-guide-step') ?? '').split(/\s+/).includes(curId));
        if (els.length) revealInScroll(els, { smooth: !ctx.reducedMotion });
      });
    });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, [curId, phase, picks.OD?.family, picks.OS?.family, picks.OD?.side, picks.OS?.side]);

  // ── the pinned action of this state
  const goTo = (e: Eye): GuideAction => ({ label: `${g.goToEye[e]} (${e})`, icon: 'arrow-right', onPress: () => switchEye(e) });
  const action: GuideAction | null = phase === 'test'
    ? canInterpret
      ? { label: t.btnInterpret, icon: 'arrow-right', onPress: toInterpret }
      : curEye && curEye !== eye && counts[eye] >= MIN_POINTS
        ? goTo(curEye)
        // Blocked, with the reason beside it: which eye still needs how many points.
        : { label: t.btnInterpret, icon: 'arrow-right', needs: EYES.map((e) => `${e}:test`), onPress: toInterpret }
    : phase === 'interpret' && curEye && curEye !== eye
      ? goTo(curEye)
      : null;
  const secondary: GuideAction | null = phase === 'interpret' ? { label: t.btnBack, icon: 'chevron-left', onPress: backToTest } : null;

  const printout = (e: Eye, big: boolean) => (
    <Printout
      key={e}
      eye={e}
      results={work.current[e].results}
      version={version + (e === 'OS' ? 100000 : 0)}
      view={view}
      size={printSize}
      fresh={phase === 'test' && e === eye ? fresh : null}
      stimuli={work.current[e].stimuli}
      catches={work.current[e].catches}
      truth={null}
      reduced={ctx.reducedMotion}
      active={big && e === eye}
      onClick={big && phase === 'interpret' ? () => switchEye(e) : undefined}
    />
  );

  const status = (
    <div class="vf-status" dir="ltr">
      {EYES.map((e) => {
        const ready = phase === 'test' ? enoughFor(e) : patternDone(picks[e]);
        return (
          <span key={e} class={`vf-status__e${ready ? ' is-done' : ''}${e === eye ? ' is-cur' : ''}`}>
            <b>{e}</b>
            <span><bdi>{phase === 'test' || !picks[e] ? `${counts[e]} ${t.pts}` : t.famLabel[picks[e]!.family]}</bdi></span>
          </span>
        );
      })}
    </div>
  );

  const viewSlot = phase === 'test' ? (
    <section class="vf__stage">
      <Bowl
        eye={eye} results={w.results} version={version} live={live.current} patient={ctx.patient} findings={ctx.findings}
        interactive={!sweeping && !howTo.open} reduced={ctx.reducedMotion} glance={glance} onFrame={onFrame} onTest={test} onKey={onKey}
      />
    </section>
  ) : (
    <section class="vf__plots" ref={plotsRef}>
      <div class="vf__plots-row" dir="ltr">{printout('OS', true)}{printout('OD', true)}</div>
      <p class="vf__plots-note">{t.plotsNote}<span class="vf__plots-key"> · <bdi><Kbd>G</Kbd> {t.plotsKey}</bdi></span></p>
    </section>
  );

  return (
    <VfLocale.Provider value={locale}>
      <GuideShell
        ctx={ctx} class={`vf vf--${phase}${ctx.reducedMotion ? ' is-reduced' : ''}`} rootRef={rootRef} onKeyDown={onShellKey}
        title={t.title} icon="visual-fields"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial reducedMotion={ctx.reducedMotion} onClose={() => { howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
        eye={{ value: eye, onChange: switchEye }}
        action={action} secondary={secondary} onRecord={record}
        status={status} view={viewSlot} controlsLabel={t.controls} busy={phase === 'debrief'}
        overlay={phase === 'debrief' && scores ? (
          <Review ctx={ctx} work={work.current} picks={picks} loc={loc} truthLoc={truthLoc} scores={scores} view={view} onView={() => setView((v) => (v === 'grey' ? 'numeric' : 'grey'))} onDone={finish} />
        ) : null}
      >
        {phase === 'test' ? (
          <>
            <div class="vf-printwrap">
              {printout(eye, false)}
              <div class="vf-viewtoggle" role="group" aria-label={t.printView} dir={guideDir(locale)}>
                <button type="button" class={view === 'grey' ? 'is-on' : ''} aria-pressed={view === 'grey'} onClick={() => { setView('grey'); play('click'); }}>{t.grey}</button>
                <button type="button" class={view === 'numeric' ? 'is-on' : ''} aria-pressed={view === 'numeric'} onClick={() => { setView('numeric'); play('click'); }}>{t.numeric}</button>
              </div>
            </div>
            <Console
              mode={mode} onMode={changeMode}
              offset={offset} onOffset={(v) => { setOffset(v); play('dial', { volume: 0.5, pitch: 0.8 + v / 20 }); }}
              sweeping={sweeping} busy={busy} remaining242={remaining242} sweepLeft={runner.queued().length}
              onSweep={sweep} onStop={stop} stimRef={stimRef} meterRef={meterRef}
            />
          </>
        ) : (
          <InterpretPane eye={eye} picks={picks} loc={loc} practice={practice} showPathway={pathwayShown} onPick={pickPattern} onLoc={pickLoc} />
        )}
      </GuideShell>
    </VfLocale.Provider>
  );
}
