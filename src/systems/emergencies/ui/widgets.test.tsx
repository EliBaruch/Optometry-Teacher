import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { buildFindings, createServices, type ClinicalCase, type GameServices } from '@core';
import { ServicesProvider } from '@ui-kit';
import { DebriefWidget } from './Debrief';
import { CountdownWidget, announcement, spokenDuration } from './Countdown';
import { S } from '../strings';

const avatar = { skin: 1 as const, hair: 'short' as const, hairColor: '#000', irisColor: '#333', outfit: '#555' };
const kase = (id: string, urgency: ClinicalCase['urgency']): ClinicalCase => ({
  id, difficulty: 3, tags: [], chiefComplaint: 'Sudden loss', history: [], findings: buildFindings(60),
  essentialTests: [], helpfulTests: [], diagnosis: 'crao', differentials: ['pvd'], urgency, management: '',
  teachingPoints: ['tp'], redFlags: ['Sudden painless loss with a cherry-red spot.'],
  patient: { name: 'Ada', age: 70, sex: 'F', avatar }, emergency: { timeLimitSec: 120 },
});

let host: HTMLDivElement | null = null;
afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
});

function debriefAfter(services: GameServices, c: ClinicalCase, dx: string, urgency: ClinicalCase['urgency']) {
  services.registries.cases.register(c);
  services.session.start(c, 'code-red');
  services.session.submit(dx, urgency);
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(<ServicesProvider services={services}><DebriefWidget services={services} /></ServicesProvider>, host!));
  return host;
}

describe('Debrief copy', () => {
  it('shows over-triage as safe, with both triage levels', () => {
    const el = debriefAfter(createServices(), kase('mk', 'urgent'), 'crao', 'emergency');
    expect(el.querySelector('.cr-debrief--over-triaged')).toBeTruthy();
    expect(el.textContent).toContain('Safe, if over-cautious');
    expect(el.textContent).toContain('You triaged');
    expect(el.textContent).toMatch(/Emergency.*Needed.*Urgent/);
    expect(el.textContent).not.toContain('slipped past');
  });
  it('shows a right-urgency wrong-diagnosis call as sent on in time', () => {
    const el = debriefAfter(createServices(), kase('c1', 'emergency'), 'pvd', 'emergency');
    expect(el.textContent).toContain('Sent on in time');
    expect(el.textContent).not.toContain('slipped past');
    expect(el.textContent).toContain('cherry-red spot');
  });
  it('keeps "slipped past" for a wrong diagnosis sent on too slowly', () => {
    const el = debriefAfter(createServices(), kase('c2', 'emergency'), 'pvd', 'routine');
    expect(el.textContent).toContain('This emergency slipped past');
  });
  it('labels the par marker on the timeline', () => {
    const el = debriefAfter(createServices(), kase('c3', 'emergency'), 'crao', 'emergency');
    expect(el.querySelector('.cr-debrief__parcap')?.textContent).toMatch(/par 1:12/);
    expect(el.querySelector('.cr-debrief__decision')?.textContent).toMatch(/^Decision /);
  });
});

describe('Countdown announcements', () => {
  it('announces the start once, then only thresholds below the starting clock', () => {
    expect(announcement(120, 120, false)).toBe('');
    expect(announcement(120, 120, true)).toBe('Emergency clock started: 2 minutes to decide');
    expect(announcement(59, 120, true)).toBe('One minute left');
    // A 30 s clock never opens with "30 seconds left" or "One minute left".
    expect(announcement(30, 30, true)).toBe('Emergency clock started: 30 seconds to decide');
    expect(announcement(20, 30, true)).toBe('Emergency clock started: 30 seconds to decide');
    expect(announcement(9, 30, true)).toBe('10 seconds left');
    expect(announcement(0, 30, true)).toBe('Time is up');
    // Picked up part-way (a reload): what is left, not "started".
    expect(announcement(100, 150, true, 'en', 100)).toBe('Emergency clock, 1 minute 40 seconds left');
    expect(announcement(150, 150, true, 'en', 150)).toBe('Emergency clock started: 2 minutes 30 seconds to decide');
    expect(spokenDuration(90)).toBe('1 minute 30 seconds');
    expect(spokenDuration(1)).toBe('1 second');
  });
});

describe('Countdown widget: one clock, read from the session', () => {
  function mountClock(locale: 'en' | 'he' = 'en') {
    let now = 1_000_000;
    const services = createServices({ now: () => now, locale });
    const c = kase('timed', 'emergency'); // 120 s
    services.registries.cases.register(c);
    services.session.start(c, 'code-red');
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<ServicesProvider services={services}><CountdownWidget services={services} /></ServicesProvider>, host!));
    const frame = (ms: number) => {
      now += ms;
      act(() => void vi.advanceTimersByTime(50)); // the next animation frame reads the session again
    };
    const el = () => host!.querySelector<HTMLElement>('.cr-clock');
    const digits = () => host!.querySelector('.cr-clock__digits')?.textContent;
    const sub = () => host!.querySelector('.cr-clock__sub')?.textContent;
    return { services, frame, el, digits, sub };
  }

  it('shows the session countdown: unmoved and marked paused inside an instrument or during a hold, running otherwise', () => {
    vi.useFakeTimers();
    try {
      const t = mountClock();
      expect(t.digits()).toBe('2:00');
      t.frame(20_000);
      expect(t.digits()).toBe('1:40');
      expect(t.el()?.classList.contains('is-paused')).toBe(false);

      act(() => t.services.session.beginStage()); // hands-on
      t.frame(300_000);
      expect(t.digits()).toBe('1:40');
      expect(t.el()?.dataset.paused).toBe('examining');
      expect(t.sub()).toBe(S.en.pausedSub.examining);
      expect(t.el()?.getAttribute('aria-label')).toBe(S.en.clockAriaPaused('1 minute 40 seconds'));

      act(() => t.services.session.endStage());
      t.frame(10_000);
      expect(t.digits()).toBe('1:30');
      expect(t.el()?.classList.contains('is-paused')).toBe(false);
      expect(t.sub()).toBe(S.en.sub.calm);

      act(() => t.services.session.hold('hidden')); // the wall clock moves on; the countdown does not
      t.frame(600_000);
      expect(t.digits()).toBe('1:30');
      expect(t.sub()).toBe(S.en.pausedSub.held);
      act(() => t.services.session.release('hidden'));
      t.frame(30_000);
      expect(t.digits()).toBe('1:00');
      // Gone once the case is signed off.
      act(() => void t.services.session.submit('crao', 'emergency'));
      expect(t.el()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says it is paused in Hebrew in the Hebrew edition', () => {
    vi.useFakeTimers();
    try {
      const t = mountClock('he');
      act(() => t.services.session.beginStage());
      t.frame(5_000);
      expect(t.sub()).toBe(S.he.pausedSub.examining);
      expect(t.sub()).toMatch(/[\u0590-\u05FF]/);
    } finally {
      vi.useRealTimers();
    }
  });
});
