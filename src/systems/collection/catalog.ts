/**
 * Gallery catalogue: which cards exist (one per diagnosis that has a patient), their
 * order/numbering, and per-category "sets" (the Gallery's wings).
 */
import { diagnosesWithCases, type ClinicalCase, type Diagnosis, type DiagnosisCategory } from '@core';
import type { CollectionState } from './model';

export const CATEGORY_ORDER: readonly DiagnosisCategory[] = [
  'refractive', 'binocular', 'anterior', 'cornea', 'glaucoma', 'lens', 'retina', 'neuro', 'systemic', 'normal',
];

export interface WingInfo {
  /** Short label for chips. */
  label: string;
  /** Gallery wing name for set titles. */
  wing: string;
  /** Jewel accent used for the card's category pill & palette. */
  color: string;
}

export const WINGS: Record<DiagnosisCategory, WingInfo> = {
  refractive: { label: 'Refractive', wing: 'Hall of Lenses', color: '#38bdf8' },
  binocular: { label: 'Binocular', wing: 'Binocular Gallery', color: '#a25ddc' },
  anterior: { label: 'Anterior Segment', wing: 'Anterior Arcade', color: '#ff6ec7' },
  cornea: { label: 'Cornea', wing: 'Corneal Rotunda', color: '#2dd4bf' },
  glaucoma: { label: 'Glaucoma', wing: 'Pressure Chamber', color: '#00c875' },
  lens: { label: 'Lens', wing: 'Crystal Room', color: '#ffcb00' },
  retina: { label: 'Retina', wing: 'Retina Nave', color: '#ff5a6e' },
  neuro: { label: 'Neuro-ophthalmic', wing: 'Neuro Suite', color: '#c084fc' },
  systemic: { label: 'Systemic', wing: 'Systemic Study', color: '#fb923c' },
  normal: { label: 'Healthy Eyes', wing: 'Healthy Eye Alcove', color: '#ffcb00' },
};

export function wingOf(category: DiagnosisCategory | undefined): WingInfo {
  return (category && WINGS[category]) || { label: 'Clinic', wing: 'Main Hall', color: '#ff6ec7' };
}

/** All diagnoses in Gallery order: by category, then by name. */
export function orderedDiagnoses(all: readonly Diagnosis[]): Diagnosis[] {
  const idx = (c: DiagnosisCategory) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  return [...all].sort((a, b) => idx(a.category) - idx(b.category) || a.name.localeCompare(b.name));
}

/**
 * The cards that can actually be collected, in Gallery order: one per diagnosis that is the
 * answer of at least one registered case. A card only ever comes from a patient, so a diagnosis
 * with no case yet is left out of every total, set and milestone (it joins when its case does)
 * instead of leaving a wing, "Curator" or the "x / y" ring impossible to finish.
 */
export function collectibleDiagnoses(all: readonly Diagnosis[], cases: readonly Pick<ClinicalCase, 'diagnosis'>[]): Diagnosis[] {
  return orderedDiagnoses(diagnosesWithCases(all, cases));
}

/** 1-based card number for a diagnosis (0 if not in the catalogue). */
export function cardNumber(ordered: readonly Diagnosis[], dx: string): number {
  return ordered.findIndex((d) => d.id === dx) + 1;
}

export interface SetProgress {
  category: DiagnosisCategory;
  info: WingInfo;
  owned: number;
  total: number;
  complete: boolean;
}

export function setProgress(state: CollectionState, all: readonly Diagnosis[]): SetProgress[] {
  const out: SetProgress[] = [];
  for (const category of CATEGORY_ORDER) {
    const members = all.filter((d) => d.category === category);
    if (!members.length) continue;
    const owned = members.filter((d) => !!state.cards[d.id]).length;
    out.push({ category, info: WINGS[category], owned, total: members.length, complete: owned === members.length });
  }
  return out;
}

/** Categories that are complete now but were not yet rewarded. */
export function newlyCompletedSets(state: CollectionState, all: readonly Diagnosis[]): SetProgress[] {
  return setProgress(state, all).filter((s) => s.complete && !state.completedSets.includes(s.category));
}

/** Readable date for card faces, e.g. "24 Nov 2026". */
export function formatCardDate(ms: number, months: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}
