import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import type { Browser, ElementHandle } from 'puppeteer-core';
import { serve } from '../kit.ts';
import { today as now } from '../../shared/dates.ts';
import { actions, assert, chrome, quit, until, wait } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
let b: Browser;
const dir = mkdtempSync(join(tmpdir(), 'sahispend-capture-'));
const errors: string[] = [], outside: string[] = [];
before(async () => { [s, b] = await Promise.all([serve({}, false, 'dist'), chrome()]); });
after(async () => { await quit(b); await s.stop(); rmSync(dir, { recursive: true }); });
async function device() {
  const c = await b.createBrowserContext();
  const page = await c.newPage();
  await page.setViewport({ width: 390, height: 800 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security|Refused/.test(m.text())) errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(s.url.replace('/api', '')) && !/^(blob|data):/.test(r.url())) outside.push(r.url()); });
  page.on('dialog', (d) => void d.accept());
  return actions(page, s.url.replace('/api', ''));
}
type Device = Awaited<ReturnType<typeof device>>;
const saved = (email: string) => s.db.users.findOne({ email }).then((u) => s.db.items.find({ user: u!._id, 'item.kind': 'expense', deleted: false }).toArray()).then((l) => l.map((x) => x.item as any));
const type = async (d: Device, text: string) => { await d.fill('Type an expense, paste bank messages or ask a question', text); await d.press('Read'); await d.sees('Check before adding'); };
const pick = async (d: Device, ...files: string[]) => { const i = (await d.page.waitForSelector('input[type=file]', { timeout: 6000 })) as ElementHandle<HTMLInputElement>; await i.uploadFile(...files); };
const rows = (d: Device) => d.page.$$eval('.checks > li', (l) => l.map((r) => ({ on: (r.querySelector('[type=checkbox]') as HTMLInputElement).checked, note: (r.querySelector('.what') as HTMLInputElement).value, amount: (r.querySelector('.sum input') as HTMLInputElement).value, category: (r.querySelector('.cat') as HTMLSelectElement).value, date: (r.querySelector('.day') as HTMLInputElement).value, why: r.querySelector('.why')?.textContent ?? '' })));
const addAll = async (d: Device) => { await d.page.$eval('.bar .primary', (e) => (e as HTMLElement).click()); };
/** Draws a receipt the way a photo would show it */
async function photo(name: string, html: string, css = '') {
  const p = await b.newPage();
  await p.setViewport({ width: 420, height: 640, deviceScaleFactor: 2 });
  await p.setContent(`<body style="margin:0;padding:26px;font:17px/1.6 'Courier New',monospace;background:#f4f1ea;color:#222;${css}">${html}`);
  const path = join(dir, name) as `${string}.png`;
  await p.screenshot({ path });
  await p.close();
  return path;
}
const line = (a: string, c: string) => `<div style="display:flex;justify-content:space-between"><span>${a}</span><span>${c}</span></div>`;

test('typed expenses are read, checked, and saved only after Add', async () => {
  const email = 'typed@example.com', d = await device();
  await d.signUp(email);
  await d.go('Budgets'); await d.press('Set budget'); await d.fill('Rupees a month', '1,000'); await d.submit(); await d.sees('of ₹1,000'); await d.go('Home');
  await type(d, 'chai 40, दूध के ₹60 दिए');
  assert.deepEqual((await rows(d)).map((r) => [r.on, r.note, r.amount]), [[true, 'Chai', '40'], [true, 'दूध', '60']]);
  await d.sees('Leaves ₹900 this month');
  await wait(600);
  assert.equal((await saved(email)).length, 0, 'nothing is stored before Add');
  await d.go('Home'); await d.sees('2 waiting for you to check');
  await d.page.$eval('.alert.wait', (e) => (e as HTMLElement).click()); await d.sees('Check before adding');
  await addAll(d); await d.sees('2 expenses added, ₹100'); await d.sees('₹900'); await d.synced();
  assert.deepEqual((await saved(email)).map((e) => e.amount).sort(), [4000, 6000]);
  await d.press('Undo'); await until('undone', async () => (await saved(email)).length === 0);
});

