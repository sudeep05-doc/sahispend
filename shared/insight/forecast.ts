import { addDays, addMonths, daysInMonth, monthOf } from '../dates.ts';
import type { Bill, Expense } from '../items.ts';
import { sum } from '../budget.ts';
import { daysBetween, dueBy, pays } from './bills.ts';

export interface Forecast {
  spent: number;
  /** Bills still to come this month */
  due: { bill: Bill; due: string }[];
  dueTotal: number;
  /** The rest of the month's ordinary spending, at your usual pace */
  everyday: number;
  /** The likeliest total, and the range it lands in about 8 times out of 10 */
  likely: number;
  low: number;
  high: number;
  /** Days of your own history it is based on */
  basis: number;
}

const HISTORY = 120, ENOUGH = 28;

/**
 * Where this month is heading: what's spent, plus bills still due, plus ordinary days at
 * your own usual pace. Null until there are four weeks to learn from.
 */
export function forecast(expenses: Expense[], bills: Bill[], today: string): Forecast | null {
  const month = monthOf(today), end = `${month}-${daysInMonth(month)}`;
  const first = expenses.at(-1)?.date;
  if (!first) return null;
  const from = first > addDays(today, -HISTORY) ? first : addDays(today, -HISTORY);
  const basis = daysBetween(from, today);
  if (basis < ENOUGH) return null;

  const spent = sum(expenses.filter((e) => monthOf(e.date) === month));
  const due = dueBy(bills, expenses, today, end);
  const dueTotal = sum(due.map((d) => d.bill));
  const daily = Array<number>(basis).fill(0); // whole days before today
  let doneToday = false;
  for (const e of expenses) {
    if (e.date < from) break;
    if (bills.some((b) => pays(b, e))) continue;
    if (e.date >= today) { doneToday = true; continue; }
    daily[daysBetween(from, e.date)]! += e.amount;
  }
  // One new phone shouldn't make every later day look expensive, so the rarest days are capped.
  const sorted = [...daily].sort((a, b) => a - b);
  const cap = sorted[Math.floor(basis * 0.97)]!;
  const usual = daily.map((d) => Math.min(d, cap));
  const mean = usual.reduce((a, b) => a + b, 0) / basis;
  const spread = Math.sqrt(usual.reduce((a, b) => a + (b - mean) ** 2, 0) / (basis - 1));
  const days = daysBetween(today, end) + (doneToday ? 0 : 1);
  const everyday = Math.round(mean * days);
  // 1.75 rather than 1.28: spending has more surprises than a bell curve. Set by trying it on simulated people.
  const wide = 1.75 * spread * Math.sqrt(days + days ** 2 / basis);
  const vary = sum(due.filter((d) => d.bill.varies).map((d) => d.bill)) * 0.2;
  const base = spent + dueTotal;
  return {
    spent, due, dueTotal, everyday, basis, likely: base + everyday,
    low: Math.round(base - vary + Math.max(0, mean * days - wide)), high: Math.round(base + vary + mean * days + wide),
  };
}

/** Categories heading past their limit, though not over it yet */
export function headingOver(expenses: Expense[], bills: Bill[], today: string, limits: { id: string; limit: number }[]): { id: string; limit: number; likely: number }[] {
  return limits.flatMap(({ id, limit }) => {
    const own = expenses.filter((e) => e.categoryId === id);
    if (new Set(own.map((e) => e.date)).size < 8) return [];
    const spent = sum(own.filter((e) => monthOf(e.date) === monthOf(today)));
    // Its history is as long as the whole account's, so quiet weeks count as quiet.
    const f = forecast([...own, ...(expenses.length ? [{ ...expenses.at(-1)!, amount: 0 }] : [])], bills.filter((b) => b.categoryId === id), today);
    return f && spent <= limit && f.likely > limit * 1.03 ? [{ id, limit, likely: f.likely }] : [];
  });
}
export const lastFullMonths = (today: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(monthOf(today), i - n));
/** ₹24,913.40 → ₹24,900: an estimate shouldn't look exact */
export const roughly = (paise: number) => { const step = paise >= 10_000_00 ? 100_00 : paise >= 1000_00 ? 50_00 : 10_00; return Math.round(paise / step) * step; };
