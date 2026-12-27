import { plain } from './capture/words.ts';
import type { Account, AccountType, Expense, Method, Transfer } from './items.ts';

export const ACCOUNT_TYPES: Record<AccountType, string> = { bank: 'Bank account', cash: 'Cash', wallet: 'Wallet', credit: 'Credit card' };
const ORDER: AccountType[] = ['bank', 'cash', 'wallet', 'credit'];
export const sortAccounts = (list: Account[]) => [...list].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.name.localeCompare(b.name));

/** Ways of paying that can come out of each kind of account. The first is the usual one. */
export const PAYS: Record<AccountType, Method[]> = { bank: ['upi', 'bank', 'card', 'other'], cash: ['cash', 'other'], wallet: ['upi', 'card', 'other'], credit: ['card', 'upi', 'other'] };
/** Where each way of paying normally leads, before there is a habit to go by */
const LIKELY: Record<Method, AccountType[]> = { upi: ['bank'], bank: ['bank'], card: ['bank', 'credit'], cash: ['cash'], other: [] };

/** The balance you enter already includes everything before it, so only what comes after it counts. */
export const counts = (a: Account, x: { date: string; at: number }) => x.date > a.from || (x.date === a.from && x.at >= a.at);

/** What an expense or transfer does to one account, in paise */
function effect(a: Account, x: Expense | Transfer): number {
  if (!counts(a, x)) return 0;
  if (x.kind === 'expense') return x.accountId === a.id ? -x.amount : 0;
  return (x.to === a.id ? x.amount : 0) - (x.from === a.id ? x.amount : 0);
}

/**
 * What each account holds now. Below zero on a credit card is what you owe. Always worked out from
 * the entries, never stored, so an edit, an undo or a change from another device can't leave it wrong.
 */
export function balances(accounts: Account[], expenses: Expense[], transfers: Transfer[]): Map<string, number> {
  const now = new Map(accounts.map((a) => [a.id, a.start]));
  const by = new Map(accounts.map((a) => [a.id, a]));
  const move = (id: string | null | undefined, x: Expense | Transfer, paise: number) => { const a = id ? by.get(id) : undefined; if (a && counts(a, x)) now.set(a.id, now.get(a.id)! + paise); };
  for (const e of expenses) move(e.accountId, e, -e.amount);
  for (const t of transfers) { move(t.from, t, -t.amount); move(t.to, t, t.amount); }
  return now;
}

export interface Totals { have: number; owe: number }
/** Money you can spend, and money owed on cards, kept apart */
export function totals(accounts: Account[], now: Map<string, number>): Totals {
  let have = 0, owe = 0;
  for (const a of accounts) { const n = now.get(a.id) ?? 0; if (a.type === 'credit') owe -= n; else have += n; }
  return { have, owe };
}

export interface Entry { item: Expense | Transfer; change: number; /** The balance just after it, or null when it came before the balance you entered */ after: number | null }
/** Everything that touched an account, newest first, with the balance after each */
export function history(a: Account, expenses: Expense[], transfers: Transfer[]): Entry[] {
  const items = [...expenses.filter((e) => e.accountId === a.id), ...transfers.filter((t) => t.from === a.id || t.to === a.id)].sort((x, y) => x.date.localeCompare(y.date) || x.at - y.at || x.id.localeCompare(y.id));
  let n = a.start;
  return items.map((item): Entry => {
    if (!counts(a, item)) return { item, change: item.kind === 'expense' || item.from === a.id ? -item.amount : item.amount, after: null };
    const change = effect(a, item);
    return { item, change, after: (n += change) };
  }).reverse();
}

/** Accounts a bank message or statement names by their last digits, in the order they appear */
export const byDigits = (accounts: Account[], tails: string[] = []): Account[] =>
  [...new Set(tails.flatMap((t) => accounts.filter((a) => a.digits.some((d) => (t.length < d.length ? d.endsWith(t) : t.endsWith(d))))))];

/** Finds the account a payment most likely came from. Undefined when that isn't clear. */
export type Usual = (method: Method, note?: string) => string | undefined;
/** Goes by habit: the same name last time, then the same way of paying, then the only account it could be. Expenses are newest first. */
export function habits(accounts: Account[], expenses: Expense[]): Usual {
  const live = new Set(accounts.map((a) => a.id));
  const latest = new Map<string, string>();
  for (const e of expenses) {
    if (!e.accountId || !live.has(e.accountId)) continue;
    for (const key of [e.method, `${e.method} ${plain(e.note)}`]) if (!latest.has(key)) latest.set(key, e.accountId);
  }
  return (method, note = '') => {
    const could = accounts.filter((a) => LIKELY[method].includes(a.type));
    return (plain(note) && latest.get(`${method} ${plain(note)}`)) || latest.get(method) || (could.length === 1 ? could[0]!.id : undefined);
  };
}

export type Move = 'in' | 'out' | 'cash' | 'card' | 'between';
/** Fills in both ends of money that moved without being spent. Null means outside your accounts; undefined means not known. */
export function endsOf(move: Move, tails: string[] | undefined, accounts: Account[], usual: Usual): { from?: string | null; to?: string | null } {
  const own = byDigits(accounts, tails);
  const only = (type: AccountType) => { const l = accounts.filter((a) => a.type === type); return l.length === 1 ? l[0]!.id : undefined; };
  const bank = own.find((a) => a.type !== 'credit')?.id ?? usual('upi') ?? only('bank');
  const cash = only('cash') ?? (accounts.some((a) => a.type === 'cash') ? undefined : null);
  switch (move) {
    case 'in': return { from: null, to: own[0]?.id ?? bank };
    case 'out': return { from: own[0]?.id ?? bank, to: null };
    case 'cash': return { from: bank, to: cash };
    case 'card': return { from: bank, to: own.find((a) => a.type === 'credit')?.id ?? only('credit') ?? (accounts.some((a) => a.type === 'credit') ? undefined : null) };
    case 'between': return { from: own[0]?.id, to: own[1]?.id };
  }
}
