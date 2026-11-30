import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, otherEye, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult, type SfxId } from '@core';
import { GuideShell, GuideWhy, Kbd, SpeechBubble, buildGuide, guideDir, guideTarget, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput } from '@ui-kit';
import { PatientAvatar } from '@render';
import { Card } from './Card';
import { Dial } from './Dial';
import { ClassGlyph } from './ClassGlyph';
import { Review, type EyeWork } from './Review';
import { Tutorial } from './Tutorial';
import {
  createMask, maskCount, paintStroke, scoreEye, scoreExam, type AmslerClass, type EyeScore,
} from './geometry';
import { buildChallenge, patientSays } from './practice';
import { reportFor } from './report';
import { T } from './strings';

type Phase = 'exam' | 'challenge' | 'debrief';

const TUT_KEY = 'lumen.amsler.tutorial.v1';

const CLASS_OPTIONS: { id: AmslerClass; key: string }[] = [
  { id: 'normal', key: '1' },
  { id: 'metamorphopsia', key: '2' },
  { id: 'scotoma', key: '3' },
];

export interface AmslerGameProps {
  ctx: MiniGameContext;
  done: MiniGameDone;
}

export function AmslerGame({ ctx, done }: AmslerGameProps) {
  const loc = ctx.locale;
  const t = T(loc);
  const EYE_NAME = t.eyeName;
  const t0 = useRef(performance.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const work = useRef<Record<Eye, EyeWork>>({
    OD: { asked: false, cls: null, mask: createMask(), version: 0, history: [] },
    OS: { asked: false, cls: null, mask: createMask(), version: 0, history: [] },
  });
  const [, setTick] = useState(0);
  /** A phone-width stage: the patient's portrait shrinks so the words and the report buttons fit together. */
  const [compact, setCompact] = useState(false);
  const rerender = () => setTick((n) => n + 1);
  const [eye, setEye] = useState<Eye>('OD');
  const [view, setView] = useState<'patient' | 'card'>('patient');
  const [tool, setTool] = useState<'paint' | 'erase'>('paint');
  const [brush, setBrush] = useState(1.5);
  const [rippleKey, setRippleKey] = useState(0);
  const [phase, setPhase] = useState<Phase>('exam');
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [scores, setScores] = useState<Record<Eye, EyeScore> | null>(null);
  const [examTime, setExamTime] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  /** Margin labels on the grid: visual-field sides (nasal/temporal) for the eye under test. */
  const sideLabels: 'field' | 'patient' = 'field';
  const lastTick = useRef(0);
  /** CSS selector to focus after the next render (keeps keyboard users inside the game). */
  const focusNext = useRef<string | null>(null);
  const requestFocus = (sel: string) => {
    focusNext.current = sel;
  };

  const practice = ctx.mode === 'practice';
  const challenge = useMemo(() => (practice ? buildChallenge(ctx.findings, ctx.rng.fork('amsler-challenge'), loc) : null), []);
  // Subtler perception at higher difficulty: the player must look harder.
  const strength = 1 - 0.45 * Math.max(0, Math.min(1, ctx.difficulty));
  const w = work.current[eye];
  const finding = ctx.findings.amsler[eye] ?? { result: 'normal' as const };
  const play = (id: SfxId, opts?: { volume?: number; pitch?: number }) => {
    try {
      ctx.audio.play(id, opts);
    } catch {
      /* audio never breaks the game */
    }
  };
  const exam = phase === 'exam' && !howTo.open;

  const ask = () => {
    if (!exam) return;
    const fresh = !w.asked;
    w.asked = true;
    setView('patient');
    setRippleKey((k) => k + 1);
    play('lens-click');
    if (fresh) {
      play('whoosh', { volume: 0.35 });
      requestFocus('.amsler-card__canvas');
    }
    rerender();
  };

  const switchEye = (e: Eye) => {
    if (e === eye || !exam) return;
    setEye(e);
    play('lens-click', { pitch: e === 'OD' ? 1 : 1.12 });
    if (work.current[e].asked) setRippleKey((k) => k + 1);
  };

  const onStroke = (ax: number, ay: number, bx: number, by: number, start: boolean) => {
    if (!exam || !w.asked) return;
    if (start) {
      w.history.push(w.mask.slice());
      if (w.history.length > 30) w.history.shift();
    }
    const changed = paintStroke(w.mask, ax, ay, bx, by, brush, tool === 'erase' ? 0 : 1);
    if (changed) {
      w.version++;
      const now = performance.now();
      if (now - lastTick.current > 70) {
        lastTick.current = now;
        play('tick', { volume: 0.08, pitch: tool === 'erase' ? 0.8 : 1.3 + Math.random() * 0.2 });
      }
      rerender();
    }
  };

  const undo = () => {
    const prev = w.history.pop();
    if (!prev) return;
    w.mask.set(prev);
    w.version++;
    play('back', { volume: 0.5 });
    rerender();
  };
  const clear = () => {
    if (!maskCount(w.mask)) return;
    w.history.push(w.mask.slice());
    w.mask.fill(0);
    w.version++;
    play('whoosh', { volume: 0.3 });
    rerender();
  };
  const classify = (c: AmslerClass) => {
    if (!exam) return;
    // Pressing a class before the patient was asked changes nothing: the reason is written beside the buttons.
    if (!w.asked) {
      play('error', { volume: 0.4 });
      return;
    }
    w.cls = c;
    play('select');
    rerender();
  };

  const computeScores = () => {
    const s = {} as Record<Eye, EyeScore>;
    for (const e of EYES) {
      const x = work.current[e];
      // An eye the player never examined has no class and no marks: it scores as not done (see scoreEye).
      s[e] = scoreEye({ truth: ctx.findings.amsler[e] ?? { result: 'normal' }, marked: x.mask, chosen: x.cls });
    }
    return s;
  };

  const resultOf = (s: Record<Eye, EyeScore>, timeMs: number, quizOk: boolean | null): MiniGameResult => {
    const ex = scoreExam(EYES.map((e) => s[e]), timeMs);
    let accuracy = ex.accuracy;
    let perfect = ex.perfect;
    if (quizOk !== null) {
      accuracy = 0.6 * ex.accuracy + 0.4 * (quizOk ? 1 : 0);
      perfect = perfect && quizOk;
    }
    return {
      testId: 'amsler',
      accuracy: Math.round(accuracy * 1000) / 1000,
      timeMs: Math.round(timeMs),
      findings: reportFor(ctx.findings, ctx.patient, loc),
      perfect,
    };
  };
  const quizOk = (id: string | null): boolean | null => (practice && challenge ? (challenge.options.find((o) => o.id === id)?.correct ?? false) : null);

  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". Works with nothing done. */
  const record = () => {
    if (phase !== 'exam') return;
    const s = computeScores();
    const time = Math.max(0, performance.now() - t0.current - howTo.heldMs());
    setScores(s);
    setExamTime(time);
    play('stamp');
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record(resultOf(s, time, null));
    if (challenge) {
      // show the grid the question is about, through the patient's eye
      if (challenge.eye !== eye) setEye(challenge.eye);
      setPhase('challenge');
      requestFocus('[data-testid="amsler-quiz-0"]');
    } else {
      setPhase('debrief');
      play('reveal');
    }
  };

  const answer = (id: string) => {
    if (choice || !challenge || !scores) return;
    setChoice(id);
    const ok = challenge.options.find((o) => o.id === id)?.correct ?? false;
    setEye(challenge.eye);
    if (ok) {
      play('success');
      const r = rootRef.current?.getBoundingClientRect();
      if (r) ctx.fx.floatText(t.floatCorrect, r.left + r.width / 2, r.top + r.height * 0.3, { color: '#5eead4' });
    } else {
      play('fail');
      ctx.fx.shake(ctx.reducedMotion ? 0 : 0.4, 240);
    }
    setPhase('debrief');
    play('reveal');
    const perfect = EYES.every((e) => scores[e].classOk && scores[e].region >= 0.999);
    if (perfect) {
      const r = rootRef.current?.getBoundingClientRect();
      if (r) ctx.fx.burst(r.left + r.width / 2, r.top + r.height * 0.4, { kind: 'sparks', count: 28, color: '#ffd27a' });
      play('sparkle');
    }
  };

  /** The review's one Done. In practice the quiz may still amend the score (never once a host holds the result). */
  const finish = () => {
    if (scores) chart.finish(resultOf(scores, examTime, quizOk(choice)));
  };

  // shortcuts (when focus is inside the game and no card is open)
  const onKey = (e: KeyboardEvent): boolean => {
    if (!exam) return false;
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
        return true;
      }
      return false;
    }
    const k = e.key.toLowerCase();
    if (k === 'v') setView((v) => (v === 'patient' ? 'card' : 'patient'));
    else if (k === 'e') setTool((x) => (x === 'erase' ? 'paint' : 'erase'));
    else if (k === '[') setBrush((b) => Math.max(0.5, b - 0.25));
    else if (k === ']') setBrush((b) => Math.min(4, b + 0.25));
    else if (k === 'a') ask();
    else if (k === '1' || k === '2' || k === '3') classify(CLASS_OPTIONS[Number(k) - 1]!.id);
    else return false;
    e.preventDefault();
    return true;
  };
  /** The shell passes every key that bubbles up; the card, the knob and typing handle their own. */
  const onShellKey = (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement | null;
    if (tg?.closest('.amsler-card__canvas, .amsler-dial__knob, .amsler-review, .amsler-tutorial')) return;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
    onKey(e);
  };

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setCompact(el.clientWidth <= 720);
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  // honour focus requests once the DOM for the new state exists
  useEffect(() => {
    const sel = focusNext.current;
    if (!sel || howTo.open) return;
    const el = rootRef.current?.querySelector<HTMLElement>(sel);
    if (el && !(el as HTMLButtonElement).disabled) {
      focusNext.current = null;
      el.focus({ preventScroll: true });
    }
  });

  const external = { ...(ctx.findings.external ?? {}), eyePatch: otherEye(eye) };
  const abnormalHere = finding.result !== 'normal';
  const speech = !w.asked ? t.speechAsk(EYE_NAME[otherEye(eye)]) : patientSays(finding, loc);

  // ── the step model: the one source of the next-step line, the checklist, the Record gate and the hand-over
  const stepsOf = (e: Eye): GuideStepInput[] => {
    const x = work.current[e];
    const list: GuideStepInput[] = [
      { id: `${e}:ask`, eye: e, label: t.stepAsk, detail: t.detailAsk, done: x.asked },
      { id: `${e}:class`, eye: e, label: t.stepClass, detail: t.detailClass, done: x.asked && x.cls !== null, value: x.cls ? t.classShort[x.cls] : undefined },
    ];
    // A normal grid needs no map; any other class needs the affected area marked.
    if (x.cls && x.cls !== 'normal') {
      list.push({
        id: `${e}:mark`, eye: e, label: t.stepMark, detail: x.cls === 'metamorphopsia' ? t.detailMarkMeta : t.detailMarkScotoma, done: maskCount(x.mask) > 0,
      });
    }
    return list;
  };
  const guide = buildGuide({ steps: EYES.flatMap(stepsOf), eye });

  // ── the pinned step action: asking the patient. Classifying and marking are controls in the panel.
  const action: GuideAction | null = !w.asked
    ? { label: t.askBtn, icon: 'eye', step: `${eye}:ask`, onPress: ask }
    : null;

  const dir = guideDir(loc);
  const status = (
    <div class="amsler-status" dir="ltr">
      {EYES.map((e) => {
        const x = work.current[e];
        return (
          <span key={e} class={`amsler-status__e${stepsOf(e).every((s) => s.done) ? ' is-done' : ''}${e === eye ? ' is-cur' : ''}`}>
            <b>{e}</b>
            <span><bdi>{x.asked && x.cls ? t.classShort[x.cls] : t.statusNone}</bdi></span>
          </span>
        );
      })}
    </div>
  );

  const stage = (
    <section class="amsler-stage">
      <Card
        finding={finding}
        eye={eye}
        perception={w.asked && view === 'patient' ? 1 : 0}
        strength={phase === 'exam' ? strength : 1}
        rippleKey={rippleKey}
        mask={w.mask}
        maskKey={`${eye}:${w.version}`}
        sideLabels={sideLabels}
        locale={loc}
        showTruth={phase === 'debrief'}
        idle={!w.asked}
        tool={tool}
        brush={brush}
        interactive={exam && w.asked}
        reducedMotion={ctx.reducedMotion}
        onStroke={onStroke}
        onStrokeEnd={() => rerender()}
        onKey={onKey}
        onWheelBrush={(d) => setBrush((b) => {
          const nb = Math.max(0.5, Math.min(4, b + d * 0.25));
          if (nb !== b) play('dial', { volume: 0.45, pitch: 0.8 + nb / 6 });
          return nb;
        })}
        label={t.cardLabel(EYE_NAME[eye], w.asked)}
      />
      <div class={`amsler__viewtoggle${w.asked ? '' : ' is-hidden'}`} role="group" aria-label={t.viewAria} aria-hidden={!w.asked}>
        <button type="button" class={view === 'patient' ? 'is-on' : ''} aria-pressed={view === 'patient'} disabled={!w.asked} onClick={() => { setView('patient'); play('lens-click'); }}>{t.viewPatient}</button>
        <button type="button" class={view === 'card' ? 'is-on' : ''} aria-pressed={view === 'card'} disabled={!w.asked} onClick={() => { setView('card'); play('lens-click', { pitch: 0.9 }); }}>{t.viewCard}</button>
      </div>
    </section>
  );

  const askWhy = `amsler-why-${eye}`;
  return (
    <GuideShell
      ctx={ctx} class={`amsler${ctx.reducedMotion ? ' is-reduced' : ''}`} rootRef={rootRef} onKeyDown={onShellKey}
      title={t.title} icon="amsler"
      guide={guide}
      howTo={howTo} tutorial={<Tutorial locale={loc} reducedMotion={ctx.reducedMotion} onClose={() => { howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
      eye={{ value: eye, onChange: switchEye }}
      action={action} onRecord={record}
      status={status} view={stage} controlsLabel={t.controls} busy={phase !== 'exam'}
      overlay={phase !== 'exam' && scores ? (
        <Review ctx={ctx} phase={phase} scores={scores} work={work.current} challenge={challenge} choice={choice} eye={eye} onEye={(e) => setEye(e)} onAnswer={answer} onDone={finish} />
      ) : null}
    >
      <div class="amsler-step" {...guideTarget(`${eye}:class`)}>
        <div class="amsler-patient">
          <div class="amsler-patient__portrait">
            <PatientAvatar
              spec={ctx.patient.avatar}
              age={ctx.patient.age}
              sex={ctx.patient.sex}
              external={external}
              expression={w.asked && abnormalHere ? 'worried' : 'neutral'}
              lookAt={{ x: 0, y: 0.15 }}
              size={compact ? 52 : 84}
              reducedMotion={ctx.reducedMotion}
              label={t.avatarLabel(ctx.patient.name, EYE_NAME[otherEye(eye)])}
            />
          </div>
          <SpeechBubble
            key={`${eye}-${w.asked}`}
            text={speech}
            speaker={ctx.patient.name}
            tail={loc === 'he' ? 'right' : 'left'}
            voice={false}
            speed={70}
            class="amsler-patient__bubble"
          />
        </div>
        <div class="amsler-classes" role="radiogroup" aria-label={t.classAria} dir={dir}>
          {CLASS_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={w.cls === o.id}
              aria-disabled={w.asked ? undefined : 'true'}
              aria-describedby={w.asked ? undefined : askWhy}
              class={`amsler-class${w.cls === o.id ? ' is-on' : ''}${w.asked ? '' : ' is-blocked'}`}
              onClick={() => classify(o.id)}
              data-testid={`amsler-class-${o.id}`}
            >
              <ClassGlyph kind={o.id} />
              <span class="amsler-class__text">
                <strong>{t.classOptions[o.id].title}</strong>
                <small>{t.classOptions[o.id].sub}</small>
              </span>
              <Kbd class="amsler-class__kbd">{o.key}</Kbd>
            </button>
          ))}
        </div>
        {!w.asked && <GuideWhy id={askWhy}>{t.askFirst}</GuideWhy>}
      </div>

      {w.asked && (
        <div class="amsler-tools" {...guideTarget(`${eye}:mark`)} dir={dir}>
          <div class="amsler-tools__row">
            <div class="amsler-seg" role="group" aria-label={t.toolAria}>
              <button type="button" class={tool === 'paint' ? 'is-on' : ''} aria-pressed={tool === 'paint'} onClick={() => { setTool('paint'); play('click'); }}>{t.mark}</button>
              <button type="button" class={tool === 'erase' ? 'is-on' : ''} aria-pressed={tool === 'erase'} onClick={() => { setTool('erase'); play('click'); }}>{t.erase} <Kbd>E</Kbd></button>
            </div>
            <Dial
              value={brush}
              min={0.5}
              max={4}
              step={0.25}
              label={t.dialLabel}
              format={(v) => `${v.toFixed(2).replace(/0$/, '')}°`}
              onChange={(v) => { setBrush(v); play('dial', { volume: 0.5, pitch: 0.8 + v / 6 }); }}
              size={48}
            />
          </div>
          <div class="amsler-tools__row amsler-tools__row--small">
            <button type="button" class="amsler-link" onClick={undo}>{t.undo} <Kbd>Ctrl Z</Kbd></button>
            <button type="button" class="amsler-link" onClick={clear}>{t.clearMap}</button>
            <span class="amsler-tools__hint"><Kbd>V</Kbd> {t.viewKey} · <Kbd>[</Kbd><Kbd>]</Kbd> {t.sizeKey}</span>
          </div>
        </div>
      )}
    </GuideShell>
  );
}
