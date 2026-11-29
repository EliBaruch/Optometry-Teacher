import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  abandonRun, caseInUnits, convertAcuityText, modeText, pickStrings, unitsOf,
  type ClinicalCase, type Confidence, type HistoryCategory, type Locale, type MiniGameModule, type MiniGameResult, type SceneProps,
  type TestId, type Urgency,
} from '@core';
import {
  Badge, Button, HudSlot, Icon, IconButton, Modal, Screen, Tabs, useAnimationFrame, useReducedMotion, useRegistry, useSfx, useSignal, type IconName,
} from '@ui-kit';
import { ChartPanel } from './ChartPanel';
import { DiagnosisBoard } from './DiagnosisBoard';
import { localizeFinding } from './chartHe';
import { findChartTarget, flyChips } from './fly';
import { HistoryPanel, type LogEntry } from './HistoryPanel';
import { useMedia, useTick } from './hooks';
import { InstrumentTray } from './InstrumentTray';
import {
  chartKey, expressionFor, fmtClock, fmtCountdown, groupHistory, MAX_SUSPECTS, moveSuspect, nextHint, orderInstruments, pinSuspect, runProgress,
  techAllowed, techResult, testName, timePressure, unpinSuspect,
} from './logic';
import { PatientPanel, type Utterance } from './PatientPanel';
import { Suspects } from './Suspects';
import { TestStage } from './TestStage';
import { S } from './strings';
import './exam.css';

/**
 * The exam room's tabs. Questions come first: the history decides which tests are worth running.
 * Wide screens show the patient and the chart beside a two-tab folder (questions, tests); narrow screens
 * show one of three tabs at a time (questions with the patient card, tests, chart).
 */
type Tab = 'questions' | 'tests' | 'chart';
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

const HEBREW = /[\u0590-\u05FF]/;

/**
 * Text of a flying "chart updated" chip. In the Hebrew edition the value is wrapped in a direction
 * isolate chosen the way the chart row chooses its direction (ChartPanel `valueDir`): a value with
 * Hebrew words reads right to left even when it opens with a number ("+1 תאים, +0.5 פלייר"), a pure
 * Latin / number value stays left to right. English chips are left as they are.
 */
export function chipText(label: string, value: string, locale: Locale): string {
  if (locale !== 'he') return `${label} ${value}`;
  return `${label} ${HEBREW.test(value) ? '\u2067' : '\u2066'}${value}\u2069`;
}

/** The words of a hint that was already given, rebuilt from its id (see nextHint) for a restored case. */
export function hintTextOf(id: string, locale: Locale): string | null {
  const t = pickStrings(S, locale);
  if (id === 'final') return t.nudgeFinal;
  const cut = id.indexOf(':');
  const kind = cut < 0 ? '' : id.slice(0, cut);
  const rest = id.slice(cut + 1);
  if (kind === 'test') return t.nudgeTest(testName(rest as TestId, undefined, locale));
  if (kind === 'help') return t.nudgeHelp(testName(rest as TestId, undefined, locale));
  if (kind === 'ask' && rest in t.historyLabel) return t.nudgeAsk(rest as HistoryCategory, t.historyLabel[rest as HistoryCategory]);
  return null;
}

