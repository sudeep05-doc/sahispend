// Fills a local copy with a made-up person's spending, to try the app or take screenshots.
// Start the app first, then: node scripts/sample.ts
import { today } from '../shared/dates.ts';
import { sample } from '../shared/sample.ts';

const base = process.argv[2] ?? 'http://localhost:8788';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error('Sample data only goes into a copy on this computer.');
export const SAMPLE = { name: 'Asha Rao', email: 'asha@example.com', password: 'monsoon paper kite' };

const headers: Record<string, string> = { 'content-type': 'application/json', 'x-sahispend': '1' };
const up = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers, body: JSON.stringify(SAMPLE) });
const { user, error } = await up.json();
if (!up.ok) throw new Error(error);
headers.cookie = up.headers.get('set-cookie')!.split(';')[0]!;
const all = sample(today());
for (let i = 0; i < all.length; i += 200) {
  const ops = all.slice(i, i + 200).map((item) => ({ op: crypto.randomUUID(), base: 0, deleted: false, item }));
  const r = await (await fetch(`${base}/api/sync`, { method: 'POST', headers, body: JSON.stringify({ user: user.id, since: 1e9, ops }) })).json();
  const bad = r.results?.find((x: { status: string }) => x.status !== 'ok');
  if (bad || !r.results) throw new Error(JSON.stringify(bad ?? r));
}
console.log(`Added ${all.length} items. Sign in with the details at the top of scripts/sample.ts.`);
