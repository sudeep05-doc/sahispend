import { makeDay } from '../capture/days.ts';
import { addDays, addMonths, daysInMonth, isDay, monthOf, showDay, showMonth } from '../dates.ts';
import { daysBetween } from './bills.ts';

export interface Period {
  from: string;
  to: string;
  /** Reads naturally after "You spent ₹500 …" */
  label: string;
  unit: 'day' | 'week' | 'month' | 'year' | 'range' | 'all';
}

const day = (d: string, today: string) => showDay(d, { day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });
export const monthPeriod = (month: string, today: string): Period => ({ from: `${month}-01`, to: `${month}-${daysInMonth(month)}`, unit: 'month', label: month === monthOf(today) ? 'this month' : `in ${showMonth(month).replace(` ${today.slice(0, 4)}`, '')}` });
const dayPeriod = (d: string, today: string): Period => ({ from: d, to: d, unit: 'day', label: d === today ? 'today' : d === addDays(today, -1) ? 'yesterday' : `on ${day(d, today)}` });
export const range = (from: string, to: string, today: string, label?: string): Period => ({ from, to, unit: 'range', label: label ?? `from ${day(from, today)} to ${day(to, today)}` });
/** Weeks run Monday to Sunday */
const weekPeriod = (today: string, back: number): Period => {
  const from = addDays(today, -((new Date(`${today}T00:00Z`).getUTCDay() + 6) % 7) - 7 * back);
  return { from, to: addDays(from, 6), unit: 'week', label: back === 0 ? 'this week' : back === 1 ? 'last week' : back === -1 ? 'next week' : `in the week of ${day(from, today)}` };
};
const yearPeriod = (y: number, today: string): Period => ({ from: `${y}-01-01`, to: `${y}-12-31`, unit: 'year', label: y === Number(today.slice(0, 4)) ? 'this year' : `in ${y}` });
export const ALL: Period = { from: '0000-01-01', to: '9999-12-31', unit: 'all', label: 'in everything you’ve recorded' };

/** The one before it, of the same kind */
export function previous(p: Period, today: string): Period {
  if (p.unit === 'month') return monthPeriod(addMonths(monthOf(p.from), -1), today);
  if (p.unit === 'year') return yearPeriod(Number(p.from.slice(0, 4)) - 1, today);
  if (p.unit === 'week') return weekPeriod(today, Math.round((Date.parse(weekPeriod(today, 0).from) - Date.parse(p.from)) / 604_800_000) + 1);
  const n = daysBetween(p.from, p.to) + 1;
  return n === 1 ? dayPeriod(addDays(p.from, -1), today) : range(addDays(p.from, -n), addDays(p.from, -1), today);
}
/** The same stretch of an earlier period, so half a month is never compared with a whole one */
export function sameStretch(now: Period, then: Period, today: string): Period | null {
  if (now.unit !== then.unit || now.to <= today || now.from > today || now.unit === 'day' || now.unit === 'range' || now.unit === 'all') return null;
  const to = now.unit === 'year' ? `${then.from.slice(0, 4)}-${today.slice(5)}` : addDays(then.from, daysBetween(now.from, today));
  const good = isDay(to) ? to : `${then.from.slice(0, 4)}-02-28`;
  return good >= then.to ? null : { ...then, to: good };
}

