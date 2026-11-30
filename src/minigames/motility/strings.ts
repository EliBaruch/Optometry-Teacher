/**
 * Every player-visible string of the motility + convergence mini-games, in both editions.
 * English is kept verbatim; Hebrew is written natively. Interpolations are functions.
 * Pure helpers (chart lines, practice answers) take a `locale`.
 *
 * The fixed words of guidance (Next, Record findings, Still to do, How to, Done...) come from ui-kit
 * (`guideStrings`); this file holds only the step labels, details, action labels and reasons of the two tests.
 */
import { defineStrings, isolateLtrRuns, pickStrings, type Eye, type Locale } from '@core';
import type { MiniGameText } from '@core';

export const S = defineStrings({
  en: {
    // ── shared chrome (the how-to card)
    skip: 'Skip',
    next: 'Next',
    startExamining: 'Start examining',
    recognition: 'Recognition challenge',
    correct: 'Correct. ',
    notQuite: 'Not quite. ',
    techniqueSuffix: '% technique',
    controls: 'Controls',
    // ── motility: steps (the step model writes the next-step line, the checklist and the Record gate)
    motTitle: 'Extraocular motility',
    stepSweep: 'Move the wand to all nine positions',
    /** `left` = names of the positions not yet examined, in reading order. */
    detailSweep: (left: string[]) => {
      const n = left.length;
      if (n === 9) return 'Rest the wand on each dot until it shows a tick (about half a second). Watch both eyes follow.';
      if (n <= 4) return `${n} position${n === 1 ? '' : 's'} left: ${left.join(', ')}. Rest the wand on ${n === 1 ? 'it' : 'each'} until it shows a tick.`;
      return `${n} positions left. Rest the wand on each dot that has no tick yet.`;
    },
    stepGrade: 'Grade only what moved abnormally',
    detailGrade: (n: number) => (n === 0
      ? 'If an eye stopped short or overshot, tap that position and pick its grade. If every movement was full, just press Record.'
      : `${n} graded. Tap another abnormal position, or press Record. Positions you leave alone are recorded as full (0).`),
    valGraded: (n: number) => (n === 0 ? 'all full' : `${n} graded`),
    gradeWhy: 'To grade a position, tap it on the OD or OS chart. Nothing abnormal? Leave the charts as they are.',
    motSteps: [
      { title: 'Lead the eyes through the H', body: 'Drag the glowing wand, or use the arrow keys, to the nine positions of gaze: straight ahead, right, left, up, down and the four diagonals. Rest on each dot for about half a second, until it shows a tick, so the patient can follow.', keys: ['Drag', '← ↑ → ↓', '1–9'] },
      { title: 'Watch both eyes, and listen', body: 'Both eyes should move together, smoothly and fully. Notice an eye that stops short (underaction) or overshoots (overaction), and any double vision or pain the patient reports.', keys: ['Eyes', 'Patient'] },
      { title: 'Grade only what is abnormal', body: 'Every position starts as full (0) and is recorded as full unless you change it. If an eye stopped short or overshot, tap its position on the OD or OS chart and pick a grade: −1 to −4 underaction, +1 to +4 overaction. If every movement was full, just press Record.', keys: ['+', '−', '0'] },
    ],
    dip: { horizontal: 'side by side', vertical: 'one above the other', oblique: 'at a slant' },
    sawTwo: (how: string) => `I see two! ${how.replace(/^./, (c) => c.toUpperCase())}.`,
    painSay: 'Ow — it hurts when I move my eyes that way.',
    straightAhead: 'Straight ahead',
    nodeNames: { upRight: 'up and right', up: 'up', upLeft: 'up and left', right: 'right', primary: 'straight ahead', left: 'left', downRight: 'down and right', down: 'down', downLeft: 'down and left' },
    chartAria: (right: boolean) => `${right ? 'Right' : 'Left'} eye motility chart`,
    eyeName: (right: boolean) => (right ? 'right eye' : 'left eye'),
    cellAria: (eye: string, name: string, grade: string, changed: boolean) => (changed ? `${eye} ${name} gaze, graded ${grade}` : `${eye} ${name} gaze, full, not changed`),
    youGraded: (g: string) => `you ${g}`,
    capR: 'R gaze', capL: 'L gaze',
    stageAria: 'Fixation wand. Arrow keys step it between positions of gaze, hold to sweep; number keys 1 to 9 jump to a position.',
    kbdStep: 'step', kbdHold: 'hold to sweep', kbdJump: 'jump',
    patientsRight: "Patient's right", patientsLeft: "Patient's left",
    panelAria: 'Motility chart',
    gradeAria: 'Grade',
    gradeBtnAria: (g: string) => `Grade ${g}`,
    selLabel: (eye: string, name: string) => `${eye} · ${name} gaze`,
    under: 'underaction', full: 'full', over: 'overaction',
    reportsAria: 'Patient reports', reportsTitle: 'Patient reports',
    reportsEmpty: 'Nothing yet. Double vision or pain on movement appears here with the gaze where it happened.',
    lookAria: 'What to look for', lookTitle: 'Look for',
    lookRange: ['Range', 'does either eye stop short of the target?'],
    lookOver: ['Overshoot', 'does an eye shoot up or in when it should not?'],
    lookSym: ['Symptoms', 'double vision, or pain on moving the eyes.'],
    keyAria: 'Grading key', keyTitle: 'Grading key',
    key0: 'full, smooth movement', key1: 'slight to moderate underaction', key3: 'marked; −4 cannot pass the midline', keyPlus: 'overaction, same scale', keyUntouched: 'not changed: recorded as full',
    chartTitle: 'Motility chart',
    answerToSee: 'Answer the question to see the explanation.',
    // ── convergence: steps
    convTitle: 'Near point of convergence',
    convTutEyebrow: 'Convergence & accommodation',
    stepBreak: 'Bring the target in until one eye drifts out',
    detailBreak: 'Hold Approach (or ←) at a steady 2–5 cm per second. When one eye turns outward and the patient sees double, press Mark break point.',
    stepRecover: 'Move the target away until the eyes are straight again',
    detailRecover: 'Hold Retreat (or →) slowly until the eye swings back in and the patient sees one target again, then press Mark recovery point.',
    stepAmp: 'Bring the letters in until they stay blurred',
    detailAmp: (covered: string) => `Push-up with ${covered} covered. Bring the letters in slowly until they stay blurred, then press Mark blur point.`,
    remeasure: (eye: string) => `Measure ${eye} again`,
    actBreak: 'Mark break point', actRecover: 'Mark recovery point', actBlur: 'Mark blur point',
    blockedFused: 'Both eyes are still fused. Keep bringing the target in.',
    blockedOut: 'One eye is still out. Move the target away slowly.',
    convSteps: [
      { title: 'Bring the target in slowly', body: 'Hold Approach (or the left arrow) to slide the accommodative target toward the nose at a steady 2–5 cm per second. Too fast and you will overshoot the true break.', keys: ['← hold', 'Drag'] },
      { title: 'Break, then recovery', body: 'Watch both eyes. When one drifts outward the patient sees double: mark the break point. Then retreat slowly until the eye swings back in and single vision returns: mark the recovery point. Each is its own step, named on the button.', keys: ['B', 'Space'] },
      { title: 'Push-up amplitude', body: 'Cover one eye and bring a line of small letters toward it until they stay blurred: that near point gives the amplitude of accommodation in dioptres (100 ÷ cm). Mark it, then go to the other eye.', keys: ['OD', 'OS'] },
    ],
    sayDouble: 'Double! Now I see two targets.',
    saySingle: 'It is single again.',
    sayBlur: 'It is starting to blur.',
    stateAccom: 'accommodating', stateDrift: 'drifting', stateFused: 'fused',
    paceStill: 'still', paceFast: 'too fast', paceSlow: 'slow', paceGood: 'good pace',
    rulerAria: 'Ruler',
    rulerEye: 'eye', rulerNose: 'nose',
    sliderAria: 'Target distance in centimetres',
    approachAria: 'Hold to bring the target toward the nose (left arrow)',
    retreatAria: 'Hold to move the target away (right arrow)',
    approach: 'Approach', retreat: 'Retreat', repeat: 'Repeat',
    measAria: 'Measurements',
    planView: 'Plan view',
    liveTarget: 'Target', liveDemand: 'Demand', liveEyes: 'Eyes',
    measTitle: 'Measurements',
    mBreak: 'NPC break', mRecovery: 'NPC recovery', mAmpOD: 'Amplitude OD', mAmpOS: 'Amplitude OS',
    gaugeNormal: '6 cm normal', gaugeReceded: '10 receded',
    norms: (age: number, avg: string, min: string | null) => `Expected amplitude for ${age}: about ${avg} D (${min != null ? `minimum ${min} D` : 'no minimum expected at this age'}). Keys:`,
    normsKeys: [['←', ' approach (toward the nose), '], ['→', ' retreat, Shift = slower, '], ['B', ' or '], ['Space', ' marks, '], ['R', ' repeats.']] as [string, string][],
    cmp: { you: 'You', actual: 'Actual', ampOf: (e: string) => `Amplitude ${e}`, notMeasured: 'not measured' },
    cm: (n: string) => `${n} cm`,
    planDrifting: 'eye drifting out',
    planConv: (deg: string) => `${deg}° convergence`,
  },
  he: {
    skip: 'דילוג',
    next: 'הבא',
    startExamining: 'מתחילים לבדוק',
    recognition: 'אתגר זיהוי',
    correct: 'נכון. ',
    notQuite: 'כמעט. ',
    techniqueSuffix: '% טכניקה',
    controls: 'בקרות',
    motTitle: 'תנועות עיניים',
    stepSweep: 'העבירו את השרביט בכל תשעת המצבים',
    detailSweep: (left: string[]) => {
      const n = left.length;
      if (n === 9) return 'שהו עם השרביט על כל נקודה עד שמופיע בה וי (כחצי שנייה). עקבו אחרי שתי העיניים.';
      if (n === 1) return `נותר מצב אחד: ${left[0]}. שהו עליו עם השרביט עד שמופיע בו וי.`;
      if (n <= 4) return `נותרו ${n} מצבים: ${left.join(', ')}. שהו על כל אחד מהם עד שמופיע בו וי.`;
      return `נותרו ${n} מצבים. שהו עם השרביט על כל נקודה שעדיין אין בה וי.`;
    },
    stepGrade: 'דרגו רק תנועה לא תקינה',
    detailGrade: (n: number) => (n === 0
      ? 'אם עין נעצרה מוקדם או חרגה, לחצו על המצב ודרגו אותו. אם כל התנועות מלאות, פשוט רשמו את הממצאים.'
      : `${n === 1 ? 'מצב אחד דורג' : `${n} מצבים דורגו`}. לחצו על מצב לא תקין נוסף, או רשמו את הממצאים. מצבים שלא נגעתם בהם נרשמים כתקינים (0).`),
    valGraded: (n: number) => (n === 0 ? 'הכול תקין' : n === 1 ? 'מצב אחד דורג' : `${n} דורגו`),
    gradeWhy: 'כדי לדרג מצב, לחצו עליו בטבלת OD או OS. הכול תקין? אין צורך לגעת בטבלאות.',
    motSteps: [
      { title: 'מובילים את העיניים לאורך ה-H', body: 'גררו את שרביט האור, או השתמשו בחצים, אל תשעת מצבי המבט: ישר קדימה, ימינה, שמאלה, למעלה, למטה וארבעת האלכסונים. שהו על כל נקודה כחצי שנייה, עד שיופיע בה וי, כדי שהמטופל יספיק לעקוב.', keys: ['גרירה', '← ↑ → ↓', '1–9'] },
      { title: 'עוקבים אחרי שתי העיניים, ומקשיבים', body: 'שתי העיניים צריכות לנוע יחד, חלק ובטווח מלא. שימו לב לעין שנעצרת מוקדם מדי (תת-פעילות) או חורגת מהמטרה (יתר-פעילות), ולכל כפל ראייה או כאב שהמטופל מדווח עליהם.', keys: ['עיניים', 'מטופל'] },
      { title: 'מדרגים רק מה שלא תקין', body: 'כל מצב מתחיל כתקין (0) ונרשם כתקין, אלא אם שניתם אותו. אם עין נעצרה מוקדם או חרגה, לחצו על המצב בטבלת OD או OS ובחרו דירוג: מ-−1 עד −4 תת-פעילות, ו-+1 עד +4 יתר-פעילות. אם כל התנועות מלאות, פשוט רשמו את הממצאים.', keys: ['+', '−', '0'] },
    ],
    dip: { horizontal: 'אחד ליד השני', vertical: 'אחד מעל השני', oblique: 'באלכסון' },
    sawTwo: (how: string) => `אני רואה כפול! ${how}.`,
    painSay: 'אוי, כואב לי כשהעיניים זזות לכיוון הזה.',
    straightAhead: 'ישר קדימה',
    nodeNames: { upRight: 'למעלה וימינה', up: 'למעלה', upLeft: 'למעלה ושמאלה', right: 'ימינה', primary: 'ישר קדימה', left: 'שמאלה', downRight: 'למטה וימינה', down: 'למטה', downLeft: 'למטה ושמאלה' },
    chartAria: (right: boolean) => `טבלת תנועות עין ${right ? 'ימין' : 'שמאל'}`,
    eyeName: (right: boolean) => (right ? 'עין ימין' : 'עין שמאל'),
    cellAria: (eye: string, name: string, grade: string, changed: boolean) => (changed ? `${eye}, מבט ${name}, דורג ${grade}` : `${eye}, מבט ${name}, תקין, לא שונה`),
    youGraded: (g: string) => `אתם ${g}`,
    capR: 'מבט ימינה', capL: 'מבט שמאלה',
    stageAria: 'שרביט קיבוע. החצים מזיזים אותו בין מצבי המבט, החזקה סורקת; המקשים 1 עד 9 קופצים ישר למצב.',
    kbdStep: 'צעד', kbdHold: 'החזקה = סריקה', kbdJump: 'קפיצה',
    patientsRight: 'ימין המטופל', patientsLeft: 'שמאל המטופל',
    panelAria: 'טבלת תנועות עיניים',
    gradeAria: 'דירוג',
    gradeBtnAria: (g: string) => `דירוג ${g}`,
    selLabel: (eye: string, name: string) => `${eye} · מבט ${name}`,
    under: 'תת-פעילות', full: 'תקין', over: 'יתר-פעילות',
    reportsAria: 'דיווחי המטופל', reportsTitle: 'מה המטופל מדווח',
    reportsEmpty: 'עדיין כלום. כפל ראייה או כאב בתנועת העיניים יופיעו כאן, עם מצב המבט שבו זה קרה.',
    lookAria: 'על מה להסתכל', lookTitle: 'על מה מסתכלים',
    lookRange: ['טווח', 'האם אחת העיניים נעצרת לפני המטרה?'],
    lookOver: ['חריגה', 'האם עין חורגת למעלה או פנימה בלי סיבה?'],
    lookSym: ['תסמינים', 'כפל ראייה, או כאב בתנועת העיניים.'],
    keyAria: 'מקרא דירוג', keyTitle: 'מקרא דירוג',
    key0: 'תנועה מלאה וחלקה', key1: 'תת-פעילות קלה עד בינונית', key3: 'בולטת; ב-−4 העין לא חוצה את קו האמצע', keyPlus: 'יתר-פעילות, באותה סקאלה', keyUntouched: 'לא שונה: נרשם כתקין',
    chartTitle: 'טבלת תנועות עיניים',
    answerToSee: 'עונים על השאלה, ואז רואים את ההסבר.',
    convTitle: 'נקודת התכנסות קרובה',
    convTutEyebrow: 'התכנסות ואקומודציה',
    stepBreak: 'קרבו את המטרה עד שעין אחת סוטה החוצה',
    detailBreak: 'החזיקו ״קירוב״ (או ←) בקצב קבוע של 2–5 ס״מ לשנייה. כשעין אחת סוטה החוצה והמטופל רואה כפול, לחצו ״סמנו נקודת שבירה״.',
    stepRecover: 'הרחיקו את המטרה עד שהעיניים שוב ישרות',
    detailRecover: 'החזיקו ״התרחקות״ (או →) לאט עד שהעין חוזרת פנימה והמטופל שוב רואה מטרה אחת, ואז לחצו ״סמנו נקודת התאוששות״.',
    stepAmp: 'קרבו את האותיות עד שהן נשארות מטושטשות',
    detailAmp: (covered: string) => `בשיטת push-up, כש־${covered} מכוסה. קרבו את האותיות לאט עד שהן נשארות מטושטשות, ואז לחצו ״סמנו נקודת טשטוש״.`,
    remeasure: (eye: string) => `מדדו שוב את ${eye}`,
    actBreak: 'סמנו נקודת שבירה', actRecover: 'סמנו נקודת התאוששות', actBlur: 'סמנו נקודת טשטוש',
    blockedFused: 'שתי העיניים עדיין מאוחדות. המשיכו לקרב את המטרה.',
    blockedOut: 'אחת העיניים עדיין בחוץ. הרחיקו את המטרה לאט.',
    convSteps: [
      { title: 'מקרבים את המטרה לאט', body: 'החזיקו ״קירוב״ (או את החץ השמאלי) כדי להזיז את מטרת האקומודציה לעבר האף בקצב קבוע של 2–5 ס״מ לשנייה. מהר מדי, ותחמיצו את נקודת השבירה האמיתית.', keys: ['← החזקה', 'גרירה'] },
      { title: 'שבירה, ואז התאוששות', body: 'עקבו אחרי שתי העיניים. כשאחת סוטה החוצה המטופל רואה כפול: סמנו את נקודת השבירה. אחר כך התרחקו לאט עד שהעין חוזרת פנימה והראייה שוב בודדת: סמנו את נקודת ההתאוששות. כל אחת מהן היא שלב נפרד, ושמו כתוב על הכפתור.', keys: ['B', 'רווח'] },
      { title: 'משרעת בשיטת ה-push-up', body: 'כסו עין אחת וקרבו אליה שורת אותיות קטנות עד שהן נשארות מטושטשות: הנקודה הזו נותנת את משרעת האקומודציה בדיופטר (100 ÷ ס״מ). סמנו אותה, ועברו לעין השנייה.', keys: ['OD', 'OS'] },
    ],
    sayDouble: 'כפול! עכשיו אני רואה שתי מטרות.',
    saySingle: 'שוב רואה אחת.',
    sayBlur: 'זה מתחיל להיטשטש.',
    stateAccom: 'מבצעות אקומודציה', stateDrift: 'אחת סוטה', stateFused: 'מאוחדות',
    paceStill: 'עומד', paceFast: 'מהר מדי', paceSlow: 'איטי', paceGood: 'קצב טוב',
    rulerAria: 'סרגל',
    rulerEye: 'עין', rulerNose: 'אף',
    sliderAria: 'מרחק המטרה בסנטימטרים',
    approachAria: 'החזיקו כדי לקרב את המטרה לאף (חץ שמאלי)',
    retreatAria: 'החזיקו כדי להרחיק את המטרה (חץ ימני)',
    approach: 'קירוב', retreat: 'התרחקות', repeat: 'שוב',
    measAria: 'מדידות',
    planView: 'מבט מלמעלה',
    liveTarget: 'מטרה', liveDemand: 'דרישה', liveEyes: 'עיניים',
    measTitle: 'מדידות',
    mBreak: 'NPC, שבירה', mRecovery: 'NPC, התאוששות', mAmpOD: 'משרעת OD', mAmpOS: 'משרעת OS',
    gaugeNormal: '6 ס״מ תקין', gaugeReceded: '10 רחוק',
    norms: (age: number, avg: string, min: string | null) => `משרעת צפויה בגיל ${age}: כ-${avg} D (${min != null ? `מינימום ${min} D` : 'אין מינימום צפוי בגיל הזה'}). מקשים:`,
    normsKeys: [['←', ' קירוב (לעבר האף), '], ['→', ' התרחקות, Shift = לאט יותר, '], ['B', ' או '], ['רווח', ' מסמנים, '], ['R', ' חוזרים.']] as [string, string][],
    cmp: { you: 'אתם', actual: 'בפועל', ampOf: (e: string) => `משרעת ${e}`, notMeasured: 'לא נמדד' },
    cm: (n: string) => `${n} ס״מ`,
    planDrifting: 'העין סוטה החוצה',
    planConv: (deg: string) => `התכנסות ${deg}°`,
  },
});


