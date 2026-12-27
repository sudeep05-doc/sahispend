import { after, before, test } from 'node:test';
import type { Browser } from 'puppeteer-core';
import { serve } from '../kit.ts';
import { actions, assert, chrome, PASSWORD, quit, until, wait } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
let b: Browser;
const errors: string[] = [];
before(async () => { [s, b] = await Promise.all([serve({}, false, 'dist'), chrome()]); });
after(async () => { await quit(b); await s.stop(); });
async function device() {
  const c = await b.createBrowserContext();
  const page = await c.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => void d.accept());
  return actions(page, s.url.replace('/api', ''));
}
const ready = (d: Awaited<ReturnType<typeof device>>) => d.page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 50)); return Boolean(navigator.serviceWorker.controller); });
const saved = (email: string) => s.db.users.findOne({ email }).then((u) => s.db.items.find({ user: u!._id, 'item.kind': 'expense', deleted: false }).toArray()).then((l) => l.map((x) => x.item as { note?: string; amount?: number }));

test('the whole day works with the server gone, and catches up afterwards', async () => {
  const email = 'offline@example.com';
  const phone = await device();
  await phone.signUp(email);
  await phone.go('Budgets'); await phone.press('Set budget'); await phone.fill('Rupees a month', '1,000'); await phone.submit(); await phone.sees('of ₹1,000');
  await phone.go('Home');
  await phone.add('250.50', 'Groceries', 'Vegetables');
  await phone.sees('₹749.50'); await phone.synced();
  assert.ok(await ready(phone), 'the app is stored for offline use');

  const up = s.down();
  await phone.page.reload();
  await phone.sees('₹749.50');
  await phone.add('0.10', 'Eating out', 'Toffee'); await phone.add('0.20', 'Eating out', 'Mint');
  await phone.sees('₹749.20');
  await phone.sees('Not synced yet');
  await phone.open('Vegetables'); await phone.fill('Amount in rupees', '300'); await phone.submit(); await phone.sees('₹699.70');
  await phone.open('Mint'); await phone.press('Delete'); await phone.sees('₹699.90');
  await phone.press('Undo'); await phone.sees('₹699.70');
  await phone.sees('saved on this device');
  await phone.page.goto(`${s.url.replace('/api', '')}/expenses`);
  await phone.sees('₹300.30 across 3 expenses');
  assert.equal((await saved(email)).length, 1, 'the server really was away');

  await up();
  await phone.page.evaluate(() => dispatchEvent(new Event('online')));
  await phone.synced();
  assert.deepEqual((await saved(email)).map((e) => e.amount).sort((x, y) => x! - y!), [10, 20, 30000]);
  const laptop = await device();
  await laptop.signIn(email); await laptop.sees('₹699.70');
});

test('two devices changing one expense leads to a choice, not a loss', async () => {
  const [phone, laptop] = await Promise.all([device(), device()]);
  await phone.signUp('two@example.com'); await phone.add('100', 'Transport', 'Auto'); await phone.synced();
  await laptop.signIn('two@example.com'); await laptop.sees('Auto');
  await phone.open('Auto'); await phone.fill('Amount in rupees', '120'); await phone.submit(); await phone.sees('₹120'); await wait(500); await phone.synced();
  await laptop.open('Auto'); await laptop.fill('Amount in rupees', '150'); await laptop.submit();
  await laptop.sees('1 change needs your decision');
  await laptop.page.click('.alert'); await laptop.sees('On the other device'); await laptop.sees('₹120'); await laptop.sees('₹150');
  await laptop.page.$$eval('.versions button', (l) => (l[0] as HTMLElement).click());
  await laptop.sees('All settled'); await laptop.synced();
  await until('server keeps 150', async () => (await saved('two@example.com'))[0]!.amount === 15000);
});

test('a session ended elsewhere hides the data but keeps unsent work', async () => {
  const d = await device();
  await d.signUp('ended@example.com'); await d.synced();
  const up = s.down();
  await d.add('75', 'Health', 'Tablets'); await d.sees('saved on this device');
  const u = await s.db.users.findOne({ email: 'ended@example.com' });
  await s.db.sessions.deleteMany({ user: u!._id });
  await up(); await d.page.evaluate(() => dispatchEvent(new Event('online')));
  await d.sees('Sign in again'); await d.sees('1 unsent change');
  assert.ok(!(await d.text()).includes('Tablets'));
  await d.page.reload(); await d.sees('1 unsent change');
  await d.fill('Password', PASSWORD); await d.press('Sign in');
  await d.sees('Tablets'); await d.synced();
  assert.equal((await saved('ended@example.com')).length, 1);
});

test('signing out clears the device, even without a connection', async () => {
  const d = await device();
  await d.signUp('leave@example.com'); await d.add('60', 'Fun', 'Arcade'); await d.synced(); assert.ok(await ready(d));
  const up = s.down();
  await d.go('Settings'); await d.press('Sign out'); await d.press('Create an account').catch(() => assert.fail('still signed in'));
  assert.deepEqual(await d.page.evaluate(async () => (await indexedDB.databases()).map((x) => x.name)), []);
  assert.ok(!(await d.page.evaluate(() => JSON.stringify(localStorage))).includes('leave@'));
  await up(); await d.page.reload();
  const u = await s.db.users.findOne({ email: 'leave@example.com' });
  await until('server session to end', async () => (await s.db.sessions.countDocuments({ user: u!._id })) === 0);
});

test('categories can be removed without orphaning expenses, and exports are exact', async () => {
  const d = await device();
  await d.signUp('cats@example.com'); await d.add('12.05', 'Fun', '=1+1, "quoted"'); await d.synced();
  await d.go('Settings'); await d.press('Edit Fun'); await d.press('Remove category'); await d.sees('Choose where its expenses should go');
  await d.fill('1 expense uses this. Move it to', 'learning'); await d.press('Remove category'); await d.sees('Fun removed'); await wait(500); await d.synced();
  const u = await s.db.users.findOne({ email: 'cats@example.com' });
  const doc = await s.db.items.findOne({ user: u!._id, 'item.kind': 'expense' });
  assert.equal((doc!.item as { categoryId?: string }).categoryId, 'learning', 'the move reached the server');
  await d.page.evaluate(() => { const real = URL.createObjectURL; (window as any).files = []; URL.createObjectURL = (x) => { (window as any).files.push((x as Blob).text()); return real(x); }; HTMLAnchorElement.prototype.click = () => {}; });
  await d.press('Spreadsheet (CSV)');
  const csv = await d.page.evaluate(async () => (window as any).files[0]);
  assert.match(csv, /,12\.05,Learning,"'=1\+1, ""quoted""",UPI,$/);
});

test('no script errors on any page', () => assert.deepEqual(errors, []));
