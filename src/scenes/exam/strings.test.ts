import { describe, expect, it } from 'vitest';
import { URGENCIES } from '@core';
import { S } from './strings';
import { chartValueHe, isolateLtr, localizeFinding } from './chartHe';
import { CONFIDENCE_LIST, HISTORY_ORDER } from './logic';

describe('exam strings', () => {
  it('has Hebrew for every urgency, confidence and history category', () => {
    for (const u of URGENCIES) expect(S.he.urgency[u].label).toBeTruthy();
    for (const c of CONFIDENCE_LIST) expect(S.he.confidence[c].label).toBeTruthy();
    for (const h of HISTORY_ORDER) expect(S.he.historyLabel[h]).toBeTruthy();
  });
  it('agrees the patient age wording with the patient sex in Hebrew', () => {
    expect(S.he.patientMeta(61, 'F', 'אופה')).toBe('בת 61  ·  אופה');
    expect(S.he.patientMeta(61, 'M', '')).toBe('בן 61');
    expect(S.en.patientMeta(61, 'F', 'Baker')).toBe('61 yrs  ·  Female  ·  Baker');
  });
  it('agrees Hebrew counts with one item', () => {
    expect(S.he.dockAsked(1)).toBe('שאלה אחת');
    expect(S.he.dockAsked(3)).toBe('3 שאלות');
    expect(S.he.dockTests(1)).toBe('בדיקה אחת');
    expect(S.he.dockFindings(1)).toBe('ממצא אחד');
    expect(S.he.toolAria('פינהול', 1, false)).toContain('דקה אחת');
  });
});

describe('Hebrew chart wording', () => {
  it('leaves English words untouched and shows acuity in the chosen units', () => {
    expect(localizeFinding({ label: 'VA sc', value: '20/80 (6/24) · logMAR 0.60' }, 'en')).toEqual({ label: 'VA sc', value: '6/24 · logMAR 0.60' });
    expect(localizeFinding({ label: 'VA sc', value: '20/80 (6/24) · logMAR 0.60' }, 'en', 'us')).toEqual({ label: 'VA sc', value: '20/80 · logMAR 0.60' });
    expect(localizeFinding({ label: 'PH', value: '20/25 · improves from 20/100' }, 'en', 'metric').value).toBe('6/7.5 · improves from 6/30');
  });
  it('shows a saved Hebrew chart row in either notation', () => {
    const row = { label: 'PH', value: '20/32 (6/9.5) · improves from 20/80' };
    expect(localizeFinding(row, 'he', 'metric').value).toBe('\u20666/9.5\u2069 · משתפרת מ־\u20666/24\u2069');
    expect(localizeFinding(row, 'he', 'us').value).toBe('\u206620/32\u2069 · משתפרת מ־\u206620/80\u2069');
    expect(localizeFinding({ label: 'VA sc', value: 'CF at 3 ft' }, 'he', 'metric').value).toMatch(/1\u2069? מ׳$/);
  });
  it('re-expresses labels and common values', () => {
    expect(localizeFinding({ label: 'Ret reflex', value: 'Normal — crisp, even reflex' }, 'he')).toEqual({ label: 'רפלקס ברטינוסקופיה', value: 'תקין: רפלקס חד ואחיד' });
    expect(chartValueHe('30Δ constant L exotropia with 8Δ R hyper')).toBe('30Δ אקסוטרופיה קבועה בעין שמאל עם 8Δ היפר ימין');
    expect(chartValueHe('6Δ exophoria')).toBe('6Δ אקסופוריה');
    expect(chartValueHe('intermittent exotropia')).toBe('אקסוטרופיה לסירוגין');
    expect(chartValueHe('4Δ esophoria')).toBe('4Δ אזופוריה');
    expect(chartValueHe('3.0 mm, greater in the light (larger pupil OD)')).toBe('3.0 מ״מ, גדולה יותר באור (האישון הגדול: OD)');
    expect(chartValueHe('+2.75 −0.50 × 090')).toBe('+2.75 −0.50 × 090');
  });
  it('isolates numbers inside Hebrew sentences', () => {
    expect(isolateLtr('20/32 (6/9.5) · משתפרת מ־20/80')).toBe('\u206620/32 (6/9.5)\u2069 · משתפרת מ־\u206620/80\u2069');
    expect(isolateLtr('+2.75 −0.50 × 090')).toBe('+2.75 −0.50 × 090');
  });
  it('falls back to the original text for unknown findings', () => {
    expect(localizeFinding({ label: 'Mystery', value: 'Unknown thing' }, 'he')).toEqual({ label: 'Mystery', value: 'Unknown thing' });
  });
});

