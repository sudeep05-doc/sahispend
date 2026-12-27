import { byCategory, limitFor, pace, sum } from '../budget.ts';
import { plain } from '../capture/words.ts';
import { addDays, addMonths, daysInMonth, monthOf, showDay, showMonth } from '../dates.ts';
import { askHoldings } from './holdings.ts';
import { METHODS, type Account, type Bill, type Budget, type Category, type Expense, type Method, type Transfer } from '../items.ts';
import { formatMoney, parseMoney } from '../money.ts';
import { daysBetween, dueBy, dueList, pays, showRhythm } from './bills.ts';
import { forecast, lastFullMonths, roughly } from './forecast.ts';
import { nearly } from './learn.ts';
import { ALL, monthPeriod, previous, sameStretch, takePeriods, whole, type Period } from './period.ts';

// Answers questions about your spending. The question is turned into a filter and a sum, and
// ordinary arithmetic does the rest, so an answer can be incomplete but never made up.
// What was understood is always shown, and words that weren't are named.

export interface Facts { expenses: Expense[]; categories: Category[]; budgets: Budget[]; bills: Bill[]; accounts?: Account[]; transfers?: Transfer[]; today: string }
type Measure = 'sum' | 'count' | 'average' | 'largest' | 'smallest' | 'latest' | 'list' | 'compare' | 'group' | 'budget' | 'forecast' | 'bills' | 'share';
export interface Query {
  measure: Measure;
  period: Period | null;
  against: Period | null;
  categories: string[];
  words: string[];
  /** "Food from Swiggy" is both at once; "food and Swiggy" is either */
  both: boolean;
  without: { categories: string[]; words: string[] };
  method: Method | null;
  min: number | null;
  max: number | null;
  by: 'category' | 'month' | 'week' | 'day' | 'weekday' | 'name' | 'method' | null;
  /** Looking for the smallest group, not the biggest */
  lowest: boolean;
  /** Against your own usual, not one earlier period */
  usual: boolean;
  per: 'day' | 'week' | 'month' | 'expense' | null;
  top: number | null;
}
export interface Row { name: string; amount?: number; note?: string; share?: number }
export interface Answer {
  ok: boolean;
  title: string;
  detail?: string;
  rows?: Row[];
  /** The expenses behind the answer, newest first */
  list?: Expense[];
  /** How the question was read */
  read: string[];
  /** Words that were left out, or anything else worth knowing */
  notice?: string;
  /** Questions that follow on */
  next: string[];
  query?: Query;
}

const ASKING = whole('how|what|whats|when|where|which|who|why|did|do i|does|am i|are|is my|will|can i|could|should|show me|show my|show all|list|compare|tell me|find|give me|total of|total spent|average|kitna|kitne|kitni|kab|kahan|kahaan|kaunsa|kaunsi|kya|कितना|कितने|कितनी|कब|कहाँ|कहां|कौन|क्या');
const START = new RegExp(`^(?:${ASKING.source})`, 'u');
/** Tells "how much on chai?" from "chai 40" */
export function isQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || /\n/.test(t)) return false;
  if (/\?\s*$/.test(t)) return true;
  if (/(?:kitn[aei]|कितन[ािीे])/u.test(t)) return true;
  // With a number in it, only a clear question counts: "find me 200 recharge" is an expense.
  if (/\d/.test(t)) return /^(?:how (?:much|many|often)|what (?:did|was|were|is my|are my)|which|when did|where did|show me|show my)(?= )/.test(t);
  if (START.test(t)) return true;
  return !/\d/.test(t) && whole('spent|spend|spending|budget|bills due|biggest|largest|balance|forecast|this month|last month|this week|last week|breakdown|summary|kharch|kharcha').test(t);
}

const ALIAS: Record<string, string> = {
  food: 'food|eating out|eating|eat out|restaurants?|dining|dine|meals?|khan[ae]|khaan[ae]|खाना|खाने',
  groceries: 'grocery|groceries|kirana|ration|राशन|किराना', transport: 'transport|transportation|commut(?:e|ing)|getting around|travelling to work|aane jaane', home: 'rent and home|rent|home|house|housing|kiraya|kiraaya|किराया|किराए',
  bills: 'bills?|utilities|recharges?|बिल', shopping: 'shopping|khareedari|शॉपिंग', health: 'health|healthcare|medical|इलाज', fun: 'fun|entertainment|मनोरंजन', learning: 'learning|education|studies|padhai|पढ़ाई',
  family: 'family|gifts?|परिवार', travel: 'travel|trips?|travelling|traveling|yatra|यात्रा', other: 'others?|miscellaneous|misc',
};
/** The same thing in two languages */
const SAME = [['tea', 'chai', 'चाय'], ['milk', 'doodh', 'दूध'], ['vegetables', 'vegetable', 'veggies', 'sabzi', 'sabji', 'सब्ज़ी', 'सब्जी'], ['petrol', 'fuel', 'diesel', 'पेट्रोल'], ['medicine', 'medicines', 'dawai', 'dawa', 'दवा', 'दवाई'], ['electricity', 'bijli', 'बिजली'], ['auto', 'rickshaw', 'ऑटो'], ['fruit', 'fruits', 'phal', 'फल']];
const METHOD: [RegExp, Method][] = [
  [whole('(?:by|via|with|through|using|on|in|from)? ?(?:my )?(?:upi|gpay|google pay|phonepe|phone pe|paytm|bhim)(?: se)?'), 'upi'], [whole('(?:by|via|with|through|using|on|from)? ?(?:my )?(?:credit |debit )?cards?(?: se)?'), 'card'],
  [whole('(?:by|via|with|through|using|in)? ?(?:cash|nakad|नकद|कैश)(?: se| mein| में)?'), 'cash'], [whole('(?:by|via|with|through|using)? ?(?:bank transfers?|neft|imps|net ?banking)'), 'bank'],
];
const PAID: Record<Method, string> = { upi: 'by UPI', card: 'by card', cash: 'in cash', bank: 'by bank transfer', other: 'another way' };
const FILLER = new Set(`a about above actually all also am an and any anything are at be been but by can category categories could cost costs did do does doing done each else every expense expenses expenditure far for from gave get give go goes going gone got had has have how i id if in into is it its ive just like made make many me money month more most much my need number of on one only or our out over paid pay paying payment payments per please purchase purchases purchased really record recorded rs rupees rupee say see shall should show since so some something spend spending spends spent still stuff tell than that the their them then there these they thing things this those times to total totals transaction transactions transfers under up us use used using was we week went were what whats when where which while who will take took taking eat ate eaten drink drank visit visited watch watched wear left been has costed ticket tickets really kind sort blow blew ride rides fill filled send sent udaya udaye udayi everything everyone order orders kharida kharidi kharide bacha bada badi बड़ा बड़ी with would year you bought buy buying order ordered cash day days time now list find compare compared versus vs between against amount amounts entire whole altogether together sum right currently already usually normally typically generally average same period point
kitna kitne kitni kharch kharcha kharche kiya kiye ki ka ke ko se pe par me mein main maine mera mere meri hua hui hue hai hain tha thi the ho gaya gaye gayi diya diye lagta lagte laga lage lagi kab kahan kahaan kya kaunsa kaunsi sabse zyada jyada kam aur ya baar abhi tak kul paisa paise paisey rupaye rupay batao dikhao bata do dena karta karte karti raha rahe hoon hu sab sabhi
कितना कितने कितनी खर्च खर्चा किया किए की का के को से पे पर में मैंने मैने मेरा मेरे मेरी हुआ हुई हुए है हैं था थी गया गए गयी दिया दिए लगा लगे लगी कब कहाँ कहां क्या सबसे ज्यादा ज़्यादा कम और या बार तक कुल पैसा पैसे रुपये रुपए बताओ दिखाओ`.split(/\s+/));
const PREP = new Set('on for at from in to of about pe par mentioning called named'.split(' ')), POST = new Set('pe par me mein ka ke ki ko se पर पे में का के की को से'.split(' '));
const CANNOT = whole('income|salary|earn(?:ed|ings?)?|sav(?:e|ed|ings?)|invest(?:ed|ments?|ing)?|loans?|bank balance|account balance|balance|net worth|tax(?:es)?|credit score|stocks?|mutual funds?|refunds?|kamai|bachat');

