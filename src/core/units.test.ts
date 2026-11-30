import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, DEFAULT_UNITS, SETTINGS_VERSION, SNELLEN_EQUIVALENTS, caseInUnits, convertAcuityText, createSaveService, createServices,
  diagnosisInUnits, formatAcuity, formatDistance, formatSnellen, isSnellenFraction, isolateLtrRuns, memoryStorage, migrateSettings, snellen,
  testDistance, unitsOf, unknownAcuities, buildFindings, type ClinicalCase, type Diagnosis,
} from './index';

/** The standard Snellen equivalents (20 ft ↔ 6 m) the game must use: never a computed decimal. */
const STANDARD: [string, string][] = [
  ['10', '3'], ['12.5', '3.8'], ['15', '4.5'], ['16', '4.8'], ['20', '6'], ['25', '7.5'], ['30', '9'], ['32', '9.5'], ['40', '12'],
  ['50', '15'], ['60', '18'], ['63', '19'], ['70', '21'], ['80', '24'], ['100', '30'], ['125', '38'], ['160', '48'], ['200', '60'],
  ['250', '75'], ['320', '95'], ['400', '120'], ['800', '240'],
];

describe('units: Snellen table', () => {
  it('holds the standard equivalent for every line', () => {
    for (const [ft, m] of STANDARD) {
      expect(SNELLEN_EQUIVALENTS[ft]).toBe(m);
      expect(snellen(ft, 'metric')).toBe(`6/${m}`);
      expect(snellen(ft, 'us')).toBe(`20/${ft}`);
    }
  });

  it('is one to one, so 6/x converts back to the same 20/x', () => {
    const metres = Object.values(SNELLEN_EQUIVALENTS);
    expect(new Set(metres).size).toBe(metres.length);
    for (const [ft, m] of Object.entries(SNELLEN_EQUIVALENTS)) expect(convertAcuityText(`6/${m}`, 'us')).toBe(`20/${ft}`);
  });

  it('formats logMAR as the nearest chart line, or the off-chart level', () => {
    expect(formatAcuity(0, 'metric')).toBe('6/6');
    expect(formatAcuity(0, 'us')).toBe('20/20');
    expect(formatAcuity(0.3, 'metric')).toBe('6/12');
    expect(formatAcuity(0.2, 'metric')).toBe('6/9.5');
    expect(formatAcuity(0.5, 'metric')).toBe('6/19');
    expect(formatAcuity(-0.1, 'metric')).toBe('6/4.8');
    expect(formatAcuity(1, 'metric')).toBe('6/60');
    expect(formatAcuity(1.3, 'us')).toBe('20/400');
    expect(formatAcuity(1.9, 'metric')).toBe('CF');
    expect(formatAcuity(2.3, 'us')).toBe('HM');
    expect(formatAcuity(2.7, 'metric')).toBe('LP');
    expect(formatAcuity(3, 'metric')).toBe('NLP');
  });

  it('keeps formatSnellen (feet by default) and gives it the standard metric values', () => {
    expect(formatSnellen(0.2)).toBe('20/32');
    expect(formatSnellen(0.2, true)).toBe('6/9.5');
    expect(formatSnellen(0.5, true)).toBe('6/19');
  });

  it('formats distances', () => {
    expect(testDistance('metric')).toBe('6 m');
    expect(testDistance('us')).toBe('20 ft');
    expect(formatDistance(0.67, 'metric')).toBe('67 cm');
    expect(formatDistance(0.67, 'us')).toBe('26 in');
    expect(formatDistance(0.5, 'metric')).toBe('50 cm');
    expect(formatDistance(0.4, 'us')).toBe('16 in');
    expect(formatDistance(1, 'us')).toBe('3 ft');
    expect(formatDistance(6, 'metric', 'he')).toBe('6 מ׳');
    expect(formatDistance(0.4, 'metric', 'he')).toBe('40 ס״מ');
  });
});

