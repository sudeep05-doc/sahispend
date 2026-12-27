import type { Method } from '../items.ts';
import { parseMoney } from '../money.ts';
import { findDay, makeDay } from './days.ts';
import { newDraft, tidyName, type Reading } from './draft.ts';

const CUR = '(?:rs|inr|₹)[.:]?\\s*';
const MONEY = new RegExp(`${CUR}(\\d[\\d,]*(?:\\.\\d{1,2})?)`, 'gi');
const FOREIGN = /\b(USD|EUR|GBP|SGD|THB|AED|JPY|AUD|CAD|CHF|HKD|MYR|IDR|LKR|NPR|SAR|QAR|OMR|KWD|VND|CNY|NZD|ZAR|TRY|KRW)\s?(\d[\d,]*(?:\.\d+)?)/;

/** Looks like something a bank or payment app sent, not something a person typed. */
export const looksLikeBank = (t: string) => /\b(a\/c|acct|debited|credited|refno|ref no|upi ref|avl|avbl|not you|card (?:no|ending|x+)|otp|withdrawn)\b/i.test(t) || (/\b(rs\.?|inr)\s?\d/i.test(t) && /\b(spent|sent|txn|transaction|upi:)\b/i.test(t) && t.length > 60);

/** Warnings and phone numbers at the end contain words like "UPI" and "card" that say nothing about the payment. */
const body = (t: string) => t.replace(/\b(?:not (?:you|u|done)\b|if (?:not|this|you)\b|trxn\. not|to dispute|in case of|call (?:us )?(?:on )?\+?[\dx]|sms block|for (?:dispute|queries)|for other services|report (?:at|to)|view (?:balance|updated)).*$/is, ' ').trim();

const BACK = 'Money coming back to you';
/** "Never share your OTP" under a message about money that has already moved is a warning, not a code */
const warned = (t: string) => (/\b(?:credited|debited) (?:for|by|with|rs|inr)\b/i.test(t) ? t.replace(/\b(?:never|do not|don.?t) share\b[^.]*/gi, ' ') : t);
function whyNot(text: string, main: string): string | null {
  if (/\b(otp|one[- ]time (?:password|code)|verification code)\b/i.test(warned(text))) return 'A security code, not a payment';
  if (/\b(declined|failed|unsuccessful|not processed|insufficient (?:funds|balance)|rejected|cancelled)\b/i.test(main)) return 'This payment didn’t go through';
  if (/\b(revers(?:ed|al)|refund(?:ed)?|cashback|returned|reinstated)\b/i.test(main)) return BACK;
  if (/\b(?:un)?blocked (?:in|by|on)\b|\bapplication\b.*\breceived\b/i.test(main)) return 'Money set aside, not spent';
  if (/\b(will be|to be|would be|shall be) (?:auto[- ]?)?(?:debited|deducted|charged|paid|made)|\bupcoming\b|\bis due\b|\b(?:amount|total|min(?:imum)?|payment) (?:amt |amount )?due\b|\bdue (?:on|date|by|tomorrow|today)\b|\brequest(?:ed|s|ing)?\b.*\bmoney\b|\bhas requested\b|\bcollect request\b|\bstatement\b.*\b(?:ready|generated|sent)\b|\bis ready\b/i.test(main)) return 'A reminder or request, not a payment';
  if (/\b(pre-?approved|apply now|eligible|offer|win |congratulations.*\bloan|limit (?:has been|is) (?:increased|updated)|added as|registered|activated?)\b/i.test(main) && !/\b(debited|spent|sent|withdrawn)\b/i.test(main)) return 'An offer or notice, not a payment';
  if (/\b(?:credited to|received by|deposited to|reached|received (?:rs|inr))\b.*\bbeneficiary\b|\bbeneficiary\b.*\b(?:has received|credited)\b|\bmoney deposited\b.*\bto\b/i.test(main)) return 'A second message about a transfer. Its “debited” message is the one that counts';
  return null;
}
const isCardBill = (t: string) => (/\bpayment of\b[^;]*\bfor your\b[^;]*\bcard\b|\bpayment\b[^;]*\b(?:received|credited|processed|towards)\b[^;]*\b(?:card|cardmember)\b|\bcard(?:holder|member)\b[^;]*\bpayment of\b|\b(?:repayment|bill) of\b.*\bcredit card\b|\btowards\b.*\bcredit card (?:bill|payment|dues)|\bcredit card bill\b/i.test(t)) && !/\bbill of\b.*\bat\b.*\bcleared with\b/i.test(t);
const OUT = /\b(debited|deducted|spent|sent|withdrawn|paid|purchase|dr\b\.?|redeemed|transferred to|txn (?:rs|inr|of)|used at|used for|transaction (?:number|for|initiated|of|successful)|txn initiated|charged|cleared with|(?:transfer|payment) of .*\b(?:completed|done|successful))/i;
const IN = /\b(credited|deposited|received|credit alert)\b/i;

