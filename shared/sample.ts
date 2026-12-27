import { addMonths, daysInMonth, monthOf } from './dates.ts';
import { budgetId, STARTER_CATEGORIES, type Account, type Bill, type Expense, type Item, type Method, type Transfer } from './items.ts';

/** Eight months of a made-up person's spending, for trying the app. The same day always gives the same amounts. */
export function sample(today: string): Item[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
  const expenses: Expense[] = [];
  const add = (date: string, rupees: number, categoryId: string, note: string, method: Method = 'upi') => {
    if (date <= today) expenses.push({ kind: 'expense', id: crypto.randomUUID(), amount: Math.round(rupees * 100), date, categoryId, note, method, at: Date.parse(date) + 1000 + expenses.length, accountId: method === 'cash' ? 'acc:cash' : method === 'card' ? 'acc:card' : 'acc:bank' });
  };
  const now = monthOf(today);
  const transfers: Transfer[] = [];
  const move = (date: string, rupees: number, from: string | null, to: string | null, note: string) => {
    if (date <= today) transfers.push({ kind: 'transfer', id: crypto.randomUUID(), amount: Math.round(rupees * 100), date, from, to, note, at: Date.parse(date) + transfers.length });
  };
  for (let k = -7; k <= 0; k++) {
    const m = addMonths(now, k);
    const d = (n: number) => `${m}-${String(Math.min(n, daysInMonth(m))).padStart(2, '0')}`;
    move(d(1), 27500, null, 'acc:bank', 'Salary');
    move(d(1), 500, 'acc:bank', 'acc:cash', 'Cash withdrawal');
    if (k > -7) move(d(8), expenses.filter((e) => e.accountId === 'acc:card' && monthOf(e.date) === addMonths(m, -1)).reduce((n, e) => n + e.amount, 0) / 100, 'acc:bank', 'acc:card', 'Card bill');
    move(d(10), 5000, 'acc:bank', null, 'Recurring deposit');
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
    add(d(12), 119, 'fun', 'Music subscription', 'card');
    if (rnd() < 0.7) add(d(6 + Math.floor(rnd() * 20)), 180 + Math.round(rnd() * 420), 'fun', pick(['Film tickets', 'Bowling', 'Cricket match']), 'card');
    if (rnd() < 0.6) add(d(3 + Math.floor(rnd() * 25)), 899 + Math.round(rnd() * 1400), 'shopping', pick(['Shirt', 'Headphones', 'Shoes']), 'card');
    if (rnd() < 0.5) add(d(4 + Math.floor(rnd() * 22)), 90 + Math.round(rnd() * 5400) / 10, 'health', pick(['Pharmacy', 'Clinic', 'Eye drops']));
  }
  const from = addMonths(now, -7);
  const budgets: Item[] = ([[null, 26000], ['food', 3000], ['groceries', 3500], ['transport', 1200], ['shopping', 1000]] as [string | null, number][]).map(([c, n]) => ({ kind: 'budget', id: budgetId(c, from), categoryId: c, from, amount: n * 100 }));
  const bill = (id: string, name: string, rupees: number, day: string, categoryId: string, method: Method): Bill => ({ kind: 'bill', id: `bill:${id}`, name, amount: rupees * 100, varies: false, unit: 'month', every: 1, start: `${from}-${day}`, categoryId, method, off: false });
  const account = (id: string, name: string, type: Account['type'], rupees: number, limit: number | null = null, digits: string[] = []): Account => ({ kind: 'account', id: `acc:${id}`, name, type, start: rupees * 100, from: `${from}-01`, at: 0, limit: limit && limit * 100, digits });
  const accounts = [account('bank', 'Savings account', 'bank', 9400, null, ['4321']), account('cash', 'Cash', 'cash', 250), account('card', 'Credit card', 'credit', 0, 40000, ['9876'])];
  // The rest are left for the app to find.
  return [...budgets, ...accounts, ...transfers, bill('rent', 'Room rent', 11500, '01', 'home', 'bank'), bill('broadband', 'Broadband', 599, '03', 'bills', 'upi'), ...expenses];
}
export const starters = (): Item[] => STARTER_CATEGORIES.map((c) => ({ kind: 'category', ...c }));
