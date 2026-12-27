import { createHash, randomUUID } from 'node:crypto';
import type { Db as MongoDb } from 'mongodb';
import { STARTER_CATEGORIES, type Category, type Expense, type Item } from '../shared/items.ts';
import type { Db } from './db.ts';
import { itemSchema } from './schema.ts';
import { itemKey } from './sync.ts';

const WORDS: Record<string, string> = { food: 'food', dining: 'food', restaurant: 'food', grocery: 'groceries', transportation: 'transport', travel: 'travel', rent: 'home', housing: 'home', utilities: 'bills', bills: 'bills', recharge: 'bills', entertainment: 'fun', medical: 'health', healthcare: 'health', education: 'learning', gifts: 'family', others: 'other', misc: 'other' };

/** Old free-text names become one of the starter categories where the match is certain, or a category of their own. */
export function matchCategory(text: string): Category {
  const name = text.trim().replace(/\s+/g, ' ').slice(0, 40) || 'Other';
  const key = name.toLowerCase();
  const known = STARTER_CATEGORIES.find((c) => c.id === key || c.name.toLowerCase() === key || c.id === WORDS[key]);
  return known ? { kind: 'category', ...known } : { kind: 'category', id: `old-${createHash('sha256').update(key).digest('hex').slice(0, 16)}`, name, icon: '🏷️' };
}

export interface ImportReport { email: string; result: 'ready' | 'imported' | 'already here'; expenses: number; paise: number; skipped: { id: string; reason: string }[] }

/** Copies accounts from the first version. Only reads the old database, and changes nothing without `write`. */
export async function importOld(old: MongoDb, db: Db, write: boolean): Promise<ImportReport[]> {
  const reports: ImportReport[] = [];
  for await (const u of old.collection('users').find()) {
    const email = String(u.email).toLowerCase();
    const report: ImportReport = { email, result: write ? 'imported' : 'ready', expenses: 0, paise: 0, skipped: [] };
    reports.push(report);
    if (await db.users.findOne({ email })) { report.result = 'already here'; continue; }

    const categories = new Map<string, Category>(STARTER_CATEGORIES.map((c) => [c.id, { kind: 'category', ...c }]));
    const expenses: Item[] = [];
    for await (const e of old.collection('expenses').find({ user: u._id }).sort({ date: 1, _id: 1 })) {
      const category = matchCategory(String(e.category ?? ''));
      const date = e.date instanceof Date && !Number.isNaN(+e.date) ? e.date.toISOString().slice(0, 10) : String(e.date);
      const item: Expense = { kind: 'expense', id: String(e._id), amount: Math.round(Number(e.amount) * 100), date, categoryId: category.id, note: String(e.description ?? ''), method: 'other', at: +(e.createdAt ?? 0) };
      const ok = itemSchema.safeParse(item);
      if (!ok.success) { report.skipped.push({ id: item.id, reason: ok.error.issues[0]!.message }); continue; }
      categories.set(category.id, category);
      expenses.push(item);
      report.expenses++;
      report.paise += item.amount;
    }
    if (!write) continue;
    const user = randomUUID();
    const items = [...categories.values(), ...expenses];
    await db.client.withSession((s) => s.withTransaction(async () => {
      await db.users.insertOne({ _id: user, name: String(u.name).slice(0, 60), email, password: String(u.password), recovery: null, rev: items.length, createdAt: u.createdAt ?? new Date() }, { session: s });
      await db.items.insertMany(items.map((item, i) => ({ _id: itemKey(user, item.id), user, rev: i + 1, deleted: false, op: randomUUID(), item })), { session: s });
    }));
  }
  return reports;
}
