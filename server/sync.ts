import { isDeepStrictEqual } from 'node:util';
import type { ClientSession } from 'mongodb';
import type { Item, Op, OpResult, Stored, SyncReply } from '../shared/items.ts';
import type { Db, ItemDoc } from './db.ts';
import { Problem } from './problem.ts';
import { itemSchema } from './schema.ts';

const PAGE = 1000;
const MAX_ITEMS = 50_000;
export const itemKey = (user: string, id: string) => `${user}:${id}`;
const show = (d: ItemDoc): Stored => ({ ...d.item, rev: d.rev, deleted: d.deleted });

/**
 * Applies changes from a device. Everything happens in one transaction that also
 * raises the account's counter, so counters become visible in order and no other
 * device can skip past a change that is still being saved.
 */
async function apply(db: Db, user: string, ops: Op[], session: ClientSession): Promise<OpResult[]> {
  const owner = await db.users.findOneAndUpdate({ _id: user }, { $inc: { rev: ops.length } }, { session, returnDocument: 'before' });
  if (!owner) throw new Problem(401, 'signed_out', 'Please sign in again.');
  let rev = owner.rev;
  const found = await db.items.find({ _id: { $in: ops.map((o) => itemKey(user, o.item.id)) } }, { session }).toArray();
  const current = new Map(found.map((d) => [d.item.id, d]));
  const results: OpResult[] = [];
  const changed = new Map<string, ItemDoc>();

  for (const { op, base, deleted, item: raw } of ops) {
    const checked = itemSchema.safeParse(raw);
    if (!checked.success) {
      results.push({ id: raw.id, status: 'refused', reason: checked.error.issues[0]!.message });
      continue;
    }
    const item = checked.data as Item;
    const now = current.get(item.id);
    const same = now && (now.op === op || (now.deleted === deleted && (deleted || isDeepStrictEqual(now.item, item))));
    if (same) {
      results.push({ id: item.id, status: 'ok', rev: now.rev });
    } else if (now && (now.rev !== base || now.item.kind !== item.kind)) {
      // Someone else changed it first. Neither version is thrown away: the person chooses.
      results.push({ id: item.id, status: 'conflict', theirs: show(now) });
    } else {
      const doc: ItemDoc = { _id: itemKey(user, item.id), user, rev: ++rev, deleted, op, item };
      current.set(item.id, doc);
      changed.set(item.id, doc);
      results.push({ id: item.id, status: 'ok', rev });
    }
  }
  if (changed.size) {
    if (changed.size > found.length && (await db.items.countDocuments({ user }, { session, limit: MAX_ITEMS })) >= MAX_ITEMS) {
      throw new Problem(413, 'full', 'This account has reached its limit of 50,000 entries.');
    }
    await db.items.bulkWrite([...changed.values()].map((doc) => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } })), { session });
  }
  return results;
}

export async function sync(db: Db, user: string, since: number, ops: Op[]): Promise<SyncReply> {
  const results = ops.length ? await db.client.withSession((s) => s.withTransaction(() => apply(db, user, ops, s))) : [];
  const docs = await db.items.find({ user, rev: { $gt: since } }).sort({ rev: 1 }).limit(PAGE + 1).toArray();
  const page = docs.slice(0, PAGE);
  return { results, items: page.map(show), cursor: page.at(-1)?.rev ?? since, more: docs.length > PAGE };
}
