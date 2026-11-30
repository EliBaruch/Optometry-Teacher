import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EYES, isolateLtr, pickStrings, type Eye, type MiniGameContext, type MiniGameDone } from '@core';
import { Button, GuideShell, Icon, guideTarget, useHowTo, useRecordOnce, type GuideAction } from '@ui-kit';
import { Drum } from './Drum';
import { Stick } from './Stick';
import { PrepSteps, PrepView, useStripHold } from './Prep';
import { Tutorial } from './Tutorial';
import { Debrief, QuizCard } from './Debrief';
import { FieldPainter } from './painter';
import {
  alignQuality, apparentOffset, CENTRE_TOL, centreError, clamp, CONTACT_LIMIT_S, CONTACT_WARN_S, DIAL_MAX, DIAL_MIN, DIAL_PRESET, drift, driftAmplitude,
  dyeBias, endpointOf, fmtGrams, ICARE_SHOTS, icareMean, icareSd, icareShot, LOCK_CENTRE_MAX, lockRefusal, pulse, pulseAmp, type IcareShot, type Method,
} from './optics';
import { assess, type Assessment, type EyeMeasure } from './scoring';
import { makeChallenge } from './practice';
import { buildReport, clockTime } from './report';
import { tonGuide } from './steps';
import { fix, S as STR } from './strings';
import { LocaleContext } from './locale';

const TUT_KEY = 'lumen.tonometry.tutorial.v1';

interface Sim {
  t: number;
  active: number;
  dial: number;
  stickX: number; stickY: number; keyX: number; keyY: number;
  hx: number; hy: number;
  dye: number;
  contact: number;
  blinkAt: number; blinkStart: number;
  shot: number; shotDir: number;
  tickAt: number;
  phase: number;
  start: Record<Eye, { x: number; y: number }>;
  /** the player has turned the drum for this eye (a never-moved drum is not a reading) */
  moved: Record<Eye, boolean>;
}

const gauss = (rng: { next(): number }) => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());

