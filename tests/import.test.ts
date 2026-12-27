import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import { cell } from '../client/src/files.ts';
import { importOld, matchCategory } from '../server/import.ts';
import { browser, serve } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
before(async () => { s = await serve({}, true); });
after(() => s.stop());

test('old accounts move across exactly, and nothing is dropped silently', async () => {
  const old = s.db.client.db('old');
  const user = new ObjectId();
  await old.collection('users').insertOne({ _id: user, name: 'Old Friend', email: 'friend@example.com', password: await bcrypt.hash('eight888', 4), createdAt: new Date() });
  const e = (amount: number, date: string, category: string, description?: string) => ({ user, amount, date: new Date(date), category, description, createdAt: new Date() });
  await old.collection('expenses').insertMany([e(0.1, '2025-03-01', 'Food'), e(0.2, '2025-03-01', 'food', 'Tea'), e(1.005, '2025-03-02', 'Pet care'), e(19.99, '2025-03-03', 'Transport'), e(1e300, '2025-03-04', 'Food'), e(5, '9999-01-01', 'Food')]);

  const [dry] = await importOld(old, s.db, false);
  assert.deepEqual([dry!.result, dry!.expenses, dry!.skipped.length], ['ready', 4, 2]);
  assert.equal(await s.db.users.countDocuments(), 0, 'a dry run changes nothing');
  const [done] = await importOld(old, s.db, true);
  assert.deepEqual([done!.result, done!.expenses, done!.paise], ['imported', 4, 10 + 20 + 100 + 1999]);
  assert.equal((await importOld(old, s.db, true))[0]!.result, 'already here');
  assert.equal(await old.collection('expenses').countDocuments(), 6, 'the old data is untouched');

  const b = browser(s.url);
  const login = await b.post('/auth/login', { email: 'friend@example.com', password: 'eight888' });
  assert.equal(login.status, 200, 'the old password still works');
  const { items } = (await b.post('/sync', { user: login.body.user.id, since: 0, ops: [] })).body;
  const found = items.filter((i: any) => i.kind === 'expense');
  assert.equal(found.length, 4);
  assert.ok(items.some((i: any) => i.kind === 'category' && i.name === 'Pet care'));
  assert.deepEqual([found[0].date, found[0].method], ['2025-03-01', 'other']);
});
test('only certain matches reuse a category', () => {
  assert.deepEqual(['Food', ' RENT ', 'Entertainment', 'Food stall'].map((c) => matchCategory(c).name), ['Eating out', 'Rent and home', 'Fun', 'Food stall']);
});
test('one address can’t keep hammering sign-in', async () => {
  const b = browser(s.url);
  const codes = await Promise.all(Array.from({ length: 40 }, (_, i) => b.post('/auth/login', { email: `x${i}@example.com`, password: 'nope nope' }).then((r) => r.status)));
  assert.ok(codes.filter((c) => c === 429).length >= 9, codes.join());
});
test('a note can’t run as a spreadsheet formula', () => {
  assert.deepEqual([cell('=SUM(A1)'), cell('-5'), cell('a,b'), cell('plain')], ["'=SUM(A1)", "'-5", '"a,b"', 'plain']);
});
