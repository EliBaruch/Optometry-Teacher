import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, otherEye, pickStrings, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult } from '@core';
import { GuideShell, Icon, buildGuide, guideTarget, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput } from '@ui-kit';
import { fix, S } from './strings';
import { LocaleContext } from './locale';
import { Drum } from './Drum';
import { Eyepiece } from './Eyepiece';
import {
  clamp, DRUM, eighth, FOCUS, fusedH, fusedV, layout, MIRE_GRADES, normalizeK, orientation, radiusMm, readingOf, wrapAxis,
  type Instrument, type MireGrade,
} from './optics';
import type { ViewScene } from './painter';
import { makeChallenge, type Challenge } from './practice';
import { ChallengeCard, Debrief } from './Results';
import { reportFor } from './report';
import { assess, type Assessment, type EyeReading } from './scoring';
import { eyeSteps } from './steps';
import { Tutorial } from './Tutorial';

const TUT_KEY = 'lumen.keratometry.tutorial.v1';

interface EyeSession {
  ins: Instrument;
  mires: MireGrade | null;
  touched: { focus: boolean; rot: boolean; h: boolean; v: boolean };
  locked: EyeReading | null;
}

type Phase = 'measure' | 'challenge' | 'debrief';

const ax3 = (a: number) => String(wrapAxis(a)).padStart(3, '0');

