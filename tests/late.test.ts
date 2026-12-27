import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { startLocalMongo } from '../server/localdb.ts';
import { browser, person } from './kit.ts';

test('a server that starts before its database recovers by itself', async (t) => {
  t.mock.method(console, 'error', () => {});
  const port = 20_000 + ((process.pid * 7) % 30_000);
  const db = openDb(`mongodb://127.0.0.1:${port}/?replicaSet=local`, 'test', 200, 300);
  const server = createApp(db, { production: false, mongoUri: '', dbName: 'test', port: 0, signups: true }, { limits: false, dist: 'none' }).listen(0);
  const b = browser(`http://localhost:${(server.address() as AddressInfo).port}/api`);
  await new Promise((r) => setTimeout(r, 900));
  const early = await b.post('/auth/login', { email: 'a@example.com', password: 'x' });
  assert.deepEqual([early.status, early.body.code], [503, 'waking']);

  const dir = mkdtempSync(join(tmpdir(), 'sahispend-'));
  const mongo = await startLocalMongo(dir, port);
  try {
    let status = 503;
    for (let i = 0; i < 40 && status === 503; i++) { status = (await b.post('/auth/signup', person('late'))).status; if (status === 503) await new Promise((r) => setTimeout(r, 150)); }
    assert.equal(status, 201);
  } finally {
    server.close(); server.closeAllConnections();
    await db.client?.close();
    await mongo.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
