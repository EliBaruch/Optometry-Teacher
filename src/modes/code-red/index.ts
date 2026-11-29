import {
  EMERGENCY_COUNTDOWN_HARD_SEC, EMERGENCY_COUNTDOWN_SEC, createRng, pickStrings, pickCase, type ClinicalCase, type GameServices, type ModeModule, type RunSnapshot,
} from '@core';
import { casesCompleted, ensureTracking } from './experience';
import { S } from './strings';

export const CODE_RED_LENGTH = 4;
export const CODE_RED_UNLOCK = 3;
/**
 * Fallback clock for urgent cases that carry no timer of their own: the standard emergency countdown
 * (decision time; true emergencies state their own, the hard ones a longer one).
 */
export const CODE_RED_FALLBACK_SEC = EMERGENCY_COUNTDOWN_SEC;

/** Sight- or life-threatening presentations: explicit emergencies and same-day urgents. */
export function isCodeRed(c: ClinicalCase): boolean {
  return isTrueEmergency(c) || c.urgency === 'urgent';
}

/** A true emergency: urgency 'emergency' or a case that carries its own emergency timer. */
export function isTrueEmergency(c: ClinicalCase): boolean {
  return !!c.emergency || c.urgency === 'emergency';
}

/** Distance of a case's difficulty from the [min, max] window (0 = inside). */
const gap = (c: ClinicalCase, min: number, max: number) =>
  c.difficulty < min ? min - c.difficulty : c.difficulty > max ? c.difficulty - max : 0;

/** How far below the hardest emergency a finale may sit: the finale is drawn from difficulty ≥ top − FINALE_SPREAD. */
export const FINALE_SPREAD = 1;

/**
 * The emergency held back for the finale: one of the hardest tier (difficulty ≥ top − 1), chosen
 * per run by a hash of the run seed and the case id. Hashing per case keeps the choice stable from
 * patient 1 to patient 4 (removing other cases never changes which case wins), and choosing among a
 * tier, not the single hardest case, means different runs end on different patients.
 */
export function finaleCase(emergencies: readonly ClinicalCase[], seed: string): ClinicalCase | undefined {
  if (!emergencies.length) return undefined;
  const top = Math.max(...emergencies.map((c) => c.difficulty));
  const hash = (c: ClinicalCase) => createRng(`${seed}|code-red|finale|${c.id}`).next();
  return emergencies
    .filter((c) => c.difficulty >= top - FINALE_SPREAD)
    .sort((a, b) => hash(a) - hash(b) || (a.id < b.id ? -1 : 1))[0];
}

/**
 * Which patient of the run (0-based) is an 'urgent' warm-up, or -1 for none: about two runs in
 * five open on one, one in five has it second, the rest are emergencies throughout. Never more
 * than one per run, never the last two patients.
 */
export function urgentSlot(seed: string): number {
  const r = createRng(`${seed}|code-red|urgent`).next();
  return r < 0.4 ? 0 : r < 0.6 ? 1 : -1;
}

/** Difficulty window per patient before the finale: a ramp wide enough that no two runs open the same way. */
const WINDOWS: readonly (readonly [number, number])[] = [[1, 3], [2, 4], [3, 5]];

/**
 * Four patients, sight on the line:
 *  - the finale is a TRUE emergency from the hardest tier (see finaleCase), held in reserve all run;
 *  - the patients before it ramp up (1–3, 2–4, 3–5; nearest if none fit) and never outrank the finale;
 *  - they are true emergencies, except that some runs take one same-day 'urgent' case as a warm-up
 *    (see urgentSlot), and urgent cases fill in, earliest patients first, when emergencies are short;
 *  - at least three of the four are true emergencies whenever three exist;
 *  - no diagnosis appears twice in a run while another patient is available.
 * No repeats: when the board is clear the run ends (null).
 */
