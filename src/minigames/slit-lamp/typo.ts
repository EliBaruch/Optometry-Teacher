/**
 * Hebrew line-break hygiene, applied to the whole Hebrew table: a number stays with its unit ("0.50 D", "30 ס״מ"; a
 * no-break space) and a closing quote mark stays with the word it closes (a word joiner), so a line never ends with
 * a lone unit and never starts with a lone quote mark.
 */
const NBSP = '\u00A0';
const WJ = '\u2060';
const UNIT = /(\d⁩?) (?=(?:D|dpt|mm|cm|mmHg|ms|Hz|s)(?![A-Za-z\u0590-\u05FF\d])|(?:דיופטר|ס״מ|מ״מ|מטר|שניות|שנ׳|מעלות)(?![\u0590-\u05FF]))/g;
const CLOSING_QUOTE = /([^\s\u2060])(?=״(?:[\s.,:;!?)\u2069]|$))/g;
export const tidyText = (s: string): string => s.replace(UNIT, `$1${NBSP}`).replace(CLOSING_QUOTE, `$1${WJ}`);
export function tidy<T>(v: T): T {
  if (typeof v === 'string') return tidyText(v) as T;
  if (typeof v === 'function') return ((...a: unknown[]) => tidy((v as (...x: unknown[]) => unknown)(...a))) as T;
  if (Array.isArray(v)) return v.map((x) => tidy(x)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)])) as T;
  return v;
}
