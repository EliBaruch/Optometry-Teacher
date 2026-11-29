import { describe, expect, it } from 'vitest';
import { isolateLtrRuns } from './i18n';

const L = '⁦', P = '⁩';
describe('isolateLtrRuns', () => {
  it('isolates signed measurements and units inside Hebrew', () => {
    expect(isolateLtrRuns('קוצר ראייה גבוה (−6.00 D ומעלה)')).toBe(`קוצר ראייה גבוה (${L}−6.00 D${P} ומעלה)`);
    expect(isolateLtrRuns('מזנק ל-40–80 mmHg')).toBe(`מזנק ל-${L}40–80 mmHg${P}`);
  });
  it('keeps brackets outside the isolate so they mirror as a pair', () => {
    expect(isolateLtrRuns('ניוון סורגי (lattice) בבדיקה')).toBe(`ניוון סורגי (${L}lattice${P}) בבדיקה`);
  });
  it('keeps a trailing grade plus with its number ("3+", "1-2+")', () => {
    expect(isolateLtrRuns('דרגה 3+: אישון')).toBe(`דרגה ${L}3+${P}: אישון`);
    expect(isolateLtrRuns('ב-1-2+ בלבד')).toBe(`ב-${L}1-2+${P} בלבד`);
  });
  it('keeps a magnification with its sign, so it reads "16×" (as on the instrument) and not "×16"', () => {
    expect(isolateLtrRuns('קרן רחבה ב-16×: סורקים את הקרנית')).toBe(`קרן רחבה ב-${L}16×${P}: סורקים את הקרנית`);
    expect(isolateLtrRuns('בהגדלה 25×, בחדר חשוך')).toBe(`בהגדלה ${L}25×${P}, בחדר חשוך`);
    expect(isolateLtrRuns('מול הרפלקס האדום, 16×+.')).toBe(`מול הרפלקס האדום, ${L}16×+${P}.`);
    expect(isolateLtrRuns('עקיף: כ-3×, שדה רחב')).toBe(`עקיף: כ-${L}3×${P}, שדה רחב`);
    expect(isolateLtrRuns('הגדלה 16× ומעלה')).toBe(`הגדלה ${L}16×${P} ומעלה`);
    // A multiplication sign between two numbers, or before a word, is not a magnification: unchanged behaviour.
    expect(isolateLtrRuns('חרוט של 1 × 1 מ״מ')).toBe(`חרוט של ${L}1 × 1${P} מ״מ`);
    expect(isolateLtrRuns('רשת 20×20 משבצות')).toBe(`רשת ${L}20×20${P} משבצות`);
    expect(isolateLtrRuns('18.5 − 0.3 × גיל')).toBe(`${L}18.5 − 0.3${P} × גיל`);
    expect(isolateLtrRuns('גרמים × 10 = mmHg')).toBe(`גרמים × ${L}10${P} = ${L}mmHg${P}`);
  });
  it('leaves English and already-isolated text untouched', () => {
    expect(isolateLtrRuns('IOP 48 mmHg')).toBe('IOP 48 mmHg');
    const done = `לחץ ${L}48 mmHg${P}`;
    expect(isolateLtrRuns(done)).toBe(done);
  });
});
