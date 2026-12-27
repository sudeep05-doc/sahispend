// Learned categories, bills, forecasts and questions
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pace } from '../shared/budget.ts';
import { addDays } from '../shared/dates.ts';
import { ask, isQuestion, understand, type Facts } from '../shared/insight/ask.ts';
import { changedAmount, dueBy, dueDay, dueList, findBills, nextDue, standing, toCalendar } from '../shared/insight/bills.ts';
import { forecast, headingOver } from '../shared/insight/forecast.ts';
import { learner, sameName } from '../shared/insight/learn.ts';
import { STARTER_CATEGORIES, type Bill, type Category, type Expense } from '../shared/items.ts';
import { formatMoney } from '../shared/money.ts';
import { questions } from './questions.ts';

const today = '2026-12-27';
const categories = STARTER_CATEGORIES.map((c) => ({ ...c, kind: 'category' })) as Category[];
let n = 0;
const e = (date: string, rupees: number, note: string, categoryId = 'food', over: Partial<Expense> = {}): Expense => ({ kind: 'expense', id: `e${++n}`, amount: Math.round(rupees * 100), date, categoryId, note, method: 'upi', at: n, ...over });
const newest = (l: Expense[]) => [...l].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
const bill = (over: Partial<Bill> = {}): Bill => ({ kind: 'bill', id: 'bill:1', name: 'Broadband', amount: 59900, varies: false, unit: 'month', every: 1, start: '2026-10-05', categoryId: 'bills', method: 'upi', off: false, ...over });

test('categories follow your own corrections', () => {
  const guess = learner(categories, newest([e('2026-12-01', 400, 'Sharma stores', 'groceries'), e('2026-12-03', 90, 'Office canteen', 'food')]));
  assert.equal(guess('sharma STORES').id, 'groceries', 'your own names, however they’re typed');
  assert.equal(guess('Swigy').id, 'food', 'a slip of the finger');
  assert.deepEqual(guess('Qwerty'), { id: null, maybe: [] }, 'asks when it has no idea');
  // Swiggy is food until you say otherwise, and an old expense corrected just now is the newest lesson.
  const old = e('2026-01-05', 300, 'Swiggy', 'groceries'), recent = e('2026-12-05', 300, 'Swiggy', 'food');
  assert.equal(learner(categories, [recent, old], (x) => (x === old ? 9 : 1))('Swiggy').id, 'groceries');
  assert.equal(learner(categories.filter((c) => c.id !== 'food'), [recent])('Swiggy').id, null, 'never a category you removed');
});
test('the amount tells two payments with one name apart, and no pattern means asking', () => {
  const l = newest([e('2026-12-02', 12000, 'Rahul', 'home'), e('2026-12-09', 80, 'Rahul', 'food'), e('2026-11-02', 12000, 'Rahul', 'home')]);
  assert.equal(learner(categories, l)('Rahul', 1200000).id, 'home');
  assert.equal(learner(categories, l)('Rahul', 9000).id, 'food');
  const back = newest(['food', 'family', 'food', 'family', 'food', 'family'].map((c, i) => e(`2026-12-0${i + 1}`, 100, 'Priya', c)));
  const g = learner(categories, back)('Priya', 10000);
  assert.equal(g.id, null); assert.deepEqual([...g.maybe].sort(), ['family', 'food']);
});
test('one correction can move the others with the same name', () => {
  const l = [e('2026-12-01', 10, 'Amazon', 'shopping'), e('2026-12-02', 10, 'amazon ', 'shopping'), e('2026-12-03', 10, 'Amazon Prime', 'fun')];
  assert.deepEqual(sameName(l, { ...l[0]!, categoryId: 'learning' }).map((x) => x.id), [l[1]!.id]);
  assert.deepEqual(sameName(l, { ...l[0]!, note: '' }), []);
});

