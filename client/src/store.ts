import Dexie, { type Table } from 'dexie';
import type { Item, Op, Stored, SyncReply } from '../../shared/items.ts';

/** A change made on this device that the server hasn't accepted yet. One per item. */
export interface Pending extends Op {
  id: string;
  at: number;
  state: 'waiting' | 'conflict' | 'refused';
  /** The other device's version, when both changed the same thing */
  theirs?: Stored;
  reason?: string;
}

/** Everything one account keeps on this device. Each account has its own database. */
export class Store extends Dexie {
  items!: Table<Stored, string>;
  outbox!: Table<Pending, string>;
  meta!: Table<{ key: string; value: number }, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ items: 'id, kind, [kind+date]', outbox: 'id, state', meta: 'key' });
  }
}

/** Items on screen also carry this device's bookkeeping. Only the item itself is ever sent. */
const bare = ({ rev: _rev, deleted: _deleted, ...item }: Item & Partial<Stored>) => item as Item;

/** Saves a change here at once and queues it for the server. Works the same with or without a connection. */
export async function change(store: Store, items: Item[], deleted = false): Promise<void> {
  await store.transaction('rw', store.items, store.outbox, async () => {
    for (const item of items.map(bare)) {
      const [now, pending] = await Promise.all([store.items.get(item.id), store.outbox.get(item.id)]);
      await store.items.put({ ...item, rev: now?.rev ?? 0, deleted });
      await store.outbox.put({
        id: item.id, op: crypto.randomUUID(), item, deleted, at: pending?.at ?? Date.now(),
        // Keep pointing at the version the first unsent change was made from.
        base: pending ? pending.base : (now?.rev ?? 0),
        state: pending?.state === 'conflict' ? 'conflict' : 'waiting', ...(pending?.theirs && { theirs: pending.theirs }),
      });
    }
  });
}

export async function resolve(store: Store, id: string, keep: 'mine' | 'theirs'): Promise<void> {
  await store.transaction('rw', store.items, store.outbox, async () => {
    const p = await store.outbox.get(id);
    if (!p?.theirs) return;
    if (keep === 'theirs') {
      await store.items.put(p.theirs);
      await store.outbox.delete(id);
    } else {
      const { theirs, ...rest } = p;
      await store.items.update(id, { rev: theirs.rev });
      await store.outbox.put({ ...rest, base: theirs.rev, op: crypto.randomUUID(), state: 'waiting' });
    }
  });
}

/** Drops a change the server refused, and fetches the last good version if there was one. */
export async function discard(store: Store, id: string): Promise<void> {
  await store.transaction('rw', store.items, store.outbox, store.meta, async () => {
    const now = await store.items.get(id);
    await store.outbox.delete(id);
    if (now?.rev) await store.meta.put({ key: 'cursor', value: now.rev - 1 });
    else await store.items.delete(id);
  });
}

export type Post = (body: { since: number; ops: Op[] }) => Promise<SyncReply>;

/** Sends what is waiting and collects what is new, until both sides match. */
export async function syncStore(store: Store, post: Post): Promise<void> {
  for (;;) {
    const sent = (await store.outbox.where('state').equals('waiting').sortBy('at')).slice(0, 100);
    const since = (await store.meta.get('cursor'))?.value ?? 0;
    const reply = await post({ since, ops: sent.map(({ op, base, deleted, item }) => ({ op, base, deleted, item })) });
    const ops = new Map(sent.map((p) => [p.id, p.op]));

    await store.transaction('rw', store.items, store.outbox, store.meta, async () => {
      for (const r of reply.results) {
        const p = await store.outbox.get(r.id);
        if (!p) continue;
        if (r.status === 'ok') {
          await store.items.update(r.id, { rev: r.rev });
          // If it was edited again while this was on its way, the newer edit stays queued.
          if (p.op === ops.get(r.id)) await store.outbox.delete(r.id);
          else await store.outbox.put({ ...p, base: r.rev });
        } else if (r.status === 'conflict') await store.outbox.put({ ...p, state: 'conflict', theirs: r.theirs });
        else await store.outbox.put({ ...p, state: 'refused', reason: r.reason });
      }
      for (const item of reply.items) {
        const p = await store.outbox.get(item.id);
        if (!p) await store.items.put(item);
        else if (p.state === 'conflict' && item.rev > (p.theirs?.rev ?? 0)) await store.outbox.put({ ...p, theirs: item });
      }
      await store.meta.put({ key: 'cursor', value: reply.cursor });
    });
    const waiting = await store.outbox.where('state').equals('waiting').count();
    if (!reply.more && !waiting) return;
  }
}
