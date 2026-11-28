import { describe, expect, it } from 'vitest';
import { CONTRASTS } from './clinical';
import { CONTRASTS_HE } from './clinical.he';
import { ROSTER } from './roster';
import { rivalText, text } from './strings';

describe('Rivals Hebrew edition', () => {
  it('has a Hebrew lesson for every curated contrast', () => {
    const missing: string[] = [];
    for (const [dx, list] of Object.entries(CONTRASTS)) {
      for (const c of list) if (!CONTRASTS_HE[`${dx}>${c.mimic}`]) missing.push(`${dx}>${c.mimic}`);
    }
    expect(missing).toEqual([]);
    expect(Object.keys(CONTRASTS_HE).filter((k) => !Object.entries(CONTRASTS).some(([dx, l]) => l.some((c) => `${dx}>${c.mimic}` === k)))).toEqual([]);
  });

  it('keeps {iop} placeholders in step with English', () => {
    for (const [dx, list] of Object.entries(CONTRASTS)) {
      for (const c of list) expect(CONTRASTS_HE[`${dx}>${c.mimic}`]!.includes('{iop}')).toBe(c.finding.includes('{iop}'));
    }
  });

  it('writes every colleague natively in Hebrew', () => {
    for (const r of ROSTER) {
      const t = rivalText(r, 'he');
      expect(t.name).toMatch(/[֐-׿]/);
      expect(t.quips.ahead.length).toBe(r.quips.ahead.length);
      expect(t.quips.behind.length).toBe(r.quips.behind.length);
      expect(t.quips.slipped.length).toBe(r.quips.slipped.length);
    }
  });
});

describe('Rivals Hebrew countdown', () => {
  const he = text('he');
  it('says days, hours and minutes the way Hebrew counts them', () => {
    expect(he.timeLeft(1, 5, 0)).toBe('יום אחד ו-5 שעות');
    expect(he.timeLeft(2, 1, 0)).toBe('יומיים ושעה');
    expect(he.timeLeft(3, 2, 40)).toBe('3 ימים ושעתיים');
    expect(he.timeLeft(6, 0, 12)).toBe('6 ימים');
    expect(he.timeLeft(0, 1, 1)).toBe('שעה ודקה');
    expect(he.timeLeft(0, 2, 2)).toBe('שעתיים ושתי דקות');
    expect(he.timeLeft(0, 5, 30)).toBe('5 שעות ו-30 דקות');
    expect(he.timeLeft(0, 3, 0)).toBe('3 שעות');
    expect(he.timeLeft(0, 0, 0)).toBe('דקה');
    expect(he.timeLeft(0, 0, 45)).toBe('45 דקות');
    for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) for (const m of [0, 1, 2, 3, 59]) {
      const s = he.timeLeft(d, h, m);
      expect(s, `${d}/${h}/${m}`).not.toMatch(/(^|\s)1 (ימים|שעות|דקות)|(^|\s)2 (ימים|שעות|דקות)|ו-0|\b0 /);
    }
  });

  it('leaves the English countdown as it was', () => {
    expect(text('en').timeLeft(1, 5, 0)).toBe('1d 5h');
    expect(text('en').timeLeft(0, 2, 30)).toBe('2h 30m');
  });
});
