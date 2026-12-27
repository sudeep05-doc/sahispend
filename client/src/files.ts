import type { Bill, Budget, Category, Expense } from '../../shared/items.ts';
import { METHODS } from '../../shared/items.ts';
import { plainMoney } from '../../shared/money.ts';

/** Quotes a cell, and stops spreadsheets from running a note that starts like a formula. */
export const cell = (text: string) => { const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };
export function toCsv(expenses: Expense[], name: (id: string) => string): string {
  return ['Date,Amount (INR),Category,Note,Paid with', ...expenses.map((e) => [e.date, plainMoney(e.amount), cell(name(e.categoryId)), cell(e.note), METHODS[e.method]].join(','))].join('\r\n');
}
export const toBackup = (expenses: Expense[], categories: Category[], budgets: Budget[], bills: Bill[]) => JSON.stringify({ app: 'sahispend', version: 2, amounts: 'paise', exportedAt: new Date().toISOString(), categories, budgets, bills, expenses }, null, 1);

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([type === 'text/csv' ? '\ufeff' : '', text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
