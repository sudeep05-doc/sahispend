import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { STARTER_CATEGORIES, type Op } from '../shared/items.ts';
import { checkPassword, createGuard, createSessions, hashPassword, newRecoveryCode, publicUser, recoveryHash } from './auth.ts';
import type { Config } from './config.ts';
import type { Db, UserDoc } from './db.ts';
import { Problem } from './problem.ts';
import { changeBody, confirmBody, loginBody, recoverBody, signupBody, syncBody } from './schema.ts';
import { itemKey, sync } from './sync.ts';

export function createApp(db: Db, config: Config, options: { limits?: boolean; dist?: string } = {}) {
  const app = express();
  const sessions = createSessions(db, config);
  const guard = createGuard();
  app.set('trust proxy', config.production ? 1 : false);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'script-src': ["'self'", "'wasm-unsafe-eval'"], 'img-src': ["'self'", 'data:', 'blob:'], 'style-src': ["'self'", "'unsafe-inline'"], 'upgrade-insecure-requests': config.production ? [] : null } } }));

  const limit = (count: number, minutes: number) =>
    options.limits === false ? (_: Request, __: Response, next: NextFunction) => next()
      : rateLimit({ windowMs: minutes * 60_000, limit: count, standardHeaders: 'draft-8', legacyHeaders: false, message: { code: 'slow_down', error: 'Too many requests. Please wait a few minutes.' } });

  const api = express.Router();
  app.use('/api', api);
  const waking = () => new Problem(503, 'waking', 'The server can’t reach its database right now. Your changes are safe on this device.');
  api.use(limit(300, 1), (req, res, next) => {
    res.set('cache-control', 'no-store');
    if (!db.ready) throw waking();
    // Other websites can't add this header without permission, which this server never gives.
    if (req.method !== 'GET' && req.headers['x-sahispend'] !== '1') throw new Problem(403, 'not_app', 'This request didn’t come from the app.');
    next();
  });
  const small = express.json({ limit: '10kb' });

  api.get('/health', async (_req, res) => {
    await db.client.db('admin').command({ ping: 1 });
    res.json({ ok: true });
  });

  // ---- account -----------------------------------------------------------
  const me = async (req: Request, res: Response) => {
    const session = await sessions.read(req, res);
    const user = await db.users.findOne({ _id: session.user });
    if (!user) throw new Problem(401, 'signed_out', 'Please sign in again.');
    return { session, user };
  };
  const confirm = async (user: UserDoc, password: string) => {
    guard.check(user.email);
    if (await checkPassword(password, user.password)) return guard.clear(user.email);
    guard.miss(user.email);
    throw new Problem(403, 'wrong', 'That password isn’t right.');
  };
  const entry = limit(30, 15);

  api.post('/auth/signup', entry, small, async (req, res) => {
    if (!config.signups) throw new Problem(403, 'closed', 'New accounts are turned off here.');
    const { name, email, password } = signupBody.parse(req.body);
    const handle = email.split('@')[0]!;
    if (handle.length >= 4 && password.toLowerCase().includes(handle)) throw new Problem(400, 'weak', 'Choose a password that doesn’t contain your email name.');
    const code = newRecoveryCode();
    const user: UserDoc = { _id: randomUUID(), name, email, password: await hashPassword(password), recovery: recoveryHash(code), rev: STARTER_CATEGORIES.length, createdAt: new Date() };
    try {
      await db.client.withSession((s) => s.withTransaction(async () => {
        await db.users.insertOne(user, { session: s });
        await db.items.insertMany(STARTER_CATEGORIES.map((c, i) => ({ _id: itemKey(user._id, c.id), user: user._id, rev: i + 1, deleted: false, op: randomUUID(), item: { kind: 'category' as const, ...c } })), { session: s });
      }));
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw new Problem(409, 'exists', 'There’s already an account with that email. Try signing in.');
      throw e;
    }
    await sessions.start(req, res, user._id);
    res.status(201).json({ user: publicUser(user), recoveryCode: code });
  });

  api.post('/auth/login', entry, small, async (req, res) => {
    const { email, password } = loginBody.parse(req.body);
    guard.check(email);
    const user = await db.users.findOne({ email });
    if (!(await checkPassword(password, user?.password)) || !user) {
      guard.miss(email);
      throw new Problem(401, 'wrong', 'That email and password don’t match.');
    }
    guard.clear(email);
    // Accounts from the first version move to the stronger password storage as they sign in.
    if (!user.password.startsWith('scrypt$')) await db.users.updateOne({ _id: user._id, password: user.password }, { $set: { password: await hashPassword(password) } });
    await sessions.start(req, res, user._id);
    res.json({ user: publicUser(user) });
  });

  api.post('/auth/recover', entry, small, async (req, res) => {
    const { email, code, password } = recoverBody.parse(req.body);
    guard.check(`recover:${email}`);
    const next = newRecoveryCode();
    const hash = await hashPassword(password);
    // The code is part of the search, so it can only ever be used once.
    const user = await db.users.findOneAndUpdate({ email, recovery: recoveryHash(code) }, { $set: { password: hash, recovery: recoveryHash(next) } }, { returnDocument: 'after' });
    if (!user) {
      guard.miss(`recover:${email}`);
      throw new Problem(401, 'wrong', 'That email and recovery code don’t match.');
    }
    guard.clear(email);
    await db.sessions.deleteMany({ user: user._id });
    await sessions.start(req, res, user._id);
    res.json({ user: publicUser(user), recoveryCode: next });
  });

  api.post('/auth/logout', async (req, res) => {
    await sessions.end(req, res);
    res.json({ ok: true });
  });
  api.get('/auth/me', async (req, res) => {
    res.json({ user: publicUser((await me(req, res)).user) });
  });
  api.post('/auth/password', small, async (req, res) => {
    const { session, user } = await me(req, res);
    const { current, password } = changeBody.parse(req.body);
    await confirm(user, current);
    await db.users.updateOne({ _id: user._id }, { $set: { password: await hashPassword(password) } });
    await db.sessions.deleteMany({ user: user._id, _id: { $ne: session._id } });
    res.json({ ok: true });
  });
  api.post('/auth/recovery-code', small, async (req, res) => {
    const { user } = await me(req, res);
    await confirm(user, confirmBody.parse(req.body).password);
    const code = newRecoveryCode();
    await db.users.updateOne({ _id: user._id }, { $set: { recovery: recoveryHash(code) } });
    res.json({ recoveryCode: code });
  });
  api.get('/auth/devices', async (req, res) => {
    const { session, user } = await me(req, res);
    const list = await db.sessions.find({ user: user._id, expiresAt: { $gt: new Date() } }).sort({ seenAt: -1 }).toArray();
    res.json({ devices: list.map((s) => ({ id: s.id, device: s.device, seenAt: s.seenAt, current: s._id === session._id })) });
  });
  api.delete('/auth/devices/:id', async (req, res) => {
    const { user } = await me(req, res);
    await db.sessions.deleteOne({ user: user._id, id: String(req.params.id) });
    res.json({ ok: true });
  });
  api.post('/auth/delete', small, async (req, res) => {
    const { user } = await me(req, res);
    await confirm(user, confirmBody.parse(req.body).password);
    await db.client.withSession((s) => s.withTransaction(async () => {
      await db.users.deleteOne({ _id: user._id }, { session: s });
      await db.items.deleteMany({ user: user._id }, { session: s });
      await db.sessions.deleteMany({ user: user._id }, { session: s });
    }));
    await sessions.end(req, res);
    res.json({ ok: true });
  });

  // ---- data --------------------------------------------------------------
  api.post('/sync', express.json({ limit: '400kb' }), async (req, res) => {
    const session = await sessions.read(req, res);
    const { user, since, ops } = syncBody.parse(req.body);
    // Another tab may have signed in as someone else: never mix two accounts' data.
    if (user !== session.user) throw new Problem(401, 'signed_out', 'Please sign in again.');
    res.json(await sync(db, session.user, since, ops as unknown as Op[]));
  });

  api.use(() => { throw new Problem(404, 'not_found', 'Not found.'); });

  const dist = resolve(options.dist ?? 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, {
      index: false,
      setHeaders: (res, path) => res.setHeader('cache-control', /[\\/](?:assets|ocr)[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    }));
    app.use((_req, res) => res.set('cache-control', 'no-cache').sendFile(resolve(dist, 'index.html')));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const e = /^Mongo(ServerSelection|Network|NotConnected|TopologyClosed|PoolCleared)/.test(err.name) ? waking() : err;
    if (e instanceof Problem) return void res.status(e.status).json({ code: e.code, error: e.message });
    if (e instanceof z.ZodError) return void res.status(400).json({ code: 'invalid', error: e.issues[0]?.message ?? 'Check the details.', field: e.issues[0]?.path[0] });
    if (e.type === 'entity.parse.failed' || e.type === 'entity.too.large') return void res.status(e.status).json({ code: 'invalid', error: 'That request couldn’t be read.' });
    console.error(e);
    res.status(500).json({ code: 'server', error: 'Something went wrong on our side. Please try again.' });
  });
  return app;
}
