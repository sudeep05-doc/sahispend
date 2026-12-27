// Real devices (the app's own offline store) against the real server and a real MongoDB.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { change, discard, resolve, Store, syncStore, type Post } from '../client/src/store.ts';
import type { Expense, Item } from '../shared/items.ts';
import { browser, person, serve } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
before(async () => { s = await serve(); });
after(() => s.stop());
let n = 0;
const spend = (over: Partial<Expense> = {}): Expense => ({ kind: 'expense', id: crypto.randomUUID(), amount: 4000, date: '2026-12-20', categoryId: 'food', note: 'Chai', method: 'upi', at: 1, ...over });

/** One account on several devices. */
async function account(devices: number) {
  const p = person(`sync${++n}`);
  const first = browser(s.url);
  const { user } = (await first.post('/auth/signup', p)).body;
  return Promise.all(Array.from({ length: devices }, async (_, i) => {
    const b = i ? browser(s.url) : first;
    if (i) await b.post('/auth/login', { email: p.email, password: p.password });
    const store = new Store(`${user.id}-${i}`);
    const post: Post = async (body) => { const r = await b.post('/sync', { user: user.id, ...body }); if (r.status !== 200) throw new Error(`${r.status} ${r.body?.error}`); return r.body; };
    const live = async () => (await store.items.toArray()).filter((x) => x.kind === 'expense' && !x.deleted) as (Expense & { rev: number })[];
    return { user: user.id as string, b, store, post, live, sync: (p2: Post = post) => syncStore(store, p2), save: (...i2: Item[]) => change(store, i2), remove: (...i2: Item[]) => change(store, i2, true), pending: () => store.outbox.toArray() };
  }));
}

