import { MongoClient, type Collection } from 'mongodb';
import type { Item } from '../shared/items.ts';

export interface UserDoc {
  _id: string;
  name: string;
  email: string;
  password: string;
  recovery: string | null;
  /** Counts every change to this account's items, so devices can ask "what's new since…" */
  rev: number;
  createdAt: Date;
}
export interface SessionDoc { _id: string; id: string; user: string; device: string; createdAt: Date; seenAt: Date; expiresAt: Date }
export type ItemDoc = { _id: string; user: string; rev: number; deleted: boolean; op: string; item: Item };

export interface Db {
  ready: boolean;
  client: MongoClient;
  users: Collection<UserDoc>;
  sessions: Collection<SessionDoc>;
  items: Collection<ItemDoc>;
}

/** Connects and prepares the indexes. Fails if the database can't be reached. */
export async function connectDb(uri: string, name: string, waitMs = 8000): Promise<Db> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: waitMs, maxPoolSize: 10, ignoreUndefined: true });
  try {
    await client.connect();
    const d = client.db(name);
    const db: Db = { ready: true, client, users: d.collection('users'), sessions: d.collection('sessions'), items: d.collection('items') };
    await Promise.all([
      db.users.createIndex({ email: 1 }, { unique: true }),
      db.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.sessions.createIndex({ user: 1 }),
      db.items.createIndex({ user: 1, rev: 1 }, { unique: true }),
    ]);
    return db;
  } catch (e) {
    await client.close().catch(() => {});
    throw e;
  }
}

/**
 * Returns at once and connects in the background, trying again until it works. A client
 * whose first connection fails never recovers, so every try starts a new one. Later
 * interruptions are handled by the driver.
 */
export function openDb(uri: string, name: string, retryMs = 10_000, waitMs = 8000): Db {
  const db = { ready: false } as Db;
  const attempt = () => connectDb(uri, name, waitMs).then((live) => void Object.assign(db, live), (e) => {
    console.error('Database not reachable, trying again:', e.message);
    setTimeout(attempt, retryMs).unref();
  });
  void attempt();
  return db;
}
