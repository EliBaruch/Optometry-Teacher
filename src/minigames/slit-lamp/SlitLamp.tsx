import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { EYES, hashString, type Eye, type MiniGameContext, type MiniGameDone, type MiniGameResult } from '@core';
import {
  GuideShell, GuideWhy, buildGuide, guideDir, guideTarget, revealInScroll, useHowTo, useRecordOnce, type GuideStepInput,
} from '@ui-kit';
import { eyeStateFromFindings } from '@render';
import { Dial } from './Dial';
import { presentOf } from './gate';
import { clampPan, mmToScreen, screenToMm, viewScale, type Pan } from './geo';
import { Joystick, type StickValue } from './Joystick';
import {
  buildSites, clarity, COVER_SECONDS, defaultSetting, emptyCoverage, judgeTag, lidView, MAGS, presetSetting, regionActive, RESOLVABLE,
  scoreSession, technique, techniqueHint, techniqueLabel, temporalSide, TECHNIQUES, windowMm, zoneInView, type Coverage, type FilterId,
  type LampSetting, type Mag, type SessionScore, type Tag, type Technique, type Zone,
} from './model';
import { createPainter, type LampPainter, type Pin } from './painter';
import { Challenge, Debrief, Tutorial, type DebriefItem, type TutStep } from './Overlays';
import { makeSlitChallenge } from './practice';
import { RadialMenu } from './RadialMenu';
import { reportFor } from './report';
import { iso, slT, type SlStrings } from './strings';
import { pearl } from './teach';
import { describeSign, MENU, REGION_IDS, regionLabel, signLabel, type RegionId } from './vocab';

const TUT_KEY = 'lumen.slit-lamp.tutorial.v1';
const TUT_KEYS = [['1', '2', '3', '4', '5'], ['←', '↑', '↓', '→'], ['T', 'E']];

const SPEED = 0.55;
/** Longest frame gap (s) counted as time spent looking. */
const LOOK_DT_MAX = 0.25; // window-widths per second at full stick
/** Seconds of a qualifying view that count the palpebral (lower lid down) and tarsal (upper lid everted) conjunctiva as examined. */
export const LID_SECONDS = 1.0;
/** Steps examined on the globe itself: they cannot be done while the upper lid is everted (the patient looks down). */
const GLOBE = ['cornea', 'vh', 'chamber', 'iris', 'lens'] as const;
type StepKey = 'lids' | 'conj' | 'tarsal' | (typeof GLOBE)[number];

/** `everted`: pinned on the everted upper tarsal plate (shown only while the lid is everted, and vice versa). */
interface PinRec { x: number; y: number; eye: Eye; color: string; mark: Pin['mark']; born: number; ttl?: number; everted: boolean }
interface Toast { text: string; tone: 'good' | 'warn' | 'bad' | 'info'; key: number }
interface MenuState { x: number; y: number; mm: { x: number; y: number }; zone: Zone }
/** Per eye: seconds spent on the palpebral and on the tarsal conjunctiva with a setting that shows it. */
export interface LidLook { palp: number; tarsal: number }

const fmtWidth = (w: number, diffuser: string) => (w >= 8 ? diffuser : w < 1 ? `${w.toFixed(2)} mm` : `${w.toFixed(1)} mm`);
const snapWidth = (v: number) => (v >= 8 ? 12 : v < 0.3 ? Math.round(v * 20) / 20 || 0.05 : v < 1.5 ? Math.round(v * 10) / 10 : Math.round(v * 2) / 2);

/** A Van Herick grade is on the chart for this eye (named at the right place, graded right or not). */
export const vhCharted = (tags: readonly Tag[], eye: Eye): Tag | undefined =>
  tags.find((t) => t.eye === eye && t.siteId === `${eye}:chamber/van-herick` && (t.result === 'correct' || t.result === 'partial'));

/**
 * The slit-lamp steps of one eye, in the recommended order, from the examination's own state.
 * Every scored part is here: the six regions (coverage), the lids drawn down and everted (the only
 * places palpebral and tarsal signs can be seen) and Van Herick, which every eye is scored on.
 */
export function slitSteps(
  t: SlStrings, e: Eye, cov: Coverage, look: LidLook, tags: readonly Tag[], setting: LampSetting, active: boolean,
): GuideStepInput[] {
  const got = (r: RegionId) => cov[r] >= COVER_SECONDS[r];
  const everted = active && !!setting.lidEverted;
  const vh = vhCharted(tags, e);
  const globe = (detail: string) => (everted ? t.dtLidBack : detail);
  const step = (k: StepKey, label: string, done: boolean, detail: string, value?: string): GuideStepInput => ({ id: `${e}:${k}`, eye: e, label, done, detail, value });
  return [
    step('lids', t.stLids, got('lids'), t.dtLids),
    step('conj', t.stConj, got('conj') && look.palp >= LID_SECONDS, got('conj') ? t.dtConjLower : t.dtConj),
    step('tarsal', t.stTarsal, look.tarsal >= LID_SECONDS, everted ? t.dtTarsalOn : t.dtTarsal),
    step('cornea', t.stCornea, got('cornea'), globe(t.dtCornea)),
    step('vh', t.stVh, !!vh, globe(t.dtVh), vh?.grade ? t.vhValue(vh.grade) : undefined),
    step('chamber', t.stChamber, got('chamber'), globe(t.dtChamber)),
    step('iris', t.stIris, got('iris'), globe(t.dtIris)),
    step('lens', t.stLens, got('lens'), globe(t.dtLens)),
  ];
}

