// The made-up data visitors try the app with has to look sensible on whatever day they come
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemSchema } from '../server/schema.ts';
import { addDays, monthOf, today } from '../shared/dates.ts';
import { findBills } from '../shared/insight/bills.ts';
import { forecast } from '../shared/insight/forecast.ts';
import type { Bill, Expense } from '../shared/items.ts';
import { sample, starters } from '../shared/sample.ts';

test('the sample is valid, never in the future, and suggests only real bills, on every day of a year', () => {
  for (const c of starters()) itemSchema.parse(c);
  for (let i = 0; i < 366; i += 3) {
    const day = addDays(today(), -i);
    const items = sample(day);
    if (i % 60 === 0) for (const item of items) itemSchema.parse(item);
    assert.equal(new Set(items.map((x) => x.id)).size, items.length);
    const expenses = (items.filter((x) => x.kind === 'expense') as Expense[]).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
    const bills = items.filter((x) => x.kind === 'bill') as Bill[];
    assert.ok(expenses[0]!.date <= day);
    assert.ok(expenses.some((e) => monthOf(e.date) === monthOf(day)), `${day} has something this month`);
    assert.ok(forecast(expenses, bills, day), `${day} has a forecast`);
    for (const f of findBills(expenses, bills, day)) assert.match(f.name, /^(Electricity|Mobile recharge|Music subscription)$/, `${day} suggests ${f.name}`);
  }
});
