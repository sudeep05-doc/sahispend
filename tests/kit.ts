import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import type { Config } from '../server/config.ts';
import { connectDb } from '../server/db.ts';
import { startLocalMongo } from '../server/localdb.ts';

export async function serve(over: Partial<Config> = {}, limits = false, dist = 'no-such-folder') {
  const dir = mkdtempSync(join(tmpdir(), 'sahispend-'));
  const mongo = await startLocalMongo(dir, 20_000 + ((process.pid * 7) % 30_000));
  const db = await connectDb(mongo.uri, 'test');
  const app = createApp(db, { production: false, mongoUri: '', dbName: 'test', port: 0, signups: true, ...over }, { limits, dist });
  const server = await new Promise<import('node:http').Server>((ok) => { const s = app.listen(0, () => ok(s)); });
  return {
    db, url: `http://localhost:${(server.address() as AddressInfo).port}/api`,
    /** Cuts every connection and refuses new ones, like a host that went away */
    down: () => { const { port } = server.address() as AddressInfo; server.close(); server.closeAllConnections(); return () => new Promise<void>((ok) => void server.listen(port, ok)); },
    async stop() {
      server.close();
      server.closeAllConnections();
      await db.client.close();
      await mongo.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A pretend browser: remembers its own cookie. */
export function browser(url: string, agent = 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36') {
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(url + path, {
      method, headers: { 'content-type': 'application/json', 'x-sahispend': '1', 'user-agent': agent, ...(cookie && { cookie }), ...headers },
      ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    return { status: res.status, body: (await res.json().catch(() => null)) as any, setCookie: set };
  };
  return {
    get: (path: string) => call('GET', path),
    post: (path: string, body: unknown = {}, headers?: Record<string, string>) => call('POST', path, body, headers),
    del: (path: string) => call('DELETE', path),
    get cookie() { return cookie; },
    set cookie(c: string) { cookie = c; },
  };
}
export const person = (n: string) => ({ name: 'Test Person', email: `${n}@example.com`, password: 'correct horse 9' });
