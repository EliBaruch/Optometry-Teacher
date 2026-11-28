/**
 * Chart flags over the real case registry: the VA sc and pinhole lines must follow the
 * age-appropriate limit of normal (20/25 from age 7, AAPOS limits below), so no adult reading
 * 20/32 or 20/40 is ever charted "Normal". Content is loaded with import.meta.glob so the
 * mini-game itself never depends on it; with no content folders these tests have nothing to check.
 */
import { describe, expect, it } from 'vitest';
import { EYES, type ClinicalCase } from '@core';
import { normalLimit } from './notation';
import { pinholeLogmar } from './optics';
import { reportAcuity, reportPinhole } from './report';

const caseMods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>(['../../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true });
const CASES = Object.entries(caseMods)
  .filter(([f]) => !f.includes('.test.'))
  .flatMap(([, m]) => (Array.isArray(m.default) ? m.default : [m.default]));
const EPS = 1e-6;

describe.skipIf(CASES.length === 0)('acuity flags on the real cases', () => {
  it('VA sc: worse than the age norm is never normal, within it is normal (bar a child\'s 2-line difference)', () => {
    const wrong: string[] = [];
    for (const k of CASES) {
      const rows = reportAcuity(k.findings, k.patient);
      EYES.forEach((eye, i) => {
        const v = k.findings.va[eye].uncorrected;
        const flag = rows[i]!.flag;
        const worse = v > normalLimit(k.patient.age) + EPS;
        if (worse && flag === 'normal') wrong.push(`${k.id} ${eye} ${rows[i]!.value} charted normal at age ${k.patient.age}`);
        if (!worse && flag !== 'normal' && k.patient.age >= 10) wrong.push(`${k.id} ${eye} ${rows[i]!.value} charted ${flag}`);
      });
    }
    expect(wrong).toEqual([]);
  });

  it('PH: the line is flagged by the pinhole acuity against the same norm', () => {
    const wrong: string[] = [];
    for (const k of CASES) {
      const rows = reportPinhole(k.findings, k.patient);
      EYES.forEach((eye, i) => {
        if (k.findings.va[eye].uncorrected <= 0.1 + EPS) return; // not needed
        const ph = pinholeLogmar(k.findings, eye);
        const expected = ph >= 1 - EPS ? 'critical' : ph > normalLimit(k.patient.age) + EPS ? 'abnormal' : 'normal';
        if (rows[i]!.flag !== expected) wrong.push(`${k.id} ${eye} ${rows[i]!.value}: ${rows[i]!.flag}, expected ${expected}`);
      });
    }
    expect(wrong).toEqual([]);
  });

  it('pins the adult eyes that the old 20/40 limit charted as normal', () => {
    const flagOf = (id: string, eye: 'OD' | 'OS', line: 'va' | 'ph') => {
      const k = CASES.find((c) => c.id === id);
      if (!k) return undefined; // case removed: nothing to pin
      return (line === 'va' ? reportAcuity : reportPinhole)(k.findings, k.patient).find((r) => r.eye === eye)!.flag;
    };
    const pins: [string, 'OD' | 'OS', 'va' | 'ph', string][] = [
      ['ant-pterygium-surf-instructor', 'OD', 'va', 'abnormal'], // 20/40 sc, age 47
      ['csc-founder', 'OS', 'va', 'abnormal'], // 20/40 sc, CSC
      ['csc-founder', 'OS', 'ph', 'abnormal'], // NI 20/32: macular, not refractive
      ['ant-uveitis-carpenter', 'OD', 'ph', 'abnormal'], // NI 20/32
      ['horner-syndrome-rollercoaster', 'OD', 'va', 'abnormal'], // 20/32 sc, pinholes to 20/20
      ['horner-syndrome-rollercoaster', 'OD', 'ph', 'normal'],
      ['ant-microbial-keratitis-dj', 'OS', 'ph', 'abnormal'], // PH 20/32: residual corneal loss
    ];
    for (const [id, eye, line, flag] of pins) {
      const got = flagOf(id, eye, line);
      if (got !== undefined) expect(`${id} ${eye} ${line} ${got}`).toBe(`${id} ${eye} ${line} ${flag}`);
    }
  });
});
