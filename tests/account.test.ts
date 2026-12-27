import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { readConfig } from '../server/config.ts';
import { browser, person, serve } from './kit.ts';

let s: Awaited<ReturnType<typeof serve>>;
before(async () => { s = await serve(); });
after(() => s.stop());
const join = async (n: string) => { const b = browser(s.url); const r = await b.post('/auth/signup', person(n)); assert.equal(r.status, 201, JSON.stringify(r.body)); return { b, ...r.body, setCookie: r.setCookie }; };

test('signing up starts a session that page scripts can’t read', async () => {
  const a = await join('anna1');
  assert.match(a.setCookie, /HttpOnly; SameSite=Strict/);
  assert.match(a.recoveryCode, /^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
  assert.equal((await a.b.get('/auth/me')).body.user.email, 'anna1@example.com');
});
test('nothing usable for signing in is stored', async () => {
  const a = await join('store1');
  const all = JSON.stringify([await s.db.users.find().toArray(), await s.db.sessions.find().toArray()]);
  for (const secret of ['correct horse 9', a.recoveryCode, a.b.cookie.split('=')[1]!]) assert.ok(!all.includes(secret));
});
test('three sign-ups at once make one account', async () => {
  const got = await Promise.all([1, 2, 3].map(() => browser(s.url).post('/auth/signup', person('race1'))));
  assert.deepEqual(got.map((g) => g.status).sort(), [201, 409, 409]);
  const { _id } = (await s.db.users.findOne({ email: 'race1@example.com' }))!;
  assert.equal(await s.db.items.countDocuments({ user: _id }), 12);
});
test('bad details get a clear answer', async () => {
  const b = browser(s.url);
  for (const bad of [{ email: 'nope' }, { password: 'short' }, { name: ' ' }, { email: { $ne: 1 } }, { password: 'zebra99-word', email: 'zebra99@example.com' }, { admin: true }]) assert.equal((await b.post('/auth/signup', { ...person('bad1'), ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await b.post('/auth/login', { email: { $gt: '' }, password: { $gt: '' } })).status, 400);
  assert.equal((await b.post('/auth/login', '{broken')).status, 400);
});
test('guessing a password is stopped after ten tries, even with the right one', async () => {
  await join('guess1');
  const b = browser(s.url);
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push((await b.post('/auth/login', { email: 'guess1@example.com', password: `wrong${i}` })).status);
  assert.deepEqual(tries, [...Array(10).fill(401), 429, 429]);
  assert.equal((await b.post('/auth/login', person('guess1'))).status, 400, 'unknown field refused');
  assert.equal((await b.post('/auth/login', { email: 'guess1@example.com', password: 'correct horse 9' })).status, 429);
});
test('unknown and known emails look the same', async () => {
  await join('known1');
  const time = async (email: string) => { const t = performance.now(); const r = await browser(s.url).post('/auth/login', { email, password: 'wrong wrong' }); return { ms: performance.now() - t, body: r.body }; };
  const [a, b] = [await time('known1@example.com'), await time('unknown1@example.com')];
  assert.deepEqual(a.body, b.body);
  assert.ok(b.ms > a.ms / 3, `known ${a.ms}ms, unknown ${b.ms}ms`);
});
test('other websites can’t act for a signed-in person', async () => {
  const a = await join('csrf1');
  assert.equal((await a.b.post('/auth/logout', {}, { 'x-sahispend': '' })).status, 403);
  assert.equal((await a.b.get('/auth/me')).status, 200);
});
test('a stolen or invented cookie doesn’t work', async () => {
  const b = browser(s.url);
  for (const c of ['', 'sahispend=', 'sahispend=abc', 'sahispend=undefined']) { b.cookie = c; assert.equal((await b.post('/sync', { user: 'x', since: 0, ops: [] })).status, 401); }
  const a = await join('gone1');
  const copy = a.b.cookie;
  await a.b.post('/auth/logout');
  b.cookie = copy;
  assert.equal((await b.get('/auth/me')).status, 401, 'a copied cookie stops working at sign-out');
});
test('a recovery code works once and signs every device out', async () => {
  const a = await join('lost1');
  const b = browser(s.url);
  assert.equal((await b.post('/auth/recover', { email: 'lost1@example.com', code: 'AAAAA-AAAAA-AAAAA-AAAAA', password: 'a new password' })).status, 401);
  const typed = ` ${a.recoveryCode.toLowerCase().replaceAll('-', ' ')} `;
  const r = await b.post('/auth/recover', { email: 'lost1@example.com', code: typed, password: 'a new password' });
  assert.equal(r.status, 200);
  assert.notEqual(r.body.recoveryCode, a.recoveryCode);
  assert.equal((await a.b.get('/auth/me')).status, 401);
  assert.equal((await b.post('/auth/recover', { email: 'lost1@example.com', code: a.recoveryCode, password: 'another password' })).status, 401);
});
test('changing the password signs out other devices only', async () => {
  const a = await join('change1');
  const other = browser(s.url, 'Mozilla/5.0 (iPhone) Safari/600');
  await other.post('/auth/login', { email: 'change1@example.com', password: 'correct horse 9' });
  const { devices } = (await a.b.get('/auth/devices')).body;
  assert.deepEqual(devices.map((d: any) => d.device).sort(), ['Chrome on Android', 'Safari on iPhone']);
  assert.equal((await a.b.post('/auth/password', { current: 'not it at all', password: 'a new password' })).status, 403);
  assert.equal((await a.b.post('/auth/password', { current: 'correct horse 9', password: 'a new password' })).status, 200);
  assert.equal((await other.get('/auth/me')).status, 401);
  assert.equal((await a.b.get('/auth/me')).status, 200);
});
test('one person can’t sign out another’s device', async () => {
  const [a, b] = [await join('dev1'), await join('dev2')];
  const id = (await a.b.get('/auth/devices')).body.devices[0].id;
  await b.b.del(`/auth/devices/${id}`);
  assert.equal((await a.b.get('/auth/me')).status, 200);
  await a.b.del(`/auth/devices/${id}`);
  assert.equal((await a.b.get('/auth/me')).status, 401);
});
test('deleting an account removes everything', async () => {
  const a = await join('bye1');
  assert.equal((await a.b.post('/auth/delete', { password: 'wrong' })).status, 403);
  assert.equal((await a.b.post('/auth/delete', { password: 'correct horse 9' })).status, 200);
  const counts = await Promise.all([s.db.users.countDocuments({ _id: a.user.id }), s.db.items.countDocuments({ user: a.user.id }), s.db.sessions.countDocuments({ user: a.user.id })]);
  assert.deepEqual(counts, [0, 0, 0]);
});
test('accounts from the first version can sign in and are upgraded', async () => {
  await s.db.users.insertOne({ _id: 'old', name: 'Old', email: 'old1@example.com', password: await bcrypt.hash('eight888', 4), recovery: null, rev: 0, createdAt: new Date() });
  const login = () => browser(s.url).post('/auth/login', { email: 'old1@example.com', password: 'eight888' });
  assert.equal((await login()).status, 200);
  assert.match((await s.db.users.findOne({ _id: 'old' }))!.password, /^scrypt\$/);
  assert.equal((await login()).status, 200);
});
test('sign-ups can be closed, and production needs a database', () => {
  assert.equal(readConfig({ SIGNUPS: '0' }).signups, false);
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /MONGODB_URI/);
});
