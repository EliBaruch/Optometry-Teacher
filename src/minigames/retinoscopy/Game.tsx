import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { EYES, otherEye, pickStrings, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult, type RetinoscopyReflex } from '@core';
import { GuideShell, Icon, buildGuide, guideDir, guideTarget, useHowTo, useRecordOnce, type GuideAction, type GuideStepInput } from '@ui-kit';
import { MeridianDial } from './Dial';
import { LensDrum } from './LensDrum';
import {
  ametropia, clamp, fmtAxis, fmtGross, fmtRx, fmtSigned, meridianDelta, netFromLocks, normalizeRx, quarter, reflexGeo,
  wdPower, wrapPhi, type MeridianLock, type ReflexGeo, type Rx,
} from './optics';
import type { EyeLook, ScopeScene } from './painter';
import { makeChallenge, pickWd, type Challenge } from './practice';
import { report } from './report';
import { LocaleCtx, S, useT } from './strings';
import { ChallengeCard, Debrief } from './Results';
import { assess, type Assessment, type EyeEntry } from './scoring';
import { Scope } from './Scope';
import { Tutorial } from './Tutorial';

const TUT_KEY = 'lumen.retinoscopy.tutorial.v1';

const LENS_MIN = -16;
const LENS_MAX = 16;
const AMP = 1.45; // auto-sweep amplitude in pupil radii
const SWEEP_RATE = 2.9; // rad/s
const REFLEXES: RetinoscopyReflex[] = ['normal', 'dull', 'scissors', 'irregular', 'absent'];
const WD_CHOICES = [0, 1, 1.5, 2];

type Step = 'm1' | 'm2' | 'wd' | 'done';
interface EyeSession {
  phi: number;
  lens: number;
  step: Step;
  m1: MeridianLock | null;
  m2: MeridianLock | null;
  /** working-distance lens chosen by the player; null until a choice is made */
  wd: number | null;
  reflex: RetinoscopyReflex | null;
  net: Rx | null;
  noReflex: boolean;
  touched: { sweep: boolean; lens: boolean; rot: boolean };
}
type Phase = 'measure' | 'challenge' | 'debrief';

const TOL: Record<RetinoscopyReflex, number> = { normal: 0.125, dull: 0.125, scissors: 0.375, irregular: 0.375, absent: -1 };

