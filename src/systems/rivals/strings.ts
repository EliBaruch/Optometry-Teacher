/**
 * Rivals copy. English is the source of truth; the Hebrew edition is written natively.
 * The Hebrew colleagues have Israeli names and voices: a smug brilliant one, a meticulous one,
 * a lightning-fast one, a kind mentor and an eager first-year resident.
 */
import { defineStrings, pickStrings, type Locale, type Urgency } from '@core';
import type { Rival, RivalId } from './roster';

const heJoin = (names: string[]) => (names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} ו${names[names.length - 1]}`);
const hePts = (n: number) => `${n.toLocaleString('en')} נק׳`;
const heTests = (n: number) => (n === 1 ? 'בדיקה אחת' : `${n} בדיקות`);
const hePatients = (n: number) => (n === 1 ? 'מטופל אחד' : `${n} מטופלים`);
// Countdown units as Hebrew says them ("יום אחד", "יומיים", "3 ימים"; "שעה", "שעתיים"; "דקה", "שתי דקות").
const heDays = (n: number) => (n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : `${n} ימים`);
const heHours = (n: number) => (n === 1 ? 'שעה' : n === 2 ? 'שעתיים' : `${n} שעות`);
const heMinutes = (n: number) => (n === 1 ? 'דקה' : n === 2 ? 'שתי דקות' : `${n} דקות`);
/** "ו" joins a word directly ("ושעתיים") and a number with a hyphen ("ו-5 שעות"). */
const heAnd = (phrase: string) => (/^\d/.test(phrase) ? `ו-${phrase}` : `ו${phrase}`);
const heTimeLeft = (d: number, h: number, m: number) => {
  if (d > 0) return h > 0 ? `${heDays(d)} ${heAnd(heHours(h))}` : heDays(d);
  if (h > 0) return m > 0 ? `${heHours(h)} ${heAnd(heMinutes(m))}` : heHours(h);
  return heMinutes(Math.max(1, m));
};

export const S = defineStrings({
  en: {
    name: 'Rivals',
    // hub tile & badge
    hubTitle: 'Rivals',
    hubSubtitle: 'Your colleagues, this week’s board',
    badgeNew: 'NEW WEEK',
    // generic
    you: 'You',
    youAria: 'You',
    now: 'Now',
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    ordinal: (n: number) => {
      const s = ['th', 'st', 'nd', 'rd'];
      const v = n % 100;
      return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
    },
    weekN: (n: number) => `Week ${n}`,
    pts: (n: number) => `${n.toLocaleString('en')} pts`,
    timeLeft: (d: number, h: number, m: number) => (d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${Math.max(1, m)}m`),
    // mini standing
    miniJoin: 'Colleagues board: finish a patient to join this week',
    miniGap: (rank: number, n: number, gap: number, short: string) => `Colleagues board: #${rank} of ${n}, ${gap.toLocaleString('en')} pts to pass ${short}`,
    miniTop: (n: number) => `Colleagues board: top of ${n} this week`,
    miniAriaExam: (hint: string) => `${hint}. Opens after this patient.`,
    miniAriaOpen: (hint: string) => `${hint}. Open the board.`,
    popRank: (rank: number, n: number) => `#${rank} of ${n}`,
    popNot: 'Not on the board yet',
    popGap: (gap: number, short: string) => `${gap.toLocaleString('en')} pts to pass ${short}`,
    popLead: 'Leading the ward',
    popJoin: 'Finish this patient to join',
    popNote: 'The full board opens after this patient.',
    // hub card
    hubAria: (joined: boolean, rank: number, n: number) => `Rivals: ${joined ? `you are #${rank} of ${n}` : 'join this week by finishing a patient'}. Open the board.`,
    hubEyebrow: (week: number) => `Rivals · Week ${week}`,
    hubYoure: 'You\'re ',
    hash: '#',
    hubOf: (n: number) => `of ${n}`,
    hubBoard: 'Colleagues board',
    hubSpark: 'This week\'s points',
    hubJoin: 'Finish a patient to join the race',
    hubPass: (short: string, n: number) => `Pass ${short} with **${n}** pts`,
    hubLeading: 'Leading the ward',
    // profile section
    eyebrow: 'Rivals',
    profileTitle: 'Among colleagues',
    statThisWeek: 'This week',
    statBestFinish: 'Best finish',
    statWeeks: 'Weeks on the board',
    statH2h: 'Head-to-head this week',
    openBoardAria: 'Open the colleagues board',
    viewBoard: 'View the board',
    // run card
    runTitle: 'This shift on the colleagues board',
    runPoints: (cases: number) => `board points from ${cases} ${cases === 1 ? 'patient' : 'patients'}`,
    runJoined: (n: number) => `joined the board of ${n}`,
    runUp: (moved: number) => `up ${moved} ${moved === 1 ? 'place' : 'places'} this shift`,
    runBusy: 'the ward was busy too',
    runHeld: 'held your place',
    runBest: (n: number) => `${n === 1 ? 'patient' : 'patients'} with the best work-up on the ward`,
    runPassed: (names: string) => `You passed ${names} this shift.`,
    // results panel
    resEyebrow: 'Rivals',
    resTitle: 'How your colleagues did on this patient',
    resPtsTitle: 'Weekly board points',
    headBest: 'Best work-up on the ward',
    headMost: (beaten: number, n: number) => `You out-scored ${beaten} of ${n} colleagues`,
    headSome: (beaten: number, n: number) => `You out-scored ${beaten} of ${n}. Their slips below are worth a look`,
    headLessons: 'A strong ward today. Their slips below are free lessons',
    headCompare: 'A strong ward today. Compare your route with theirs',
    dxCorrect: 'Correct diagnosis',
    dxCalled: (name: string, _who?: 'm' | 'f' | 'you') => `Called it ${name}`,
    dxMissed: (_who?: 'm' | 'f' | 'you') => 'Missed the diagnosis',
    timeTitle: 'Time to diagnosis',
    gradeAria: (g: string) => `Grade ${g}`,
    pointsAria: (n: number) => `${n} points`,
    teachingPoint: 'Teaching point',
    pathYour: 'Your work-up',
    pathRun: 'Tests run',
    pathCount: (n: number) => `${n} ${n === 1 ? 'test' : 'tests'}`,
    pathShow: 'Show names.',
    pathHide: 'Hide names.',
    pathYourRoute: 'Your route · ',
    // scene
    sceneTitle: 'Rivals',
    sceneEyebrow: (div: string, week: number) => `${div} · Week ${week}`,
    divisions: ['Spark Division', 'Prism Division', 'Aurora Division'],
    yourPlace: 'Your place this week',
    heroOf: (n: number) => `of ${n}`,
    heroNone: 'Not on the board yet',
    boardPoints: 'board points',
    nextJoin: 'Finish any patient to take your place among your colleagues.',
    nextPass: (short: string, n: number) => `Pass __${short}__ with **${n}** more points — a clean, focused work-up earns the most.`,
    nextLead: 'You lead the ward. Keep the standard high.',
    chipPatients: (n: number) => `${n} patients`,
    chipCorrect: (c: number, n: number) => `${c}/${n} correct`,
    chipFullTitle: 'Patients today that earn full board points',
    chipFull: (n: number, max: number) => `${n}/${max} full-credit today`,
    chipResetsTitle: 'The board resets every Monday',
    chipResets: (left: string) => `Resets in ${left}`,
    sparkAria: 'Points across the week for you and each colleague',
    lastBoard: (year: string, week: string, rank: number, field: number, pts: number) =>
      `Last board (${year}, week ${week}): you finished ${S_ORD_EN(rank)} of ${field} with ${pts.toLocaleString('en')} pts.`,
    bestEver: (rank: number) => ` Best ever: ${S_ORD_EN(rank)}.`,
    boardEyebrow: 'Weekly board',
    standings: 'Standings',
    boardNote: (n: number) =>
      `Points come from the quality of each work-up — diagnosis, triage, essential tests and technique. After ${n} patients a day they count at a gentler rate, so short daily sessions go furthest.`,
    cardsAria: 'Colleague profiles',
    backToClinic: 'Back to the clinic',
    youPlayer: (name: string) => `You${name ? ` · ${name}` : ''}`,
    patientsWeek: (n: number) => `${n} patients this week`,
    h2hTitle: 'Head-to-head on shared patients this week',
    rowAria: (name: string, rank: string, pts: number) => `${name}, ${rank} with ${pts} points. Show profile.`,
    traits: {
      accuracy: ['Still learning', 'Solid', 'Sharp', 'Exceptional'],
      pace: ['Unhurried', 'Steady', 'Quick', 'Very fast'],
      thoroughness: ['Focused', 'Selective', 'Thorough', 'Exhaustive'],
    },
    traitsF: {
      accuracy: ['Still learning', 'Solid', 'Sharp', 'Exceptional'],
      pace: ['Unhurried', 'Steady', 'Quick', 'Very fast'],
      thoroughness: ['Focused', 'Selective', 'Thorough', 'Exhaustive'],
    },
    statAccuracy: 'Diagnostic accuracy',
    statPace: 'Pace',
    statThorough: 'Thoroughness',
    signature: (label: string) => `Signature · ${label}`,
    classicSlip: (label: string) => `Classic slip · ${label}`,
    boardPosition: 'Board position',
    h2hFoot: (w: number, l: number, short: string) => `Head-to-head this week: **${w}–${l}** ${w > l ? 'to you' : w < l ? `to ${short}` : '— level'}`,
    noShared: 'No shared patients yet this week',
    // sim text
    simSkipMisled: (skip: string, mimic: string, dx: string, _f: boolean) => `Skipped ${skip}, called it ${mimic} and missed the ${dx}.`,
    simSkipSafe: (skip: string, _f: boolean) => `Skipped ${skip}. Right diagnosis, but an incomplete work-up.`,
    simOverText: (list: string, _f: boolean) => `Added ${list} “to be safe”. Right answer, but slower and less focused.`,
    simOverLesson: 'Each test should answer a question you are actually asking.',
    simUnderText: (booked: string, needed: string) => `Right diagnosis, but booked it as ${booked}. This patient needed ${needed}.`,
    simAnchorText: (mimic: string, talked: string, dx: string, _f: boolean) => `Settled on ${mimic} from the history${talked}. It was ${dx}.`,
    simTalked: (noun: string, _f: boolean) => ` and talked past the ${noun} findings`,
    simMisread: (mimic: string, dx: string, _f: boolean) => `Called it ${mimic}. It was ${dx}.`,
    simForgot: (skip: string, _f: boolean) => `Forgot ${skip}. Right diagnosis, incomplete work-up.`,
    simBookedDown: (booked: string, needed: string) => `booked it as ${booked}. This patient needed ${needed}.`,
    simBookedUp: (booked: string, right: string) => `booked it as ${booked} when ${right} was right.`,
    simAlso: (text: string, booked: string) => `${text} Also ${booked}`,
    simRightBut: (booked: string) => `Right diagnosis, but ${booked}`,
    simOverTriage: 'Over-triage is not free: it takes urgent slots from patients who need them, and worries this one.',
    listJoin: (names: string[]) => (names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`),
    // controller
    toastTop: (field: number) => `Last week's board is closed — you finished top of ${field}. A fresh week begins.`,
    toastPodium: (rank: number, field: number) => `Last week's board is closed — you finished #${rank} of ${field}. A fresh week begins.`,
    toastWeek: (cases: number, pts: number) => `Last week's board is closed — ${cases} patients and ${pts.toLocaleString('en')} pts of good work. A fresh week begins.`,
    weekReason: 'Weekly colleagues board',
    achTopTitle: 'Top of the Board',
    achTopDesc: 'Finish a week at the top of the colleagues board.',
    nudgeClose: (gap: number) => (gap <= 150 ? 'one sharp work-up closes that gap' : gap <= 320 ? 'a couple of focused work-ups will close it' : 'a few careful patients will reel them back in'),
    nudgeMsg: (short: string, gap: number, close: string, _f: boolean) => `${short} edged ahead by ${gap.toLocaleString('en')} pts. ${close[0]!.toUpperCase()}${close.slice(1)}.`,
    rewardBoard: 'Colleagues board',
    rewardBestLabel: 'Best work-up on the ward',
    rewardBestValue: '1st',
    achBestTitle: 'Best on the Ward',
    achBestDesc: 'Out-score every colleague on the same patient.',
    rewardPassed: (names: string[]) => (names.length === 1 ? `Passed ${names[0]}` : `Passed ${names.length} colleagues`),
    achPassTitle: 'Fresh Competition',
    achPassDesc: 'Overtake a colleague on the weekly board.',
    toastPassTop: (lead: string) => `You passed ${lead} — top of the board!`,
    toastPass: (names: string[], rank: number) => `You passed ${names.length === 1 ? names[0] : names.join(' and ')}! Now #${rank}.`,
  },
  he: {
    name: 'עמיתים',
    hubTitle: 'עמיתים',
    hubSubtitle: 'העמיתים שלכם, והלוח של השבוע',
    badgeNew: 'שבוע חדש',
    you: 'אתם',
    youAria: 'אתם',
    now: 'עכשיו',
    weekdays: ['ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳', 'א׳'],
    ordinal: (n: number) => `מקום ${n}`,
    weekN: (n: number) => `שבוע ${n}`,
    pts: (n: number) => hePts(n),
    timeLeft: heTimeLeft,
    miniJoin: 'לוח העמיתים: סיימו מטופל אחד וצטרפו לשבוע',
    miniGap: (rank: number, n: number, gap: number, short: string) => `לוח העמיתים: מקום ${rank} מתוך ${n}, ${hePts(gap)} לעקוף את ${short}`,
    miniTop: (n: number) => `לוח העמיתים: בראש מתוך ${n} השבוע`,
    miniAriaExam: (hint: string) => `${hint}. נפתח אחרי המטופל הזה.`,
    miniAriaOpen: (hint: string) => `${hint}. פתחו את הלוח.`,
    popRank: (rank: number, n: number) => `מקום ${rank} מתוך ${n}`,
    popNot: 'עוד לא על הלוח',
    popGap: (gap: number, short: string) => `${hePts(gap)} לעקוף את ${short}`,
    popLead: 'מובילים במחלקה',
    popJoin: 'סיימו את המטופל הזה כדי להצטרף',
    popNote: 'הלוח המלא ייפתח אחרי המטופל הזה.',
    hubAria: (joined: boolean, rank: number, n: number) => `עמיתים: ${joined ? `אתם במקום ${rank} מתוך ${n}` : 'סיימו מטופל אחד כדי להצטרף לשבוע'}. פתחו את הלוח.`,
    hubEyebrow: (week: number) => `עמיתים · שבוע ${week}`,
    hubYoure: 'אתם במקום ',
    hash: '',
    hubOf: (n: number) => `מתוך ${n}`,
    hubBoard: 'לוח העמיתים',
    hubSpark: 'הנקודות של השבוע',
    hubJoin: 'סיימו מטופל אחד וצטרפו למרוץ',
    hubPass: (short: string, n: number) => `עוד **${n}** נק׳ ועוקפים את ${short}`,
    hubLeading: 'מובילים במחלקה',
    eyebrow: 'עמיתים',
    profileTitle: 'בין עמיתים',
    statThisWeek: 'השבוע',
    statBestFinish: 'הסיום הכי טוב',
    statWeeks: 'שבועות על הלוח',
    statH2h: 'ראש בראש השבוע',
    openBoardAria: 'פתחו את לוח העמיתים',
    viewBoard: 'לצפייה בלוח',
    runTitle: 'המשמרת הזאת על לוח העמיתים',
    runPoints: (cases: number) => `נקודות לוח מ${hePatients(cases)}`,
    runJoined: (n: number) => `הצטרפתם ללוח של ${n}`,
    runUp: (moved: number) => `עליתם ${moved === 1 ? 'מקום אחד' : `${moved} מקומות`} במשמרת הזאת`,
    runBusy: 'גם במחלקה היה עמוס',
    runHeld: 'שמרתם על המקום',
    runBest: (n: number) => `${n === 1 ? 'מטופל' : 'מטופלים'} עם הבירור הכי טוב במחלקה`,
    runPassed: (names: string) => `במשמרת הזאת עקפתם את ${names}.`,
    resEyebrow: 'עמיתים',
    resTitle: 'איך העמיתים שלכם טיפלו במטופל הזה',
    resPtsTitle: 'נקודות לוח שבועיות',
    headBest: 'הבירור הטוב ביותר במחלקה',
    headMost: (beaten: number, n: number) => `ניצחתם ${beaten} מתוך ${n} עמיתים`,
    headSome: (beaten: number, n: number) => `ניצחתם ${beaten} מתוך ${n}. כדאי להציץ בטעויות שלהם למטה`,
    headLessons: 'מחלקה חזקה היום. הטעויות שלהם למטה הן שיעורים בחינם',
    headCompare: 'מחלקה חזקה היום. השוו את המסלול שלכם למסלול שלהם',
    dxCorrect: 'אבחנה נכונה',
    dxCalled: (name: string, who: 'm' | 'f' | 'you' = 'm') => (who === 'you' ? `קבעתם שזה ${name}` : who === 'f' ? `קבעה שזה ${name}` : `קבע שזה ${name}`),
    dxMissed: (who: 'm' | 'f' | 'you' = 'm') => (who === 'you' ? 'פספסתם את האבחנה' : who === 'f' ? 'פספסה את האבחנה' : 'פספס את האבחנה'),
    timeTitle: 'זמן עד אבחנה',
    gradeAria: (g: string) => `ציון ${g}`,
    pointsAria: (n: number) => `${n} נקודות`,
    teachingPoint: 'נקודה ללמידה',
    pathYour: 'הבירור שלכם',
    pathRun: 'בדיקות שבוצעו',
    pathCount: (n: number) => heTests(n),
    pathShow: 'הציגו שמות.',
    pathHide: 'הסתירו שמות.',
    pathYourRoute: 'המסלול שלכם · ',
    sceneTitle: 'עמיתים',
    sceneEyebrow: (div: string, week: number) => `${div} · שבוע ${week}`,
    divisions: ['ליגת הניצוץ', 'ליגת המנסרה', 'ליגת הזוהר'],
    yourPlace: 'המקום שלכם השבוע',
    heroOf: (n: number) => `מתוך ${n}`,
    heroNone: 'עוד לא על הלוח',
    boardPoints: 'נקודות לוח',
    nextJoin: 'סיימו מטופל אחד וקחו את המקום שלכם בין העמיתים.',
    nextPass: (short: string, n: number) => `עוד **${n}** נקודות ועוקפים את __${short}__. בירור נקי וממוקד מרוויח הכי הרבה.`,
    nextLead: 'אתם מובילים את המחלקה. שמרו על הרף גבוה.',
    chipPatients: (n: number) => hePatients(n),
    chipCorrect: (c: number, n: number) => `${c}/${n} נכונים`,
    chipFullTitle: 'מטופלים היום שמזכים בנקודות לוח מלאות',
    chipFull: (n: number, max: number) => `${n}/${max} בניקוד מלא היום`,
    chipResetsTitle: 'הלוח מתאפס פעם בשבוע',
    chipResets: (left: string) => `מתאפס בעוד ${left}`,
    sparkAria: 'נקודות לאורך השבוע, שלכם ושל כל עמית',
    lastBoard: (year: string, week: string, rank: number, field: number, pts: number) =>
      `הלוח הקודם (${year}, שבוע ${week}): סיימתם במקום ${rank} מתוך ${field} עם ${hePts(pts)}.`,
    bestEver: (rank: number) => ` השיא שלכם: מקום ${rank}.`,
    boardEyebrow: 'לוח שבועי',
    standings: 'דירוג',
    boardNote: (n: number) =>
      `הנקודות באות מאיכות הבירור: אבחנה, מיון, בדיקות חיוניות וטכניקה. אחרי ${hePatients(n)} ביום הן נספרות בקצב מתון יותר, אז מפגשים קצרים כל יום מביאים הכי רחוק.`,
    cardsAria: 'פרופילים של העמיתים',
    backToClinic: 'חזרה למרפאה',
    youPlayer: (name: string) => `אתם${name ? ` · ${name}` : ''}`,
    patientsWeek: (n: number) => `${hePatients(n)} השבוע`,
    h2hTitle: 'ראש בראש על מטופלים משותפים השבוע',
    rowAria: (name: string, rank: string, pts: number) => `${name}, ${rank} עם ${pts} נקודות. הציגו פרופיל.`,
    traits: {
      accuracy: ['עוד לומד', 'יציב', 'חד', 'יוצא דופן'],
      pace: ['לא ממהר', 'קצב יציב', 'מהיר', 'מהיר מאוד'],
      thoroughness: ['ממוקד', 'סלקטיבי', 'יסודי', 'ממצה'],
    },
    traitsF: {
      accuracy: ['עוד לומדת', 'יציבה', 'חדה', 'יוצאת דופן'],
      pace: ['לא ממהרת', 'בקצב יציב', 'מהירה', 'מהירה מאוד'],
      thoroughness: ['ממוקדת', 'סלקטיבית', 'יסודית', 'ממצה'],
    },
    statAccuracy: 'דיוק אבחנתי',
    statPace: 'קצב',
    statThorough: 'יסודיות',
    signature: (label: string) => `חתימה · ${label}`,
    classicSlip: (label: string) => `המעידה הקלאסית · ${label}`,
    boardPosition: 'מקום בלוח',
    h2hFoot: (w: number, l: number, short: string) => `ראש בראש השבוע: **${w}–${l}** ${w > l ? 'לטובתכם' : w < l ? `לטובת ${short}` : '— שוויון'}`,
    noShared: 'עוד אין מטופלים משותפים השבוע',
    simSkipMisled: (skip: string, mimic: string, dx: string, f: boolean) =>
      `${f ? 'דילגה' : 'דילג'} על ${skip}, ${f ? 'קבעה' : 'קבע'} שזה ${mimic} ו${f ? 'פספסה' : 'פספס'} את ${dx}.`,
    simSkipSafe: (skip: string, f: boolean) => `${f ? 'דילגה' : 'דילג'} על ${skip}. אבחנה נכונה, אבל בירור חסר.`,
    simOverText: (list: string, f: boolean) => `${f ? 'הוסיפה' : 'הוסיף'} ${list} ״ליתר ביטחון״. תשובה נכונה, אבל איטית וממוקדת פחות.`,
    simOverLesson: 'כל בדיקה צריכה לענות על שאלה שבאמת שואלים.',
    simUnderText: (booked: string, needed: string) => `אבחנה נכונה, אבל התור נקבע כ${booked}. המקרה דרש ${needed}.`,
    simAnchorText: (mimic: string, talked: string, dx: string, f: boolean) => `${f ? 'ננעלה' : 'ננעל'} על ${mimic} כבר מהאנמנזה${talked}. בפועל: ${dx}.`,
    simTalked: (noun: string, f: boolean) => ` ${f ? 'והתעלמה' : 'והתעלם'} מממצאי ${noun}`,
    simMisread: (mimic: string, dx: string, f: boolean) => `${f ? 'קבעה' : 'קבע'} שזה ${mimic}. בפועל: ${dx}.`,
    simForgot: (skip: string, f: boolean) => `${f ? 'שכחה' : 'שכח'} את ${skip}. אבחנה נכונה, בירור חסר.`,
    simBookedDown: (booked: string, needed: string) => `התור נקבע כ${booked}. המקרה דרש ${needed}.`,
    simBookedUp: (booked: string, right: string) => `התור נקבע כ${booked}, במקום כ${right}.`,
    simAlso: (text: string, booked: string) => `${text} בנוסף, ${booked}`,
    simRightBut: (booked: string) => `אבחנה נכונה, אבל ${booked}`,
    simOverTriage: 'מיון דחוף מדי גם עולה: הוא תופס תורים דחופים ממטופלים שזקוקים להם, ומלחיץ את המטופל.',
    listJoin: heJoin,
    toastTop: (field: number) => `הלוח של שבוע שעבר נסגר: סיימתם בראש מתוך ${field}. שבוע חדש מתחיל.`,
    toastPodium: (rank: number, field: number) => `הלוח של שבוע שעבר נסגר: סיימתם במקום ${rank} מתוך ${field}. שבוע חדש מתחיל.`,
    toastWeek: (cases: number, pts: number) => `הלוח של שבוע שעבר נסגר: ${hePatients(cases)} ו-${hePts(pts)} של עבודה טובה. שבוע חדש מתחיל.`,
    weekReason: 'לוח העמיתים השבועי',
    achTopTitle: 'בראש הלוח',
    achTopDesc: 'סיימו שבוע בראש לוח העמיתים.',
    nudgeClose: (gap: number) => (gap <= 150 ? 'בירור ממוקד אחד סוגר את הפער' : gap <= 320 ? 'כמה בירורים ממוקדים יסגרו אותו' : 'עוד כמה מטופלים בבירור קפדני, ואתם בחזרה בתמונה'),
    nudgeMsg: (short: string, gap: number, close: string, f: boolean) => `${short} ${f ? 'עקפה' : 'עקף'} אתכם ב-${hePts(gap)}. ${close}.`,
    rewardBoard: 'לוח העמיתים',
    rewardBestLabel: 'הבירור הטוב ביותר במחלקה',
    rewardBestValue: 'ראשון',
    achBestTitle: 'הטוב במחלקה',
    achBestDesc: 'קבלו ניקוד גבוה מכל העמיתים על אותו מטופל.',
    rewardPassed: (names: string[]) => (names.length === 1 ? `עקפתם את ${names[0]}` : `עקפתם ${names.length} עמיתים`),
    achPassTitle: 'תחרות רעננה',
    achPassDesc: 'עקפו עמית בלוח השבועי.',
    toastPassTop: (lead: string) => `עקפתם את ${lead}: בראש הלוח!`,
    toastPass: (names: string[], rank: number) => `עקפתם את ${heJoin(names)}! עכשיו במקום ${rank}.`,
  },
});