test('an expense added offline appears on the other device after syncing', async () => {
  const [phone, laptop] = await account(2) as any;
  await phone.save(spend());
  assert.equal((await phone.live()).length, 1, 'visible at once, before any connection');
  await phone.sync(); await laptop.sync();
  assert.equal((await laptop.live())[0].note, 'Chai');
  assert.equal((await phone.pending()).length, 0);
});
test('a lost reply doesn’t create a duplicate', async () => {
  const [phone] = await account(1) as any;
  const e = spend();
  await phone.save(e);
  await assert.rejects(phone.sync(async (body: any) => { await phone.post(body); throw new Error('connection lost'); }));
  assert.equal((await phone.pending()).length, 1);
  await phone.sync();
  assert.equal((await phone.live()).length, 1);
  assert.equal(await s.db.items.countDocuments({ user: phone.user, 'item.kind': 'expense' }), 1);
  assert.equal((await phone.pending()).length, 0);
});
test('editing while a sync is on its way keeps the newer edit', async () => {
  const [phone] = await account(1) as any;
  const e = spend();
  await phone.save(e);
  let edited = false;
  await phone.sync(async (body: any) => { const r = await phone.post(body); if (!edited) { edited = true; await phone.save({ ...e, amount: 9900 }); } return r; });
  assert.equal((await phone.live())[0].amount, 9900);
  assert.equal((await s.db.items.findOne({ 'item.id': e.id }))!.item['amount' as never], 9900);
});
test('when two devices change the same expense, nobody’s version is lost', async () => {
  for (const keep of ['mine', 'theirs'] as const) {
    const [phone, laptop] = await account(2) as any;
    const e = spend();
    await phone.save(e); await phone.sync(); await laptop.sync();
    await phone.save({ ...e, amount: 5000 });
    await laptop.save({ ...e, amount: 7000 });
    await phone.sync(); await laptop.sync();
    const [p] = await laptop.pending();
    assert.equal(p.state, 'conflict');
    assert.deepEqual([(await laptop.live())[0].amount, p.theirs.amount], [7000, 5000]);
    await resolve(laptop.store, e.id, keep);
    await laptop.sync(); await phone.sync();
    const want = keep === 'mine' ? 7000 : 5000;
    assert.deepEqual([(await phone.live())[0].amount, (await laptop.live())[0].amount, (await laptop.pending()).length], [want, want, 0]);
  }
});
test('the same edit on both devices is not a conflict', async () => {
  const [phone, laptop] = await account(2) as any;
  const e = spend();
  await phone.save(e); await phone.sync(); await laptop.sync();
  await phone.save({ ...e, amount: 5000 }); await laptop.save({ ...e, amount: 5000 });
  await phone.sync(); await laptop.sync();
  assert.equal((await laptop.pending()).length, 0);
});
test('an edit against a deletion asks instead of losing either', async () => {
  const [phone, laptop] = await account(2) as any;
  const e = spend();
  await phone.save(e); await phone.sync(); await laptop.sync();
  await phone.remove(e); await phone.sync();
  await laptop.save({ ...e, amount: 7000 }); await laptop.sync();
  assert.equal((await laptop.pending())[0].theirs.deleted, true);
  await resolve(laptop.store, e.id, 'mine');
  await laptop.sync(); await phone.sync();
  assert.equal((await phone.live())[0].amount, 7000);
});
test('undoing a delete works before and after it has synced', async () => {
  const [phone, laptop] = await account(2) as any;
  const e = spend();
  await phone.save(e); await phone.sync();
  await phone.remove(e); await phone.save(e); await phone.sync();
  await phone.remove(e); await phone.sync(); await phone.save(e); await phone.sync(); await laptop.sync();
  assert.equal((await laptop.live()).length, 1);
  assert.equal((await phone.pending()).length, 0);
});
test('ten devices syncing at once all end up with the same data', async () => {
  const devices = await account(10) as any[];
  await Promise.all(devices.map(async (d, i) => { for (let k = 0; k < 12; k++) { await d.save(spend({ amount: 100 * i + k + 1 })); if (k % 3 === 0) await d.sync(); } await d.sync(); }));
  await Promise.all(devices.map((d) => d.sync()));
  const all = await Promise.all(devices.map(async (d) => (await d.live()).map((e: Expense) => `${e.id}${e.amount}`).sort().join()));
  assert.equal((await devices[0].live()).length, 120);
  assert.equal(new Set(all).size, 1, 'every device matches');
});
test('two years of expenses load on a new device in several pages', async () => {
  const [phone, laptop] = await account(2) as any;
  await phone.save(...Array.from({ length: 2500 }, (_, i) => spend({ amount: i + 1 })));
  await phone.sync();
  let calls = 0;
  await laptop.sync(async (b: any) => { calls++; return laptop.post(b); });
  assert.equal((await laptop.live()).length, 2500);
  assert.equal(calls, 3);
  await laptop.sync(async (b: any) => { const r = await laptop.post(b); assert.equal(r.items.length, 0, 'afterwards only changes travel'); return r; });
});
test('the server refuses impossible data and the rest still syncs', async () => {
  const [phone] = await account(1) as any;
  const bad = [{ amount: 0.5 }, { amount: -100 }, { amount: 0 }, { amount: 1e300 }, { date: '9999-01-01' }, { date: '2027-02-30' }, { note: 'x'.repeat(301) }, { method: 'gold' }, { extra: 1 }].map((o) => spend(o as never));
  const good = spend();
  await phone.save(...bad, good); await phone.sync();
  const left = await phone.pending();
  assert.equal(left.length, bad.length);
  assert.ok(left.every((p: any) => p.state === 'refused' && p.reason));
  assert.equal(await s.db.items.countDocuments({ user: phone.user, 'item.kind': 'expense' }), 1);
  await discard(phone.store, bad[0]!.id);
  assert.equal((await phone.pending()).length, bad.length - 1);
});
test('items taken straight from the screen sync, including after undo', async () => {
  const [phone] = await account(1) as any;
  await phone.save(spend());
  const [shown] = await phone.live();
  assert.ok('rev' in shown, 'screen items carry bookkeeping');
  await phone.remove(shown); await phone.save(shown); await phone.sync();
  assert.deepEqual([(await phone.pending()).length, (await s.db.items.countDocuments({ user: phone.user, 'item.kind': 'expense', deleted: false }))], [0, 1]);
});
test('discarding a refused edit brings the last good version back', async () => {
  const [phone] = await account(1) as any;
  const e = spend();
  await phone.save(e); await phone.sync();
  await phone.save({ ...e, amount: 0.5 }); await phone.sync();
  await discard(phone.store, e.id); await phone.sync();
  assert.equal((await phone.live())[0].amount, 4000);
});
test('accounts can’t see or touch each other’s items', async () => {
  const [a] = await account(1) as any;
  const [b] = await account(1) as any;
  const e = spend({ note: 'private' });
  await a.save(e); await a.sync();
  const rev = (await a.live())[0].rev;
  const r = await b.b.post('/sync', { user: b.user, since: 0, ops: [{ op: crypto.randomUUID(), base: rev, deleted: true, item: e }] });
  assert.ok(!JSON.stringify(r.body.items.filter((i: any) => !i.deleted)).includes('private'));
  await a.sync();
  assert.equal((await a.live()).length, 1);
  assert.equal((await s.db.items.findOne({ user: a.user, 'item.id': e.id }))!.deleted, false);
});
test('oversized or malformed requests are refused', async () => {
  const [a] = await account(1) as any;
  for (const body of [{ since: -1, ops: [] }, { since: 0 }, { since: 0, ops: Array(201).fill({ op: crypto.randomUUID(), base: 0, deleted: false, item: spend() }) }, { since: { $gt: 0 }, ops: [] }]) assert.equal((await a.b.post('/sync', { user: a.user, ...body })).status, 400);
});
test('one account’s changes can’t upload into another account open in the same browser', async () => {
  const [a] = await account(1) as any;
  const [b] = await account(1) as any;
  const r = await b.b.post('/sync', { user: a.user, since: 0, ops: [{ op: crypto.randomUUID(), base: 0, deleted: false, item: spend() }] });
  assert.equal(r.status, 401);
  assert.equal(await s.db.items.countDocuments({ user: b.user, 'item.kind': 'expense' }), 0);
});
test('bills reach every device, and one that breaks the rules is refused', async () => {
  const [phone, laptop] = await account(2) as any;
  const bill = { kind: 'bill', id: 'bill:rent', name: 'Rent', amount: 1200000, varies: false, unit: 'month', every: 1, start: '2026-12-01', categoryId: 'home', method: 'bank', off: false };
  await phone.save(bill); await phone.sync(); await laptop.sync();
  const { rev: _r, ...got } = (await laptop.store.items.get('bill:rent'));
  assert.equal(got.name, 'Rent'); assert.equal(got.unit, 'month');
  for (const over of [{ every: 0 }, { every: 1.5 }, { unit: 'year' }, { amount: -1 }, { start: '2026-02-30' }, { name: '' }, { extra: 1 }]) {
    const r = await phone.b.post('/sync', { user: phone.user, since: 0, ops: [{ op: crypto.randomUUID(), base: 0, deleted: false, item: { ...bill, id: 'bill:bad', ...over } }] });
    assert.ok(r.status === 400 || r.body.results[0].status !== 'ok', JSON.stringify(over));
  }
});
