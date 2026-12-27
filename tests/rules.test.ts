import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitFor, pace, runningTotal, sum } from '../shared/budget.ts';
import { addMonths, daysInMonth, isDay, toDay } from '../shared/dates.ts';
import type { Budget, Expense } from '../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../shared/money.ts';

test('typed amounts become exact paise', () => {
  const good: [string, number][] = [['0.1', 10], ['0.2', 20], ['1,23,456.50', 12345650], ['₹ 500', 50000], ['Rs. 99.9', 9990], ['123,456', 12345600], ['0.01', 1], ['19.99', 1999], ['1.15', 115], ['007', 700]];
  for (const [text, paise] of good) assert.equal(parseMoney(text), paise, text);
});
test('unclear or impossible amounts are refused, never guessed', () => {
  for (const text of ['', '0', '0.00', '-5', '1.234', '1,5', '1,23', '12,34,5', 'abc', '1e5', 'NaN', '5 6', '.5', '5.', '999999999999', '１００']) assert.equal(parseMoney(text), null, text);
});
test('totals stay exact where decimals drift', () => {
  assert.notEqual(0.1 + 0.2, 0.3);
  assert.equal(sum([{ amount: 10 }, { amount: 20 }]), 30);
  assert.equal(sum(Array(100_000).fill({ amount: 1999 })), 199_900_000);
});
test('every amount survives being shown and read back', () => {
  for (let i = 0; i < 20_000; i++) {
    const paise = 1 + Math.floor(Math.random() * 1e10);
    assert.equal(parseMoney(plainMoney(paise)), paise);
    assert.equal(parseMoney(formatMoney(paise)), paise);
  }
  assert.equal(formatMoney(12345650), '₹1,23,456.50');
  assert.equal(formatMoney(50000), '₹500');
  assert.equal(formatMoney(5), '₹0.05');
});
test('days are calendar days', () => {
  assert.equal(toDay(new Date(2026, 11, 27, 0, 30)), '2026-12-27', 'just after midnight is still today');
  assert.ok(isDay('2028-02-29') && !isDay('2027-02-29') && !isDay('2027-13-01') && !isDay('27-12-2026'));
  assert.deepEqual([addMonths('2026-12', 1), addMonths('2026-01', -1), addMonths('2026-05', -17)], ['2027-01', '2025-12', '2024-12']);
  assert.deepEqual([daysInMonth('2028-02'), daysInMonth('2026-12')], [29, 31]);
});
const budget = (from: string, amount: number, categoryId: string | null = null): Budget => ({ kind: 'budget', id: from + categoryId, from, amount, categoryId });
test('changing a budget leaves earlier months as they were', () => {
  const all = [budget('2026-10', 3000000), budget('2026-12', 2500000), budget('2027-02', 0), budget('2026-10', 500000, 'food')];
  assert.deepEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map((m) => limitFor(all, m, null)), [null, 3000000, 3000000, 2500000, 2500000, null]);
  assert.equal(limitFor(all, '2026-12', 'food'), 500000);
});
test('the daily allowance includes today and never rounds up', () => {
  assert.deepEqual(pace(2000000, 3000000, '2026-12', '2026-12-29'), { limit: 3000000, left: 1000000, daysLeft: 3, perDay: 333333, reserved: 0 });
  assert.equal(pace(3100000, 3000000, '2026-12', '2026-12-29')!.perDay, 0);
  assert.equal(pace(0, 3000000, '2026-11', '2026-12-29')!.daysLeft, 0);
  assert.equal(pace(5, null, '2026-12', '2026-12-29'), null);
});
test('the running total stops at today', () => {
  const e = (date: string, amount: number) => ({ date, amount }) as Expense;
  const list = [e('2026-12-01', 100), e('2026-12-03', 50), e('2026-12-20', 7), e('2026-11-03', 999)];
  assert.deepEqual(runningTotal(list, '2026-12', '2026-12-04'), [100, 100, 150, 150]);
  assert.equal(runningTotal(list, '2026-12', '2027-01-05').at(-1), 157);
  assert.deepEqual(runningTotal(list, '2027-02', '2026-12-04'), []);
});
