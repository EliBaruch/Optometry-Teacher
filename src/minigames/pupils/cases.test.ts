/**
 * Localising pupil signs over the real case registry: each must chart only for the diagnosis it
 * localises. Dilation lag = Horner (sympathetic); tonic reaction / light-near dissociation = Adie
 * (or another tonic pupil); a dilated, poorly reactive pupil with ptosis = CN III. Content is loaded
 * with import.meta.glob so the mini-game never depends on it.
 */
import { describe, expect, it } from 'vitest';
import { type ClinicalCase } from '@core';
import { report } from './report';

const caseMods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>(['../../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true });
const CASES = Object.entries(caseMods)
  .filter(([f]) => !f.includes('.test.'))
  .flatMap(([, m]) => (Array.isArray(m.default) ? m.default : [m.default]));

const rows = (k: ClinicalCase) => report(k.findings, k.patient);

describe.skipIf(CASES.length === 0)('localising pupil signs on the real cases', () => {
  it('only Horner charts a dilation lag', () => {
    const lag = CASES.filter((k) => rows(k).some((r) => r.label === 'Dilation lag')).map((k) => `${k.id} (${k.diagnosis})`);
    for (const x of lag) expect(x).toMatch(/\(horner-syndrome\)$/);
    const horner = CASES.filter((k) => k.diagnosis === 'horner-syndrome');
    for (const k of horner) expect(rows(k).some((r) => r.label === 'Dilation lag')).toBe(true);
  });
  it('the microbial keratitis eye is small but has no dilation lag', () => {
    const k = CASES.find((c) => c.diagnosis === 'microbial-keratitis');
    if (!k) return;
    const r = rows(k);
    expect(r.find((x) => x.label === 'Anisocoria')!.value).toContain('greater in the dark');
    expect(r.some((x) => x.label === 'Dilation lag')).toBe(false);
  });
  it('only Adie charts a tonic reaction or light-near dissociation', () => {
    const tonic = CASES.filter((k) => rows(k).some((r) => r.value.startsWith('Tonic') || r.value.startsWith('Light-near dissociation')));
    for (const k of tonic) expect(`${k.id} ${k.diagnosis}`).toMatch(/adie-pupil$/);
  });
  it('a fixed dilated pupil with ptosis is charted only for CN III', () => {
    const cn3Like = CASES.filter((k) => {
      const r = rows(k);
      return r.some((x) => x.label === 'Light reaction' && x.value.startsWith('Fixed') && r.some((y) => y.label === 'Lid position' && y.eye === x.eye));
    });
    for (const k of cn3Like) expect(`${k.id} ${k.diagnosis}`).toMatch(/cn3-palsy$/);
  });
});