export function Game({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const f = ctx.findings;
  const loc = ctx.locale;
  const t = pickStrings(S, loc);
  const d = clamp(ctx.difficulty, 0, 1);
  const truth = useMemo(() => ({ OD: normalizeK(f.keratometry.OD), OS: normalizeK(f.keratometry.OS) }), []);
  const hidden = useMemo(() => {
    const r = ctx.rng.fork('keratometer');
    const focus = (): number => (r.chance(0.5) ? 1 : -1) * r.float(0.6, 1.1 + 1.4 * d);
    return {
      focus: { OD: focus(), OS: focus() } as Record<Eye, number>,
      seed: { OD: r.int(1, 9999), OS: r.int(1, 9999) } as Record<Eye, number>,
      irisSeed: r.int(1, 99999),
      startK: d < 0.4 ? 43 : eighth(r.float(40, 46)),
      // the instrument starts at a random rotation 25-65° off the principal meridians, so they have to be found
      startTheta: { OD: wrapAxis(truth.OD.axisK1 + r.int(25, 65)) % 180, OS: wrapAxis(truth.OS.axisK1 + r.int(25, 65)) % 180 } as Record<Eye, number>,
    };
  }, []);
  const challenge = useMemo<Challenge | null>(() => (ctx.mode === 'practice' ? makeChallenge(f, ctx.rng.fork('challenge'), loc) : null), []);

  const fresh = (e: Eye): EyeSession => ({
    ins: { focus: 0, theta: hidden.startTheta[e], pH: hidden.startK, pV: hidden.startK },
    mires: null,
    touched: { focus: false, rot: false, h: false, v: false },
    locked: null,
  });
  const [eye, setEye] = useState<Eye>('OD');
  const [eyes, setEyes] = useState<Record<Eye, EyeSession>>(() => ({ OD: fresh('OD'), OS: fresh('OS') }));
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [phase, setPhase] = useState<Phase>('measure');
  const [result, setResult] = useState<Assessment | null>(null);
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [switching, setSwitching] = useState(0);
  const live = useRef(eyes);
  live.current = eyes;
  const eyeRef = useRef(eye);
  eyeRef.current = eye;
  const t0 = useRef(performance.now());
  const recordedMs = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef<HTMLElement>(null);
  const lastSfx = useRef(0);
  const fuseState = useRef({ h: false, v: false });
  const glow = useRef({ h: 0, v: 0 });

  useEffect(() => {
    if (!howTo.open && phase === 'measure') rootRef.current?.focus({ preventScroll: true });
  }, [howTo.open]);

  const cur = eyes[eye];
  const busy = howTo.open || phase !== 'measure';
  const locked = cur.locked !== null;
  const focusErr = cur.ins.focus - hidden.focus[eye];
  const lay = layout(truth[eye], cur.ins, focusErr, hidden.seed[eye]);
  const fh = fusedH(lay);
  const fv = fusedV(lay);

  // a soft click the moment a sign pair fuses (what the examiner sees: one crisp sign)
  useEffect(() => {
    const prev = fuseState.current;
    // Fusion click is an easy-mode aid: on harder scenarios (d >= 0.5) the player must judge superimposition by eye alone.
    if (!busy && d < 0.5 && ((fh && !prev.h) || (fv && !prev.v))) ctx.audio.play('lens-click', { pitch: 1.35, volume: 0.35 });
    fuseState.current = { h: fh, v: fv };
  }, [fh, fv]);

  const sfx = (id: 'dial' | 'tick' | 'lens-click', pitch = 1, volume = 0.5) => {
    const now = performance.now();
    if (now - lastSfx.current < 45) return;
    lastSfx.current = now;
    ctx.audio.play(id, { pitch, volume });
  };

  const update = (fn: (s: EyeSession) => EyeSession) => {
    const e = eyeRef.current;
    setEyes((p) => ({ ...p, [e]: fn(p[e]) }));
  };
  const canAdjust = () => !busy && live.current[eyeRef.current].locked === null;

  const onFocus = (n: number, fine: boolean) => {
    if (!canAdjust()) return;
    const step = fine ? FOCUS.fine : FOCUS.step;
    update((s) => ({ ...s, touched: { ...s.touched, focus: true }, ins: { ...s.ins, focus: clamp(Math.round((s.ins.focus + n * step) / FOCUS.fine) * FOCUS.fine, FOCUS.min, FOCUS.max) } }));
    sfx('dial', 0.8 + Math.random() * 0.08, 0.45);
  };
  const onDrum = (which: 'pH' | 'pV') => (n: number) => {
    if (!canAdjust()) return;
    update((s) => ({
      ...s,
      touched: { ...s.touched, [which === 'pH' ? 'h' : 'v']: true },
      ins: { ...s.ins, [which]: clamp(eighth(s.ins[which] + n * DRUM.step), DRUM.min, DRUM.max) },
    }));
    sfx('dial', which === 'pH' ? 1.1 : 1.22, 0.5);
  };
  const onRotate = (deg: number) => {
    if (!canAdjust()) return;
    update((s) => ({ ...s, touched: { ...s.touched, rot: true }, ins: { ...s.ins, theta: Math.round(s.ins.theta + deg) } }));
    sfx('tick', 1.1, 0.35);
  };
  const setMires = (m: MireGrade) => {
    if (!canAdjust()) return;
    update((s) => ({ ...s, mires: m }));
    ctx.audio.play('select', { volume: 0.5 });
  };

  const switchEye = (e: Eye) => {
    if (busy || e === eyeRef.current) return;
    setEye(e);
    setSwitching((n) => n + 1);
    ctx.audio.play('whoosh', { volume: 0.45 });
  };

  /** Lock this eye's reading. The shell only calls it once every step before it is done. No automatic eye change. */
  const lock = () => {
    if (busy) return;
    const s = live.current[eye];
    if (s.locked || !s.mires) return;
    const reading: EyeReading = { ins: { ...s.ins, theta: wrapAxis(s.ins.theta) % 180 }, focusErr: s.ins.focus - hidden.focus[eye], mires: s.mires, touched: { ...s.touched } };
    update((x) => ({ ...x, locked: reading }));
    ctx.audio.play('select', { pitch: 1.2 });
    const r = scopeRef.current?.getBoundingClientRect();
    if (r) ctx.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind: 'sparks', count: 14, color: '#5c87ff' });
  };
  const unlock = () => {
    if (busy) return;
    update((x) => ({ ...x, locked: null }));
    ctx.audio.play('back', { volume: 0.5 });
  };

  const resultOf = (a: Assessment, quiz: boolean | null): MiniGameResult => {
    const accuracy = quiz === null ? a.accuracy : 0.7 * a.accuracy + 0.3 * (quiz ? 1 : 0);
    return {
      testId: ctx.testId,
      accuracy: Math.round(accuracy * 1000) / 1000,
      timeMs: Math.round(recordedMs.current),
      findings: reportFor(ctx.findings, loc),
      perfect: a.perfect && quiz !== false,
    };
  };
  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". An unlocked eye scores as not measured. */
  const record = () => {
    if (busy) return;
    recordedMs.current = Math.max(0, performance.now() - t0.current - howTo.heldMs());
    const readings: Partial<Record<Eye, EyeReading>> = {};
    for (const e of EYES) if (eyes[e].locked) readings[e] = eyes[e].locked!;
    const a = assess(truth, readings, recordedMs.current);
    setResult(a);
    const anyLocked = EYES.some((e) => eyes[e].locked);
    ctx.audio.play(a.perfect ? 'levelup' : anyLocked ? 'success' : 'select');
    const r = scopeRef.current?.getBoundingClientRect();
    if (r && anyLocked) {
      ctx.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind: a.perfect ? 'stars' : 'sparks', count: a.perfect ? 40 : 18, color: '#5c87ff' });
      if (a.perfect) ctx.fx.floatText(t.perfect, r.left + r.width / 2, r.top - 12, { color: '#5c87ff' });
    }
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record(resultOf(a, null));
    setPhase(challenge ? 'challenge' : 'debrief');
  };

  const onAnswer = (ok: boolean) => {
    setAnswer(ok);
    ctx.audio.play(ok ? 'success' : 'fail');
    if (!ok && !ctx.reducedMotion) ctx.fx.shake(4, 220);
  };
  /** The review's Done. In practice the recognition question may still amend the score. */
  const finish = () => {
    if (result) chart.finish(resultOf(result, answer));
  };

  /** L / Enter: press the pinned step action, so a blocked Lock explains itself the same way as a click. */
  const pressAction = () => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click();

  // root keyboard shortcuts
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || busy) return;
    const k = e.key.toLowerCase();
    const map: Record<string, () => void> = {
      e: () => switchEye(otherEye(eye)),
      l: pressAction,
      '[': () => onRotate(1),
      ']': () => onRotate(-1),
      '1': () => setMires('regular'),
      '2': () => setMires('irregular'),
      '3': () => setMires('distorted'),
    };
    const fn = map[k];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  // animated fusion bloom, read by the painter each frame
  const scene = (time: number): ViewScene => {
    const e = eyeRef.current;
    const s = live.current[e];
    const fe = s.ins.focus - hidden.focus[e];
    const l = layout(truth[e], s.ins, fe, hidden.seed[e]);
    const g = glow.current;
    const k = ctx.reducedMotion ? 1 : 0.12;
    g.h += ((fusedH(l) ? 1 : 0) - g.h) * k;
    g.v += ((fusedV(l) ? 1 : 0) - g.v) * k;
    const amp = ctx.reducedMotion ? 0 : 0.004 + 0.008 * d;
    const drift = { x: amp * (Math.sin(time * 0.71) + 0.5 * Math.sin(time * 1.93 + 1)), y: amp * (Math.sin(time * 0.53 + 2) + 0.4 * Math.sin(time * 2.3)) };
    return { k: truth[e], lay: l, theta: s.ins.theta, seed: hidden.seed[e], t: time, drift, glowH: g.h, glowV: g.v, iris: null };
  };

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate
  const stepsOf = (e: Eye): GuideStepInput[] => {
    const s = eyes[e];
    const st = eyeSteps(truth[e], { ins: s.ins, focusErr: s.ins.focus - hidden.focus[e], mires: s.mires, touched: s.touched });
    const rdg = s.locked ? readingOf(s.locked.ins) : null;
    return [
      { id: `${e}:focus`, eye: e, label: t.stepFocus, done: st.focus, detail: s.touched.focus ? t.detailFocusMore : t.detailFocus },
      { id: `${e}:axis`, eye: e, label: t.stepAxis, done: st.axis, detail: t.detailAxis },
      { id: `${e}:h`, eye: e, label: t.stepH, done: st.h, detail: t.detailH },
      { id: `${e}:v`, eye: e, label: t.stepV, done: st.v, detail: t.detailV },
      { id: `${e}:mires`, eye: e, label: t.stepMires, done: st.mires, detail: t.detailMires, value: s.mires ? t.mireWord[s.mires] : undefined },
      {
        id: `${e}:lock`, eye: e, label: t.stepLock, done: !!s.locked, detail: t.detailLock,
        value: rdg ? `${rdg.k1.toFixed(2)} / ${rdg.k2.toFixed(2)} @ ${ax3(rdg.axisK1)}` : undefined,
      },
    ];
  };
  const guide = buildGuide({ steps: EYES.flatMap(stepsOf), eye });

  // ── the pinned step action: Lock (once everything before it is achieved), or the shell's "Go to the left eye"
  const action: GuideAction | null = locked ? null : {
    label: t.lockFull(eye), icon: 'lock', step: `${eye}:lock`,
    needs: [`${eye}:focus`, `${eye}:axis`, `${eye}:h`, `${eye}:v`, `${eye}:mires`],
    onPress: lock,
  };
  const secondary: GuideAction | null = locked ? { label: t.remeasure(eye), icon: 'refresh', onPress: unlock } : null;

  const rd = readingOf(cur.ins);
  const cylNow = Math.abs(rd.k2 - rd.k1);
  const axis = ax3(cur.ins.theta);
  const axisV = ax3(cur.ins.theta + 90);
  const pupil = f.pupils?.sizeLightMm?.[eye] ?? 3.5;
  const dis = busy || locked;

  const status = (
    <div class="kr-progress" dir="ltr">
      {EYES.map((e) => {
        const l = eyes[e].locked;
        const r = l ? readingOf(l.ins) : null;
        return (
          <span key={e} class={`kr-progress__e${l ? ' is-done' : ''}${e === eye ? ' is-cur' : ''}`}>
            <b>{e}</b>
            <span class={`kr-num${r ? '' : ' kr-progress__nm'}`} dir={r ? 'ltr' : 'auto'}>{r ? <>{r.k1.toFixed(2)} / {r.k2.toFixed(2)}<small class="kr-ax"> @ {ax3(r.axisK1)}</small></> : t.notMeasured}</span>
          </span>
        );
      })}
    </div>
  );

  const view = (
    <section ref={scopeRef} dir="ltr" class={`kr-scope${switching ? ' is-switching' : ''}`} key={`scope-${switching}`} aria-label={t.eyepieceView(eye)}>
      <Eyepiece
        scene={scene}
        theta={cur.ins.theta}
        axisLabel={axis}
        axisValueText={t.axisValueText(axis)}
        axisWord={t.axisWord}
        rotationLabel={t.rotationLabel}
        onRotate={(n) => onRotate(n)}
        disabled={dis}
        reduced={ctx.reducedMotion}
        iris={{ color: ctx.patient.avatar.irisColor, seed: hidden.irisSeed + (eye === 'OS' ? 7 : 0), pupilFrac: clamp(pupil / 11.8, 0.16, 0.6) }}
        version={0}
      />
      <span class="kr-scope__eye" aria-hidden="true">{eye}</span>
      <span class="kr-scope__legend" dir="auto" aria-hidden="true"><span><i class="is-h" />{t.plusSigns}</span><span><i class="is-v" />{t.minusSigns}</span></span>
      <div class="kr-mini kr-num" aria-hidden="true">
        <div><span>K1</span><b>{rd.k1.toFixed(2)}</b></div>
        <div><span>K2</span><b>{rd.k2.toFixed(2)}</b></div>
        <div class="is-cyl"><span>{t.cyl}</span><b>{cylNow.toFixed(2)}</b></div>
      </div>
      {locked && <span class="kr-scope__lock" dir="auto"><Icon name="lock" /> {t.locked}</span>}
    </section>
  );

  return (
    <LocaleContext.Provider value={loc}>
      <GuideShell
        ctx={ctx} class="kr-root" rootRef={rootRef} onKeyDown={onKey}
        title={t.keratometer} icon="keratometry"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial onClose={() => { howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
        eye={{ value: eye, onChange: switchEye }}
        action={action} secondary={secondary} onRecord={record}
        status={status} view={view} controlsLabel={t.controls} busy={phase !== 'measure'}
        overlay={
          phase === 'challenge' && challenge ? <ChallengeCard challenge={challenge} onAnswer={onAnswer} onNext={() => setPhase('debrief')} />
            : phase === 'debrief' && result ? <Debrief assessment={result} truth={truth} challengeCorrect={answer} onDone={finish} />
              : null
        }
      >
        <div class="kr-ctl" {...guideTarget(`${eye}:focus`)}>
          <Drum
            id="kr-focus" label={t.focus} kind="knurl" accent="violet"
            display={`${cur.ins.focus >= 0 ? '+' : '−'}${Math.abs(cur.ins.focus).toFixed(2)} mm`}
            value={cur.ins.focus} min={FOCUS.min} max={FOCUS.max} step={FOCUS.step} ppu={60}
            onStep={onFocus} disabled={dis} steps={{ less: t.focusLess, more: t.focusMore }}
          />
        </div>
        <div class="kr-ctl kr-rotate" {...guideTarget(`${eye}:axis`)}>
          <span class="kr-k" id="kr-rot-k">{t.rotateLabel}</span>
          <div class="kr-rotate__btns" dir="ltr" role="group" aria-labelledby="kr-rot-k">
            {[-5, -1, 1, 5].map((n) => (
              <button key={n} type="button" class="kr-step" onClick={() => onRotate(n)} disabled={dis} aria-label={t.rotateBy(n)}>
                {n > 0 ? `+${n}°` : `−${-n}°`}
              </button>
            ))}
          </div>
          <output class="kr-rotate__v kr-num">{axis}°</output>
        </div>
        <div class="kr-ctl" {...guideTarget(`${eye}:h`)}>
          <Drum
            id="kr-h" label={t.horizLong(axis)} shortLabel={t.horizShort(axis)} kind="scale" accent="gold"
            display={`${cur.ins.pH.toFixed(2)} D`} sub={`${t.radius} ${radiusMm(cur.ins.pH).toFixed(2)} mm`}
            value={cur.ins.pH} min={DRUM.min} max={DRUM.max} step={DRUM.step} ppu={44}
            onStep={onDrum('pH')} disabled={dis} steps={{ less: t.drumLess(t.horizShort(axis)), more: t.drumMore(t.horizShort(axis)) }}
          />
        </div>
        <div class="kr-ctl" {...guideTarget(`${eye}:v`)}>
          <Drum
            id="kr-v" label={t.vertLong(axisV)} shortLabel={t.vertShort(axisV)} kind="scale" accent="ice"
            display={`${cur.ins.pV.toFixed(2)} D`} sub={`${t.radius} ${radiusMm(cur.ins.pV).toFixed(2)} mm`}
            value={cur.ins.pV} min={DRUM.min} max={DRUM.max} step={DRUM.step} ppu={44}
            onStep={onDrum('pV')} disabled={dis} steps={{ less: t.drumLess(t.vertShort(axisV)), more: t.drumMore(t.vertShort(axisV)) }}
          />
        </div>

        <div class="kr-ctl kr-mires" {...guideTarget(`${eye}:mires`)}>
          <span class="kr-mires__k" id="kr-mires-k">{t.miresLabel}</span>
          <div class="kr-chips" role="radiogroup" aria-labelledby="kr-mires-k">
            {MIRE_GRADES.map((m, i) => (
              <button key={m} type="button" role="radio" aria-checked={cur.mires === m} class={`kr-chip${cur.mires === m ? ' is-on' : ''}`} onClick={() => setMires(m)} disabled={dis} title={`${t.mireWord[m]} (${i + 1})`}>
                {t.mireWord[m]}
              </button>
            ))}
          </div>
        </div>

        <div class="kr-readout" aria-live="off">
          <div><span>{t.k1flat}</span><b class="kr-num">{rd.k1.toFixed(2)}</b><em class="kr-num">@ {ax3(rd.axisK1)}</em></div>
          <div><span>{t.k2steep}</span><b class="kr-num">{rd.k2.toFixed(2)}</b><em class="kr-num">@ {ax3(rd.axisK1 + 90)}</em></div>
          <div class="kr-readout__cyl"><span>{t.cylEq}</span><b class="kr-num">{cylNow.toFixed(2)}</b><em>D</em></div>
        </div>

        <div class="kr-cylbar" dir="ltr" aria-hidden="true" title={t.cylBarTitle}>
          <i style={{ width: `${Math.min(100, (cylNow / 6) * 100)}%` }} />
          <span style={{ left: `${(1 / 6) * 100}%` }} /><span style={{ left: `${(3 / 6) * 100}%` }} />
          <em>0</em><em style={{ left: '16.7%' }}>1 D</em><em style={{ left: '50%' }}>3 D</em><em style={{ right: 0 }}>6 D</em>
        </div>

        <div class="kr-note" aria-live="off">
          <span class="kr-eyebrow">{t.readingTitle}</span>
          <p>
            {cylNow < 0.25
              ? t.sphericalNote
              : fix(loc, t.cylNote(cylNow.toFixed(2), t.rule[orientation(rd.axisK1)], ax3(rd.axisK1 + 90)))}
          </p>
          <p class="kr-note__sub">{fix(loc, t.cylSub)}</p>
        </div>
      </GuideShell>
    </LocaleContext.Provider>
  );
}
