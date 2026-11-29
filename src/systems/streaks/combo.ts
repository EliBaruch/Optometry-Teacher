/**
 * In-run combo: consecutive correct diagnoses build a multiplier ×1 → ×1.5 → ×2 → ×3.
 * Pure functions, no side effects. The bonus is paid in XP and scales with the case's
 * score ratio, so a sloppy-but-correct case earns little; time spent earns nothing.
 */
import { SINGLE_MODE, type ScoreBreakdown } from '@core';

export type TierKey = 'steady' | 'kindled' | 'blazing' | 'white-hot';

export interface ComboTier {
  key: TierKey;
  /** Correct diagnoses in a row needed to reach this tier. */
  min: number;
  mult: number;
  /** Player-facing name */
  name: string;
  color: string;
}

export const TIERS: readonly ComboTier[] = [
  { key: 'steady', min: 0, mult: 1, name: 'Steady hands', color: '#94a3b8' },
  { key: 'kindled', min: 2, mult: 1.5, name: 'Kindled', color: '#fb923c' },
  { key: 'blazing', min: 3, mult: 2, name: 'Blazing', color: '#f97316' },
  { key: 'white-hot', min: 5, mult: 3, name: 'White-hot', color: '#ef4444' },
];

/** Base XP a perfect case earns per +1 of multiplier. ×3 on a 95% case ≈ +76 XP. */
export const COMBO_XP = 40;

export function tierFor(count: number): ComboTier {
  let t = TIERS[0];
  for (const tier of TIERS) if (count >= tier.min) t = tier;
  return t;
}

export function tierIndex(count: number): number {
  return TIERS.indexOf(tierFor(count));
}

/** The next tier and how many more correct diagnoses reach it (null at the top). */
export function nextTier(count: number): { tier: ComboTier; need: number } | null {
  const next = TIERS.find((t) => t.min > count);
  return next ? { tier: next, need: next.min - count } : null;
}

export function formatMult(mult: number): string {
  return `×${Number.isInteger(mult) ? mult : mult.toFixed(1)}`;
}

export interface ComboState {
  /** Mode of the run this combo belongs to (null = no run yet). */
  modeId: string | null;
  /** Consecutive correct diagnoses right now. */
  count: number;
  /** Best count reached in this run. */
  best: number;
  /** The once-per-run "combo saved" grace has been spent. */
  graceUsed: boolean;
  /** Patients seen in this run (completed + failed). */
  cases: number;
}

export const EMPTY_COMBO: ComboState = { modeId: null, count: 0, best: 0, graceUsed: false, cases: 0 };

export function freshCombo(modeId: string | null): ComboState {
  return { ...EMPTY_COMBO, modeId };
}

/**
 * The combo to carry on with when a run is put back after a reload ('mode:resumed'). `saved` is the
 * combo last written to the save and `seen` the patients the restored run has counted. The saved
 * combo belongs to that run when the mode matches and it has counted the same patients, or one
 * more (the page closed on a patient's results: the run is rewound by one and reports them again,
 * but their case is never completed twice, so the combo keeps what it already counted).
 */
export function resumeCombo(saved: ComboState | undefined, modeId: string, seen: number): ComboState {
  if (saved && saved.modeId === modeId && (saved.cases === seen || saved.cases === seen + 1)) return saved;
  return { ...freshCombo(modeId), cases: Math.max(0, seen) };
}

/** 'solo' = a single patient outside any run (Codex practice): combos only exist inside a run. */
export type ComboOutcome = 'built' | 'saved' | 'reset' | 'solo';

export interface ComboStep {
  combo: ComboState;
  outcome: ComboOutcome;
  prevCount: number;
  tier: ComboTier;
  prevTier: ComboTier;
  /** A new multiplier tier was reached on this case. */
  tierUp: boolean;
  /** XP paid for the multiplier (0 below ×1.5 or when the call was wrong). */
  bonusXp: number;
}

type CaseScore = Pick<ScoreBreakdown, 'diagnosisCorrect' | 'urgencyCorrect' | 'essentialMissed' | 'total' | 'max'>;

/**
 * Grace rule ("combo saved"), once per run: a wrong diagnosis after a real combo (≥ 2)
 * keeps the combo — without growing it — when the clinician still ran every essential
 * test AND triaged the urgency correctly. Safe, thorough practice is what we protect.
 */
export function graceEligible(combo: ComboState, s: Pick<ScoreBreakdown, 'urgencyCorrect' | 'essentialMissed'>): boolean {
  return graceReady(combo) && s.urgencyCorrect && s.essentialMissed.length === 0;
}

/** The safety net is armed: a real combo is running and the grace is unspent. */
export function graceReady(combo: ComboState): boolean {
  return !combo.graceUsed && combo.count >= 2;
}

export function comboBonusXp(count: number, s: Pick<ScoreBreakdown, 'total' | 'max'>): number {
  const mult = tierFor(count).mult;
  if (mult <= 1) return 0;
  const ratio = s.max > 0 ? Math.max(0, Math.min(1, s.total / s.max)) : 0;
  return Math.round(COMBO_XP * ratio * (mult - 1));
}

/** The step for a single patient outside any run: no combo, no bonus, nothing to reset. */
function soloStep(): ComboStep {
  const steady = TIERS[0];
  return { combo: freshCombo(SINGLE_MODE), outcome: 'solo', prevCount: 0, tier: steady, prevTier: steady, tierUp: false, bonusXp: 0 };
}

export function applyCase(prev: ComboState, modeId: string, s: CaseScore): ComboStep {
  // A case played on its own belongs to no run: no 'mode:started' ever resets a combo there, so
  // replaying one memorised patient would stack it for ever. It neither builds nor pays a combo.
  if (modeId === SINGLE_MODE) return soloStep();
  const base = prev.modeId === modeId ? prev : freshCombo(modeId);
  const prevTier = tierFor(base.count);
  const cases = base.cases + 1;
  if (s.diagnosisCorrect) {
    const count = base.count + 1;
    const tier = tierFor(count);
    return {
      combo: { ...base, count, best: Math.max(base.best, count), cases },
      outcome: 'built',
      prevCount: base.count,
      tier,
      prevTier,
      tierUp: tier !== prevTier && tier.mult > 1,
      bonusXp: comboBonusXp(count, s),
    };
  }
  if (graceEligible(base, s)) {
    return {
      combo: { ...base, graceUsed: true, cases },
      outcome: 'saved',
      prevCount: base.count,
      tier: prevTier,
      prevTier,
      tierUp: false,
      bonusXp: 0,
    };
  }
  return {
    combo: { ...base, count: 0, cases },
    outcome: 'reset',
    prevCount: base.count,
    tier: TIERS[0],
    prevTier,
    tierUp: false,
    bonusXp: 0,
  };
}

/** A patient left without a diagnosis (timeout / abandoned): the combo ends, nothing else is lost. */
export function applyFailure(prev: ComboState, modeId: string): ComboStep {
  if (modeId === SINGLE_MODE) return soloStep();
  const base = prev.modeId === modeId ? prev : freshCombo(modeId);
  const prevTier = tierFor(base.count);
  return {
    combo: { ...base, count: 0, cases: base.cases + 1 },
    outcome: 'reset',
    prevCount: base.count,
    tier: TIERS[0],
    prevTier,
    tierUp: false,
    bonusXp: 0,
  };
}
