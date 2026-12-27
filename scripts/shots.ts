// Takes the welcome page's pictures from the real app with its sample data. Run it after changing how a screen looks.
// Build and start the app first, then: node scripts/shots.ts
import { chrome, quit, wait } from '../tests/browser/kit.ts';

const base = process.argv[2] ?? 'http://localhost:8788';
const out = new URL('../client/public/shots/', import.meta.url).pathname;
const browser = await chrome();
try {
  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setViewport({ width: 390, height: 720, deviceScaleFactor: 2 });
  await page.goto(base);
  await page.waitForSelector('.pitch .primary').then((b) => b!.click());
  await page.waitForSelector('.rings');
  for (const [name, path] of [['home', '/'], ['accounts', '/accounts'], ['ask', '/ask?q=How+much+more+did+I+spend+on+food+than+last+month%3F'], ['bills', '/bills']] as const) {
    await page.goto(base + path);
    await page.waitForSelector('main h1');
    await page.addStyleTag({ content: '.trying, .update { display: none !important; }' });
    await wait(500);
    await page.screenshot({ path: `${decodeURIComponent(out)}${name}.webp` as `${string}.webp`, type: 'webp', quality: 80 });
  }
} finally { await quit(browser); }
