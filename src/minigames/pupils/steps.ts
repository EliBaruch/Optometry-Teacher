/** The five steps of the pupil exam, in the order the player does them. Pure: the shell reads these on every render. */
import { EYES, isolateLtrRuns, pickStrings, type Eye, type Locale } from '@core';
import type { GuideStepInput } from '@ui-kit';
import type { Room } from './model';
import { DWELL_FULL_S, goodSwings, NEAR_MIN_S, SWINGS_NEEDED, type Call, type Measures, type Swing } from './scoring';
import { S } from './strings';

/** What the step list reads from the game, nothing else. */
export interface StepState {
  room: Room;
  near: boolean;
  /** The eye the penlight is on right now, and for how long it has stayed there (s). */
  lit: Eye | null;
  dwell: number;
  /** Seconds the near target has been held in the dim room. */
  nearS: number;
  measures: Measures;
  swings: Swing[];
  call: Call;
}

export const callDone = (c: Call): boolean => c.side === 'none' || ((c.side === 'OD' || c.side === 'OS') && c.grade !== null);

export function buildSteps(s: StepState, locale: Locale = 'en'): GuideStepInput[] {
  const t = pickStrings(S, locale);
  const fix = (x: string) => (locale === 'he' ? isolateLtrRuns(x) : x);
  const missing = (c: 'light' | 'dark'): Eye | null => EYES.find((e) => !s.measures[c][e]) ?? null;
  const nLight = EYES.filter((e) => s.measures.light[e]).length;
  const nDark = EYES.filter((e) => s.measures.dark[e]).length;
  const good = Math.min(goodSwings(s.swings), SWINGS_NEEDED);
  const sizes = (c: 'light' | 'dark') => EYES.filter((e) => s.measures[c][e]).map((e) => `${e} ${s.measures[c][e]!.mm.toFixed(1)}`).join(' · ');

  const light = nLight === 0 && s.room !== 'bright' ? t.detailLightRoom : nLight === 1 ? t.detailLightNext(missing('light')!) : t.detailLight;
  const dark = s.room !== 'dim' ? t.detailDarkRoom : nDark === 1 ? t.detailDarkNext(missing('dark')!) : t.detailDark;
  const other = (e: Eye): Eye => (e === 'OD' ? 'OS' : 'OD');
  const swing = s.room !== 'dim' ? t.detailSwingRoom
    : s.near ? t.detailSwingNear
      // while the light is on an eye the line says whether to keep holding or to swing: the player hears "hold longer" while holding
      : s.lit ? (s.dwell >= DWELL_FULL_S ? t.detailSwingGo(other(s.lit)) : t.detailSwingHold(s.lit))
        : t.detailSwing;
  const near = s.room !== 'dim' ? t.detailNearRoom : s.near ? t.detailNearHold : t.detailNear;
  const callGrade = (s.call.side === 'OD' || s.call.side === 'OS') && s.call.grade === null;

  return [
    { id: 'light', label: t.stepLight, detail: fix(light), done: nLight >= 2, value: nLight ? sizes('light') : undefined },
    { id: 'dark', label: t.stepDark, detail: fix(dark), done: nDark >= 2, value: nDark ? sizes('dark') : undefined },
    { id: 'swing', label: t.stepSwing, detail: fix(swing), done: good >= SWINGS_NEEDED, value: good ? `${good}/${SWINGS_NEEDED}` : undefined },
    { id: 'near', label: t.stepNear, detail: fix(near), done: s.nearS >= NEAR_MIN_S },
    {
      id: 'call', label: t.stepCall, detail: fix(callGrade ? t.detailCallGrade : t.detailCall), done: callDone(s.call),
      value: callDone(s.call) ? (s.call.side === 'none' ? t.callNone : `${s.call.side} ${s.call.grade}+`) : undefined,
    },
  ];
}
