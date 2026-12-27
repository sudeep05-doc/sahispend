import { balances, totals } from '../accounts.ts';
import { plain } from '../capture/words.ts';
import { whole } from './period.ts';
import type { Account, Expense, Transfer } from '../items.ts';
import { formatMoney } from '../money.ts';
import type { Answer } from './ask.ts';

const SPENT = whole('spen[dt]|spends|spending|paid|pay|cost|kharch[ae]?|खर्च|खर्चा|budget|बजट|bills?|afford|today|yesterday|month|week');
const HOLDS = whole('balances?|do i have|have i got|is there|(?:is|are) in|left|remaining|bach[ae]|baki|baaki|pad[ae] hai|kitn[aei]|कितन[ाीे]|बच[ाे]|बाकी|बैलेंस');
const OWES = whole('owe|owed|owing|outstanding|udhaar|credit card (?:balance|dues?)|card (?:balance|dues?)|बकाया');
const PLACES = whole('accounts?|banks?|wallets?|cash|cards?|money|khat[ae]|nakad|purse|बैंक|खात[ाे]|नकद|कैश|पैसे');

/** "How much is left in my bank?", "kitna cash bacha hai", "what do I owe on my card?" Null when it's about something else. */
export function askHoldings(question: string, { accounts = [], expenses, transfers = [] }: { accounts?: Account[]; expenses: Expense[]; transfers?: Transfer[] }): Answer | null {
  if (!accounts.length) return null;
  const t = question.normalize('NFKC').toLowerCase().replace(/[?!.,'’]/g, ' ').replace(/\s+/g, ' ').trim();
  const has = (r: RegExp) => new RegExp(r.source, 'u').test(t);
  const words = ` ${plain(t)} `;
  const generic = new Set(['bank', 'account', 'card', 'credit', 'debit', 'cash', 'wallet', 'savings', 'current', 'the', 'my']);
  const named = accounts.filter((a) => words.includes(` ${plain(a.name)} `) || plain(a.name).split(' ').some((w) => w.length > 2 && !generic.has(w) && words.includes(` ${w} `)));
  const owes = has(OWES), balance = has(whole('balances?|बैलेंस'));
  if (!owes && !balance && (has(SPENT) || !has(HOLDS) || !(named.length || has(PLACES)))) return null;
  const type = has(whole('cash|nakad|purse|नकद|कैश')) ? 'cash' : has(whole('wallets?')) ? 'wallet' : owes || has(whole('credit cards?|cards?')) ? 'credit' : has(whole('banks?|बैंक')) ? 'bank' : null;
  const about = named.length ? named : type ? accounts.filter((a) => a.type === type) : accounts;
  const now = balances(accounts, expenses, transfers);
  const next = ['How much is left this month?', 'Where did my money go?', 'Which bills are coming up?'];
  if (!about.length) return { ok: true, title: type === 'credit' ? 'You haven’t added a credit card' : `You haven’t added ${type === 'cash' ? 'your cash' : `a ${type}`} yet`, detail: 'Add it under Accounts to see its balance here.', read: ['Accounts'], next };
  const say = (a: Account) => { const n = now.get(a.id)!; return a.type === 'credit' ? `${formatMoney(Math.abs(n))} ${n > 0 ? 'in credit' : 'owed'}` : formatMoney(n); };
  const { have, owe } = totals(about, now);
  const rows = about.length > 1 ? about.map((a) => ({ name: a.name, amount: Math.abs(now.get(a.id)!), ...(a.type === 'credit' ? { note: now.get(a.id)! > 0 ? 'in credit' : 'owed' } : now.get(a.id)! < 0 ? { note: 'below zero' } : {}) })) : undefined;
  const cards = about.every((a) => a.type === 'credit');
  const one = about.length === 1 ? about[0]! : null;
  const title = one ? (one.type === 'credit' ? `${say(one)} on ${one.name}` : `${say(one)} ${one.type === 'cash' ? 'in cash' : `in ${one.name}`}`) : cards ? (owe >= 0 ? `You owe ${formatMoney(owe)} on your cards` : `Your cards are ${formatMoney(-owe)} in credit`) : `You have ${formatMoney(have)}`;
  const detail = one?.limit ? `${formatMoney(Math.max(0, one.limit + now.get(one.id)!))} of its ${formatMoney(one.limit)} limit is available.` : !one && !cards && owe > 0 ? `You also owe ${formatMoney(owe)} on cards, which would leave ${formatMoney(have - owe)}.` : undefined;
  return { ok: true, title, ...(detail && { detail }), ...(rows && { rows }), read: about.map((a) => a.name), next };
}