const EXAMPLES = ['How much did I spend on food this month?', 'How much more than last month?', 'What was my biggest expense?', 'Where did my money go?'];
const clean = (t: string) => t.normalize('NFKC').toLowerCase().replace(/['’‘`]/g, '').replace(/[?!“”"।|()]/g, ' ').replace(/(?<!\d)[.,:;]|[.,:;](?!\d)/g, ' , ').replace(/\s+/g, ' ').trim();
const list = (l: string[], join = 'and') => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} ${join} ${l.at(-1)}`);
const upper = (t: string) => t[0]!.toUpperCase() + t.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const shortDay = (d: string, today: string) => showDay(d, { day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });

const spellings = new Map<string, string>();
/** `plain`, remembered: the same few hundred names come up thousands of times */
const spelt = (note: string) => { let p = spellings.get(note); if (p === undefined) { if (spellings.size > 20_000) spellings.clear(); spellings.set(note, (p = plain(note))); } return p; };
/** Does any whole word, or run of words, of the note match? "auto" doesn't match "automatic". */
export function mentions(note: string, phrase: string): boolean {
  const n = ` ${spelt(note)} `;
  const same = SAME.find((s) => s.includes(phrase)) ?? [phrase];
  return same.some((p) => n.includes(` ${p} `) || n.includes(` ${p}s `) || (p.endsWith('s') && p.length > 3 && n.includes(` ${p.slice(0, -1)} `)));
}

interface Understood { query: Query; said: Set<keyof Query>; unknown: string[]; guess?: { word: string; instead: string } }

/** Turns words into a query. Returns null when nothing in it is a question about spending. */
export function understand(question: string, facts: Facts): Understood | { cannot: string } | { slip: { word: string; instead: string } } | null {
  const { expenses, categories, today } = facts;
  const said = new Set<keyof Query>();
  let text = clean(question);
  const has = (body: string) => whole(body).test(text);
  const take = (form: RegExp, put = ' ') => { const m = form.exec(text); if (m) text = `${text.slice(0, m.index)}${put}${text.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim(); return m; };
  const asked = text;
  const q: Query = { measure: 'sum', period: null, against: null, categories: [], words: [], both: false, without: { categories: [], words: [] }, method: null, min: null, max: null, by: null, lowest: false, usual: false, per: null, top: null };

  const p = takePeriods(text, today);
  text = p.rest;
  [q.period, q.against] = [p.periods[0] ?? null, p.periods[1] ?? null];
  if (q.period) said.add('period');

  // Amounts. "More than ₹500" is a filter; "more than last month" is a comparison.
  const cash = (t: string, k?: string) => { const n = parseMoney(t); return n && k ? n * (k === 'k' ? 1000 : 100_000) : n; };
  const M = '(?:₹|rs|inr)? ?(\\d[\\d,]*(?:\\.\\d+)?) ?(k|lakhs?)?(?: ?(?:rs|rupees|rupaye))?';
  const both = take(new RegExp(`(?:between|from) ${M} (?:and|to) ${M}`));
  if (both) { q.min = cash(both[1]!, both[2]); q.max = cash(both[3]!, both[4]); }
  const over = take(new RegExp(`(?:more than|greater than|bigger than|larger than|over|above|at least|minimum|exceeding|>=?) ${M}(?! ?(?:times|days|weeks|months|expenses))|${M} (?:se zyada|se jyada|se upar|or more|plus|and above|से ज्यादा|से ज़्यादा|से ऊपर)`));
  if (over) q.min = cash(over[1] ?? over[3]!, over[1] ? over[2] : over[4])! + (/at least|minimum|or more|and above|>=/.test(over[0]) ? 0 : 1);
  const under = take(new RegExp(`(?:less than|smaller than|under|below|upto|up to|at most|maximum|<=?) ${M}(?! ?(?:times|days))|${M} (?:se kam|or less|से कम)`));
  if (under) q.max = cash(under[1] ?? under[3]!, under[1] ? under[2] : under[4])! - (/up ?to|at most|maximum|or less|<=/.test(under[0]) ? 0 : 1);
  if (q.min !== null) said.add('min');
  if (q.max !== null) said.add('max');
  for (const [form, m] of METHOD) if (take(form)) { q.method = m; said.add('method'); break; }

  // ---- what is being asked ----
  const set = (m: Measure) => { q.measure = m; said.add('measure'); };
  const top = /(?:top|biggest|largest|highest|latest|last|recent|most expensive) (\d{1,2}|two|three|four|five|ten)(?! \ue000)/.exec(text) ?? /(\d{1,2}|two|three|four|five|ten) (?:biggest|largest|highest|latest|recent|most expensive)/.exec(text);
  if (top) { q.top = ({ two: 2, three: 3, four: 4, five: 5, ten: 10 } as Record<string, number>)[top[1]!] ?? Number(top[1]); text = text.replace(top[1]!, ' ').replace(/\s+/g, ' '); }
  const GROUP: [string, NonNullable<Query['by']>][] = [
    ['(?:by|per|each|which|what|every|top|biggest|wise|of) ?(?:\\d+ )?categor(?:y|ies)|categor(?:y|ies) ?wise|breakdown|break down|split(?: up)?|broken down|where (?:did|does|has|is|do) .*(?:go|gone|going|spend|spending)|money go(?:ing)?|(?:paisa|paise|kharcha?) (?:kahan|kahaan)|kahan (?:kharch|gaya|gaye|ja)|पैसा कहाँ|पैसे कहाँ|कहाँ (?:खर्च|गया|गए)|कहां (?:खर्च|गया|गए)|what (?:do|did|am|have) i (?:spend|spending|spent)(?: my money)?(?: the)? most(?: money)? on|spend(?:ing)? (?:the )?most on|spent (?:the )?most on|summary|sabse zyada kis|kis (?:cheez|chiz)', 'category'],
    ['weekends?|weekdays?|day of the week|days of the week|saturdays?|sundays?|chhutti', 'weekday'],
    ['(?:by|which|costliest|(?:most|least) expensive|biggest|highest|cheapest|lowest) month|month by month|month ?wise|monthly (?:totals?|spending|breakdown|trend)', 'month'], ['(?:by|which|costliest|(?:most|least) expensive|biggest|highest|cheapest|lowest) week(?!end)|week by week|weekly (?:totals?|breakdown)', 'week'],
    ['(?:by|which|what|costliest|(?:most|least) expensive|biggest|highest|cheapest|lowest) day|day by day|day ?wise|daily (?:totals?|breakdown)|kis din|किस दिन', 'day'],
    ['which (?:shops?|stores?|merchants?|places?|apps?|people|person|restaurants?)|(?:by|each|top) (?:shops?|stores?|merchants?|places?|names?|payees?)|(?:where|who) do i (?:pay|spend|shop|go|eat|order) .*most|who (?:did|do|have) i (?:pay|paid|send|sent|give|gave|transfer)', 'name'],
    ['(?:by|each|which) (?:payment )?(?:method|mode|way)|how do i (?:usually |mostly )?pay|payment methods?', 'method'],
  ];
  const often = '(?:average|avg|on average|usually|typically|normally|generally|mean)';
  const cant = CANNOT.exec(asked);
  if (cant && !expenses.some((e) => mentions(e.note, cant[0])) && !categories.some((c) => mentions(c.name, cant[0]))) return { cannot: cant[0] };

  const due = has('due|upcoming|coming up|subscriptions?|recurring|renew(?:s|al|als|ing)?|reminders?|bharna|baki bills?') || has('(?:next|unpaid|pending|remaining|any) (?:bills?|payments?)') || has('(?:do|will) i have .*bills?') || has('bills?') && has('left|remaining|unpaid|pending|baki|baaki|next');
  const ahead = q.period !== null && q.period.from > today && has('bills?|payments?|rent|emi');
  if (due || ahead) { set('bills'); take(whole('(?:unpaid |pending |next |upcoming |remaining |recurring )*(?:bills?|subscriptions?|payments?)')); take(whole('due|upcoming|coming up|renew(?:s|al|als|ing)?|left|remaining|unpaid|pending|baki|baaki|bharna|next|recurring|reminders?')); }
  else if (has('(?:by|at|till|until) (?:the )?(?:month end|end of (?:the |this )?(?:month|\ue000))|(?:month|\ue000) end|end of (?:the )?month|forecast|predict(?:ed|ion)?|projected|projection|on track|likely|expect(?:ed)?|will i|am i going to|going to (?:spend|finish|end|cross|go)|at this rate|end up|mahin[ea] ke (?:end|ant)|महीने के (?:अंत|आखिर)|hoga')) set('forecast');
  else if (has('budgets?|left to spend|left|remaining|afford|safe to spend|can i (?:still )?spend|(?:over|under|within|exceed(?:ed)?|cross(?:ed)?) (?:my |the )?(?:budget|limit)|limit|bach[ae]|baki|baaki|bacha hai|बचा|बचे|बाकी|बजट')) { set('budget'); take(whole('budgets?|left to spend|left|remaining|afford|safe|limit|bach[ae]|baki|baaki|over|exceed(?:ed)?|cross(?:ed)?|within|बचा|बचे|बाकी|बजट')); }
  else if (top && /last|latest|recent/.test(top[0])) set('latest');
  else if (has('when (?:did|was|were|do|have)|last time|most recent(?:ly)?|latest|when|kab|कब|pichhli baar|पिछली बार|(?:my|the) last (?!\ue000)') && !has('how much|kitna')) { set('latest'); take(whole('last|recent(?:ly)?|latest')); }
  else {
    const versus = q.against !== null || has('why|क्यों|kyun|than|vs|versus|compare[d]?|comparison|difference|more or less|less or more|increase[d]?|decrease[d]?|gone up|went up|gone down|went down|higher or lower|(?:which|what) (?:is|was|cost|costs) (?:higher|more|bigger|lower|less|cheaper)|change[d]?|se zyada|se kam|zyada ya kam|ज्यादा या कम') || (has('more|less|zyada|jyada') && !has('most|sabse'));
    const by = GROUP.find(([form]) => has(form))?.[1] ?? null;
    if (has('percent(?:age)?|share|fraction|proportion|how much of my|kitna hissa')) { set('share'); take(whole('percent(?:age)?|share|fraction|proportion')); }
    else if (by) { q.by = by; q.lowest = has('cheapest|lowest|least|sabse kam'); said.add('by'); set('group'); }
    else if (versus || has('(?:than|as) usual|usual')) { set('compare'); q.usual = q.against === null && has('usual|normal|average'); }
    else if (has('how many|how often|number of|count|kitni baar|kitne baar|कितनी बार')) set('count');
    else if (has(`${often}|per (?:day|week|month)|a (?:day|week|month)|(?:every|each) (?:day|week|month)|daily|weekly|monthly|roz|har (?:din|roz|haft[ea]|mahin[ea])|रोज|रोज़|हर (?:दिन|महीने|हफ्ते)`)) set('average');
    else if (has('biggest|largest|highest|most expensive|costliest|priciest|max|maximum|sabse (?:bad[ai]|mehng[ai]|zyada|jyada)|top|सबसे (?:बड़ा|बड़ी|महंगा|महंगी|ज्यादा)')) set('largest');
    else if (has('smallest|cheapest|lowest|least expensive|minimum|sabse (?:chhot[ai]|sast[ai]|kam)|सबसे (?:छोटा|सस्ता|कम)')) set('smallest');
    else if (has('how much|total|totals|sum|kitn[aei]|kharch[ae]?|कितना|कितने|कितनी|खर्च|cost|spent|spend|spending|paid')) set('sum');
    else if (has('show|list|find|which|what|dikhao|दिखाओ')) set('list');
  }
  if (q.measure === 'average') q.per = has('per day|a day|(?:every|each) day|daily|roz|har (?:din|roz)|रोज|रोज़|हर दिन') ? 'day' : has('per week|a week|(?:every|each) week|weekly|har haft[ea]|हर हफ्ते') ? 'week' : has('per month|a month|(?:every|each) month|monthly|har mahin[ea]|हर महीने|spend|spending|spent|pay') ? 'month' : 'expense';
  // Words that only say how to answer mustn't be looked for in notes.
  for (const [form] of GROUP) take(whole(form));
  text = text.replace(new RegExp(whole(`${often}|biggest|largest|highest|most expensive|costliest|priciest|smallest|cheapest|lowest|least expensive|least|maximum|minimum|max|min|top|often|count|daily|weekly|monthly|difference|comparison|higher|lower|increased?|decreased?|changed?|less|more|up|down|breakdown|summary|forecast|predict(?:ed|ion)?|projected|projection|track|likely|expect(?:ed)?|rate|end|finish|last|previous|recent|recently|latest|cross|roz|har|bada|badi|mehnga|mehngi|chhota|sasta|hoga|रोज|हर|bigger|expensive|why|kyun|over|under|budget|limit|usual|normal|percent`).source, 'gu'), ' ').replace(/\s+/g, ' ').trim();

  // ---- what it is about ----
  const names: { form: RegExp; id: string; full: boolean }[] = categories.flatMap((c) => {
    const n = plain(c.name);
    const bits = n.split(/ and | or /).filter((b) => b.length > 2 && b !== n);
    return [{ form: whole(`(?:${n})s?`), id: c.id, full: true }, ...(ALIAS[c.id] ? [{ form: whole(ALIAS[c.id]!), id: c.id, full: true }] : []), ...bits.map((b) => ({ form: whole(`(?:${b})s?`), id: c.id, full: false }))];
  });
  const vocabulary = new Set(expenses.flatMap((e) => spelt(e.note).split(' ')));
  const known = (w: string) => vocabulary.has(w) || vocabulary.has(`${w}s`) || (w.endsWith('s') && vocabulary.has(w.slice(0, -1))) || SAME.some((s) => s.includes(w) && s.some((x) => vocabulary.has(x)));
  // An "electricity bill" is about electricity and a "food bill" about food, not every bill.
  text = text.replace(/([\p{L}\p{M}]+) bills?(?![\p{L}\p{M}])/gu, (all, w: string) => (!FILLER.has(w) && (known(w) || names.some((n) => new RegExp(`^${n.form.source}$`, 'u').test(w))) ? w : all));
  const cut = /(?:^| )(?:excluding|except(?: for)?|without|apart from|other than|besides|not counting|not including|ignoring|minus|leaving out|chhod ?kar|ke alawa|के अलावा)(?: |$)/.exec(text);
  let [about, not] = cut ? (/alawa|अलावा|chhod/.test(cut[0]) ? [text.slice(cut.index + cut[0].length), text.slice(0, cut.index)] : [text.slice(0, cut.index), text.slice(cut.index + cut[0].length)]) : [text, ''];
  const pull = (t: string): [string, string[]] => { const ids: string[] = []; for (const { form, id } of names) for (let m; (m = form.exec(t)); ) { if (!ids.includes(id)) ids.push(id); t = `${t.slice(0, m.index)} \ue001 ${t.slice(m.index + m[0].length)}`; } return [t, ids]; };
  [about, q.categories] = pull(about);
  [not, q.without.categories] = pull(not);
  // "Electricity bill" is about electricity, not every bill.
  const beside = [...about.matchAll(/([\p{L}\p{M}\p{N}]+) \ue001/gu)].map((m) => m[1]!);
  const either = / (?:and|or|aur|ya|और|या|,|&|\+|vs|versus|than|to|with|against) /.test(` ${about} `);

  const unknown: string[] = [];
  let guess: Understood['guess'];
  const phrases = (t: string, named: boolean) => {
    const out: string[] = [];
    for (const piece of t.split(/ (?:and|or|aur|ya|और|या|,|&|\+) |[\ue000\ue001]/)) {
      const w = piece.trim().split(' ').filter(Boolean);
      let run: string[] = [], object = named;
      const close = () => { if (run.length) { const phrase = run.join(' '); if (run.every(known) || object) out.push(phrase); else { const heard = run.filter(known); if (heard.length) out.push(heard.join(' ')); unknown.push(...run.filter((x) => !known(x))); } } run = []; };
      w.forEach((x, i) => {
        const bare = x.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
        if (!bare) return;
        if (FILLER.has(bare) && !(run.length && known(bare) && !PREP.has(bare) && !POST.has(bare) && expenses.some((e) => mentions(e.note, [...run, bare].join(' '))))) { if (POST.has(bare) && run.length) object = true; close(); object = named || PREP.has(bare); void i; return; }
        run.push(bare);
      });
      close();
    }
    return out;
  };
  q.words = phrases(about, false);
  if (q.words.length && q.categories.length === 1 && beside.some((w) => q.words.some((x) => x.split(' ').includes(w)))) q.categories = [];
  q.both = q.words.length > 0 && q.categories.length > 0 && !either;
  q.without.words = phrases(not, true);
  // A phrase no note contains may be two separate words, or a slip of the finger.
  q.words = q.words.flatMap((w) => {
    if (expenses.some((e) => mentions(e.note, w))) return [w];
    const parts = w.split(' ');
    const good = parts.filter((x) => known(x));
    if (parts.length > 1 && good.length) { unknown.push(...parts.filter((x) => !known(x))); return good; }
    const close = w.length > 3 ? [...vocabulary, ...names.map((n) => n.id)].find((v) => v.length > 3 && v[0] === w[0] && nearly(v, w)) : undefined;
    if (close) guess = { word: w, instead: close };
    return [w];
  });
  if (q.categories.length || q.words.length) said.add('categories');
  if (q.without.categories.length || q.without.words.length) said.add('without');
  if (!guess && unknown.length) { const w = unknown.find((x) => x.length > 3); const close = w && [...vocabulary].find((v) => v.length > 3 && v[0] === w[0] && nearly(v, w)); if (close) guess = { word: w, instead: close }; }
  // "What is…" on its own isn't about spending.
  const only = said.size === 1 && q.measure === 'list' && !whole('expenses?|payments?|transactions?|spen[dt]|spending|bought|buy|paid|pay').test(asked);
  if (!said.size || only) return guess ? { slip: guess } : null;
  if (!said.has('measure') && !said.has('period') && !said.has('categories') && !said.has('method') && !said.has('min') && !said.has('max')) return null;
  return { query: q, said, unknown, guess };
}

