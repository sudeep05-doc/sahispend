import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { Browser, Page } from 'puppeteer-core';
import { addDays, addMonths, monthOf, today } from '../../shared/dates.ts';
import { browser, person, serve } from '../kit.ts';
import { actions, assert, chrome, PASSWORD, quit, until, wait } from './kit.ts';

const axe = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
let s: Awaited<ReturnType<typeof serve>>;
let b: Browser;
before(async () => {
  [s, b] = await Promise.all([serve({}, false, 'dist'), chrome()]);
  const api = browser(s.url);
  const { user } = (await api.post('/auth/signup', { ...person('many'), password: PASSWORD })).body;
  const cats = ['food', 'groceries', 'transport', 'home', 'bills'];
  const items = [
    { kind: 'budget', id: 'budget:total:2024-01', categoryId: null, from: '2024-01', amount: 2000000 }, { kind: 'budget', id: 'budget:food:2024-01', categoryId: 'food', from: '2024-01', amount: 10000 },
    { kind: 'bill', id: 'bill:rent', name: 'Rent for the flat in Indiranagar', amount: 1850000, varies: false, unit: 'month', every: 1, start: addDays(today(), 2), categoryId: 'home', method: 'bank', off: false }, { kind: 'bill', id: 'bill:old', name: 'Gym', amount: 90000, varies: true, unit: 'month', every: 3, start: today(), categoryId: 'health', method: 'upi', off: true },
    { kind: 'account', id: 'hdfc', name: 'HDFC Bank salary account', type: 'bank', start: 9999999999, from: '2020-01-01', at: 0, limit: null, digits: ['1234', '5678'] }, { kind: 'account', id: 'cash', name: 'Cash', type: 'cash', start: -5000, from: '2020-01-01', at: 0, limit: null, digits: [] },
    { kind: 'account', id: 'card', name: 'Credit card for groceries', type: 'credit', start: -2500000, from: '2020-01-01', at: 0, limit: 2000000, digits: ['9876'] }, { kind: 'transfer', id: 't1', amount: 200000, date: today(), from: 'hdfc', to: 'card', note: 'Card bill', at: 5 }, { kind: 'transfer', id: 't2', amount: 4500000, date: today(), from: null, to: 'hdfc', note: '', at: 6 },
    // Months above ₹20,000 have the widest labels
    ...Array.from({ length: 6 }, (_, i) => ({ kind: 'expense', id: `big${i}`, amount: 2348000, date: `${addMonths(monthOf(today()), -i)}-01`, categoryId: 'learning', note: 'College fees', method: 'bank', at: i })),
    { kind: 'expense', id: 'z1', amount: 30000, date: today(), categoryId: 'food', note: 'Zomato', method: 'upi', at: 1 },
    ...Array.from({ length: 5000 }, (_, i) => ({ kind: 'expense', id: `e${i}`, amount: 1000 + i, date: addDays(today(), -Math.floor(i / 7)), categoryId: cats[i % 5], note: `Entry ${i}`, method: 'upi', at: i, accountId: 'hdfc' })),
  ];
  await Promise.all(Array.from({ length: 26 }, (_, i) => items.slice(i * 200, (i + 1) * 200)).filter((l) => l.length).map((l) => api.post('/sync', { user: user.id, since: 1e9, ops: l.map((item) => ({ op: crypto.randomUUID(), base: 0, deleted: false, item })) })));
});
after(async () => { await quit(b); await s.stop(); });