export function ExamScene({ services, params }: SceneProps) {
  const reduced = useReducedMotion();
  const play = useSfx();
  const session = useSignal(services.session.state);
  const run = useSignal(services.run.state);
  const minigames = useRegistry(services.registries.minigames);
  const diagnoses = useRegistry(services.registries.diagnoses);
  const narrow = useMedia('(max-width: 1023px)');
  const locale = services.locale;
  const t = pickStrings(S, locale);
  /** Acuity notation and distances (Settings): every text on screen goes through it, so a switch shows at once. */
  const units = unitsOf(useSignal(services.settings));

  /* ── Resolve the case; start a session only when none is active for it ── */
  const kase: ClinicalCase | undefined = useMemo(() => {
    const cases = services.registries.cases;
    const id = str(params.caseId) ?? str(params.case) ?? services.session.state.get()?.caseId ?? cases.all()[0]?.id;
    return id ? cases.get(id) : undefined;
  }, [params, services]);
  const [ready, setReady] = useState(false);
  const modeId = str(params.modeId) ?? session?.modeId ?? 'single';
  const mode = services.registries.modes.get(modeId);

  useEffect(() => {
    if (!kase) return;
    const cur = services.session.state.get();
    if (cur && cur.caseId === kase.id) {
      if (cur.submitted || cur.failed) {
        services.router.replace('results', { caseId: kase.id, modeId: cur.modeId, ...(cur.failed === 'timeout' ? { timeout: true } : {}) });
        return;
      }
    } else {
      services.session.clear();
      services.session.start(kase, modeId, kase.emergency?.timeLimitSec ?? mode?.rules.timeLimitSec);
      services.bus.emit('patient:arriving', { caseId: kase.id, modeId });
    }
    // The case clock runs only while the exam room is on screen. A case restored after a reload stays
    // held until the player says they are back (the welcome note below); otherwise it runs from here.
    if (services.session.awaitingResume()) setWelcome(true);
    else services.session.release('away');
    setReady(true);
    return () => {
      const s = services.session.state.get();
      if (s && s.caseId === kase.id && !s.submitted && !s.failed) services.session.hold('away');
    };
  }, [kase?.id]);

  const timed = !!session?.timeLimitSec;
  useEffect(() => {
    if (ready && timed) services.audio.music('emergency');
  }, [ready, timed]);
  useEffect(() => {
    if (ready) play('door', { volume: 0.7 });
  }, [ready]);

  /* ── Local scene state ── */
  const [tab, setTab] = useState<Tab>('questions');
  const [stage, setStage] = useState<MiniGameModule | null>(null);
  const [board, setBoard] = useState(false);
  const [leave, setLeave] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [relieved, setRelieved] = useState(false);
  const [utterance, setUtterance] = useState<Utterance>({ key: 0, text: kase?.chiefComplaint ?? '', delay: 1700 });
  const [log, setLog] = useState<LogEntry[]>(() => {
    const cur = services.session.state.get();
    if (!kase || !cur || cur.caseId !== kase.id) return [];
    const asked: LogEntry[] = cur.askedQuestions.flatMap((id) => {
      const q = kase.history.find((h) => h.id === id);
      return q ? [{ kind: 'qa' as const, id, q: q.q, a: q.a }] : [];
    });
    const hints: LogEntry[] = (cur.hintIds ?? []).flatMap((id) => {
      const text = hintTextOf(id, locale);
      return text ? [{ kind: 'hint' as const, id: `hint-${id}`, text }] : [];
    });
    return [...asked, ...hints];
  });
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [pulse, setPulse] = useState(0);
  const [hintsGiven, setHintsGiven] = useState<string[]>(() => {
    const cur = services.session.state.get();
    return kase && cur && cur.caseId === kase.id ? [...(cur.hintIds ?? [])] : [];
  });
  const [nudge, setNudge] = useState<{ key: number; text: string } | null>(null);
  // Pinned suspects live with the case session, so they survive a remount of the scene and a reload.
  const [pinned, setPinned] = useState<string[]>(() => (kase && session && session.caseId === kase.id ? [...(session.suspects ?? [])] : []));
  const cancels = useRef(new Set<() => void>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);
  useEffect(
    () => () => {
      cancels.current.forEach((c) => c());
      timers.current.forEach(clearTimeout);
    },
    [],
  );
  useEffect(() => {
    const cur = services.session.state.get();
    if (ready && kase && cur && cur.caseId === kase.id && !cur.submitted && !cur.failed) services.session.setSuspects(pinned);
  }, [pinned, kase?.id, ready]);

  // Time inside a manually played instrument (and its tutorial) never counts against Speed: the
  // session clocks every open stage, however it closes (result, skip, technician, timeout, leaving).
  // The emergency countdown stands still meanwhile too (session.countdown()).
  useEffect(() => {
    if (!stage) return;
    services.session.beginStage();
    return () => {
      services.session.endStage();
      // However the stage closed, a how-to overlay that was open inside it no longer holds the clock.
      services.session.release('tutorial');
    };
  }, [stage]);
  // A mini-game reports its how-to overlay (ui-kit useTutorialPause): the whole case clock is held
  // meanwhile, so a first lesson on an instrument never eats an emergency countdown.
  const onTutorial = useCallback((open: boolean) => {
    if (open) services.session.hold('tutorial');
    else services.session.release('tutorial');
  }, [services]);

  /* ── Clock, emergency pressure, timeout ── */
  const clockOn = ready && !!session && !session.submitted && !session.failed;
  useTick(250, clockOn);
  const elapsed = services.session.elapsedSec();
  // Every clock, the pressure and the timeout read the session's one countdown (decision time: it
  // stands still inside an instrument, during a tutorial and while the tab is hidden).
  const countdown = services.session.countdown();
  const remaining = countdown?.remainingSec;
  const pressure = timePressure(countdown?.usedSec ?? 0, countdown?.limitSec);
  // Besides the steady tick, a timed case is redrawn in the very frame its seconds digit changes: the
  // Code Red widget redraws on animation frames too, so the two clocks turn over together, and the
  // timeout lands on zero.
  const [, redraw] = useState(0);
  const shownSec = useRef(-1);
  useAnimationFrame(() => {
    const cd = services.session.countdown();
    const sec = cd ? Math.ceil(cd.remainingSec) : -1;
    if (sec === shownSec.current) return;
    shownSec.current = sec;
    redraw((n) => n + 1);
  }, clockOn && remaining !== undefined);
  const timedOut = useRef(false);
  const lastBeat = useRef(0);
  useEffect(() => {
    if (!clockOn || remaining === undefined) return;
    if (remaining <= 0 && !timedOut.current) {
      timedOut.current = true;
      setStage(null);
      setBoard(false);
      play('alarm');
      services.fx.flash('#ff5a6e', 400);
      try {
        services.session.fail('timeout');
      } catch (err) {
        console.error('[exam] timeout', err);
      }
      // replace, not go: Back from the results must never land in a finished exam room.
      services.router.replace('results', { caseId: kase!.id, modeId, timeout: true });
      return;
    }
    const sec = Math.ceil(remaining);
    if (sec !== lastBeat.current) {
      lastBeat.current = sec;
      if (sec <= 10) play('tick', { volume: 0.5, pitch: 1.2 });
      else if (pressure > 0.5 && sec % 2 === 0) play('heartbeat', { volume: 0.5 });
    }
  });

  /* ── Derived ── */
  const asked = session?.askedQuestions ?? [];
  const testsDone = session?.testsDone ?? {};
  const chart = session?.chart ?? [];
  /** The case as the player reads it: its words in the chosen units (logic keeps using `kase`). */
  const shown = useMemo(() => (kase ? caseInUnits(kase, units) : undefined), [kase, units]);
  const groups = useMemo(() => (shown ? groupHistory(shown, locale) : []), [shown, locale]);
  const instruments = useMemo(() => orderInstruments(minigames), [minigames]);
  const available = useMemo(() => new Set(instruments.map((m) => m.id)), [instruments]);
  const techOk = techAllowed(mode);
  const hintsOk = mode?.rules.hints !== false;
  const hintLeft = kase && session ? nextHint({ kase, testsDone, asked, available, given: hintsGiven, locale }) : null;
  const progress = runProgress(run, mode);
  const expression = kase ? expressionFor(kase, relieved) : 'neutral';

  /* ── Actions ── */
  const ask = (id: string) => {
    if (!kase || !session) return;
    const q = kase.history.find((h) => h.id === id);
    if (!q || asked.includes(id)) return;
    try {
      services.session.ask(id);
    } catch (err) {
      console.error('[exam] ask', err);
      return;
    }
    setLog((l) => [...l, { kind: 'qa', id, q: q.q, a: q.a }]);
    setUtterance((u) => ({ key: u.key + 1, text: q.a, delay: 120 }));
  };

  const useHint = () => {
    if (!kase || !session) return;
    if (!hintLeft) {
      play('error', { volume: 0.4 });
      return;
    }
    try {
      services.session.useHint(hintLeft.id);
      services.bus.emit('hint:used', { caseId: kase.id });
    } catch (err) {
      console.error('[exam] hint', err);
      return;
    }
    play('sparkle');
    // Open the tab the nudge is about, so the question or the instrument it names is right there.
    const kind = hintLeft.id.split(':')[0];
    if (kind === 'ask') setTab('questions');
    else if (kind === 'test' || kind === 'help') setTab('tests');
    setHintsGiven((g) => [...g, hintLeft.id]);
    setLog((l) => [...l, { kind: 'hint', id: `hint-${hintLeft.id}`, text: hintLeft.text }]);
    setNudge({ key: Date.now(), text: hintLeft.text });
  };
  useEffect(() => {
    if (!nudge) return;
    const t = setTimeout(() => setNudge(null), 9000);
    return () => clearTimeout(t);
  }, [nudge?.key]);

  const openStage = (mg: MiniGameModule) => {
    if (!kase) return;
    services.bus.emit('test:started', { caseId: kase.id, testId: mg.id });
    play('lens-click');
    setStage(mg);
  };

  /** Write a result to the chart and play the "chart updated" flourish from `origin`. */
  const record = (result: MiniGameResult, origin: HTMLElement | null) => {
    if (!kase) return;
    const rect = origin?.getBoundingClientRect();
    const from = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : { x: innerWidth / 2, y: innerHeight / 2 };
    try {
      services.session.recordTest(result);
    } catch (err) {
      console.error('[exam] recordTest', err);
      return;
    }
    setStage(null);
    const rows = result.findings;
    setFresh(new Set(rows.map(chartKey)));
    later(() => setFresh(new Set()), 6000);
    const worst = rows.some((r) => r.flag === 'critical') ? 'critical' : rows.some((r) => r.flag === 'abnormal') ? 'abnormal' : 'normal';
    play(worst === 'critical' ? 'rare' : 'success');
    if (worst === 'critical') services.fx.vignette('#ff5a6e', 900);
    const colorOf = (f: string) => (f === 'critical' ? '#ff5a6e' : f === 'abnormal' ? '#fdab3d' : '#00c875');
    const arrive = (x: number, y: number) => {
      play('reveal', { volume: 0.7 });
      setPulse((n) => n + 1);
      services.fx.burst(x, y, { kind: 'sparks', count: 16, color: colorOf(worst) });
      services.fx.floatText(t.chartUpdated, x, Math.max(y + 70, 190), { color: '#2257f0', size: 18 });
    };
    // Let the stage fade before the findings take flight.
    later(() => {
      if (reduced) {
        const t = findChartTarget()?.getBoundingClientRect();
        arrive(t ? t.left + t.width / 2 : from.x, t ? t.top + 40 : from.y);
        return;
      }
      const held: { cancel?: () => void } = {};
      held.cancel = flyChips(
        from,
        findChartTarget(),
        rows.slice(0, 5).map((r) => {
          const l = localizeFinding(r, locale, units);
          return { text: chipText(l.label, l.value, locale), color: colorOf(r.flag) };
        }),
        (x, y) => {
          if (held.cancel) cancels.current.delete(held.cancel);
          arrive(x, y);
        },
      );
      cancels.current.add(held.cancel);
    }, reduced ? 0 : 220);
  };

  const techRun = (mg: MiniGameModule, originEl?: HTMLElement | null) => {
    if (!kase) return;
    let result: MiniGameResult;
    try {
      result = techResult(mg, kase);
    } catch (err) {
      console.error(`[exam] technician could not run ${mg.id}`, err);
      play('error');
      return;
    }
    play('dial', { volume: 0.5 });
    services.bus.emit('test:started', { caseId: kase.id, testId: mg.id });
    record(result, originEl ?? null);
  };

  const submit = (dx: string, urgency: Urgency, confidence: Confidence) => {
    services.session.submit(dx, urgency, confidence);
    setRelieved(true);
  };
  const finished = () => services.router.replace('results', { caseId: kase!.id, modeId });

  const resume = () => {
    setWelcome(false);
    services.audio.unlock();
    services.session.release('away');
  };

  // System Back (browser / Android Back button) never walks out of the exam room: it closes the open
  // instrument or the diagnosis board first, and otherwise asks the same "leave?" question as the
  // back arrow. Once the diagnosis is signed off it does nothing (the results are on their way).
  const backState = useRef({ stage, board, welcome });
  backState.current = { stage, board, welcome };
  useEffect(
    () =>
      services.router.intercept((phase) => {
        const cur = services.session.state.get();
        if (cur?.submitted || cur?.failed) return true;
        const now = backState.current;
        if (phase === 'overlay') {
          if (now.stage) {
            setStage(null);
            return true;
          }
          if (now.board) {
            setBoard(false);
            return true;
          }
          return false;
        }
        if (now.welcome) return true;
        setLeave(true);
        return true;
      }),
    [services],
  );

  const leaveRoom = () => {
    try {
      if (!services.session.state.get()?.submitted) services.session.fail('abandoned');
    } catch (err) {
      console.error('[exam] abandon', err);
    }
    abandonRun(services);
  };

  /* ── Render ── */
  if (!kase) {
    return (
      <Screen backdrop="exam" title={t.screenTitle} onBack={() => services.router.go('hub')}>
        <div class="exm-missing">
          <Icon name="warning" size={40} />
          <h2>{t.missingTitle}</h2>
          <p class="lm-muted">{t.missingBody}</p>
          <Button variant="primary" onClick={() => services.router.go('hub')}>{t.missingBtn}</Button>
        </div>
      </Screen>
    );
  }

  const testCount = Object.keys(testsDone).length;
  const clinicMin = session?.clinicMinutes ?? 0;
  const urgentClock = remaining !== undefined;
  const clockPaused = countdown?.paused ?? null;
  const clockText = urgentClock ? fmtCountdown(remaining!) : undefined;
  const tabItems = [
    { id: 'questions', label: t.tabQuestions, icon: 'user' as IconName, badge: asked.length || undefined },
    { id: 'tests', label: t.tabTests, icon: 'eye' as IconName, badge: testCount || undefined },
    { id: 'chart', label: t.tabChart, icon: 'chart' as IconName, badge: chart.length || undefined },
  ];

  // Wide screens: the centre is a folder of two tabs, questions first. Each tab names its step and counts progress.
  const questionTotal = groups.reduce((n, g) => n + g.questions.length, 0);
  const instrumentsDone = instruments.filter((m) => testsDone[m.id]).length;
  const centre: 'questions' | 'tests' = tab === 'tests' ? 'tests' : 'questions';
  const workLabel = (no: string, title: string, sub: string, icon: IconName) => (
    <span class="exm-wtab">
      <span class="exm-wtab__ico" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <span class="exm-wtab__text">
        <span class="exm-wtab__title"><span class="exm-wtab__no lm-num" aria-hidden="true">{no}</span>{title}</span>
        <span class="exm-wtab__sub">{sub}</span>
      </span>
    </span>
  );
  const workItems = [
    {
      id: 'questions',
      label: workLabel('01', t.tabQuestions, t.workQuestionsSub, 'user'),
      badge: `${asked.length}/${questionTotal}`,
      badgeLabel: t.historyCount(asked.length, questionTotal),
    },
    {
      id: 'tests',
      label: workLabel('02', t.tabTests, t.workTestsSub, 'eye'),
      badge: `${instrumentsDone}/${instruments.length}`,
      badgeLabel: t.trayCount(instrumentsDone, instruments.length),
    },
  ];

  // Spoken words are stored as they were said; they are shown in the units chosen now.
  const said = (text: string) => convertAcuityText(text, units);
  const shownUtterance = { ...utterance, text: said(utterance.text) };
  const shownLog = log.map((e): LogEntry => (e.kind === 'qa' ? { ...e, q: said(e.q), a: said(e.a) } : e));
  const patientPanel = <PatientPanel kase={shown ?? kase} expression={expression} utterance={shownUtterance} reduced={reduced} />;
  const history = (
    <HistoryPanel groups={groups} asked={asked} log={shownLog} patientName={kase.patient.name} sex={kase.patient.sex} onAsk={ask} bare={!narrow} />
  );
  const tray = (
    <InstrumentTray
      instruments={instruments}
      done={testsDone}
      techOk={techOk}
      onOpen={openStage}
      onTech={(mg, el) => techRun(mg, el.closest<HTMLElement>('.exm-tool') ?? el)}
      bare={!narrow}
    />
  );
  const chartPanel = <ChartPanel chart={chart} testsDone={testsDone} fresh={fresh} pulse={pulse} units={units} />;
  const suspects = (
    <Suspects
      pinned={pinned}
      diagnoses={diagnoses}
      onPin={(id) => setPinned((l) => pinSuspect(l, id))}
      onUnpin={(id) => setPinned((l) => unpinSuspect(l, id))}
      onMove={(i, d) => setPinned((l) => moveSuspect(l, i, d))}
    />
  );

  const barRight = (
    <div class="exm-bar">
      <span class="exm-chip" title={t.clinicTime} aria-label={`${t.clinicTime}: ${clinicMin} ${t.min}`}>
        <Icon name="clock" size={15} />
        <b class="lm-num">{clinicMin}</b>
        <span>{t.min}</span>
      </span>
      {urgentClock ? (
        <span
          class={`exm-clock lm-num${pressure > 0.5 ? ' is-late' : ''}${clockPaused ? ' is-paused' : ''}`}
          role="timer"
          aria-label={t.timeLeftLabel(clockPaused)}
          title={clockPaused ? t.clockPaused(clockPaused) : undefined}
          data-paused={clockPaused ?? undefined}
        >
          <Icon name={clockPaused ? 'pause' : 'alert'} size={15} />
          {clockText}
        </span>
      ) : (
        <span class="exm-chip exm-chip--time lm-num" role="timer" aria-label={t.timeElapsed}>{fmtClock(elapsed)}</span>
      )}
      {hintsOk && (
        <IconButton
          icon="sparkle"
          label={hintLeft ? t.hintAsk(session?.hintsUsed ?? 0) : t.hintNone}
          badge={session?.hintsUsed || undefined}
          onClick={useHint}
          disabled={!hintLeft}
          variant="glass"
          sfx={false}
        />
      )}
    </div>
  );

  const left = progress ? (
    <Badge tone="gold" variant="outline" size="sm" class="exm-progress">
      {t.progress(progress.index, progress.total)}
    </Badge>
  ) : undefined;

  return (
    <Screen
      class={`exm${reduced ? ' is-reduced' : ''}${timed ? ' is-timed' : ''}`}
      fill
      hud={!narrow}
      backdrop="exam"
      eyebrow={mode ? modeText(mode, locale).title : t.singleCase}
      title={t.screenTitle}
      onBack={() => setLeave(true)}
      backLabel={t.leaveBack}
      left={left}
      right={barRight}
    >
      <div class="exm-stage" style={{ '--p': pressure }} data-ready={ready ? '1' : '0'}>
        {timed && pressure > 0 && <div class="exm-pressure" aria-hidden="true" />}
        <div class="exm-overlay"><HudSlot slot="exam-overlay" /></div>
        {nudge && (
          <div class="exm-nudge" key={nudge.key} role="status">
            <Icon name="sparkle" size={18} />
            <p>{nudge.text}</p>
            <IconButton icon="close" label={t.dismiss} size="sm" variant="ghost" onClick={() => setNudge(null)} sfx="back" />
          </div>
        )}
        {narrow && (
          <Tabs id="exm-tabs" label={t.tabsLabel} items={tabItems} value={tab} onChange={(t) => setTab(t as Tab)} block class="exm-tabs" />
        )}
        {ready && narrow && (
          <div class="exm-cols is-narrow">
            <div class="exm-col exm-col--patient" hidden={tab !== 'questions'} id="exm-tabs-panel-questions" role="tabpanel" aria-labelledby="exm-tabs-tab-questions">
              {patientPanel}
              {history}
            </div>
            <div class="exm-col exm-col--centre" hidden={tab !== 'tests'} id="exm-tabs-panel-tests" role="tabpanel" aria-labelledby="exm-tabs-tab-tests">
              {tray}
            </div>
            <div class="exm-col exm-col--chart" hidden={tab !== 'chart'} id="exm-tabs-panel-chart" role="tabpanel" aria-labelledby="exm-tabs-tab-chart">
              {chartPanel}
              {suspects}
            </div>
          </div>
        )}
        {ready && !narrow && (
          <div class="exm-cols">
            <div class="exm-col exm-col--patient">{patientPanel}</div>
            <div class="exm-col exm-col--centre exm-work" data-active={centre}>
              <Tabs id="exm-work" variant="folder" label={t.workTabsLabel} items={workItems} value={centre} onChange={(id) => setTab(id as Tab)} class="exm-work__tabs" />
              <div class="exm-work__sheet">
                <div class="exm-work__panel" hidden={centre !== 'questions'} id="exm-work-panel-questions" role="tabpanel" aria-labelledby="exm-work-tab-questions">
                  {history}
                </div>
                <div class="exm-work__panel" hidden={centre !== 'tests'} id="exm-work-panel-tests" role="tabpanel" aria-labelledby="exm-work-tab-tests">
                  {tray}
                </div>
              </div>
            </div>
            <div class="exm-col exm-col--chart">
              {chartPanel}
              {suspects}
            </div>
          </div>
        )}
        <footer class="exm-dock">
          <p class="exm-dock__status lm-num">
            <span>{t.dockAsked(asked.length)}</span>
            <span>{t.dockTests(testCount)}</span>
            <span>{t.dockFindings(chart.length)}</span>
            {pinned.length > 0 && <span>{t.dockSuspects(pinned.length, MAX_SUSPECTS)}</span>}
          </p>
          <Button variant="primary" size="lg" icon="target" onClick={() => { play('drumroll', { volume: 0.5 }); setBoard(true); }} disabled={!ready} sfx={false} class="exm-dock__go">
            {t.diagnose}
          </Button>
        </footer>
      </div>

      <TestStage
        services={services}
        kase={kase}
        mg={stage}
        reduced={reduced}
        techOk={techOk}
        onResult={record}
        onTech={(mg) => techRun(mg)}
        onClose={() => setStage(null)}
        onTutorial={onTutorial}
        clock={clockText !== undefined ? { text: clockText, paused: clockPaused } : undefined}
      />

      {board && (
        <DiagnosisBoard
          services={services}
          kase={kase}
          pinned={pinned}
          clock={clockText}
          pressure={pressure}
          onClose={() => setBoard(false)}
          onSubmit={submit}
          onFinished={finished}
        />
      )}

      <Modal
        open={leave}
        onClose={() => setLeave(false)}
        size="sm"
        icon="warning"
        title={t.leaveTitle}
        footer={
          <>
            <Button variant="glass" onClick={() => setLeave(false)}>{t.leaveStay}</Button>
            <Button variant="danger" onClick={leaveRoom}>{t.leaveGo}</Button>
          </>
        }
      >
        <p>{t.leaveBody(kase.patient.name.split(' ')[0] ?? kase.patient.name, kase.patient.sex, !!run)}</p>
      </Modal>

      <Modal
        open={welcome}
        onClose={resume}
        size="sm"
        icon="heart"
        title={t.resumeTitle}
        class="exm-resume"
        footer={<Button variant="primary" icon="play" onClick={resume}>{t.resumeGo}</Button>}
      >
        <p>{t.resumeBody(kase.patient.name.split(' ')[0] ?? kase.patient.name, kase.patient.sex, timed)}</p>
      </Modal>
    </Screen>
  );
}