/** "And last month?" keeps everything from the question before, except what it changes. */
function follow(u: Understood, before: Query): Query {
  const { query: q, said } = u;
  const new_ = (k: keyof Query) => said.has(k);
  const subject = new_('categories');
  return {
    ...before,
    ...(new_('measure') && { measure: q.measure, by: q.by, per: q.per, lowest: q.lowest, usual: q.usual, top: q.top, against: q.against }),
    ...(new_('period') && (before.measure === 'compare' && !new_('measure') ? { against: q.period } : { period: q.period, against: q.against })),
    ...(subject && { categories: q.categories, words: q.words, both: q.both }),
    ...(new_('without') && { without: q.without }), ...(new_('method') && { method: q.method }), ...(new_('min') && { min: q.min }), ...(new_('max') && { max: q.max }),
  };
}

const no = (title: string, detail?: string, next = EXAMPLES): Answer => ({ ok: false, title, ...(detail && { detail }), read: [], next });

export function ask(question: string, facts: Facts, before?: Query): Answer {
  const held = askHoldings(question, facts);
  if (held) return held;
  const u = understand(question.replace(/^\s*(?:(?:and|what about|how about|aur|और)(?=\s)\s*)+/i, '') || question, facts);
  const lost = no('I couldn’t work out that question', 'I can add up, count, compare and list what you’ve recorded. Try one of these.');
  if (!u) return lost;
  if ('cannot' in u) return no(`SahiSpend doesn’t know about ${u.cannot}`, /balance/.test(u.cannot) ? 'Add your bank, cash and cards under Accounts, and it can.' : 'It answers from what you spend and what your accounts hold, so it can’t answer that.');
  if ('slip' in u) return no(`I couldn’t find “${u.slip.word}”`, `Did you mean ${upper(u.slip.instead)}?`, [`How much on ${upper(u.slip.instead)}?`, `How much on ${upper(u.slip.instead)} in all time?`]);
  // "How many times?" leans on the question before it. "How much did I spend?" stands alone.
  const lean = !u.said.has('measure') || /^(?:and|what about|how about|aur|और)(?= )/i.test(question.trim())
    || (!u.said.has('categories') && !['group', 'budget', 'forecast', 'bills'].includes(u.query.measure) && !whole('my|spen[dt]|spending|expenses?|money|paid|pay|kharch[ae]?|खर्च|खर्चा').test(clean(question)));
  // On its own, "Zomato?" means "how much on Zomato". After another question it changes the subject.
  const a = answer(before && lean ? follow(u, before) : u.query, facts);
  const notes = [u.unknown.length ? `I didn’t understand ${list([...new Set(u.unknown)].map((w) => `“${w}”`))}, so the answer leaves ${new Set(u.unknown).size === 1 ? 'it' : 'them'} out.` : '', u.guess && !a.list?.length ? `Did you mean ${upper(u.guess.instead)}?` : '', a.notice ?? ''].filter(Boolean).join(' ');
  if (u.guess && !a.list?.length) a.next = [question.toLowerCase().replace(u.guess.word, upper(u.guess.instead)), ...a.next].map(upper).slice(0, 4);
  return { ...a, ...(notes && { notice: notes }) };
}

