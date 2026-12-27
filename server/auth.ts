import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { Me } from '../shared/items.ts';
import type { Config } from './config.ts';
import type { Db, SessionDoc, UserDoc } from './db.ts';
import { Problem } from './problem.ts';

const DAY = 86_400_000;
const SESSION_DAYS = 60;
export const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const equal = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// ---- passwords -----------------------------------------------------------
// scrypt with OWASP's settings for small servers: 16 MB per attempt.
const derive = (password: string, salt: string) =>
  new Promise<string>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 14, r: 8, p: 5, maxmem: 64 * 2 ** 20 }, (e, key) => (e ? no(e) : ok(key.toString('base64url')))));
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('base64url');
  return `scrypt$${salt}$${await derive(password, salt)}`;
}
const decoy = hashPassword(randomBytes(16).toString('hex'));
/** Takes as long for an unknown email as for a known one, so timing gives nothing away. */
export async function checkPassword(password: string, stored: string | undefined): Promise<boolean> {
  if (stored?.startsWith('$2')) return bcrypt.compare(password, stored); // accounts from the first version
  const [, salt, key] = (stored ?? (await decoy)).split('$');
  return equal(await derive(password, salt!), key!) && Boolean(stored);
}

// ---- recovery codes ------------------------------------------------------
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 100 random bits in groups people can write down, without 0/O or 1/I. */
export function newRecoveryCode(): string {
  const code = [...randomBytes(20)].map((b) => LETTERS[b % 32]).join('');
  return code.match(/.{5}/g)!.join('-');
}
export const recoveryHash = (code: string) => sha(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));

// ---- sessions ------------------------------------------------------------
export const publicUser = (u: UserDoc): Me => ({ id: u._id, name: u.name, email: u.email });

function deviceName(agent = ''): string {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /SamsungBrowser/.test(agent) ? 'Samsung Internet' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'A browser';
  const system = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android' : /Mac OS X/.test(agent) ? 'Mac' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

export function createSessions(db: Db, config: Config) {
  const name = config.production ? '__Host-sahispend' : 'sahispend';
  const options = { httpOnly: true, secure: config.production, sameSite: 'strict' as const, path: '/' };
  const tokenOf = (req: Request) => req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';

  return {
    async start(req: Request, res: Response, user: string) {
      const token = randomBytes(32).toString('base64url');
      const now = new Date();
      const old = tokenOf(req);
      if (old) await db.sessions.deleteOne({ _id: sha(old) });
      // Only a fingerprint is stored: a copy of the database can't be used to sign in.
      await db.sessions.insertOne({ _id: sha(token), id: randomUUID(), user, device: deviceName(req.headers['user-agent']), createdAt: now, seenAt: now, expiresAt: new Date(+now + SESSION_DAYS * DAY) });
      res.cookie(name, token, { ...options, maxAge: SESSION_DAYS * DAY });
    },
    async read(req: Request, res: Response): Promise<SessionDoc> {
      const token = tokenOf(req);
      const session = token ? await db.sessions.findOne({ _id: sha(token), expiresAt: { $gt: new Date() } }) : null;
      if (!session) throw new Problem(401, 'signed_out', 'Please sign in again.');
      if (Date.now() - +session.seenAt > DAY) {
        await db.sessions.updateOne({ _id: session._id }, { $set: { seenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_DAYS * DAY) } });
        res.cookie(name, token, { ...options, maxAge: SESSION_DAYS * DAY });
      }
      return session;
    },
    async end(req: Request, res: Response) {
      const token = tokenOf(req);
      if (token) await db.sessions.deleteOne({ _id: sha(token) });
      res.clearCookie(name, options);
    },
  };
}

// ---- guessing ------------------------------------------------------------
/** Slows down password guessing against one account, whichever address it comes from. */
export function createGuard(limit = 10, windowMs = 15 * 60_000) {
  const misses = new Map<string, number[]>();
  const recent = (key: string) => (misses.get(key) ?? []).filter((t) => Date.now() - t < windowMs);
  return {
    check(key: string) {
      if (recent(key).length >= limit) throw new Problem(429, 'slow_down', 'Too many attempts. Please wait 15 minutes and try again.');
    },
    miss(key: string) {
      if (misses.size > 20_000) misses.clear();
      misses.set(key, [...recent(key), Date.now()]);
    },
    clear: (key: string) => void misses.delete(key),
  };
}