const NAME = "([^;]{2,60}?)";
const STOP = "(?=\\s+(?:on|ref|refno|upi|via|using|dated|avl|avbl|bal|info|not|for|trxn|thru|from|by|at|has|is|through|your|with|completed|done|towards)\\b|\\s*[(;~|]|\\s*[.,](?:\\s|$|rrn|upi|ref)|\\s+-\\s|\\s*$)";
const PAYEE: RegExp[] = [
  new RegExp(`\\d(?:\\s?(?:am|pm|ist))?\\s*[;&]\\s*${NAME}\\s+credited\\b`, 'i'),
  /UPI\/(?:P2[AMP]|DR)\/\d+\/([^/]{2,60}?)(?=\s*(?:\/|$|-\s|\bnot\b|\baxis\b))/i,
  new RegExp(`\\b(?:trf|transfer|transferred)\\s+to\\s+${NAME}${STOP}`, 'i'),
  new RegExp(`\\braised by\\s+${NAME}${STOP}`, 'i'),
  new RegExp(`\\bused at\\s+${NAME}${STOP}`, 'i'),
  new RegExp(`\\bat\\s+(?!\\d{1,2}:)${NAME}${STOP}`, 'i'),
  new RegExp(`\\bto\\s+(?!pay\\b)${NAME}${STOP}`, 'i'),
  /\b(?:imps|neft|upi|rtgs):\d{9,}\/([^/.]{3,50})/i,
  /\bfvg:?\s*([^.;]{3,50}?)(?=\s+(?:avl|bal)\b|[.;]|$)/i,
  /\bneft dr-\w+\s*-\s*([^.;]{3,50}?)(?=\s+(?:avl|bal)\b|[.;]|$)/i,
  new RegExp(`\\bon\\s+(paypal\\s*\\*?${NAME})${STOP}`, 'i'),
  /\binfo:?\s*(?:neft|imps|rtgs|upi|ach|nach)\s*[/*-]\s*[\w ]*\/([^/.*]{3,50})/i,
  /\bfor\s+(?!(?:rs|inr)\b)([^;]{3,50}?)\s+transaction\b/i,
  /\d{2,4}\s+on\s+([A-Za-z][^;]{1,50}?)(?=\.(?:\s|$)|\s+(?:avl|bal)\b)/i,
  /\btowards\s+([^;]{3,50}?)(?=\.(?:\s|$)|\s+(?:on|avl|bal|ref|for)\b|,|$)/i,
  /\bIST\s+([A-Za-z][^:]{2,40}?)\s+(?=avl|bal|$)/i,
];
const NOT_NAME = /^(?:your|a\/c|ac\b|acct|account|x+\d|\*+\d|the\b|card|bank|rs\b|inr\b|avl|bal|hdfc bank|icici bank|axis bank|upi\b|vpa$|(?:neft|imps|rtgs|fd)\b|beneficiary|debit card purchase|[\d ]+$)/i;

function payee(text: string): string {
  for (const form of PAYEE) {
    const raw = form.exec(text)?.[1]?.replace(/^(?:vpa|m\/s\.?|mr\.?|mrs\.?|ms\.?)\s+/i, '').trim();
    if (!raw || NOT_NAME.test(raw) || /^\d+@/.test(raw)) continue;
    const handle = /^(?!\d+@)([\w.-]+)@\w+$/.exec(raw)?.[1];
    return tidyName((handle ? handle.replace(/[._-]+/g, ' ') : raw.replace(/^(?:raz|pyu|payu|paytm|razorpay|bil|ccavenue)\*/i, '')));
  }
  return '';
}
const how = (t: string): Method => (/\bupi\b|\bvpa\b|\brrn\b|^sent rs\.?\s?[\d,.]+ from \w+ bank a\/c .* ref \d/i.test(t) ? 'upi' : /card\b|\bcc\b/i.test(t) ? 'card' : 'bank');

/** Last digits of the accounts and cards in a message, like XX1234 or "ending 1234" */
export function tailsIn(t: string): string[] {
  const found = [...t.matchAll(/(?:[x*•]+[\s-]?|(?:\ba\/c|\bacct?|\baccount|\bcard|\bending|\bac(?= \d))(?:\s?(?:no|num|number|ending|with|in|is))*[\s.:-]{0,3})\d*?(\d{3,4})(?!\d|[,.]\d)/gi)].map((m) => m[1]!);
  return [...new Set(found)];
}
const sender = (t: string) => { if (/\bsalary\b/i.test(t)) return 'Salary'; const raw = new RegExp(`\\b(?:by|from)\\s+(?:vpa\\s+)?${NAME}${STOP}`, 'i').exec(t)?.[1]?.trim(); return raw && !NOT_NAME.test(raw) && !/^\d/.test(raw) ? tidyName(raw.replace(/@\w+$/, '').replace(/[._]+/g, ' ')) : ''; };