const found: string[] = [];
async function check(page: Page, name: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) found.push(`${name} is ${over}px too wide`);
  const cut = await page.$$eval('.cols button, .cols li', (l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
  if (cut) found.push(`${name}: ${cut} month labels don’t fit`);
  await page.evaluate(axe);
  const bad = await page.evaluate(async () => (await (window as any).axe.run()).violations.map((v: any) => `${v.id}: ${v.nodes[0].target} ${v.nodes[0].any[0]?.message ?? ''}`));
  found.push(...bad.map((x: string) => `${name}: ${x}`));
}
for (const [width, dark] of [[1280, false], [390, true], [320, false], [768, true]] as const) {
  test(`every screen fits and is accessible at ${width}px, ${dark ? 'dark' : 'light'}`, { timeout: 45_000 }, async () => {
    const page = await (await b.createBrowserContext()).newPage();
    await page.setViewport({ width, height: 800, isMobile: width < 700, hasTouch: width < 700 });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
    const d = actions(page, s.url.replace('/api', ''));
    await page.goto(s.url.replace('/api', ''));
    await page.waitForSelector('.pitch'); await check(page, 'welcome');
    for (const path of ['/signin', '/signup']) { await page.goto(s.url.replace('/api', '') + path); await page.waitForSelector('form'); await check(page, path); }
    await d.signIn('many@example.com'); await d.synced();
    for (const name of ['Home', 'Expenses', 'Budgets', 'Trends', 'Settings']) { await d.go(name); if (name === 'Settings') await d.sees('This device'); await wait(150); await check(page, name); }
    for (const [path, says] of [['/ask', 'Questions to try'], ['/ask?q=Where+did+my+money+go%3F', 'you spent'], ['/ask?q=how+much+on+zomatto', 'Did you mean'], ['/ask?q=average+per+month', 'on average'], ['/ask?q=how+much+is+in+my+accounts', 'You have'], ['/accounts/hdfc', 'What changed it'], ['/accounts/card', 'owed'], ['/accounts', 'over its limit'], ['/bills', 'Coming up']] as const) {
      await page.goto(s.url.replace('/api', '') + path);
      if (path !== '/ask') await d.sees(says); else await page.waitForSelector('.asks');
      await wait(150); await check(page, path);
    }
    await d.go('Accounts'); await d.press('Add account'); await d.choose('Credit card'); await d.fill('Last 4 digits (optional)', '1'); await d.submit(); await wait(100); await check(page, 'add an account');
    await page.keyboard.press('Escape'); await d.press('Move money'); await d.submit(); await wait(100); await check(page, 'move money');
    await page.keyboard.press('Escape'); await d.go('Home'); await d.fill('Type an expense, bank message or question', 'withdrew 500'); await d.press('Read'); await page.waitForSelector('.moves'); await check(page, 'check a movement');
    await d.press('Discard'); await d.go('Bills');
    await d.press('Add a bill'); await d.submit(); await wait(100); await check(page, 'add a bill');
    await page.keyboard.press('Escape');
    await d.go('Home');
    await d.press('Add expense');
    const icon = await page.$eval('dialog .chips .cat-icon svg', (e) => e.getBoundingClientRect().width);
    assert.ok(icon > 12, `category drawings show in the form, ${icon}px wide`);
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLInputElement).labels?.[0]?.textContent), 'Amount in rupees', 'ready to type the amount');
    await d.submit(); await wait(100); await check(page, 'add expense');
    const focus = await page.evaluate(() => document.activeElement?.closest('dialog') !== null);
    assert.ok(focus, 'keyboard focus is inside the form');
    assert.deepEqual(found.splice(0), []);
    await page.keyboard.press('Escape'); await until('Escape to close', async () => !(await page.$('dialog')));
  });
}
test('5,000 expenses stay quick', async () => {
  const page = await (await b.createBrowserContext()).newPage();
  const base = s.url.replace('/api', '');
  const d = actions(page, base);
  await d.signIn('many@example.com'); await d.synced();
  await page.goto(base);
  const open = await page.evaluate(async () => { while (!document.querySelector('.rows')) await new Promise((r) => setTimeout(r, 5)); return performance.now(); });
  await d.go('Expenses'); await d.fill('Period', 'all'); await d.sees('across 5007 expenses');
  const t = performance.now();
  await d.fill('Search notes, categories or an exact amount', 'entry 4999'); await d.sees('across 1 expense');
  const search = performance.now() - t;
  // Other programs can slow one try, so time the best of three. Time the app itself blocks the page is checked on every try.
  await page.evaluate(() => { (window as any).blocked = [0]; new PerformanceObserver((l) => (window as any).blocked.push(...l.getEntries().map((e) => e.duration))).observe({ entryTypes: ['longtask'] }); });
  const adds: number[] = [];
  for (let i = 0; i < 3; i++) { const from = performance.now(); await d.add('5', 'Groceries', 'Quick one'); adds.push(performance.now() - from); }
  const add = Math.min(...adds);
  const blocked = await page.evaluate(() => Math.max(...(window as any).blocked));
  console.log(`open ${Math.round(open)} ms, search ${Math.round(search)} ms, add through the form ${Math.round(add)} ms, longest block ${Math.round(blocked)} ms`);
  assert.ok(open < 2500 && search < 1000 && add < 1000 && blocked < 300, `open ${open}, search ${search}, add ${adds}, blocked ${blocked}`);
});