describe('Hebrew chart wording, editor round 3', () => {
  it('uses the guide terminology', () => {
    expect(localizeFinding({ label: 'PH', value: 'x' }, 'he').label).toBe('חדות עם חריר');
    expect(localizeFinding({ label: 'Cover test (near)', value: 'x' }, 'he').label).toBe('מבחן כיסוי, קרוב');
    expect(localizeFinding({ label: 'Endpoint', value: 'x' }, 'he').label).toBe('נקודת הניטרול');
    expect(localizeFinding({ label: 'Cup:disc', value: 'x' }, 'he').label).toBe('יחס C/D');
    expect(chartValueHe('Inferior altitudinal — respects the horizontal meridian')).toBe('פגם אלטיטודינלי תחתון: נעצר בקו האמצע האופקי');
    expect(chartValueHe('Pre-chiasmal — OS: retina — detachment in the opposite part of the fundus')).not.toMatch(/:.*:/);
  });
  it('uses singular count forms', () => {
    expect(S.he.trayCount(1, 5)).toBe('בוצעה בדיקה אחת מתוך 5');
    expect(S.he.historyCount(1, 9)).toBe('נשאלה שאלה אחת מתוך 9');
  });
});

describe('Hebrew chart wording, fix round W10', () => {
  const he = (label: string, value: string) => localizeFinding({ label, value }, 'he');
  it('does not repeat "at the disc" after the disc-haemorrhage label', () => {
    expect(he('Disc haemorrhage', 'at the disc')).toEqual({ label: 'דימום בדיסקה', value: 'קיים' });
    expect(he('Disc haemorrhage', 'several, at the disc').value).toBe('כמה');
    expect(he('Flame haemorrhages', 'at the disc').value).toBe('בדיסקה');
  });
  it('spells exo-deviations with ס, like the diagnosis cards', () => {
    for (const v of ['20Δ constant R exotropia', '8Δ exophoria', 'intermittent exotropia']) expect(chartValueHe(v)).not.toContain('אקזו');
  });
  it('words a macula-off detachment and the curtain over it', () => {
    expect(chartValueHe('Detached (macula-off)')).toBe('רשתית מנותקת (המקולה מעורבת)');
    expect(chartValueHe('Rhegmatogenous, superotemporal + inferotemporal, macula-off')).toBe('רגמטוגנית, טמפורלי עליון + טמפורלי תחתון, המקולה מעורבת');
    expect(chartValueHe('Rhegmatogenous, superotemporal + superonasal, macula-on')).toBe('רגמטוגנית, טמפורלי עליון + נזאלי עליון, המקולה צמודה');
    expect(chartValueHe('Nasal peripheral loss — fixation spared')).toBe('אובדן היקפי נזאלי: הקיבוע נשמר');
    expect(chartValueHe('Inferior peripheral loss — fixation spared')).toBe('אובדן היקפי תחתון: הקיבוע נשמר');
    expect(chartValueHe('Nasal field loss — fixation involved (macula off)')).toBe('אובדן שדה נזאלי: הקיבוע מעורב (המקולה מנותקת)');
    expect(chartValueHe('Superior nasal step')).toBe('מדרגה נזאלית עליונה');
    expect(chartValueHe('0.8, superior rim thinning')).toBe('0.8, דילול בקצה העליון של הטבעת');
  });
  it('words the Horner dilation lag', () => {
    expect(chartValueHe('Slow to dilate in the dark (anisocoria greater at 5 s than at 15 s)')).toBe('מתרחב לאט בחושך (האניסוקוריה גדולה יותר אחרי 5 שנ׳ מאשר אחרי 15 שנ׳)');
  });
});
