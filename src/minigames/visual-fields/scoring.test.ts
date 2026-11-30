import { describe, expect, it } from 'vitest';
import { classifyScore, coverage, IDEAL_POINTS, localisationScore, scoreExam, sectorOf, techniqueScore } from './scoring';
import type { FieldDefect } from '@core';
import { grid242 } from './model';

const ALL_DEFECTS: FieldDefect[] = [
  'full', 'constricted', 'central-scotoma', 'cecocentral-scotoma', 'enlarged-blind-spot', 'superior-arcuate', 'inferior-arcuate',
  'nasal-step', 'superior-altitudinal', 'inferior-altitudinal', 'temporal-hemianopia', 'nasal-hemianopia', 'left-hemianopia',
  'right-hemianopia', 'left-superior-quadrantanopia', 'right-superior-quadrantanopia', 'left-inferior-quadrantanopia',
  'right-inferior-quadrantanopia', 'curtain-superior', 'curtain-inferior', 'curtain-temporal', 'curtain-nasal', 'temporal-island',
];

describe('technique', () => {
  it('sectors split quadrants and central/peripheral', () => {
    expect(sectorOf({ x: 3, y: 3 })).toBe(0);
    expect(sectorOf({ x: -3, y: 3 })).toBe(1);
    expect(sectorOf({ x: -3, y: -3 })).toBe(2);
    expect(sectorOf({ x: 3, y: -3 })).toBe(3);
    expect(sectorOf({ x: 21, y: 9 })).toBe(4);
  });
  it('a complete 24-2 is never penalised, and a smart survey with full coverage scores as well', () => {
    const smart = [
      { x: 3, y: 3 }, { x: -3, y: 3 }, { x: -3, y: -3 }, { x: 3, y: -3 },
      { x: 15, y: 9 }, { x: -15, y: 9 }, { x: -15, y: -9 }, { x: 15, y: -9 },
      { x: 9, y: 9 }, { x: 21, y: 3 }, { x: 21, y: -3 }, { x: 9, y: -9 },
    ];
    const s = techniqueScore(smart, 'temporal-hemianopia', 'OD');
    expect(s.coverage).toBe(1);
    expect(s.score).toBe(1);
    for (const eye of ['OD', 'OS'] as const) {
      expect(grid242(eye)).toHaveLength(IDEAL_POINTS);
      for (const defect of ALL_DEFECTS) {
        const auto = techniqueScore(grid242(eye), defect, eye);
        expect(auto.efficiency).toBe(1);
        expect(auto.score, `${eye} ${defect}`).toBe(1);
      }
    }
  });
  it('a full 24-2 on both eyes with the right calls is perfect', () => {
    const t = techniqueScore(grid242('OD'), 'full', 'OD');
    const exam = scoreExam({ technique: { OD: t, OS: techniqueScore(grid242('OS'), 'full', 'OS') }, classify: { OD: 1, OS: 1 }, localisation: 1 });
    expect(exam.accuracy).toBe(1);
    expect(exam.perfect).toBe(true);
  });
  it('probing every 30-2 point beyond the 24-2 costs a little efficiency', () => {
    const all = [...grid242('OD'), { x: 27, y: 3 }, { x: 27, y: -3 }, { x: 3, y: 27 }, { x: -3, y: 27 }];
    expect(techniqueScore(all, 'full', 'OD').efficiency).toBeLessThan(1);
  });
  it('missing the defect entirely costs credit', () => {
    const nasalOnly = [{ x: -3, y: 3 }, { x: -3, y: -3 }, { x: -15, y: 9 }, { x: -15, y: -9 }, { x: -9, y: 3 }, { x: -9, y: -3 }];
    const t = techniqueScore(nasalOnly, 'temporal-hemianopia', 'OD');
    expect(t.hits).toBe(0);
    expect(t.score).toBeLessThan(0.25);
    expect(coverage(nasalOnly)).toBe(0.5);
  });
});

describe('nothing done (Record anyway)', () => {
  it('no points, no pattern, no site: every part scores as not done and nothing throws', () => {
    const t = techniqueScore([], 'left-hemianopia', 'OD');
    expect(t).toMatchObject({ points: 0, coverage: 0, hits: 0, score: 0 });
    expect(classifyScore(null, { family: 'hemianopia', side: 'left' })).toBe(0);
    expect(localisationScore(null, 'retro-right')).toBe(0);
    const exam = scoreExam({ technique: { OD: t, OS: techniqueScore([], 'full', 'OS') }, classify: { OD: 0, OS: 0 }, localisation: 0 });
    expect(exam).toMatchObject({ accuracy: 0, perfect: false });
  });
});

describe('classification & localisation', () => {
  it('exact, wrong side, related, unrelated', () => {
    expect(classifyScore({ family: 'arcuate', side: 'superior' }, { family: 'arcuate', side: 'superior' })).toBe(1);
    expect(classifyScore({ family: 'arcuate', side: 'inferior' }, { family: 'arcuate', side: 'superior' })).toBe(0.5);
    expect(classifyScore({ family: 'quadrantanopia', side: 'superior-left' }, { family: 'hemianopia', side: 'left' })).toBe(0.3);
    expect(classifyScore({ family: 'central' }, { family: 'hemianopia', side: 'left' })).toBe(0);
    expect(classifyScore(null, { family: 'full' })).toBe(0);
    // a family named without its side (Record anyway before choosing it) earns the family credit only
    expect(classifyScore({ family: 'hemianopia' }, { family: 'hemianopia', side: 'left' })).toBe(0.5);
  });
  it('wrong hemisphere gets partial credit', () => {
    expect(localisationScore('retro-left', 'retro-right')).toBe(0.4);
    expect(localisationScore('chiasm', 'chiasm')).toBe(1);
    expect(localisationScore('chiasm', 'prechiasmal')).toBe(0);
  });
  it('accuracy combines technique, classification and localisation', () => {
    const t = { points: 14, coverage: 1, hits: 3, efficiency: 1, score: 1 };
    const perfect = scoreExam({ technique: { OD: t, OS: t }, classify: { OD: 1, OS: 1 }, localisation: 1 });
    expect(perfect.accuracy).toBe(1);
    expect(perfect.perfect).toBe(true);
    const sloppy = scoreExam({ technique: { OD: t, OS: t }, classify: { OD: 1, OS: 0 }, localisation: 0 });
    expect(sloppy.accuracy).toBeCloseTo(0.55);
    expect(sloppy.perfect).toBe(false);
  });
});