export const MOTILITY_TEXT: MiniGameText = {
  title: 'תנועות עיניים',
  instructions: 'מובילים את העיניים לאורך ה-H: תשעה מצבי מבט. שימו לב לעין שנעצרת מוקדם מדי או חורגת, הקשיבו לדיווח על כפל ראייה וכאב, ואז דרגו כל עין בטבלה.',
  teaches: [
    'בודקים ורסיות בתשעת מצבי המבט האבחנתיים; אם הן לא שוות, בודקים דוקציות',
    'תת-פעילות מדורגת מ-−1 עד −4, יתר-פעילות מ-+1 עד +4',
    'שיתוק עצב VI: ליקוי בהרחקה ואזוטרופיה, החמורים ביותר במבט לכיוון העין החלשה',
    'שיתוק עצב IV: העין הפגועה גבוהה יותר ולא יורדת בהקרבה; האלכסוני התחתון בפעילות יתר',
    'שיתוק עצב III: עין למטה ולחוץ עם צניחת עפעף, ± אישון רחב (חירום אם האישון מעורב)',
    'כאב בתנועת עיניים עם דוקציות מלאות מרמז על דלקת בעצב הראייה',
  ],
};

export const CONVERGENCE_TEXT: MiniGameText = {
  title: 'נקודת התכנסות קרובה',
  instructions: 'הזיזו את המטרה לעבר האף בקצב קבוע ולחצו ״שבירה״ ברגע שעין אחת סוטה החוצה; התרחקו עד ההתאוששות. אחר כך בדקו משרעת אקומודציה בשיטת push-up.',
  teaches: [
    'NPC: שבירה עד 5–6 ס״מ והתאוששות עד 7 ס״מ הם תקינים; מעבר ל-10 ס״מ נחשב רחוק מהרגיל',
    'מזיזים את המטרה בקצב של כ-2–5 ס״מ לשנייה: מהר יותר נותן שבירה קרובה ולא מדויקת',
    'אי-ספיקת התכנסות: NPC רחוק, אקסופוריה גדולה יותר בקרוב, ויכולת מופחתת של ורגנס חיובי',
    'משרעת אקומודציה = 100 ÷ הנקודה הקרובה (ס״מ); ממוצע הופשטטר 18.5 − 0.3 × גיל',
    'הבדל גדול במשרעת בין שתי העיניים הוא דגל אדום (עצב III, אישון אדי, תרופות)',
  ],
};

