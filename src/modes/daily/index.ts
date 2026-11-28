import { pickStrings, dayKey, type ClinicalCase, type GameServices, type ModeModule, type RunSnapshot } from '@core';
import { dailyRecord, ensureDailyTracking, seenOn } from './attempts';
import { DAILY_LENGTH, dailyCases, runDay } from './round';
import { S } from './strings';

export { dailyRecord, DAILY_SLOT, type DailyRecord } from './attempts';
export { DAILY_LENGTH, dailyCases, runDay } from './round';

/** Case ids for a day (for previews, rival boards, the hub card). */
export function dailyCaseIds(services: GameServices, key = dayKey(services.clock.now())): string[] {
  return dailyCases(services.registries.cases.all(), key).map((c) => c.id);
}

function pickNext(services: GameServices, run: RunSnapshot): ClinicalCase | null {
  ensureDailyTracking(services);
  const day = runDay(services, run);
  // A patient already seen that day (in this run or in an earlier one that was cut short) is never served again.
  const used = new Set([...run.completed, ...run.failed, ...seenOn(services, day)]);
  return dailyCases(services.registries.cases.all(), day).find((c) => !used.has(c.id)) ?? null;
}

const daily: ModeModule = {
  id: 'daily',
  title: 'Daily Rounds',
  tagline: 'Three patients, the same for every clinician today. Make your chart the cleanest.',
  text: { he: { title: 'סבב יומי', tagline: 'שלושה מטופלים, אותם שלושה לכולם היום. נסו להגיש את התיק הנקי ביותר.' } },
  icon: 'clock',
  accent: '#16a34a',
  order: 20,
  // Design note (internal): a fair, shared daily set to compare against colleagues.
  // No hints or auto-run: everyone plays the same patients on equal terms.
  rules: { length: DAILY_LENGTH, scoreMultiplier: 1, hints: false, autoRun: false },
  pickNext,
  // Tracking must be live from boot: a round restored after a reload can finish a patient before the hub is ever shown.
  install(services) {
    ensureDailyTracking(services);
    return () => undefined;
  },
  locked(services) {
    const t = pickStrings(S, services.locale);
    if (!services.registries.cases.all().length) return t.dailyNoCases;
    // One scored round per day keeps the board fair: everyone gets one attempt at the same three.
    const rec = dailyRecord(services);
    if (rec.doneToday) {
      return t.dailyDone(rec.streak);
    }
    return undefined;
  },
};

export default daily;
