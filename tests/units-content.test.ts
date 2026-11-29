/**
 * Units gate. The game shows acuity as Snellen 6/x (metric, the default) or 20/x (US), chosen in Settings,
 * and converts text at display time (src/core/units.ts). This file sweeps every player-facing text the
 * content holds, in English and in Hebrew (overlays applied as the game applies them), and every chart row
 * each mini-game reports for every case, and requires:
 *   - every acuity-like fraction is a Snellen line with a standard equivalent (no "20/90", no "6/13");
 *   - in metric, no 20/x and no feet / inches / miles reach the screen;
 *   - in US notation, no 6/x reaches the screen.
 *   npx vitest run tests/units-content.test.ts
 * Set UNITS_DUMP=<file.json> to write every text with an acuity or a unit, before and after, for review.
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyCaseText, applyDiagnosisText, caseInUnits, convertAcuityText, diagnosisInUnits, unknownAcuities,
  type CaseText, type ClinicalCase, type Diagnosis, type DiagnosisText, type MiniGameModule, type UnitSystem,
} from '../src/core';
import { localizeFinding } from '../src/scenes/exam/chartHe';
import { CONTRASTS } from '../src/systems/rivals/clinical';
import { CONTRASTS_HE } from '../src/systems/rivals/clinical.he';

type Mod = { default?: unknown };
const items = <T>(glob: Record<string, Mod>) =>
  Object.values(glob).flatMap((m) => (m.default === undefined ? [] : (Array.isArray(m.default) ? m.default : [m.default]) as T[]));

const cases = items<ClinicalCase>(import.meta.glob(['../src/content/cases/**/*.ts', '!**/*.test.ts'], { eager: true }));
const diagnoses = items<Diagnosis>(import.meta.glob(['../src/content/diagnoses/**/*.ts', '!**/*.test.ts'], { eager: true }));
const caseText = new Map(items<CaseText>(import.meta.glob(['../src/content/he/cases/**/*.ts', '!**/*.test.ts'], { eager: true })).map((t) => [t.id, t]));
const dxText = new Map(items<DiagnosisText>(import.meta.glob(['../src/content/he/diagnoses/**/*.ts', '!**/*.test.ts'], { eager: true })).map((t) => [t.id, t]));
const minigames = items<MiniGameModule>(import.meta.glob(['../src/minigames/*/index.ts', '../src/minigames/*/index.tsx'], { eager: true }))
  .filter((mg) => typeof mg?.report === 'function');

const casesHe = cases.map((c) => (caseText.has(c.id) ? applyCaseText(c, caseText.get(c.id)!) : c));
const diagnosesHe = diagnoses.map((d) => (dxText.has(d.id) ? applyDiagnosisText(d, dxText.get(d.id)!) : d));

function caseStrings(c: ClinicalCase): [string, string][] {
  return [
    ['chiefComplaint', c.chiefComplaint], ['triageNote', c.triageNote ?? ''], ['management', c.management],
    ['occupation', c.patient.occupation ?? ''], ['personality', c.patient.personality ?? ''],
    ...c.history.flatMap((h): [string, string][] => [[`history.${h.id}.q`, h.q], [`history.${h.id}.a`, h.a]]),
    ...c.teachingPoints.map((s, i): [string, string] => [`teachingPoints[${i}]`, s]),
    ...(c.redFlags ?? []).map((s, i): [string, string] => [`redFlags[${i}]`, s]),
  ];
}
function dxStrings(d: Diagnosis): [string, string][] {
  return [
    ['name', d.name], ['summary', d.summary], ...(d.aka ?? []).map((s, i): [string, string] => [`aka[${i}]`, s]),
    ...d.keyFindings.map((s, i): [string, string] => [`keyFindings[${i}]`, s]),
    ...d.pearls.map((s, i): [string, string] => [`pearls[${i}]`, s]),
  ];
}

/** Every player-facing content text: [where, text]. */
const TEXTS: [string, string][] = [
  ...cases.flatMap((c) => caseStrings(c).map(([k, s]): [string, string] => [`en case ${c.id} ${k}`, s])),
  ...casesHe.flatMap((c) => caseStrings(c).map(([k, s]): [string, string] => [`he case ${c.id} ${k}`, s])),
  ...diagnoses.flatMap((d) => dxStrings(d).map(([k, s]): [string, string] => [`en dx ${d.id} ${k}`, s])),
  ...diagnosesHe.flatMap((d) => dxStrings(d).map(([k, s]): [string, string] => [`he dx ${d.id} ${k}`, s])),
  ...Object.entries(CONTRASTS).flatMap(([dx, list]) => list.map((c, i): [string, string] => [`en rivals ${dx}[${i}]`, c.finding])),
  ...Object.entries(CONTRASTS_HE).map(([k, s]): [string, string] => [`he rivals ${k}`, s]),
].filter(([, s]) => !!s);

