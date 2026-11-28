/**
 * The board in Israel (Asia/Jerusalem), across both daylight-saving changes. In this zone local
 * midnights are 23 h apart when the clocks go forward (Friday 26 Mar 2027, 02:00 → 03:00) and 25 h
 * apart when they go back (Sunday 31 Oct 2027, 02:00 → 01:00). This file sets the process time zone
 * for itself and puts it back afterwards.
 */
import { afterAll, describe, expect, it } from 'vitest';

const PREV_TZ = process.env.TZ;
process.env.TZ = 'Asia/Jerusalem';
afterAll(() => {
  if (PREV_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = PREV_TZ;
});

import { ROSTER } from './roster';
import { DAY_MS, dayKey, rivalPointsAt, weekEnd, weekKey, weekStart } from './week';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const HOUR = 3_600_000;

function checkWeek(monday: number, lengthMs: number) {
  expect(weekStart(monday + 3 * DAY_MS)).toBe(monday);
  expect(weekEnd(monday) - monday).toBe(lengthMs);
  const end = weekEnd(monday);
  for (const r of ROSTER) {
    const scale = 1;
    let prev = 0;
    // Every 10 minutes through the week: never goes down, and the week closes at the full target.
    for (let t = monday; t < end; t += 10 * 60_000) {
      const p = rivalPointsAt(r, t, scale);
      expect(p, `${r.id} at ${new Date(t).toString()}`).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    expect(rivalPointsAt(r, end - 60_000, scale)).toBeGreaterThanOrEqual(Math.floor(r.weeklyTarget * scale) - 1);
  }
}

describe('weekly board in Asia/Jerusalem', () => {
  it('runs in a zone that really changes its clocks', () => {
    expect(new Date(2027, 2, 25, 12).getTimezoneOffset()).toBe(-120);
    expect(new Date(2027, 2, 27, 12).getTimezoneOffset()).toBe(-180);
    expect(new Date(2027, 9, 30, 12).getTimezoneOffset()).toBe(-180);
    expect(new Date(2027, 10, 1, 12).getTimezoneOffset()).toBe(-120);
  });

  it('keeps every day of the week the clocks go forward (Fri 26 Mar 2027)', () => {
    const monday = at(2027, 3, 22, 0);
    checkWeek(monday, 7 * DAY_MS - HOUR);
    expect(weekKey(at(2027, 3, 27, 0, 1))).toBe(weekKey(monday));
    expect(dayKey(at(2027, 3, 27, 0, 1))).toBe('2027-03-27');
    for (const r of ROSTER) {
      // Saturday just after midnight has at least Friday's points (it used to fall back to Friday morning).
      expect(rivalPointsAt(r, at(2027, 3, 27, 0, 1), 1)).toBeGreaterThanOrEqual(rivalPointsAt(r, at(2027, 3, 26, 23, 59), 1));
      // Saturday morning before work equals Friday night after work: the day boundary is in the right place.
      expect(rivalPointsAt(r, at(2027, 3, 27, 6, 0), 1)).toBe(rivalPointsAt(r, at(2027, 3, 26, 23, 30), 1));
    }
  });

  it('keeps every day of the week the clocks go back (Sun 31 Oct 2027)', () => {
    const monday = at(2027, 10, 25, 0);
    checkWeek(monday, 7 * DAY_MS + HOUR);
    for (const r of ROSTER) {
      expect(rivalPointsAt(r, at(2027, 10, 31, 0, 1), 1)).toBeGreaterThanOrEqual(rivalPointsAt(r, at(2027, 10, 30, 23, 59), 1));
      expect(rivalPointsAt(r, at(2027, 10, 31, 6, 0), 1)).toBe(rivalPointsAt(r, at(2027, 10, 30, 23, 30), 1));
    }
    // The next Monday starts a fresh week.
    expect(weekKey(at(2027, 11, 1, 0, 1))).not.toBe(weekKey(monday));
    expect(rivalPointsAt(ROSTER[0]!, at(2027, 11, 1, 0, 1), 1)).toBe(0);
  });
});