describe('units: acuity in free text', () => {
  const m = (s: string) => convertAcuityText(s, 'metric');
  const us = (s: string) => convertAcuityText(s, 'us');

  it('converts fractions both ways and keeps line suffixes', () => {
    expect(m('VA 20/40 OD, 20/25-2 OS')).toBe('VA 6/12 OD, 6/7.5-2 OS');
    expect(m('reads 20/40+1 today')).toBe('reads 6/12+1 today');
    expect(m('20/12.5 and 20/63')).toBe('6/3.8 and 6/19');
    expect(us('both eyes 6/6 at ten')).toBe('both eyes 20/20 at ten');
    expect(us('6/7.5-2')).toBe('20/25-2');
    expect(m('6/12 stays 6/12')).toBe('6/12 stays 6/12');
  });

  it('turns a fraction with its own equivalent in brackets into one fraction', () => {
    expect(m('the 6/12 (20/40) driving standard')).toBe('the 6/12 driving standard');
    expect(us('the 6/12 (20/40) driving standard')).toBe('the 20/40 driving standard');
    expect(m('VA 20/20 (6/6) or better')).toBe('VA 6/6 or better');
    expect(m('20/40 (6/12) · logMAR 0.30')).toBe('6/12 · logMAR 0.30');
    expect(us('20/25 (6/7.5) · improves from 20/100')).toBe('20/25 · improves from 20/100');
    expect(m('NI · 20/125 (6/38)')).toBe('NI · 6/38');
    expect(m('20/40 −1 (6/12 −1)')).toBe('6/12 −1');
    expect(us('20/40 −1 (6/12 −1)')).toBe('20/40 −1');
    expect(m('20/25 +2 (6/7.5 +2) · logMAR 0.06')).toBe('6/7.5 +2 · logMAR 0.06');
    expect(m('VA 20/40 +1.00 D')).toBe('VA 6/12 +1.00 D');
    // Two different lines are not a pair: each is converted on its own.
    expect(m('20/40 (6/6 last year)')).toBe('6/12 (6/6 last year)');
  });

  it('keeps ranges, comparisons and line language', () => {
    expect(m('near 20/160–20/200')).toBe('near 6/48–6/60');
    expect(m('VA ≤20/200 suggests')).toBe('VA ≤6/60 suggests');
    expect(m('from 20/50 to 20/20, two lines better')).toBe('from 6/15 to 6/6, two lines better');
    expect(m('20/25-20/30')).toBe('6/7.5-6/9');
  });

  it('leaves text with no acuity, and things that only look like it, alone', () => {
    for (const s of [
      'No acuity here.', '', 'BP 120/80 mmHg', 'BP 160/100', 'on 6/12/2024', 'seen 16/20 plates', 'C/D 0.6/0.6', 'Ishihara 14/14',
      '20/20 vision is a phrase? 20/21 is not a line', '6/13 is not a line', 'page 20/', '1.20/40', 'x20/40',
    ]) {
      const expected = s.replace('20/20 vision', '6/6 vision');
      expect(m(s)).toBe(expected);
    }
    expect(us('BP 120/80 mmHg, 6/12/2024')).toBe('BP 120/80 mmHg, 6/12/2024');
  });

  it('leaves CF, HM, LP and NLP alone but converts a distance attached to them', () => {
    expect(m('CF at 3 ft')).toBe('CF at 1 m');
    expect(m('counts fingers at 2 feet')).toBe('counts fingers at 60 cm');
    expect(m('HM, LP, NLP')).toBe('HM, LP, NLP');
    expect(m('held at 1 m (3 ft)')).toBe('held at 1 m');
    expect(us('held at 1 m (3 ft)')).toBe('held at 3 ft');
    expect(m('read at 16 inches')).toBe('read at 40 cm');
    expect(m('a 20 ft lane')).toBe('a 6 m lane');
    expect(us('CF at 1 m')).toBe('CF at 1 m');
  });

  it('works inside Hebrew text, keeping its left-to-right isolates', () => {
    const he = isolateLtrRuns('החריר מעלה את שתי העיניים מ-20/50 ל-20/20: הטשטוש אופטי.');
    const out = m(he);
    expect(out).toBe(isolateLtrRuns('החריר מעלה את שתי העיניים מ-6/15 ל-6/6: הטשטוש אופטי.'));
    expect(out).toContain('⁦6/15⁩');
    const pair = isolateLtrRuns('בלי תיקון היא מתחת לסף 6/12 (20/40) לנהיגה');
    expect(m(pair)).toBe('בלי תיקון היא מתחת לסף ⁦6/12⁩ לנהיגה');
    expect(us(pair)).toBe('בלי תיקון היא מתחת לסף ⁦20/40⁩ לנהיגה');
    expect(us('כלום. 6/6 בכל בדיקה רפואית.')).toBe('כלום. 20/20 בכל בדיקה רפואית.');
  });

  it('finds acuity-like fractions with no equivalent', () => {
    expect(unknownAcuities('20/40 and 20/90 and 6/13 and 120/80')).toEqual(['20/90', '6/13']);
    expect(isSnellenFraction('20/25-2')).toBe(true);
    expect(isSnellenFraction('⁦6/12⁩')).toBe(true);
    expect(isSnellenFraction('20/21')).toBe(false);
  });
});

