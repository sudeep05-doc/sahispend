import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { Browser, Page } from 'puppeteer-core';
import { addDays, today } from '../../shared/dates.ts';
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
    ...Array.from({ length: 5000 }, (_, i) => ({ kind: 'expense', id: `e${i}`, amount: 1000 + i, date: addDays(today(), -Math.floor(i / 7)), categoryId: cats[i % 5], note: `Entry ${i}`, method: 'upi', at: i })),
  ];
  await Promise.all(Array.from({ length: 26 }, (_, i) => items.slice(i * 200, (i + 1) * 200)).filter((l) => l.length).map((l) => api.post('/sync', { user: user.id, since: 1e9, ops: l.map((item) => ({ op: crypto.randomUUID(), base: 0, deleted: false, item })) })));
});
after(async () => { await quit(b); await s.stop(); });

const found: string[] = [];
async function check(page: Page, name: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) found.push(`${name} is ${over}px too wide`);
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
    await page.waitForSelector('form'); await check(page, 'sign in');
    await d.signIn('many@example.com'); await d.synced();
    for (const name of ['Home', 'Expenses', 'Budgets', 'Trends', 'Settings']) { await d.go(name); if (name === 'Settings') await d.sees('This device'); await wait(150); await check(page, name); }
    await d.go('Home');
    await d.press('Add expense');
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
  await d.go('Expenses'); await d.fill('Period', 'all'); await d.sees('across 5000 expenses');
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
