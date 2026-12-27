import type { Method } from '../items.ts';
import { parseMoney, formatMoney } from '../money.ts';
import { findDay, makeDay } from './days.ts';
import { newDraft, tidyName, type Draft, type Skipped } from './draft.ts';

export interface Statement {
  drafts: Draft[];
  skipped: Skipped[];
  /** Rows that were transactions */
  rows: number;
  /** Rows whose amounts agree with the statement's own running balance, or null when it has none */
  checked: number | null;
  disagree: number;
  /** Lines that looked like transactions but weren't read */
  missed: number;
}
/** How many printed lines look like the start of a transaction, however the table was read. Used to notice missed rows. */
export const countMoneyLines = (lines: string[]) => lines.filter((l) => /^\s*(?:\d{1,4}\s+)?\d{1,2}\b/.test(l) && /(?<![\d,.])\d[\d,]*\.\d{2}(?!\d)/.test(l) && !/\b(?:total|opening|closing|page|limit|due)\b/i.test(l)).length;
export class Unreadable extends Error {}

/** CSV, TSV or semicolon text, with quotes */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^\ufeff/, '');
  const head = clean.split('\n').slice(0, 40).join('\n');
  const sep = ['\t', ',', ';', '|'].map((s) => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!;
    if (quoted) { if (c === '"') { if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { rows.at(-1)!.push(cell.trim()); cell = ''; }
    else if (c === '\n') { rows.at(-1)!.push(cell.trim()); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

type Col = 'date' | 'desc' | 'ref' | 'debit' | 'credit' | 'amount' | 'type' | 'balance';
const HEADS: [Col, RegExp][] = [
  ['balance', /\bbalance\b|^bal\b/i],
  ['type', /^(?:dr|debit) ?\/ ?(?:cr|credit)$|^(?:cr|credit) ?\/ ?(?:dr|debit)$|^type$|transaction type|^dr ?cr$/i],
  ['debit', /withdraw|\bdebits?\b|^dr\b|paid out|money out/i],
  ['credit', /deposit|\bcredits?\b|^cr\b|paid in|money in/i],
  ['desc', /narration|description|particulars|details|remarks|merchant|transaction info/i],
  ['ref', /\bref|chq|cheque|utr|transaction id|txn id/i],
  ['date', /\bdate\b/i],
  ['amount', /amount|\bamt\b/i],
];
export function readHeader(cells: string[]): (Col | null)[] | null {
  const cols: (Col | null)[] = cells.map(() => null);
  const seen = new Set<Col>();
  cells.forEach((c, i) => {
    if (c.length > 50) return;
    const col = HEADS.find(([, r]) => r.test(c.trim()))?.[0];
    if (col && !seen.has(col)) { seen.add(col); cols[i] = col; }
  });
  return seen.has('date') && (seen.has('debit') || seen.has('amount')) && (seen.has('desc') || seen.has('balance')) ? cols : null;
}

export interface Row { date: string; desc: string; ref: string; debit: number | null; credit: number | null; amount: number | null; sign: 'dr' | 'cr' | null; balance: number | null }
/** "1,234.50 Cr", "(1,234.50)", "-1,234.50" → paise and direction. Zero and blanks are null. */
export function readAmount(text: string): { paise: number; sign: 'dr' | 'cr' | null; minus: boolean } | null {
  const m = /^\(?\s*([-+])?\s*(?:₹|rs\.?|inr)?\s*([-+])?(\d[\d,]*(?:\.\d+)?)\s*(-)?\)?\s*(cr|dr|c|d)?\.?\)?$/i.exec(text.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const [whole, part = ''] = m[3]!.replaceAll(',', '').split('.');
  if (/[1-9]/.test(part.slice(2))) return null;
  const paise = Number(whole) * 100 + Number(part.slice(0, 2).padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? { paise, sign: m[5] ? (m[5][0]!.toLowerCase() === 'c' ? 'cr' : 'dr') : null, minus: m[1] === '-' || m[2] === '-' || Boolean(m[4]) || /^\(/.test(text.trim()) } : null;
}

function rowDay(text: string, today: string): string | null {
  const serial = /^(\d{5})(?:\.\d+)?$/.exec(text.trim()); // a date as Excel stores it
  if (serial) return new Date(Date.UTC(1899, 11, 30) + Number(serial[1]) * 86_400_000).toISOString().slice(0, 10);
  const day = findDay(text, today);
  if (day) return day;
  const short = /^(\d{1,2})[- /]([A-Za-z]{3})$/.exec(text.trim());
  return short ? makeDay(short[1]!, short[2]!, undefined, today) : null;
}

/** Marks where a printed line ended, so words cut there can be put back together */
const BREAK = '\u2028';
/** Joins the lines of a wrapped description. A line that filled its column was probably cut mid-word. */
function joinWrapped(parts: string[][]): string[] {
  const widest = Math.max(0, ...parts.filter((p) => p.length > 1).flatMap((p) => p.slice(0, -1).map((t) => t.length)));
  return parts.map((p) => p.reduce((a, b, i) => a + (p[i - 1]!.length >= widest - 3 && /\w$/.test(a) && /^\w/.test(b) ? '' : ' ') + b));
}

const MONEY_COLS: (Col | null)[] = ['debit', 'credit', 'amount', 'balance'];
/** In a PDF even a date can wrap ("11", "Oct", "2026"). A line with no money in it completes the row above. */
function wholeRows(table: string[][]): string[][] {
  const out: string[][] = [];
  let cols: (Col | null)[] | null = null;
  let open: string[] | null = null;
  for (const cells of table) {
    const head = readHeader(cells);
    if (head) { cols = head; open = null; out.push(cells); continue; }
    const date = cols?.indexOf('date') ?? -1;
    const money = cols?.some((c, i) => MONEY_COLS.includes(c) && readAmount(cells[i] ?? ''));
    if (cols && !money && open && cells[date] && /^\S{1,9}$/.test(cells[date]!) && !findDay(open[date]!, '2100-01-01')) {
      open[date] += ` ${cells[date]}`;
      out.push(cells.map((c, i) => (i === date ? '' : c)));
    } else { const row = [...cells]; out.push(row); if (money) open = row; }
  }
  return out;
}

/** `wrapped` is for PDFs, where one row covers several printed lines. */
export function readRows(source: string[][], today: string, wrapped = false): Row[] {
  const table = wrapped ? wholeRows(source) : source;
  let cols: (Col | null)[] | null = null;
  const rows: Row[] = [];
  const parts: string[][] = [];
  for (const cells of table) {
    const head = readHeader(cells);
    if (head) { cols = head; continue; }
    if (!cols) continue;
    const get = (c: Col) => { const i = cols!.indexOf(c); return i < 0 ? '' : (cells[i] ?? ''); };
    const date = rowDay(get('date').replaceAll(BREAK, ' '), today);
    if (!date) {
      // A long description often continues on the next line, with every other column empty.
      const more = get('desc') || cells.find((c) => /[A-Za-z]/.test(c)) || '';
      if (rows.length && more && !['debit', 'credit', 'amount', 'balance'].some((c) => readAmount(get(c as Col))) && !/\b(total|page|statement|generated|opening|closing|summary|legend)\b/i.test(cells.join(' '))) parts.at(-1)!.push(more);
      else if (/\b(total|closing balance|statement summary|legend)\b/i.test(cells.join(' ')) && rows.length) cols = null;
      continue;
    }
    const [debit, credit, amount, balance] = (['debit', 'credit', 'amount', 'balance'] as Col[]).map((c) => readAmount(get(c)));
    if (/\b(?:opening|closing) balance|brought forward|\bb\/f\b/i.test(get('desc'))) { if (balance) { parts.push(['']); rows.push({ date, desc: '', ref: '', debit: null, credit: null, amount: null, sign: null, balance: balance.paise * (balance.minus || balance.sign === 'dr' ? -1 : 1) }); } continue; }
    const type = /^\s*(?:cr|credit|c)\b/i.test(get('type')) ? 'cr' : /^\s*(?:dr|debit|d)\b/i.test(get('type')) ? 'dr' : null;
    parts.push(get('desc').split(BREAK));
    rows.push({
      date, desc: '', ref: get('ref'), debit: debit?.paise || null, credit: credit?.paise || null, amount: amount?.paise || null,
      sign: type ?? amount?.sign ?? (amount?.minus ? 'dr' : null), balance: balance ? balance.paise * (balance.minus || balance.sign === 'dr' ? -1 : 1) : null,
    });
  }
  const texts = wrapped ? joinWrapped(parts) : parts.map((p) => p.join(' '));
  rows.forEach((r, i) => { r.desc = texts[i]!; });
  return rows;
}

/** For pages with no usable heading: a date first, then text, then an amount and perhaps a balance. */
export function readLines(lines: string[], today: string): Row[] {
  const rows: Row[] = [];
  const parts: string[][] = [];
  for (const line of lines) {
    const start = /^\s*(?:\d{1,4}\s+)?(\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ,']{1,2}\d{2,4})\s+(.*)$/.exec(line);
    const date = start && findDay(start[1]!, today);
    const money = [...line.matchAll(/(?<![\d,.])(-?\d[\d,]*\.\d{2})(?!\d)\s*(cr|dr)?\b/gi)];
    if (!date || !money.length) { if (rows.length && !money.length && /[A-Za-z]{3}/.test(line) && !/\b(page|total|statement|balance|generated)\b/i.test(line) && line.length < 90) parts.at(-1)!.push(line.trim()); continue; }
    const last = money.length > 1 ? readAmount(money.at(-1)![0]) : null;
    const amt = readAmount(money.at(money.length > 1 ? -2 : -1)![0])!;
    const desc = start![2]!.slice(0, Math.max(0, start![2]!.indexOf(money[0]![0]))).trim();
    parts.push([desc.replace(/^\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3})[-/. ]\d{2,4}\s+/, '')]);
    rows.push({ date, desc: '', ref: '', debit: null, credit: null, amount: amt.paise || null, sign: amt.sign ?? (amt.minus ? 'dr' : null), balance: last ? last.paise * (last.minus || last.sign === 'dr' ? -1 : 1) : null });
  }
  joinWrapped(parts).forEach((t, i) => { rows[i]!.desc = t; });
  return rows;
}

const method = (t: string): Method => (/\bupi\b/i.test(t) ? 'upi' : /\b(?:pos|ecom|card|visa|rupay|mastercard)\b/i.test(t) ? 'card' : 'bank');
function noteFrom(desc: string): string {
  const d = desc.replace(/\s+/g, ' ').trim();
  const said = /\bUPI\s*[-/]\s*(?:(?:DR|CR|P2[AMP]|\d{9,})\s*[-/]\s*)*([^-/@]{2,60})/i.exec(d)?.[1];
  // Some banks put the payer's own message first; the shop is then only in its UPI address.
  const upi = said && /^(?:payment|pay|upi|paid|na|collect|sent|mandate)\b/i.test(said) ? (/([A-Za-z][\w.-]{2,})@\w/.exec(d)?.[1]?.replace(/[._-]+/g, ' ') ?? said) : said;
  const pos = /\b(?:POS|ECOM|PCD)\b[ /-]*(?:[\dX*]{4,}[ /-]*)*(.+)/i.exec(d)?.[1];
  const wire = /\b(?:NEFT|IMPS|RTGS|ACH|NACH)\b\s*(?:DR|D)?\s*[-/]?\s*(?:[A-Z]{4}0?\w*\d{5,}\w*\s*[-/]\s*|\d{6,}\s*[-/]\s*)*([A-Za-z][^-/]{2,50})/i.exec(d)?.[1];
  return tidyName((upi ?? pos ?? wire ?? d).replace(/\b\d{6,}\b/g, ' ').replace(/^(?:TO|BY) (?:TRANSFER|CLEARING)[- ]*/i, '')).slice(0, 80) || tidyName(d).slice(0, 80);
}
function holdFor(d: string): string | undefined {
  if (/\b(?:ATM|ATW|NWD|EAW|CASH WDL|CASH WITHDRAWAL|CWDR|SELF)\b/i.test(d)) return 'Cash taken out. Add what you spend it on instead.';
  if (/\bCREDIT ?CARD\b|\bCC ?PAY|\bCARD ?PAYMENT\b|\bCRED(?:\.CLUB|CLUB)?\b|\bBILLDESK.*CARD\b|AUTOPAY.*\bCC\b/i.test(d)) return 'Looks like paying a card bill. The purchases on the card are the expenses.';
  if (/\b(?:FD|RD|PPF|SSY|NPS|MUTUAL FUND|SIP|ZERODHA|GROWW|FIXED DEPOSIT|SWEEP|INDIAN CLEARING CORP)\b/i.test(d)) return 'Savings or investing, not spending.';
  if (/\b(?:OWN ACCOUNT|SELF TRANSFER|TRANSFER TO SELF)\b/i.test(d)) return 'A transfer to yourself.';
  return undefined;
}
/** A short, stable mark for a row, so importing the same statement again is noticed. */
function mark(text: string): string {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (const c of text) { const n = c.codePointAt(0)!; a = Math.imul(a ^ n, 0x01000193); b = Math.imul(b ^ n, 0x5bd1e995) + (a >>> 13); }
  return `s:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/**
 * Works out which rows are money out. When there is a running balance, every row is checked
 * against it: the balance also decides the direction when the statement doesn't say.
 */
export function readStatement(rows: Row[], today: string, expected = 0): Statement {
  const real = rows.filter((r) => r.debit || r.credit || r.amount);
  if (!real.length) throw new Unreadable('No transactions found in this file.');
  const withBalance = rows.filter((r) => r.balance !== null);
  // Oldest first or newest first: whichever order makes more balances add up.
  const move = (r: Row) => (r.debit ? -r.debit : r.credit ? r.credit : r.sign === 'dr' ? -r.amount! : r.sign === 'cr' ? r.amount! : null);
  const agrees = (list: Row[], i: number): number | null => {
    const r = list[i]!, p = list[i - 1];
    if (!p || r.balance === null || p.balance === null) return null;
    const step = r.balance - p.balance;
    const m = move(r);
    return m !== null ? (step === m ? Math.sign(m) : 0) : Math.abs(step) === r.amount ? Math.sign(step) : 0;
  };
  const count = (list: Row[]) => list.reduce((n, _, i) => n + (agrees(list, i) ? 1 : 0), 0);
  const back = [...rows].reverse();
  const list = count(back) > count(rows) ? back : rows;
  const verify = withBalance.length > 1;

  const out: Statement = { drafts: [], skipped: [], rows: 0, checked: verify ? 0 : null, disagree: 0, missed: 0 };
  const seen = new Map<string, number>();
  const directionless = real.every((r) => !r.debit && !r.credit && !r.sign);
  list.forEach((r, i) => {
    if (!r.debit && !r.credit && !r.amount) return;
    out.rows++;
    const doubts: string[] = [];
    const ok = verify ? agrees(list, i) : null;
    const said = move(r);
    let spent = said !== null ? said < 0 : null;
    if (ok) { out.checked!++; spent = ok < 0; }
    else if (ok === 0) {
      out.disagree++;
      doubts.push('This row doesn’t add up with the statement’s balance. Check the amount.');
      if (spent === null) spent = r.balance! < list[i - 1]!.balance!;
    }
    // A card statement marks only the credits, so an unmarked row there is a purchase.
    if (spent === null) { spent = true; if (directionless && !/\b(?:card|visa|emi)\b/i.test(r.desc)) doubts.push('The file doesn’t say if this is money in or out.'); }
    const paise = r.debit ?? r.credit ?? r.amount!;
    const text = r.desc.replace(/\s+/g, ' ').trim();
    const utr = /(?<!\d)(\d{12})(?!\d)/.exec(`${text} ${/upi|imps/i.test(text) ? r.ref.replace(/^0+(?=\d{12}$)/, '') : ''}`)?.[1];
    const key = `${spent ? '' : 'in|'}${r.date}|${paise}|${text.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    if (parseMoney(String(paise / 100)) === null) doubts.push('This amount is outside what the app accepts.');
    let date = r.date;
    if (date > today) { date = today; doubts.push(`The file says ${r.date}, which hasn’t happened yet.`); }
    const ref = utr && !/^0+$/.test(utr) ? utr : mark(`${key}|${nth}`);
    if (!spent) { out.skipped.push({ text: `${r.date} ${text} ${formatMoney(paise)}`, reason: 'Money you received', move: newDraft({ amount: paise, date, note: noteFrom(text), method: method(text), ref, doubts, move: /\bpayment\b.*\b(?:received|thank)|\bbbps\b|^payment\b/i.test(text) ? 'card' : 'in' }) }); return; }
    const hold = holdFor(text);
    out.drafts.push(newDraft({ amount: paise, date, note: noteFrom(text), method: method(text), ref, doubts, ...(hold && { hold, move: /^cash/i.test(hold) ? 'cash' as const : /card/i.test(hold) ? 'card' as const : 'out' as const }) }));
  });
  out.missed = Math.max(0, expected - out.rows);
  // Newest first on screen, like the rest of the app
  if (out.drafts.length > 1 && out.drafts[0]!.date < out.drafts.at(-1)!.date) out.drafts.reverse();
  return out;
}

/** One word of a PDF page with its place. y grows upwards, as in PDF. */
export interface Piece { text: string; x: number; y: number; w: number; page: number }
/** Puts a second heading line under the first, matching words that sit above each other */
function stack(top: Piece[], under: Piece[]): Piece[] {
  const out = top.map((p) => ({ ...p }));
  for (const u of under) {
    const over = out.find((p) => Math.min(p.x + p.w, u.x + u.w) - Math.max(p.x, u.x) > 0);
    if (over) { over.text += ` ${u.text}`; const r = Math.max(over.x + over.w, u.x + u.w); over.x = Math.min(over.x, u.x); over.w = r - over.x; } else out.push({ ...u });
  }
  return out.sort((a, b) => a.x - b.x);
}
/** Rebuilds the table: words on the same height are a line, and the heading's places define the columns. */
export function piecesToTable(pieces: Piece[]): { table: string[][]; lines: string[] } {
  const lines: Piece[][] = [];
  for (const p of [...pieces].filter((q) => q.text.trim()).sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (line && line[0]!.page === p.page && Math.abs(line[0]!.y - p.y) < 3) line.push(p); else lines.push([p]);
  }
  for (const l of lines) l.sort((a, b) => a.x - b.x);
  // Words that nearly touch belong to one cell.
  const cells = (l: Piece[]) => l.reduce<Piece[]>((out, p) => {
    const q = out.at(-1);
    const size = p.w / Math.max(1, p.text.length);
    if (q && p.x - (q.x + q.w) < Math.max(3.2, size * 0.9)) { q.text += (p.x - (q.x + q.w) > size * 0.15 ? ' ' : '') + p.text; q.w = p.x + p.w - q.x; } else out.push({ ...p });
    return out;
  }, []);
  const plain = lines.map((l) => cells(l).map((c) => c.text.trim()).join('  '));
  const table: string[][] = [];
  const spot: { y: number; page: number; money: boolean; bare: boolean }[] = []; // where each table row was printed
  let head: { x: number; r: number; col: Col | null }[] | null = null;
  for (let i = 0; i < lines.length; i++) {
    let c = cells(lines[i]!);
    // Headings often wrap: try this line with the next one or two, and keep whichever names more columns.
    let cols: (Col | null)[] | null = null, used = 0, joined = c;
    for (let n = 0; n < 4; n++) {
      if (n) {
        const next = lines[i + n];
        if (!next || next[0]!.page !== lines[i]![0]!.page || lines[i + n - 1]![0]!.y - next[0]!.y > 16 || /\d{2}/.test(next.map((p) => p.text).join(''))) break;
        joined = stack(joined, cells(next));
      }
      const got = readHeader(joined.map((p) => p.text));
      if (got && got.filter(Boolean).length > (cols?.filter(Boolean).length ?? 0)) { cols = got; c = joined; used = n; }
    }
    i += used;
    if (cols) { head = c.map((p, i) => ({ x: p.x, r: p.x + p.w, col: cols![i]! })); table.push(c.map((p) => p.text)); spot.push({ y: NaN, page: 0, money: false, bare: false }); continue; }
    if (!head) continue;
    const row = head.map(() => '');
    for (const p of c) {
      const number = readAmount(p.text) !== null && /[.,]|cr|dr/i.test(p.text);
      const fits = head.map((h, i) => ({ i, h })).filter(({ h }) => (number ? ['debit', 'credit', 'amount', 'balance'].includes(h.col!) : !['debit', 'credit', 'amount', 'balance'].includes(h.col!)));
      if (!fits.length) continue;
      const place = number
        // Numbers line up on their right edge, or sit under the middle of the heading.
        ? fits.sort((a, b) => Math.min(Math.abs(a.h.r - p.x - p.w), Math.abs((a.h.x + a.h.r) / 2 - p.x - p.w / 2)) - Math.min(Math.abs(b.h.r - p.x - p.w), Math.abs((b.h.x + b.h.r) / 2 - p.x - p.w / 2)))[0]!
        : fits.filter(({ h }) => h.x <= p.x + 12).at(-1) ?? fits[0]!;
      row[place.i] = `${row[place.i]} ${p.text}`.trim();
    }
    table.push(row);
    const kinds = head.map((h) => h.col);
    const cell = (want: Col) => row[kinds.indexOf(want)] ?? '';
    const money = MONEY_COLS.some((m) => m && readAmount(cell(m)));
    spot.push({ y: c[0]!.y, page: c[0]!.page, money, bare: money && !cell('desc') });
  }
  // Some banks centre each row, so a long description starts above its amount. Join every line to the nearest amount.
  if (spot.filter((s) => s.bare).length * 4 >= spot.filter((s) => s.money).length && spot.some((s) => s.bare)) {
    const groups = new Map<number, number[]>();
    spot.forEach((s, i) => {
      if (Number.isNaN(s.y) || s.money) { groups.set(i, [...(groups.get(i) ?? []), i]); return; }
      const near = spot.map((t, j) => ({ j, d: t.money && t.page === s.page ? Math.abs(t.y - s.y) : Infinity })).reduce((a, b) => (b.d < a.d ? b : a));
      const to = near.d < 26 ? near.j : i;
      groups.set(to, [...(groups.get(to) ?? []), i]);
    });
    const merged = [...groups].sort((a, b) => a[0] - b[0]).map(([, from]) => from.sort((a, b) => a - b).map((i) => table[i]!).reduce((a, b) => a.map((t, i) => (t && b[i] ? t + BREAK + b[i] : t || (b[i] ?? '')))));
    return { table: merged, lines: plain };
  }
  return { table, lines: plain };
}
