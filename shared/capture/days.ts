import { addDays, isDay } from '../dates.ts';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NAMES = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const two = (v: string | number) => String(v).padStart(2, '0');

/** Builds a day, or null. Without a year it is the latest such day that isn't in the future. */
export function makeDay(d: string, m: string, y: string | undefined, today: string): string | null {
  const month = /\d/.test(m) ? Number(m) : MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
  const build = (year: number) => { const day = `${year}-${two(month)}-${two(Number(d))}`; return isDay(day) ? day : null; };
  if (y) return build(y.length === 2 ? 2000 + Number(y) : Number(y));
  const now = Number(today.slice(0, 4));
  const a = build(now);
  return a && a <= today ? a : build(now - 1);
}

const FORMS: [RegExp, (m: RegExpExecArray, today: string) => string | null][] = [
  [/(?<!\d)(20\d{2})[-/.:](\d{1,2})[-/.:](\d{1,2})(?!\d)/, (m, t) => makeDay(m[3]!, m[2]!, m[1], t)],
  [new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[-/ .]?(${NAMES})[-/ .,']{0,2}(20\\d{2}|\\d{2})(?!\\d)`, 'i'), (m, t) => makeDay(m[1]!, m[2]!, m[3], t)],
  [new RegExp(`\\b(${NAMES})[ .]+(\\d{1,2})(?:st|nd|rd|th)?,? +(20\\d{2})(?!\\d)`, 'i'), (m, t) => makeDay(m[2]!, m[1]!, m[3], t)],
  [/(?<![\d/.-])(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})(?!\d)/, (m, t) => makeDay(m[1]!, m[2]!, m[3], t)],
];
/** Finds a full date in printed text. Day before month, as written in India. */
export function findDay(text: string, today: string): string | null {
  let best: { at: number; day: string } | null = null;
  for (const [form, read] of FORMS) {
    const m = form.exec(text);
    const day = m && read(m, today);
    if (day && (!best || m.index < best.at)) best = { at: m.index, day };
  }
  return best?.day ?? null;
}

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** Finds the day in something a person typed, and returns the text without it. */
export function takeDay(text: string, today: string): { day: string; rest: string } | null {
  const forms: [RegExp, (m: RegExpExecArray) => string | null][] = [
    [/\b(?:the )?day before yesterday\b|\bparso(?:n)?\b|परसों/i, () => addDays(today, -2)],
    [/\byesterday\b|\bkal\b|कल/i, () => addDays(today, -1)],
    [/\btoday\b|\btonight\b|\bthis (?:morning|afternoon|evening)\b|\baaj\b|आज/i, () => today],
    [/\b(\d{1,2}) days? (?:ago|back)\b/i, (m) => addDays(today, -Number(m[1]))],
    [/\b(?:on |last |this )?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|satur|sat)(?:day)?\b(?! market)/i, (m) => {
      const want = WEEK.indexOf(m[1]!.slice(0, 3).toLowerCase());
      const back = (new Date(`${today}T00:00Z`).getUTCDay() - want + 7) % 7;
      return addDays(today, -(back === 0 && /last/i.test(m[0]) ? 7 : back));
    }],
    [new RegExp(`\\b(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)? ?(${NAMES})(?:,? (20\\d{2}))?\\b`, 'i'), (m) => makeDay(m[1]!, m[2]!, m[3], today)],
    [new RegExp(`\\b(?:on )?(${NAMES}) (\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,? (20\\d{2}))?\\b`, 'i'), (m) => makeDay(m[2]!, m[1]!, m[3], today)],
    [/(?:\bon )?(?<![\d/.])(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}|\d{2}))?(?![\d/])/i, (m) => makeDay(m[1]!, m[2]!, m[3], today)],
    [/\b(?:on )?(?:the )?(\d{1,2})(?:st|nd|rd|th)\b/i, (m) => {
      const [y, mo] = today.split('-');
      const same = makeDay(m[1]!, mo!, y, today);
      if (same && same <= today) return same;
      return earlierMonth(m[1]!, Number(y), Number(mo) - 1);
    }],
  ];
  for (const [form, read] of forms) {
    const m = form.exec(text);
    const day = m && read(m);
    if (day) return { day, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim() };
  }
  return null;
}
const earlierMonth = (d: string, y: number, m: number) => { const day = `${m ? y : y - 1}-${two(m || 12)}-${two(d)}`; return isDay(day) ? day : null; };
