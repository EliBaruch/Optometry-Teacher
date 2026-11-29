import { defineStrings } from '@core';

/** Page-level text owned by the app shell. */
export const APP_TEXT = defineStrings({
  en: {
    title: 'Lumen · The Eye Clinic',
    description: 'Lumen — an animated optometry diagnosis game. Examine patients, master real clinical tests, and make the call.',
    badgeStrip: 'Lumen · an educational game — not medical advice',
    crashTitle: 'Something went wrong on this screen',
    crashBody: 'Your progress is saved. Go back to the clinic and carry on.',
    crashHint: 'If the clinic itself will not open, the saved data may be damaged. Resetting it opens a fresh clinic.',
    crashBack: 'Back to the clinic',
    crashReset: 'Reset my progress',
    crashConfirm: 'Erase all progress and open a fresh clinic? Your name and settings are kept. This cannot be undone.',
    crashYes: 'Yes, erase it',
    crashNo: 'Keep my progress',
    sceneLoading: 'Getting the clinic ready…',
  },
  he: {
    title: 'לומן · מרפאת העיניים',
    description: 'לומן — משחק אבחון אופטומטרי. מקבלים מטופלים, מבצעים בדיקות קליניות אמיתיות ומחליטים מה יש להם.',
    badgeStrip: 'לומן · משחק לימודי, לא ייעוץ רפואי',
    crashTitle: 'משהו השתבש במסך הזה',
    crashBody: 'ההתקדמות שלכם שמורה. חזרו למרפאה והמשיכו מאיפה שעצרתם.',
    crashHint: 'אם גם המרפאה לא נפתחת, ייתכן שהנתונים השמורים פגומים. איפוס שלהם יפתח מרפאה חדשה.',
    crashBack: 'חזרה למרפאה',
    crashReset: 'איפוס ההתקדמות',
    crashConfirm: 'למחוק את כל ההתקדמות ולפתוח מרפאה חדשה? השם וההגדרות נשמרים. אי אפשר לבטל את הפעולה הזאת.',
    crashYes: 'כן, למחוק',
    crashNo: 'להשאיר את ההתקדמות',
    sceneLoading: 'מכינים את המרפאה…',
  },
});
