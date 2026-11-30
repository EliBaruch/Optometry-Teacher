/**
 * Tonometry guidance: the step list, from game state. Pure (no DOM), so the order, the hand-over
 * between eyes and the Record gate can be tested directly. Recipe: docs/DESIGN_SYSTEM.md,
 * "Mini-game guidance".
 */
import { EYES, type Eye } from '@core';
import { buildGuide, type Guide, type GuideStepInput } from '@ui-kit';
import { CENTRE_TOL, dyeState, ICARE_SHOTS, type IcareShot, type Method } from './optics';
import type { EyeMeasure } from './scoring';
import type { S } from './strings';

type Str = (typeof S)['en'];

export interface TonGuideInput {
  method: Method;
  phase: 'prep' | 'measure' | 'review';
  /** The eye on the instrument. */
  eye: Eye;
  numbed: boolean;
  /** Fluorescein in the tear film now, 0..1. */
  dye: number;
  measures: Partial<Record<Eye, EyeMeasure>>;
  /** The mires (Goldmann) or the cornea (iCare) have been brought into the target at least once, per eye. */
  centred: Record<Eye, boolean>;
  /** Live: distance of the ring from the target centre (the eye on the instrument). */
  centreErr: number;
  shots: Record<Eye, IcareShot[]>;
  /** Practice: the pressure question is part of the test. */
  quiz: boolean;
  quizAnswered: boolean;
  t: Str;
  /** Keeps Latin runs (OD, mmHg) in order inside Hebrew text. */
  fix: (s: string) => string;
}

/**
 * Ids: Goldmann `numb`, `dye` (both eyes together), then `${eye}:centre`, `${eye}:lock`;
 * iCare `${eye}:centre`, `${eye}:shots`; practice `quiz`.
 */
export function tonSteps(p: TonGuideInput): GuideStepInput[] {
  const { t } = p;
  const goldmann = p.method === 'goldmann';
  const centredNow = p.centreErr <= CENTRE_TOL;
  const value = (e: Eye) => (p.measures[e] ? `${p.measures[e]!.reading} mmHg` : undefined);
  const perEye = (e: Eye): GuideStepInput[] => {
    const here = e === p.eye && p.phase === 'measure';
    const done = !!p.measures[e];
    if (goldmann) {
      const ds = dyeState(p.dye);
      return [
        { id: `${e}:centre`, eye: e, label: t.stepCentre, detail: t.detailCentre, done: done || p.centred[e] },
        {
          id: `${e}:lock`, eye: e, label: t.stepLock, done, value: value(e),
          detail: here && !centredNow ? t.detailRecentre : here && ds === 'thick' ? t.detailThick : here && ds === 'thin' ? t.detailThin : t.detailTurn(e),
        },
      ];
    }
    const accepted = p.shots[e].filter((s) => s.accepted).length;
    return [
      { id: `${e}:centre`, eye: e, label: t.stepIcareCentre, detail: t.detailIcareCentre, done: done || p.centred[e] },
      { id: `${e}:shots`, eye: e, label: t.stepShots, done, value: value(e), detail: here && !centredNow ? t.detailShotsOff : t.detailShots(Math.min(accepted, ICARE_SHOTS)) },
    ];
  };
  const steps: GuideStepInput[] = [
    ...(goldmann ? [
      { id: 'numb', eye: 'OU' as const, label: t.stepNumb, detail: t.detailNumb, done: p.numbed },
      {
        id: 'dye', eye: 'OU' as const, label: t.stepDye, detail: t.detailDye, done: p.phase !== 'prep' && p.numbed,
        value: p.phase !== 'prep' && p.numbed ? t.dyeWord[dyeState(p.dye)] : undefined,
      },
    ] : []),
    ...EYES.flatMap(perEye),
    ...(p.quiz ? [{ id: 'quiz', label: t.stepQuiz, detail: t.detailQuiz, done: p.quizAnswered }] : []),
  ];
  return steps.map((s) => ({ ...s, label: p.fix(s.label), detail: s.detail && p.fix(s.detail), value: s.value && p.fix(s.value) }));
}

export function tonGuide(p: TonGuideInput): Guide {
  return afterTheEyes(buildGuide({ steps: tonSteps(p), eye: p.eye }), 'quiz', p.eye);
}

/**
 * A whole-test step that belongs after the per-eye work (practice: the pressure question).
 * `buildGuide` offers any step without an eye as soon as the eye on the instrument is finished;
 * this one waits until no eye has open steps, so measuring OD hands over to OS first.
 */
export function afterTheEyes(guide: Guide, id: string, eye: Eye): Guide {
  if (guide.current?.id !== id) return guide;
  const other = guide.missing.find((s) => (s.eye === 'OD' || s.eye === 'OS') && s.eye !== eye);
  if (!other) return guide;
  return {
    ...guide,
    current: null,
    arrived: false,
    handover: other.eye as Eye,
    steps: guide.steps.map((s) => (s.id === id ? { ...s, status: 'todo' as const } : s)),
  };
}
