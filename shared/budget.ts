import { daysInMonth, monthOf } from './dates.ts';
import type { Budget, Expense } from './items.ts';

export const sum = (list: { amount: number }[]) => list.reduce((n, e) => n + e.amount, 0);

/** The limit in force for a month: the latest one set on or before it. Null when there is none. */
export function limitFor(budgets: Budget[], month: string, categoryId: string | null): number | null {
  const latest = budgets.filter((b) => b.categoryId === categoryId && b.from <= month).sort((a, b) => b.from.localeCompare(a.from))[0];
  return latest?.amount || null;
}

export function byCategory(expenses: Expense[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const e of expenses) totals.set(e.categoryId, (totals.get(e.categoryId) ?? 0) + e.amount);
  return new Map([...totals].sort((a, b) => b[1] - a[1]));
}

export interface Pace { limit: number; left: number; daysLeft: number; perDay: number; reserved: number }
/** How much is left, and what that allows per day including today once `due` is kept aside for bills. Whole paise, rounded down. */
export function pace(spent: number, limit: number | null, month: string, today: string, due = 0): Pace | null {
  if (limit === null) return null;
  const left = limit - spent;
  const daysLeft = monthOf(today) === month ? daysInMonth(month) - Number(today.slice(8)) + 1 : 0;
  const reserved = daysLeft ? due : 0;
  return { limit, left, daysLeft, perDay: daysLeft && left > reserved ? Math.floor((left - reserved) / daysLeft) : 0, reserved };
}

/** Running total for each day of the month, stopping at `until` */
export function runningTotal(expenses: Expense[], month: string, until: string): number[] {
  const perDay = Array<number>(daysInMonth(month)).fill(0);
  for (const e of expenses) if (monthOf(e.date) === month) perDay[Number(e.date.slice(8)) - 1]! += e.amount;
  const days = until < `${month}-01` ? 0 : monthOf(until) === month ? Number(until.slice(8)) : perDay.length;
  let n = 0;
  return perDay.slice(0, days).map((d) => (n += d));
}
