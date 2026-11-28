import { dayKey, type EventBus, type GameServices } from '@core';
import { dailyCases, runDay } from './round';

/** Persisted in save slot 'mode:daily': the round of one day, so it is played once for score. */
export interface DailySave {
  /** Day key of the round being / last played: the day the round STARTED (a round may end after midnight). */
  day: string;
  /** Case ids already finished in that day's round (signed off or timed out). Never served or paid twice. */
  seen: string[];
  /** Patients seen in that day's round (= seen.length; kept for older readers of the slot). */
  played: number;
  /** True once every patient of that day's round has been seen. */
  done: boolean;
  /** Total score of that day's round so far. */
  best: number;
  /** Consecutive days with a finished round (ends if a day is skipped). */
  streak: number;
  /** Day key of the last finished round (for the streak). */
  lastDoneDay?: string;
}

export const DAILY_SLOT = 'mode:daily';
const EMPTY: DailySave = { day: '', seen: [], played: 0, done: false, best: 0, streak: 0 };
const tracked = new WeakSet<EventBus>();

function slot(services: GameServices) {
  return services.save.slot<DailySave>(DAILY_SLOT, EMPTY, { version: 1 });
}

/** The day before `key` ("2026-11-24" → "2026-11-23"), computed in UTC on the key itself. */
export function previousDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = Date.UTC(y!, (m ?? 1) - 1, d ?? 1) - 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** The save moved to `day`: a different day starts an empty round (the streak carries over). */
function onDay(v: DailySave, day: string): DailySave {
  const seen = Array.isArray(v.seen) ? v.seen : [];
  return v.day === day ? { ...v, seen } : { ...v, day, seen: [], played: 0, done: false, best: 0 };
}

/**
 * One more patient of `day`'s round has been seen. The round is finished, and the streak credited
 * to `day` (the day the round started, even when this happens after midnight), the moment its last
 * patient is seen: closing the tab on the last results screen cannot leave the round replayable.
 */
export function notePatient(v: DailySave, day: string, caseId: string, points: number, roundIds: readonly string[]): DailySave {
  const cur = onDay(v, day);
  if (cur.seen.includes(caseId)) return cur; // already counted (a reload must never count or pay a patient twice)
  const seen = [...cur.seen, caseId];
  const next: DailySave = { ...cur, seen, played: seen.length, best: cur.best + (Number.isFinite(points) && points > 0 ? Math.round(points) : 0) };
  const finished = roundIds.length > 0 && roundIds.every((id) => seen.includes(id));
  return finished ? finishRound(next) : next;
}

/** Mark the round of `v.day` finished and credit the streak to that day, once. */
function finishRound(v: DailySave): DailySave {
  if (v.done) return v;
  // A round for a day at or before the last credited one (device clock moved back) is not credited
  // again and never costs the streak either.
  if (v.lastDoneDay && v.lastDoneDay >= v.day) return { ...v, done: true };
  const streak = v.streak > 0 && v.lastDoneDay === previousDay(v.day) ? v.streak + 1 : 1;
  return { ...v, done: true, streak, lastDoneDay: v.day };
}

/** Case ids of `day`'s round that have already been seen. */
export function seenOn(services: GameServices, day: string): string[] {
  const v = slot(services).get();
  return v.day === day && Array.isArray(v.seen) ? v.seen : [];
}

/**
 * Follow daily rounds on the bus. Attached at boot by the mode's install hook, and lazily by
 * locked() / pickNext() for containers that never install modes (tests). Idempotent per bus.
 */
export function ensureDailyTracking(services: GameServices): void {
  if (tracked.has(services.bus)) return;
  tracked.add(services.bus);
  const s = slot(services);
  /** The day the live daily run belongs to: the day it started, whatever the clock says now. */
  const day = () => {
    const run = services.run.state.get();
    return runDay(services, run && run.modeId === 'daily' ? run : undefined);
  };
  const round = (d: string) => dailyCases(services.registries.cases.all(), d).map((c) => c.id);
  services.bus.on('mode:started', ({ modeId }) => {
    if (modeId === 'daily') s.update((v) => onDay(v, day()));
  });
  const seenPatient = (caseId: string, points: number) => {
    const d = day();
    s.update((v) => notePatient(v, d, caseId, points, round(d)));
  };
  services.bus.on('case:completed', ({ caseId, modeId, score }) => {
    if (modeId === 'daily') seenPatient(caseId, score?.total ?? 0);
  });
  // A patient who timed out has been seen and does not come back today. One the player walked out on
  // was never finished (and paid nothing): they are still waiting when the round is picked up again.
  services.bus.on('case:failed', ({ caseId, modeId, reason }) => {
    if (modeId === 'daily' && reason === 'timeout') seenPatient(caseId, 0);
  });
  services.bus.on('mode:ended', ({ modeId, totalScore, finished }) => {
    if (modeId !== 'daily') return;
    const d = day();
    s.update((v) => {
      if (v.day !== d || !v.seen?.length) return v;
      const best = Math.max(v.best, totalScore);
      // The run reached its natural end with nothing left to serve (a small pool): the round is finished too.
      return finished === true ? finishRound({ ...v, best }) : { ...v, best };
    });
  });
}

export interface DailyRecord {
  /** Today's round has been played for score. */
  doneToday: boolean;
  /** Best score today (0 when not yet played). */
  bestToday: number;
  /** Consecutive days of finished rounds that is still alive (today or yesterday). */
  streak: number;
}

export function dailyRecord(services: GameServices): DailyRecord {
  ensureDailyTracking(services);
  const v = slot(services).get();
  const today = dayKey(services.clock.now());
  const isToday = v.day === today;
  const alive = v.lastDoneDay === today || v.lastDoneDay === previousDay(today);
  return { doneToday: isToday && v.done, bestToday: isToday ? v.best : 0, streak: alive ? v.streak : 0 };
}
