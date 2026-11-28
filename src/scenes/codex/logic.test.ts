import { describe, expect, it } from 'vitest';
import type { ClinicalCase, Diagnosis } from '@core';
import {
  casesFor, codexStars, confusedWith, discoveryProgress, groupDiagnoses, masteryTier, matchesQuery, neighbour, referenceLabel, safeUrl, silhouette, toRoman,
} from './logic';

const dx = (id: string, name: string, category: Diagnosis['category'], extra: Partial<Diagnosis> = {}): Diagnosis => ({
  id, name, category, summary: '', keyFindings: [], typicalUrgency: 'routine', pearls: [], rarity: 'common', ...extra,
});
const kase = (id: string, diagnosis: string, differentials: string[]) => ({ id, diagnosis, differentials }) as unknown as ClinicalCase;

const LIST = [
  dx('wet-amd', 'Wet AMD', 'retina', { aka: ['Neovascular AMD'] }),
  dx('crao', 'Central Retinal Artery Occlusion', 'retina', { keyFindings: ['Cherry-red spot'] }),
  dx('myopia', 'Myopia', 'refractive'),
  dx('cn3-palsy', 'Third Nerve Palsy', 'neuro'),
];

describe('codex logic', () => {
  it('groups in canonical category order, sorted by name', () => {
    const g = groupDiagnoses(LIST);
    expect(g.map((x) => x.category)).toEqual(['refractive', 'retina', 'neuro']);
    expect(g[1]!.items.map((d) => d.id)).toEqual(['crao', 'wet-amd']);
  });

  it('filters by category and query (aliases, findings, accents)', () => {
    expect(groupDiagnoses(LIST, { category: 'neuro' })).toHaveLength(1);
    expect(matchesQuery(LIST[0]!, 'neovascular')).toBe(true);
    expect(matchesQuery(LIST[1]!, 'cherry red')).toBe(true);
    expect(matchesQuery(LIST[1]!, 'chérry')).toBe(true);
    expect(matchesQuery(LIST[2]!, 'glaucoma')).toBe(false);
    expect(groupDiagnoses(LIST, { query: 'zzz' })).toEqual([]);
  });

  it('labels and sanitises references', () => {
    expect(referenceLabel('https://eyewiki.aao.org/X')).toBe('EyeWiki');
    expect(referenceLabel('https://www.ncbi.nlm.nih.gov/books/NBK1/')).toBe('StatPearls');
    expect(referenceLabel('https://www.example.org/a')).toBe('example.org');
    expect(referenceLabel('not a url')).toBe('Reference');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('https://eyewiki.aao.org/X')).toBe('https://eyewiki.aao.org/X');
    expect(safeUrl(undefined)).toBeNull();
  });

  it('finds cases and confusions', () => {
    const cases = [kase('a', 'crao', ['crvo', 'giant-cell-arteritis']), kase('b', 'crvo', ['crao', 'brvo']), kase('c', 'crao', ['crvo'])];
    expect(casesFor(cases, 'crao').map((c) => c.id)).toEqual(['a', 'c']);
    expect(confusedWith(cases, 'crao')).toEqual(['crvo', 'giant-cell-arteritis']);
  });

  it('tiers mastery, silhouettes and neighbours', () => {
    expect(masteryTier(0.9, false)).toBe('Unstudied');
    expect(masteryTier(0.1, true)).toBe('Novice');
    expect(masteryTier(0.85, true)).toBe('Mastered');
    expect(silhouette('Central Retinal  Artery')).toEqual([7, 7, 6]);
    expect(neighbour(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(neighbour(['a', 'b', 'c'], 'a', -1)).toBe('c');
    expect(neighbour(['a'], 'a', 1)).toBeNull();
  });

  it('numbers folios in roman numerals', () => {
    expect([1, 4, 9, 14, 40, 57, 1999].map(toRoman)).toEqual(['I', 'IV', 'IX', 'XIV', 'XL', 'LVII', 'MCMXCIX']);
    expect(toRoman(0)).toBe('');
    expect(toRoman(Number.NaN)).toBe('');
  });

  it('counts "discovered" over diagnoses that have a patient only', () => {
    const playable = new Set(['wet-amd', 'myopia']);
    const seen = (id: string) => id === 'wet-amd' || id === 'crao'; // crao: a card left over for a diagnosis with no case
    expect(discoveryProgress(LIST, playable, seen)).toEqual({ discovered: 1, total: 2 });
    expect(discoveryProgress(LIST.filter((d) => d.category === 'retina'), playable, seen)).toEqual({ discovered: 1, total: 1 });
    expect(discoveryProgress(LIST, new Set(), seen)).toEqual({ discovered: 0, total: 0 });
    // Everything with a patient met: the bar can actually fill.
    expect(discoveryProgress(LIST, playable, () => true)).toEqual({ discovered: 2, total: 2 });
  });

  it('shows the same star thresholds as the Career map (0.35 and 0.8), not its own', () => {
    expect([0, 0.1, 0.3, 0.34, 0.35, 0.5, 0.6, 0.79, 0.8, 1].map((m) => codexStars(m, true))).toEqual([0, 1, 1, 1, 2, 2, 2, 2, 3, 3]);
    expect(codexStars(0.9, false)).toBe(0); // never met: no stars
  });
});
