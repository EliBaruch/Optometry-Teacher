/**
 * Visual acuity / pinhole exam: projector chart (as the patient sees it), patient with a hand-held
 * occluder, projector remote. One component serves both TestIds; `variant` switches the pinhole
 * workflow on. Built in ui-kit's GuideShell (docs/DESIGN_SYSTEM.md, "Mini-game guidance"): the steps
 * below are the only source of what the player is told to do next.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_UNITS, EYES, formatAcuity, formatDistance, pickStrings, snellen,
  type Eye, type MiniGameContext, type MiniGameResult, type SfxId,
} from '@core';
import { GuideShell, buildGuide, guideDir, guideTarget, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput } from '@ui-kit';
import type { AvatarExpression } from '@render';
import { SpeechBubble, Icon, Kbd } from '@ui-kit';
import { canUseOptotype, chartLines, defaultOptotype, expectedLevel, lineSymbols, levelLabel, type ChartKind, type Optotype } from './charts';
import { acuityChallenge, pinholeChallenge } from './challenge';
import { LowVisionCard } from './LowVision';
import { LOW_VISION } from './notation';
import { binocularLogmar, effectiveLogmar, pinholeLogmar, viewBlur, type OpenEyes } from './optics';
import { ChallengeCard, ChartedReview, Tutorial } from './Overlays';
import { PatientPane } from './PatientPane';
import { Projector } from './Projector';
import { readLine, type Mood } from './reader';
import { PinholeFlip, ProjectorControls, Remote, VerdictPicker, type Verdict } from './Remote';
import { pinholeExpected, reportAcuity, reportPinhole } from './report';
import { combineAcuity, scorePinhole, scoreRecord, type AcuityRecord, type PinholeEyeResult, type RecordScore, type Slot } from './scoring';
import {
  buildRecord, fullIn, ladderRead, LADDER_MIN, levelText, logKey, notationIn, openFor, provenThreshold, topLineMissed, type LevelLog,
} from './session';
import { stepsFor, tutorialKey, type Variant } from './steps';
import { LocaleCtx, S } from './strings';

export interface GameProps {
  ctx: MiniGameContext;
  variant: Variant;
  finish(r: MiniGameResult): void;
}

interface SlotRecord {
  rec: AcuityRecord | null;
  /** the charted line in the player's units, e.g. "6/12 −1" */
  notation: string;
  /** with logMAR on ETDRS, for the review */
  full: string;
  pinhole: boolean;
  verdict?: Verdict;
}

interface Outcome {
  accuracy: number;
  perfect: boolean;
  timeMs: number;
  summary: { label: string; value: string; ok: boolean | null }[];
  notes: string[];
  stamp: string[];
}

const MOOD_FACE: Record<Mood, AvatarExpression> = { confident: 'neutral', hesitant: 'squint', struggling: 'squint', lost: 'worried' };
const SLOT_SALT: Record<Slot, number> = { OD: 0, OS: 7919, OU: 104729 };
const fellowOf = (e: Eye): Eye => (e === 'OD' ? 'OS' : 'OD');

