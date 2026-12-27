import { plain } from '../capture/words.ts';
import { addDays, addMonths, daysInMonth, monthOf } from '../dates.ts';
import type { Bill, Expense } from '../items.ts';

const DAY = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

type Rhythm = Pick<Bill, 'unit' | 'every'>;
/** The day `k` rounds after `start`. The 31st becomes the last day of shorter months, then goes back to the 31st. */
export function dueDay(b: Rhythm & { start: string }, k: number): string {
  if (b.unit === 'day') return addDays(b.start, k * b.every);
  const month = addMonths(monthOf(b.start), k * b.every);
  return `${month}-${String(Math.min(Number(b.start.slice(8)), daysInMonth(month))).padStart(2, '0')}`;
}
const length = (r: Rhythm) => (r.unit === 'day' ? r.every : r.every * 30.44);
/** The first due day on or after `day`. Never before `start`. */
export function nextDue(b: Rhythm & { start: string }, day: string): string {
  let k = Math.max(0, Math.floor(daysBetween(b.start, day) / length(b)) - 1);
  while (dueDay(b, k) < day) k++;
  return dueDay(b, k);
}
export const showRhythm = ({ unit, every }: Rhythm) => unit === 'day'
  ? every === 1 ? 'Every day' : every === 7 ? 'Every week' : every === 14 ? 'Every 2 weeks' : `Every ${every} days`
  : every === 1 ? 'Every month' : every === 12 ? 'Every year' : every === 6 ? 'Every 6 months' : `Every ${every} months`;

const MONTH_WORDS = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d+(?:st|nd|rd|th)?)$/;
/** "Rent December 2026" and "Rent Jan" are the same bill */
export const billKey = (name: string) => plain(name).split(' ').filter((w) => !MONTH_WORDS.test(w)).join(' ');

export interface Standing { due: string; late: boolean; inDays: number }
const grace = (b: Rhythm) => Math.min(15, Math.floor(length(b) / 2));
const early = (b: Rhythm) => Math.min(10, Math.floor(length(b) / 3));

/** Does this expense look like a payment of this bill? */
export function pays(b: Bill, e: Expense): boolean {
  const key = billKey(b.name), note = billKey(e.note);
  if (!key || !note) return !b.varies && e.categoryId === b.categoryId && e.amount === b.amount;
  if (key === note) return true;
  const near = e.amount >= b.amount * 0.5 && e.amount <= b.amount * 2;
  const has = (a: string, c: string) => ` ${a} `.includes(` ${c} `);
  return (near && (has(note, key) || has(key, note))) || (!b.varies && e.categoryId === b.categoryId && e.amount === b.amount && length(b) >= 25);
}

/** What is owed next: a recent one that hasn't been recorded, or the one coming up. */
export function standing(b: Bill, expenses: Expense[], today: string): Standing {
  const from = addDays(today, -Math.ceil(length(b)) - 40);
  const paid = expenses.filter((e) => e.date >= from && pays(b, e)).map((e) => e.date);
  const settled = (due: string) => paid.some((d) => d >= addDays(due, -early(b)) && d <= addDays(due, grace(b)));
  let due = nextDue(b, addDays(today, -grace(b)));
  while (settled(due)) due = nextDue(b, addDays(due, 1));
  return { due, late: due < today, inDays: daysBetween(today, due) };
}
export type Due = Bill & Standing;
export const dueList = (bills: Bill[], expenses: Expense[], today: string): Due[] =>
  bills.filter((b) => !b.off).map((b) => ({ ...b, ...standing(b, expenses, today) })).sort((a, b) => a.due.localeCompare(b.due) || b.amount - a.amount);

/** Every payment still to come from now to `until`, counting one that is late */
export function dueBy(bills: Bill[], expenses: Expense[], today: string, until: string): { bill: Bill; due: string }[] {
  return dueList(bills, expenses, today).flatMap((b) => {
    const out: { bill: Bill; due: string }[] = [];
    for (let d = b.due; d <= until; d = nextDue(b, addDays(d, 1))) out.push({ bill: b, due: d });
    return out;
  });
}

