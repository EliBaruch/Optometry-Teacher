import { describe, expect, it } from 'vitest';
import { buildFindings, parTimeSec, type ClinicalCase } from '@core';
import { fakeWorkup } from './sys-rivals';

const base: ClinicalCase = {
  id: 'k', difficulty: 4, tags: [], chiefComplaint: 'Blur',
  patient: { name: 'Tal Levi', age: 50, sex: 'F', avatar: { skin: 2, hair: 'bob', hairColor: '#999', irisColor: '#553', outfit: '#345' } },
  history: [{ id: 'h1', category: 'onset', q: 'When?', a: 'Today', relevance: 'key' }],
  findings: buildFindings(50), essentialTests: ['tonometry'], helpfulTests: ['pupils'],
  diagnosis: 'poag', differentials: ['cataract'], urgency: 'routine', management: '', teachingPoints: [],
};
const timed: ClinicalCase = { ...base, id: 'timed', urgency: 'emergency', emergency: { timeLimitSec: 180 } };

describe('rivals sandbox: fake work-ups', () => {
  it('are timed around the game\'s own par (parTimeSec), not an old private formula', () => {
    for (const kase of [base, timed, { ...base, difficulty: 1 as const }]) {
      const par = parTimeSec(kase);
      expect(fakeWorkup(kase, 'great').elapsedSec).toBe(Math.round(par * 0.7));
      expect(fakeWorkup(kase, 'average').elapsedSec).toBe(Math.round(par * 1.3));
      expect(fakeWorkup(kase, 'great', 2).elapsedSec).toBe(Math.round(par * 0.7 * 2));
      expect(fakeWorkup(kase, 'great').score.parSec).toBe(par);
    }
    // An emergency is never "worked up" in more time than its countdown allows (the old formula gave 234 s of 180).
    expect(fakeWorkup(timed, 'average').elapsedSec).toBeLessThan(timed.emergency!.timeLimitSec);
    expect(fakeWorkup(timed, 'wrong').elapsedSec).toBeLessThan(timed.emergency!.timeLimitSec);
  });
});
