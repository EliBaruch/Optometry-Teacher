/**
 * Colour plates: a plate book shown to one eye at a time, an optional (or, when the case calls for it,
 * required) red-cap comparison, and the interpretation (type, eye), all before Record. Built in
 * ui-kit's GuideShell (docs/DESIGN_SYSTEM.md, "Mini-game guidance"): the steps below are the only
 * source of what the player is told to do next. After Record only the reveal remains, ending with Done.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, type Eye, type MiniGameContext, type MiniGameResult } from '@core';
import {
  GuideShell, IconButton, SpeechBubble, buildGuide, guideDir, guideTarget, useHowTo, useRecordOnce,
  type Guide, type GuideAction, type GuideStepInput,
} from '@ui-kit';
import { PatientAvatar } from '@render';
import {
  eyeVision, interpret, isScreeningPlate, needsRedCap, redSaturationPct, reportFor, scoreSession, screeningAnswered,
  type CvClass, type CvEye, type Interpretation, type Score,
} from './clinical';
import { Dial } from './Dial';
import { RevealPanel, Tutorial } from './Overlays';
import { PlateBook } from './PlateBook';
import { generatePlates, respond, type PlateResponse } from './plates';
import { RedCapControls, RedCapView, capRemark, freshCap, matchRemark, type CapState } from './RedCap';
import { ScoreSheet, keyLabel } from './ScoreSheet';
import { T } from './strings';
import { PlateStore } from './store';
import './color-vision.css';

/** The how-to's storage key (the same key as before, so a player who has seen it is not shown it again). */
const TUTORIAL_KEY = 'lumen:color-vision:tutorial-seen';
type Phase = 'test' | 'reveal';
type Tool = 'plates' | 'cap';
type Responses = Record<Eye, Record<number, PlateResponse>>;
const CLASSES: CvClass[] = ['normal', 'protan', 'deutan', 'tritan', 'acquired'];
const EYE_IDS: CvEye[] = ['OD', 'OS', 'OU'];

/**
 * The shell moves on to the next open step the instrument eye can reach, which here would be a
 * whole-test step (red cap, interpretation) while the other eye still has plates to see. Plates come
 * first: when this eye is finished and the other is not, hand over to the other eye instead.
 */
function preferHandover(g: Guide): Guide {
  if (!g.eye || !g.current || g.current.eye === g.eye) return g;
  const other: Eye = g.eye === 'OD' ? 'OS' : 'OD';
  if (!g.steps.some((s) => s.eye === other && !s.done && !s.optional)) return g;
  return { ...g, current: null, handover: other, arrived: false, steps: g.steps.map((s) => (s.status === 'current' ? { ...s, status: 'todo' as const } : s)) };
}

export interface GameProps {
  ctx: MiniGameContext;
  finish: (r: MiniGameResult) => void;
}

