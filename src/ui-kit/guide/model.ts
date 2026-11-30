/**
 * Mini-game guidance: the step model.
 *
 * A game describes its test as an ordered list of steps and says, from its OWN state, which are
 * done. `buildGuide` turns that into the one model every piece of guidance reads: the next-step
 * line, the checklist, the "First: …" reason at a blocked action, the "Now the left eye" hand-over
 * and the list the Record gate shows. Nothing else in a game may say what to do next, so a hint can
 * never disagree with the checklist.
 *
 * Pure: no DOM, no Preact. See docs/DESIGN_SYSTEM.md, "Mini-game guidance".
 */
import type { Eye } from '@core';

/** Which eye a step belongs to. 'OU' = done with both eyes together (never handed over to). */
export type GuideEye = Eye | 'OU';
export type GuideStatus = 'done' | 'current' | 'todo';

/** One step, as the game states it on every render. */
export interface GuideStepInput {
  /** Stable id, unique in the list (per-eye steps: `${eye}:lock`). Also the value of `data-guide-step` on its control. */
  id: string;
  /** What to do, as a short imperative without a full stop: "Neutralise meridian 1 and lock it". */
  label: string;
  /** Derived from game state. A step is done when its RESULT exists, never because a control was touched. */
  done: boolean;
  /** One or two short sentences on how to do it, shown under the label while this is the next step. */
  detail?: string;
  /** Per-eye grouping. Leave out for steps that are not about one eye. */
  eye?: GuideEye;
  /** Neither required nor scored: listed in the checklist, never asked for by the Record gate. */
  optional?: boolean;
  /** The result of a finished step, shown beside it in the checklist ("+2.25 D", "20/40"). */
  value?: string;
}

export interface GuideStep extends GuideStepInput {
  status: GuideStatus;
  optional: boolean;
}

export interface GuideInput {
  steps: readonly GuideStepInput[];
  /** The eye on the instrument now. Required whenever any step has an `eye` of OD or OS. */
  eye?: Eye;
  /**
   * Only for tests whose steps may be done in any order: the id of the step the player is working
   * on. Ignored when that step is done or unknown. Default: the first unfinished step.
   */
  current?: string;
  /**
   * Per-eye tests with steps for the whole test (no eye, or OU) listed AFTER the per-eye work (red cap,
   * interpretation, a practice quiz): when the eye on the instrument has nothing left and the other eye
   * still has, hand over to the other eye first instead of moving on to such a step. Whole-test steps
   * listed before the eyes (numb, dye) are unaffected: the list order already puts them first.
   */
  eyesFirst?: boolean;
}

export interface Guide {
  steps: GuideStep[];
  /** The eye on the instrument, or null for a test without per-eye steps. */
  eye: Eye | null;
  /** The next step, or null when the active eye has nothing left (see `handover`) or all is done. */
  current: GuideStep | null;
  /** The eye to move to: everything for the active eye is done and this eye still has steps. */
  handover: Eye | null;
  /** The next step is the first of an eye reached after another eye was finished ("Now the left eye"). */
  arrived: boolean;
  /** Every step that is neither done nor optional: exactly what the Record gate lists. */
  missing: GuideStep[];
  /** Counts over the steps that are not optional. */
  done: number;
  total: number;
  /** Nothing required or scored is left. */
  complete: boolean;
}

export interface GuideGroup {
  eye: GuideEye | null;
  steps: GuideStep[];
  /** Counts over the group's steps that are not optional. */
  done: number;
  total: number;
  /**
   * No step of the group is done. For a single eye (OD / OS) the Record gate then says "not examined yet"
   * instead of listing the steps; a both-eyes (OU) or whole-test group always lists its steps.
   */
  untouched: boolean;
}

const isSingleEye = (e: GuideEye | undefined): e is Eye => e === 'OD' || e === 'OS';

export function buildGuide(input: GuideInput): Guide {
  const seen = new Set<string>();
  for (const s of input.steps) {
    if (seen.has(s.id)) throw new Error(`[guide] duplicate step id "${s.id}"`);
    seen.add(s.id);
  }
  const eye = input.eye ?? null;
  const open = input.steps.filter((s) => !s.done && !s.optional);
  const reachable = (s: GuideStepInput) => !isSingleEye(s.eye) || eye === null || s.eye === eye;

  let currentId: string | null = null;
  let handover: Eye | null = null;
  const asked = input.current === undefined ? undefined : input.steps.find((s) => s.id === input.current);
  if (asked && !asked.done && reachable(asked)) currentId = asked.id;
  else if (open.length) {
    const first = open[0]!;
    if (reachable(first)) currentId = first.id;
    else {
      // The list starts with the other eye, but the eye on the instrument still has work: stay on it.
      // (`eyesFirst`: only its own steps count; a later whole-test step waits for the other eye.)
      const mine = open.find((s) => reachable(s) && (!input.eyesFirst || s.eye === eye));
      if (mine) currentId = mine.id;
      else handover = first.eye as Eye;
    }
  }

  const steps: GuideStep[] = input.steps.map((s) => ({
    ...s,
    optional: !!s.optional,
    status: s.done ? 'done' : s.id === currentId ? 'current' : 'todo',
  }));
  const current = steps.find((s) => s.status === 'current') ?? null;
  const required = steps.filter((s) => !s.optional);

  let arrived = false;
  if (current && isSingleEye(current.eye)) {
    const mine = steps.filter((s) => s.eye === current.eye);
    const others = required.filter((s) => isSingleEye(s.eye) && s.eye !== current.eye);
    arrived = mine.every((s) => !s.done) && others.length > 0 && others.every((s) => s.done);
  }

  return {
    steps, eye, current, handover, arrived,
    missing: required.filter((s) => !s.done),
    done: required.filter((s) => s.done).length,
    total: required.length,
    complete: required.every((s) => s.done),
  };
}

/** Steps in list order, grouped by eye (steps without an eye form their own group). */
export function groupSteps(steps: readonly GuideStep[]): GuideGroup[] {
  const groups: GuideGroup[] = [];
  for (const s of steps) {
    const key = s.eye ?? null;
    let g = groups.find((x) => x.eye === key);
    if (!g) {
      g = { eye: key, steps: [], done: 0, total: 0, untouched: true };
      groups.push(g);
    }
    g.steps.push(s);
    if (!s.optional) {
      g.total += 1;
      if (s.done) g.done += 1;
    }
    if (s.done) g.untouched = false;
  }
  return groups;
}

/** The steps among `ids` that are not done yet: what stands between the player and an action. */
export function openSteps(guide: Guide, ids: readonly string[] | undefined): GuideStep[] {
  if (!ids?.length) return [];
  return ids.map((id) => {
    const s = guide.steps.find((x) => x.id === id);
    if (!s) throw new Error(`[guide] action needs unknown step "${id}"`);
    return s;
  }).filter((s) => !s.done);
}

/** True when every non-optional step of `eye` is done (and it has at least one). */
export function eyeComplete(guide: Guide, eye: GuideEye): boolean {
  const mine = guide.steps.filter((s) => s.eye === eye && !s.optional);
  return mine.length > 0 && mine.every((s) => s.done);
}
