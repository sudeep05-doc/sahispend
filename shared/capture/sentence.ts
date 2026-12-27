import type { Method } from '../items.ts';
import { MAX_AMOUNT, parseMoney } from '../money.ts';
import { takeDay } from './days.ts';
import { knownWord } from './words.ts';
import { newDraft, type Draft, type Reading } from './draft.ts';

const METHODS: [RegExp, Method][] = [
  [/\b(?:by|via|with|through|on|using|in)?\s*\b(?:upi|gpay|google ?pay|phone ?pe|paytm|bhim)\b(?: se)?/i, 'upi'],
  [/\b(?:by|via|with|through|on|using)?\s*(?:my )?\b(?:credit|debit)? ?card\b(?: se)?/i, 'card'],
  [/\b(?:by|via|with|through|in|using)?\s*\bcash\b(?: se)?/i, 'cash'],
  [/\b(?:by|via|with|through)?\s*\b(?:neft|imps|rtgs|net ?banking|bank transfer)\b/i, 'bank'],
];
const NUMBER = /(?<![\p{L}\d.])(?:(₹|rs\.?|inr)\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?|hazaa?r|thousand|hundred)?(?![\p{L}\d])\s*(rs\b\.?|rupees?\b|rupaye?\b|bucks\b|\/-|रु(?:पये|पए|पया)?(?!\p{L})|रूपये)?/giu;
const TIMES: Record<string, number> = { k: 1000, thousand: 1000, hazar: 1000, hazaar: 1000, hundred: 100, lakh: 100_000, lakhs: 100_000, lac: 100_000, lacs: 100_000 };
const EDGE = '(?:spent|spend|paid|pay|bought|buy|got|gave|had|for|on|of|to|at|in|a|an|the|my|and|i|was|cost|costs|worth|ka|ki|ke|pe|par|mein|ko|me|mai|maine|se|liya|liye|li|diya|diye|di|lage|laga|lagi|lagaye|kiya|kiye|bhara|bhare|kharch|kharcha|rs|rupees?|rupaye?|मैंने|मैने|को|के|की|का|में|पर|पे|से|ने|दिया|दिए|दिये|दी|लगे|लगा|लगी|लिया|लिए|ली|किया|किए|खर्च|भरा|रुपये|रुपए|रुपया|रूपये)';
const trim = (t: string) => { let s = t.replace(/[-–—=:;@]+/g, ' ').replace(/\s+/g, ' ').trim(); for (let p = ''; p !== s;) { p = s; s = s.replace(new RegExp(`^${EDGE}(?=\\s|$)|(?<=\\s|^)${EDGE}$`, 'iu'), '').trim(); } return s; };

/** 500 ml, 2 kg: how much of something, never its price */
const AMOUNT_OF = /^\s*(?:kgs?|gms?|g|grams?|ml|l|lt|ltr|litres?|liters?|pcs?|pieces?|dozen|packs?|packets?|plates?|km|kms|hrs?|hours?|mins?|nights?|months?|gb|x)\b/i;
interface Found { paise: number | null; marked: boolean; at: number; end: number; raw: string }
function numbers(text: string): Found[] {
  const all = [...text.matchAll(NUMBER)].map((m) => {
    const unit = m[3]?.toLowerCase();
    let paise = parseMoney(m[2]!.replace(/,$/, ''));
    if (paise && unit) paise = Math.round(paise * TIMES[unit]!);
    return { paise: paise && paise <= MAX_AMOUNT ? paise : null, marked: Boolean(m[1] || m[4] || unit), at: m.index, end: m.index + m[0].length, raw: m[0].trim() };
  });
  const priced = all.filter((f) => f.marked || !AMOUNT_OF.test(text.slice(f.end)));
  return priced.length ? priced : all;
}

