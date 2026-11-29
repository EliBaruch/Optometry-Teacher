import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { buildFindings, createServices, type ClinicalCase, type Locale } from '@core';
import { ServicesProvider } from '@ui-kit';
import collection from '../index';
import { S } from '../strings';

/**
 * The results-screen Gallery panel after a guess: the right diagnosis with none of the essential
 * tests done earns no card, and the panel says so truthfully (it must not say "diagnose it correctly
 * next time": the diagnosis was correct).
 */

const kase: ClinicalCase = {
  id: 'case-poag', difficulty: 2, tags: [], chiefComplaint: 'Routine check',
  patient: { name: 'Hal Brennan', age: 60, sex: 'M', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#4f86b3', outfit: '#345' } },
  history: [], findings: buildFindings(60), essentialTests: ['tonometry'], helpfulTests: [],
  diagnosis: 'poag', differentials: ['cataract'], urgency: 'routine', management: '', teachingPoints: [],
};

let host: HTMLDivElement | null = null;
afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
});

function results(locale: Locale, play: (s: ReturnType<typeof createServices>) => void) {
  const services = createServices({ locale });
  services.registries.cases.register(kase);
  services.registries.diagnoses.register({ id: 'poag', name: 'Glaucoma', category: 'glaucoma', summary: '', keyFindings: [], typicalUrgency: 'routine', pearls: [], rarity: 'common' });
  services.registries.diagnoses.register({ id: 'cataract', name: 'Cataract', category: 'lens', summary: '', keyFindings: [], typicalUrgency: 'routine', pearls: [], rarity: 'common' });
  collection.install(services);
  services.session.start(kase, 'shift');
  play(services);
  const Reveal = services.registries.hud.get('collection:reveal')!.component as preact.FunctionComponent<{ services: unknown }>;
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(<ServicesProvider services={services}><Reveal services={services} /></ServicesProvider>, host!));
  return { services, text: host.textContent ?? '' };
}

describe('Gallery panel on the results screen', () => {
  it('after a guess: no card, a silhouette, and the true reason', () => {
    const r = results('en', (s) => void s.session.submit('poag', 'routine'));
    expect(r.services.session.state.get()!.submitted!.score.guessed).toBe(true);
    expect(host!.querySelector('.gp--glimpse')).not.toBeNull();
    expect(r.text).toContain('Glaucoma');
    expect(r.text).toContain(S.en.glimpseGuess);
    expect(r.text).not.toContain('Diagnose it correctly next time');
    expect(r.services.session.state.get()!.rewards.filter((x) => x.source === 'collection')).toEqual([]);
  });

  it('after a miss: the usual invitation to come back', () => {
    const r = results('en', (s) => void s.session.submit('cataract', 'routine'));
    expect(r.text).toContain(S.en.glimpseB);
    expect(r.text).not.toContain(S.en.glimpseGuess);
  });

  it('after a real work-up: the card sleeve, not a silhouette', () => {
    const r = results('en', (s) => {
      s.session.recordTest({ testId: 'tonometry', accuracy: 0.9, timeMs: 1000, findings: [] });
      s.session.submit('poag', 'routine');
    });
    expect(host!.querySelector('.gp--glimpse')).toBeNull();
    expect(host!.querySelector('.gp')).not.toBeNull();
    expect(r.services.session.state.get()!.rewards.some((x) => x.source === 'collection')).toBe(true);
  });

  it('says it in Hebrew in the Hebrew edition', () => {
    const r = results('he', (s) => void s.session.submit('poag', 'routine'));
    expect(r.text).toContain(S.he.glimpseGuess);
    expect(S.he.glimpseGuess).toMatch(/[֐-׿]/);
  });
});
