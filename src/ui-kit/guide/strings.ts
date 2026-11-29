import { defineStrings, pickStrings, type Eye, type Locale } from '@core';
import type { GuideEye } from './model';

/**
 * The fixed words of mini-game guidance. A game never writes its own "Next", "Record findings",
 * "Still to do", "How to" or "Now the left eye": it takes them from here (through the guidance
 * components, or `guideStrings(locale)` for a review's Done button), so the same thing is said in
 * the same words in every test. OD / OS stay Latin in both editions.
 */
export const GUIDE_STRINGS = defineStrings({
  en: {
    next: 'Next',
    nowEye: { OD: 'Now the right eye', OS: 'Now the left eye' } as Record<Eye, string>,
    eyeName: { OD: 'Right eye', OS: 'Left eye', OU: 'Both eyes' } as Record<GuideEye, string>,
    general: 'Whole test',
    eyeFinished: { OD: 'The right eye is finished.', OS: 'The left eye is finished.' } as Record<Eye, string>,
    goToEye: { OD: 'Go to the right eye', OS: 'Go to the left eye' } as Record<Eye, string>,
    allDone: 'All steps done',
    allDoneDetail: 'Record the findings to finish.',
    steps: 'Steps',
    count: (done: number, total: number) => `${done} of ${total}`,
    stepsAria: (done: number, total: number) => `Steps: ${done} of ${total} done. Show the list`,
    checklistTitle: 'Steps in this test',
    status: { done: 'Done', current: 'Next', todo: 'To do' },
    optional: 'Optional',
    stillToDo: 'Still to do',
    gateLead: 'These steps are not done yet. If you record now, they count as not done.',
    notExamined: (_eye: GuideEye) => 'not examined yet',
    keepExamining: 'Keep examining',
    recordAnyway: 'Record anyway',
    first: (steps: string[]) => `First: ${steps.join(' · ')}`,
    record: 'Record findings',
    recordShort: 'Record',
    howTo: 'How to',
    howToAria: 'How to do this test',
    moreBelow: 'More below',
    moreAbove: 'More above',
    done: 'Done',
    recorded: 'Findings recorded',
    eyeGroup: 'Eye',
    eyeFinishedTag: 'finished',
    close: 'Close',
  },
  he: {
    next: 'השלב הבא',
    nowEye: { OD: 'עכשיו עין ימין', OS: 'עכשיו עין שמאל' } as Record<Eye, string>,
    eyeName: { OD: 'עין ימין', OS: 'עין שמאל', OU: 'שתי העיניים' } as Record<GuideEye, string>,
    general: 'כל הבדיקה',
    eyeFinished: { OD: 'עין ימין הושלמה.', OS: 'עין שמאל הושלמה.' } as Record<Eye, string>,
    goToEye: { OD: 'עברו לעין ימין', OS: 'עברו לעין שמאל' } as Record<Eye, string>,
    allDone: 'כל השלבים בוצעו',
    allDoneDetail: 'רשמו את הממצאים כדי לסיים.',
    steps: 'שלבים',
    count: (done: number, total: number) => `${done} מתוך ${total}`,
    stepsAria: (done: number, total: number) => `שלבים: ${done} מתוך ${total} בוצעו. הצגת הרשימה`,
    checklistTitle: 'שלבי הבדיקה',
    status: { done: 'בוצע', current: 'השלב הבא', todo: 'נותר' },
    optional: 'רשות',
    stillToDo: 'נותר לבצע',
    gateLead: 'השלבים האלה עוד לא בוצעו. אם תרשמו עכשיו, הם ייחשבו כלא בוצעו.',
    notExamined: (eye: GuideEye) => (eye === 'OU' ? 'עדיין לא נבדקו' : 'עדיין לא נבדקה'),
    keepExamining: 'ממשיכים לבדוק',
    recordAnyway: 'רושמים בכל זאת',
    first: (steps: string[]) => `קודם: ${steps.join(' · ')}`,
    record: 'רשמו את הממצאים',
    recordShort: 'רשמו',
    howTo: 'איך בודקים',
    howToAria: 'איך מבצעים את הבדיקה',
    moreBelow: 'יש עוד למטה',
    moreAbove: 'יש עוד למעלה',
    done: 'סיום',
    recorded: 'הממצאים נרשמו',
    eyeGroup: 'עין',
    eyeFinishedTag: 'הושלמה',
    close: 'סגירה',
  },
});

export type GuideStrings = (typeof GUIDE_STRINGS)['en'];

/** The fixed guidance words for an edition (mini-games pass `ctx.locale`). */
export function guideStrings(locale: Locale): GuideStrings {
  return pickStrings(GUIDE_STRINGS, locale);
}