const NAMES = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const COUNT: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, twelve: 12, do: 2, teen: 3, couple: 2 };
const num = (t: string | undefined) => (t ? (COUNT[t] ?? Number(t)) : 1);
/** Whole words, in any script */
export const whole = (body: string) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${body})(?![\\p{L}\\p{M}\\p{N}])`, 'u');
const DATE = `(?:\\d{1,2}(?:st|nd|rd|th)? ?(?:${NAMES})(?: \\d{4})?|(?:${NAMES}) \\d{1,2}(?:st|nd|rd|th)?(?: \\d{4})?|\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?)`;
const N = `(\\d{1,3}|${Object.keys(COUNT).join('|')})`;
const LAST = '(?:last|previous|prior|past|pichh?le|pichh?la|pichh?li|gaye|पिछले|पिछला|पिछली|गए)';
const THIS = '(?:this|the current|current|is|iss|इस)';
const MONTH = '(?:months?|mahin[ea]|maheen[ea]|mahino|महीने|महीना|माह)', WEEK = '(?:weeks?|haf[ft]?t[ea]|हफ्ते|हफ़्ते|सप्ताह)', YEAR = '(?:years?|saal|साल)', DAYS = '(?:days?|din|dino|दिन|दिनों)';

function date(text: string, today: string): string | null {
  const a = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ?(${NAMES})(?: (\\d{4}))?$`).exec(text);
  if (a) return makeDay(a[1]!, a[2]!, a[3], today);
  const b = new RegExp(`^(${NAMES}) (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?$`).exec(text);
  if (b) return makeDay(b[2]!, b[1]!, b[3], today);
  const [d, m, y] = text.split(/[/-]/);
  return makeDay(d!, m!, y, today);
}
const latest = (name: string, year: string | undefined, today: string, last = false) => {
  const m = MON.indexOf(name.slice(0, 3)) + 1, y = Number(today.slice(0, 4));
  const at = (n: number) => `${n}-${String(m).padStart(2, '0')}`;
  return year ? at(Number(year)) : at(y) < monthOf(today) || (!last && at(y) === monthOf(today)) ? at(y) : at(y - 1);
};