test('due days cope with short months and leap years', () => {
  const b = { unit: 'month', every: 1, start: '2027-01-31' } as const;
  assert.deepEqual([1, 2, 3].map((k) => dueDay(b, k)), ['2027-02-28', '2027-03-31', '2027-04-30']);
  assert.equal(nextDue(b, '2028-02-01'), '2028-02-29');
  assert.equal(nextDue({ unit: 'day', every: 28, start: '2026-12-01' }, '2026-12-30'), '2027-01-26');
});
test('a bill is settled by paying it, early or late, and says so when it’s missed', () => {
  const b = bill();
  const at = (l: Expense[], day = today) => standing(b, newest(l), day);
  assert.deepEqual(at([], '2026-12-07'), { due: '2026-12-05', late: true, inDays: -2 });
  assert.equal(at([e('2026-12-08', 599, 'Broadband', 'bills')], '2026-12-09').due, '2027-01-05', 'paid late');
  assert.equal(at([e('2027-01-01', 599, 'broadband', 'bills')], '2027-01-02').due, '2027-02-05', 'paid early');
  assert.equal(at([e('2026-12-05', 40, 'Chai')], '2026-12-06').due, '2026-12-05', 'something else doesn’t settle it');
  assert.deepEqual(dueList([bill({ off: true })], [], today), []);
  assert.deepEqual(dueBy([bill({ unit: 'day', every: 7, start: '2026-12-02' })], [], '2026-12-08', '2026-12-31').map((d) => d.due), ['2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
  assert.equal(changedAmount(b, [e('2026-12-05', 699, 'Broadband', 'bills')], today), 69900);
  assert.equal(changedAmount(b, [e('2026-12-05', 599, 'Broadband', 'bills')], today), null);
});
test('regular payments are found, habits and one-offs aren’t', () => {
  const l: Expense[] = [];
  for (const [i, m] of ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].entries()) {
    l.push(e(`${m}-0${1 + (i % 2)}`, 12000, 'Rent', 'home'), e(`${m}-09`, 800 + i * 77, 'Electricity', 'bills'), e(`${m}-${11 + i * 3}`, 500 + i * 900, 'Amazon', 'shopping'));
  }
  for (let d = '2026-09-01'; d <= today; d = addDays(d, 1)) if (d.charCodeAt(9) % 3) l.push(e(d, 20 + (d.charCodeAt(9) % 4) * 5, 'Chai'));
  const found = findBills(newest(l), [], today);
  assert.deepEqual(found.map((b) => [b.name, b.varies, b.unit, b.every]), [['Rent', false, 'month', 1], ['Electricity', true, 'month', 1]]);
  assert.deepEqual(findBills(newest(l), found.map((b) => ({ ...b, off: true })), today), [], 'refusing one is remembered');
  assert.deepEqual(findBills(newest(l), found, '2027-06-01'), [], 'stopped payments aren’t suggested');
  assert.equal(findBills(newest(l), [], today)[0]!.id, found[0]!.id, 'two devices suggest the same bill, not two');
});
test('the calendar file is one phones can read', () => {
  const due = dueList([bill({ start: '2026-12-31', name: 'Rent; flat 4, 2nd floor — वर्षा अपार्टमेंट का किराया और रखरखाव' })], [], today);
  const text = toCalendar(due, formatMoney, new Date('2026-12-27T10:00:00Z'));
  assert.match(text, /DTSTART;VALUE=DATE:20261231\r\n/);
  assert.match(text, /BYMONTHDAY=28,29,30,31;BYSETPOS=-1/, 'the last day of every month');
  assert.match(text.replace(/\r\n /g, ''), /SUMMARY:Rent\\; flat 4\\, 2nd floor — वर्षा अपार्टमेंट का किराया और रखरखाव\\, ₹599\r\n/);
  for (const line of text.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test('money for bills is kept aside before saying what’s safe to spend', () => {
  assert.deepEqual(pace(2000000, 3000000, '2026-12', '2026-12-29', 700000), { limit: 3000000, left: 1000000, daysLeft: 3, perDay: 100000, reserved: 700000 });
  assert.equal(pace(2000000, 3000000, '2026-12', '2026-12-29', 1500000)!.perDay, 0);
});
test('the forecast adds up, waits for enough history and counts bills once', () => {
  const l: Expense[] = [];
  for (let d = '2026-10-01'; d < '2026-12-11'; d = addDays(d, 1)) l.push(e(d, 100, 'Lunch'));
  l.push(e('2026-10-20', 12000, 'Rent', 'home'), e('2026-11-20', 12000, 'Rent', 'home'));
  const rent = bill({ name: 'Rent', amount: 1200000, start: '2026-10-20', categoryId: 'home' });
  const f = forecast(newest(l), [rent], '2026-12-11')!;
  assert.equal(f.spent, 100000); assert.equal(f.dueTotal, 1200000);
  assert.equal(f.everyday, 210000, '21 ordinary days at ₹100, without the rent mixed in');
  assert.equal(f.likely, f.spent + f.dueTotal + f.everyday);
  assert.ok(f.low <= f.likely && f.likely <= f.high);
  assert.equal(forecast(newest(l).filter((x) => x.date > '2026-11-25'), [], '2026-12-11'), null);
  assert.equal(forecast([], [], today), null);
  assert.deepEqual(headingOver(newest(l), [rent], '2026-12-11', [{ id: 'food', limit: 200000 }, { id: 'home', limit: 5000000 }]).map((h) => h.id), ['food']);
});

// ---- questions ----
const facts = ((): Facts => {
  const l: Expense[] = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const often: [string, string, number, number][] = [['Chai', 'food', 20, .6], ['Coffee', 'food', 55, .2], ['Auto', 'transport', 70, .4], ['Metro', 'transport', 40, .3], ['Swiggy', 'food', 320, .2], ['Zomato', 'food', 280, .1], ['Uber', 'transport', 240, .1], ['Ola', 'transport', 210, .05], ['Vegetables', 'groceries', 180, .25], ['Dinner with friends', 'food', 700, .07], ['Blue Tokai', 'food', 280, .05], ['Shoes', 'shopping', 2400, .02], ['Petrol', 'transport', 500, .05], ['Medicines', 'health', 350, .05], ['Rahul', 'family', 500, .03]];
  for (let d = '2026-04-10'; d <= today; d = addDays(d, 1)) {
    for (const [note, c, rupees, p] of often) if (rnd() < p) l.push(e(d, rupees * (.6 + rnd() * .8), note, c, { method: rnd() < .7 ? 'upi' : rnd() < .5 ? 'cash' : 'card' }));
    if (d.endsWith('-01')) l.push(e(d, 9000, 'Room rent', 'home', { method: 'bank' }));
    if (d.endsWith('-05')) l.push(e(d, 199, 'Netflix', 'fun', { method: 'card' }));
    if (d.endsWith('-09')) l.push(e(d, 900 + rnd() * 400, 'Electricity', 'bills'));
  }
  return { expenses: newest(l), categories, bills: [bill({ name: 'Netflix', amount: 19900, categoryId: 'fun', start: '2026-12-05' }), bill({ id: 'bill:2', name: 'Room rent', amount: 900000, categoryId: 'home', start: '2026-12-01' })], budgets: [{ kind: 'budget', id: 'a', categoryId: null, from: '2026-01', amount: 3000000 }, { kind: 'budget', id: 'b', categoryId: 'food', from: '2026-01', amount: 600000 }], today };
})();
const total = (f: (x: Expense) => boolean) => formatMoney(facts.expenses.filter(f).reduce((a, x) => a + x.amount, 0));

test('questions in English, Hinglish and Hindi are read correctly', () => {
  const wrong = questions.filter(([q, want]) => {
    const u = understand(q, facts);
    const got = !u || 'slip' in u ? 'none' : 'cannot' in u ? 'cannot' : [
      u.query.measure + (u.query.measure === 'group' ? `/${u.query.by}` : '') + (u.query.measure === 'average' ? `/${u.query.per}` : ''),
      [...(u.query.method ? [`@${u.query.method}`] : []), ...u.query.categories, ...u.query.words.map((w) => `"${w}"`), ...u.query.without.categories.map((c) => `-${c}`), ...u.query.without.words.map((w) => `-"${w}"`), ...(u.query.min === null ? [] : [`>${Math.floor(u.query.min / 100)}`]), ...(u.query.max === null ? [] : [`<${Math.ceil(u.query.max / 100)}`])].join(' '),
      [u.query.period?.label, u.query.against?.label].filter(Boolean).join('~'),
      ...(u.unknown.length ? [`missed ${u.unknown}`] : []),
    ].join('|');
    if (got !== want) console.log(`${q}\n  got  ${got}\n  want ${want}`);
    return got !== want;
  });
  assert.equal(wrong.length, 0);
});
test('answers are the same sums done by hand', () => {
  const title = (q: string) => ask(q, facts).title;
  assert.equal(title('How much did I spend on food last month?'), `You spent ${total((x) => x.categoryId === 'food' && x.date.startsWith('2026-11'))} on Eating out in November`);
  assert.equal(title('how much on uber and ola by upi this year'), `You spent ${total((x) => ['Uber', 'Ola'].includes(x.note) && x.method === 'upi')} on “uber” and “ola” by UPI this year`);
  assert.equal(title('how much did i spend this month without rent'), `You spent ${total((x) => x.categoryId !== 'home' && x.date.startsWith('2026-12'))}, leaving out Rent and home, this month`);
  assert.match(ask('how much more on food than last month', facts).detail!, new RegExp(`${total((x) => x.categoryId === 'food' && x.date >= '2026-11-01' && x.date <= '2026-11-27').replace('.', '\\.')} by the same day`), 'compares like with like');
  assert.equal(ask('how much did I spend on food last month', facts).list!.length, facts.expenses.filter((x) => x.categoryId === 'food' && x.date.startsWith('2026-11')).length);
});
test('it never guesses', () => {
  assert.equal(ask('tell me a joke', facts).ok, false);
  assert.match(ask('what is my salary', facts).title, /doesn’t know about salary/);
  assert.match(ask('how much on zomatto last month', facts).notice!, /Did you mean Zomato/);
  assert.match(ask('how much on dentist', facts).title, /Nothing recorded on “dentist”/);
  assert.match(ask('how much did I spend flibber this month', facts).notice!, /didn’t understand “flibber”/, 'says which words it left out');
  assert.match(ask('how much more this year than last year', facts).title, /nothing in 2025 to compare/);
  assert.match(ask('how much will I spend in march 2027', facts).title, /only look ahead to the end of this month/);
  for (const q of ['', '?', '???', 'how much', '₹', '((((', 'on on on', 'how much on *', 'x'.repeat(300), '\ue000 \ue001', 'compare', 'than', 'excluding', 'over 99999999999999999999']) for (const f of [facts, { ...facts, expenses: [], bills: [], budgets: [], categories: [] }]) assert.ok(ask(q, f).title, q);
});
test('a follow-up keeps what came before', () => {
  let before = ask('How much did I spend on food last month?', facts).query;
  const next = (q: string) => { const a = ask(q, facts, before); before = a.query ?? before; return a.read.join(', '); };
  assert.equal(next('and in october?'), 'Eating out, October');
  assert.equal(next('what about transport'), 'Transport, October');
  assert.equal(next('how many times'), 'Transport, October, How many');
  assert.equal(next('How much did I spend this month?'), 'All spending, This month', 'a whole question starts afresh');
});
test('expenses with numbers aren’t mistaken for questions', () => {
  for (const t of ['chai 40', 'spent 40 on chai', 'show tickets 500', 'list 40', 'find me 200 recharge', 'Did 200 recharge', 'चाय 20', 'total 500 petrol', 'Rs 250 debited from A/c XX12 to Zomato']) assert.equal(isQuestion(t), false, t);
  for (const t of ['how much on chai', 'chai pe kitna', 'कल कितना खर्च', 'expenses over 500?', 'how much did I spend in the last 7 days', 'biggest expense']) assert.equal(isQuestion(t), true, t);
});
