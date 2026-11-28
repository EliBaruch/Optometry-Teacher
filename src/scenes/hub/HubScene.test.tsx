import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { buildFindings, createServices, type ClinicalCase, type GameServices, type ModeModule, type SceneProps } from '@core';
import { ServicesProvider } from '@ui-kit';
import hub from './index';
import { S } from './strings';

const Hub = hub.component as preact.FunctionComponent<SceneProps>;
const BANNED = new RegExp('\\b(' + ['si' + 'ns?', 'dead' + 'ly', 'vi' + 'ce', 'pr' + 'ide', 'gr' + 'eed', 'en' + 'vy', 'glut' + 'tony', 'lu' + 'st', 'wra' + 'th', 'slo' + 'th'].join('|') + ')\\b', 'i');

const mode = (id: string, order: number, locked?: string): ModeModule => ({
  id, title: `Mode ${id}`, tagline: `Tag ${id}`, icon: 'star', accent: '#ffd27a', order, rules: { length: 3 },
  pickNext: () => null, locked: locked ? () => locked : undefined,
});

let host: HTMLDivElement;
let services: GameServices;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
  services = createServices();
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
  vi.useRealTimers();
});

const mount = () => act(() => render(<ServicesProvider services={services}><Hub services={services} params={{}} /></ServicesProvider>, host));
const names = () => [...host.querySelectorAll('.hub-mode__title')].map((n) => n.textContent);

