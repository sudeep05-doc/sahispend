import { parseMoney } from '../money.ts';
import { findDay } from './days.ts';
import { newDraft, tidyName, type Draft } from './draft.ts';

/** A line of text found in a photo, with how sure the reader was (0 to 100). */
export interface Seen { text: string; sure: number; /** The amount's first character was checked and isn't a misread ₹ */ certain?: boolean; box?: { x0: number; y0: number; x1: number; y1: number } }
export interface Receipt { draft: Draft; /** The items on the bill add up to the total */ proved: boolean; /** The line the amount came from, to show beside it */ from?: Seen }

const PRICE = /(?<![\d.,/-])(₹|rs\.?|inr|[?%€£¥=zZ&{]|&)?\s?(\d{1,3}(?:[, ]\d{2,3})*,\d{3}|\d{1,7})(?:\s?[.,]\s?(\d{2}))?(?![\d/%-]|\s?(?:%|am|pm|kg|gm|ml)\b)/gi;
interface Price { paise: number; exact: boolean; marked: boolean }
function prices(text: string): Price[] {
  return [...text.matchAll(PRICE)].flatMap((m) => {
    const paise = parseMoney(`${m[2]!.replace(/[ ,]/g, '')}.${m[3] ?? '00'}`);
    return paise ? [{ paise, exact: Boolean(m[3]), marked: Boolean(m[1]) }] : [];
  });
}
const RANK: [RegExp, number][] = [
  [/\b(?:grand|final|net|bill|invoice|order)\s*(?:total|amount|amt|payable|value)\b|\b(?:amount|amt|total|net)\s*(?:payable|paid|due|to pay)\b|\bto pay\b|\bpaid\b|\bnet\s*(?:rs|inr|₹)/i, 3],
  [/\btotal\b(?!\s*(?:qty|quantity|items?|no|pcs|tax|gst|cgst|sgst|disc|saving|saved|mrp))/i, 2],
  [/\b(?:cash|card|upi|credit|debit|visa|rupay|mastercard|gpay|phonepe|paytm)\b/i, 1],
];
const NOT_TOTAL = /\bsub\s*-?\s*total\b|\btaxable\b|\bchange\b|\bbalance\b|\bsaved?\b|\bsavings?\b|\bdiscount\b|\bround(?:ing)?\s*off\b|\bqty\b|\bitems?\b|\b[csi]?gst\s*(?:in|no|@|\d)|\bmrp\b|\btendered\b|\breceived\b|\bpoints?\b|\bphone\b|\btel\b|\bmob/i;
const NOT_SHOP = /\b(?:tax|invoice|bill|receipt|cash memo|gst(?:in)?|fssai|phone|ph|tel|mob(?:ile)?|date|time|table|order|token|welcome|thank|original|duplicate|copy|customer|cashier|www|http|road|street|floor|nagar|counter|pos|payment|successful|completed|transaction)\b|\d{4,}|@/i;

/** Payment app screens: "Paid to Ramesh, ₹40, Completed". */
function paidTo(lines: Seen[]): string {
  for (const [i, l] of lines.entries()) {
    const m = /^\W*(?:paid to|to|sent to|payment to|money sent to|transfer to)\b:?\s*(.*)$/i.exec(l.text.trim());
    if (!m) continue;
    const name = (m[1] || lines[i + 1]?.text || '').replace(/\s+\S?\s?\d[\d,.]*\s*$/, '').replace(/[^\p{L}\p{N} .&'-]/gu, ' ').trim();
    if (name.length > 2 && /\p{L}{2}/u.test(name)) return tidyName(name);
  }
  return '';
}

/** A payment app's screen rather than a shop's bill */
export const looksLikeApp = (text: string) => /\b(?:upi (?:transaction|ref)|transaction id|utr|google pay|phonepe|paytm|bhim|debited from)\b/i.test(text);

export function readReceipt(lines: Seen[], today: string): Receipt {
  const doubts: string[] = [];
  const all = lines.map((l) => l.text).join('\n');
  const app = looksLikeApp(all);

  const found: { price: Price; rank: number; line: Seen; i: number }[] = [];
  lines.forEach((line, i) => {
    if (NOT_TOTAL.test(line.text) && !/\bgrand\b/i.test(line.text)) return;
    const rank = RANK.find(([r]) => r.test(line.text))?.[1] ?? 0;
    // The figure may sit alone on the next line.
    let here = prices(line.text), src = line;
    if (rank >= 2 && !here.length && lines[i + 1] && !/[A-Za-z]{3}/.test(lines[i + 1]!.text)) { src = lines[i + 1]!; here = prices(src.text); }
    const price = here.at(-1);
    if (price && (rank > 0 || price.exact || price.marked || (app && /^\W*\d{1,6}\W*$|\d,\d{3}\b/.test(src.text))) && !findDay(src.text, today)) found.push({ price, rank, line: src, i });
  });
  found.sort((a, b) => b.rank - a.rank || Number(b.price.exact) - Number(a.price.exact) || (a.rank ? b.i - a.i : b.price.paise - a.price.paise));
  let best = app && !found.some((f) => f.rank === 3 && f.price.exact) ? [...found].sort((a, b) => Number(b.price.marked) - Number(a.price.marked) || Number(b.price.exact) - Number(a.price.exact) || a.i - b.i)[0] : found[0];
  if (best && app) {
    // ₹1,250 read once as 1,250 and once as 31,250: the extra digit is the ₹ sign.
    const less = found.find((f) => f !== best && f.price.paise < best!.price.paise && /^[1-9%]$/.test(String(best!.price.paise).slice(0, -String(f.price.paise).length)) && String(best!.price.paise).endsWith(String(f.price.paise)));
    if (less) best = less;
  }

  // Add the bill up: items, or subtotal plus taxes, should make the total.
  const ends = best ? best.i : 0;
  const above = lines.slice(0, ends).flatMap((l, i) => {
    const p = findDay(l.text, today) ? undefined : prices(l.text).at(-1);
    return p?.exact ? [{ i, paise: p.paise, sub: /\bsub\s*-?\s*total\b|\btaxable\b/i.test(l.text), other: RANK.slice(0, 2).some(([r]) => r.test(l.text)) || /\b(?:rate|price|mrp|saved?|qty)\b/i.test(l.text), tax: /\b(?:[csiu]*gst|tax|vat|cess|service|charge|delivery|packing|tip)\b/i.test(l.text), off: /\bdiscount|\boff\b|\bless\b/i.test(l.text) }] : [];
  });
  const add = (list: typeof above) => list.reduce((n, a) => n + (a.off ? -a.paise : a.paise), 0);
  const items = above.filter((a) => !a.sub && !a.other);
  const subtotal = above.findLast((a) => a.sub);
  const sumsTo = (n: number) => best !== undefined && Math.abs(n - best.price.paise) < 100; // bills round to the rupee
  const proved = Boolean(best) && !app && ((items.length > 1 && sumsTo(add(items))) || Boolean(subtotal && sumsTo(subtotal.paise + add(items.filter((a) => a.i > subtotal.i)))));
  const biggest = Math.max(0, ...above.filter((a) => !a.off && !a.other).map((a) => a.paise));

  let maybe: number[] = [];
  if (!best) doubts.push('No total found. Type the amount.');
  else {
    const sum = best.price.paise;
    const others = new Set(found.filter((f) => f.rank >= 2 && f.price.paise !== sum).map((f) => f.price.paise));
    maybe = [...others].slice(0, 2);
    const seenTwice = new Set(found.filter((f) => f.price.paise === sum).map((f) => f.line)).size > 1;
    if (proved) maybe = [];
    else if (!app && biggest > sum) doubts.push('The total is smaller than another amount on the bill. Check it against the photo.');
    else if (!app && !best.price.exact && above.length) doubts.push('Part of the total may be missing. Check it against the photo.');
    else if (others.size) doubts.push('More than one total is printed. Check the amount.');
    else if (best.rank < 2 && !app) doubts.push('No line says “total”, so check the amount.');
    // Readers often turn ₹ into a 2, 3 or 7, so ₹40 comes out as 240.
    const digits = String(Math.floor(best.price.paise / 100));
    const less = !proved && !best.price.marked && !best.line.certain && digits.length > 1 && /^[2378]/.test(digits) ? parseMoney(`${digits.slice(1).replace(/^0+/, '')}.${String(best.price.paise % 100).padStart(2, '0')}`) : null;
    if (less) { maybe.unshift(less); doubts.push('The ₹ sign may have been read as a digit. Check the amount.'); }
    else if (!proved && !doubts.length && best.line.sure < (best.line.certain ? 60 : 75) && !seenTwice) doubts.push('The total was hard to read. Check it against the photo.');
  }
  const date = lines.map((l) => findDay(l.text, today)).find((d) => d && d <= today) ?? null;
  if (!date) doubts.push('No date found, so this says today.');
  const shop = paidTo(app ? lines : []) || tidyName(lines.slice(0, 6).find((l) => /\p{L}{3}/u.test(l.text) && !NOT_SHOP.test(l.text) && l.sure > 40)?.text.replace(/[^\p{L}\p{N} .&'-]/gu, ' ') ?? '');
  const ref = /(?<!\d)(\d{12})(?!\d)/.exec(app ? all : '')?.[1];
  const method = app || /\bupi\b/i.test(all) ? 'upi' : /\b(?:card|visa|rupay|mastercard)\b/i.test(all) ? 'card' : 'cash';
  return { proved, ...(best && { from: best.line }), draft: newDraft({ amount: best?.price.paise ?? null, date: date ?? today, note: shop.slice(0, 80), method, doubts, ...(ref && { ref }), ...(maybe.length && { maybeAmounts: maybe }) }) };
}
