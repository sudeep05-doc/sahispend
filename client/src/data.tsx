import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { today as readToday } from '../../shared/dates.ts';
import { balances, habits, sortAccounts, type Usual } from '../../shared/accounts.ts';
import { learner, type Guess } from '../../shared/insight/learn.ts';
import type { Account, Bill, Budget, Category, Expense, Stored, Transfer } from '../../shared/items.ts';
import { useStore } from './session.tsx';
import type { Pending } from './store.ts';

interface Data {
  today: string;
  /** Newest first */
  expenses: Expense[];
  categories: Category[];
  budgets: Budget[];
  bills: Bill[];
  accounts: Account[];
  transfers: Transfer[];
  /** What each account holds now, in paise */
  balance: Map<string, number>;
  /** Also knows removed accounts */
  account: (id: string) => Account | undefined;
  /** The account a payment usually comes from */
  usual: Usual;
  /** Suggests a category from how this person files things */
  guess: (note: string, amount?: number | null) => Guess;
  pending: Map<string, Pending>;
  /** Also knows removed categories, so an old expense never loses its name */
  category: (id: string) => Category;
}
const Context = createContext<Data>(null!);
export const useData = () => useContext(Context);

export function DataProvider({ children, loading }: { children: ReactNode; loading: ReactNode }) {
  const store = useStore();
  const items = useLiveQuery(() => store.items.toArray(), [store]);
  const outbox = useLiveQuery(() => store.outbox.toArray(), [store]);
  const [today, setToday] = useState(readToday);
  useEffect(() => {
    // An app left open overnight moves on to the new day.
    const check = () => setToday(readToday());
    const timer = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);

  const base = useMemo(() => {
    if (!items) return null;
    const live = items.filter((i) => !i.deleted);
    const names = new Map(items.filter((i) => i.kind === 'category').map((c) => [c.id, c as Stored & Category]));
    const places = new Map(items.filter((i) => i.kind === 'account').map((a) => [a.id, a as Stored & Account]));
    const accounts = sortAccounts(live.filter((i) => i.kind === 'account') as Account[]);
    const transfers = live.filter((i) => i.kind === 'transfer') as Transfer[];
    return {
      accounts, transfers, account: (id: string) => places.get(id),
      balance: balances(accounts, live.filter((i) => i.kind === 'expense') as Expense[], transfers),
      expenses: (live.filter((i) => i.kind === 'expense') as Expense[]).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at || b.id.localeCompare(a.id)),
      categories: (live.filter((i) => i.kind === 'category') as Category[]).sort((a, b) => a.name.localeCompare(b.name)),
      budgets: live.filter((i) => i.kind === 'budget') as Budget[],
      bills: live.filter((i) => i.kind === 'bill') as Bill[],
      category: (id: string): Category => names.get(id) ?? { kind: 'category', id, name: 'Unknown', icon: '❔' },
    };
  }, [items]);
  const value = useMemo(() => {
    if (!base || !outbox) return null;
    const pending = new Map(outbox.map((p) => [p.id, p]));
    // Learned when first needed, from the latest corrections back. An edit still waiting to sync is newer than any that has.
    let learned: Data['guess'] | undefined;
    const guess: Data['guess'] = (note, amount) => (learned ??= learner(base.categories, base.expenses, (e) => { const p = pending.get(e.id); return p ? p.at : (e as Stored & Expense).rev; }))(note, amount);
    let habit: Usual | undefined;
    const usual: Usual = (method, note) => (habit ??= habits(base.accounts, base.expenses))(method, note);
    return { ...base, today, pending, guess, usual };
  }, [base, outbox, today]);
  return value ? <Context value={value}>{children}</Context> : loading;
}
