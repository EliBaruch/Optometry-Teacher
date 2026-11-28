import { it } from 'vitest';
import { scoreCase, type ClinicalCase, type Diagnosis, type Grade, type MiniGameResult, type TestId } from '@core';
import { ROSTER } from './roster';
import { basePoints } from './league';
import { simulateRival } from './sim';

const caseMods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>(['../../content/cases/**/*.ts', '!**/*.test.ts'], { eager: true });
const dxMods = import.meta.glob<{ default: Diagnosis | Diagnosis[] }>(['../../content/diagnoses/**/*.ts', '!**/*.test.ts'], { eager: true });
const flat = <T,>(mods: Record<string, { default: T | T[] }>) =>
  Object.entries(mods).filter(([f]) => !f.includes('.test.')).flatMap(([, m]) => (Array.isArray(m.default) ? m.default : [m.default]));
const CASES = flat(caseMods);
const DX = new Map(flat(dxMods).map((d) => [d.id, d]));
const ctx = { diagnosisName: (id: string) => DX.get(id)?.name ?? id, diagnosis: (id: string) => DX.get(id) };
const NEW = new Set(['blepharitis', 'hordeolum', 'chalazion', 'pinguecula', 'episcleritis', 'ocular-hypertension', 'normal-tension-glaucoma', 'astigmatism', 'anisometropia', 'intermittent-exotropia', 'adie-pupil']);

it('debug', () => {
  for (const subset of ['all', 'old', 'new'] as const) {
    const cs = CASES.filter((k) => subset === 'all' || (subset === 'new') === NEW.has(k.diagnosis));
    console.log(`--- ${subset} (${cs.length})`);
    for (const rv of ROSTER) {
      const d: Record<Grade, number> = { S: 0, A: 0, B: 0, C: 0, D: 0, F: 0 };
      let sum = 0;
      const rows: string[] = [];
      for (const k of cs) {
        const r = simulateRival(rv, k, ctx);
        d[r.grade]++;
        sum += r.total;
        if (process.env.DBG_RIVAL === rv.id && subset === 'all') rows.push(`${k.id} d${k.difficulty} ${r.grade} ${r.total} t${r.timeSec} ${r.slip?.kind ?? ''}`);
      }
      console.log(rv.id, JSON.stringify(d), 'avg', Math.round(sum / cs.length));
      if (rows.length) console.log(rows.join('\n'));
    }
    let solidSum = 0, solidBP = 0, handsBP = 0, oldBP = 0;
    const rbp: Record<string, number> = {}; const beats: Record<string, number> = {};
    for (const kase of cs) {
      const testsDone: Partial<Record<TestId, MiniGameResult>> = {};
      for (const t of kase.essentialTests) testsDone[t] = { testId: t, accuracy: 0.75, timeMs: 0, findings: [] };
      const keys = kase.history.filter((h) => h.relevance === 'key').map((h) => h.id);
      const solid = scoreCase({ kase, diagnosisId: kase.diagnosis, urgency: kase.urgency, testsDone, askedQuestions: keys.slice(0, Math.ceil(keys.length / 2)), elapsedSec: 240, hintsUsed: 0 });
      solidSum += solid.total;
      solidBP += basePoints(solid);
      const solidHands = scoreCase({ kase, diagnosisId: kase.diagnosis, urgency: kase.urgency, testsDone, askedQuestions: keys.slice(0, Math.ceil(keys.length / 2)), elapsedSec: 240 + 60 * kase.essentialTests.length, stageSec: 60 * kase.essentialTests.length, hintsUsed: 0 });
      handsBP += basePoints(solidHands);
      const oldPlayer = scoreCase({ kase, diagnosisId: kase.diagnosis, urgency: kase.urgency, testsDone, askedQuestions: keys.slice(0, Math.ceil(keys.length / 2)), elapsedSec: 240 + 60 * kase.essentialTests.length, hintsUsed: 0 });
      oldBP += basePoints(oldPlayer);
      for (const rv of ROSTER) {
        const r = simulateRival(rv, kase, ctx);
        const done: Partial<Record<TestId, MiniGameResult>> = {};
        for (const t of r.tests) done[t] = { testId: t, accuracy: 0.7, timeMs: 0, findings: [] };
        const missed = kase.essentialTests.filter((t) => !r.tests.includes(t));
        const unn = r.tests.filter((t) => !kase.essentialTests.includes(t) && !kase.helpfulTests.includes(t));
        const perfect = r.diagnosisCorrect && r.urgencyCorrect && !missed.length && !unn.length && r.grade === 'S';
        const bp = Math.round(100 * r.total / r.max) + (r.diagnosisCorrect ? 20 : 0) + (r.urgencyCorrect ? 10 : 0) + (missed.length ? 0 : 10) + (perfect ? 20 : 0);
        rbp[rv.id] = (rbp[rv.id] ?? 0) + bp;
        if (r.total > solidHands.total) beats[rv.id] = (beats[rv.id] ?? 0) + 1;
      }
    }
    console.log('solid avg', Math.round(solidSum / cs.length), 'solid basePts', (solidBP / cs.length).toFixed(1), 'hands-on basePts', (handsBP / cs.length).toFixed(1), 'hands-on if instrument time counted', (oldBP / cs.length).toFixed(1));
    for (const rv of ROSTER) console.log(' ', rv.id, 'basePts/case', ((rbp[rv.id] ?? 0) / cs.length).toFixed(1), 'beats hands-on on', beats[rv.id] ?? 0, 'target', rv.weeklyTarget);
  }
});