/** A paste can hold many messages. Blank lines separate them; so do lines that are each a full message. */
function split(text: string): string[] {
  return text.replace(/\r/g, '').split(/\n\s*\n/).flatMap((block) => {
    const lines = block.split('\n').filter((l) => l.trim());
    const full = (l: string) => l.length > 45 && new RegExp(MONEY.source, 'i').test(l) && (OUT.test(l) || IN.test(l));
    if (lines.filter(full).length < 2) return [block.trim()];
    const out: string[] = [];
    for (const l of lines) if (full(l) || !out.length) out.push(l); else out[out.length - 1] += `\n${l}`;
    return out;
  }).filter(Boolean);
}

export function readMessage(raw: string, today: string): Reading {
  const text = raw.replace(/\s+/g, ' ').trim();
  const main = body(text) || text;
  const skip = (reason: string): Reading => ({ drafts: [], skipped: [{ text, reason }] });

  const no = whyNot(text, main);
  // A refund that has arrived raises a balance; one that's only promised doesn't.
  const back = no === BACK && !/\b(?:will|shall|would|may be|if|within|initiated|request(?:ed)?|soon)\b/i.test(main);
  if (no && !back) return skip(no);
  const bill = isCardBill(main);
  const [out, into] = [main.search(OUT), main.search(IN)];
  const paidCard = !back && bill && !/\bdebited\b/i.test(main);
  if (!back && !paidCard && out < 0 && into < 0) return skip('No payment in it');
  const came = back || !paidCard && (out < 0 || (into >= 0 && into < out));
  const aside = back ? BACK : paidCard ? 'Paying a card bill. The purchases on the card are the expenses' : came ? 'Money you received' : null;

  const amounts = [...main.matchAll(MONEY)].filter((m) => !/(?:\b|avl|clr)(?:bal(?:ance)?|limit|lmt|due|outstanding|o\/s|bal\w*)\b[^a-z\d]*(?:is|in|of|:)?[^a-z\d]*$/i.test(main.slice(Math.max(0, m.index - 24), m.index))).map((m) => parseMoney(m[1]!.replace(/,$/, '')));
  const foreign = FOREIGN.exec(main);
  const bare = /\b(?:debited|credited) (?:by|with|for) (\d[\d,]*(?:\.\d{1,2})?)\b/i.exec(main)?.[1];
  const doubts: string[] = [];
  let amount = amounts[0] ?? (bare ? parseMoney(bare) : null);
  if (aside && (foreign || !amount)) return skip(aside);
  if (foreign && (!amounts.length || foreign.index < main.search(new RegExp(MONEY.source, 'i')))) {
    if (!Number(foreign[2]!.replaceAll(',', ''))) return skip('A card check for zero, not a payment');
    amount = null;
    doubts.push(`Paid as ${foreign[1]} ${foreign[2]}. Enter the rupees your bank charged.`);
  } else if (amount === null) {
    if (!amounts.length && !bare) return skip('No amount in it');
    doubts.push('The amount isn’t clear.');
  } else if (new Set(amounts.filter(Boolean)).size > 1) doubts.push('The message has more than one amount. Check this is the right one.');

  let date = findDay(main, today);
  if (!date) { const m = /\bon\s+(\d{1,2})[-/](\d{1,2})(?![-/\d])/i.exec(main); date = m && makeDay(m[1]!, m[2]!, undefined, today); }
  if (!date) { date = today; doubts.push('There’s no date in the message, so this says today.'); }
  else if (date > today) { doubts.push(`The message says ${date}, which hasn’t happened yet. Check the date.`); date = today; }

  const digits = /(?:ref|rrn|upi|imps|p2[amp]|txn|transaction number)[^\d]{0,14}(\d{12})(?!\d)/i.exec(main)?.[1];
  const ref = digits && !/^0+$/.test(digits) ? digits : undefined;
  const tails = tailsIn(main);
  if (aside) return { drafts: [], skipped: [{ text, reason: aside, move: newDraft({ amount, date, note: back ? 'Refund' : came ? sender(main) : 'Card bill', method: 'bank', doubts, move: came ? 'in' : 'card', tails, ...(ref && { ref }) }) }] };
  const note = payee(main);
  const hold = /\bwithdrawn\b|\batm\b(?! card)/i.test(main) && !/\bspent\b/i.test(main) ? 'Cash taken out. Add what you spend it on instead.'
    : bill ? 'Paying a card bill. The purchases on the card are the expenses.'
    : /\b(?:ppf|ssy|fd no|to fd|fixed deposit|recurring deposit|rd a\/c|mutual fund|sip)\b/i.test(main) ? 'Savings, not spending.' : undefined;
  return { skipped: [], drafts: [newDraft({ amount, date, note: hold?.startsWith('Cash') ? 'Cash withdrawal' : hold?.startsWith('Savings') ? 'Savings' : note, method: how(main), doubts, tails, ...(ref && { ref }), ...(hold && { hold, move: hold.startsWith('Cash') ? 'cash' as const : bill ? 'card' as const : 'out' as const }) })] };
}

export function readMessages(text: string, today: string): Reading {
  const all = split(text).map((m) => readMessage(m, today));
  return { drafts: all.flatMap((r) => r.drafts), skipped: all.flatMap((r) => r.skipped) };
}