export function answer(q: Query, facts: Facts): Answer {
  const { expenses, categories, budgets, bills, today } = facts;
  const name = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Removed category';
  const month = monthOf(today);
  const named = (e: Expense) => q.words.some((w) => mentions(e.note, w));
  const fits = (e: Expense) => (!q.categories.length && !q.words.length || (q.both ? q.categories.includes(e.categoryId) && named(e) : q.categories.includes(e.categoryId) || named(e)))
    && !q.without.categories.includes(e.categoryId) && !q.without.words.some((w) => mentions(e.note, w))
    && (!q.method || e.method === q.method) && (q.min === null || e.amount >= q.min) && (q.max === null || e.amount <= q.max);
  const within = (p: Period) => (e: Expense) => e.date >= p.from && e.date <= p.to;
  const matching = expenses.filter(fits);

  // "on Eating out by card, over ₹500"
  const subjects = q.both ? [`${q.words.map((w) => `“${w}”`).join(' or ')} in ${list(q.categories.map(name), 'or')}`] : [...q.categories.map(name), ...q.words.map((w) => `“${w}”`)];
  const limits = [q.min !== null && q.max !== null ? `between ${formatMoney(q.min)} and ${formatMoney(q.max)}` : q.min !== null ? `over ${formatMoney(q.min - (q.min % 100 === 1 ? 1 : 0))}` : q.max !== null ? `under ${formatMoney(q.max + (q.max % 100 === 99 ? 1 : 0))}` : ''].filter(Boolean);
  const except = [...q.without.categories.map(name), ...q.without.words.map((w) => `“${w}”`)];
  const extra = [q.method ? ` ${PAID[q.method]}` : '', limits.length ? ` in payments ${limits[0]}` : '', except.length ? `, leaving out ${list(except)},` : ''].join('');
  const on = (subjects.length ? ` on ${list(subjects)}` : '') + extra;
  const read = (p?: Period | null, more: string[] = []) => [...(subjects.length ? subjects : ['All spending']), ...(q.method ? [METHODS[q.method]] : []), ...limits.map(upper), ...except.map((x) => `Not ${x}`), ...(p ? [upper(p.label.replace(/^(?:in|on|from) (?=\S)/, ''))] : []), ...more];
  const about = subjects.length ? `on ${list([...q.categories.map(name), ...q.words])} ` : '';
  const alike = (l: Expense[]): Pick<Answer, 'list'> => ({ list: l });
  const nothing = (p: Period): Answer => ({
    ok: true, title: `Nothing recorded${on} ${p.label}`, ...alike([]), read: read(p), query: { ...q, period: p },
    ...(p.unit !== 'all' && matching.length && { detail: `The latest was ${formatMoney(matching[0]!.amount)}${matching[0]!.note ? ` for ${matching[0]!.note}` : ''} on ${shortDay(matching[0]!.date, today)}.` }),
    next: matching.length ? [`How much ${about}in all time?`, `When did I last spend ${about.trim() || 'anything'}?`] : EXAMPLES.slice(0, 3),
  });
  const year = { ...monthPeriod(month, today), from: `${addMonths(month, -11)}-01`, unit: 'range' as const, label: 'in the last 12 months' };
  const period = q.period ?? (q.measure === 'group' && (q.by === 'month' || q.by === 'weekday') ? year : monthPeriod(month, today));
  const inside = matching.filter(within(period));
  const total = sum(inside);
  const largest = (l: Expense[]) => l.reduce((a, b) => (b.amount > a.amount ? b : a));
  const called = (e: Expense) => e.note || name(e.categoryId);
  const more = [`How much more ${about}than last month?`, `Average ${about}per month?`, `Biggest ${about ? `expense ${about}` : 'expense '}${period.label === 'this month' ? 'this month' : ''}`.trim() + '?'];

  switch (q.measure) {
    case 'bills': {
      const all = dueList(bills, expenses, today).filter((b) => (!q.categories.length || q.categories.includes(b.categoryId)) && (!q.words.length || q.words.some((w) => mentions(b.name, w))));
      if (!bills.some((b) => !b.off)) return { ok: true, title: 'You haven’t added any bills yet', detail: 'Add them under Bills, or accept the ones SahiSpend finds.', read: ['Bills'], next: EXAMPLES.slice(0, 3) };
      const until = q.period?.to ?? null;
      const rows = until ? dueBy(all, expenses, today, until).filter((d) => d.due >= q.period!.from || d.due < today) : all.map((b) => ({ bill: b as Bill, due: b.due }));
      const when = q.period ? ` ${q.period.label}` : '';
      if (!rows.length) return { ok: true, title: `No bills due${when || ' that match'}`, read: ['Bills', ...(q.period ? [upper(q.period.label)] : [])], next: ['Which bills are coming up?'] };
      const sorted = rows.sort((a, b) => a.due.localeCompare(b.due));
      const sums = sum(sorted.map((r) => r.bill));
      return {
        ok: true, title: until ? `${plural(sorted.length, 'bill')} due${when}, ${sorted.some((r) => r.bill.varies) ? 'about ' : ''}${formatMoney(sums)}` : `${sorted[0]!.bill.name} is next, ${sorted[0]!.due < today ? 'and was due' : 'due'} ${sorted[0]!.due === today ? 'today' : `on ${shortDay(sorted[0]!.due, today)}`}`,
        rows: sorted.slice(0, 12).map((r) => ({ name: r.bill.name, amount: r.bill.amount, note: `${r.due < today ? 'Was due' : 'Due'} ${shortDay(r.due, today)}, ${showRhythm(r.bill).toLowerCase()}` })),
        read: ['Bills', ...(q.period ? [upper(q.period.label)] : [])], next: ['Will I stay within my budget?', 'How much is left this month?'],
      };
    }
    case 'budget': {
      const id = q.categories[0] ?? null;
      const m = q.period?.unit === 'month' && q.period.from <= today ? monthOf(q.period.from) : month;
      const mp = monthPeriod(m, today);
      const limit = limitFor(budgets, m, id);
      const label = id ? name(id) : 'the month';
      const spent = sum(expenses.filter((e) => monthOf(e.date) === m && (!id || e.categoryId === id)));
      if (!limit) return { ok: true, title: `There’s no budget for ${id ? label : mp.label.replace(/^in /, '')}`, detail: `You’ve spent ${formatMoney(spent)}${id ? ` on ${label}` : ''} ${mp.label}. Set a limit under Budgets to see what’s left.`, read: [id ? `${label} budget` : 'Monthly budget', upper(mp.label.replace(/^in /, ''))], next: EXAMPLES.slice(0, 3) };
      const due = dueBy(bills.filter((b) => !id || b.categoryId === id), expenses, today, `${month}-${daysInMonth(month)}`);
      const p = pace(spent, limit, m, today, m === month ? sum(due.map((d) => d.bill)) : 0)!;
      return {
        ok: true, title: p.left < 0 ? `You’re ${formatMoney(-p.left)} over ${id ? `your ${label} budget` : 'budget'} ${mp.label}` : `${formatMoney(p.left)} left${id ? ` for ${label}` : ''} ${mp.label}`,
        detail: `Spent ${formatMoney(spent)} of ${formatMoney(limit)}.${p.left >= 0 && p.daysLeft ? ` ${p.reserved ? `After ${formatMoney(p.reserved)} for bills still due, that’s` : 'That’s'} ${formatMoney(p.perDay)} a day for ${plural(p.daysLeft, 'day')}, including today.` : ''}`,
        read: [id ? `${label} budget` : 'Monthly budget', upper(mp.label.replace(/^in /, ''))], next: ['Will I stay within my budget?', 'Where did my money go?', 'Which bills are coming up?'],
      };
    }
    case 'forecast': {
      const id = q.categories.length === 1 ? q.categories[0]! : null;
      if (q.words.length || q.categories.length > 1 || (q.period && q.period.unit !== 'month') || (q.period && monthOf(q.period.from) !== month)) return no('I can only look ahead to the end of this month', 'Ask about everything together, or one category.', ['How much will I spend by month end?', 'Will I stay within my budget?']);
      const own = id ? expenses.filter((e) => e.categoryId === id) : expenses;
      const f = forecast(id && expenses.length ? [...own, { ...expenses.at(-1)!, amount: 0 }] : own, bills.filter((b) => !b.off && (!id || b.categoryId === id)), today);
      if (!f) return { ok: true, title: 'It’s too early to say', detail: 'A forecast needs four weeks of your own spending to go on.', read: ['Forecast'], next: EXAMPLES.slice(0, 3) };
      const limit = limitFor(budgets, month, id);
      const [low, high] = [Math.max(f.spent + f.dueTotal, roughly(f.low)), roughly(f.high)];
      const end = `by the end of ${showMonth(month).split(' ')[0]}`;
      const verdict = !limit ? '' : f.spent > limit ? `You’re already ${formatMoney(f.spent - limit)} over your ${formatMoney(limit)} budget.` : low > limit ? `That’s over your ${formatMoney(limit)} budget.` : high <= limit ? `That’s within your ${formatMoney(limit)} budget.` : `Your ${formatMoney(limit)} budget is ${f.likely > limit ? 'likely to be passed' : 'likely to hold, but it’s close'}.`;
      return {
        ok: true, title: `About ${formatMoney(roughly(f.likely))}${id ? ` on ${name(id)}` : ''} ${end}`,
        detail: `Most likely between ${formatMoney(low)} and ${formatMoney(high)}. ${verdict}`.trim(),
        rows: [{ name: 'Spent so far', amount: f.spent }, ...(f.due.length ? [{ name: plural(f.due.length, 'bill') + ' still due', amount: f.dueTotal, note: list(f.due.slice(0, 3).map((d) => d.bill.name)) + (f.due.length > 3 ? ' and more' : '') }] : []), { name: 'Everyday spending to come', amount: roughly(f.everyday), note: `An estimate from your last ${f.basis} days` }],
        read: [id ? name(id) : 'All spending', 'Forecast', showMonth(month)], next: ['How much is left this month?', 'Which bills are coming up?', 'Where did my money go?'],
      };
    }
    case 'latest': {
      const l = q.period ? inside : matching;
      if (!l.length) return nothing(q.period ?? ALL);
      const e = l[0]!, n = daysBetween(e.date, today);
      const ago = n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
      if ((q.top ?? 1) > 1) return { ok: true, title: `Your last ${Math.min(q.top!, l.length)} expenses${on}`, detail: `${formatMoney(sum(l.slice(0, q.top!)))} in all.`, ...alike(l.slice(0, q.top!)), read: read(q.period), query: q, next: more };
      return { ok: true, title: `${n < 2 ? upper(ago) : `${showDay(e.date, { weekday: 'long', day: 'numeric', month: 'long', ...(e.date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) })}, ${ago}`}`, detail: `${formatMoney(e.amount)} for ${called(e)}, ${PAID[e.method]}.${l.length > 1 ? ` The time before was ${shortDay(l[1]!.date, today)}.` : ''}`, ...alike(l), read: read(q.period, ['Most recent']), query: q, next: [`How many times ${about}this month?`, `How much ${about}this month?`] };
    }
    case 'compare': {
      if (q.categories.length + q.words.length > 1 && !q.both && !q.against && !q.usual) return grouped(inside, period, 'subject');
      if (q.usual) {
        const first = expenses.at(-1)?.date ?? today;
        const months = lastFullMonths(today, 3).filter((m) => `${m}-01` >= first);
        if (!months.length) return { ok: true, title: 'There’s no usual to compare with yet', detail: 'That needs at least one full month of expenses.', read: read(monthPeriod(month, today)), next: EXAMPLES.slice(0, 3) };
        const upTo = today.slice(8), here = matching.filter(within(monthPeriod(month, today)));
        const then = Math.round(sum(matching.filter((e) => months.includes(monthOf(e.date)) && e.date.slice(8) <= upTo)) / months.length), n = sum(here);
        const gap = Math.abs(n - then);
        return { ok: true, title: gap * 20 <= then ? `About the same as usual${on}, ${formatMoney(n)}` : `${formatMoney(gap)} ${n > then ? 'more' : 'less'} than usual${on}`, detail: `${formatMoney(n)} so far this month. By day ${Number(upTo)} it’s usually ${formatMoney(then)}, going by your last ${plural(months.length, 'full month')}.`, ...alike(here), read: read(monthPeriod(month, today), ['Against your usual, same days']), query: q, next: ['Where did my money go?', 'Will I stay within my budget?'] };
      }
      const now = q.against && q.period && q.period.from < q.against.from ? q.against : period;
      const then = q.against ? (now === q.against ? q.period! : q.against) : q.period && q.period.from > monthPeriod(month, today).from ? previous(period, today) : q.period && q.period.to < today ? null : previous(period, today);
      // "More than last month" names only the earlier one, so it's about now.
      const [a, b] = then ? [now, then] : [q.period!.unit === 'month' ? monthPeriod(month, today) : q.period!.unit === 'year' ? takePeriods('this year', today).periods[0]! : q.period!.unit === 'week' ? takePeriods('this week', today).periods[0]! : monthPeriod(month, today), q.period!];
      const fair = sameStretch(a, b, today);
      const [la, lb] = [matching.filter(within(a)), matching.filter(within(fair ?? b))];
      const [ta, tb] = [sum(la), sum(lb)];
      if (!la.length && !lb.length) return nothing(a);
      const began = expenses.at(-1)!.date;
      if (began > b.to) return { ok: true, title: `There’s nothing ${b.label} to compare with`, detail: `Your expenses start on ${shortDay(began, today)}. You spent ${formatMoney(ta)}${on} ${a.label}${fair ? ' so far' : ''}.`, ...alike(la), read: read(a), query: { ...q, measure: 'sum', period: a, against: null }, next: EXAMPLES.slice(2) };
      const gap = Math.abs(ta - tb);
      const place = fair ? `than at this point ${b.label}` : `than ${b.label.replace(/^(?:in|on|from) /, (x) => (x === 'in ' ? 'in ' : ''))}`;
      const cats = q.categories.length || q.words.length ? [] : [...new Set([...la, ...lb].map((e) => e.categoryId))].map((id) => ({ id, d: sum(la.filter((e) => e.categoryId === id)) - sum(lb.filter((e) => e.categoryId === id)) })).filter((c) => c.d !== 0 && Math.sign(c.d) === Math.sign(ta - tb)).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 3);
      return {
        ok: true, title: gap === 0 ? `Exactly the same${on}, ${formatMoney(ta)}` : `${formatMoney(gap)} ${ta > tb ? 'more' : 'less'}${on} ${place}`,
        detail: `${formatMoney(ta)} ${a.label}${fair ? ' so far' : ''}, ${formatMoney(tb)} ${fair ? `by the same day ${b.label}` : b.label}.${fair ? ` All of ${b.label.replace(/^in /, '')} was ${formatMoney(sum(matching.filter(within(b))))}.` : ''}`,
        ...(cats.length && { rows: cats.map((c) => ({ name: name(c.id), amount: Math.abs(c.d), note: c.d > 0 ? 'more' : 'less' })) }), ...alike(la), read: [...read(a), `Against ${b.label.replace(/^in /, '')}${fair ? ', same days' : ''}`], query: { ...q, period: a, against: b }, ...(began > b.from && b.unit !== 'day' && { notice: `Your expenses start on ${shortDay(began, today)}, so ${b.label.replace(/^in /, '')} isn’t complete.` }), next: ['Where did my money go?', `Average ${about}per month?`, 'Will I stay within my budget?'],
      };
    }
    case 'average': {
      if (q.per === 'expense') return inside.length ? { ok: true, title: `${formatMoney(Math.round(total / inside.length))} for each expense${on}, on average`, detail: `${formatMoney(total)} across ${plural(inside.length, 'expense')} ${period.label}.`, ...alike(inside), read: read(period, ['Average']), query: { ...q, period }, next: more } : nothing(period);
      const first = expenses.at(-1)?.date ?? today;
      const unit = q.per ?? 'month';
      if (unit === 'month' && (!q.period || q.period.unit === 'all' || q.period.unit === 'year')) {
        // Only whole months: the current one, and the one you started in, would pull it down.
        const months = lastFullMonths(today, q.period ? 60 : 6).filter((m) => `${m}-01` >= first && (!q.period || (`${m}-01` >= q.period.from && `${m}-01` <= q.period.to)));
        if (months.length) {
          const l = matching.filter((e) => months.includes(monthOf(e.date)));
          const t = sum(l);
          return { ok: true, title: `${formatMoney(Math.round(t / months.length))} a month${on}, on average`, detail: `${formatMoney(t)} over ${plural(months.length, 'full month')}, ${months.length > 1 ? `${showMonth(months[0]!)} to ${showMonth(months.at(-1)!)}` : showMonth(months[0]!)}.`, rows: months.slice(-6).map((m) => ({ name: showMonth(m), amount: sum(l.filter((e) => monthOf(e.date) === m)) })), ...alike(l), read: read(null, ['Average a month', plural(months.length, 'full month')]), query: q, next: [`How much ${about}this month?`, `How much more ${about}than last month?`] };
        }
      }
      const from = period.from > first ? period.from : first, to = period.to < today ? period.to : today;
      const days = Math.max(1, daysBetween(from, to) + 1);
      if (!inside.length) return nothing(period);
      const size = unit === 'day' ? 1 : unit === 'week' ? 7 : 365.25 / 12;
      if (days < size) return { ok: true, title: `There isn’t a full ${unit} to average yet`, detail: `${formatMoney(total)}${on} ${period.label} so far.`, ...alike(inside), read: read(period), query: { ...q, period }, next: more };
      return { ok: true, title: `${formatMoney(Math.round((total * size) / days))} a ${unit}${on}, on average`, detail: `${formatMoney(total)} over ${plural(days, 'day')} ${period.label}.`, ...alike(inside), read: read(period, [`Average a ${unit}`]), query: { ...q, period }, next: more };
    }
    case 'share': {
      const all = expenses.filter(within(period));
      if (!subjects.length || !all.length) return grouped(inside, period, 'category');
      const pct = (total / sum(all)) * 100;
      return { ok: true, title: `${pct > 0 && pct < 1 ? 'Under 1' : Math.round(pct)}% of your spending ${period.label}`, detail: `${formatMoney(total)}${on}, out of ${formatMoney(sum(all))}.`, ...alike(inside), read: read(period, ['Share of spending']), query: { ...q, period }, next: ['Where did my money go?', ...more.slice(0, 2)] };
    }
    case 'group': return grouped(inside, period, q.by ?? 'category');
    case 'count': {
      if (!inside.length) return nothing(period);
      const days = new Set(inside.map((e) => e.date)).size;
      return { ok: true, title: `${plural(inside.length, 'time')}${on} ${period.label}`, detail: `On ${plural(days, 'different day')}, ${formatMoney(total)} in all.`, ...alike(inside), read: read(period, ['How many']), query: { ...q, period }, next: more };
    }
    case 'largest': case 'smallest': {
      if (!inside.length) return nothing(period);
      const ranked = [...inside].sort((a, b) => (q.measure === 'largest' ? b.amount - a.amount : a.amount - b.amount) || b.date.localeCompare(a.date));
      const e = ranked[0]!, n = q.top ?? 5;
      return { ok: true, title: `${formatMoney(e.amount)} for ${called(e)}`, detail: `${upper(shortDay(e.date, today))}, ${name(e.categoryId)}. The ${q.measure === 'largest' ? 'largest' : 'smallest'} of ${plural(inside.length, 'expense')}${on} ${period.label}.`, ...alike(ranked.slice(0, n)), read: read(period, [upper(q.measure)]), query: { ...q, period }, next: ['Where did my money go?', `How much ${about}this month?`] };
    }
    default: {
      if (q.period && q.period.from > today) return no('That hasn’t happened yet', 'I can only look ahead to the end of this month.', ['How much will I spend by month end?', 'Which bills are coming up?']);
      if (!inside.length) return nothing(period);
      if (q.categories.length + q.words.length > 1 && !q.both) return { ...grouped(inside, period, 'subject'), title: `You spent ${formatMoney(total)}${on} ${period.label}` };
      const top = largest(inside);
      // "Rent" is filed under "Rent and home", which also holds the plumber. Say both.
      return { ok: true, title: q.measure === 'list' ? `${plural(inside.length, 'expense')}${on} ${period.label}, ${formatMoney(total)}` : `You spent ${formatMoney(total)}${on} ${period.label}`, detail: inside.length === 1 ? `One expense: ${called(top)} on ${shortDay(top.date, today)}.` : `${plural(inside.length, 'expense')}. The largest was ${formatMoney(top.amount)} for ${called(top)}.`, ...alike(inside), read: read(period), query: { ...q, period }, next: more };
    }
  }

  function grouped(l: Expense[], p: Period, by: NonNullable<Query['by']> | 'subject'): Answer {
    if (!l.length) return nothing(p);
    const t = sum(l);
    if (by === 'weekday') {
      // A week has five weekdays and two weekend days, so totals wouldn't be fair. Compare a typical day of each.
      const first = expenses.at(-1)!.date, from = p.from > first ? p.from : first, to = p.to < today ? p.to : today;
      const ends = (d: string) => [0, 6].includes(new Date(`${d}T00:00Z`).getUTCDay());
      const days = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
      const n = days.filter(ends).length, m = days.length - n;
      if (!n || !m) return nothing(p);
      const free = l.filter((e) => !bills.some((x) => pays(x, e))); // rent falls where it falls
      const [a, b] = [Math.round(sum(free.filter((e) => ends(e.date))) / n), Math.round(sum(free.filter((e) => !ends(e.date))) / m)];
      return { ok: true, title: a === b ? 'The same on both' : `You spend more ${a > b ? 'at weekends' : 'on weekdays'}${on}`, detail: `For a typical day ${p.label}${free.length < l.length ? ', leaving out bills' : ''}.`, rows: [{ name: 'A weekend day', amount: a, share: a / Math.max(a, b, 1) }, { name: 'A weekday', amount: b, share: b / Math.max(a, b, 1) }], ...alike(l), read: read(p, ['Weekends and weekdays']), query: { ...q, period: p }, next: EXAMPLES.slice(1, 4) };
    }
    let rows: Row[];
    if (by === 'subject') rows = [...q.categories.map((id) => ({ name: name(id), of: l.filter((e) => e.categoryId === id) })), ...q.words.map((w) => ({ name: `“${w}”`, of: l.filter((e) => mentions(e.note, w)) }))].map((g) => ({ name: g.name, amount: sum(g.of), note: plural(g.of.length, 'expense') }));
    else if (by === 'category') rows = [...byCategory(l)].map(([id, n]) => ({ name: name(id), amount: n }));
    else if (by === 'method') rows = [...Map.groupBy(l, (e) => e.method)].map(([m, g]) => ({ name: METHODS[m], amount: sum(g), note: plural(g.length, 'expense') }));
    else if (by === 'name') rows = [...Map.groupBy(l.filter((e) => e.note), (e) => plain(e.note))].map(([, g]) => ({ name: g[0]!.note, amount: sum(g), note: plural(g.length, 'time') }));
    else rows = [...Map.groupBy(l, (e) => (by === 'month' ? monthOf(e.date) : by === 'week' ? addDays(e.date, -((new Date(`${e.date}T00:00Z`).getUTCDay() + 6) % 7)) : e.date))].map(([k, g]) => ({ name: by === 'month' ? showMonth(k) : by === 'week' ? `Week of ${shortDay(k, today)}` : shortDay(k, today), amount: sum(g) }));
    // The month under way is too short to be anyone's cheapest.
    if (q.lowest && by === 'month' && rows.length > 1) rows = rows.filter((r) => r.name !== showMonth(month));
    rows = rows.sort((a, b) => (q.lowest ? a.amount! - b.amount! : b.amount! - a.amount!)).map((r) => ({ ...r, share: r.amount! / t }));
    if (!rows.length) return { ok: true, title: 'None of those expenses have a note', ...alike(l), read: read(p), next: EXAMPLES };
    const lead = rows[0]!;
    const pct = Math.round((lead.amount! / t) * 100);
    return {
      ok: true, title: by === 'subject' ? rows.length > 2 ? `${lead.name} cost the most, ${formatMoney(lead.amount!)}` : `${lead.name} cost more, by ${formatMoney(lead.amount! - (rows[1]?.amount ?? 0))}` : `${by === 'day' || by === 'week' || by === 'month' ? lead.name : `${q.lowest ? 'Least on' : 'Mostly'} ${lead.name}`}, ${formatMoney(lead.amount!)}`,
      detail: `${by === 'subject' ? '' : `${pct}% of the `}${formatMoney(t)} ${by === 'subject' ? 'in all' : 'you spent'}${by === 'subject' ? '' : on} ${p.label}.`, rows: rows.slice(0, q.top ?? 8), ...alike(l),
      read: read(p, by === 'subject' ? [] : [`By ${by === 'name' ? 'name' : by}`]), query: { ...q, period: p }, next: ['What was my biggest expense?', 'How much more than last month?', 'Average per month?'],
    };
  }
}