describe('units: content items', () => {
  const kase: ClinicalCase = {
    id: 'u', difficulty: 1, tags: [], chiefComplaint: 'I was 20/20 last year',
    patient: { name: 'T', age: 40, sex: 'F', avatar: { skin: 2, hair: 'bob', hairColor: '#999', irisColor: '#553', outfit: '#345' } },
    history: [{ id: 'h', category: 'symptoms', q: 'Last check?', a: 'Both eyes 6/6.', relevance: 'key' }],
    findings: buildFindings(40), essentialTests: [], helpfulTests: [], diagnosis: 'myopia', differentials: [], urgency: 'routine',
    management: 'Pinhole lifts 20/80 to 20/25-1.', teachingPoints: ['CF at 3 ft is off the chart.'], redFlags: ['VA ≤20/200'],
  };
  const dx: Diagnosis = {
    id: 'myopia', name: 'Myopia', category: 'refractive', summary: 'Blur, 20/40 typical', keyFindings: ['VA 20/20 (6/6) with correction'],
    typicalUrgency: 'routine', pearls: ['20/200 is not blindness'], rarity: 'common',
  };

  it('converts every text field and nothing else', () => {
    const k = caseInUnits(kase, 'metric');
    expect(k.chiefComplaint).toBe('I was 6/6 last year');
    expect(k.history[0]!.a).toBe('Both eyes 6/6.');
    expect(k.management).toBe('Pinhole lifts 6/24 to 6/7.5-1.');
    expect(k.teachingPoints).toEqual(['CF at 1 m is off the chart.']);
    expect(k.redFlags).toEqual(['VA ≤6/60']);
    expect(k.findings).toBe(kase.findings);
    expect(k.id).toBe(kase.id);
    expect(caseInUnits(kase, 'us').history[0]!.a).toBe('Both eyes 20/20.');
    expect(caseInUnits(kase, 'metric')).toBe(k); // cached
    const d = diagnosisInUnits(dx, 'metric');
    expect(d.summary).toBe('Blur, 6/12 typical');
    expect(d.keyFindings).toEqual(['VA 6/6 with correction']);
    expect(diagnosisInUnits(dx, 'us').keyFindings).toEqual(['VA 20/20 with correction']);
  });
});

describe('units: the setting', () => {
  it('defaults to metric for a new player', () => {
    expect(DEFAULT_UNITS).toBe('metric');
    expect(DEFAULT_SETTINGS.units).toBe('metric');
    expect(createServices().settings.get().units).toBe('metric');
  });

  it('reads anything unknown as the default', () => {
    expect(unitsOf({ units: 'us' })).toBe('us');
    expect(unitsOf({ units: 'imperial' })).toBe('metric');
    expect(unitsOf(undefined)).toBe('metric');
  });

  it('migrates every v1 save (metricVA true or false) to metric and keeps the other settings', () => {
    for (const metricVA of [false, true]) {
      const storage = memoryStorage();
      storage.setItem('lumen:settings', JSON.stringify({ v: 1, data: { ...DEFAULT_SETTINGS, units: undefined, metricVA, playerName: 'Noa', musicVolume: 0.2 } }));
      const s = createServices({ storage }).settings.get();
      expect(s.units).toBe('metric');
      expect(s.playerName).toBe('Noa');
      expect(s.musicVolume).toBe(0.2);
      expect('metricVA' in s).toBe(false);
    }
    expect(migrateSettings(null, 1)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings({ musicVolume: 'loud', units: 'us' }, 1)).toMatchObject({ musicVolume: DEFAULT_SETTINGS.musicVolume, units: 'us' });
  });

  it('persists the choice across a reload', () => {
    const storage = memoryStorage();
    const a = createServices({ storage });
    a.settings.update((s) => ({ ...s, units: 'us' }));
    a.save.flush();
    expect(JSON.parse(storage.getItem('lumen:settings')!).v).toBe(SETTINGS_VERSION);
    expect(createServices({ storage }).settings.get().units).toBe('us');
    const b = createSaveService(storage, 0);
    expect(b.slot('settings', DEFAULT_SETTINGS, { version: SETTINGS_VERSION, migrate: migrateSettings }).get().units).toBe('us');
  });
});
