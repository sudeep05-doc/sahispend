// Fills a local copy with a made-up person's spending, to try the app or take screenshots.
// Start the app first, then: node scripts/sample.ts
import { addMonths, daysInMonth, today } from '../shared/dates.ts';
import { budgetId, type Expense, type Item, type Method } from '../shared/items.ts';

const base = process.argv[2] ?? 'http://localhost:8788';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error('Sample data only goes into a copy on this computer.');
export const SAMPLE = { name: 'Asha Rao', email: 'asha@example.com', password: 'monsoon paper kite' };

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
const expenses: Expense[] = [];
const add = (date: string, rupees: number, categoryId: string, note: string, method: Method = 'upi') => {
  if (date <= today()) expenses.push({ kind: 'expense', id: crypto.randomUUID(), amount: Math.round(rupees * 100), date, categoryId, note, method, at: Date.parse(date) + expenses.length });
};
const now = today().slice(0, 7);
for (let k = -7; k <= 0; k++) {
  const m = addMonths(now, k);
  const d = (n: number) => `${m}-${String(Math.min(n, daysInMonth(m))).padStart(2, '0')}`;
  add(d(1), 11500, 'home', 'Room rent', 'bank');
  add(d(3), 599, 'bills', 'Broadband');
  add(d(5), 299, 'bills', 'Mobile recharge');
  add(d(9), 780 + Math.round(rnd() * 420), 'bills', 'Electricity');
  for (let n = 1; n <= daysInMonth(m); n++) {
    if (rnd() < 0.62) add(d(n), pick([20, 25, 30, 40, 55]), 'food', pick(['Chai', 'Chai and samosa', 'Coffee']), pick(['upi', 'cash'] as const));
    if (rnd() < 0.5) add(d(n), pick([35, 48.5, 60, 85, 132.75]), 'transport', pick(['Auto', 'Metro', 'Bus pass top-up']));
    if (rnd() < 0.27) add(d(n), 140 + Math.round(rnd() * 5200) / 10, 'groceries', pick(['Vegetables', 'Kirana shop', 'Milk and curd', 'Fruit']));
    if (rnd() < 0.15) add(d(n), 180 + Math.round(rnd() * 620), 'food', pick(['Dinner with friends', 'Biryani', 'Dosa place']), 'card');
  }
  if (rnd() < 0.8) add(d(14), 349, 'fun', 'Film tickets', 'card');
  if (rnd() < 0.6) add(d(19), 899 + Math.round(rnd() * 1400), 'shopping', pick(['Shirt', 'Headphones', 'Shoes']), 'card');
  if (rnd() < 0.5) add(d(22), 430.5, 'health', 'Pharmacy');
}
const from = addMonths(now, -7);
const budgets: Item[] = ([[null, 26000], ['food', 3000], ['groceries', 3500], ['transport', 1200], ['shopping', 1000]] as [string | null, number][]).map(([c, n]) => ({ kind: 'budget', id: budgetId(c, from), categoryId: c, from, amount: n * 100 }));

const headers: Record<string, string> = { 'content-type': 'application/json', 'x-sahispend': '1' };
const up = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers, body: JSON.stringify(SAMPLE) });
const { user, error } = await up.json();
if (!up.ok) throw new Error(error);
headers.cookie = up.headers.get('set-cookie')!.split(';')[0]!;
const all = [...budgets, ...expenses];
for (let i = 0; i < all.length; i += 200) {
  const ops = all.slice(i, i + 200).map((item) => ({ op: crypto.randomUUID(), base: 0, deleted: false, item }));
  const r = await (await fetch(`${base}/api/sync`, { method: 'POST', headers, body: JSON.stringify({ user: user.id, since: 1e9, ops }) })).json();
  const bad = r.results?.find((x: { status: string }) => x.status !== 'ok');
  if (bad || !r.results) throw new Error(JSON.stringify(bad ?? r));
}
console.log(`Added ${expenses.length} expenses. Sign in with the details at the top of scripts/sample.ts.`);
