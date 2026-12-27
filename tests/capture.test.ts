import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksLikeBank, readMessage, readMessages } from '../shared/capture/bank.ts';
import { newDraft } from '../shared/capture/draft.ts';
import { findTwins } from '../shared/capture/match.ts';
import { readReceipt, type Seen } from '../shared/capture/receipt.ts';
import { readSentence } from '../shared/capture/sentence.ts';
import { parseDelimited, readLines, readRows, readStatement } from '../shared/capture/statement.ts';
import type { Expense } from '../shared/items.ts';

const T = '2026-12-27'; // a Sunday
const say = (t: string) => readSentence(t, T).drafts.map((d) => [d.note, d.amount === null ? null : d.amount / 100, d.date]);
const lines = (...t: string[]): Seen[] => t.map((text) => ({ text, sure: 95 }));

test('sentences: several expenses, days, Hindi and Hinglish', () => {
  assert.deepEqual(say('chai 40, auto 120 yesterday'), [['Chai', 40, T], ['Auto', 120, '2026-12-26']]);
  assert.equal(readSentence('chai 40, auto 120 yesterday', T).drafts[0]!.maybeDate, '2026-12-26', 'asks whether the chai was yesterday too');
  assert.deepEqual(say('yesterday chai 40 and auto 120'), [['Chai', 40, '2026-12-26'], ['Auto', 120, '2026-12-26']]);
  assert.deepEqual(say('ऑटो को ₹90 दिए'), [['ऑटो', 90, T]]);
  assert.deepEqual(say('कल पेट्रोल में ५०० रुपये लगे'), [['पेट्रोल', 500, '2026-12-26']]);
  assert.deepEqual(say('maine lunch pe 180 kharch kiye'), [['Lunch', 180, T]]);
  assert.deepEqual(say('rent 1.5k'), [['Rent', 1500, T]]);
});
test('sentences: doubtful amounts are asked about, never guessed quietly', () => {
  const pizza = readSentence('pizza 450 with 3 friends', T).drafts[0]!;
  assert.equal(pizza.amount, 45000); assert.ok(pizza.doubts.length);
  assert.deepEqual(readSentence('milk 500 ml 32', T).drafts[0]!.amount, 3200);
  assert.equal(readSentence('hello there', T).drafts.length, 0);
  const later = readSentence('dentist 700 tomorrow', T).drafts[0]!;
  assert.equal(later.date, T); assert.ok(later.doubts.length);
});

test('bank messages: the amount spent, not the balance', () => {
  const r = readMessage('Rs 1,249.50 debited from a/c **4321 on 03-12-26 to CORNER BOOKS. UPI Ref 611122233344. Avl bal Rs 88,000.00', T).drafts[0]!; assert.equal(r.amount, 124950); assert.equal(r.date, '2026-12-03'); assert.equal(r.ref, '611122233344'); assert.match(r.note, /corner books/i);
});
test('bank messages: what isn’t spending is left out with a reason', () => {
  for (const t of ['123456 is your OTP for a payment of Rs 500.00 at SHOP. Do not share.', 'Rs 5,000.00 credited to your a/c XX1234 on 02-12-26 by RAVI. Avl bal Rs 9,000.00', 'Your payment of Rs 300.00 to SHOP has failed. Any amount debited will be refunded.', 'Your card statement is ready. Total due Rs 8,450.00, minimum due Rs 400.00. Pay by 05-01-27.'])
    { const r = readMessage(t, T); assert.equal(r.drafts.length, 0, t); assert.ok(r.skipped[0]!.reason); }
});
test('bank messages: foreign money is never saved as rupees', () => {
  const r = readMessage('USD 12.00 spent on your credit card XX9876 at CLOUDHOST on 05-12-26.', T).drafts[0]!;
  assert.equal(r.amount, null); assert.ok(r.doubts.length);
});
test('a paste of several messages is told apart from a typed sentence', () => {
  const paste = 'Rs 60.00 debited from a/c XX1 on 01-12-26 to TEA HUT. UPI Ref 611122233301\n\nRs 75.00 debited from a/c XX1 on 02-12-26 to TEA HUT. UPI Ref 611122233302';
  assert.ok(looksLikeBank(paste)); assert.ok(!looksLikeBank('chai 40, auto 120'));
  assert.deepEqual(readMessages(paste, T).drafts.map((d) => d.amount), [6000, 7500]);
});

