// What a visitor without an account can see and do
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Browser } from 'puppeteer-core';
import { person, serve } from '../kit.ts';
import { actions, assert, chrome, quit, until } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
let b: Browser;
// A copy, so a test can publish a new version without touching the real build
const dist = mkdtempSync(join(tmpdir(), 'sahispend-dist-'));
cpSync('dist', dist, { recursive: true });
before(async () => { [s, b] = await Promise.all([serve({}, false, dist), chrome()]); });
after(async () => { await quit(b); await s.stop(); rmSync(dist, { recursive: true }); });
async function visitor(calm = true) {
  const page = await (await b.createBrowserContext()).newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }]);
  const base = s.url.replace('/api', '');
  const calls: string[] = [], errors: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(r.url()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base);
  return { ...actions(page, base), base, calls, errors };
}
const databases = (d: { page: Awaited<ReturnType<typeof visitor>>['page'] }) => d.page.evaluate(async () => (await indexedDB.databases()).map((x) => x.name));

test('the welcome page reads what a visitor types, without sending it', async () => {
  const d = await visitor();
  await d.sees('Know what’s right to spend'); await d.sees('₹120');
  await d.press('हिन्दी'); await d.sees('₹60'); await d.sees('Groceries');
  await d.press('Bank message'); await d.sees('₹250'); await d.sees('Zomato');
  await d.fill('Try it here: type what you spent', 'petrol 500'); await d.sees('₹500'); await d.sees('Transport');
  await d.fill('Try it here: type what you spent', 'hello'); await d.sees('Add an amount');
  await d.fill('Try it here: type what you spent', ''); await d.sees('Add an amount');
  const broken = await d.page.$$eval('.phone img', async (l) => { for (const i of l as HTMLImageElement[]) i.loading = 'eager'; await Promise.all((l as HTMLImageElement[]).map((i) => i.decode())); return (l as HTMLImageElement[]).filter((i) => !i.naturalWidth || Math.abs(i.naturalWidth / i.naturalHeight - i.width / i.height) > 0.01).length; });
  assert.equal(broken, 0);
  assert.deepEqual([d.calls, d.errors], [[], []]);
});

test('the sample opens the real app without an account, keeps changes here, and leaves nothing behind', async () => {
  const d = await visitor();
  await d.press('Try it with sample data'); await d.sees('left to spend'); await d.sees('You’re trying SahiSpend');
  await d.add('77', 'Fun', 'Kite'); await d.sees('Kite');
  await d.page.reload(); await d.sees('Kite');
  await d.fill('Type an expense, bank message or question', 'Where did my money go?'); await d.press('Ask'); await d.sees('you spent');
  for (const name of ['Expenses', 'Budgets', 'Trends', 'Bills', 'Settings']) { await d.go(name); await until(name, () => d.page.$eval('h1', (h, n) => h.textContent === n, name)); }
  await d.sees('none of it is sent anywhere');
  const settings = await d.text();
  for (const s of ['Sign out', 'Change password', 'Delete account', 'Signed-in devices']) assert.ok(!settings.includes(s), `${s} needs an account`);
  await d.page.goto(`${d.base}/signin`); await d.sees('This month');
  assert.deepEqual([d.calls, d.errors], [[], []], 'the server is never contacted');
  await d.press('Close sample'); await d.sees('Know what’s right to spend');
  assert.deepEqual(await databases(d), []);
});

test('an account made from the sample starts empty', async () => {
  const d = await visitor();
  await d.press('Try it with sample data'); await d.sees('left to spend');
  await d.press('Create an account'); await d.sees('Create your account');
  await d.signUp(person('fresh').email); await d.sees('Add your first expense'); await d.synced();
  assert.ok(!(await d.text()).includes('trying SahiSpend'));
  assert.equal((await databases(d)).filter((n) => n === 'sahispend-demo').length, 0);
});

test('a sample from an earlier day is not reopened', async () => {
  const d = await visitor();
  await d.press('Try it with sample data'); await d.sees('left to spend');
  await d.page.evaluate(() => { const me = JSON.parse(localStorage.getItem('sahispend.me')!); localStorage.setItem('sahispend.me', JSON.stringify({ ...me, demo: '2020-01-01' })); });
  await d.page.reload(); await d.sees('Know what’s right to spend');
  await d.press('Try it with sample data'); await d.sees('left to spend'); await d.sees('Room rent');
});

test('a ring opens its own expenses, and counting ends on the exact amount', async () => {
  const d = await visitor(false);
  await d.press('Try it with sample data'); await d.sees('left to spend');
  const amounts = () => d.page.$eval('.hero .big', (e) => [...e.children].map((c) => c.textContent));
  await until('the count to finish', async () => { const [shown, exact] = await amounts(); return shown === exact; }, 3000);
  const ring = await d.page.$eval('.rings a[href*="c=food"]', (a) => { (a as HTMLElement).click(); return a.textContent!; });
  assert.match(ring, /^Eating out ₹[\d,]+ (left|over)$/);
  await until('its expenses', () => d.page.$$eval('.rows small', (l) => l.length > 0 && l.every((x) => x.textContent!.includes('Eating out'))));
  assert.equal(new URL(d.page.url()).searchParams.get('c'), 'food');
  assert.deepEqual(d.errors, []);
});

test('a new version that arrives during a first visit is applied by pressing Update', async () => {
  const d = await visitor();
  await d.page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 50)); });
  const worker = join(dist, 'sw.js');
  writeFileSync(worker, readFileSync(worker, 'utf8').replace(/VERSION = '\w+'/, "VERSION = 'newer'"));
  await d.page.evaluate(async () => { (window as any).old = true; await (await navigator.serviceWorker.getRegistration())!.update(); });
  await d.sees('A new version is ready');
  await d.press('Update');
  await until('the page to reload', () => d.page.evaluate(() => !(window as any).old && document.querySelector('.pitch') !== null));
  assert.ok(!(await d.text()).includes('A new version is ready'));
});
