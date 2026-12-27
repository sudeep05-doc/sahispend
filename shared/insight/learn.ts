import type { Category, Expense } from '../items.ts';
import { hindiCategory, longWords, plain, wordCategory } from '../capture/words.ts';

// Learns how one person files things, from their own expenses, on their own device.
// Nothing is trained anywhere else and there is nothing to download.

export interface Guess {
  /** The category to fill in. Null when it's better to ask */
  id: string | null;
  /** When asking, the likeliest answers */
  maybe: string[];
}
const NONE: Guess = { id: null, maybe: [] };

/** One letter added, dropped, changed or swapped: "swigy" is Swiggy */
export function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

interface Seen { id: string; amount: number }
/**
 * `expenses` are newest first unless `order` says when each was last taught. An old expense
 * whose category was corrected a minute ago is the newest lesson, whatever its date.
 */
export function learner(categories: Category[], expenses: Expense[], order?: (e: Expense) => number): (note: string, amount?: number | null) => Guess {
  const alive = new Set(categories.map((c) => c.id));
  const lessons = order ? expenses.map((e) => [order(e), e] as const).sort((a, b) => b[0] - a[0]).map(([, e]) => e) : expenses;
  const history = new Map<string, Seen[]>();
  for (const e of lessons) {
    const key = plain(e.note);
    if (!key || !alive.has(e.categoryId)) continue;
    const list = history.get(key);
    if (!list) history.set(key, [{ id: e.categoryId, amount: e.amount }]);
    else if (list.length < 40) list.push({ id: e.categoryId, amount: e.amount });
  }

  /** What this exact name was filed under. The latest lesson wins, unless the amount says it's a different kind of payment. */
  const recall = (seen: Seen[], amount?: number | null): Guess => {
    const votes = new Map<string, number>();
    seen.forEach((s, i) => {
      const apart = amount ? Math.max(0, Math.abs(Math.log(amount / s.amount)) - Math.log(4)) : 0;
      votes.set(s.id, (votes.get(s.id) ?? 0) + 0.5 ** i * Math.exp(-1.5 * apart));
    });
    const ranked = [...votes].sort((a, b) => b[1] - a[1]);
    // Filed back and forth lately: there is no pattern to follow, so ask.
    const recent = seen.slice(0, 6);
    const flips = recent.filter((s, i) => i > 0 && s.id !== recent[i - 1]!.id).length;
    if (flips > 2 && ranked[0]![1] < 4 * (ranked[1]?.[1] ?? 0)) return { id: null, maybe: ranked.slice(0, 2).map(([id]) => id) };
    return { id: ranked[0]![0], maybe: [] };
  };

  // Words learned from names already filed. Each different name counts once, however often it was paid.
  const words = new Map<string, Map<string, number>>();
  const names: { words: Set<string>; id: string }[] = [];
  for (const [key, seen] of history) {
    const { id } = recall(seen);
    if (!id) continue;
    const list = new Set(key.split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w)));
    if (list.size) names.push({ words: list, id });
    for (const w of list) { const m = words.get(w) ?? new Map<string, number>(); m.set(id, (m.get(id) ?? 0) + 1); words.set(w, m); }
  }
  const byStart = Map.groupBy([...words.keys()].filter((w) => w.length > 4), (w) => w[0]!);
  const own = categories.map((c) => [plain(c.name), c.id] as const);
  const memo = new Map<string, Guess>();

  const reason = (key: string, note: string): Guess => {
    for (const [name, id] of own) if (key === name || (name.length > 3 && ` ${key} `.includes(` ${name} `))) return { id, maybe: [] };
    const score = new Map<string, number>();
    const add = (id: string, n: number) => score.set(id, (score.get(id) ?? 0) + n);
    const said = key.replace('swiggy instamart', 'instamart').split(' '); // one brand, two kinds of shop
    const heard = new Set<string>();
    said.forEach((w, i) => {
      const known = words.has(w) ? w : w.length > 4 ? byStart.get(w[0]!)?.find((k) => nearly(k, w)) : undefined;
      // The last telling word usually names the thing: "phone bill" is a bill, "train book" a book.
      const place = 1 + (0.35 * (i + 1)) / said.length;
      const seed = wordCategory(known ?? w) ?? (!known && w.length > 4 ? wordCategory(longWords(w[0]!).find((k) => nearly(k, w)) ?? '') : undefined);
      if (seed && alive.has(seed)) add(seed, 0.9 * place);
      if (known) {
        heard.add(known);
        const m = words.get(known)!;
        const all = [...m.values()].reduce((a, b) => a + b, 0);
        // A word from one name says little ("Sharma"); the same word filed one way again and again says a lot.
        for (const [id, n] of m) add(id, place * (n / all) ** 2 * (n === 1 ? 0.55 : Math.min(2.4, 0.8 * n)));
      }
    });
    // A new name that contains a whole old one: "Decathlon Indiranagar" after "Decathlon".
    for (const n of names) if ([...n.words].every((w) => heard.has(w))) add(n.id, 0.7 * Math.min(2, n.words.size));
    const hindi = hindiCategory(note);
    if (hindi && alive.has(hindi)) add(hindi, 1);
    const ranked = [...score].sort((a, b) => b[1] - a[1]);
    if (!ranked.length) return NONE;
    const [top, next] = [ranked[0]!, ranked[1]?.[1] ?? 0];
    if (top[1] >= 0.9 && top[1] >= 1.12 * next) return { id: top[0], maybe: [] };
    return { id: null, maybe: ranked.slice(0, 2).map(([id]) => id) };
  };

  return (note, amount) => {
    const key = plain(note);
    if (!key) return NONE;
    const seen = history.get(key);
    if (seen) return recall(seen, amount);
    const g = memo.get(key) ?? reason(key, note);
    memo.set(key, g);
    return g;
  };
}

/** Other expenses with this name that are filed elsewhere, to offer moving them along with a correction */
export const sameName = (expenses: Expense[], fixed: Expense): Expense[] => {
  const key = plain(fixed.note);
  return key ? expenses.filter((e) => e.id !== fixed.id && e.categoryId !== fixed.categoryId && plain(e.note) === key) : [];
};