export function Game({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const { audio, fx } = ctx;
  const reduced = ctx.reducedMotion;
  const loc = ctx.locale ?? 'en';
  const t = pickStrings(STR, loc);
  const f = (s: string) => fix(loc, s);
  const rng = useMemo(() => ctx.rng.fork('tonometry'), []);
  const [method, setMethod] = useState<Method>('goldmann');
  const [eye, setEye] = useState<Eye>('OD');
  const [phase, setPhase] = useState<'prep' | 'measure' | 'review'>('prep');
  // The how-to: opens the first time, reopens from the shell's "How to" button, holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);
  const [numbed, setNumbed] = useState(false);
  const [drop, setDrop] = useState(false);
  const [measures, setMeasures] = useState<Partial<Record<Eye, EyeMeasure>>>({});
  const [shots, setShots] = useState<Record<Eye, IcareShot[]>>({ OD: [], OS: [] });
  /** the ring has been brought into the target at least once, per eye (the "Centre" step) */
  const [centred, setCentred] = useState<Record<Eye, boolean>>({ OD: false, OS: false });
  const [ui, setUi] = useState({ cx: 0, cy: 0, contact: 0, err: 1, ep: 'apart' as ReturnType<typeof endpointOf>, dye: 0, dial: DIAL_PRESET });
  const [dyeUi, setDyeUi] = useState(0);
  const [lastShot, setLastShot] = useState<IcareShot | null>(null);
  const [refused, setRefused] = useState<'centre' | 'drum' | null>(null);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [pick, setPick] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const painter = useMemo(() => new FieldPainter(), []);
  const sim = useRef<Sim>({
    t: 0, active: 0, dial: DIAL_PRESET, stickX: 0, stickY: 0, keyX: 0, keyY: 0, hx: 0, hy: 0, dye: 0, contact: 0,
    blinkAt: 4, blinkStart: -9, shot: 0, shotDir: 0, tickAt: 0, phase: rng.float(0, 6.28),
    start: (() => {
      const mk = () => {
        const a = rng.float(0, Math.PI * 2);
        const m = rng.float(0.42, 0.75);
        return { x: Math.cos(a) * m, y: Math.sin(a) * m };
      };
      return { OD: mk(), OS: mk() };
    })(),
    moved: { OD: false, OS: false },
  });
  const S = sim.current;
  const live = useRef({ method, eye, phase, tutorial: howTo.open, shots, measures, ui });
  live.current = { method, eye, phase, tutorial: howTo.open, shots, measures, ui };
  const amp = driftAmplitude(ctx.difficulty, reduced);
  /** Ring centre for an eye: the one drawn is the one scored (lock, shots), reduced motion included. */
  const ringCentre = (e: Eye) => {
    const st = S.start[e];
    const dr = drift(S.t, amp, S.phase);
    return { x: st.x + dr.x + S.hx, y: st.y + dr.y + S.hy };
  };
  const challenge = useMemo(() => (ctx.mode === 'practice' ? makeChallenge(ctx.findings, rng.fork('quiz'), method, loc) : null), [method]);

  const play = (id: Parameters<typeof audio.play>[0], o?: { volume?: number; pitch?: number }) => audio.play(id, o);

  // ───────────── render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    let raf = 0;
    let last = performance.now();
    let uiAt = 0;
    let size = 0;
    let dpr = 1;
    const fit = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.max(120, Math.round(r.width * dpr));
      if (px !== size) {
        size = px;
        canvas.width = canvas.height = px;
      }
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(canvas);
    fit();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const L = live.current;
      const s = sim.current;
      s.t += dt;
      const running = L.phase === 'measure' && !L.tutorial;
      if (running) {
        s.active += dt;
        const vx = clamp(s.stickX + s.keyX, -1, 1);
        const vy = clamp(s.stickY + s.keyY, -1, 1);
        s.hx = clamp(s.hx + vx * dt * 0.75, -1.6, 1.6);
        s.hy = clamp(s.hy + vy * dt * 0.75, -1.6, 1.6);
        if (L.method === 'goldmann') {
          s.contact += dt;
          s.dye = Math.max(0, s.dye - 0.0028 * dt);
        }
      }
      const { x: cx, y: cy } = ringCentre(L.eye);
      // blink
      if (running && s.t > s.blinkAt) {
        s.blinkStart = s.t;
        s.blinkAt = s.t + rng.float(5, 9.5) - 2.5 * ctx.difficulty;
      }
      const bp = (s.t - s.blinkStart) / 0.5;
      const blink = bp >= 0 && bp <= 1 ? Math.sin(Math.PI * bp) ** 1.5 * (reduced ? 0.45 : 1) : 0;
      // iCare probe travel
      if (s.shotDir !== 0) {
        s.shot += s.shotDir * dt * 7;
        if (s.shot >= 1) { s.shot = 1; s.shotDir = -1; }
        if (s.shot <= 0) { s.shot = 0; s.shotDir = 0; }
      }
      const T = ctx.findings.iop[L.eye];
      const off = apparentOffset(s.dial, T, dyeBias(s.dye), pulse(s.t, pulseAmp(T, ctx.difficulty)));
      if (L.phase === 'measure') {
        painter.draw(g, size, ctx.findings, L.eye, L.method, { t: s.t, cx, cy, offset: off, dye: s.dye, blink, shot: s.shot, reduced });
      }
      if (now - uiAt > 120) {
        uiAt = now;
        const err = centreError(cx, cy);
        const ep = endpointOf(apparentOffset(s.dial, T, dyeBias(s.dye), 0), 0.9);
        setUi({ cx, cy, contact: s.contact, err, ep, dye: s.dye, dial: s.dial });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); };
  }, [phase]);

  // the "Centre" step is done the first time the ring sits in the target for this eye
  useEffect(() => {
    if (phase !== 'measure' || howTo.open || centred[eye]) return;
    // measured afresh for the eye on the instrument: `ui` may still describe the eye just left
    const rc = ringCentre(eye);
    if (centreError(rc.x, rc.y) <= CENTRE_TOL) setCentred((c) => ({ ...c, [eye]: true }));
  }, [ui.err, eye, phase]);

  /** Press the shell's pinned step action, so a blocked one explains itself exactly as a click does. */
  const pressAction = () => rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click();

  // ───────────── keyboard (the shell owns "?", Escape for the how-to, and the Record gate)
  const axis = (k: string): [number, number] | null =>
    k === 'w' || k === 'W' ? [0, -1] : k === 's' || k === 'S' ? [0, 1] : k === 'a' || k === 'A' ? [-1, 0] : k === 'd' || k === 'D' ? [1, 0] : null;
  const onKey = (e: KeyboardEvent) => {
    if (live.current.tutorial || live.current.phase === 'review' || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = axis(e.key);
    if (a && live.current.phase === 'measure') {
      if (a[0]) sim.current.keyX = a[0];
      if (a[1]) sim.current.keyY = a[1];
      e.preventDefault();
      return;
    }
    if (live.current.phase !== 'measure') return;
    const onBtn = (e.target as HTMLElement).tagName === 'BUTTON';
    if (e.key === 'l' || e.key === 'L' || (e.key === 'Enter' && !onBtn)) { e.preventDefault(); pressAction(); }
    else if (e.key === ' ' && !onBtn && live.current.method === 'icare') { e.preventDefault(); pressAction(); }
    else if (e.key === 'f' || e.key === 'F') addDye(0.12);
    else if (e.key === 'b' || e.key === 'B') addDye(-0.12);
  };
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const up = (e: KeyboardEvent) => {
      const a = axis(e.key);
      if (!a) return;
      if (a[0]) sim.current.keyX = 0;
      if (a[1]) sim.current.keyY = 0;
    };
    root.addEventListener('keyup', up);
    return () => root.removeEventListener('keyup', up);
  }, []);

  useEffect(() => { if (!howTo.open) rootRef.current?.focus({ preventScroll: true }); }, [howTo.open]);

  // ───────────── actions
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const strip = useStripHold({ numbed, dye: dyeUi, active: phase === 'prep' && method === 'goldmann', onDye: (v) => { S.dye = v; setDyeUi(v); } });

  const instil = () => {
    if (numbed || drop) return;
    setDrop(true);
    play('pop');
    timers.current.push(window.setTimeout(() => { setNumbed(true); setDrop(false); play('sparkle'); }, reduced ? 100 : 900));
  };

  const addDye = (d: number) => {
    if (live.current.method !== 'goldmann') return;
    S.dye = clamp(S.dye + d, 0, 1);
    play('tick', { pitch: d > 0 ? 1.1 : 0.9 });
  };

  const setDial = (v: number) => {
    const nv = clamp(v, DIAL_MIN, DIAL_MAX);
    if (Math.round(nv) !== Math.round(S.dial) && S.t - S.tickAt > 0.035) {
      S.tickAt = S.t;
      play('dial', { pitch: 0.9 + nv / 100 });
    }
    if (nv !== S.dial) {
      S.moved[live.current.eye] = true;
      setRefused((r) => (r === 'drum' ? null : r));
    }
    S.dial = nv;
    setUi((u) => ({ ...u, dial: nv }));
  };

  const scopeRef = useRef<HTMLElement>(null);
  const glow = () => {
    const el = scopeRef.current;
    if (!el || reduced) return;
    el.classList.remove('is-bloom');
    void el.offsetWidth;
    el.classList.add('is-bloom');
  };

  const burstAtScope = (kind: 'sparks' | 'stars' | 'confetti') => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (r) fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind, count: 26, color: '#2257f0' });
  };

  /** Lock the Goldmann reading of the eye on the instrument. No eye change follows by itself. */
  const lock = () => {
    const L = live.current;
    if (L.method !== 'goldmann' || L.phase !== 'measure') return;
    const e = L.eye;
    const T = ctx.findings.iop[e];
    const rc = ringCentre(e);
    const centreErr = centreError(rc.x, rc.y);
    const why = lockRefusal(centreErr, S.moved[e]);
    if (why) {
      play('error');
      setRefused(why);
      return;
    }
    setRefused(null);
    const m: EyeMeasure = {
      eye: e, method: 'goldmann', reading: Math.round(S.dial), truth: T,
      centreErr, dye: S.dye, contactS: S.contact,
    };
    play('lens-click');
    glow();
    const err = Math.abs(m.reading - T);
    if (err <= 1 && alignQuality(m.centreErr) > 0.85) { play('success'); burstAtScope('stars'); fx.floatText(loc === 'he' ? isolateLtr(`${m.reading} mmHg`) : `${m.reading} mmHg`, innerWidth / 2, innerHeight / 2, { color: '#2257f0', size: 28 }); }
    setMeasures((p) => ({ ...p, [e]: m }));
  };

  const shoot = () => {
    const L = live.current;
    if (L.method !== 'icare' || L.phase !== 'measure' || S.shotDir !== 0) return;
    const e = L.eye;
    const list = L.shots[e];
    if (list.filter((x) => x.accepted).length >= ICARE_SHOTS) return;
    const rc = ringCentre(e);
    const c = centreError(rc.x, rc.y);
    const sh = icareShot(ctx.findings.iop[e], c, gauss(rng));
    S.shotDir = 1;
    play(sh.accepted ? 'tick' : 'error', { pitch: 1.3 });
    setLastShot(sh);
    const next = [...list, sh];
    setShots((p) => ({ ...p, [e]: next }));
    const acc = next.filter((x) => x.accepted);
    if (acc.length >= ICARE_SHOTS) {
      const mean = icareMean(next)!;
      const cErr = next.reduce((a, x) => a + x.err, 0) / next.length;
      const m: EyeMeasure = { eye: e, method: 'icare', reading: mean, truth: ctx.findings.iop[e], centreErr: cErr, dye: 0.5, contactS: 0, shots: acc.length };
      timers.current.push(window.setTimeout(() => {
        play('lens-click');
        setMeasures((p) => ({ ...p, [e]: m }));
      }, 500));
    }
  };

  /** Only the player changes eye: the shell's OD | OS switch or its "Go to the left eye" hand-over. */
  const switchEye = (e: Eye) => {
    if (e === live.current.eye) return;
    S.hx = S.hy = 0;
    S.contact = 0;
    S.dial = live.current.measures[e]?.reading ?? DIAL_PRESET;
    S.shot = 0; S.shotDir = 0;
    live.current.eye = e;
    setEye(e);
    setLastShot(null);
    setRefused(null);
    play('lens-click');
  };

  const chooseMethod = (m: Method) => {
    if (m === method || Object.keys(measures).length > 0) return;
    play('lens-click');
    S.dial = DIAL_PRESET; S.hx = S.hy = 0; S.contact = 0;
    S.moved = { OD: false, OS: false };
    setCentred({ OD: false, OS: false });
    setRefused(null);
    live.current.method = m;
    setMethod(m);
    setPick(null);
    setPhase(m === 'icare' ? 'measure' : numbed && S.dye > 0.1 ? 'measure' : 'prep');
  };

  const enterMeasure = () => { play('whoosh'); S.dye = Math.max(S.dye, 0.1); S.contact = 0; setPhase('measure'); };

  // ───────────── Record (called by the shell: at once when nothing is missing, or after "Record anyway")
  const record = () => {
    if (phase === 'review') return;
    const a = assess(measures, S.active * 1000);
    const quizCorrect = challenge ? pick === challenge.correct : null;
    const accuracy = quizCorrect === null ? a.accuracy : a.accuracy * 0.75 + (quizCorrect ? 0.25 : 0);
    const perfect = a.perfect && (quizCorrect === null || quizCorrect) && method === 'goldmann';
    play('stamp');
    play(accuracy > 0.65 ? 'success' : 'fail');
    setAssessment(a);
    // The result is final here and goes to the chart now; the review after it only explains.
    chart.record({
      testId: 'tonometry',
      accuracy: clamp(accuracy, 0, 1),
      timeMs: Math.round(S.active * 1000),
      findings: buildReport(ctx.findings, method, clockTime(), loc),
      perfect,
    });
    setPhase('review');
  };

  // ───────────── the step model and the pinned actions
  const guide = tonGuide({ method, phase, eye, numbed, dye: phase === 'prep' ? dyeUi : ui.dye, measures, centred, centreErr: ui.err, shots, quiz: !!challenge, quizAnswered: pick !== null, t, fix: f });
  const measured = measures[eye];
  const iShots = shots[eye];
  const accepted = iShots.filter((x) => x.accepted);
  const lockBlocked = ui.err > LOCK_CENTRE_MAX ? t.blockCentre : !S.moved[eye] ? t.blockDrum : null;
  const action: GuideAction | null = phase === 'prep'
    ? (!numbed ? { label: drop ? t.instilling : t.instil, icon: 'tonometry', step: 'numb', onPress: instil }
      : { label: t.toSlitLamp, icon: 'arrow-right', step: 'dye', blocked: dyeUi < 0.12 ? t.needDye : null, onPress: enterMeasure })
    : phase !== 'measure' || measured ? null
      : method === 'goldmann'
        ? { label: f(t.lock(eye)), icon: 'lock', step: `${eye}:lock`, needs: [`${eye}:centre`], blocked: lockBlocked, onPress: lock }
        : { label: t.shoot, icon: 'target', step: `${eye}:shots`, needs: [`${eye}:centre`], onPress: shoot };
  // a measured Goldmann eye can be locked again (the reading is replaced)
  const secondary: GuideAction | null = phase === 'measure' && measured && method === 'goldmann'
    ? { label: f(t.relock(eye, measured.reading)), icon: 'refresh', onPress: lock }
    : null;

  // ───────────── derived UI
  const centredNow = ui.err <= CENTRE_TOL;
  const longContact = ui.contact > CONTACT_WARN_S;
  const showQuiz = !!challenge && phase === 'measure' && (guide.current?.id === 'quiz' || pick !== null || EYES.every((e) => measures[e]));

  const view = phase === 'prep' ? (
    <PrepView findings={ctx.findings} eye={eye} dye={dyeUi} reduced={reduced} drop={drop} holding={strip.holding} />
  ) : (
    <section ref={scopeRef} class="tn-scope" dir="ltr" aria-label={t.scopeLabel(eye)} data-centre-err={ui.err.toFixed(2)} data-endpoint={ui.ep} data-cx={ui.cx.toFixed(2)} data-cy={ui.cy.toFixed(2)}>
      {phase === 'measure' && <canvas ref={canvasRef} class="tn-canvas" role="img" aria-label={method === 'goldmann' ? t.canvasGoldmann : t.canvasIcare} />}
      <span class="tn-scope__eye">{eye}</span>
      <span class="tn-vignette" aria-hidden="true" />
      {phase === 'measure' && method === 'goldmann' && (
        <span class={`tn-chip tn-chip--contact${longContact ? ' is-warn' : ''}${ui.contact > CONTACT_LIMIT_S ? ' is-bad' : ''}`}>
          <Icon name="clock" /> {t.contact(ui.contact.toFixed(0))}
        </span>
      )}
      {phase === 'measure' && !centredNow && <span class="tn-chip tn-chip--centre">{t.offCentre}</span>}
      {/* what the last press did: on the view, which is always seen */}
      {phase === 'measure' && refused && <p class="tn-note tn-note--warn" role="alert" dir={loc === 'he' ? 'rtl' : 'ltr'}>{refused === 'centre' ? t.lockNeedCentre : t.lockNeedDrum}</p>}
    </section>
  );

  const methodControl = Object.keys(measures).length === 0 ? (
    <div class="tn-seg" role="group" aria-label={t.method}>
      {(['goldmann', 'icare'] as Method[]).map((m) => (
        <button key={m} type="button" class={`tn-seg__b${method === m ? ' is-on' : ''}`} aria-pressed={method === m} onClick={() => chooseMethod(m)}>
          {t.methodShort[m]}
        </button>
      ))}
    </div>
  ) : <p class="tn-method">{t.methodFixed(t.methodLabel[method])}</p>;

  const controls = phase === 'prep' ? (
    <>
      {methodControl}
      <PrepSteps numbed={numbed} dye={dyeUi} onHold={strip.start} onBlot={() => { S.dye = Math.max(0, dyeUi - 0.2); setDyeUi(S.dye); play('tick'); }} />
    </>
  ) : phase === 'measure' ? (
    <>
      <div class="tn-top">
        {methodControl}
        <div class="tn-lcd">
          {method === 'goldmann' ? (
            <>
              <span class="tn-lcd__big tn-num" dir="ltr">{Math.round(ui.dial)}<small> mmHg</small></span>
              <span class="tn-lcd__sub">{f(t.onDrum(fmtGrams(ui.dial)))} · {t.midPulse}</span>
            </>
          ) : (
            <>
              <span class="tn-lcd__big tn-num" dir="ltr">{lastShot ? (lastShot.accepted ? lastShot.reading : t.err) : '--'}<small> mmHg</small></span>
              <span class="tn-lcd__sub">{accepted.length ? f(t.meanSd(icareMean(iShots), icareSd(iShots).toFixed(1))) : t.noReadings}</span>
              <span class="tn-dots tn-dots--shots" aria-label={t.shotsAria(accepted.length, ICARE_SHOTS)}>
                {Array.from({ length: ICARE_SHOTS }, (_, i) => <span key={i} class={i < accepted.length ? 'is-on' : ''} />)}
              </span>
            </>
          )}
        </div>
      </div>
      <div class="tn-row">
      <div class="tn-controls">
        <div class="tn-ctl" {...guideTarget(`${eye}:centre`)}>
          <Stick external={{ x: S.keyX, y: S.keyY }} onChange={(x, y) => { S.stickX = x; S.stickY = y; }} />
        </div>
        {method === 'goldmann' && (
          <div class="tn-ctl" {...guideTarget(`${eye}:lock`)}>
            <Drum value={ui.dial} onChange={setDial} />
          </div>
        )}
      </div>
      {method === 'goldmann' && (
        <div class="tn-dye" dir="ltr" {...guideTarget(`${eye}:lock`)}>
          <span class="tn-dye__label" dir="auto">{t.dye}</span>
          <Button variant="ghost" size="sm" sfx={false} icon="minus" onClick={() => addDye(-0.12)} aria-label={t.blotDye} />
          <div class="tn-gauge tn-gauge--sm" aria-hidden="true">
            <span class="tn-gauge__band" style={{ left: '36%', width: '28%' }} />
            <span class="tn-gauge__fill" style={{ width: `${ui.dye * 100}%` }} />
          </div>
          <Button variant="ghost" size="sm" sfx={false} icon="plus" onClick={() => addDye(0.12)} aria-label={t.addDye} />
        </div>
      )}
      </div>
      {method === 'goldmann' && <p class="tn-keys">{t.drumKeys}</p>}
      {showQuiz && challenge && <QuizCard challenge={challenge} pick={pick} onPick={(i) => { setPick(i); play('select'); }} />}
    </>
  ) : null;

  return (
    <LocaleContext.Provider value={loc}>
      <GuideShell
        ctx={ctx} class="tn-root" rootRef={rootRef} onKeyDown={onKey}
        title={t.title} icon="tonometry"
        guide={guide}
        howTo={howTo} tutorial={<Tutorial onClose={() => { play('lens-click'); howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
        eye={{ value: eye, onChange: switchEye }}
        action={action} secondary={secondary} onRecord={record}
        view={view} controlsLabel={t.controls} busy={phase === 'review'}
        overlay={phase === 'review' && assessment ? <Debrief assessment={assessment} measures={measures} challenge={challenge} pick={pick} onDone={() => chart.finish()} /> : null}
      >
        {controls}
      </GuideShell>
    </LocaleContext.Provider>
  );
}