test('a missing category stops Add and asks', async () => {
  const d = await device();
  await d.signUp('gap@example.com');
  await type(d, 'zorbax 75');
  assert.equal((await rows(d))[0]!.category, '');
  await addAll(d); await d.sees('still needs an amount, category or date');
  await d.fill('Category for Zorbax', 'other'); await addAll(d); await d.sees('1 expense added, ₹75');
  // Remembered from last time
  await type(d, 'zorbax 80'); assert.equal((await rows(d))[0]!.category, 'other');
});

test('pasted bank messages: spending in, the rest explained, no doubles', async () => {
  const email = 'bank@example.com', d = await device(), day = now();
  const [y, m, x] = day.split('-');
  await d.signUp(email);
  const spent = `Rs.250.00 debited from A/c XX1234 on ${x}-${m}-${y!.slice(2)} to GREEN BASKET. UPI Ref 512345678901. Avl Bal Rs 9,000.00`;
  await type(d, `${spent}\n\nYour OTP is 445566 for a payment of Rs 999.00. Do not share it.`);
  assert.deepEqual((await rows(d)).map((r) => [r.on, r.amount, r.date]), [[true, '250', day]]);
  await d.sees('1 left out, and why');
  if (!(await rows(d))[0]!.category) await d.fill('Category for Green Basket', 'groceries');
  await addAll(d); await d.sees('1 expense added, ₹250');
  await type(d, spent);
  const again = (await rows(d))[0]!;
  assert.equal(again.on, false); assert.match(again.why, /Already added/);
});

test('a statement is checked against its own balance, and importing it twice adds nothing', async () => {
  const email = 'statement@example.com', d = await device();
  await d.signUp(email);
  const csv = join(dir, 'statement.csv');
  writeFileSync(csv, 'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/11/26,UPI-TEA CORNER-Q1@YBL-512345000001-UPI,40.00,,9960.00\n02/11/26,ATW-512967XXXXXX1234-PUNE,2000.00,,7960.00\n03/11/26,NEFT CR-ACME-SALARY,,50000.00,57960.00\n04/11/26,"POS 512967XXXXXX1234 BOOK, NOOK",499.50,,57460.50\n');
  await pick(d, csv); await d.sees('adds up with the statement’s own balance');
  const list = await rows(d);
  assert.deepEqual(list.map((r) => [r.on, r.amount]), [[true, '499.50'], [false, '2000'], [true, '40']]);
  for (const r of await rows(d)) if (r.on && !r.category) await d.fill(`Category for ${r.note}`, 'other');
  await addAll(d); await d.sees('2 expenses added, ₹539.50');
  await until('stored', async () => (await saved(email)).length === 2);
  await pick(d, csv); await d.sees('Nothing ticked');
  await d.press('Discard');
  writeFileSync(csv, 'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/11/26,TEA,40.00,,9960.00\n02/11/26,TEA,45.00,,9900.00\n');
  await pick(d, csv); await d.sees('add up with the balance'); await d.press('Discard');
  writeFileSync(join(dir, 'old.xls'), Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])); await pick(d, join(dir, 'old.xls')); await d.sees('older or locked Excel');
});

