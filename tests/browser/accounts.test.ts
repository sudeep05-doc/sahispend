import { after, before, test } from 'node:test';
import type { Browser } from 'puppeteer-core';
import { today } from '../../shared/dates.ts';
import { serve } from '../kit.ts';
import { actions, assert, chrome, quit, until, wait } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
let b: Browser;
const errors: string[] = [];
before(async () => { [s, b] = await Promise.all([serve({}, false, 'dist'), chrome()]); });
after(async () => { await quit(b); await s.stop(); });
async function device() {
  const page = await (await b.createBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 800 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => void d.accept());
  return actions(page, s.url.replace('/api', ''));
}
type Device = Awaited<ReturnType<typeof device>>;
const closed = (d: Device) => until('sheet to close', async () => !(await d.page.$('dialog')));
/** What the Accounts screen shows, by name */
const shows = async (d: Device) => { await d.go('Accounts'); await d.page.waitForSelector('.accounts'); await wait(60); return Object.fromEntries(await d.page.$$eval('.accounts li', (l) => l.map((x) => [x.querySelector('b')!.textContent, x.querySelector('strong')!.textContent]))); };
async function account(d: Device, type: string, name: string, amount: string, more: Record<string, string> = {}) {
  await d.go('Accounts');
  if (await d.page.$('.starts')) await d.page.$$eval('.starts button', (l, t) => (l.find((e) => e.querySelector('b')!.textContent === t) as HTMLElement).click(), type);
  else { await d.press('Add account'); await d.choose(type); }
  await d.fill('Name', name);
  await d.fill(type === 'Credit card' ? 'What you owe on it now, in rupees' : 'What it holds now, in rupees', amount);
  for (const [k, v] of Object.entries(more)) await d.fill(k, v);
  await d.submit(); await closed(d);
}
const three = async (d: Device) => {
  await account(d, 'Bank account', 'HDFC Bank', '10,000', { 'Last 4 digits (optional)': '4321' });
  await account(d, 'Cash', 'Cash', '');
  await account(d, 'Credit card', 'ICICI Platinum', '1500', { 'Credit limit (optional)': '20000', 'Last 4 digits (optional)': '9876' });
};
const stored = async (email: string, kind: string) => { const u = await s.db.users.findOne({ email }); return (await s.db.items.find({ user: u!._id, 'item.kind': kind, deleted: false } as object).toArray()).map((x) => x.item as any); };

test('balances follow spending, withdrawals, card bills, edits and undo', async () => {
  const d = await device();
  await d.signUp('acc@example.com');
  await d.sees('Track your balances');
  await three(d);
  assert.deepEqual(await shows(d), { 'HDFC Bank': '₹10,000', Cash: '₹0', 'ICICI Platinum': '₹1,500 owed' });
  await d.sees('After paying it, ₹8,500 is left');

  // UPI has only one place it can come from, so nothing has to be picked
  await d.add('250.50', 'Eating out', 'Biryani');
  await d.sees('₹250.50 added. HDFC Bank: ₹9,749.50 left');
  // Take out cash
  await d.press('Move money'); await d.fill('Amount in rupees', '2000');
  await d.submit(); await d.sees('Pick an account');
  await d.page.select('#mv-t', await d.page.$$eval('#mv-t option', (l) => (l.find((o) => o.textContent === 'Cash') as HTMLOptionElement).value));
  await d.submit(); await closed(d);
  assert.deepEqual(await shows(d), { 'HDFC Bank': '₹7,749.50', Cash: '₹2,000', 'ICICI Platinum': '₹1,500 owed' });

  // A card could be debit or credit, so it asks, then remembers
  await d.press('Add expense'); await d.fill('Amount in rupees', '400'); await d.choose('Shopping'); await d.choose('Card');
  await d.submit(); await d.sees('Pick where it was paid from');
  await d.choose('ICICI Platinum'); await d.submit(); await closed(d); await d.sees('ICICI Platinum: ₹1,900 owed');

  // Paying the bill moves money and isn't spending
  await d.page.$$eval('.accounts a', (l) => (l.at(-1) as HTMLElement).click()); await d.sees('₹18,100 of your ₹20,000 limit is available');
  await d.press('Pay the bill'); assert.equal(await d.page.$eval('dialog .amount input', (e) => (e as HTMLInputElement).value), '1900');
  await d.submit(); await closed(d);
  assert.deepEqual(await shows(d), { 'HDFC Bank': '₹5,849.50', Cash: '₹2,000', 'ICICI Platinum': '₹0 owed' });
  await d.go('Home'); await d.sees('₹650.50');

  // Editing and deleting an expense both change the balance
  await d.open('Biryani'); await d.fill('Amount in rupees', '300'); await d.choose('Cash'); await d.submit(); await closed(d);
  assert.deepEqual(await shows(d), { 'HDFC Bank': '₹6,100', Cash: '₹1,700', 'ICICI Platinum': '₹0 owed' });
  await d.go('Home'); await d.open('Biryani'); await d.press('Delete'); await closed(d);
  assert.equal((await shows(d)).Cash, '₹2,000');
  await d.press('Undo'); await wait(150); assert.equal((await shows(d)).Cash, '₹1,700');

  // The same on another device
  await d.synced();
  const other = await device(); await other.signIn('acc@example.com'); await other.synced();
  assert.deepEqual(await shows(other), await shows(d));
});

