/** The steps of the cover test: five per distance, in the order the player does them. Pure: the shell reads these on every render. */
import { isolateLtrRuns, pickStrings, type Locale } from '@core';
import type { GuideStepInput } from '@ui-kit';
import type { Dir, Kind, Target } from './model';
import type { Call } from './scoring';
import { S } from './strings';

/** What the player has chosen so far for one distance (not yet locked). */
export interface Draft { kind: Kind | null; dir: Dir | null; eye: 'OD' | 'OS' | 'alternating' | null }
export const EMPTY_DRAFT: Draft = { kind: null, dir: null, eye: null };

/** What the poll of the simulator tells the guidance about one distance. */
export interface TgSnap { uOD: boolean; uOS: boolean; both: boolean; alt: number; neut: boolean }
export const NO_SNAP: TgSnap = { uOD: false, uOS: false, both: false, alt: 0, neut: false };

export const draftComplete = (d: Draft): boolean =>
  d.kind !== null && (d.kind === 'ortho' || d.dir !== null) && ((d.kind !== 'tropia' && d.kind !== 'intermittent') || d.eye !== null);

export interface DistanceState {
  snap: TgSnap;
  draft: Draft;
  call: Call | null;
  /** The patient is on this distance's target right now. */
  onInstrument: boolean;
}

/**
 * The steps for one distance. Cover/uncover, alternate, name, [prism], lock. The prism step is left out when
 * the player has said there is no movement: there is then nothing to neutralise, and the list stays completable.
 */
export function stepsFor(tg: Target, s: DistanceState, locale: Locale, summary: (c: Call) => string): GuideStepInput[] {
  const t = pickStrings(S, locale);
  const fix = (x: string) => (locale === 'he' ? isolateLtrRuns(x) : x);
  const w = t.tgWord[tg];
  // the patient is on the other distance's target: the one thing to do is to switch
  const away = s.onInstrument ? null : t.detailSwitch[tg];
  const cover = s.snap.uOD && !s.snap.uOS ? t.detailCoverNext('OD', 'OS') : s.snap.uOS && !s.snap.uOD ? t.detailCoverNext('OS', 'OD') : t.detailCover;
  return [
    { id: `${tg}:cover`, label: t.stepCover(w), detail: fix(away ?? cover), done: s.snap.both },
    { id: `${tg}:alt`, label: t.stepAlt(w), detail: away ?? t.detailAlt, done: s.snap.alt >= 2 },
    { id: `${tg}:name`, label: t.stepName(w), detail: away ?? t.detailName, done: draftComplete(s.draft) || !!s.call },
    ...(s.draft.kind === 'ortho' ? [] : [{ id: `${tg}:prism`, label: t.stepPrism(w), detail: away ?? t.detailPrism, done: s.snap.neut }]),
    { id: `${tg}:lock`, label: t.stepLock(w), detail: away ?? t.detailLock, done: !!s.call, value: s.call ? summary(s.call) : undefined },
  ];
}
