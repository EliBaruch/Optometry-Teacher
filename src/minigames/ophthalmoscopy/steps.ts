/**
 * Ophthalmoscopy guidance: the step list, from game state. Pure (no DOM), so the order, the
 * hand-over between eyes and the Record gate can be tested without driving the fundus by hand.
 * Recipe: docs/DESIGN_SYSTEM.md, "Mini-game guidance".
 */
import { EYES, type Eye } from '@core';
import { buildGuide, type Guide, type GuideStepInput } from '@ui-kit';
import { maculaTouched, type EyeTruth, type EyeWork } from './model';
import type { Str } from './strings';

export interface OphGuideInput {
  /** The eye on the instrument. */
  eye: Eye;
  phase: 'reflex' | 'exam' | 'review';
  lit: boolean;
  /** The grading sheet open on the eye on the instrument. */
  sheet: 'disc' | 'vessels' | 'vitreous' | null;
  work: Record<Eye, EyeWork>;
  truths: Record<Eye, EyeTruth>;
  /** The player pressed "Finish OD" / "Finish OS". */
  finished: Record<Eye, boolean>;
  /** Practice: the picture quiz is part of the test. */
  quiz: boolean;
  quizAnswered: boolean;
  t: Str;
  /** Keeps Latin runs (OD, C/D, 2.5) in order inside Hebrew text. */
  fix: (s: string) => string;
}

/** Ids: `reflex` (both eyes together), `${eye}:disc|vessels|macula|vitreous|lesions`, `quiz` (practice). */
export function ophSteps(p: OphGuideInput): GuideStepInput[] {
  const { t, fix: f } = p;
  const calls = { OD: p.work.OD.reflex, OS: p.work.OS.reflex };
  const both = EYES.every((e) => calls[e]);
  const stepsOf = (e: Eye): GuideStepInput[] => {
    const x = p.work[e];
    const truth = p.truths[e];
    const open = e === p.eye ? p.sheet : null;
    const mac = maculaTouched(truth, x);
    const { fovea, macula } = truth.map;
    const healthy = x.tags.some((tg) => tg.kind === 'macula-ok' && Math.hypot(tg.x - fovea.x, tg.y - fovea.y) <= macula.r * 1.7);
    return [
      {
        id: `${e}:disc`, eye: e, label: t.stepDisc, done: !!x.disc, value: x.disc ? `C/D ${x.disc.cdr.toFixed(2)}` : undefined,
        detail: p.phase === 'reflex' ? t.detailDiscFirst : open === 'disc' ? t.detailDiscSheet : t.detailDisc,
      },
      {
        id: `${e}:vessels`, eye: e, label: t.stepVessels, done: !!x.vessels, value: x.vessels ? `A:V ${t.bucket[x.vessels.bucket].split(' ')[0]}` : undefined,
        detail: open === 'vessels' ? t.detailVesselsSheet : t.detailVessels,
      },
      { id: `${e}:macula`, eye: e, label: t.stepMacula, detail: t.detailMacula, done: mac, value: mac ? (healthy ? t.valueMaculaHealthy : t.valueMaculaTagged) : undefined },
      // Scored, but an unset vitreous counts as clear, so it is never asked for by the Record gate.
      { id: `${e}:vitreous`, eye: e, label: t.stepVitreous, detail: t.detailVitreous, optional: true, done: !!x.vitreous, value: x.vitreous ? t.vitreousShort[x.vitreous] : undefined },
      { id: `${e}:lesions`, eye: e, label: t.stepLesions, detail: t.detailLesions(e), done: p.finished[e], value: p.finished[e] ? t.valueTags(x.tags.length) : undefined },
    ];
  };
  const steps: GuideStepInput[] = [
    {
      id: 'reflex', eye: 'OU', label: t.stepReflex, detail: p.lit ? t.detailReflex : t.detailLight, done: both,
      value: both ? EYES.map((e) => `${e} ${t.reflexWord[calls[e]!]}`).join(' · ') : undefined,
    },
    ...EYES.flatMap(stepsOf),
    ...(p.quiz ? [{ id: 'quiz', label: t.stepQuiz, detail: t.detailQuiz, done: p.quizAnswered }] : []),
  ];
  return steps.map((s) => ({ ...s, label: f(s.label), detail: s.detail && f(s.detail), value: s.value && f(s.value) }));
}

export function ophGuide(p: OphGuideInput): Guide {
  return afterTheEyes(buildGuide({ steps: ophSteps(p), eye: p.eye }), 'quiz', p.eye);
}

/**
 * A whole-test step that belongs after the per-eye work (practice: name the picture). `buildGuide`
 * offers any step without an eye as soon as the eye on the instrument is finished; this one waits
 * until no eye has open steps, so finishing OD hands over to OS first.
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
