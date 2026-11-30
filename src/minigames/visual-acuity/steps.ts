/** How-to copy (per test) and the key that remembers it was seen. */
import { pickStrings, type Locale } from '@core';
import type { TutorialStep } from './Overlays';
import { S } from './strings';

export type Variant = 'acuity' | 'pinhole';

/** Storage key of the how-to (`useHowTo`): the same key as before, so a player who has seen it is not shown it again. */
export const tutorialKey = (v: Variant) => `lumen:${v === 'acuity' ? 'visual-acuity' : 'pinhole'}:tutorial-seen`;

const ICONS: Record<Variant, TutorialStep['icon'][]> = {
  acuity: ['eye', 'chart', 'target'],
  pinhole: ['pinhole', 'chart', 'check'],
};

/**
 * How-to steps for the edition: icons are shared, copy comes from the string table.
 * `limit` is the "pinhole not needed" line in the player's notation (6/7.5 or 20/25).
 */
export function stepsFor(v: Variant, locale: Locale = 'en', limit = '20/25'): TutorialStep[] {
  return pickStrings(S, locale).steps(limit)[v].map((s, i) => ({ icon: ICONS[v][i]!, title: s.title, body: s.body }));
}