function pickNext(services: GameServices, run: RunSnapshot): ClinicalCase | null {
  const used = new Set([...run.completed, ...run.failed]);
  const board = services.registries.cases.all().filter(isCodeRed);
  const fresh = board.filter((c) => !used.has(c.id));
  if (!fresh.length) return null;
  const index = run.completed.length + run.failed.length;
  const rng = createRng(`${run.seed}|code-red|${index}`);
  const emergencies = fresh.filter(isTrueEmergency);
  const urgents = fresh.filter((c) => !isTrueEmergency(c));
  const slotsLeft = Math.max(1, CODE_RED_LENGTH - index);
  // A diagnosis can have more than one patient: a run never shows the same diagnosis twice while
  // anyone else is available.
  const seenDx = new Set([...used].map((id) => services.registries.cases.get(id)?.diagnosis));
  // Chosen from the whole board so it is the same case all run; if it has been seen already (a tiny
  // board, see below), from what is left, a new diagnosis first.
  const reserved = finaleCase(board.filter(isTrueEmergency), run.seed);
  const unseenDx = emergencies.filter((c) => !seenDx.has(c.diagnosis));
  const finale = reserved && !used.has(reserved.id) ? reserved : finaleCase(unseenDx.length ? unseenDx : emergencies, run.seed);

  if (slotsLeft === 1 && finale) return finale;

  // Keep the finale in reserve while any other emergency remains.
  const others = emergencies.filter((c) => c !== finale);
  const hadUrgent = [...used].some((id) => {
    const c = services.registries.cases.get(id);
    return !!c && !isTrueEmergency(c);
  });
  // Too few emergencies for the patients before the finale: urgent cases fill in, and they go first.
  const short = others.length < slotsLeft - 1;
  // An optional warm-up: at most one urgent case per run, and only when it leaves three true emergencies.
  const warmUp = !hadUrgent && index === urgentSlot(run.seed) && others.length >= slotsLeft - 2;
  let tier: ClinicalCase[];
  if (urgents.length && (short || warmUp)) tier = urgents;
  else if (others.length) {
    // The run builds to its finale: nothing before it is harder. On a tiny board where only harder
    // emergencies are left, the reserved case is seen now and the harder one closes the run.
    const upTo = finale ? others.filter((c) => c.difficulty <= finale.difficulty) : others;
    tier = upTo.length ? upTo : finale ? [finale] : others;
  } else tier = urgents.length ? urgents : emergencies; // nothing else left

  // The same goes for the patients before the finale (whose own diagnosis is kept for it).
  const distinct = tier.filter((c) => c === finale || (!seenDx.has(c.diagnosis) && c.diagnosis !== finale?.diagnosis));
  if (distinct.length) tier = distinct;

  const [lo, hi] = WINDOWS[Math.min(index, WINDOWS.length - 1)]!;
  const best = Math.min(...tier.map((c) => gap(c, lo, hi)));
  return pickCase(tier.filter((c) => gap(c, lo, hi) === best), rng);
}

const codeRed: ModeModule = {
  id: 'code-red',
  title: 'Code Red',
  tagline: 'Sight on the line. Spot the red flags and make the call before the clock runs out.',
  text: { he: { title: 'קוד אדום', tagline: 'הראייה על הכף. זהו את הדגלים האדומים וקבלו החלטה לפני שהשעון נגמר.' } },
  icon: 'alert',
  accent: '#dc2626',
  order: 40,
  // Design note (internal): urgency, a heartbeat clock and a 'sight saved' finale.
  rules: {
    length: CODE_RED_LENGTH,
    // A FALLBACK for urgent cases without their own emergency timer: core's advanceRun()
    // starts each case with `kase.emergency?.timeLimitSec ?? rules.timeLimitSec`.
    timeLimitSec: CODE_RED_FALLBACK_SEC,
    timeLimitMaxSec: EMERGENCY_COUNTDOWN_HARD_SEC,
    scoreMultiplier: 1.5,
    hints: false,
    autoRun: true,
  },
  pickNext,
  // The unlock counter must be live from boot, not only once the hub has asked whether the mode is locked.
  install(services) {
    ensureTracking(services);
    return () => undefined;
  },
  locked(services) {
    ensureTracking(services);
    const done = casesCompleted(services);
    if (done < CODE_RED_UNLOCK) {
      const left = CODE_RED_UNLOCK - done;
      return pickStrings(S, services.locale).codeRedLocked(left);
    }
    if (!services.registries.cases.all().some(isCodeRed)) return pickStrings(S, services.locale).codeRedQuiet;
    return undefined;
  },
};

export default codeRed;
