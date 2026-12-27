// Asking, reminders and learning from corrections, the way a person would use them
import { after, before, test } from 'node:test';
import type { Browser } from 'puppeteer-core';
import { addDays, addMonths, monthOf, today } from '../../shared/dates.ts';
import { browser, person, serve } from '../kit.ts';
import { actions, assert, chrome, PASSWORD, quit, until, wait } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
let b: Browser;
let n = 0;
before(async () => { [s, b] = await Promise.all([serve({}, false, 'dist'), chrome()]); });
after(async () => { await quit(b); await s.stop(); });
const BOX = 'Type an expense, paste bank messages or ask a question';

/** A signed-in page for an account that already holds these items */
async function having(items: object[]) {
  const name = `insight${++n}`;
  const api = browser(s.url);
  const { user } = (await api.post('/auth/signup', { ...person(name), password: PASSWORD })).body;
  const r = await api.post('/sync', { user: user.id, since: 1e9, ops: items.map((item) => ({ op: crypto.randomUUID(), base: 0, deleted: false, item })) });
  assert.ok(r.body.results.every((x: { status: string }) => x.status === 'ok'), JSON.stringify(r.body));
  const context = await b.createBrowserContext();
  const page = await context.newPage();
  const base = s.url.replace('/api', '');
  const d = actions(page, base);
  await d.signIn(person(name).email); await d.synced();
  const stored = async () => (await s.db.items.find({ user: user.id }).toArray()).map((x) => ({ ...x.item, deleted: x.deleted }) as any);
  return { ...d, base, stored };
}
const spend = (id: string, date: string, rupees: number, note: string, categoryId = 'food') => ({ kind: 'expense', id, amount: rupees * 100, date, categoryId, note, method: 'upi', at: 1 });
const last = addMonths(monthOf(today()), -1);