/** "bus 25 metro 40" is two expenses, but "iphone 15 case 499" is one: split only if every piece names something known. */
function runOn(text: string): string[] {
  const pieces = text.match(/[^\d₹]*\p{L}[^\d₹]*(?:₹|rs\.?\s?)?\d[\d,.]*(?:\s?(?:rs|k|\/-))?/giu) ?? [];
  const tail = text.slice(pieces.join('').length);
  return pieces.length > 1 && !/\p{L}{3}/u.test(takeDay(tail, '2026-01-01')?.rest ?? tail) && pieces.every((p) => knownWord(p)) ? [...pieces.slice(0, -1), pieces.at(-1)! + tail] : [text];
}

/** Splits "chai 40, auto 120 and bread and butter 60" where each part has its own amount. */
function parts(text: string): string[] {
  const raw = text.split(/\n|;|,(?!\d{2,3}(?:,\d{3})*(?!\d))|\s\+\s|(?<=[\p{L}\d])\.\s+(?=\p{L})|\s(?:and|aur|और|then|&)\s/iu).flatMap(runOn).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let held = '';
  for (const p of raw) {
    const whole = held ? `${held} and ${p}` : p;
    // A part with no amount belongs with its neighbour, unless it only says when or how.
    if (numbers(takeDay(p, '2026-01-01')?.rest ?? p).length) { out.push(whole); held = ''; } else held = whole;
  }
  if (held) { if (out.length) out[out.length - 1] += ` , ${held}`; else out.push(held); }
  return out;
}

export function readSentence(input: string, today: string, usual: Method = 'upi'): Reading {
  const text = input.normalize('NFKC').replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).trim();
  const drafts: Draft[] = [];
  const skipped: Reading['skipped'] = [];
  let shared: string | null = null; // a day said first covers what follows
  const own: (string | null)[] = [];

  parts(text).forEach((part, i) => {
    let rest = part;
    const doubts: string[] = [];
    const day = takeDay(rest, today);
    if (day) {
      const leads = rest.toLowerCase().indexOf(day.rest.toLowerCase().slice(0, 4)) > 0;
      rest = day.rest;
      if (i === 0 && leads) shared = day.day;
    }
    const ahead = /\btomorrow\b/i.test(rest);
    if (ahead) rest = rest.replace(/\btomorrow\b/i, ' ');
    let method: Method | undefined;
    for (const [form, m] of METHODS) if (form.test(rest)) { method = m; rest = rest.replace(form, ' '); break; }

    const found = numbers(rest);
    if (!found.length) { skipped.push({ text: part, reason: 'No amount in it' }); return; }
    // "2 coffees 180", "pizza 450 with 3 friends": a marked amount wins, then the largest. Either way it asks.
    const pick = found.find((f) => f.marked) ?? found.reduce((a, b) => ((b.paise ?? 0) > (a.paise ?? 0) ? b : a));
    if (found.length > 1 && !(pick.marked && found.filter((f) => f.marked).length === 1)) doubts.push(`There are ${found.length} numbers here. Check the amount.`);
    if (pick.paise === null) doubts.push(`“${pick.raw}” isn’t a clear amount.`);
    const note = [rest.slice(0, pick.at), rest.slice(pick.end)].map((t) => trim(t.replace(/\s,\s/g, ' '))).filter(Boolean).join(' ');
    let date = day?.day ?? shared ?? today;
    if (date > today || ahead) { date = today; doubts.push('That date hasn’t happened yet, so this says today.'); }
    own.push(day?.day ?? null);
    drafts.push(newDraft({ amount: pick.paise, date, note: note ? note[0]!.toUpperCase() + note.slice(1) : '', method: method ?? usual, doubts, ...(doubts.length && found.length > 1 && { maybeAmounts: found.filter((f) => f !== pick && f.paise && f.paise * 20 >= (pick.paise ?? 0)).map((f) => f.paise!) }) }));
  });

  // "chai 40, auto 120 yesterday": the day clearly covers the auto. It may cover the chai, so offer it.
  const last = own.at(-1);
  if (last && !shared) drafts.forEach((d, i) => { if (own[i] === null && d.date !== last) d.maybeDate = last; });
  return { drafts, skipped };
}