test('a balance that has drifted can be corrected, or explained', async () => {
  const d = await device();
  await d.signUp('drift@example.com'); await account(d, 'Cash', 'Purse', '500');
  await d.page.$eval('.accounts a', (e) => (e as HTMLElement).click());
  await d.press('Correct balance'); await d.fill('What you really have, in rupees', '420'); await d.sees('₹80 less than recorded');
  await d.press('Record the ₹80');
  await until('expense form', async () => (await d.page.$eval('dialog h2', (e) => e.textContent)) === 'Add expense');
  await d.choose('Other'); await d.submit(); await closed(d); await d.sees('₹420');
  await d.press('Correct balance'); await d.fill('What you really have, in rupees', '0'); await d.submit(); await closed(d);
  assert.equal((await shows(d)).Purse, '₹0');
  await d.press('Undo'); await wait(150); assert.equal((await shows(d)).Purse, '₹420');
  // Removing an account keeps its expenses
  await d.page.$eval('.accounts a', (e) => (e as HTMLElement).click()); await d.press('Change'); await d.press('Remove'); await d.sees('Its expenses are still there');
  await d.go('Expenses'); await d.sees('Purse');
});

test('bank messages find their accounts; withdrawals and salary move money', async () => {
  const email = 'msgs@example.com', d = await device();
  await d.signUp(email); await three(d); await d.go('Home');
  const [y, m, x] = today().split('-'), on = `${x}-${m}-${y!.slice(2)}`;
  const text = [`Rs 60.00 debited from a/c XX4321 on ${on} to TEA HUT. UPI Ref 611122233301`, `Rs 900.00 spent on card ending 9876 at TEA HUT on ${on}.`, `Rs 2,000.00 withdrawn from a/c XX4321 at ATM on ${on}. Avl bal Rs 9,000.00`, `Rs 45,000.00 credited to your a/c XX4321 on ${on} by salary. UPI Ref 611122233302`].join('\n\n');
  const read = async () => { await d.go('Home'); await d.fill('Type an expense, bank message or question', text); await d.press('Read'); await d.sees('Check before adding'); };
  await read();
  await until('4 rows', async () => (await d.page.$$('.checks > li')).length === 4);
  const all = await d.page.$$eval('.checks > li', (l) => l.map((r) => [...r.querySelectorAll('select')].map((e) => e.selectedOptions[0]!.textContent)));
  assert.deepEqual(all.map((r) => r.at(-1)), ['HDFC Bank', 'ICICI Platinum', 'To Cash', 'To HDFC Bank']);
  assert.deepEqual(all[2], ['From HDFC Bank', 'To Cash']);
  await d.page.$$eval('.checks .cat', (l) => { for (const e of l as HTMLSelectElement[]) if (!e.value) { e.value = 'food'; e.dispatchEvent(new Event('change', { bubbles: true })); } });
  await d.page.$eval('.bar .primary', (e) => (e as HTMLElement).click());
  await d.sees('2 expenses added, ₹960. 2 movements recorded');
  assert.deepEqual(await shows(d), { 'HDFC Bank': '₹52,940', Cash: '₹2,000', 'ICICI Platinum': '₹2,400 owed' });
  await d.go('Home'); await d.sees('₹960'); await d.synced();
  assert.equal((await stored(email, 'transfer')).length, 2);
  // The same messages again: nothing is ticked
  await read(); await until('nothing ticked', async () => (await d.page.$$('.checks [type=checkbox]:checked')).length === 0);
  await d.press('Discard');
  // Typed, and asked about
  await d.go('Home'); await d.fill('Type an expense, bank message or question', 'withdrew 500'); await d.press('Read'); await d.sees('Money moving, not spending');
  await d.page.$eval('.bar .primary', (e) => (e as HTMLElement).click()); await d.sees('1 movement recorded');
  await d.fill('Type an expense, bank message or question', 'How much cash do I have?'); await d.press('Ask'); await d.sees('₹2,500 in cash');
});

test('without accounts, nothing about adding an expense changes', async () => {
  const d = await device();
  await d.signUp('plain@example.com');
  await d.press('Add expense'); assert.ok(!(await d.text()).includes('Paid from'));
  await d.page.keyboard.press('Escape'); await closed(d);
  await d.fill('Type an expense, bank message or question', 'Rs 5,000.00 credited to your a/c XX1234 on 02-12-26 by RAVI. Avl bal Rs 9,000.00'); await d.press('Read'); await d.sees('Money you received');
});

test('no script errors on any page', () => assert.deepEqual(errors, []));