// ───────────────────────── pure text helpers (take a locale)
const T = (locale: Locale) => pickStrings(S, locale);

export const nodeName = (id: string, locale: Locale): string => (T(locale).nodeNames as Record<string, string>)[id] ?? id;

/** Make a chart/finding string safe inside Hebrew text (signs, units, Latin runs). */
export const fixBidi = (s: string, locale: Locale): string => (locale === 'he' ? isolateLtrRuns(s) : s);

export interface PatternLike { id: string; eye?: Eye; chart: string; label: string }

const SIDE_HE = (e: Eye) => (e === 'OD' ? 'ימין' : 'שמאל');
/** Chart wording for a motility pattern in the edition language (English passes through). */
export function patternChart(p: PatternLike, locale: Locale): string {
  if (locale !== 'he') return p.chart;
  const e = p.eye ?? 'OD';
  switch (p.id) {
    case 'cn3': return `כמה שרירים ישרים חלשים ב־${e}: הגבלה בהקרבה, בהגבהה ובהנמכה`;
    case 'cn4': return `ליקוי בהנמכה בהקרבה ב־${e}, עם פעילות יתר של האלכסוני התחתון`;
    case 'cn6': return `ליקוי בהרחקה ב־${e}`;
    case 'restrictive': return `הגבלה בהגבהה ב־${e} (בכל מבטי המעלה)`;
    case 'pain': return 'תנועות מלאות; כאב בתנועת עיניים';
    default: return 'מלאות, חלקות ושוות';
  }
}
/** Clinical label (practice answers and challenge options), without capitalisation. */
export function patternLabel(p: PatternLike, locale: Locale): string {
  if (locale !== 'he') return p.label;
  const side = p.eye ? `בעין ${SIDE_HE(p.eye)}` : '';
  switch (p.id) {
    case 'cn3': return `שיתוק עצב III (אוקולומוטור) ${side}`;
    case 'cn4': return `שיתוק עצב IV (טרוכליארי) ${side}`;
    case 'cn6': return `שיתוק עצב VI (אבדוקנס) ${side}`;
    case 'restrictive': return `מגבלת הגבהה רסטריקטיבית ${side} (למשל מחלת עיניים תירואידית או שבר בקרקעית ארובת העין)`;
    case 'pain': return 'תנועות מלאות עם כאב בתנועת עיניים (תבנית של דלקת בעצב הראייה)';
    default: return 'תנועתיות מלאה (ללא שיתוק)';
  }
}