/** A fixed bill whose last payment was a different amount */
export function changedAmount(b: Bill, expenses: Expense[], today: string): number | null {
  if (b.varies || b.off) return null;
  const last = expenses.find((e) => e.date >= addDays(today, -Math.ceil(length(b)) - 15) && billKey(e.note) === billKey(b.name) && billKey(b.name) !== '');
  return last && last.amount !== b.amount && last.amount >= b.amount * 0.5 && last.amount <= b.amount * 2 ? last.amount : null;
}

// ---- finding them ----

/** How far a payment may stray from its usual day, by rhythm. 28, 56 and 84 days are how phone packs run. */
const RHYTHMS: (Rhythm & { slack: number; least: number })[] = [
  { unit: 'day', every: 7, slack: 1, least: 5 }, { unit: 'day', every: 14, slack: 1, least: 4 }, { unit: 'day', every: 28, slack: 1, least: 3 },
  { unit: 'month', every: 1, slack: 4, least: 3 }, { unit: 'day', every: 56, slack: 2, least: 3 }, { unit: 'month', every: 2, slack: 5, least: 3 }, { unit: 'day', every: 84, slack: 3, least: 3 },
  { unit: 'month', every: 3, slack: 6, least: 3 }, { unit: 'month', every: 6, slack: 8, least: 3 }, { unit: 'month', every: 12, slack: 12, least: 2 },
];
const hash = (text: string) => { let a = 0x811c9dc5, b = 0x1000193; for (const c of text) { a = Math.imul(a ^ c.codePointAt(0)!, 0x01000193); b = Math.imul(b ^ c.codePointAt(0)!, 0x5bd1e995) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]!;

function rhythmOf(list: Expense[], today: string): Bill | null {
  // oldest first; two on one day are one payment made in parts, or not a bill at all
  const days = [...new Set(list.map((e) => e.date))];
  if (days.length < 2 || list.length > days.length * 1.2) return null;
  let best: { r: (typeof RHYTHMS)[number]; off: number; recent: string[] } | null = null;
  for (const r of RHYTHMS) {
    const recent = days.slice(-6);
    if (recent.length < r.least) continue;
    let sum = 0, missed = 0, loose = 0, wild = 0;
    for (let i = 1; i < recent.length; i++) {
      const strays = [1, 2].map((k) => Math.abs(daysBetween(dueDay({ ...r, start: recent[i - 1]! }, k), recent[i]!)));
      if (strays[0]! <= r.slack) sum += strays[0]!; else if (strays[1]! <= r.slack) { missed++; sum += strays[1]!; } else if (strays[0]! <= r.slack * 2) { loose++; sum += r.slack; } else wild++;
    }
    const gaps = recent.length - 1;
    if (wild || missed + loose > (gaps >= 4 ? 1 : 0)) continue; // one odd month is forgiven once there are enough others
    const off = sum / gaps / r.slack;
    if (!best || off < best.off - 0.05) best = { r, off, recent };
  }
  if (!best) return null;
  const { r, recent } = best;
  const last = list.at(-1)!;
  const amounts = list.slice(-recent.length).map((e) => e.amount);
  const [lo, hi] = [Math.min(...amounts), Math.max(...amounts)];
  const same = hi <= lo * 1.02 || (amounts.length > 2 && new Set(amounts.slice(-2)).size === 1 && hi <= lo * 1.6);
  // Vegetables every Sunday is a habit, not a bill. Short rhythms, and anything that swings widely, must cost the same each time.
  if (!same && (length(r) < 25 || hi > lo * 3 || amounts.length < 3)) return null;
  // The usual day is the middle one, so a single late payment doesn't move it.
  let start = last.date;
  if (r.unit === 'month') {
    const day = median(recent.map((d) => Number(d.slice(8))));
    const around = [-1, 0, 1].map((k) => { const m = addMonths(monthOf(last.date), k); return `${m}-${String(Math.min(day, daysInMonth(m))).padStart(2, '0')}`; });
    start = around.reduce((a, b) => (Math.abs(daysBetween(b, last.date)) < Math.abs(daysBetween(a, last.date)) ? b : a));
  }
  if (addDays(nextDue({ ...r, start }, addDays(start, 1)), grace(r)) < today) return null; // it has stopped
  const words = last.note.split(/\s+/).filter((w) => !MONTH_WORDS.test(plain(w))).join(' ').trim();
  return { kind: 'bill', id: '', name: (words || last.note).slice(0, 80), amount: same ? last.amount : median(amounts), varies: !same, unit: r.unit, every: r.every, start, categoryId: last.categoryId, method: last.method, off: false };
}

/** Looks for payments that keep coming back. Only a suggestion: nothing is a bill until the person says so. */
export function findBills(expenses: Expense[], known: Bill[], today: string): Bill[] {
  const groups = Map.groupBy([...expenses].reverse(), (e) => billKey(e.note));
  const found: Bill[] = [];
  const ids = new Set(known.map((b) => b.id));
  for (const [key, list] of groups) {
    if (!key || list.length < 2) continue;
    const take = (b: Bill | null, mark: string) => {
      if (!b) return false;
      b.id = `bill:${hash(mark)}`;
      const already = known.some((k) => pays(k, { ...b, kind: 'expense', note: b.name, date: today, at: 0 }));
      if (!ids.has(b.id) && !already) found.push(b);
      return true;
    };
    if (take(rhythmOf(list, today), key)) continue;
    // "Amazon" may be shopping of every size and also ₹299 on the 5th of each month. Among a hundred
    // chais, though, three at ₹23 a month apart are only chance.
    for (const [amount, same] of Map.groupBy(list, (e) => e.amount)) if (same.length > (list.length > 9 ? 3 : 2) && same.length < list.length && list.length <= same.length * 6) take(rhythmOf(same, today), `${key} ${amount}`);
  }
  return found.sort((a, b) => b.amount - a.amount);
}

// ---- the phone's own calendar ----

const esc = (t: string) => t.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
/** Calendar lines may hold 75 bytes; longer ones continue on the next */
function fold(line: string): string {
  const out: string[] = [];
  let now = '', size = 0;
  for (const c of line) { const n = new TextEncoder().encode(c).length; if (size + n > 73) { out.push(now); now = ' '; size = 1; } now += c; size += n; }
  return [...out, now].join('\r\n');
}
const rule = (b: Bill) => {
  if (b.unit === 'day') return `FREQ=DAILY;INTERVAL=${b.every}`;
  const d = Number(b.start.slice(8));
  // Calendars skip a 31st that doesn't exist. "The last of 28 to 31" never skips a month.
  const days = d > 28 ? `;BYMONTHDAY=${Array.from({ length: d - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1` : '';
  return `FREQ=MONTHLY;INTERVAL=${b.every}${days}`;
};
/** A calendar file with every bill, each with an alert at 9 in the morning the day before */
export function toCalendar(bills: Due[], money: (paise: number) => string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const bare = (d: string) => d.replaceAll('-', '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SahiSpend//Bills//EN', 'CALSCALE:GREGORIAN',
    ...bills.flatMap((b) => [
      'BEGIN:VEVENT', `UID:${b.id.replace(':', '-')}@sahispend`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${bare(b.due)}`, `DTEND;VALUE=DATE:${bare(addDays(b.due, 1))}`, `RRULE:${rule(b)}`,
      `SUMMARY:${esc(`${b.name}, ${b.varies ? 'about ' : ''}${money(b.amount)}`)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`${b.name} is due tomorrow`)}`, 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT',
    ]),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
