import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balances, byDigits, endsOf, habits, history, totals } from '../shared/accounts.ts';
import { readMessage } from '../shared/capture/bank.ts';
import { findMoveTwins } from '../shared/capture/match.ts';
import { readMove } from '../shared/capture/move.ts';
import { ask } from '../shared/insight/ask.ts';
import type { Account, Expense, Method, Transfer } from '../shared/items.ts';
import { sample } from '../shared/sample.ts';
import { itemSchema } from '../server/schema.ts';

const T = '2026-12-27';
const acc = (id: string, type: Account['type'], start: number, over: Partial<Account> = {}): Account => ({ kind: 'account', id, name: id, type, start, from: '2026-12-10', at: 1000, limit: null, digits: [], ...over });
let n = 0;
const paid = (accountId: string | undefined, amount: number, date = '2026-12-12', over: Partial<Expense> = {}): Expense => ({ kind: 'expense', id: `e${++n}`, amount, date, categoryId: 'food', note: 'Tea', method: 'upi', at: 2000, ...(accountId && { accountId }), ...over });
const moved = (from: string | null, to: string | null, amount: number, date = '2026-12-12', over: Partial<Transfer> = {}): Transfer => ({ kind: 'transfer', id: `t${++n}`, amount, date, from, to, note: '', at: 2000, ...over });
const bank = acc('HDFC Bank', 'bank', 500000, { digits: ['4321', '7788'] }), cash = acc('Cash', 'cash', 20000), card = acc('ICICI Card', 'credit', -100000, { limit: 5000000, digits: ['9876'] });
const all = [bank, cash, card];

