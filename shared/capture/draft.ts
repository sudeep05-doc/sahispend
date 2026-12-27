import type { Move } from '../accounts.ts';
import type { Method } from '../items.ts';

/** Something the app thinks was an expense. It only becomes one when the person says so. */
export interface Draft {
  id: string;
  amount: number | null;
  date: string;
  note: string;
  categoryId: string | null;
  method: Method;
  /** Bank reference, or a fingerprint of a statement row. Recognises the same payment arriving twice. */
  ref?: string;
  /** Questions the person should look at. Each one is a full sentence. */
  doubts: string[];
  /** Why it starts unticked, when it probably isn't spending */
  hold?: string;
  /** Another date the person may have meant */
  maybeDate?: string;
  /** Other readings of a printed amount */
  maybeAmounts?: number[];
  /** Set when money moved without being spent */
  move?: Move;
  from?: string | null;
  to?: string | null;
  /** Last digits of accounts and cards named with it */
  tails?: string[];
}
export interface Skipped { text: string; reason: string; /** The same thing as a movement of money, for people who track accounts */ move?: Draft }
export interface Reading { drafts: Draft[]; skipped: Skipped[] }

let n = 0;
export const newDraft = (d: Partial<Draft> & { date: string }): Draft => ({ id: `d${Date.now().toString(36)}${n++}`, amount: null, note: '', categoryId: null, method: 'upi', doubts: [], ...d });

/** ANITA'S STORE → Anita's Store. Mixed case is left as written. */
export function tidyName(text: string): string {
  const clean = text.replace(/\s+/g, ' ').replace(/^[\s\-/:*,.]+|[\s\-/:*,]+$/g, '').replace(/([A-Za-z])\d{5,}$/, '$1').trim();
  return /[a-z]/.test(clean) && /[A-Z]/.test(clean) ? clean : clean.toLowerCase().replace(/(^|[\s.&/(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}