type Reader = (m: RegExpExecArray, today: string) => Period | null;
const FORMS: [RegExp, Reader][] = [
  [whole(`(?:between|from) (${DATE}) (?:and|to|till|until|-) (${DATE})`), (m, t) => { const a = date(m[1]!, t), b = date(m[2]!, t); return a && b && a <= b ? range(a, b, t) : null; }],
  [whole(`(${DATE}) (?:to|till|se) (${DATE})(?: tak)?`), (m, t) => { const a = date(m[1]!, t), b = date(m[2]!, t); return a && b && a <= b ? range(a, b, t) : null; }],
  [whole(`(?:between|from) (${NAMES})(?: (\\d{4}))? (?:and|to|till|until) (${NAMES})(?: (\\d{4}))?`), (m, t) => { const b = latest(m[3]!, m[4], t); let a = latest(m[1]!, m[2] ?? m[4], t); if (a > b) a = addMonths(a, -12); return range(`${a}-01`, `${b}-${daysInMonth(b)}`, t, `from ${showMonth(a)} to ${showMonth(b)}`); }],
  [whole(`(?:since|after|from) (${DATE})(?: onwards?)?`), (m, t) => { const a = date(m[1]!, t); return a ? range(a, t, t, `since ${day(a, t)}`) : null; }],
  [whole(`since (${NAMES})(?: (\\d{4}))?`), (m, t) => { const a = latest(m[1]!, m[2], t); return range(`${a}-01`, t, t, `since ${showMonth(a)}`); }],
  [whole(`(?:before|until|till) (${DATE})`), (m, t) => { const a = date(m[1]!, t); return a ? range(ALL.from, addDays(a, -1), t, `before ${day(a, t)}`) : null; }],
  [whole('day before yesterday|parso|parson|परसों'), (_, t) => dayPeriod(addDays(t, -2), t)],
  [whole('yesterday|kal|कल'), (_, t) => dayPeriod(addDays(t, -1), t)],
  [whole('today|todays|tonight|aaj|आज'), (_, t) => dayPeriod(t, t)],
  [whole('tomorrow'), (_, t) => ({ ...dayPeriod(addDays(t, 1), t), label: 'tomorrow' })],
  [whole(`(?:in |over |for )?(?:the )?${LAST} ${N} ${DAYS}`), (m, t) => range(addDays(t, 1 - num(m[1])), t, t, `in the last ${num(m[1])} days`)],
  [whole(`(?:in |over |for )?(?:the )?${LAST} ${N} ${WEEK}`), (m, t) => range(addDays(t, 1 - 7 * num(m[1])), t, t, `in the last ${num(m[1])} weeks`)],
  [whole(`(?:in |over |for )?(?:the )?${LAST} ${N} ${MONTH}`), (m, t) => { const a = addMonths(monthOf(t), -num(m[1])); const b = addMonths(monthOf(t), -1); return range(`${a}-01`, `${b}-${daysInMonth(b)}`, t, num(m[1]) === 1 ? monthPeriod(b, t).label : `in the last ${num(m[1])} full months`); }],
  [whole(`next ${N} ${DAYS}`), (m, t) => range(t, addDays(t, num(m[1])), t, `in the next ${num(m[1])} days`)],
  [whole(`(?:in |the )*next ${MONTH}`), (_, t) => ({ ...monthPeriod(addMonths(monthOf(t), 1), t), label: 'next month' })],
  [whole(`(?:in |the )*next ${WEEK}`), (_, t) => weekPeriod(t, -1)],
  [whole(`(?:in |the )*${WEEK} before last`), (_, t) => weekPeriod(t, 2)],
  [whole(`(?:in |the )*${MONTH} before last`), (_, t) => monthPeriod(addMonths(monthOf(t), -2), t)],
  [whole(`(?:in |the )*${LAST} ${WEEK}(?:s)?`), (_, t) => weekPeriod(t, 1)],
  [whole(`(?:in |the )*${LAST} ${MONTH}(?:s)?`), (_, t) => monthPeriod(addMonths(monthOf(t), -1), t)],
  [whole(`(?:in |the )*${LAST} ${YEAR}(?:s)?`), (_, t) => yearPeriod(Number(t.slice(0, 4)) - 1, t)],
  [whole(`(?:in |so far )*${THIS} ${WEEK}(?:s)?`), (_, t) => weekPeriod(t, 0)],
  [whole(`(?:in |so far )*${THIS} ${MONTH}(?:s)?`), (_, t) => monthPeriod(monthOf(t), t)],
  [whole(`(?:in |so far )*${THIS} ${YEAR}(?:s)?`), (_, t) => yearPeriod(Number(t.slice(0, 4)), t)],
  [whole('for the (month|week|year)(?! (?:of|ending))'), (m, t) => (m[1] === 'month' ? monthPeriod(monthOf(t), t) : m[1] === 'week' ? weekPeriod(t, 0) : yearPeriod(Number(t.slice(0, 4)), t))],
  [whole(`(?:on |the )*(${DATE})`), (m, t) => { const d = date(m[1]!, t); return d ? dayPeriod(d, t) : null; }],
  [whole(`(${LAST}|in|for|of|during|than|vs|and|with|to) (?:the month of )?(${NAMES})(?: (\\d{4}))?(?: mein| me)?`), (m, t) => monthPeriod(latest(m[2]!, m[3], t, new RegExp(LAST).test(m[1]!)), t)],
  [whole(`(${NAMES.replace('|may|', '|').replace('march|', '').replace('|mar|', '|')})(?: (\\d{4}))?(?: mein| me)?`), (m, t) => monthPeriod(latest(m[1]!, m[2], t), t)],
  [whole(`(may|march) (?:(\\d{4})|mein|me)`), (m, t) => monthPeriod(latest(m[1]!, m[2], t), t)],
  [whole('(?<!(?:over|under|above|below|than|between|and|least|most|rs|inr|₹) ?)(?:in |for |during )?(20[12]\\d)'), (m, t) => yearPeriod(Number(m[1]), t)],
  [whole('(?:of |in )?(?:all time|ever|overall|so far in total|since the beginning|since i started|till now|ab tak|अब तक)'), () => ALL],
];

/** Finds up to two periods. Each is replaced by a mark, so the words around it can still be read. */
export function takePeriods(text: string, today: string): { periods: Period[]; rest: string } {
  const found: { at: number; period: Period; size: number; keep: string }[] = [];
  let rest = text;
  for (const [form, read] of FORMS) {
    for (let from = 0; found.length < 2; ) {
      const m = form.exec(rest.slice(from));
      if (!m) break;
      const period = read(m, today);
      const at = from + m.index;
      if (!period) { from = at + m[0].length; continue; }
      const joiner = /^(than|vs|and|with|to) /.exec(m[0])?.[0] ?? '';
      const mark = `${joiner}${String.fromCharCode(0xe000 + found.length)}`;
      rest = rest.slice(0, at) + mark + rest.slice(at + m[0].length);
      found.push({ at: 0, period, size: 0, keep: joiner });
      from = at + mark.length;
    }
  }
  const order = found.map((f, i) => ({ ...f, at: rest.indexOf(String.fromCharCode(0xe000 + i)) })).sort((a, b) => a.at - b.at);
  return { periods: order.map((f) => f.period), rest: rest.replace(/[\ue000\ue001]/g, '\ue000') };
}