test('balances: spending, withdrawals, card bills and income all land in the right place', () => {
  const now = balances(all, [paid('HDFC Bank', 12050), paid('Cash', 4000), paid('ICICI Card', 30000), paid(undefined, 99999)], [moved('HDFC Bank', 'Cash', 50000), moved('HDFC Bank', 'ICICI Card', 100000), moved(null, 'HDFC Bank', 200000), moved('HDFC Bank', null, 10000)]);
  assert.deepEqual([...now.values()], [500000 - 12050 - 50000 - 100000 + 200000 - 10000, 20000 - 4000 + 50000, -30000]);
  assert.deepEqual(totals(all, now), { have: now.get('HDFC Bank')! + now.get('Cash')!, owe: 30000 });
});
test('balances: what came before the balance you typed isn’t taken off twice', () => {
  const list = [paid('Cash', 100, '2026-12-09'), paid('Cash', 200, '2026-12-10', { at: 999 }), paid('Cash', 400, '2026-12-10', { at: 1000 })];
  assert.equal(balances([cash], list, []).get('Cash'), 20000 - 400);
  assert.deepEqual(history(cash, list, []).map((e) => e.after), [19600, null, null]);
});
test('balances: moving money never creates or loses a paisa, in 300 random lives', () => {
  let s = 7; const r = (k: number) => (s = (s * 48271) % 2147483647) % k;
  for (let life = 0; life < 300; life++) {
    const ids = all.map((a) => a.id), es: Expense[] = [], ts: Transfer[] = [];
    let out = 0;
    for (let i = 0; i < 40; i++) {
      const amount = 1 + r(900000), a = r(3);
      if (r(2)) { es.push(paid(ids[a], amount)); out += amount; } else ts.push(moved(ids[a]!, ids[(a + 1 + r(2)) % 3]!, amount));
    }
    const now = balances(all, es, ts), t = totals(all, now);
    assert.equal(t.have - t.owe, 420000 - out);
    for (const a of all) assert.equal(history(a, es, ts)[0]?.after ?? a.start, now.get(a.id));
  }
});
test('which account: your habit first, then the only one it could be, otherwise it asks', () => {
  assert.equal(habits(all, [])('cash'), 'Cash');
  assert.equal(habits(all, [])('upi'), 'HDFC Bank');
  assert.equal(habits(all, [])('card'), undefined, 'debit or credit card isn’t known yet');
  const u = habits(all, [paid('HDFC Bank', 1, T, { method: 'card', note: 'Diesel' }), paid('ICICI Card', 1, T, { method: 'card', note: 'Books' })]);
  assert.deepEqual([u('card', 'books'), u('card', 'Diesel'), u('card', 'Shoes')], ['ICICI Card', 'HDFC Bank', 'HDFC Bank']);
  assert.equal(habits([cash], [paid('gone', 1)])('upi', 'Tea'), undefined, 'never a removed account');
});
test('bank messages: withdrawals, card bills and money in become movements between the right accounts', () => {
  const go = (text: string) => { const r = readMessage(text, T); const d = r.drafts[0] ?? r.skipped[0]!.move!; const e = endsOf(d.move!, d.tails, all, habits(all, [])); return [d.move, d.amount, e.from, e.to]; };
  assert.deepEqual(go('Rs 2,000.00 withdrawn from a/c XX4321 at ATM on 20-12-26. Avl bal Rs 9,000.00'), ['cash', 200000, 'HDFC Bank', 'Cash']);
  assert.deepEqual(go('Rs 45,000.00 credited to your a/c XX4321 on 01-12-26 by salary. Avl bal Rs 50,000.00'), ['in', 4500000, null, 'HDFC Bank']);
  assert.deepEqual(go('Payment of Rs 1,000.00 received on your credit card ending 9876 on 08-12-26.'), ['card', 100000, 'HDFC Bank', 'ICICI Card']);
  assert.deepEqual(go('Refund of Rs 250.00 from TEA HUT has been credited to your credit card XX9876 on 09-12-26.'), ['in', 25000, null, 'ICICI Card']);
  assert.deepEqual(go('Your a/c *4321 credited for Rs:60.00 on 08-12-2026 by Mob Bk. Never share OTP/PIN'), ['in', 6000, null, 'HDFC Bank']);
  assert.equal(readMessage('Refund of Rs 250.00 will be credited to your card XX9876 within 7 days.', T).skipped[0]!.move, undefined, 'only promised');
  assert.equal(readMessage('123456 is your OTP. Rs 500 will be debited. Never share OTP', T).skipped[0]!.reason, 'A security code, not a payment');
  const spent = readMessage('Rs 250.00 spent on card XX7788 at TEA HUT on 05-12-26.', T).drafts[0]!;
  assert.equal(byDigits(all, spent.tails)[0]!.id, 'HDFC Bank', 'a debit card belongs to its bank account');
});
test('typed movements are told apart from spending', () => {
  const go = (t: string) => { const d = readMove(t, all, T); return d && [d.move, d.amount, d.from, d.to]; };
  assert.deepEqual(go('withdrew 2000'), ['cash', 200000, undefined, undefined]);
  assert.deepEqual(go('2000 nikale atm se'), ['cash', 200000, undefined, undefined]);
  assert.deepEqual(go('transfer 5000 from hdfc to cash'), ['between', 500000, 'HDFC Bank', 'Cash']);
  assert.deepEqual(go('deposited 500 in bank'), ['between', 50000, 'Cash', 'HDFC Bank']);
  assert.equal(go('salary 45000')![0], 'in');
  assert.equal(go('paid credit card bill 5000')![0], 'card');
  for (const t of ['chai 40', 'paid 500 to maid salary', 'maid salary 3000', 'driver ko salary di 8000', 'atm charges 25', 'cash 200 for auto', 'milk 60', 'transfer fee 20', 'credit card annual fee 500', 'greeting card 50', 'movie 300 with card', 'moving boxes 400', 'add on pack 99', 'bus from home to bank 30', 'chai 40, auto 120', 'cash on delivery 700', 'lunch at the bank canteen 80'])
    assert.equal(go(t), null, t);
  assert.equal(readMove('withdrew 2000', [], T), null, 'nothing changes for people without accounts');
});
test('movements already recorded are noticed', () => {
  const d = { ...readMove('withdrew 2000', all, T)!, ref: 'r1' };
  assert.equal(findMoveTwins([d], [moved('HDFC Bank', 'Cash', 200000, T, { ref: 'r1' })]).get(d.id)?.certain, true);
  assert.equal(findMoveTwins([{ ...d, ref: undefined }], [moved('HDFC Bank', 'Cash', 200000, T)]).get(d.id)?.certain, false);
  assert.equal(findMoveTwins([d], [moved('HDFC Bank', 'Cash', 100000, T)]).size, 0);
});
test('questions about balances, without stealing questions about spending', () => {
  const facts = { expenses: [paid('Cash', 4000)], categories: [], budgets: [], bills: [], accounts: all, transfers: [], today: T };
  const say = (q: string) => ask(q, facts).title;
  assert.equal(say('How much is in my bank?'), '₹5,000 in HDFC Bank');
  assert.equal(say('how much cash do i have'), '₹160 in cash');
  assert.equal(say('kitna cash bacha hai'), '₹160 in cash');
  assert.equal(say('What do I owe on my credit card?'), '₹1,000 owed on ICICI Card');
  assert.equal(say('hdfc balance'), '₹5,000 in HDFC Bank');
  assert.equal(say('How much is in my accounts?'), 'You have ₹5,160');
  for (const q of ['How much is left this month?', 'How much did I spend with cash?', 'how much money did I spend on food', 'cash kharch kitna hua', 'which bills are left', 'Kitna paisa kharch hua']) assert.doesNotMatch(say(q), /HDFC|^₹\S+ in cash|You have ₹/, q);
  assert.equal(ask('bank balance', { ...facts, accounts: [] }).ok, false);
});
test('the server accepts good accounts and transfers and refuses broken ones', () => {
  const ok = (x: unknown) => itemSchema.safeParse(x).success;
  for (const x of [...all, moved(null, 'Cash', 1), moved('Cash', null, 1), paid('acc:cash', 1)]) assert.ok(ok({ ...x, id: 'a1', ...('from' in x && x.kind === 'transfer' && { from: x.from && 'a', to: x.to && 'b' }) }), JSON.stringify(x));
  const t = { ...moved('a', 'b', 100), id: 't1' };
  for (const x of [{ ...t, to: 'a' }, { ...t, from: null, to: null }, { ...t, amount: 0 }, { ...t, amount: 1.5 }, { ...t, extra: 1 }, { ...cash, start: 1.5 }, { ...cash, name: ' ' }, { ...cash, digits: ['1234567890123456'] }, { ...cash, type: 'gold' }, { ...paid('x', 1), accountId: '$ne x' }]) assert.equal(ok(x), false, JSON.stringify(x));
});
test('the sample’s accounts never dip below zero, and its card is paid off each month, on any day of a year', () => {
  for (let k = 0; k < 365; k += 5) {
    const today = new Date(Date.UTC(2026, 11, 27) - k * 86400000).toISOString().slice(0, 10);
    const items = sample(today), pick = <K extends string>(kind: K) => items.filter((i) => i.kind === kind) as any[];
    const a = pick('account'), es = pick('expense'), ts = pick('transfer');
    for (const x of a) {
      const h = history(x, es, ts).filter((e) => e.after !== null).map((e) => e.after!);
      if (x.type === 'credit') { assert.ok(Math.max(...h) <= 0 && Math.min(...h) > -x.limit, `${today} card ${Math.min(...h)} ${Math.max(...h)}`); }
      else assert.ok(Math.min(...h) >= 0, `${today} ${x.name} ${Math.min(...h) / 100}`);
    }
  }
});