function S_ORD_EN(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}

export const text = (locale: Locale) => pickStrings(S, locale);

// ───────────────────────── Colleagues, written natively

export interface RivalText {
  name: string;
  short: string;
  title: string;
  tagline: string;
  bio: string;
  signatureLabel: string;
  slipLabel: string;
  slipLesson: string;
  quips: { ahead: string[]; behind: string[]; slipped: string[] };
}

const RIVAL_HE: Record<RivalId, RivalText> = {
  // The brilliant, smug neuro-ophthalmology fellow.
  vex: {
    name: 'יובל רוזנברג',
    short: 'יובל',
    title: 'מומחה לנוירו-אופטומטריה',
    tagline: 'גאון. יודע את זה. ומקפיד להזכיר.',
    bio: 'קורא שדה ראייה כמו מכתב אהבה ואישון כמו וידוי. לחץ תוך-עיני? זה מתחת לכבודו, ובדיוק שם מסתתרת סגירת זווית.',
    signatureLabel: 'בלש נוירולוגי',
    slipLabel: 'מדלג על ה״משעממים״',
    slipLesson: 'חדות ראייה ולחץ לוקחות שתי דקות כל אחת, ותופסות את האבחנות שהגאונות פשוט חולפת על פניהן.',
    quips: {
      ahead: ['קרוב. קרוב יותר מרוב האנשים. אבל עדיין שלי.', 'אני ידעתי כבר ב״שלום״. אתם — רק מול התיק. שניהם לגיטימי.', 'בירור אלגנטי. שלי היה מהיר יותר.'],
      behind: ['הממ. מטופל בר מזל. ...יפה מאוד.', 'בסדר. התאורה בחדר 3 הסיחה אותי.', 'נרשם. רק אל תתנפחו מזה.'],
      slipped: ['שתי דקות של שגרה היו מצילות אותי. נרשם.', 'הייתי כל כך בטוח. זו בדיוק הבעיה, לא?', 'הבסיס. שוב. אל תגידו כלום.'],
    },
  },
  // The meticulous glaucoma & retina specialist.
  okafor: {
    name: 'אלמז מקונן',
    short: 'אלמז',
    title: 'מומחית לגלאוקומה ורשתית',
    tagline: 'מדוקדקת. לא מפספסת אף שלב.',
    bio: 'עשרים שנה של בדיקות קרקעית מורחבות, ואף אחת לא דולגה. התיקים שלה נקראים כמו ספרי לימוד, ולוקח כמעט אותו זמן לכתוב אותם.',
    signatureLabel: 'לחץ וקרקעית',
    slipLabel: 'מזמינה בדיקה אחת יותר מדי',
    slipLesson: 'בירור ממוקד הוא כישרון: כל בדיקה צריכה לענות על שאלה שבאמת שואלים.',
    quips: {
      ahead: ['לאט זה חלק, חלק זה נכון.', 'כל התיבות מסומנות. זה מה שמטופל צריך לקבל.', 'מאמץ יפה. תבדקו קרקעית בכל פעם ותתפסו אותי.'],
      behind: ['יפה מאוד. את זה אני רושמת אצלי.', 'היום הייתם חדים ומהירים. כל הכבוד.', 'מצוין. עכשיו תלמדו אותי את הקיצור שלכם.'],
      slipped: ['עשיתי הכול פעמיים. השעון לא התרשם.', 'יסודי זה לא אותו דבר כמו ממוקד. הערה לעצמי.', 'נכון, בסוף. ״בסוף״ היא מילה ארוכה.'],
    },
  },
  // The lightning-fast refraction guy.
  mori: {
    name: 'איתי אוחיון',
    short: 'איתי',
    title: 'רפרקציה וראייה דו-עינית',
    tagline: 'הידיים הכי מהירות במרפאה.',
    bio: 'מנטרל רפלקס ברטינוסקופיה לפני שמצאתם את המתג. לפעמים הוא כל כך מהיר, שהוא שוכח להסתכל על קרקעית העין.',
    signatureLabel: 'רפרקציה בלי לעצור',
    slipLabel: 'ממהר בבדיקות האיטיות והזהירות',
    slipLesson: 'רפרקציה מהירה לא מסבירה חדות שעדשות וחריר לא מתקנים: בדקו אישונים, שדות וקרקעית.',
    quips: {
      ahead: ['סיימתי לפני שהקומקום הרתיח.', 'מהירות היא גם מקצוע. תנסו לתפוס אותי.', 'הבא! ...אה, אתם עוד כותבים תיק.'],
      behind: ['טוב, טוב, זה היה נקי. סיבוב שני?', 'מהיר וגם נכון. לא הוגן.', 'מצמצתי, ואתם כבר עקפתם.'],
      slipped: ['בדיקות איטיות קיימות מסיבה. נרשם.', 'התיק הלא-שלם הכי מהיר במרפאה. לא השיא הכי גאה שלי.', 'חסכתי שתי דקות, פספסתי שלב. עסקה גרועה.'],
    },
  },
  // The kind mentor.
  reyes: {
    name: 'ריאם חדאד',
    short: 'ריאם',
    title: 'קטע קדמי ועיניים בילדים',
    tagline: 'מנטורית חמה, עם הפנינים הכי טובות במחלקה.',
    bio: 'מרגיעה פעוטות מפוחדים ומנהלים לחוצים באותה קלות. נקודת התורפה שלה: היא שונאת להפחיד מטופלים, ולכן לפעמים קובעת מקרים דחופים בעדינות קצת יותר מדי.',
    signatureLabel: 'אמנית מנורת הסדק',
    slipLabel: 'מעריכה דחיפות במדרגה עדינה מדי',
    slipLesson: 'הרגעה היא חסד רק כשהתזמון נכון: דחיפות היא חלק מהאבחנה.',
    quips: {
      ahead: ['פנינה: בכל עין אדומה, שאלו על עדשות מגע.', 'אתם קרובים. תשאלו עוד שאלה אחת באנמנזה.', 'אינסטינקטים טובים. תסמכו על מנורת הסדק קצת יותר.'],
      behind: ['זה היה מהספר. אני גאה בכם.', 'ראיתם את זה לפניי. נפלא.', 'בירור יפהפה. למטופל היה מזל שהגיע אליכם.'],
      slipped: ['קבעתי את התור בעדינות מדי. דחיפות היא חלק מהאבחנה.', 'תשובה נכונה, שעון לא נכון. תלמדו מהטעות שלי.', 'לא רציתי להפחיד אותם. הייתי צריכה.'],
    },
  },
  // The eager first-year resident.
  lindqvist: {
    name: 'מקסים גולדין',
    short: 'מקסים',
    title: 'אופטומטריסט בשנה הראשונה',
    tagline: 'להוט, כן, ומחליט קצת מוקדם.',
    bio: 'הגיע החודש עם אופתלמוסקופ חדש ומחברת מלאה בראשי תיבות לזכירה. נוטה להתאהב באבחנה הראשונה שהאנמנזה מציעה.',
    signatureLabel: 'יסודות מהספר',
    slipLabel: 'ננעל על הרושם הראשון',
    slipLesson: 'בנו אבחנה מבדלת מוקדם, אבל תנו לממצאים לגבור עליה: הטיית העיגון היא הטעות האבחנתית הנפוצה ביותר.',
    quips: {
      ahead: ['יצא לי נכון! באמת יצא לי נכון!', 'ראשי תיבות לזכירה, תודה רבה.', 'וואו. בדקתי את הסיכומים פעמיים.'],
      behind: ['איך זיהיתם את זה כל כך מהר? תלמדו אותי?', 'וואו. רושם את זה במחברת.', 'בפעם הבאה אני שואל אתכם קודם.'],
      slipped: ['החלטתי כבר בחדר ההמתנה. טעות גדולה.', 'הממצאים אמרו לי. לא הקשבתי.', 'ננעלתי. שוב. הערה לעצמי: להשאיר את האבחנה המבדלת פתוחה.'],
    },
  },
};

/** A colleague's player-facing words in this edition (English comes straight from the roster). */
export function rivalText(r: Rival, locale: Locale): RivalText {
  if (locale === 'he') return RIVAL_HE[r.id];
  return { name: r.name, short: r.short, title: r.title, tagline: r.tagline, bio: r.bio, signatureLabel: r.signatureLabel, slipLabel: r.slipLabel, slipLesson: r.slipLesson, quips: r.quips };
}

export const URGENCY_BOOKED_HE: Record<Urgency, string> = {
  routine: 'תור שגרתי',
  soon: 'ביקור תוך כמה ימים',
  urgent: 'ביקור דחוף באותו יום',
  emergency: 'הפניה לחירום',
};
export const URGENCY_NEEDED_HE: Record<Urgency, string> = {
  routine: 'תור שגרתי',
  soon: 'בדיקה תוך ימים',
  urgent: 'בדיקה באותו יום',
  emergency: 'טיפול חירום מיידי',
};