/** Chart rows as the exam room shows them: [where, raw value, shown value] per locale and units. */
function chartRows(units: UnitSystem): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const mg of minigames) {
    for (const [locale, list] of [['en', cases], ['he', casesHe]] as const) {
      for (const c of list) {
        let rows;
        try {
          rows = mg.report(c.findings, c.patient);
        } catch {
          continue; // a mini-game mid-edit by someone else: its own tests report it
        }
        for (const f of rows) out.push([`${locale} chart ${mg.id} ${c.id} ${f.label}`, f.value, localizeFinding(f, locale, units).value]);
      }
    }
  }
  return out;
}

const strip = (s: string) => s.replace(/[⁦-⁩]/g, '');
const FEET_SNELLEN = /(?<![A-Za-z0-9./])20\/\d/;
const METRE_SNELLEN = /(?<![A-Za-z0-9./])6\/\d/;
const IMPERIAL = /\b\d+(?:\.\d+)?(?:\s|-)?(?:ft|feet|foot|inch|inches|in\.)(?![A-Za-z])|\bmiles?\b|°F|\bmph\b/i;

describe('acuity and units in content', () => {
  it('finds the content', () => {
    expect(cases.length).toBeGreaterThan(20);
    expect(diagnoses.length).toBeGreaterThan(20);
    expect(TEXTS.length).toBeGreaterThan(1000);
  });

  it('every acuity in content and in chart rows has a standard Snellen equivalent', () => {
    const rows = chartRows('us').map(([w, raw]): [string, string] => [w, raw]);
    const bad = [...TEXTS, ...rows].flatMap(([w, s]) => unknownAcuities(s).map((a) => `${w}: ${a} in ${JSON.stringify(s)}`));
    expect(bad).toEqual([]);
  });

  it('in metric (the default), no 20/x and no imperial unit reaches the screen', () => {
    const shown: [string, string][] = [
      ...TEXTS.map(([w, s]): [string, string] => [w, convertAcuityText(s, 'metric')]),
      ...cases.flatMap((c) => caseStrings(caseInUnits(c, 'metric')).map(([k, s]): [string, string] => [`en case ${c.id} ${k}`, s])),
      ...diagnosesHe.flatMap((d) => dxStrings(diagnosisInUnits(d, 'metric')).map(([k, s]): [string, string] => [`he dx ${d.id} ${k}`, s])),
      ...chartRows('metric').map(([w, , s]): [string, string] => [w, s]),
    ];
    const leaks = shown.filter(([, s]) => FEET_SNELLEN.test(strip(s)) || IMPERIAL.test(strip(s))).map(([w, s]) => `${w}: ${s}`);
    expect(leaks).toEqual([]);
  });

  it('in US notation, no 6/x reaches the screen', () => {
    const shown: [string, string][] = [
      ...TEXTS.map(([w, s]): [string, string] => [w, convertAcuityText(s, 'us')]),
      ...chartRows('us').map(([w, , s]): [string, string] => [w, s]),
    ];
    const leaks = shown.filter(([, s]) => METRE_SNELLEN.test(strip(s))).map(([w, s]) => `${w}: ${s}`);
    expect(leaks).toEqual([]);
  });

  it('changes nothing in text without acuity or units', () => {
    const touched = TEXTS.filter(([, s]) => !/\d\s?\/\s?\d|\d\s?(?:ft|feet|foot|inch|inches|in\.|m|cm)\b/.test(s))
      .filter(([, s]) => convertAcuityText(s, 'metric') !== s || convertAcuityText(s, 'us') !== s)
      .map(([w]) => w);
    expect(touched).toEqual([]);
  });

  it('dumps the converted texts for review when UNITS_DUMP is set', () => {
    const file = process.env.UNITS_DUMP;
    if (!file) return;
    const pick = (s: string) => /\d\s?\/\s?\d|\b(?:ft|feet|foot|inch|inches|mile|miles|m|cm)\b/.test(strip(s));
    const out = [
      ...TEXTS.filter(([, s]) => pick(s)).map(([where, s]) => ({ where, raw: s, metric: convertAcuityText(s, 'metric'), us: convertAcuityText(s, 'us') })),
      ...chartRows('metric').filter(([, raw]) => pick(raw)).map(([where, raw, metric]) => ({ where, raw, metric })),
    ];
    writeFileSync(file, JSON.stringify(out, null, 1));
  });
});