export const HE_TEACH: Record<string, (e: string) => string> = {
  cn6: (e) => `ה-${e} לא מצליחה להרחיק: חולשה של השריר הישר הצידי. האזוטרופיה וכפל הראייה האופקי החמורים ביותר במבט לכיוון הצד החלש וברחוק; הפנים מסתובבות לרוב לצד העין המשותקת כדי להחזיק את העיניים ישרות.`,
  cn4: (e) => `ה-${e} גבוהה יותר ולא יורדת בהקרבה (אלכסוני עליון), ולכן האלכסוני התחתון בפעילות יתר. הכפל האנכי החמור ביותר במבט למטה ופנימה, כמו בקריאה; המטופלים מטים את הראש הרחק מהעין ההיפרטרופית.`,
  cn3: () => `עין למטה ולחוץ עם צניחת עפעף: הקרבה, הגבהה והנמכה אבודות (MR, SR, IR, IO) בעוד הישר הצידי והאלכסוני העליון עדיין עובדים. אישון רחב ולא מגיב מרמז על לחץ (מפרצת): חירום באותו יום.`,
  restrictive: () => `ההגבהה נכשלת בכל מבטי המעלה: העין כבולה, לא משותקת. חשבו על מחלת עיניים תירואידית (שריר ישר תחתון מתוח) או שבר בקרקעית ארובת העין; מבחן דוקציה כפויה יהיה חיובי.`,
  pain: () => `הדוקציות מלאות אבל תנועת העיניים כואבת: דלקת רטרובולברית בעצב הראייה (נדן העצב מושך את העצב הדלוק). בדקו ראיית צבעים, אישונים (RAPD) ושדות ראייה.`,
  normal: () => `ורסיות חלקות, מלאות ושוות בכל תשעת המצבים: אין תת- או יתר-פעילות, ואין כפל ראייה.`,
};

