import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { MongoClient } from 'mongodb';

/**
 * Starts a private MongoDB for development and tests, on its own port and folder.
 * It runs as a one-member replica set, because transactions need one (Atlas always is one).
 */
export async function startLocalMongo(dir: string, port: number): Promise<{ uri: string; stop: () => Promise<void> }> {
  mkdirSync(dir, { recursive: true });
  const child = spawn('mongod', ['--dbpath', dir, '--port', String(port), '--bind_ip', '127.0.0.1', '--replSet', 'local', '--quiet'], { stdio: 'ignore' });
  let failed = '';
  child.on('error', (e) => { failed = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'MongoDB isn’t installed. Install it, or set MONGODB_URI.' : e.message; });
  child.on('exit', (code) => { failed ||= `The local MongoDB stopped (code ${code}). Is port ${port} or its folder already in use?`; });

  const stop = () => new Promise<void>((done) => {
    if (child.exitCode !== null || failed) return done();
    child.once('exit', () => done());
    child.kill('SIGTERM');
  });
  try {
    for (let i = 0; ; i++) {
      if (failed) throw new Error(failed);
      // A client that fails to connect stays closed, so each try uses a new one.
      const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 400 });
      try {
        const admin = client.db('admin');
        await admin.command({ replSetInitiate: { _id: 'local', members: [{ _id: 0, host: `127.0.0.1:${port}` }] } }).catch((e) => {
          if (e.codeName !== 'AlreadyInitialized') throw e;
        });
        while (!(await admin.command({ hello: 1 })).isWritablePrimary) await new Promise((r) => setTimeout(r, 50));
        break;
      } catch (e) {
        if (i > 40) throw e;
        await new Promise((r) => setTimeout(r, 150));
      } finally {
        await client.close();
      }
    }
  } catch (e) {
    await stop();
    throw e;
  }
  return {
    uri: `mongodb://127.0.0.1:${port}/?replicaSet=local`,
    stop,
  };
}