test('Excel files, saved web pages and locked PDFs open on the device', async () => {
  const d = await device();
  await d.signUp('files@example.com');
  const amounts = async () => (await rows(d)).map((r) => [r.date, r.amount]);

  const cell = (ref: string, v: string | number) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
  const sheet = [['Example Bank'], ['Date', 'Description', 'Debit', 'Credit', 'Balance'], [46327, 'Milk', 19.989999999999998, '', 980.01], [46328, 'Bus', 30, '', 950.01]];
  const xlsx = join(dir, 'statement.xlsx');
  writeFileSync(xlsx, zipSync({ 'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(`${'ABCDE'[x]}${y + 1}`, v)).join('')}</row>`).join('')}</sheetData></worksheet>`) }));
  await pick(d, xlsx); await d.sees('Check before adding');
  assert.deepEqual(await amounts(), [['2026-11-02', '30'], ['2026-11-01', '19.99']]);
  await d.press('Discard');

  const page = join(dir, 'page.xls');
  writeFileSync(page, '<html><body><table><tr><td>Welcome</td></tr></table><table><tr><th>Txn Date</th><th>Particulars</th><th>Debit</th><th>Credit</th><th>Balance</th></tr><tr><td>03-Nov-2026</td><td>Soap &amp; more</td><td>88.00</td><td></td><td>12.00</td></tr></table></body></html>');
  await pick(d, page); await d.sees('Check before adding');
  assert.deepEqual(await amounts(), [['2026-11-03', '88']]); assert.match((await rows(d))[0]!.note, /soap & more/i);
  await d.press('Discard');

  // A made-up statement; its password is sample123
  await pick(d, fileURLToPath(new URL('./locked.pdf', import.meta.url)));
  await d.sees('This statement is locked');
  await d.fill('Statement password', 'wrong'); await d.press('Open statement'); await d.sees('That password didn’t open it');
  await d.fill('Statement password', 'sample123'); await d.press('Open statement'); await d.sees('adds up with the statement’s own balance');
  assert.deepEqual(await amounts(), [['2026-11-07', '640.50'], ['2026-11-05', '35']]);
  assert.match((await rows(d))[0]!.note, /city books/i);
});

test('receipts and payment screenshots are read on the device, several at once', async () => {
  const d = await device();
  await d.signUp('photo@example.com');
  const bill = await photo('bill.png', `<center><b>GREEN LEAF CAFE</b><br>12 Lake Road Pune<br>Bill No 4471 &nbsp; 14/11/2026</center><hr>${line('Masala Dosa x2', '180.00')}${line('Filter Coffee', '60.00')}${line('Sub Total', '240.00')}${line('GST 5%', '12.00')}<hr><b>${line('Grand Total', '252.00')}</b><center>Paid by UPI<br>Thank you</center>`);
  const app = await photo('upi.png', '<center style="margin-top:60px">To Ramesh Tea Stall<div style="font-size:54px;line-height:2">₹145.00</div>Completed<br>16 Nov 2026, 9:14 am</center><br>UPI transaction ID<br>532198765432<br>Google Pay', 'background:#111;color:#eee;font-family:Arial');
  await pick(d, bill, app);
  await d.sees('Check before adding', 45_000);
  const list = await rows(d);
  assert.deepEqual(list.map((r) => [r.amount, r.date]), [['252', '2026-11-14'], ['145', '2026-11-16']], JSON.stringify(list));
  assert.match(list[0]!.note, /green leaf/i); assert.match(list[1]!.note, /ramesh/i);
  assert.equal((await d.page.$$('.photo')).length, 2, 'the photo is shown beside each amount');
  await d.press('Discard');
  // The reader is kept after its first use
  const up = s.down();
  try { await pick(d, bill); await d.sees('Check before adding', 30_000); assert.equal((await rows(d))[0]?.amount, '252'); } finally { await up(); }
});

test('sharing from another app opens the check screen', async () => {
  const d = await device();
  await d.signUp('share@example.com');
  await d.page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 50)); });
  await d.page.evaluate(() => { const f = document.createElement('form'); f.method = 'post'; f.action = '/share'; f.enctype = 'multipart/form-data'; const i = document.createElement('input'); i.name = 'text'; i.value = 'auto 120'; f.append(i); document.body.append(f); f.submit(); });
  await d.sees('Check before adding'); assert.equal((await rows(d))[0]?.amount, '120');
  assert.equal(await d.page.evaluate(async () => (await (await caches.open('shared-inbox')).keys()).length), 0, 'nothing is left behind');
});

test('the check screen works for everyone, on every size', async () => {
  const d = await device();
  await d.signUp('look@example.com');
  await type(d, 'chai 40, pizza 450 with 3 friends, zorbax 75, auto 120 yesterday');
  const axe = (await import('axe-core')).default.source;
  for (const [width, scheme] of [[320, 'light'], [390, 'dark'], [768, 'light'], [1280, 'dark'], [1280, 'light']] as const) {
    await d.page.setViewport({ width, height: 800 });
    await d.page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
    await wait(150);
    assert.ok(await d.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${width}`);
    const found = await d.page.evaluate(async (src) => { if (!(window as any).axe) new Function(src)(); return (await (window as any).axe.run()).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`); }, axe).catch(async () => { throw new Error('axe could not run'); });
    assert.deepEqual(found, [], `${width} ${scheme}`);
    if (process.env.SHOTS) await d.page.screenshot({ path: `${process.env.SHOTS}/check-${width}-${scheme}.png` });
  }
});

test('nothing left the device for another site, and no page errors', () => {
  assert.deepEqual(outside, []); assert.deepEqual(errors, []);
});