export function SlitLamp({ ctx, done }: { ctx: MiniGameContext; done: MiniGameDone }) {
  const f = ctx.findings;
  const locale = ctx.locale;
  const t = slT(locale);
  const dir = guideDir(locale);
  const tut: TutStep[] = t.slTut.map((st, i) => ({ ...st, keys: TUT_KEYS[i] }));
  const practice = ctx.mode === 'practice';
  const reduced = ctx.reducedMotion || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  const world = useMemo(() => {
    const iris = ctx.patient.avatar.irisColor;
    const mk = (eye: Eye) => {
      const seed = (hashString(`${ctx.patient.name}|${eye}`) % 9000) + 100;
      const common = { irisColor: iris, irisSeed: seed };
      const on = eyeStateFromFindings(f, eye, { ...common, lighting: 'room' });
      const off = eyeStateFromFindings(f, eye, { ...common, lighting: 'dim' });
      const sites = buildSites(f, eye, seed);
      const lids = lidView(on);
      const xs = lids.tarsus.map((p) => p[0]);
      const ys = lids.tarsus.map((p) => p[1]);
      const tarsusBox = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      return { seed, on, off, sites, present: presentOf(sites), lids, tarsusBox };
    };
    return { OD: mk('OD'), OS: mk('OS') };
  }, []);
  const allSites = useMemo(() => [...world.OD.sites, ...world.OS.sites], [world]);
  const questions = useMemo(() => (practice ? makeSlitChallenge(f, ctx.rng.fork('slit-challenge'), locale) : []), []);

  // The how-to: opens the first time, reopens from the shell's "How to", holds the case clock while open.
  const howTo = useHowTo(ctx, TUT_KEY);
  // The result goes to the host at the first Record; the review's Done only closes the test.
  const chart = useRecordOnce(ctx, done);

  // ── mutable instrument state (the RAF loop reads these every frame)
  const S = useRef({
    pan: { x: 0, y: 0 } as Pan,
    vel: { x: 0, y: 0 },
    stick: { x: 0, y: 0 } as StickValue,
    keys: new Set<string>(),
    setting: defaultSetting('OD'),
    eye: 'OD' as Eye,
    cov: { OD: emptyCoverage(), OS: emptyCoverage() } as Record<Eye, Coverage>,
    look: { OD: { palp: 0, tarsal: 0 }, OS: { palp: 0, tarsal: 0 } } as Record<Eye, LidLook>,
    pins: [] as PinRec[],
    tags: [] as Tag[],
    pending: null as { x: number; y: number } | null,
    menuOpen: false,
    d: 480,
    hints: 0,
    t0: performance.now(),
    sfxAt: 0,
  });
  const [eye, setEyeState] = useState<Eye>('OD');
  const [setting, setSettingState] = useState<LampSetting>(S.current.setting);
  const [stick, setStick] = useState<StickValue>({ x: 0, y: 0 });
  const [tags, setTags] = useState<Tag[]>([]);
  const [covV, setCovV] = useState(0);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [phase, setPhase] = useState<'exam' | 'challenge' | 'debrief'>('exam');
  const [right, setRight] = useState<boolean[]>([]);
  const [final, setFinal] = useState<{ score: SessionScore; timeMs: number } | null>(null);
  const [dim, setDim] = useState({ d: 480 });
  const [view, setView] = useState({ w: 700, h: 520 });
  const [pos, setPos] = useState({ x: 0, y: 0 }); // low-rate copy for the HUD
  const viewRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef(0);
  const busy = howTo.open || phase !== 'exam';
  const busyRef = useRef(busy);
  busyRef.current = busy || menu !== null;
  /** Test time: from opening to Record, less the time the how-to was on screen. */
  const elapsed = () => Math.max(0, performance.now() - S.current.t0 - howTo.heldMs());

  const sfx = (id: Parameters<typeof ctx.audio.play>[0], pitch = 1, volume = 0.5) => {
    const now = performance.now();
    if ((id === 'dial' || id === 'tick') && now - S.current.sfxAt < 50) return;
    S.current.sfxAt = now;
    ctx.audio.play(id, { pitch, volume });
  };
  /** Feedback on what just happened, shown on the eyepiece (never what to do next: that is the step line). */
  const say = (text: string, tone: Toast['tone'] = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ text, tone, key: performance.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  };
  const setLamp = (patch: Partial<LampSetting>) => {
    S.current.setting = { ...S.current.setting, ...patch };
    setSettingState(S.current.setting);
  };
  const pickTechnique = (tq: Technique) => {
    if (busyRef.current) return;
    S.current.setting = presetSetting(tq, S.current.setting);
    setSettingState(S.current.setting);
    sfx('lens-click', 0.9 + TECHNIQUES.indexOf(tq) * 0.06);
  };
  const pickMag = (m: Mag) => { if (!busyRef.current && m !== S.current.setting.mag) { setLamp({ mag: m }); sfx('lens-click', 1 + MAGS.indexOf(m) * 0.12); } };
  const pickFilter = (fl: FilterId) => {
    if (busyRef.current || fl === S.current.setting.filter) return;
    setLamp({ filter: fl });
    sfx('lens-click', 0.8);
    if (fl === 'cobalt') say(t.cobaltNote, 'info');
    if (fl === 'redfree') say(t.redfreeNote, 'info');
  };
  const toggleLid = () => {
    if (busyRef.current) return;
    const down = !S.current.setting.lidDown;
    // one lid at a time: drawing the lower lid down lets an everted upper lid back
    setLamp(down ? { lidDown: true, lidEverted: false } : { lidDown: false });
    sfx('click', down ? 0.85 : 1.1, 0.4);
    if (down) say(t.lidDownNote, 'info');
  };
  const toggleEvert = () => {
    if (busyRef.current) return;
    const everted = !S.current.setting.lidEverted;
    setLamp(everted ? { lidEverted: true, lidDown: false } : { lidEverted: false });
    sfx('click', everted ? 0.8 : 1.15, 0.4);
    if (everted) say(t.lidEvertedNote, 'info');
  };
  const toggleLights = () => {
    if (busyRef.current) return;
    setLamp({ lightsOff: !S.current.setting.lightsOff });
    sfx('flashlight', S.current.setting.lightsOff ? 0.7 : 1.2, 0.4);
  };
  const switchEye = (e: Eye) => {
    if (e === S.current.eye || busyRef.current) return;
    S.current.eye = e;
    S.current.pan = { x: 0, y: 0 };
    const side = temporalSide(e);
    setLamp({ angle: side * Math.max(15, Math.abs(S.current.setting.angle)) });
    setEyeState(e);
    sfx('lens-click', 0.7);
  };

  // ── layout: size the ocular from the stage, and the tag menu from the whole view
  useEffect(() => {
    const st = stageRef.current!;
    const vw = viewRef.current!;
    const measure = () => {
      const r = st.getBoundingClientRect();
      const d = Math.max(150, Math.floor(Math.min(r.width - 8, r.height - 8)));
      S.current.d = d;
      setDim({ d });
      const v = vw.getBoundingClientRect();
      setView({ w: v.width, h: v.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(st);
    ro.observe(vw);
    return () => ro.disconnect();
  }, []);

  // ── the loop: integrate the joystick, accumulate coverage, paint
  useEffect(() => {
    const canvas = canvasRef.current!;
    const painter: LampPainter = createPainter(canvas);
    let raf = 0;
    let last = performance.now();
    let lastCovPush = 0;
    let lastPos = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.06, (now - last) / 1000);
      // Time spent looking counts in real time, so a slow device examines as fast as a quick one;
      // the cap only keeps a pause (a hidden tab) from counting. Motion keeps the short step above.
      const seen = Math.max(0, Math.min(LOOK_DT_MAX, (now - last) / 1000));
      last = now;
      const s = S.current;
      const d = s.d;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(d * dpr)) { canvas.width = Math.round(d * dpr); canvas.height = Math.round(d * dpr); }
      // pan
      let tx = s.stick.x;
      let ty = s.stick.y;
      if (s.keys.has('ArrowLeft') || s.keys.has('a')) tx -= 1;
      if (s.keys.has('ArrowRight') || s.keys.has('d')) tx += 1;
      if (s.keys.has('ArrowUp') || s.keys.has('w')) ty -= 1;
      if (s.keys.has('ArrowDown') || s.keys.has('s')) ty += 1;
      if (busyRef.current) { tx = 0; ty = 0; }
      const m = Math.hypot(tx, ty);
      if (m > 1) { tx /= m; ty /= m; }
      const sp = windowMm(s.setting.mag) * SPEED;
      const k = 1 - Math.exp(-dt * 9);
      s.vel.x += (tx * sp - s.vel.x) * k;
      s.vel.y += (ty * sp - s.vel.y) * k;
      if (Math.abs(s.vel.x) > 0.001 || Math.abs(s.vel.y) > 0.001) s.pan = clampPan({ x: s.pan.x + s.vel.x * dt, y: s.pan.y + s.vel.y * dt });
      // coverage
      if (!busyRef.current) {
        const cov = s.cov[s.eye];
        for (const r of REGION_IDS) {
          if (regionActive(r, s.setting, s.pan.x, s.pan.y)) {
            const before = cov[r];
            cov[r] = before + seen;
            if (before < COVER_SECONDS[r] && cov[r] >= COVER_SECONDS[r]) {
              sfx('sparkle', 1.1, 0.35);
              say(t.regionDone(regionLabel(r, locale)), 'good');
              setCovV((v) => v + 1);
            }
          }
        }
        // the lids drawn down / everted: the palpebral and tarsal conjunctiva, seen with a setting that shows them
        const look = s.look[s.eye];
        const half = windowMm(s.setting.mag) / 2;
        const tick = (key: keyof LidLook, name: string) => {
          const before = look[key];
          look[key] = before + seen;
          if (before < LID_SECONDS && look[key] >= LID_SECONDS) {
            sfx('sparkle', 1.1, 0.35);
            say(t.regionDone(name), 'good');
            setCovV((v) => v + 1);
          }
        };
        if (s.setting.lidDown && clarity('conj/papillae', s.setting) >= RESOLVABLE && s.pan.y + half >= 5) tick('palp', t.palpName);
        const tb = world[s.eye].tarsusBox;
        if (s.setting.lidEverted && clarity('conj/giant-papillae', s.setting) >= RESOLVABLE
          && s.pan.x - half < tb.x1 && s.pan.x + half > tb.x0 && s.pan.y - half < tb.y1 && s.pan.y + half > tb.y0) tick('tarsal', t.tarsalName);
        if (now - lastCovPush > 450) { lastCovPush = now; setCovV((v) => v + 1); }
      }
      if (now - lastPos > 120) { lastPos = now; setPos({ x: s.pan.x, y: s.pan.y }); }
      // pins
      const live = s.pins.filter((p) => !p.ttl || now - p.born < p.ttl);
      if (live.length !== s.pins.length) s.pins = live;
      const pins: Pin[] = live.filter((p) => p.eye === s.eye && p.everted === !!s.setting.lidEverted).map((p) => ({ x: p.x, y: p.y, color: p.color, mark: p.mark, age: Math.max(0, (now - p.born) / 1000) }));
      const w = world[s.eye];
      painter.paint({
        base: s.setting.lightsOff || s.setting.filter === 'cobalt' ? w.off : w.on,
        present: w.present, setting: s.setting, pan: s.pan, t: reduced ? 0 : now / 1000, d, pins, pending: s.pending, seed: w.seed, eye: s.eye, hint: null,
      });
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); painter.dispose(); };
  }, []);

  // ── keyboard (keydown comes through the shell, which keeps "?" for the how-to and Escape for its overlays)
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || busyRef.current) return;
    const tgt = e.target as HTMLElement | null;
    if (tgt?.closest?.('input, textarea, select')) return;
    const onButton = !!tgt?.closest?.('button');
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k) || ['a', 'd', 'w', 's'].includes(k)) {
      if (tgt?.getAttribute?.('role') === 'slider') return;
      S.current.keys.add(k);
      e.preventDefault();
    } else if (k >= '1' && k <= '5') pickTechnique(TECHNIQUES[Number(k) - 1]!);
    else if (k === 'm') pickMag(MAGS[(MAGS.indexOf(S.current.setting.mag) + 1) % 3]!);
    else if (k === 'f') pickFilter((['white', 'cobalt', 'redfree'] as FilterId[])[(['white', 'cobalt', 'redfree'].indexOf(S.current.setting.filter) + 1) % 3]!);
    else if (k === 'l') toggleLights();
    else if (k === 'v') toggleLid();
    else if (k === 'u') toggleEvert();
    else if (k === 'e') switchEye(S.current.eye === 'OD' ? 'OS' : 'OD');
    else if (k === 't' || (k === 'Enter' && !onButton)) { e.preventDefault(); openMenuAt(S.current.d / 2, S.current.d / 2); }
  };
  useEffect(() => {
    const up = (e: KeyboardEvent) => { S.current.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); };
    const blur = () => S.current.keys.clear();
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  useEffect(() => () => { clearTimeout(toastTimer.current); }, []);
  useEffect(() => { if (!howTo.open) rootRef.current?.focus({ preventScroll: true }); }, [howTo.open]);

  // ── tagging
  const openMenuAt = (sx: number, sy: number) => {
    if (busyRef.current) return;
    const s = S.current;
    const mm = screenToMm(sx, sy, s.pan, s.d, s.setting.mag);
    const w = world[s.eye];
    const zone = zoneInView(w.lids, s.setting, mm.x, mm.y);
    if (!zone) { sfx('click', 0.7, 0.3); say(t.evertedOnly, 'info'); return; }
    const ocular = canvasRef.current!.getBoundingClientRect();
    const box = viewRef.current!.getBoundingClientRect();
    s.pending = mm;
    s.menuOpen = true;
    setMenu({ x: ocular.left - box.left + sx, y: ocular.top - box.top + sy, mm, zone });
  };
  const closeMenu = () => { S.current.pending = null; S.current.menuOpen = false; setMenu(null); rootRef.current?.focus({ preventScroll: true }); };

  const onPick = (leaf: string) => {
    const s = S.current;
    const m = menu!;
    const taken = new Set(s.tags.filter((x) => x.siteId && x.result !== 'unseen' && x.result !== 'wrong').map((x) => x.siteId!));
    const res = judgeTag(allSites, taken, { eye: s.eye, x: m.mm.x, y: m.mm.y, zone: m.zone, leaf }, s.setting, s.pan.x, s.pan.y);
    // pointing at a sign that is already on the chart is not a mistake
    const dup = allSites.some((st) => st.eye === s.eye && st.sign === res.sign && taken.has(st.id) && Math.hypot((st.zone ? 0 : st.x) - m.mm.x, (st.zone ? 0 : st.y) - m.mm.y) <= (st.zone ? 99 : st.radius) && res.result === 'wrong');
    closeMenu();
    if (dup) { say(t.dup, 'info'); return; }
    const tag: Tag = { ...res, id: s.tags.length + 1 };
    s.tags = [...s.tags, tag];
    setTags(s.tags);
    const now = performance.now();
    const everted = !!s.setting.lidEverted;
    const cr = canvasRef.current!.getBoundingClientRect();
    const scr = mmToScreen(m.mm.x, m.mm.y, s.pan, s.d, s.setting.mag);
    const px = cr.left + scr.x;
    const py = cr.top + scr.y;
    const label = describeSign(res.sign, res.grade, locale);
    if (res.result === 'correct') {
      s.pins.push({ x: m.mm.x, y: m.mm.y, eye: s.eye, color: '#5eead4', mark: 'check', born: now, everted });
      sfx('reveal', 1, 0.6);
      ctx.fx.burst(px, py, { kind: 'sparks', count: 16, color: '#5eead4' });
      say(t.confirmed(label, pearl(res.sign, locale) ?? ''), 'good');
    } else if (res.result === 'partial') {
      s.pins.push({ x: m.mm.x, y: m.mm.y, eye: s.eye, color: '#fbbf24', mark: 'dot', born: now, everted });
      sfx('select', 1.2, 0.6);
      ctx.fx.burst(px, py, { kind: 'sparks', count: 8, color: '#fbbf24' });
      say(t.gradeOff(signLabel(res.sign, locale), pearl(res.sign, locale) ?? ''), 'warn');
    } else {
      s.pins.push({ x: m.mm.x, y: m.mm.y, eye: s.eye, color: '#f43f5e', mark: 'cross', born: now, ttl: 1500, everted });
      sfx('error', 1, 0.55);
      ctx.fx.shake(0.35, 180);
      say(res.result === 'unseen' ? t.unseen : t.notConfirmed, 'bad');
    }
  };

  // ── pointer on the ocular: drag pans, tap tags
  const drag = useRef<{ x: number; y: number; pan: Pan; moved: boolean } | null>(null);
  const onDown = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    if (busyRef.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, pan: { ...S.current.pan }, moved: false };
  };
  const onMove = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    const dr = drag.current;
    if (!dr) return;
    const dx = e.clientX - dr.x;
    const dy = e.clientY - dr.y;
    if (!dr.moved && Math.hypot(dx, dy) > 7) dr.moved = true;
    if (dr.moved) {
      const sc = viewScale(S.current.d, S.current.setting.mag);
      S.current.pan = clampPan({ x: dr.pan.x - dx / sc, y: dr.pan.y - dy / sc });
    }
  };
  const onUp = (e: JSX.TargetedPointerEvent<HTMLCanvasElement>) => {
    const dr = drag.current;
    drag.current = null;
    if (!dr || dr.moved) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    if (Math.hypot(sx - r.width / 2, sy - r.height / 2) > r.width / 2) return;
    openMenuAt(sx, sy);
  };
  const onWheel = (e: JSX.TargetedWheelEvent<HTMLCanvasElement>) => {
    if (busyRef.current) return;
    e.preventDefault();
    const i = MAGS.indexOf(S.current.setting.mag) + (e.deltaY < 0 ? 1 : -1);
    if (i >= 0 && i < MAGS.length) pickMag(MAGS[i]!);
  };

  // ── the step model: the one source of the next-step line, the checklist, the reasons and the Record gate
  void covV;
  const cov = S.current.cov;
  const looks = S.current.look;
  const steps = EYES.flatMap((e) => slitSteps(t, e, cov[e], looks[e], tags, setting, e === eye));
  const stepDone = (k: StepKey) => !!steps.find((s) => s.id === `${eye}:${k}`)?.done;
  // The steps can be done in any order: follow the lid the player is working with.
  const working = setting.lidEverted && !stepDone('tarsal') ? `${eye}:tarsal`
    : setting.lidDown && cov[eye].conj >= COVER_SECONDS.conj && !stepDone('conj') ? `${eye}:conj` : undefined;
  const guide = buildGuide({ steps, eye, current: working });
  const curKey = (guide.current?.eye === eye ? guide.current.id.split(':')[1] : null) as StepKey | null;
  const everted = !!setting.lidEverted;
  const onGlobe = !!curKey && (GLOBE as readonly string[]).includes(curKey);
  /** The globe cannot be examined with the lid everted: the lid control (and its reason) is what the step needs. */
  const lidFirst = everted && onGlobe;
  /** Cobalt blue resolves none of the white-light steps: the filter is what the step needs. */
  const filterFirst = !lidFirst && setting.filter === 'cobalt' && !!curKey;
  /** Ids of the steps (of the eye on the lamp) for which a control is what is needed now. */
  const need = (...keys: StepKey[]): string[] => (lidFirst || filterFirst ? [] : keys.filter((k) => !(everted && (GLOBE as readonly string[]).includes(k))).map((k) => `${eye}:${k}`));
  const upperIds = filterFirst ? [] : [`${eye}:tarsal`, ...(lidFirst && curKey ? [`${eye}:${curKey}`] : [])];
  const filterIds = filterFirst && curKey ? [`${eye}:${curKey}`] : [];

  // The shell brings a step's controls into view when the step changes; when the control a step needs
  // changes within the step (the lid everted, the cobalt filter on), bring the new one into view here.
  const targetKey = `${guide.current?.id ?? ''}|${lidFirst}|${filterFirst}`;
  useEffect(() => {
    const els = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-guide-current]') ?? []);
    if (els.length) revealInScroll(els, { smooth: !reduced });
  }, [targetKey]);

  // ── recording
  const charted = tags.filter((x) => x.result === 'correct' || x.result === 'partial').length;
  const misses = tags.filter((x) => x.result === 'wrong' || x.result === 'unseen').length;
  const resultOf = (sc: SessionScore, timeMs: number, quiz: boolean[] | null): MiniGameResult => {
    const withQuiz = practice && questions.length > 0 && quiz !== null;
    const q = withQuiz ? quiz!.filter(Boolean).length / questions.length : 0;
    const accuracy = withQuiz ? sc.accuracy * 0.65 + q * 0.35 : sc.accuracy;
    return {
      testId: 'slit-lamp',
      accuracy: Math.max(0, Math.min(1, accuracy)),
      timeMs: Math.round(timeMs),
      findings: reportFor(f, locale),
      perfect: sc.perfect && (!withQuiz || quiz!.every(Boolean)),
    };
  };
  /** Record: called by the shell, at once when nothing is missing or after "Record anyway". */
  const record = () => {
    if (busy) return;
    if (menu) closeMenu();
    const timeMs = elapsed();
    const score = scoreSession(allSites, S.current.tags, S.current.cov, S.current.hints, timeMs);
    setFinal({ score, timeMs });
    sfx('stamp', 1, 0.6);
    // The result is final here and goes to the chart now; the quiz and review after it only teach.
    chart.record(resultOf(score, timeMs, null));
    setPhase(practice && questions.length ? 'challenge' : 'debrief');
  };
  /** The review's Done. In practice the recognition quiz may still amend the score. */
  const finish = () => { if (final) chart.finish(resultOf(final.score, final.timeMs, right)); };

  const debrief = useMemo(() => {
    if (phase !== 'debrief') return null;
    const credit = new Map<string, number>();
    for (const x of tags) if (x.siteId && (x.result === 'correct' || x.result === 'partial')) credit.set(x.siteId, Math.max(credit.get(x.siteId) ?? 0, x.credit));
    return EYES.map((e) => ({
      heading: e === 'OD' ? t.rightEye : t.leftEye,
      items: world[e].sites.map<DebriefItem>((st) => {
        const c = credit.get(st.id) ?? 0;
        return {
          label: describeSign(st.sign, st.grade, locale),
          status: c >= 1 ? 'found' : c > 0 ? 'partial' : 'missed',
          note: c >= 1 ? undefined : c > 0 ? t.gradeDiffered : techniqueHint(st.sign, locale),
        };
      }),
    }));
  }, [phase]);

  const narrowMenu = view.w < 560;
  const menuEl = menu && (
    <RadialMenu
      roots={MENU}
      anchor={{ x: menu.x, y: menu.y }}
      stage={{ w: view.w, h: view.h }}
      onPick={onPick}
      locale={locale}
      onClose={closeMenu}
      sfx={(id) => sfx(id === 'pop' ? 'pop' : id === 'back' ? 'back' : 'click', 1, 0.4)}
    />
  );

  const tech = technique(setting);
  const techL = (x: Technique) => techniqueLabel(x, locale);
  const side = temporalSide(eye);
  const stickSize = view.h < 300 ? 74 : 96;
  const dialSize = view.w < 560 ? 42 : 50;
  const whyLid = `sl-why-lid-${eye}`;
  const whyFilter = `sl-why-filter-${eye}`;

  const instrument = (
    <div class="sl-view" ref={viewRef}>
      <div class="sl-stage" ref={stageRef}>
        <div class="sl-ocular" style={{ width: `${dim.d}px`, height: `${dim.d}px` }}>
          <canvas
            ref={canvasRef}
            class="sl-canvas"
            style={{ width: `${dim.d}px`, height: `${dim.d}px` }}
            tabIndex={0}
            role="application"
            aria-label={t.canvasAria}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => { drag.current = null; }}
            onWheel={onWheel}
          />
          <i class="sl-reticle" aria-hidden="true" />
          <div class="sl-hud" dir="ltr" aria-live="off">
            <bdi class="sl-num">{`${setting.mag}×`}</bdi><i /><span>{techL(tech)}{tech === 'section' || tech === 'broad' ? ` ${fmtWidth(setting.widthMm, t.diffuser)}` : tech === 'conical' ? ' 1×1 mm' : ''}</span><i /><span>{Math.abs(setting.angle)}°</span>
            {setting.lightsOff && <><i /><span>{t.darkRoom}</span></>}
          </div>
          <span class="sl-ocular__eye" aria-hidden="true">{eye}</span>
          <div class="sl-pos" aria-hidden="true" dir="ltr">{(pos.x >= 0 ? '+' : '−') + Math.abs(pos.x).toFixed(1)} , {(pos.y >= 0 ? '+' : '−') + Math.abs(pos.y).toFixed(1)} mm</div>
          {toast && <div class={`sl-toast sl-toast--${toast.tone}`} key={toast.key} role="status" dir={dir}>{toast.text}</div>}
        </div>
      </div>
      {/* The joystick and the magnification live on the instrument itself: always in view, whatever the panel shows. */}
      <div class="sl-side">
        <div class="sl-side__stick" {...guideTarget(...need('lids', 'conj', 'cornea', 'vh', 'chamber', 'iris', 'lens'))}>
          <Joystick label={t.joystickAria} value={stick} onChange={(v) => { S.current.stick = v; setStick(v); if (v.x || v.y) sfx('tick', 1, 0.1); }} size={stickSize} />
        </div>
        <div class="sl-side__mag" {...guideTarget(...need('lids', 'conj', 'cornea', 'chamber', 'iris', 'lens'))}>
          <span class="sl-sec__t" dir={dir}>{t.magnification}</span>
          <div class="sl-seg sl-seg--sm sl-seg--vert" role="radiogroup" aria-label={t.magnification} dir="ltr">
            {[...MAGS].reverse().map((m) => <button key={m} type="button" role="radio" aria-checked={setting.mag === m} class={`sl-seg__b${setting.mag === m ? ' is-on' : ''}`} disabled={busy} onClick={() => pickMag(m)}><bdi class="sl-num">{`${m}×`}</bdi></button>)}
          </div>
        </div>
      </div>
      {menu && !narrowMenu && menuEl}
    </div>
  );

  const status = (
    <p class="sl-status" dir={dir}>
      <span><b>{charted}</b> {t.charted}</span>
      <span class={misses ? 'is-bad' : ''}><b>{misses}</b> {t.misses}</span>
    </p>
  );

  return (
    <GuideShell
      ctx={ctx} class="sl-root" rootRef={rootRef} onKeyDown={onKey}
      title={t.slTitle} icon="slit-lamp"
      guide={guide}
      howTo={howTo}
      tutorial={<Tutorial locale={locale} eyebrow={t.slEyebrow} steps={tut} cta={t.slCta} onClose={() => { howTo.close(); rootRef.current?.focus({ preventScroll: true }); }} />}
      eye={{ value: eye, onChange: switchEye }}
      action={null}
      onRecord={record}
      status={status}
      view={instrument}
      controlsLabel={t.controlsAria}
      busy={phase !== 'exam'}
      overlay={
        phase === 'challenge' ? <Challenge locale={locale} questions={questions} audio={ctx.audio as never} onFinish={(r) => { setRight(r); setPhase('debrief'); }} />
          : phase === 'debrief' && debrief && final ? (
            <Debrief
              locale={locale}
              title={t.slDebriefTitle}
              accuracy={resultOf(final.score, final.timeMs, practice && questions.length ? right : null).accuracy}
              perfect={final.score.perfect}
              groups={debrief}
              stats={[{ label: t.signsFound, value: `${final.score.found}/${final.score.total}` }, { label: t.regions, value: `${Math.round(final.score.coverage * 12)}/12` }, { label: t.missesStat, value: String(final.score.wrong) }]}
              challenge={practice && questions.length ? { right: right.filter(Boolean).length, total: questions.length } : undefined}
              onDone={finish}
            />
          )
            : menu && narrowMenu ? <div class="sl-menu-overlay">{menuEl}</div>
              : null
      }
    >
      {/* in examination order: the lids first, then the beam, then the room and the filter */}
      <section class="sl-sec sl-sec--row sl-sec--lids">
        <div class="sl-sub sl-sub--half" {...guideTarget(...upperIds)}>
          <h4 class="sl-sec__t">{t.upperLid}</h4>
          <div class="sl-seg sl-seg--sm sl-seg--wide" role="radiogroup" aria-label={t.upperLid} aria-describedby={lidFirst ? whyLid : undefined}>
            <button type="button" role="radio" aria-checked={!setting.lidEverted} class={`sl-seg__b${!setting.lidEverted ? ' is-on' : ''}`} disabled={busy} onClick={() => setting.lidEverted && toggleEvert()}>{t.lidInPlace}</button>
            <button type="button" role="radio" aria-checked={!!setting.lidEverted} class={`sl-seg__b${setting.lidEverted ? ' is-on' : ''}`} disabled={busy} onClick={() => !setting.lidEverted && toggleEvert()} title={`${t.lidEverted} (U)`}>{t.lidEverted}</button>
          </div>
        </div>
        <div class="sl-sub sl-sub--half" {...guideTarget(...need('conj'))}>
          <h4 class="sl-sec__t">{t.lowerLid}</h4>
          <div class="sl-seg sl-seg--sm sl-seg--wide" role="radiogroup" aria-label={t.lowerLid}>
            <button type="button" role="radio" aria-checked={!setting.lidDown} class={`sl-seg__b${!setting.lidDown ? ' is-on' : ''}`} disabled={busy} onClick={() => setting.lidDown && toggleLid()}>{t.lidInPlace}</button>
            <button type="button" role="radio" aria-checked={!!setting.lidDown} class={`sl-seg__b${setting.lidDown ? ' is-on' : ''}`} disabled={busy} onClick={() => !setting.lidDown && toggleLid()} title={`${t.lidDrawnDown} (V)`}>{t.lidDrawnDown}</button>
          </div>
        </div>
        {lidFirst && <GuideWhy id={whyLid} class="sl-why sl-why--full">{t.whyEverted}</GuideWhy>}
      </section>

      <section class="sl-sec">
        {/* the room lights sit with the beam: the chamber step needs both, and they must be seen together on a phone */}
        <div class="sl-sec__head">
          <h4 class="sl-sec__t">{t.beam}</h4>
          <div class="sl-lights" {...guideTarget(...need('chamber'))}>
            <span class="sl-sec__t" aria-hidden="true">{t.roomLights}</span>
            <div class="sl-seg sl-seg--sm" role="radiogroup" aria-label={t.roomLights}>
              <button type="button" role="radio" aria-checked={!setting.lightsOff} class={`sl-seg__b${!setting.lightsOff ? ' is-on' : ''}`} disabled={busy} onClick={() => setting.lightsOff && toggleLights()}>{t.lightsOn}</button>
              <button type="button" role="radio" aria-checked={setting.lightsOff} class={`sl-seg__b${setting.lightsOff ? ' is-on' : ''}`} disabled={busy} onClick={() => !setting.lightsOff && toggleLights()}>{t.lightsOff}</button>
            </div>
          </div>
        </div>
        <div class="sl-presets" role="radiogroup" aria-label={t.techniqueAria} {...guideTarget(...need('lids', 'cornea', 'vh', 'chamber', 'iris', 'lens'), ...(lidFirst || filterFirst ? [] : [`${eye}:tarsal`]))}>
          {TECHNIQUES.map((tq, i) => (
            <button key={tq} type="button" role="radio" aria-checked={tech === tq} class={`sl-preset${tech === tq ? ' is-on' : ''}`} disabled={busy} onClick={() => pickTechnique(tq)} title={`${techL(tq)} (${i + 1})`}>
              <i class={`sl-glyph sl-glyph--${tq}`} />
              <span>{techL(tq)}</span>
            </button>
          ))}
        </div>
        <div class="sl-dials" dir="ltr">
          <Dial size={dialSize} label={t.width} value={setting.widthMm} min={0.05} max={12} log snap={snapWidth} step={0.12}
            format={(v) => (tech === 'conical' ? '1 × 1 mm' : fmtWidth(v, t.diffuser))}
            disabled={busy || tech === 'conical'} onChange={(v) => setLamp({ widthMm: v, short: false })} onDetent={() => sfx('dial', 1, 0.3)} />
          <div class="sl-dialwrap" {...guideTarget(...need('vh'))}>
            <Dial size={dialSize} label={t.armAngle} value={setting.angle} min={-75} max={75} step={5} snap={(v) => Math.round(v / 5) * 5}
              format={(v) => iso(locale, `${Math.abs(v)}° ${Math.sign(v) === side || v === 0 ? t.temporal : t.nasal}`)}
              disabled={busy} onChange={(v) => setLamp({ angle: v || 5 })} onDetent={() => sfx('dial', 1.1, 0.3)} />
          </div>
        </div>
      </section>

      <section class="sl-sec">
        <div class="sl-sub" {...guideTarget(...filterIds)}>
          <h4 class="sl-sec__t">{t.filter}</h4>
          <div class="sl-seg sl-seg--sm sl-seg--wide" role="radiogroup" aria-label={t.filterAria} aria-describedby={filterFirst ? whyFilter : undefined}>
            {(['white', 'cobalt', 'redfree'] as FilterId[]).map((id) => (
              <button key={id} type="button" role="radio" aria-checked={setting.filter === id} class={`sl-seg__b${setting.filter === id ? ' is-on' : ''}`} disabled={busy} onClick={() => pickFilter(id)}>
                <i class={`sl-swatch sl-swatch--${id}`} />{t.filters[id]}
              </button>
            ))}
          </div>
          {filterFirst && <GuideWhy id={whyFilter} class="sl-why">{t.whyCobalt}</GuideWhy>}
        </div>
      </section>
    </GuideShell>
  );
}