test('a question typed on Home is answered, follow-ups work, and nothing leaves the device', async () => {
  const d = await having([spend('a', today(), 120, 'Swiggy'), spend('b', today(), 80, 'Chai'), spend('c', `${last}-03`, 500, 'Swiggy')]);
  await d.page.setOfflineMode(true);
  const sent: string[] = [];
  d.page.on('request', (r) => sent.push(`${r.url()} ${r.postData() ?? ''}`));
  await d.fill(BOX, 'How much did I spend on food this month?'); await d.press('Ask');
  await d.sees('You spent ₹200 on Eating out this month');
  const FOLLOW = 'Ask about your spending, in English or Hindi';
  await d.fill(FOLLOW, 'and last month?'); await d.press('Ask');
  await d.sees('You spent ₹500 on Eating out in ');
  await d.press('How much did I spend on food this month?'); await d.sees('You spent ₹200');
  await d.fill(FOLLOW, 'what is my salary'); await d.press('Ask'); await d.sees('doesn’t know about salary');
  assert.deepEqual(sent.filter((x) => /salary|food/i.test(x)), []);
  await d.page.setOfflineMode(false);
});
test('a regular payment is suggested, added, due, paid from the reminder, and its price rise noticed', async () => {
  // Due today, with three earlier payments a week apart
  const week = [28, 21, 14, 7].map((k, i) => spend(`w${i}`, addDays(today(), -k), 150, 'Tiffin'));
  const d = await having([...week, spend('w9', addDays(today(), -35), 150, 'Tiffin'), { kind: 'budget', id: `budget:total:${last}`, categoryId: null, from: last, amount: 5000000 }]);
  await d.sees('Tiffin looks like a regular payment');
  await d.page.goto(`${d.base}/bills`);
  await d.press('Add Tiffin to bills'); await d.sees('Due today');
  await d.go('Home'); await d.sees('for bills'); await d.synced();
  assert.equal((await d.stored()).filter((x) => x.kind === 'bill').length, 1);
  await d.press('Record Tiffin as paid'); await d.page.waitForSelector('dialog');
  await d.fill('Amount in rupees', '180'); await d.submit();
  await until('the bill to move on', async () => !(await d.text()).includes('Due today'));
  await d.page.goto(`${d.base}/bills`); await d.sees('Last time you paid ₹180');
  await d.press('Update the bill'); await d.sees('Tiffin is now ₹180'); await d.synced();
  assert.equal((await d.stored()).find((x) => x.kind === 'bill').amount, 18000);
  await d.page.$$eval('.bill .what', (l) => (l[0] as HTMLElement).click());
  await d.press('Stop reminding'); await d.sees('1 not reminding');
  assert.ok(!(await d.text()).includes('looks like a regular'), 'not suggested again');
});
test('a bill can be added by hand, and the calendar file holds it', async () => {
  const d = await having([]);
  await d.page.goto(`${d.base}/bills`);
  await d.page.evaluate(() => { URL.createObjectURL = ((o) => (blob: Blob) => { void blob.text().then((t) => ((window as any).saved = t)); return o.call(URL, blob); })(URL.createObjectURL); });
  await d.press('Add a bill');
  await d.submit(); await d.sees('Give it a name');
  await d.fill('Name', 'Rent'); await d.fill('Amount in rupees', '12000'); await d.fill('Category', 'home'); await d.fill('Next due', addDays(today(), 3));
  await d.submit(); await d.sees('in 3 days'); await d.sees('About ₹12,000 a month');
  await d.press('Add to calendar');
  await until('the file', () => d.page.evaluate(() => (window as any).saved));
  const file = await d.page.evaluate(() => (window as any).saved as string);
  assert.match(file, new RegExp(`DTSTART;VALUE=DATE:${addDays(today(), 3).replaceAll('-', '')}`)); assert.match(file, /SUMMARY:Rent\\, ₹12\\,000/);
});
test('it learns from a correction and offers to move the rest', async () => {
  const d = await having([spend('a', today(), 300, 'Kaveri', 'food'), spend('b', addDays(today(), -1), 200, 'Kaveri', 'food'), spend('c', addDays(today(), -2), 100, 'Kaveri', 'food')]);
  await d.open('Kaveri'); await d.choose('Groceries'); await d.submit();
  await d.sees('Move 2 more “Kaveri”');
  // Two of three still say Eating out, but the correction is the latest lesson.
  await d.press('Add expense'); await d.fill('Amount in rupees', '90'); await d.fill('Note (optional)', 'kaveri');
  await d.sees('Groceries is suggested from the note'); await d.submit(); await d.synced();
  await until('the new one', async () => (await d.stored()).some((x) => x.note === 'kaveri' && x.categoryId === 'groceries'));
  await d.page.goto(d.base); await d.sees('Kaveri');
  await until('one still under Eating out', () => d.page.$$eval('.rows button', (l) => { const x = l.find((e) => e.textContent!.includes('Eating out')) as HTMLElement; x?.click(); return Boolean(x); }));
  await d.page.waitForSelector('dialog'); await d.choose('Groceries'); await d.submit();
  await d.press('Move 1 more “Kaveri”'); await d.sees('1 more moved to Groceries');
  await until('all four', async () => (await d.stored()).filter((x) => x.categoryId === 'groceries').length === 4);
  await d.press('Undo'); await until('undo to sync', async () => (await d.stored()).filter((x) => x.categoryId === 'food').length === 1);
});
test('when two categories are equally likely, both are offered and neither is assumed', async () => {
  const d = await having(['food', 'family', 'food', 'family', 'food', 'family'].map((c, i) => spend(`p${i}`, addDays(today(), -i), 100, 'Priya', c)));
  await d.fill(BOX, 'Priya 140'); await d.press('Read'); await d.sees('Check before adding');
  await wait(100);
  assert.equal(await d.page.$$eval('main select', (l) => l.some((x) => (x as HTMLSelectElement).value === '')), true, 'left for you to choose');
  await d.press('Put Priya in Family and gifts');
  await d.press('Add 1, ₹140'); await d.synced();
  await until('it to be saved', async () => (await d.stored()).filter((x) => x.categoryId === 'family').length === 4);
});