export function ColorVisionGame({ ctx, finish }: GameProps) {
  const { findings, patient, audio, fx, reducedMotion } = ctx;
  const loc = ctx.locale;
  const t = T(loc);
  const store = useMemo(() => {
    const base = ctx.rng.fork('color-vision');
    const plates = generatePlates(base.fork('plates'));
    const seeds = plates.map(() => base.int(1, 0x7fffffff));
    return new PlateStore(plates, seeds);
  }, []);
  const plates = store.plates;
  const t0 = useRef(performance.now());
  const rootRef = useRef<HTMLDivElement>(null);
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUTORIAL_KEY);
  // The result goes to the host at the first Record; the reveal's Done only closes the test.
  const chartRec = useRecordOnce(ctx, finish);

  const [phase, setPhase] = useState<Phase>('test');
  const [tool, setTool] = useState<Tool>('plates');
  const [eye, setEye] = useState<Eye>('OD');
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState(1);
  const [responses, setResponses] = useState<Responses>({ OD: {}, OS: {} });
  const [speech, setSpeech] = useState<{ text: string; key: number } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [cap, setCap] = useState<CapState>(freshCap);
  const [type, setType] = useState<CvClass | null>(null);
  const [aEye, setAEye] = useState<CvEye | null>(null);
  const [given, setGiven] = useState<Interpretation | null>(null);
  const [score, setScore] = useState<Score | null>(null);
  const speechKey = useRef(0);
  const capTimer = useRef<ReturnType<typeof setTimeout>>();
  const busy = howTo.open || phase !== 'test';

  const say = (text: string) => setSpeech({ text, key: ++speechKey.current });

  const fxTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => {
    clearTimeout(fxTimer.current);
    clearTimeout(capTimer.current);
    store.dispose();
  }, [store]);

  // The patient reads the plate once it has been held in view for a moment.
  useEffect(() => {
    if (phase !== 'test' || howTo.open || tool !== 'plates') return;
    const known = responses[eye][idx];
    if (known) {
      setThinking(false);
      say(known.said);
      return;
    }
    const dwell = reducedMotion ? 220 : 420;
    const answerAt = reducedMotion ? 520 : 1050;
    const t1 = setTimeout(() => setThinking(true), dwell);
    const t2 = setTimeout(() => {
      const r = respond(plates[idx]!, eyeVision(findings, eye), loc);
      setThinking(false);
      setResponses((prev) => ({ ...prev, [eye]: { ...prev[eye], [idx]: r } }));
      say(r.said);
      audio.play('pop', { volume: 0.35, pitch: r.correct ? 1.15 : 0.9 });
    }, answerAt);
    // paint the next page in idle time so the flip is instant
    const t3 = setTimeout(() => {
      if (idx + 1 < plates.length) store.canvas(idx + 1);
    }, answerAt + 120);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      setThinking(false);
    };
  }, [eye, idx, phase, howTo.open, tool]);

  const turnTo = (i: number) => {
    if (busy) return;
    const n = Math.max(0, Math.min(plates.length - 1, i));
    if (tool !== 'plates') setTool('plates');
    if (n === idx) return;
    setDir(n > idx ? 1 : -1);
    setIdx(n);
    audio.play('dial', { volume: 0.4, pitch: 0.9 + (n % 4) * 0.06 });
  };

  const switchEye = (e: Eye) => {
    if (busy || e === eye) return;
    audio.play('lens-click');
    setEye(e);
    setDir(-1);
    setIdx(0);
    setThinking(false);
    say(t.covered(e === 'OD' ? 'OS' : 'OD'));
  };

  // ── red cap
  const pct = { OD: redSaturationPct(findings.colorVision.OD), OS: redSaturationPct(findings.colorVision.OS) };
  const capBoth = cap.shown.length === 2;
  const showCap = (e: Eye) => {
    if (busy) return;
    audio.play('whoosh', { volume: 0.4, pitch: e === 'OD' ? 1.1 : 0.95 });
    const next = cap.shown.includes(e) ? cap.shown : [...cap.shown, e];
    setCap((c) => ({ ...c, active: e, shown: next }));
    let text = t.capEye(e, capRemark(pct[e], loc));
    if (next.length === 2) text += pct.OD === pct.OS ? t.capBothSame : t.capDuller(pct.OD < pct.OS);
    say(text);
  };
  const turnCap = (v: number) => {
    if (busy || !capBoth) return;
    setCap((c) => ({ ...c, dial: v }));
    audio.play('dial', { volume: 0.3, pitch: 0.8 + v / 250 });
    clearTimeout(capTimer.current);
    capTimer.current = setTimeout(() => setCap((c) => ({ ...c, feedback: matchRemark(v, Math.min(pct.OD, pct.OS), loc).text })), 380);
  };
  const recordMatch = () => {
    audio.play('lens-click');
    setCap((c) => ({ ...c, match: c.dial }));
  };

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate
  const shownFor = (e: Eye) => Object.keys(responses[e]).map(Number).sort((a, b) => a - b);
  const answeredKind = (e: Eye, kind: string) => shownFor(e).some((i) => plates[i]?.kind === kind);
  const plateSteps = (e: Eye): GuideStepInput[] => {
    const demoR = responses[e][0];
    const demo: GuideStepInput = { id: `${e}:demo`, eye: e, label: t.stepDemo, detail: t.detailDemo, done: !!demoR, value: demoR && !demoR.correct ? t.demoNotSeen : undefined };
    // an eye that cannot read the demonstration plate is screened by it alone: that is the finding
    if (demoR && !demoR.correct) return [demo];
    const n = Math.min(3, screeningAnswered(shownFor(e)));
    return [
      demo,
      { id: `${e}:screen`, eye: e, label: t.stepScreen, detail: t.detailScreen(n), done: n >= 3, value: `${n}/3` },
      { id: `${e}:classify`, eye: e, label: t.stepClassify, detail: t.detailClassify, done: answeredKind(e, 'classify') },
      { id: `${e}:tritan`, eye: e, label: t.stepTritan, detail: t.detailTritan, done: answeredKind(e, 'tritan') },
    ];
  };
  // The red cap is scored only when the case has red desaturation or an acquired defect: then it is required, else optional.
  const needCap = needsRedCap(findings);
  const capSteps: GuideStepInput[] = [
    { id: 'cap:show', label: t.stepCapShow, detail: t.detailCapShow, done: capBoth, optional: !needCap },
    { id: 'cap:match', label: t.stepCapMatch, detail: t.detailCapMatch, done: cap.match !== undefined, optional: !needCap, value: cap.match !== undefined ? `${cap.match}%` : undefined },
  ];
  const interpSteps: GuideStepInput[] = [
    { id: 'type', label: t.stepType, detail: t.detailType, done: type !== null, value: type ? t.classLabel[type] : undefined },
    ...(type === 'normal' ? [] : [{ id: 'eye', label: t.stepEye, detail: t.detailEye, done: aEye !== null, value: aEye ? (aEye === 'OU' ? t.bothEyes : aEye) : undefined }]),
  ];
  const guide = preferHandover(buildGuide({ steps: [...EYES.flatMap(plateSteps), ...capSteps, ...interpSteps], eye }));
  const cur = guide.current?.id ?? null;

  // the tab of the current step is opened for the player (a control that is not rendered cannot be shown)
  useEffect(() => {
    if (!cur || busy) return;
    if (cur.startsWith('cap:')) setTool('cap');
    else setTool('plates');
  }, [cur]);

  /** The plate the current plate step needs next. */
  const wantFor = (id: string): number => {
    const kind = id.split(':')[1];
    if (kind === 'demo') return 0;
    const fits = (i: number) => (kind === 'screen' ? isScreeningPlate(plates[i]!.kind) : plates[i]!.kind === kind) && !responses[eye][i];
    for (let i = idx; i < plates.length; i++) if (fits(i)) return i;
    for (let i = 0; i < idx; i++) if (fits(i)) return i;
    return idx;
  };
  const plateNo = (i: number) => (i === 0 ? 'D' : String(i + 1));

  // ── the pinned step action of this state
  let action: GuideAction | null = null;
  let secondary: GuideAction | null = null;
  if (cur === 'cap:show') {
    const nextEye = EYES.find((e) => !cap.shown.includes(e)) ?? 'OD';
    action = tool !== 'cap'
      ? { label: t.actOpenCap, icon: 'target', step: 'cap:show', onPress: () => setTool('cap') }
      : { label: t.actCapTo(nextEye), icon: 'eye', step: 'cap:show', onPress: () => showCap(nextEye) };
  } else if (cur === 'cap:match' || (tool === 'cap' && capBoth && !cur?.startsWith('cap:'))) {
    action = { label: t.actMatch(cap.dial), icon: 'check', step: 'cap:match', needs: ['cap:show'], onPress: recordMatch };
  } else if (cur && guide.current?.eye) {
    const want = wantFor(cur);
    const waiting = want === idx && tool === 'plates' && !responses[eye][idx];
    action = waiting
      ? { label: t.actShow(plateNo(want)), icon: 'eye', step: cur, blocked: t.waitAnswer, onPress: () => {} }
      : { label: t.actShow(plateNo(want)), icon: 'arrow-right', step: cur, onPress: () => turnTo(want) };
  }
  if (tool === 'cap' && !cur?.startsWith('cap:')) secondary = { label: t.toolPlates, icon: 'chevron-left', onPress: () => setTool('plates') };

  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". */
  const record = () => {
    if (busy) return;
    const answer: Interpretation | null = type ? { type, eye: type === 'normal' ? null : aEye } : null;
    const timeMs = Math.max(0, Math.round(performance.now() - t0.current - howTo.heldMs()));
    const s = scoreSession(findings, { shown: { OD: shownFor('OD'), OS: shownFor('OS') }, redCapDone: capBoth, redCapMatch: cap.match, answer, timeMs });
    setGiven(answer);
    setScore(s);
    // The result is final here and goes to the chart now; the reveal after it only explains.
    chartRec.record({
      testId: ctx.testId,
      accuracy: Math.round(s.accuracy * 1000) / 1000,
      timeMs,
      findings: reportFor(findings, patient, loc),
      perfect: s.perfect,
    });
    setPhase('reveal');
    audio.play('stamp');
    const r = rootRef.current?.getBoundingClientRect();
    const x = r ? r.left + r.width / 2 : innerWidth / 2;
    const y = r ? r.top + r.height * 0.3 : innerHeight / 3;
    if (s.parts.type === 1 && s.parts.eye === 1) {
      fxTimer.current = setTimeout(() => {
        audio.play(s.perfect ? 'sparkle' : 'success');
        fx.burst(x, y, { kind: s.perfect ? 'stars' : 'sparks', count: s.perfect ? 36 : 22, color: '#ffd27a' });
        if (s.perfect) fx.floatText(t.flawless, x, y - 30, { color: '#ffd27a', size: 26 });
      }, 220);
    } else {
      audio.play('fail', { volume: 0.6 });
      if (!reducedMotion) fx.shake(3, 220);
    }
  };
  const done = () => {
    audio.play('whoosh', { volume: 0.4 });
    chartRec.finish();
  };

  // ── keyboard: ←/→ pages, R/L occluder, Enter the step action
  const onKey = (e: KeyboardEvent) => {
    if (busy || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const tg = e.target as HTMLElement | null;
    if (tg?.getAttribute('role') === 'slider' || tg?.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') turnTo(idx + 1);
    else if (e.key === 'ArrowLeft') turnTo(idx - 1);
    else if (e.key === 'r' || e.key === 'R') switchEye('OD');
    else if (e.key === 'l' || e.key === 'L') switchEye('OS');
    else if (e.key === 'Enter' && !tg?.closest?.('button')) rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    if (!howTo.open) rootRef.current?.focus({ preventScroll: true });
  }, [howTo.open]);

  // ── view
  const gdir = guideDir(loc);
  const covered: Eye = eye === 'OD' ? 'OS' : 'OD';
  const current = responses[eye][idx];
  const plate = plates[idx]!;
  const firstName = patient.name.split(' ')[0] ?? patient.name;
  const plateIds = [`${eye}:demo`, `${eye}:screen`, `${eye}:classify`, `${eye}:tritan`];

  const view = (
    <section class="cv-view" aria-label={t.plateBook}>
      <div class="cv-bookstage">
        {tool === 'plates'
          ? <PlateBook store={store} index={idx} direction={dir} reducedMotion={reducedMotion} label={t.plateOf(idx + 1, plates.length)} locale={loc} />
          : <RedCapView cap={cap} locale={loc} />}
      </div>
      <div class="cv-patient">
        <div class="cv-patient__portrait">
          <PatientAvatar spec={patient.avatar} age={patient.age} sex={patient.sex} expression={current?.blur ? 'squint' : 'neutral'}
            external={{ ...(findings.external ?? {}), eyePatch: covered }} lookAt={{ x: -0.45, y: 0.35 }}
            size={112} reducedMotion={reducedMotion} label={t.avatarLabel(patient.name, covered)} />
        </div>
        <div class="cv-patient__talk" aria-live="polite" dir={gdir}>
          {thinking ? (
            <div class="cv-thinking" aria-label={t.thinking}><span /><span /><span /></div>
          ) : speech ? (
            <SpeechBubble key={speech.key} text={speech.text} speaker={firstName} voice={false} tail={loc === 'he' ? 'right' : 'left'} speed={reducedMotion ? 400 : 60} class="cv-bubble" />
          ) : (
            <div class="cv-patient__idle">{t.idle(firstName, patient.age, eye)}</div>
          )}
        </div>
      </div>
    </section>
  );

  const status = (
    <div class="cv-progress" aria-label={t.shown} dir="ltr">
      {EYES.map((e) => (
        <div key={e} class={`cv-progress__row ${e === eye ? 'is-eye' : ''}`}>
          <span class="cv-progress__eye">{e}</span>
          <span class="cv-progress__pips">
            {plates.map((p, i) => {
              const r = responses[e][i];
              return <i key={i} class={`${r ? (r.correct ? 'is-ok' : 'is-miss') : ''}${isScreeningPlate(p.kind) ? ' is-screen' : ''}`} />;
            })}
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <GuideShell
      ctx={ctx} class={`cv-root${reducedMotion ? ' is-reduced' : ''}`} rootRef={rootRef} onKeyDown={onKey}
      title={t.title} icon="color-vision"
      guide={guide}
      howTo={howTo} tutorial={<Tutorial locale={loc} onClose={() => { audio.play('select'); howTo.close(); }} />}
      eye={{ value: eye, onChange: switchEye }}
      action={action} secondary={secondary} onRecord={record}
      status={status} view={view} controlsLabel={t.controls} busy={phase !== 'test'}
      overlay={phase === 'reveal' && score ? (
        <RevealPanel locale={loc} truth={interpret(findings)} given={given} score={score} lines={reportFor(findings, patient, loc)} findings={findings} store={store} mode={ctx.mode} onDone={done} />
      ) : null}
    >
      <div class="cv-tools" role="radiogroup" aria-label={t.toolGroup}>
        {(['plates', 'cap'] as Tool[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={tool === k} class={`cv-tool${tool === k ? ' is-on' : ''}`} onClick={() => { audio.play('select', { volume: 0.4 }); setTool(k); }} data-testid={`cv-tool-${k}`}>
            {k === 'plates' ? t.toolPlates : t.toolCap}
            {k === 'cap' && capBoth && <span class="cv-tool__ok" aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>

      {tool === 'plates' ? (
        <>
          <div class="cv-turn" dir="ltr" {...guideTarget(...plateIds)}>
            <IconButton icon="chevron-left" label={t.prevPlate} sfx={false} disabled={busy || idx === 0} onClick={() => turnTo(idx - 1)} />
            <Dial value={idx} min={0} max={plates.length - 1} degPerStep={27} onChange={turnTo} label={t.plateSelector} valueText={t.plateOf(idx + 1, plates.length)} size={60} />
            <IconButton icon="chevron-right" label={t.nextPlate} sfx={false} disabled={busy || idx === plates.length - 1} onClick={() => turnTo(idx + 1)} />
            <div class="cv-keynote" dir={gdir}>{t.keyFor} <b>{keyLabel(plate)}</b>{plate.kind === 'hidden' ? t.keyHidden : plate.kind === 'demo' ? t.keyDemo : ''}</div>
          </div>
          <div class="cv-interp">
            <span class="cv-eyebrow">{t.interpretation}</span>
            <div class="cv-choicegroup" role="radiogroup" aria-label={t.typeAria} {...guideTarget('type')}>
              {CLASSES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={type === c} class={`cv-choice cv-choice--${c} ${type === c ? 'is-on' : ''}`}
                  onClick={() => { if (busy) return; setType(c); audio.play('select', { volume: 0.5 }); }} data-testid={`cv-type-${c}`}>
                  <span class="cv-choice__swatch" aria-hidden="true" />
                  <span class="cv-choice__label">{t.classLabel[c]}</span>
                  <span class="cv-choice__hint">{t.classHint[c]}</span>
                </button>
              ))}
            </div>
            {type !== 'normal' && (
              <div class="cv-eyegroup" role="radiogroup" aria-label={t.affectedEye} {...guideTarget('eye')}>
                <span class="cv-eyegroup__label">{t.affectedEye}</span>
                {EYE_IDS.map((id) => (
                  <button key={id} type="button" role="radio" aria-checked={aEye === id} class={`cv-pill ${aEye === id ? 'is-on' : ''}`}
                    onClick={() => { if (busy) return; setAEye(id); audio.play('select', { volume: 0.5 }); }} data-testid={`cv-eye-${id}`}>
                    {id === 'OU' ? t.bothEyes : id}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div class="cv-sheetwrap">
            <ScoreSheet plates={plates} responses={responses} current={idx} eye={eye} onPick={turnTo} locale={loc} />
          </div>
        </>
      ) : (
        <RedCapControls cap={cap} onShow={showCap} onTurn={turnCap} locale={loc} showTarget={guideTarget('cap:show')} matchTarget={guideTarget('cap:match')} />
      )}
    </GuideShell>
  );
}
