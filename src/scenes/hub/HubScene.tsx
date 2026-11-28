import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { advanceRun, beginRun, modeText, playerNameOf, type ModeModule, type SceneProps } from '@core';
import { Button, HudSlot, Icon, IconButton, Modal, Screen, useReducedMotion, useRegistry, useSignal, useStrings } from '@ui-kit';
import { S } from './strings';
import { useNarrow } from './useNarrow';
import { ModeCard, SoonCard, WingTile } from './Cards';
import { DoorTransition } from './DoorTransition';
import { WaitingRoom } from './WaitingRoom';
import { buildWings, greetingFor, splitModes, type WingView } from './logic';
import './hub.css';

const DOOR_MS = 760;

/** Editorial section header: numeral, title, hairline rule. */
function SectionHead({ n, title, id }: { n: number; title: string; id?: string }) {
  return (
    <div class="hub-sec" id={id}>
      <span class="hub-sec__num" aria-hidden="true">{String(n).padStart(2, '0')}</span>
      <h2 class="hub-sec__title">{title}</h2>
      <span class="hub-sec__rule" aria-hidden="true" />
    </div>
  );
}

export function HubScene({ services }: SceneProps) {
  const t = useStrings(S);
  const locale = services.locale;
  const reduced = useReducedMotion();
  const narrow = useNarrow(960);
  const settings = useSignal(services.settings);
  const modes = useRegistry(services.registries.modes);
  const entries = useRegistry(services.registries.hub);
  const scenes = useRegistry(services.registries.scenes);
  const hud = useRegistry(services.registries.hud);
  const run = useSignal(services.run.state);
  const [door, setDoor] = useState<string | null>(null);
  /** Asked before a different session replaces the one in progress. */
  const [swap, setSwap] = useState<{ mode: ModeModule; el: HTMLElement } | null>(null);
  const [soonNote, setSoonNote] = useState('');
  const busy = useRef(false);
  const timer = useRef<number>(0);

  const cancel = useCallback(() => {
    if (!busy.current) return;
    window.clearTimeout(timer.current);
    busy.current = false;
    setDoor(null);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && busy.current) { e.preventDefault(); cancel(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); window.clearTimeout(timer.current); busy.current = false; };
  }, [cancel]);

  // System Back (browser / Android Back button) while the door is opening calls the session off, like Escape.
  useEffect(
    () =>
      services.router.intercept((stage) => {
        if (stage !== 'overlay' || !busy.current) return false;
        cancel();
        return true;
      }),
    [services, cancel],
  );

  const sceneIds = useMemo(() => new Set(scenes.map((s) => s.id)), [scenes]);
  const { playable, soon } = useMemo(() => splitModes(modes, (m) => m.locked?.(services)), [modes, services]);
  const wings = useMemo(
    () => buildWings(entries, (id) => sceneIds.has(id), { badge: (e) => e.badge?.(services), locked: (e) => e.locked?.(services) }, locale),
    [entries, sceneIds, services, locale],
  );
  const hasBanner = hud.some((w) => w.slot === 'hub-banner');
  const hasSidebar = hud.some((w) => w.slot === 'hub-sidebar');

  /**
   * Pick the open run up where it stands: back to the patient on the chair, to results that were
   * never reported, or on to the next patient.
   */
  const resumeRun = (): boolean => {
    const open = services.run.state.get();
    if (!open) return false;
    const s = services.session.state.get();
    if (s && !s.submitted && !s.failed) {
      services.router.go('exam', { caseId: s.caseId, modeId: s.modeId });
      return true;
    }
    if (s && !open.completed.includes(s.caseId) && !open.failed.includes(s.caseId) && services.registries.scenes.has('results')) {
      services.router.go('results', { caseId: s.caseId, modeId: s.modeId, ...(s.failed === 'timeout' ? { timeout: true } : {}) });
      return true;
    }
    return advanceRun(services);
  };

  const start = (mode: ModeModule, el: HTMLElement, confirmed = false) => {
    if (busy.current) return;
    const open = services.run.state.get();
    // A different session while one is in progress: ask first, so a shift is never ended by a stray tap.
    if (open && open.modeId !== mode.id && !confirmed) {
      setSwap({ mode, el });
      return;
    }
    busy.current = true;
    const r = el.getBoundingClientRect();
    services.audio.unlock();
    services.audio.play('door');
    services.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { kind: 'sparks', count: 24, color: mode.accent });
    const go = () => {
      const ok = open && open.modeId === mode.id ? resumeRun() : beginRun(services, mode.id);
      busy.current = false;
      if (!ok) setDoor(null);
    };
    if (reduced) return go();
    setDoor(mode.accent);
    services.fx.flash(mode.accent, 500);
    timer.current = window.setTimeout(go, DOOR_MS);
  };
  const open = (w: WingView) => services.router.go(w.sceneId, w.params);

  // The player's own name, or nothing: the clinic never calls them "Doctor".
  const name = playerNameOf(settings.playerName);
  const none = modes.length === 0;
  const navItems = [
    { id: 'hub', label: t.navClinic },
    { id: 'codex', label: t.navCodex },
    { id: 'arcade', label: t.navArcade },
    { id: 'career', label: t.navCareer },
    { id: 'boutique', label: t.navBoutique },
  ].filter((n) => n.id === 'hub' || sceneIds.has(n.id));
  const now = useMemo(() => new Date(), []);

  return (
    <Screen
      backdrop="hub" class="hub" contentClass="hub-content"
      left={<button type="button" class="hub-who" onClick={() => services.router.go('profile')} aria-label={t.openProfile(name)} disabled={!sceneIds.has('profile')}>
        <span class="hub-who__dot" aria-hidden="true">{name ? name.charAt(0).toUpperCase() : <Icon name="user" size={15} />}</span>
        <span class="hub-who__name">{name || t.profileChip}</span>
      </button>}
      right={sceneIds.has('settings') ? <IconButton icon="settings" label={t.settings} onClick={() => services.router.go('settings')} /> : undefined}
    >
      {navItems.length > 1 && (
        <nav class="hub-nav" aria-label={t.navLabel}>
          {navItems.map((n) => (
            <button key={n.id} type="button" class={`hub-nav__item${n.id === 'hub' ? ' is-active' : ''}`}
              aria-current={n.id === 'hub' ? 'page' : undefined}
              onClick={n.id === 'hub' ? undefined : () => { services.audio.play('click'); services.router.go(n.id); }}>
              {n.label}
            </button>
          ))}
        </nav>
      )}
      <div class="hub-grid">
        <header class="hub-hero">
          <div class="hub-hero__copy">
            <div class="lm-eyebrow hub-hero__eyebrow">{t.eyebrow}</div>
            <h1 class="hub-hero__title">{name
              ? <>{greetingFor(now.getHours(), locale)}, <span class="hub-hero__name">{name}</span></>
              : <>{greetingFor(now.getHours(), locale)}<span class="hub-hero__name">.</span></>}</h1>
            <p class="hub-hero__sub">{t.sub}</p>
          </div>
          <time class="hub-hero__date lm-glass" dateTime={now.toISOString().slice(0, 10)}>
            <span class="hub-hero__day">{now.toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric' })}</span>
            <span class="hub-hero__month">
              <b>{now.toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB', { weekday: 'long' })}</b>
              {now.toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB', { month: 'long' })}
            </span>
          </time>
        </header>

        <section class="hub-modes" aria-label={t.chooseSession}>
          <SectionHead n={1} title={t.chooseSession} />
          {none && <p class="hub-empty">{t.preparing}</p>}
          {playable.map((m, i) => (
            <ModeCard
              key={m.id} mode={m} index={i} pending={!!door} onStart={start}
              progress={run && run.modeId === m.id ? { seen: run.completed.length + run.failed.length, total: typeof m.rules.length === 'number' ? m.rules.length : null } : undefined}
            />
          ))}
        </section>

        {soon.length > 0 && (
          <section class="hub-soon-wrap" aria-label={t.comingUp}>
            <SectionHead n={2} title={t.comingUp} />
            <div class="hub-soon-list">
              {soon.map((s) => <SoonCard key={s.mode.id} mode={s.mode} reason={s.reason} onDenied={(m, r) => setSoonNote(`${modeText(m, locale).title}: ${r}`)} />)}
            </div>
            <p class="hub-soon-note" role="status" aria-live="polite">{soonNote}</p>
          </section>
        )}

        {wings.length > 0 && (
          <section class="hub-wings-wrap" aria-label={t.wingsLabel}>
            <SectionHead n={soon.length > 0 ? 3 : 2} title={t.wingsHeading} />
            <div class="hub-wings">
              {wings.map((w, i) => <WingTile key={w.key} wing={w} index={i + playable.length} onOpen={open} />)}
            </div>
          </section>
        )}

        {hasBanner && <section class="hub-banner" aria-label={t.today}><HudSlot slot="hub-banner" /></section>}

        <div class="hub-aside">
          <WaitingRoom compact={narrow} />
          {hasSidebar && <section class="hub-side" aria-label={t.glance}><HudSlot slot="hub-sidebar" /></section>}
        </div>
      </div>
      {door && <DoorTransition accent={door} onCancel={cancel} />}
      {(() => {
        const current = run ? modes.find((m) => m.id === run.modeId) : undefined;
        const currentTitle = current ? modeText(current, locale).title : '';
        const nextTitle = swap ? modeText(swap.mode, locale).title : '';
        return (
          <Modal
            open={!!swap && !!run}
            onClose={() => setSwap(null)}
            size="sm"
            icon="info"
            title={t.swapTitle}
            class="hub-swap"
            footer={
              <>
                <Button variant="primary" onClick={() => { setSwap(null); if (current) start(current, document.body, true); }}>{t.swapKeep}</Button>
                <Button variant="glass" onClick={() => { const next = swap; setSwap(null); if (next) start(next.mode, next.el, true); }}>{t.swapGo}</Button>
              </>
            }
          >
            <p>{t.swapBody(currentTitle, run ? run.completed.length + run.failed.length : 0, nextTitle)}</p>
          </Modal>
        );
      })()}
    </Screen>
  );
}
