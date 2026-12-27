import type { Account, AccountType } from '../items.ts';
import type { Draft } from './draft.ts';
import { readSentence } from './sentence.ts';
import { plain } from './words.ts';

const w = (body: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${body})(?![\\p{L}\\p{M}])`, 'iu');
const WITHDREW = w('withdr[ae]w(?:n|al|als|ing)?|atm|took out|nik[a]{1,2}l[aei]?|निकाल[ाीे]?|निकाले'), NOT_CASH = w('fees?|charges?|penalty');
const CARD_BILL = w('card (?:ka |का )?(?:bill|payment|dues?)|paid (?:off )?(?:my |the )?credit card');
const MOVED = w('transfer(?:red|ring)?|mov(?:e|ed|ing)|shift(?:ed)?|put|add(?:ed)?|load(?:ed)?|deposit(?:ed)?|top(?:ped)?[ -]?up|jama|dal[ae]|daal[ae]|जमा|डाल[ाे]');
const CAME = w('salary|stipend|pocket money|income|received|got paid|credited|mil[aei]|वेतन|सैलरी|तनख्वाह|मिल[ाीे]'), WENT = w('paid|gave|given|to|for|maid|driver|cook|di(?:ya|ye|yi)|ko|दिय[ाे]|दिए|को');
const TYPES: [AccountType, RegExp][] = [['credit', w('credit card|card')], ['cash', w('cash|nakad|नकद|कैश')], ['wallet', w('wallet')], ['bank', w('bank|account|a/c|बैंक|खात[ाे]')]];

/** The account a few words name: by its own name first, then by kind if you have only one of that kind */
function named(text: string, accounts: Account[]): Account | undefined {
  const t = ` ${plain(text)} `;
  const full = accounts.filter((a) => t.includes(` ${plain(a.name)} `)).sort((a, b) => b.name.length - a.name.length);
  if (full[0]) return full[0];
  const part = accounts.filter((a) => plain(a.name).split(' ').some((x) => x.length > 2 && !/^(?:bank|account|card|credit|debit|cash|wallet|savings?|current|the|my)$/.test(x) && t.includes(` ${x} `)));
  if (part.length === 1) return part[0];
  const type = TYPES.find(([, form]) => form.test(text))?.[0];
  const same = accounts.filter((a) => a.type === type);
  return same.length === 1 ? same[0] : undefined;
}

/** "withdrew 2000", "moved 500 to Paytm", "salary 45000". Null when it reads like ordinary spending. */
export function readMove(text: string, accounts: Account[], today: string): Draft | null {
  if (!accounts.length) return null;
  const { drafts } = readSentence(text, today);
  const d = drafts[0];
  if (drafts.length !== 1 || !d?.amount) return null;
  if (WITHDREW.test(text) && !NOT_CASH.test(text)) return { ...d, move: 'cash', note: 'Cash withdrawal' };
  if (CARD_BILL.test(text) && accounts.some((a) => a.type === 'credit')) return { ...d, move: 'card', note: 'Card bill' };
  const from = /(?:^|\s)from\s+(.+?)(?=\s+(?:to|into|in)\s|$)/iu.exec(text)?.[1] ?? /(\S+(?:\s\S+)?)\s+(?:se|से)(?=\s)/iu.exec(text)?.[1];
  const to = /(?:^|\s)(?:to|into|in|on)\s+(?!rs|₹|\d)(.+?)(?=\s+from\s|$)/iu.exec(text)?.[1] ?? /(\S+)\s+(?:mein|me|में)(?=\s|$)/iu.exec(text)?.[1];
  const [a, b] = [from && named(from, accounts), to && named(to, accounts)];
  const cash = accounts.filter((x) => x.type === 'cash');
  if (a && b && a !== b) return { ...d, move: 'between', from: a.id, to: b.id, note: '' };
  if (b && !from && MOVED.test(text)) {
    const source = /deposit|jama|जमा/i.test(text) && b.type !== 'cash' && cash.length === 1 ? cash[0]!.id : undefined;
    return { ...d, move: 'between', ...(source && { from: source }), to: b.id, note: '' };
  }
  if (CAME.test(text) && !WENT.test(text)) return { ...d, move: 'in', ...(b && { to: b.id }), note: /salary|वेतन|सैलरी|तनख्वाह/i.test(text) ? 'Salary' : d.note };
  return null;
}
