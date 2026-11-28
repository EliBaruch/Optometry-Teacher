import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { type ClinicalCase } from '@core';
import { report } from './report';
const caseMods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>(['../../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true });
const CASES = Object.values(caseMods).flatMap((m) => (Array.isArray(m.default) ? m.default : [m.default]));
it('dump', () => {
  const rows: string[] = [];
  for (const k of CASES) {
    const p = k.findings.pupils;
    const ab = report(k.findings, k.patient).filter((r) => r.flag !== 'normal').map((r) => `${r.label}[${r.eye}]=${r.value}(${r.flag})`);
    rows.push([k.id, k.diagnosis, `L ${p.sizeLightMm.OD}/${p.sizeLightMm.OS} D ${p.sizeDarkMm.OD}/${p.sizeDarkMm.OS} R ${p.reactivity.OD}/${p.reactivity.OS} near ${p.nearResponse} ptosis ${JSON.stringify(k.findings.external?.ptosis ?? [])}`, ab.join(' | ')].join('\t'));
  }
  writeFileSync(process.env.OUT!, rows.join('\n') + '\n');
});
