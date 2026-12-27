import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

export const chrome = () => {
  const path = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
  if (!path) throw new Error('Set CHROME to the path of Chrome or Chromium.');
  return puppeteer.launch({ executablePath: path });
};
/** Chrome may start Google's updater, which keeps Chrome's output pipes open for minutes. Let go of them. */
export async function quit(b: Browser) {
  const child = b.process();
  await b.close();
  child?.stdout?.destroy();
  child?.stderr?.destroy();
}
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(what: string, check: () => Promise<unknown>, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await check().catch(() => false)) return;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await wait(50);
  }
}
export const PASSWORD = 'correct horse 9';
export function actions(page: Page, base: string) {
  const text = () => page.evaluate(() => document.body.innerText);
  const a = {
    page, text,
    sees: (s: string, ms?: number) => until(`“${s}”`, async () => (await text()).includes(s), ms).catch(async (e) => { throw new Error(`${e.message}\n--- page says ---\n${(await text()).slice(0, 900)}`); }),
    press: async (name: string) => { const h = await page.waitForSelector(`::-p-aria([name="${name}"][role="button"])`, { timeout: 6000 }); await h!.evaluate((e) => (e as HTMLElement).click()); },
    go: async (name: string) => { await page.$$eval('nav a', (l, n) => (l.find((e) => e.textContent === n) as HTMLElement).click(), name); await wait(60); },
    fill: async (label: string, value: string) => {
      const h = await page.waitForSelector(`::-p-aria([name="${label}"])`, { timeout: 6000 });
      await h!.evaluate((e, v) => { const el = e as HTMLInputElement; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, value);
    },
    choose: (name: string) => until(`choice ${name}`, () => page.$$eval('dialog .chips label', (l, n) => { const i = l.find((e) => e.textContent!.endsWith(n))?.querySelector('input'); i?.click(); return Boolean(i); }, name)),
    async signUp(email: string) {
      await page.goto(base);
      await a.press('Create an account');
      await a.fill('Your name', 'Asha'); await a.fill('Email', email); await a.fill('Password', PASSWORD);
      await a.press('Create account'); await a.press('I’ve saved it');
      await a.sees('This month');
    },
    async signIn(email: string) { await page.goto(base); await a.fill('Email', email); await a.fill('Password', PASSWORD); await a.press('Sign in'); await a.sees('This month'); },
    async add(amount: string, category: string, note: string) {
      await a.press('Add expense');
      await a.fill('Amount in rupees', amount); await a.choose(category); await a.fill('Note (optional)', note);
      await page.$eval('dialog form', (f) => (f as HTMLFormElement).requestSubmit());
      await until('sheet to close', async () => !(await page.$('dialog')));
    },
    open: async (note: string) => { await until(`row ${note}`, () => page.$$eval('.rows button', (l, n) => { const b = l.find((e) => e.querySelector('b')!.textContent === n) as HTMLElement; b?.click(); return Boolean(b); }, note)); await page.waitForSelector('dialog'); },
    synced: () => a.sees('All synced'),
    submit: () => page.$eval('dialog form', (f) => (f as HTMLFormElement).requestSubmit()),
  };
  return a;
}
export { assert };
