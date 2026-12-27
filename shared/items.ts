// What the app stores. The same shapes are used on the device and on the server.

export type Method = 'upi' | 'card' | 'cash' | 'bank' | 'other';
export const METHODS: Record<Method, string> = { upi: 'UPI', card: 'Card', cash: 'Cash', bank: 'Bank transfer', other: 'Other' };

export interface Expense {
  kind: 'expense';
  id: string;
  /** Whole paise */
  amount: number;
  /** The day it happened, "yyyy-mm-dd" */
  date: string;
  categoryId: string;
  note: string;
  method: Method;
  /** When it was written down, to keep a day's expenses in order */
  at: number;
  /** Bank reference or statement row, when it came from one. Stops the same payment being added twice. */
  ref?: string;
  /** Where the money came from. Missing when it isn't tracked */
  accountId?: string;
}
export type AccountType = 'bank' | 'cash' | 'wallet' | 'credit';
/** Somewhere money is kept, or a card it is owed on. Debit cards and UPI belong to their bank account. */
export interface Account {
  kind: 'account';
  id: string;
  name: string;
  type: AccountType;
  /** Whole paise it held at `from`/`at`. Below zero is owed. */
  start: number;
  from: string;
  at: number;
  /** A credit card's limit, in paise */
  limit: number | null;
  /** Last digits of the account and its cards, to recognise it in bank messages */
  digits: string[];
}
/** Money that moved without being spent. A null end is outside your accounts, so `from: null` is money in. */
export interface Transfer { kind: 'transfer'; id: string; amount: number; date: string; from: string | null; to: string | null; note: string; at: number; ref?: string }
export interface Category { kind: 'category'; id: string; name: string; icon: string }
/** A monthly limit that applies from one month until a later budget replaces it. An amount of 0 ends it. */
export interface Budget { kind: 'budget'; id: string; amount: number; categoryId: string | null; from: string }
/** A payment that comes round again. `off` means "stop reminding me", and also stops it being suggested again. */
export interface Bill {
  kind: 'bill';
  id: string;
  name: string;
  /** Whole paise. For one that varies, the usual amount */
  amount: number;
  varies: boolean;
  unit: 'day' | 'month';
  every: number;
  /** One day it is due. The others are counted from here */
  start: string;
  categoryId: string;
  method: Method;
  off: boolean;
}
export type Item = Expense | Category | Budget | Bill | Account | Transfer;

/** An item plus where it stands on the server. `rev` goes up with every change an account makes. */
export type Stored = Item & { rev: number; deleted: boolean };

export interface Op {
  /** Identifies this exact change, so a repeated delivery is recognised */
  op: string;
  /** The version this change was made from. 0 for something new */
  base: number;
  deleted: boolean;
  item: Item;
}
export type OpResult =
  | { id: string; status: 'ok'; rev: number }
  | { id: string; status: 'conflict'; theirs: Stored }
  | { id: string; status: 'refused'; reason: string };
export interface SyncReply { results: OpResult[]; items: Stored[]; cursor: number; more: boolean }

export interface Me {
  id: string;
  name: string;
  email: string;
  /** Set while trying the app with made-up data: the day it was started. Nothing goes to the server. */
  demo?: string;
}

export const budgetId = (categoryId: string | null, from: string) => `budget:${categoryId ?? 'total'}:${from}`;

export const STARTER_CATEGORIES: Omit<Category, 'kind'>[] = [
  { id: 'food', name: 'Eating out', icon: '🍽️' },
  { id: 'groceries', name: 'Groceries', icon: '🥕' },
  { id: 'transport', name: 'Transport', icon: '🛺' },
  { id: 'home', name: 'Rent and home', icon: '🏠' },
  { id: 'bills', name: 'Bills and recharge', icon: '💡' },
  { id: 'shopping', name: 'Shopping', icon: '🛍️' },
  { id: 'health', name: 'Health', icon: '💊' },
  { id: 'fun', name: 'Fun', icon: '🎬' },
  { id: 'learning', name: 'Learning', icon: '📚' },
  { id: 'family', name: 'Family and gifts', icon: '🎁' },
  { id: 'travel', name: 'Travel', icon: '🧳' },
  { id: 'other', name: 'Other', icon: '📦' },
];