export function Game({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const loc = ctx.locale;
  const t = pickStrings(S, loc);
  const f = ctx.findings;
  const d = clamp(ctx.difficulty, 0, 1);
  const reduced = ctx.reducedMotion;
  const truth = useMemo(() => ({ OD: normalizeRx(f.refraction.OD), OS: normalizeRx(f.refraction.OS) }) as Record<Eye, Rx>, []);
  const quality = useMemo(() => ({ OD: f.retinoscopyReflex?.OD ?? 'normal', OS: f.retinoscopyReflex?.OS ?? 'normal' }) as Record<Eye, RetinoscopyReflex>, []);
  const wdCm = useMemo(() => pickWd(ctx.rng.fork('wd'), d, ctx.mode), []);
  const wdTrue = wdPower(wdCm);
  const seeds = useMemo(() => {
    const r = ctx.rng.fork('retinoscopy');
    const start = (): number => (d < 0.3 ? 180 : r.pick([180, 90, 45, 135, 165, 120]));
    return { OD: r.int(1, 99999), OS: r.int(1, 99999), startOD: start(), startOS: start() };
  }, []);
  const challenge = useMemo<Challenge | null>(() => (ctx.mode === 'practice' ? makeChallenge(f, wdCm, ctx.rng.fork('challenge'), loc) : null), []);

  const fresh = (eye: Eye): EyeSession => ({
    phi: eye === 'OD' ? seeds.startOD : seeds.startOS, lens: 0, step: 'm1', m1: null, m2: null, wd: null, reflex: null, net: null, noReflex: false,
    touched: { sweep: false, lens: false, rot: false },
  });
  const [eye, setEye] = useState<Eye>('OD');
  const [eyes, setEyes] = useState<Record<Eye, EyeSession>>(() => ({ OD: fresh('OD'), OS: fresh('OS') }));
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  const tutorial = howTo.open;
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [phase, setPhase] = useState<Phase>('measure');
  const [result, setResult] = useState<Assessment | null>(null);
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [auto, setAuto] = useState(!reduced);
  const [guide_, setGuide] = useState(d < 0.5);
  const [note, setNote] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [ui, setUi] = useState<{ motion: ReflexGeo['motion']; neutral: boolean }>({ motion: 'with', neutral: false });
  const [switching, setSwitching] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const t0 = useRef(performance.now());
  /** Test time: from opening to Record, less the time the how-to was on screen. */
  const elapsed = () => Math.max(0, performance.now() - t0.current - howTo.heldMs());
  const recordedMs = useRef(0);
  const assisted = useRef(false);
  const lastSfx = useRef(0);
  const live = useRef({ e1: 0, e2: 0, axis: 180, phi: 180, quality: 'normal' as RetinoscopyReflex, lens: 0, busy: true });
  const geoRef = useRef<ReflexGeo | null>(null);
  const wasNeutral = useRef(false);
  const sw = useRef({ s: 0, manual: 0, t: 0, drag: null as number | null, phi: 180, auto: !reduced, left: false, right: false });
  const eyesRef = useRef(eyes);
  eyesRef.current = eyes;
  const eyeRef = useRef(eye);
  eyeRef.current = eye;

  const cur = eyes[eye];
  const busy = tutorial || phase !== 'measure';
  const tr = truth[eye];
  const wdLive = wdTrue; // the examiner's real distance (lens that the sim uses)
  const err = ametropia(tr, cur.lens, wdLive);
  live.current = { e1: err.e1, e2: err.e2, axis: tr.axis, phi: cur.phi, quality: quality[eye], lens: cur.lens, busy };
  sw.current.auto = auto;

  useEffect(() => { if (!tutorial) rootRef.current?.focus({ preventScroll: true }); }, [tutorial]);

  // ── frame loop hooks used by <Scope>
  const frameRef = useRef<(t: number, dt: number) => ScopeScene>(() => ({} as ScopeScene));
  frameRef.current = (t, dt) => {
    const L = live.current;
    const s = sw.current;
    s.phi = reduced ? L.phi : wrapPhi(s.phi + meridianDelta(s.phi, L.phi) * (1 - Math.exp(-dt * 16)));
    const keyDir = (s.right ? 1 : 0) - (s.left ? 1 : 0);
    let target = s.s;
    let manual = false;
    if (s.drag !== null) { target = s.drag; manual = true; }
    else if (keyDir && !L.busy) { s.manual = clamp(s.manual + keyDir * dt * 2.6, -2.1, 2.1); target = s.manual; manual = true; }
    else if (s.auto && !L.busy) { s.t += dt * SWEEP_RATE; target = AMP * Math.sin(s.t); s.manual = target; }
    else target = s.manual;
    if (manual) { s.manual = target; s.t = Math.asin(clamp(target / AMP, -1, 1)); }
    s.s += (target - s.s) * (1 - Math.exp(-dt * (s.drag !== null ? 34 : 16)));
    return { t, phi: s.phi, s: s.s, e1: L.e1, e2: L.e2, axis: L.axis, quality: L.quality, reduced, unrest: 0.25 + 0.75 * d };
  };
  const geoCb = useRef<(g: ReflexGeo, glow: number) => void>(() => {});
  geoCb.current = (g, glow) => {
    geoRef.current = g;
    ringRef.current?.style.setProperty('--rt-glow', glow.toFixed(3));
  };
  const onDrag = (p: { x: number; y: number } | null) => {
    if (busy) { sw.current.drag = null; return; }
    if (!p) { sw.current.drag = null; return; }
    const P = (sw.current.phi * Math.PI) / 180;
    sw.current.drag = clamp(p.x * Math.cos(P) - p.y * Math.sin(P), -2.1, 2.1);
    update((x) => (x.touched.sweep ? x : { ...x, touched: { ...x.touched, sweep: true } }));
  };

  // low-rate HUD sync (motion guide + neutral flag)
  useEffect(() => {
    const id = window.setInterval(() => {
      const g = geoRef.current;
      if (!g) return;
      const q = live.current.quality;
      const neutral = q !== 'absent' && g.q <= TOL[q];
      setUi((u) => (u.motion === g.motion && u.neutral === neutral ? u : { motion: g.motion, neutral }));
      if (neutral && !wasNeutral.current && !live.current.busy && d < 0.6) ctx.audio.play('sparkle', { volume: 0.22 });
      wasNeutral.current = neutral;
    }, 140);
    return () => clearInterval(id);
  }, []);

  // sweep keys (hold)
  const setKey = (k: 'left' | 'right', v: boolean) => { sw.current[k] = v; };
  useEffect(() => {
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setKey('left', false);
      if (e.key === 'ArrowRight') setKey('right', false);
    };
    const blur = () => { setKey('left', false); setKey('right', false); };
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  const sfx = (id: 'lens-click' | 'dial' | 'tick', pitch = 1, volume = 0.5) => {
    const now = performance.now();
    if (now - lastSfx.current < 40) return;
    lastSfx.current = now;
    ctx.audio.play(id, { pitch, volume });
  };

  const update = (fn: (s: EyeSession) => EyeSession) => {
    const e = eyeRef.current;
    setEyes((p) => ({ ...p, [e]: fn(p[e]) }));
  };
  const canAdjust = () => !busy && eyesRef.current[eyeRef.current].step !== 'done';

  const onLens = (n: number, big: boolean) => {
    if (!canAdjust()) return;
    update((s) => ({ ...s, lens: clamp(quarter(s.lens + n * (big ? 1 : 0.25)), LENS_MIN, LENS_MAX), touched: { ...s.touched, lens: true } }));
    sfx('lens-click', 0.9 + Math.min(0.5, Math.abs(live.current.lens) / 20), 0.5);
    setNote(null);
  };
  const onRotate = (phi: number, how: 'drag' | 'step') => {
    if (!canAdjust() || eyesRef.current[eyeRef.current].step !== 'm1') return;
    update((s) => (s.phi === phi ? s : { ...s, phi, touched: { ...s.touched, rot: true } }));
    sfx(how === 'drag' ? 'tick' : 'dial', 1.1, 0.3);
  };
  const rotateBy = (deg: number) => onRotate(wrapPhi(live.current.phi + deg), 'step');

  const switchEye = (e: Eye) => {
    if (busy || e === eyeRef.current) return;
    setEye(e);
    setSwitching((n) => n + 1);
    setNote(null);
    sw.current.manual = 0;
    ctx.audio.play('whoosh', { volume: 0.45 });
  };

  const burstAt = (perfect = false) => {
    const r = ringRef.current?.getBoundingClientRect();
    if (r) ctx.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind: perfect ? 'stars' : 'sparks', count: perfect ? 28 : 14, color: '#2257f0' });
  };

  const pickReflex = (r: RetinoscopyReflex) => {
    if (busy || cur.step === 'done') return;
    update((s) => ({ ...s, reflex: r }));
    ctx.audio.play('select', { volume: 0.4 });
  };

  const lockMeridian = () => {
    const s = eyesRef.current[eyeRef.current];
    const L = live.current;
    const g = reflexGeo(L.e1, L.e2, L.axis, s.phi);
    const tol = TOL[L.quality];
    const neutral = tol > 0 && g.q <= tol;
    if (guide_ && d >= 0.5) assisted.current = true;
    const lock: MeridianLock = { phi: s.phi, gross: s.lens, neutral };
    setNote(neutral
      ? { text: t.noteNeutral(fmtGross(s.lens)), tone: 'ok' }
      : { text: g.motion === 'with' ? t.noteWith : g.motion === 'against' ? t.noteAgainst : t.noteBroken, tone: 'warn' });
    ctx.audio.play(neutral ? 'success' : 'select', { pitch: neutral ? 1.25 : 1, volume: 0.6 });
    burstAt();
    if (s.step === 'm1') update((x) => ({ ...x, m1: lock, step: 'm2', phi: wrapPhi(lock.phi + 90) }));
    else update((x) => ({ ...x, m2: lock, step: 'wd' }));
  };

  const confirmEye = () => {
    const s = eyesRef.current[eyeRef.current];
    if (s.step === 'done') {
      update(() => ({ ...fresh(eyeRef.current) }));
      ctx.audio.play('back', { volume: 0.5 });
      return;
    }
    if (s.reflex === 'absent') {
      update((x) => ({ ...x, noReflex: true, net: null, step: 'done' }));
    } else if (s.m1 && s.m2 && s.reflex && s.wd !== null) {
      const wd = s.wd;
      update((x) => ({ ...x, net: netFromLocks(s.m1!, s.m2!, wd), step: 'done' }));
    } else return;
    ctx.audio.play('success', { pitch: 1.1 });
    burstAt(true);
    // No automatic eye change: the shell offers "Go to the left eye" as the next action.
  };

  const redo = () => {
    update(() => fresh(eyeRef.current));
    setNote(null);
    ctx.audio.play('back', { volume: 0.5 });
  };

  /** Enter / L: press the pinned step action, so a blocked one explains itself the same way as a click. */
  const primary = () => {
    if (busy) return;
    rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click();
  };

  const entryOf = (e: Eye): EyeEntry | null => {
    const s = eyes[e];
    if (s.step !== 'done') return null;
    return { net: s.net, noReflex: s.noReflex, reflex: s.reflex, wdUsed: s.wd ?? 0, m1: s.m1, m2: s.m2 };
  };
  const resultOf = (a: Assessment, quiz: boolean | null): MiniGameResult => {
    const accuracy = quiz === null ? a.accuracy : 0.75 * a.accuracy + 0.25 * (quiz ? 1 : 0);
    return {
      testId: ctx.testId,
      accuracy: Math.round(accuracy * 1000) / 1000,
      timeMs: Math.round(recordedMs.current),
      findings: report(ctx.findings, ctx.patient, loc),
      perfect: a.perfect && quiz !== false,
    };
  };
  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". */
  const record = () => {
    if (busy) return;
    recordedMs.current = elapsed();
    const a = assess(f, wdTrue, { OD: entryOf('OD'), OS: entryOf('OS') }, recordedMs.current, assisted.current);
    setResult(a);
    const anyDone = EYES.some((e) => eyes[e].step === 'done');
    ctx.audio.play(a.perfect ? 'levelup' : anyDone ? 'success' : 'select');
    const r = ringRef.current?.getBoundingClientRect();
    if (r && anyDone) {
      ctx.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind: a.perfect ? 'stars' : 'sparks', count: a.perfect ? 40 : 18, color: '#2257f0' });
      if (a.perfect) ctx.fx.floatText(t.perfectFloat, r.left + r.width / 2, r.top - 12, { color: '#2257f0' });
    }
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record(resultOf(a, null));
    setPhase(challenge ? 'challenge' : 'debrief');
  };
  const onAnswer = (ok: boolean) => {
    setAnswer(ok);
    ctx.audio.play(ok ? 'success' : 'fail');
    if (!ok && !reduced) ctx.fx.shake(4, 220);
  };
  /** The review's Done. In practice the recognition quiz may still amend the score. */
  const finish = () => {
    if (result) chart.finish(resultOf(result, answer));
  };
  const closeTutorial = () => {
    howTo.close();
    rootRef.current?.focus({ preventScroll: true });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || busy) return;
    const tgt = e.target as HTMLElement;
    const onButton = !!tgt.closest?.('button');
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      setKey(e.key === 'ArrowLeft' ? 'left' : 'right', true);
      e.preventDefault();
      return;
    }
    const k = e.key;
    const fns: Record<string, () => void> = {
      ArrowUp: () => rotateBy(e.shiftKey ? 1 : 5),
      ArrowDown: () => rotateBy(e.shiftKey ? -1 : -5),
      '[': () => rotateBy(1),
      ']': () => rotateBy(-1),
      '+': () => onLens(1, e.shiftKey),
      '=': () => onLens(1, e.shiftKey),
      '-': () => onLens(-1, e.shiftKey),
      _: () => onLens(-1, true),
      PageUp: () => onLens(4, false),
      PageDown: () => onLens(-4, false),
      g: () => setGuide((v) => !v),
      e: () => switchEye(otherEye(eye)),
      l: primary,
    };
    if (!onButton) {
      fns.Enter = primary;
      fns[' '] = () => setAuto((v) => !v);
    }
    const fn = fns[k] ?? fns[k.toLowerCase()];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  // ── derived view
  const dir = guideDir(loc);
  const m1 = cur.m1;
  const m2 = cur.m2;
  const axisNow = fmtAxis(Math.round(cur.phi) || 180);

  // ── the step model: the one source of the next-step line, the checklist, blocked reasons and the Record gate
  const stepsOf = (e: Eye): GuideStepInput[] => {
    const s = eyes[e];
    const reflex: GuideStepInput = { id: `${e}:reflex`, eye: e, label: t.stepReflex, detail: t.detailReflex, done: !!s.reflex, value: s.reflex ? t.reflexShort[s.reflex] : undefined };
    if (s.noReflex || (s.reflex === 'absent' && s.step !== 'done')) {
      return [reflex, { id: `${e}:none`, eye: e, label: t.stepNone, detail: t.detailNone, done: s.step === 'done' }];
    }
    // Saying "that is neutral" is coaching: only where the game coaches (as before, below 0.6).
    const atNeutral = e === eye && ui.neutral && d < 0.6;
    const offNeutral = s.m1?.neutral === false || s.m2?.neutral === false;
    const lockValue = (l: MeridianLock | null) => (l ? `${fmtGross(l.gross)} · ${fmtAxis(Math.round(l.phi) || 180)}°` : undefined);
    return [
      reflex,
      { id: `${e}:m1`, eye: e, label: t.stepM(1), detail: atNeutral && s.step === 'm1' ? t.detailNeutral : t.detailM1, done: !!s.m1, value: lockValue(s.m1) },
      { id: `${e}:m2`, eye: e, label: t.stepM(2), detail: atNeutral && s.step === 'm2' ? t.detailNeutral : t.detailM2, done: !!s.m2, value: lockValue(s.m2) },
      {
        id: `${e}:wd`, eye: e, label: t.stepWd, done: s.wd !== null, value: s.wd === null ? undefined : s.wd === 0 ? t.none : `+${s.wd.toFixed(2)}\u00A0D`,
        detail: offNeutral ? t.detailWdOff : d <= 0.5 ? t.detailWdEasy(wdTrue.toFixed(2), wdCm) : t.detailWd(wdCm),
      },
      { id: `${e}:confirm`, eye: e, label: t.stepConfirm, detail: t.detailConfirm, done: s.step === 'done', value: s.step === 'done' && s.net ? fmtRx(s.net) : undefined },
    ];
  };
  const guide = buildGuide({ steps: EYES.flatMap(stepsOf), eye });

  // ── the pinned step action of this state
  const action: GuideAction | null = cur.step === 'done' ? null
    : cur.reflex === 'absent' ? { label: t.confirmNoReflex, icon: 'check', step: `${eye}:none`, onPress: confirmEye }
      : cur.step === 'm1' ? { label: t.lockM(1, axisNow), icon: 'lock', step: `${eye}:m1`, onPress: lockMeridian }
        : cur.step === 'm2' ? { label: t.lockM(2, axisNow), icon: 'lock', step: `${eye}:m2`, onPress: lockMeridian }
          : { label: t.confirmNet, icon: 'check', step: `${eye}:confirm`, needs: [`${eye}:reflex`, `${eye}:wd`], onPress: confirmEye };
  const secondary: GuideAction | null = cur.step === 'done' ? { label: t.reMeasure(eye), icon: 'refresh', onPress: confirmEye }
    : cur.step !== 'm1' ? { label: t.startAgain, icon: 'refresh', onPress: redo }
      : null;

  const net = m1 && m2 && cur.wd !== null ? netFromLocks(m1, m2, cur.wd) : null;
  const look = useMemo<EyeLook>(() => {
    const dark = f.pupils?.sizeDarkMm?.[eye] ?? 6;
    return { skin: ctx.patient.avatar.skin, iris: ctx.patient.avatar.irisColor, seed: eye === 'OD' ? seeds.OD : seeds.OS, pupilFrac: clamp(dark / 11.8, 0.5, 0.6), eye };
  }, [eye]);
  const guideText = ui.motion === 'with' ? t.guideWith : ui.motion === 'against' ? t.guideAgainst : ui.motion === 'skew' ? t.guideBroken : t.guideNeutral;
  const sweepMeridian = fmtAxis(Math.round(cur.phi) || 180);
  const streakAxis = fmtAxis(Math.round(wrapPhi(cur.phi + 90)) || 180);

  const scope = (
    <section class={`rt-scope${switching ? ' is-switching' : ''}`} key={`scope-${switching}`} aria-label={t.scopeAria(eye)}>
      <div class="rt-bezel">
        <Scope look={look} frame={frameRef} onGeo={geoCb} onDrag={onDrag} disabled={busy} label={t.pupilAria(eye)} />
        <div class="rt-ring" ref={ringRef} aria-hidden="true" data-on={d < 0.6 || guide_ ? '1' : '0'} />
      </div>
      <span class="rt-scope__eye" aria-hidden="true">{eye}</span>
      <span class="rt-scope__wd" dir={dir}><Icon name="target" /> {t.wdChip(wdCm)}</span>
      {guide_ && cur.step !== 'done' && quality[eye] !== 'absent' && (
        <span class={`rt-guide rt-guide--${ui.motion}`} aria-live="off" dir={dir}>
          <i aria-hidden="true">{ui.motion === 'with' ? '▸▸' : ui.motion === 'against' ? '◂▸' : ui.motion === 'skew' ? '✕' : '●'}</i> {guideText}
        </span>
      )}
      {cur.step === 'done' && <span class="rt-scope__lock" dir={dir}><Icon name="lock" /> {t.done}</span>}
      {/* What the last lock found: on the view, which never scrolls away. */}
      <div class="rt-scope__say" aria-live="polite" dir={dir}>
        {note ? <p class={`rt-note rt-note--${note.tone}`} key={note.text}>{note.text}</p>
          : !cur.touched.sweep && !auto && cur.step === 'm1' && !tutorial ? <p class="rt-scope__tip">{t.dragTip}</p> : null}
      </div>
    </section>
  );

  const status = (
    <div class="rt-progress" dir="ltr">
      {EYES.map((e) => {
        const s = eyes[e];
        return (
          <span key={e} class={`rt-progress__e${s.step === 'done' ? ' is-done' : ''}${e === eye ? ' is-cur' : ''}`}>
            <b>{e}</b>
            <span class="rt-num"><bdi>{s.step === 'done' ? (s.noReflex ? t.noReflexLower : fmtRx(s.net!)) : s.m1 ? t.meridianN(s.step === 'm1' ? '1' : '2') : t.notMeasured}</bdi></span>
          </span>
        );
      })}
    </div>
  );

  return (
    <LocaleCtx.Provider value={loc}>
      <GuideShell
        ctx={ctx} class="rt-root" rootRef={rootRef} onKeyDown={onKey}
        title={t.title} icon="retinoscopy"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial onClose={closeTutorial} />}
        eye={{ value: eye, onChange: switchEye }}
        action={action} secondary={secondary} onRecord={record}
        status={status} view={scope} controlsLabel={t.controls} busy={phase !== 'measure'}
        overlay={
          phase === 'challenge' && challenge ? <ChallengeCard challenge={challenge} onAnswer={onAnswer} onNext={() => setPhase('debrief')} />
            : phase === 'debrief' && result ? <Debrief assessment={result} practice={ctx.mode === 'practice'} challengeCorrect={answer} onDone={finish} />
              : null
        }
      >
        <div class="rt-reflex" {...guideTarget(`${eye}:reflex`)}>
          <span class="rt-k" id="rt-reflex-k">{t.reflexQuality}</span>
          <div class="rt-chips" role="radiogroup" aria-labelledby="rt-reflex-k">
            {REFLEXES.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={cur.reflex === r} class={`rt-chip${cur.reflex === r ? ' is-on' : ''}`} onClick={() => pickReflex(r)} disabled={busy || cur.step === 'done'}>
                {t.reflexShort[r]}
              </button>
            ))}
          </div>
        </div>

        <div class="rt-row rt-row--dial" {...guideTarget(`${eye}:m1`)}>
          <MeridianDial value={cur.phi} onChange={onRotate} disabled={busy || cur.step !== 'm1'} />
          <div class="rt-dialinfo">
            <p class="rt-k">{t.sweepMeridian}</p>
            <p class="rt-dialinfo__v"><span class="rt-big rt-num">{sweepMeridian}°</span> <span class="rt-sub">{t.streakAxis(streakAxis)}</span></p>
            <div class="rt-toggles">
              <button type="button" class={`rt-toggle${auto ? ' is-on' : ''}`} onClick={() => setAuto((v) => !v)} aria-pressed={auto} disabled={busy} title={t.autoSweepTitle}>
                <Icon name={auto ? 'pause' : 'play'} /> {t.autoSweep}
              </button>
              <button type="button" class={`rt-toggle${guide_ ? ' is-on' : ''}`} onClick={() => setGuide((v) => !v)} aria-pressed={guide_} disabled={busy} title={t.guideTitle}>
                <Icon name="eye" /> {t.guide}
              </button>
            </div>
            {cur.step !== 'm1' && cur.step !== 'done' && <p class="rt-lockednote"><Icon name="lock" /> {t.secondMeridian}</p>}
          </div>
        </div>

        <div class="rt-lens" {...guideTarget(`${eye}:m1`, `${eye}:m2`)}>
          <div class="rt-lens__meta">
            <div class="rt-lens__lab">
              <span class="rt-k">{t.trialLens}</span>
              <span class="rt-rack__spam" dir="auto" aria-hidden="true">{t.spam.map((x) => <span key={x.b}><b>{x.b}</b>{x.t}{x.sep}</span>)}</span>
            </div>
            <output class="rt-big rt-num rt-lens__v">{fmtGross(cur.lens)}</output>
          </div>
          <LensDrum value={cur.lens} min={LENS_MIN} max={LENS_MAX} onStep={onLens} disabled={busy || cur.step === 'done'} />
          <div class="rt-rack" dir="ltr" role="group" aria-label={t.lensRack}>
            {[-1, -0.25, 0.25, 1].map((v) => (
              <button key={v} type="button" class={`rt-jewel rt-jewel--${v < 0 ? 'minus' : 'plus'}`} onClick={() => onLens(v > 0 ? 1 : -1, Math.abs(v) === 1)} disabled={busy || cur.step === 'done'} aria-label={t.dioptres(fmtSigned(v))}>
                {fmtSigned(v).replace('0.', '.').replace('1.00', '1')}
              </button>
            ))}
            <button type="button" class="rt-jewel rt-jewel--zero" onClick={() => onLens(-cur.lens / 0.25, false)} disabled={busy || cur.step === 'done' || cur.lens === 0} aria-label={t.resetLens}>0</button>
          </div>
        </div>

        <div class="rt-cross">
          <PowerCross cur={cur} wd={cur.wd} />
          <div class="rt-cross__txt">
            {cur.step === 'wd' && (
              <div class="rt-wd" role="group" aria-label={t.wdGroup} {...guideTarget(`${eye}:wd`)}>
                <span class="rt-k">{t.subtractWd}</span>
                <div class="rt-chips">
                  {WD_CHOICES.map((w) => (
                    <button key={w} type="button" class={`rt-chip${cur.wd === w ? ' is-on' : ''}`} aria-pressed={cur.wd === w} onClick={() => { update((x) => ({ ...x, wd: w })); sfx('dial', 1.2, 0.4); }} disabled={busy}>
                      {w === 0 ? t.none : <bdi dir="ltr">{`+${w.toFixed(2)}`}</bdi>}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p class="rt-net"><span class="rt-k">{t.netRx}</span><b class="rt-num"><bdi>{cur.step === 'done' && cur.noReflex ? t.noReflex : net && (cur.step === 'wd' || cur.step === 'done') ? fmtRx(cur.net ?? net) : '—'}</bdi></b></p>
          </div>
        </div>
      </GuideShell>
    </LocaleCtx.Provider>
  );
}

/** Power cross: the two locked meridians drawn at their real angles with gross (or net) values. */
function PowerCross({ cur, wd }: { cur: EyeSession; wd: number | null }) {
  const tx = useT();
  const arm = (lock: MeridianLock | null, idx: number): JSX.Element | null => {
    if (!lock) return null;
    const t = (lock.phi * Math.PI) / 180;
    const x = Math.cos(t);
    const y = -Math.sin(t);
    const showNet = (cur.step === 'wd' || cur.step === 'done') && wd !== null;
    const v = lock.gross - (showNet ? wd! : 0);
    return (
      <g key={idx} class="rt-cross__arm">
        <line x1={60 - x * 40} y1={60 - y * 40} x2={60 + x * 40} y2={60 + y * 40} />
        <text x={60 + x * 49} y={60 + y * 49 + 3} class="rt-cross__n">{fmtSigned(v)}</text>
        <text x={60 - x * 49} y={60 - y * 49 + 3} class="rt-cross__d">{fmtAxis(Math.round(lock.phi) || 180)}</text>
      </g>
    );
  };
  const t = (cur.phi * Math.PI) / 180;
  return (
    <svg class="rt-crossv" dir="ltr" viewBox="0 0 120 120" role="img" aria-label={tx.crossAria}>
      <circle cx="60" cy="60" r="46" class="rt-cross__ring" />
      {cur.step !== 'done' && cur.step !== 'wd' && <line class="rt-cross__live" x1={60 - Math.cos(t) * 36} y1={60 + Math.sin(t) * 36} x2={60 + Math.cos(t) * 36} y2={60 - Math.sin(t) * 36} />}
      {arm(cur.m1, 1)}
      {arm(cur.m2, 2)}
      <circle cx="60" cy="60" r="2.6" class="rt-cross__hub" />
    </svg>
  );
}
