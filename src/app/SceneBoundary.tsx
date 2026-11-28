import { Component, type ComponentChildren } from 'preact';
import { pickStrings, type GameServices } from '@core';
import { APP_TEXT } from './strings';

interface Props {
  services: GameServices;
  /** Changes with the route: a new scene gets a fresh chance. */
  resetKey: string;
  children: ComponentChildren;
}
interface State { failed: boolean; key: string; confirm: boolean }

/** Storage key of the core settings slice (name, volumes, accessibility): kept through a reset. */
const SETTINGS_KEY = 'lumen:settings';

/** From a full export, only the settings record (null when there is none or it cannot be read). */
export function settingsOnly(exported: string): string | null {
  try {
    const v = (JSON.parse(exported) as Record<string, unknown>)[SETTINGS_KEY];
    return typeof v === 'string' ? JSON.stringify({ [SETTINGS_KEY]: v }) : null;
  } catch {
    return null;
  }
}

/**
 * A scene that throws while rendering (a damaged or hand-edited save is the usual cause) must not
 * leave a blank page with no way out: the player gets a plain recovery screen with a way back to
 * the clinic and, if the clinic itself cannot open, a way to reset the saved data.
 * Deliberately built from plain elements and inline styles: it must work when everything else is broken.
 */
export class SceneBoundary extends Component<Props, State> {
  override state: State = { failed: false, key: this.props.resetKey, confirm: false };

  static override getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static override getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { failed: false, confirm: false, key: props.resetKey } : null;
  }

  override componentDidCatch(err: unknown) {
    console.error('[shell] scene crashed', err);
  }

  private back = () => {
    const { services } = this.props;
    this.setState({ failed: false, confirm: false });
    services.router.replace('hub', { recovered: services.clock.now() });
  };

  private reset = () => {
    const { save } = this.props.services;
    let keep: string | null = null;
    try {
      keep = settingsOnly(save.exportAll());
    } catch {
      /* the settings record itself is unreadable: start completely fresh */
    }
    save.resetAll();
    if (keep) {
      try {
        save.importAll(keep);
      } catch {
        /* keep going with defaults */
      }
    }
    save.flush();
    location.reload();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    const t = pickStrings(APP_TEXT, this.props.services.locale);
    const btn = {
      font: 'inherit', fontWeight: 600, padding: '12px 20px', borderRadius: '12px', cursor: 'pointer', minHeight: '44px',
      border: '1px solid #c9d5e3', background: '#ffffff', color: '#0d1b2a',
    };
    const primary = { ...btn, background: '#2257f0', borderColor: '#2257f0', color: '#ffffff' };
    const danger = { ...btn, borderColor: '#e11d48', color: '#be123c' };
    return (
      <div
        role="alert"
        data-testid="scene-crash"
        style={{
          position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: '24px', boxSizing: 'border-box',
          background: '#f4f7fb', color: '#0d1b2a', overflow: 'auto',
        }}
      >
        <div style={{ maxWidth: '460px', width: '100%', background: '#ffffff', border: '1px solid #e1e8ef', borderRadius: '20px', padding: '28px', boxShadow: '0 18px 50px rgba(13,27,42,0.10)' }}>
          <h1 style={{ margin: '0 0 10px', fontSize: '22px', lineHeight: 1.25 }}>{t.crashTitle}</h1>
          <p style={{ margin: '0 0 8px', lineHeight: 1.5 }}>{t.crashBody}</p>
          <p style={{ margin: '0 0 20px', lineHeight: 1.5, color: '#5b6878', fontSize: '14px' }}>{this.state.confirm ? t.crashConfirm : t.crashHint}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {this.state.confirm ? (
              <>
                <button type="button" style={primary} onClick={() => this.setState({ confirm: false })}>{t.crashNo}</button>
                <button type="button" style={danger} data-action="erase" onClick={this.reset}>{t.crashYes}</button>
              </>
            ) : (
              <>
                <button type="button" style={primary} data-action="back" onClick={this.back}>{t.crashBack}</button>
                <button type="button" style={danger} data-action="reset" onClick={() => this.setState({ confirm: true })}>{t.crashReset}</button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }
}