export function Game({ ctx, variant, finish }: GameProps) {
  const loc = ctx.locale;
  const units = ctx.units ?? DEFAULT_UNITS;
  const t = pickStrings(S, loc);
  const VERDICT_WORD = t.verdictWord;
  const f = ctx.findings;
  const age = ctx.patient.age;
  const isPH = variant === 'pinhole';
  const practice = ctx.mode === 'practice';
  const seed = useMemo(() => ctx.rng.int(1, 1_000_000_000), []);
  const rng = useMemo(() => ctx.rng.fork(`va-reader-${variant}`), []);
  const quizRng = useMemo(() => ctx.rng.fork(`va-quiz-${variant}`), []);
  const required: Eye[] = ['OD', 'OS'];
  /** The "pinhole not needed" line: 6/7.5 or 20/25. */
  const limit = snellen(25, units);

  const [slot, setSlot] = useState<Slot>('OD');
  const [lastEye, setLastEye] = useState<Eye>('OD');
  const [open, setOpen] = useState<OpenEyes>(isPH ? openFor('OD') : { OD: true, OS: true });
  const [chart, setChart] = useState<ChartKind>('snellen');
  const [optotype, setOptotype] = useState<Optotype>(() => defaultOptotype(age));
  const lines = chartLines(chart);
  const scLevel = (eye: Eye, kind: ChartKind = chart) => Math.max(LADDER_MIN, expectedLevel(chartLines(kind), f.va[eye].uncorrected));
  const [level, setLevel] = useState(() => (isPH ? scLevel('OD') : 0));
  const [pinholeOn, setPinholeOn] = useState(false);
  const [records, setRecords] = useState<Partial<Record<Slot, SlotRecord>>>({});
  const [verdicts, setVerdicts] = useState<Partial<Record<Eye, Verdict>>>({});
  const [speech, setSpeech] = useState<{ text: string; mood: Mood; n: number }>(() => ({
    text: isPH ? t.startPinhole : t.startAcuity,
    mood: 'confident', n: 0,
  }));
  const [fingers, setFingers] = useState(2);
  const [phase, setPhase] = useState<'exam' | 'quiz' | 'review'>('exam');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, tutorialKey(variant));
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chartRec = useRecordOnce(ctx, finish);
  const [, setTick] = useState(0);
  const logs = useRef(new Map<string, LevelLog>());
  const marks = useRef(new Map<string, Map<number, boolean[]>>());
  const t0 = useRef(performance.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const quizOk = useRef<boolean | null>(null);
  const busy = howTo.open || phase !== 'exam';

  const play = (id: SfxId, opts?: { volume?: number; pitch?: number }) => {
    try {
      ctx.audio.play(id, opts);
    } catch {
      /* audio never breaks the game */
    }
  };
  const ph = isPH && pinholeOn;
  const condKey = `${slot}|${logKey(open, chart, ph)}`;
  const markKey = `${condKey}|${optotype}`;
  const blur = useMemo(() => viewBlur(f, open, ph), [f, open.OD, open.OS, ph]);
  const symbolsSeed = seed + SLOT_SALT[slot];
  /** The readings of one eye taken the right way: that eye open, the other covered (and through the pinhole for PH). */
  const logOf = (s: Slot, pinhole: boolean) => logs.current.get(`${s}|${logKey(openFor(s), chart, pinhole)}`);

  // ── actions ──────────────────────────────────────────────────────────────
  const changeLevel = (next: number) => {
    const v = Math.max(LADDER_MIN, Math.min(lines.length - 1, next));
    if (v === level || busy) return;
    setLevel(v);
    play('dial', { volume: 0.55, pitch: 0.8 + (v - LADDER_MIN) / 30 });
  };

  const toggleEye = (e: Eye) => {
    if (busy) return;
    const nowCovered = open[e];
    setOpen((o) => ({ ...o, [e]: !o[e] }));
    play(nowCovered ? 'lens-click' : 'whoosh', { volume: nowCovered ? 0.8 : 0.35, pitch: e === 'OD' ? 1 : 1.1 });
  };

  const swapOccluder = () => {
    if (isPH || busy) return;
    if (open.OD !== open.OS) setOpen({ OD: !open.OD, OS: !open.OS });
    else if (open.OD) setOpen(slot === 'OS' ? { OD: false, OS: true } : { OD: true, OS: false });
    else setOpen({ OD: true, OS: true });
    play('lens-click');
  };

  /** The occluder where the step asks for it (the pinned action of the "cover the other eye" step). */
  const setOccluderFor = (e: Eye) => {
    if (busy) return;
    setOpen(openFor(e));
    play('lens-click');
  };

  const selectSlot = (s: Slot) => {
    if (s === slot || busy) return;
    setSlot(s);
    if (s !== 'OU') setLastEye(s);
    play('select', { volume: 0.6 });
    if (isPH) {
      setOpen(openFor(s));
      setPinholeOn(false);
      setLevel(scLevel(s as Eye));
      setSpeech({ text: t.swapPaddle, mood: 'confident', n: speech.n + 1 });
    } else if (s !== 'OU' && !records[s]) {
      // a fresh eye starts at the top of the chart; the occluder is the player's to move (a step says so)
      setLevel(0);
      setSpeech({ text: t.whichNext, mood: 'confident', n: speech.n + 1 });
    }
  };

  const togglePinhole = () => {
    if (!isPH || busy) return;
    setPinholeOn((v) => !v);
    play('lens-click', { pitch: pinholeOn ? 0.9 : 1.3 });
    play('whoosh', { volume: 0.25 });
  };

  const ask = () => {
    if (busy) return;
    const eff = effectiveLogmar(f, open, ph);
    const log = logs.current.get(condKey) ?? new Map<number, { passed: boolean; nCorrect: number; n: number }>();
    logs.current.set(condKey, log);
    const n = speech.n + 1;
    if (level < 0) {
      const r = ladderRead(level, eff, rng, loc);
      if (eff !== null) log.set(level, { passed: r.passed, nCorrect: r.passed ? 1 : 0, n: 1 });
      if (r.fingers) setFingers(r.fingers);
      setSpeech({ text: r.text, mood: r.mood, n });
      play(level <= -3 ? 'flashlight' : 'whoosh', { volume: 0.5 });
      return;
    }
    const symbols = lineSymbols(chart, optotype, level, symbolsSeed);
    const r = readLine({
      lines, index: level, symbols, trueLogmar: eff, optotype, age,
      knowsOptotype: canUseOptotype(age, optotype), difficulty: ctx.difficulty, rng, locale: loc,
    });
    if (r.kind === 'read' || r.kind === 'cannot') {
      log.set(level, { passed: r.passed, nCorrect: r.nCorrect, n: symbols.length });
      const m = marks.current.get(markKey) ?? new Map<number, boolean[]>();
      m.set(level, r.correct);
      marks.current.set(markKey, m);
    }
    setSpeech({ text: r.text, mood: r.mood, n });
    setTick((x) => x + 1);
    if (r.kind === 'read' && r.passed) play('tick', { volume: 0.5, pitch: 1.2 });
    else play('pop', { volume: 0.4, pitch: 0.8 });
  };

  const burstAt = (el: Element | null | undefined, kind: 'sparks' | 'stars' = 'sparks') => {
    const r = el?.getBoundingClientRect();
    if (r && !ctx.reducedMotion) ctx.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind, count: 14, color: '#5c87ff' });
  };

  /** Chart the line on the dial for the slot on the instrument (the pinned step action). */
  const chartLine = () => {
    if (busy) return;
    const log = logs.current.get(condKey);
    let entry: SlotRecord;
    if (isPH) {
      const v = verdicts[slot as Eye];
      if (!v) return;
      if (v === 'not-needed') entry = { rec: null, notation: '—', full: '—', pinhole: false, verdict: v };
      else {
        const rec = buildRecord(slot, chart, level, open, log, lines.length);
        entry = { rec, notation: notationIn(lines, level, log, units), full: fullIn(lines, level, log, chart, units), pinhole: ph, verdict: v };
      }
    } else {
      const rec = buildRecord(slot, chart, level, open, log, lines.length);
      entry = { rec, notation: notationIn(lines, level, log, units), full: fullIn(lines, level, log, chart, units), pinhole: false };
    }
    setRecords((r) => ({ ...r, [slot]: entry }));
    play('stamp', { volume: 0.7 });
    burstAt(rootRef.current?.querySelector('[data-testid="guide-action"]'));
    // No automatic eye change: the shell offers "Go to the left eye" as the next action.
  };

  const unchart = (s: Slot, keepVerdict = false) => {
    if (busy) return;
    setRecords((r) => {
      const n = { ...r };
      delete n[s];
      return n;
    });
    if (isPH && s !== 'OU' && !keepVerdict) {
      setVerdicts((d) => {
        const n = { ...d };
        delete n[s];
        return n;
      });
    }
    play('back', { volume: 0.5 });
  };

  const changeChart = (k: ChartKind) => {
    // Keep pointing at the same acuity on the new chart.
    const cur = levelLabel(lines, level).value;
    const nl = chartLines(k);
    let best = 0;
    if (level < 0) best = level;
    else nl.forEach((l, i) => Math.abs(l.logmar - cur) < Math.abs(nl[best]!.logmar - cur) && (best = i));
    setChart(k);
    setLevel(best);
    play('flashlight', { volume: 0.4 });
  };

  const changeOptotype = (o: Optotype) => {
    setOptotype(o);
    play('lens-click', { pitch: 0.85 });
  };

  // ── scoring ──────────────────────────────────────────────────────────────
  const truthFor = (s: Slot) => (s === 'OU' ? binocularLogmar(f.va.OD.uncorrected, f.va.OS.uncorrected) : f.va[s].uncorrected);
  const elapsed = () => Math.max(0, Math.round(performance.now() - t0.current - howTo.heldMs()));

  /** Works with anything charted, nothing included: an eye not charted scores as not done. */
  const evaluate = (): Outcome => {
    const timeMs = elapsed();
    if (!isPH) {
      const recs = required.flatMap((s) => (records[s]?.rec ? [records[s]!.rec!] : []));
      const scores: RecordScore[] = recs.map((r) => scoreRecord(r, truthFor(r.slot), chartLines(r.chart), loc));
      const c = combineAcuity(scores, required, timeMs, recs);
      const extra = records.OU?.rec ? [records.OU] : [];
      return {
        accuracy: c.accuracy, perfect: c.perfect, timeMs,
        summary: [
          ...required.map((s) => {
            const sc = scores.find((x) => x.slot === s);
            return { label: t.vaScLabel(s), value: `${records[s]?.notation ?? t.notCharted}  ·  ${t.trueWord} ${formatAcuity(truthFor(s), units)}`, ok: !!sc && sc.steps === 0 && sc.occlusionOk };
          }),
          ...extra.map((r) => ({ label: t.vaScLabel('OU'), value: r!.notation, ok: null })),
        ],
        notes: scores.flatMap((s) => s.notes.map((n) => `${s.slot}: ${n}`)),
        stamp: [...required, ...(records.OU ? (['OU'] as Slot[]) : [])].map((s) => `${s}  ${records[s]?.full ?? t.notCharted}`),
      };
    }
    const results: PinholeEyeResult[] = [];
    const notes: string[] = [];
    const summary: Outcome['summary'] = [];
    const callOf = (r: SlotRecord) => (r.verdict === 'not-needed' ? t.notNeeded : `${r.notation} ${VERDICT_WORD[r.verdict!]}`);
    for (const eye of EYES) {
      const r = records[eye];
      const truth = pinholeExpected(f, eye);
      const trueTxt = truth === 'not-needed' ? t.notNeeded : `${formatAcuity(pinholeLogmar(f, eye), units)} ${VERDICT_WORD[truth]}`;
      if (!r) {
        results.push({ eye, verdictCorrect: false, steps: null });
        summary.push({ label: t.phLabel(eye), value: `${t.notCharted}  ·  ${t.trueWord} ${trueTxt}`, ok: false });
        continue;
      }
      const verdictCorrect = r.verdict === truth;
      let steps: number | null = null;
      if (truth === 'not-needed' && verdictCorrect) steps = 0;
      else if (r.rec && r.pinhole && r.rec.read) steps = Math.abs(r.rec.level - expectedLevel(chartLines(r.rec.chart), pinholeLogmar(f, eye)));
      results.push({ eye, verdictCorrect, steps });
      summary.push({ label: t.phLabel(eye), value: `${callOf(r)}  ·  ${t.trueWord} ${trueTxt}`, ok: verdictCorrect && steps === 0 });
      if (!verdictCorrect) notes.push(t.noteWrongCall(eye, VERDICT_WORD[truth]));
      if (r.rec && !r.pinhole) notes.push(t.noteNoPinhole(eye));
      else if (r.rec && !r.rec.read) notes.push(t.noteNotRead(eye));
      else if (steps !== null && steps > 0) notes.push(t.noteOff(eye, steps));
    }
    const c = scorePinhole(results, timeMs);
    const stampOf = (e: Eye) => {
      const r = records[e];
      return `${t.phLabel(e)}  ${!r ? t.notCharted : r.verdict === 'not-needed' ? t.notNeeded : `${r.full} ${VERDICT_WORD[r.verdict!]}`}`;
    };
    return { accuracy: c.accuracy, perfect: c.perfect, timeMs, summary, notes, stamp: EYES.map(stampOf) };
  };

  const resultOf = (o: Outcome, quiz: boolean | null): MiniGameResult => {
    let accuracy = o.accuracy;
    let perfect = o.perfect;
    if (practice && quiz !== null) {
      accuracy = 0.75 * accuracy + 0.25 * (quiz ? 1 : 0);
      perfect = perfect && quiz;
    }
    return {
      testId: isPH ? 'pinhole' : 'visual-acuity',
      accuracy: Math.round(Math.max(0, Math.min(1, accuracy)) * 1000) / 1000,
      timeMs: o.timeMs,
      findings: isPH ? reportPinhole(f, ctx.patient, loc) : reportAcuity(f, ctx.patient, loc),
      perfect,
    };
  };

  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". */
  const recordFindings = () => {
    if (busy) return;
    const o = evaluate();
    setOutcome(o);
    play('reveal');
    if (o.perfect) {
      burstAt(rootRef.current?.querySelector('[data-testid="guide-record"]'), 'stars');
      play('sparkle');
    }
    // The result is final here and goes to the chart now; what follows only explains.
    chartRec.record(resultOf(o, null));
    setPhase(practice ? 'quiz' : 'review');
  };
  /** The review's one Done. In practice the quiz may still amend the score. */
  const finishReview = () => {
    if (outcome) chartRec.finish(resultOf(outcome, quizOk.current));
  };

  const challenge = useMemo(() => (outcome && practice ? (isPH ? pinholeChallenge(f, loc, units) : acuityChallenge(f, quizRng, loc, units)) : null), [outcome]);

  // ── keyboard ─────────────────────────────────────────────────────────────
  /** Enter: press the pinned step action, so a blocked one explains itself the same way as a click. */
  const primary = () => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click();
  const onKey = (e: KeyboardEvent) => {
    if (busy || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tg = e.target as HTMLElement | null;
    const ownsArrows = !!tg?.closest?.('input, [role="slider"]');
    const onControl = ownsArrows || !!tg?.closest?.('button, [role="radio"], [role="tab"]');
    const k = e.key;
    if (k === 'ArrowUp' && !ownsArrows) changeLevel(level - 1);
    else if (k === 'ArrowDown' && !ownsArrows) changeLevel(level + 1);
    else if (k === ' ' && !onControl) ask();
    else if (k === 'Enter' && !onControl) primary();
    else if (k === 'c' || k === 'C') swapOccluder();
    else if (k === 'p' || k === 'P') togglePinhole();
    else return;
    e.preventDefault();
  };
  // After a mouse/touch click on an instrument control, hand focus back to the instrument
  // so the line / read / action keys keep working (keyboard activations keep focus).
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const refocus = (e: MouseEvent) => {
      const tg = e.target as HTMLElement | null;
      if (e.detail > 0 && tg?.closest('button') && tg.closest('.lm-guide__panel, .va-view')) el.focus({ preventScroll: true });
    };
    el.addEventListener('click', refocus);
    return () => el.removeEventListener('click', refocus);
  });
  useEffect(() => {
    if (!howTo.open) rootRef.current?.focus({ preventScroll: true });
  }, [howTo.open]);
  const closeTutorial = () => {
    howTo.close();
    play('click');
  };

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate
  const lineNow = levelText(lines, level, units);
  const thresholdOf = (s: Slot, pinhole: boolean) => provenThreshold(logOf(s, pinhole), lines.length);
  const readDetail = (log: LevelLog | undefined, start: string, off: string) =>
    topLineMissed(log) ? off
      : log && [...log.values()].some((x) => x.passed) ? t.detailReadDown
        : log && log.size ? t.detailReadUp
          : start;
  const acuitySteps = (e: Eye): GuideStepInput[] => {
    const charted = !!records[e];
    const fellow = fellowOf(e);
    const log = logOf(e, false);
    const thr = thresholdOf(e, false);
    const thrText = thr === null ? undefined : levelText(lines, thr, units);
    return [
      { id: `${e}:occlude`, eye: e, label: t.stepOcclude(e, fellow), detail: t.detailOcclude(e, fellow, !!records[fellow]), done: charted || (open[e] && !open[fellow]) },
      { id: `${e}:read`, eye: e, label: t.stepRead, detail: readDetail(log, t.detailReadStart, t.detailReadOff), done: charted || thr !== null, value: thrText },
      { id: `${e}:chart`, eye: e, label: t.stepChart, detail: thrText ? t.detailChart(e, thrText) : t.detailReadDown, done: charted, value: records[e]?.notation },
    ];
  };
  const pinholeSteps = (e: Eye): GuideStepInput[] => {
    const charted = !!records[e];
    const v = verdicts[e];
    const log = logOf(e, true);
    const thr = thresholdOf(e, true);
    const thrText = thr === null ? undefined : levelText(lines, thr, units);
    const sc = formatAcuity(f.va[e].uncorrected, units);
    const verdict: GuideStepInput = { id: `${e}:verdict`, eye: e, label: t.stepVerdict, detail: t.detailVerdict(sc, thrText ?? '—', limit), done: !!v, value: v ? VERDICT_WORD[v] : undefined };
    const chartIt: GuideStepInput = {
      id: `${e}:chart`, eye: e, label: t.stepChartPh, done: charted, value: records[e] ? (records[e]!.verdict === 'not-needed' ? t.notNeeded : records[e]!.notation) : undefined,
      detail: v === 'not-needed' ? t.detailChartPhNone : thrText ? t.detailChartPh(thrText) : t.detailReadDown,
    };
    if (v === 'not-needed') return [verdict, chartIt];
    return [
      { id: `${e}:flip`, eye: e, label: t.stepFlip, detail: t.detailFlip(fellowOf(e)), done: charted || thr !== null || (slot === e && pinholeOn) },
      { id: `${e}:ph`, eye: e, label: t.stepPh, detail: readDetail(log, t.detailPhStart(sc), t.detailPhOff), done: charted || thr !== null, value: thrText },
      verdict,
      chartIt,
    ];
  };
  const ouStep: GuideStepInput = { id: 'OU:chart', eye: 'OU', label: t.stepOU, detail: t.detailOU, optional: true, done: !!records.OU, value: records.OU?.notation };
  const eyeNow: Eye = slot === 'OU' ? lastEye : slot;
  const guide = buildGuide({
    steps: [...EYES.flatMap(isPH ? pinholeSteps : acuitySteps), ...(isPH ? [] : [ouStep])],
    eye: eyeNow,
    current: slot === 'OU' ? 'OU:chart' : undefined,
  });
  const cur = guide.current?.id ?? null;

  // ── the pinned step action of this state
  const askAction = (step?: string): GuideAction => ({
    label: level < 0 ? t.actTest(t.lowVisionShort[LOW_VISION[-1 - level]!.code]) : t.actAsk(lineNow),
    icon: 'eye', step, onPress: ask,
  });
  const eyeDone = slot !== 'OU' && guide.steps.filter((s) => s.eye === slot && !s.optional).every((s) => s.done);
  let action: GuideAction | null = null;
  let secondary: GuideAction | null = null;
  if (slot === 'OU') {
    action = { label: t.actChart('OU', lineNow), icon: 'check', step: 'OU:chart', blocked: open.OD && open.OS ? null : t.blockedOU, onPress: chartLine };
    secondary = askAction();
  } else if (eyeDone) {
    action = null; // the shell offers "Go to the left eye (OS)", or Record
    secondary = { label: t.reChart(isPH ? t.phLabel(slot) : slot), icon: 'refresh', onPress: () => unchart(slot) };
  } else if (!isPH) {
    const e = slot;
    if (cur === `${e}:occlude`) action = { label: t.actOcclude(e, fellowOf(e)), icon: 'eye', step: `${e}:occlude`, onPress: () => setOccluderFor(e) };
    else if (cur === `${e}:read`) action = askAction(`${e}:read`);
    else {
      action = { label: t.actChart(e, lineNow), icon: 'check', step: `${e}:chart`, needs: [`${e}:occlude`, `${e}:read`], onPress: chartLine };
      secondary = askAction();
    }
  } else {
    const e = slot;
    const v = verdicts[e];
    const phId = t.phLabel(e);
    const chartAction: GuideAction = {
      label: v === 'not-needed' ? t.actChartPhNone(phId) : v ? t.actChartPh(phId, lineNow, VERDICT_WORD[v]) : t.actChart(phId, lineNow),
      icon: 'check', step: `${e}:chart`, needs: v === 'not-needed' ? [`${e}:verdict`] : [`${e}:ph`, `${e}:verdict`], onPress: chartLine,
    };
    if (cur === `${e}:flip`) action = { label: t.actFlip, icon: 'pinhole', step: `${e}:flip`, onPress: togglePinhole };
    else if (cur === `${e}:ph`) action = askAction(`${e}:ph`);
    else {
      action = chartAction;
      if (v !== 'not-needed') secondary = askAction();
    }
  }

  // ── view ─────────────────────────────────────────────────────────────────
  const dir = guideDir(loc);
  const covered: OpenEyes = { OD: !open.OD, OS: !open.OS };
  const slots: Slot[] = isPH ? ['OD', 'OS'] : ['OD', 'OS', 'OU'];
  const curMarks = marks.current.get(markKey) ?? new Map<number, boolean[]>();
  const occluderHint = isPH
    ? t.hintPinhole(fellowOf(eyeNow), ph)
    : open.OD && open.OS ? t.hintBothOpen : !open.OD && !open.OS ? t.hintBothCovered : t.hintOneCovered(open.OD ? 'OS' : 'OD', open.OD ? 'OD' : 'OS');
  const occluderOk = isPH || (slot === 'OU' ? open.OD && open.OS : open[slot] && !open[fellowOf(slot)]);
  const lineIds = isPH ? [`${eyeNow}:ph`, `${eyeNow}:chart`] : [`${eyeNow}:read`, `${eyeNow}:chart`, 'OU:chart'];

  const view = (
    <section class="va-view" aria-label={ph ? t.throughPinhole : t.patientView}>
      <div class="va-bezel">
        <div class="va-screen">
          <Projector
            kind={chart}
            optotype={optotype}
            seed={symbolsSeed}
            index={Math.max(0, level)}
            blur={blur}
            marks={curMarks}
            pinhole={ph}
            reducedMotion={ctx.reducedMotion}
            onPick={(i) => changeLevel(i)}
          />
          {level < 0 && <LowVisionCard level={level} fingers={fingers} near={formatDistance(1, units, loc)} />}
        </div>
        <div class="va-bezel__pov" aria-hidden="true" dir={dir}>{ph ? t.throughPinhole : t.patientView}</div>
      </div>
      <div class="va-patient">
        <div class="va-patient__who" {...(isPH ? {} : guideTarget(`${eyeNow}:occlude`))}>
          <PatientPane
            patient={{ ...ctx.patient, avatar: { ...ctx.patient.avatar, glasses: 'none' } }}
            covered={covered}
            pinholeEye={ph ? eyeNow : null}
            expression={!open.OD && !open.OS ? 'surprised' : MOOD_FACE[speech.mood]}
            reducedMotion={ctx.reducedMotion}
            onToggleEye={isPH ? null : toggleEye}
          />
        </div>
        <div class="va-patient__talk" dir={dir}>
          <SpeechBubble key={speech.n} text={speech.text} speaker={ctx.patient.name.split(' ')[0]} tail={loc === 'he' ? 'right' : 'left'} voice={false} speed={62} class="va-bubble" />
          <div class={`va-occhint${occluderOk ? '' : ' is-warn'}`}>
            <Icon name={occluderOk ? 'eye' : 'warning'} size={14} /> <bdi>{occluderHint}</bdi>
            {!isPH && <Kbd>C</Kbd>}
          </div>
        </div>
      </div>
    </section>
  );

  const shownOf = (s: Slot) => {
    const r = records[s];
    if (!r) return '—';
    if (!isPH) return r.notation;
    return r.verdict === 'not-needed' ? t.notNeeded : `${r.notation} · ${VERDICT_WORD[r.verdict!]}`;
  };
  const status = (
    <div class="va-status" dir="ltr" aria-label={t.recorded}>
      {slots.map((s) => (
        <span key={s} class={`va-status__e${records[s] ? ' is-done' : ''}${slot === s ? ' is-cur' : ''}`}>
          <b>{isPH ? t.phLabel(s) : s}</b> <bdi>{shownOf(s)}</bdi>
        </span>
      ))}
    </div>
  );

  return (
    <LocaleCtx.Provider value={loc}>
      <GuideShell
        ctx={ctx} class={`va-root${ctx.reducedMotion ? ' is-reduced' : ''}`} rootRef={rootRef} onKeyDown={onKey}
        title={isPH ? t.titlePinhole : t.titleAcuity} icon={isPH ? 'pinhole' : 'visual-acuity'}
        guide={guide}
        howTo={howTo} tutorial={<Tutorial steps={stepsFor(variant, loc, limit)} onClose={closeTutorial} />}
        eye={{ value: eyeNow, onChange: (e) => selectSlot(e) }}
        action={action} secondary={secondary} onRecord={recordFindings}
        status={status} view={view} controlsLabel={t.controls} busy={phase !== 'exam'}
        overlay={
          phase === 'quiz' && outcome && challenge ? (
            <ChallengeCard
              challenge={challenge}
              summary={outcome.summary}
              notes={outcome.notes}
              onAnswer={(ok) => {
                quizOk.current = ok;
                if (ok) {
                  play('success');
                  burstAt(rootRef.current?.querySelector('.va-quiz__prompt'), 'stars');
                } else {
                  play('fail');
                  if (!ctx.reducedMotion) ctx.fx.shake(0.3, 220);
                }
              }}
              onDone={finishReview}
            />
          ) : phase === 'review' && outcome ? <ChartedReview lines={outcome.stamp} onDone={finishReview} /> : null
        }
      >
        <div class="va-remotewrap" {...guideTarget(...lineIds)}>
          <Remote
            lines={lines}
            level={level}
            chart={chart}
            units={units}
            disabled={busy}
            reference={isPH ? t.reference(formatAcuity(f.va[eyeNow].uncorrected, units)) : undefined}
            onLevel={changeLevel}
          />
        </div>
        {isPH && (
          <div class="va-flipwrap" {...guideTarget(`${eyeNow}:flip`)}>
            <PinholeFlip on={pinholeOn} disabled={busy} onToggle={togglePinhole} />
          </div>
        )}
        {isPH && (
          <div class="va-verdictwrap" {...guideTarget(`${eyeNow}:verdict`)}>
            <VerdictPicker
              slot={eyeNow}
              verdict={verdicts[eyeNow] ?? null}
              limit={limit}
              disabled={busy}
              onVerdict={(v) => {
                setVerdicts((d) => ({ ...d, [eyeNow]: v }));
                // a new call on a charted eye takes its chart entry back: the "chart" step asks for it again
                if (records[eyeNow] && records[eyeNow]!.verdict !== v) unchart(eyeNow, true);
                play('select');
              }}
            />
          </div>
        )}
        {!isPH && (
          <button type="button" class={`va-ou${slot === 'OU' ? ' is-on' : ''}${records.OU ? ' is-done' : ''}`} aria-pressed={slot === 'OU'}
            onClick={() => selectSlot(slot === 'OU' ? lastEye : 'OU')} disabled={busy} data-testid="va-slot-OU">
            <Icon name={records.OU ? 'check' : 'users'} size={16} />
            <span>{t.ouToggle}</span>
            {records.OU && <b dir="ltr">{records.OU.notation}</b>}
          </button>
        )}
        <ProjectorControls chart={chart} optotype={optotype} disabled={busy} pinhole={isPH} onChart={changeChart} onOptotype={changeOptotype} />
      </GuideShell>
    </LocaleCtx.Provider>
  );
}