describe('hub scene', () => {
  it('shows an empty state without modes and still renders', () => {
    mount();
    expect(host.querySelector('.hub-empty')).not.toBeNull();
    expect(host.querySelector('.hub-wings-wrap')).toBeNull();
    expect(host.textContent).not.toMatch(BANNED);
  });

  it('sorts modes, locks gated ones and never starts them', () => {
    services.registries.modes.register(mode('b', 2));
    services.registries.modes.register(mode('a', 1));
    services.registries.modes.register(mode('z', 3, 'See 3 more patients'));
    const start = vi.spyOn(services.run, 'start');
    mount();
    expect(names()).toEqual(['Mode a', 'Mode b']);
    const locked = host.querySelector<HTMLElement>('.hub-soon')!;
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    act(() => locked.click());
    vi.advanceTimersByTime(2000);
    expect(start).not.toHaveBeenCalled();
    expect(host.querySelector('.hub-soon-note')!.textContent).toContain('See 3 more patients');
  });

  it('guards double activation: one beginRun after the door delay, and Escape cancels', () => {
    services.registries.modes.register(mode('a', 1));
    const start = vi.spyOn(services.run, 'start');
    mount();
    const card = host.querySelector<HTMLElement>('.hub-mode')!;
    act(() => { card.click(); card.click(); });
    expect(host.querySelector('.hub-door')).not.toBeNull();
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(host.querySelector('.hub-door')).toBeNull();
    vi.advanceTimersByTime(2000);
    expect(start).not.toHaveBeenCalled();
    act(() => card.click());
    vi.advanceTimersByTime(1000);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('system Back while the door is opening calls the session off; otherwise the hub leaves it to the router', () => {
    services.registries.modes.register(mode('a', 1));
    const start = vi.spyOn(services.run, 'start');
    services.router.replace('hub');
    mount();
    expect(services.router.systemBack()).toBe(false); // nothing open, nothing behind the hub
    act(() => host.querySelector<HTMLElement>('.hub-mode')!.click());
    expect(host.querySelector('.hub-door')).not.toBeNull();
    act(() => void expect(services.router.systemBack()).toBe(true));
    expect(host.querySelector('.hub-door')).toBeNull();
    vi.advanceTimersByTime(2000);
    expect(start).not.toHaveBeenCalled();
    expect(services.router.current.get().id).toBe('hub');
  });

  describe('a session in progress', () => {
    const kase = (id: string): ClinicalCase => ({
      id, difficulty: 1, diagnosis: id, tags: [], chiefComplaint: '', history: [], findings: buildFindings(40), essentialTests: [], helpfulTests: [],
      differentials: [], urgency: 'routine', management: '', teachingPoints: [],
      patient: { name: id, age: 40, sex: 'X', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
    });
    const playable = (id: string, order: number): ModeModule => ({
      ...mode(id, order),
      pickNext: (svc, run) => svc.registries.cases.all().find((c) => !run.completed.includes(c.id) && !run.failed.includes(c.id)) ?? null,
    });
    const card = (id: string) => [...host.querySelectorAll<HTMLElement>('.hub-mode')].find((c) => c.textContent?.includes(`Mode ${id}`))!;
    function open() {
      ['k1', 'k2', 'k3'].forEach((id) => services.registries.cases.register(kase(id)));
      const a = playable('a', 1);
      services.registries.modes.register(a);
      services.registries.modes.register(playable('b', 2));
      ['exam', 'results', 'run-summary'].forEach((id) => services.registries.scenes.register({ id, component: () => null }));
      services.settings.update((v) => ({ ...v, reducedMotion: true })); // no door delay
      services.router.replace('hub');
      services.run.start(a, 'a:1');
      services.session.start(services.run.next()!, 'a');
    }

    it('its card says so and continues it: back to the patient on the chair, never a second run', () => {
      open();
      const start = vi.spyOn(services.run, 'start');
      mount();
      expect(card('a').textContent).toContain(S.en.inProgress(0, 3));
      expect(card('a').textContent).toContain(S.en.resume);
      expect(card('a').textContent).not.toContain('Tag a');
      expect(card('b').textContent).toContain('Tag b'); // the other session is offered as usual
      act(() => card('a').click());
      expect(start).not.toHaveBeenCalled();
      expect(services.router.current.get()).toMatchObject({ id: 'exam', params: { caseId: 'k1', modeId: 'a' } });
      expect(services.session.state.get()?.failed).toBeUndefined();
    });

    it('between patients it calls the next patient', () => {
      open();
      services.run.report('k1', services.session.submit('k1', 'routine'));
      mount();
      expect(card('a').textContent).toContain(S.en.inProgress(1, 3));
      act(() => card('a').click());
      expect(services.router.current.get()).toMatchObject({ id: 'exam', params: { caseId: 'k2' } });
      expect(services.run.state.get()?.completed).toEqual(['k1']);
    });

    it('a finished patient who was never reported goes to the results first', () => {
      open();
      services.session.submit('k1', 'routine');
      mount();
      act(() => card('a').click());
      expect(services.router.current.get()).toMatchObject({ id: 'results', params: { caseId: 'k1' } });
    });

    it('a different session asks first: keeping the shift keeps it, confirming ends it and starts the other', () => {
      open();
      const ended: string[] = [];
      services.bus.on('mode:ended', (e) => ended.push(e.modeId));
      mount();
      act(() => card('b').click());
      vi.advanceTimersByTime(400);
      const dialog = () => document.querySelector('.hub-swap.is-open');
      expect(dialog()?.textContent).toContain(S.en.swapTitle);
      expect(dialog()?.textContent).toContain(S.en.swapBody('Mode a', 0, 'Mode b'));
      expect(services.run.state.get()?.modeId).toBe('a'); // nothing has happened yet
      expect(ended).toEqual([]);
      const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.hub-swap .lm-modal__footer button')];
      act(() => buttons().find((b) => b.textContent?.includes(S.en.swapKeep))!.click());
      expect(services.router.current.get()).toMatchObject({ id: 'exam', params: { caseId: 'k1', modeId: 'a' } });
      expect(ended).toEqual([]);

      act(() => services.router.replace('hub'));
      act(() => card('b').click());
      vi.advanceTimersByTime(400);
      act(() => buttons().find((b) => b.textContent?.includes(S.en.swapGo))!.click());
      expect(ended).toEqual(['a']);
      expect(services.run.state.get()).toMatchObject({ modeId: 'b', completed: [], failed: [] });
      expect(services.router.current.get().id).toBe('exam');
    });

    it('has Hebrew for every new line', () => {
      expect(S.he.inProgress(1, 5)).toBe('באמצע · נבדקו 1 מתוך 5');
      expect(S.he.swapBody('משמרת במרפאה', 1, 'סבב יומי')).toContain('נבדק מטופל אחד');
      expect(S.he.swapBody('משמרת במרפאה', 2, 'סבב יומי')).toContain('נבדקו 2 מטופלים');
      expect(`${S.he.resume}${S.he.swapTitle}${S.he.swapKeep}${S.he.swapGo}`).not.toMatch(/[A-Za-z]{3,}/);
    });
  });

  it('shows core wings only when their scene is registered', () => {
    mount();
    expect(host.querySelector('.hub-wing')).toBeNull();
    act(() => services.registries.scenes.register({ id: 'codex', component: () => null }));
    expect(host.querySelector('.hub-wing')?.textContent).toContain('Codex');
    expect(host.querySelector('.hub-wing')?.getAttribute('aria-label')).not.toMatch(BANNED);
  });
});
