import { useEffect, useRef, useState } from 'preact/hooks';
import { signal, type GameServices, type ReadSignal, type Route } from '@core';
import { asComponent, useRegistry, useServices, useSignal, useStrings } from '@ui-kit';
import { SceneBoundary } from './SceneBoundary';
import { APP_TEXT } from './strings';

/** Nothing is loading: the default when the host registers every plugin before rendering. */
const LOADED: ReadSignal<boolean> = signal(false);

export interface ShellProps {
  /**
   * True while plugins are still being registered (boot paints the first screen before the rest
   * has loaded). A route whose scene has not arrived yet waits on a calm placeholder meanwhile and
   * opens as soon as the scene registers; only once loading is over is a missing scene an error.
   */
  loading?: ReadSignal<boolean>;
}

/**
 * The app shell: renders whichever scene the router points at, with a
 * cross-fade. It knows nothing about specific scenes.
 */
export function Shell({ loading = LOADED }: ShellProps = {}) {
  const services = useServices();
  const pending = useSignal(loading);
  const route = useSignal(services.router.current);
  const scenes = useRegistry(services.registries.scenes);
  const [shown, setShown] = useState<Route>(route);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const reduced = useSignal(services.settings).reducedMotion;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      setShown(route);
      return;
    }
    if (reduced) {
      setShown(route);
      return;
    }
    setPhase('out');
    const t = setTimeout(() => {
      setShown(route);
      setPhase('in');
    }, 180);
    return () => clearTimeout(t);
  }, [route]);

  const scene = scenes.find((s) => s.id === shown.id);
  useEffect(() => {
    if (scene?.music !== undefined) services.audio.music(scene.music);
  }, [scene?.id]);

  if (!scene) {
    if (pending) {
      return (
        <div class={`scene-host scene-host--${phase}`} data-scene-pending={shown.id}>
          <ScenePlaceholder />
        </div>
      );
    }
    return <MissingScene services={services} id={shown.id} />;
  }
  const C = asComponent(scene.component);
  const key = `${shown.id}:${safeKey(shown.params)}`;
  return (
    <div class={`scene-host scene-host--${phase}`} data-scene={scene.id}>
      <SceneBoundary services={services} resetKey={key}>
        <C key={key} services={services} params={shown.params} />
      </SceneBoundary>
    </div>
  );
}

/** Route params are plain data, but a key must never be the thing that throws. */
function safeKey(params: Record<string, unknown>): string {
  try {
    return JSON.stringify(params);
  } catch {
    return '?';
  }
}

/** Shown while the scene a route needs is still loading: a quiet glass card, never an error. */
function ScenePlaceholder() {
  const t = useStrings(APP_TEXT);
  return (
    <div class="scene-wait" role="status" aria-live="polite" aria-busy="true" data-testid="scene-wait">
      <div class="scene-wait__card">
        <span class="scene-wait__ring" aria-hidden="true" />
        <span class="scene-wait__text">{t.sceneLoading}</span>
      </div>
    </div>
  );
}

function MissingScene(props: { services: GameServices; id: string }) {
  const ids = props.services.registries.scenes.all().map((s) => s.id);
  return (
    <div class="missing-scene">
      <h1>Scene “{props.id}” is not installed</h1>
      <p>Installed scenes: {ids.join(', ') || 'none'}</p>
      {ids.length > 0 && <button onClick={() => props.services.router.replace(ids.includes('hub') ? 'hub' : ids[0]!)}>Go</button>}
    </div>
  );
}