export const HE_CONV_LABEL: Record<string, string> = {
  normal: 'נקודת התכנסות קרובה תקינה ומשרעת אקומודציה שמתאימה לגיל.',
  ci: 'נקודת התכנסות קרובה רחוקה מהרגיל (תבנית של אי-ספיקת התכנסות).',
  ai: 'משרעת אקומודציה נמוכה לגיל (אי-ספיקת אקומודציה).',
  both: 'NPC רחוק יחד עם אקומודציה מופחתת.',
};
export const HE_CONV_TEACH: Record<string, string> = {
  normal: 'שבירה ב-6 ס״מ או קרוב יותר, התאוששות עד כ-7 ס״מ, ומשרעת קרובה לערך הופשטטר (18.5 − 0.3 × גיל).',
  ci: 'שבירה מעבר ל-10 ס״מ והתאוששות רחוקה עוד יותר; בדרך כלל אקסופוריה גדולה יותר בקרוב. מטפלים באימון ורגנס, ושוקלים פריזמה לקרוב.',
  ai: 'משרעת נמוכה בבירור ממינימום הופשטטר (15 − 0.25 × גיל) עם NPC תקין. לפני שקוראים לזה אידיופטי, בדקו שבירה, תרופות ומצב בריאותי כללי.',
  both: 'שתי המערכות חלשות: במטופל צעיר חשבו על חבלת ראש, תרופות, מונונוקלאוזיס או מחלה נוירולוגית, וחפשו סימן באישון או בתנועתיות.',
};

export const HE_CHALLENGE_Q = { motility: 'מה מסביר הכי טוב את תנועות העיניים האלה?', conv: 'איזו קביעה מתאימה ביותר לשתי המדידות האלה?' };

export const HE_POSTURE: Record<string, string> = {
  'turn-left': 'סיבוב פנים שמאלה', 'turn-right': 'סיבוב פנים ימינה', 'tilt-left': 'הטיית ראש שמאלה',
  'tilt-right': 'הטיית ראש ימינה', 'chin-down': 'סנטר למטה', 'chin-up': 'סנטר למעלה',
};
export const HE_DIPLOPIA: Record<string, string> = { horizontal: 'אופקית (זו לצד זו)', vertical: 'אנכית (זו מעל זו)', oblique: 'אלכסונית' };