const read = (csv: string) => readStatement(readRows(parseDelimited(csv), T), T);
test('statements: every row is proved against the running balance', () => {
  const good = read('Date,Narration,Debit,Credit,Balance\n01/12/2026,"UPI-TEA, HUT-x@y-611122233301",60.00,,940.00\n02/12/2026,SALARY,,500.00,1440.00\n03/12/2026,ATM CASH WITHDRAWAL,200.00,,1240.00');
  assert.deepEqual([good.rows, good.checked, good.disagree], [3, 2, 0]);
  assert.deepEqual(good.drafts.map((d) => [d.amount, Boolean(d.hold)]), [[20000, true], [6000, false]]);
  assert.equal(good.skipped.length, 1);
  const bad = read('Date,Narration,Debit,Credit,Balance\n01/12/2026,A,60.00,,940.00\n02/12/2026,B,70.00,,930.00');
  assert.equal(bad.disagree, 1); assert.ok(bad.drafts.some((d) => d.doubts.length));
});
test('statements: the balance decides direction when the file doesn’t say, in either order', () => {
  const rows = ['05-12-2026  SHOP  50.00  900.00', '04-12-2026  REFUND  25.00  950.00', '03-12-2026  FOOD  75.00  925.00'];
  for (const list of [rows, [...rows].reverse()]) { const s = readStatement(readLines(list, T), T); assert.deepEqual(s.drafts.map((d) => d.amount), [5000, 7500]); assert.equal(s.skipped.length, 1); }
});
test('statements: two identical payments keep separate, stable marks', () => {
  const csv = 'Date,Details,Amount\n01/12/2026,BUS CARD,20.00\n01/12/2026,BUS CARD,20.00';
  const a = read(csv).drafts.map((d) => d.ref), b = read(csv).drafts.map((d) => d.ref);
  assert.notEqual(a[0], a[1]); assert.deepEqual(a, b);
});
test('statements: a file with no transactions says so', () => assert.throws(() => read('Name,Phone\nA,1'), /No transactions/));

test('receipts: the total, not the subtotal, cash given or change', () => {
  const { draft } = readReceipt(lines('CITY BAKERY', 'Date 09/12/2026', 'Bread 45.00', 'Sub Total 145.00', 'GST 5% 7.25', 'Grand Total 152.25', 'Cash 200.00', 'Change 47.75'), T);
  assert.deepEqual([draft.amount, draft.date, draft.note], [15225, '2026-12-09', 'City Bakery']);
});
test('receipts: a ₹ that may have been read as a digit is asked about', () => {
  const at = (over: Partial<Seen>) => readReceipt([{ text: 'Paid to Asha Stores', sure: 95 }, { text: '389', sure: 95, ...over }, { text: 'UPI Ref No: 611122233344', sure: 95 }], T).draft;
  const unsure = at({});
  assert.ok(unsure.doubts.some((d) => d.includes('₹'))); assert.ok(unsure.maybeAmounts?.includes(8900));
  assert.ok(!at({ certain: true }).doubts.some((d) => d.includes('₹')));
  assert.equal(at({ text: '₹89' }).amount, 8900);
});
test('receipts: a total that lost its end is questioned, one that adds up isn’t', () => {
  assert.ok(readReceipt(lines('SHOP', '01/12/2026', 'Rice 250.00', 'Tea 100.00', 'Grand Total 35'), T).draft.doubts.length);
  const good = readReceipt(lines('SHOP', '01/12/2026', 'Rice 250.00', 'Tea 100.00', 'Grand Total 350.00'), T);
  assert.ok(good.proved); assert.deepEqual(good.draft.doubts, []);
});
test('receipts: no total means no amount', () => assert.equal(readReceipt(lines('HELLO', 'WORLD'), T).draft.amount, null));

test('doubles: the same reference is certain, the same amount nearby is a question', () => {
  const old = (id: string, over: Partial<Expense>): Expense => ({ kind: 'expense', id, amount: 6000, date: '2026-12-01', categoryId: 'food', note: 'Tea', method: 'upi', at: 1, ...over });
  const d = newDraft({ amount: 6000, date: '2026-12-02', note: 'TEA HUT', method: 'upi', ref: '611122233301' });
  assert.equal(findTwins([d], [old('a', { ref: '611122233301' })], false).get(d.id)?.certain, true);
  assert.equal(findTwins([d], [old('a', {})], false).get(d.id)?.certain, false);
  assert.equal(findTwins([d], [old('a', { ref: '999922233301' })], false).size, 0, 'another reference is another payment');
  const e = newDraft({ amount: 6000, date: '2026-12-01', note: 'x', method: 'upi' });
  assert.equal(findTwins([d, e], [old('a', {})], false).size, 1, 'one expense explains only one draft');
});
