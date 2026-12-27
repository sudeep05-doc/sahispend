import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { openDb } from './db.ts';
import { startLocalMongo } from './localdb.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = readConfig();
const local = config.mongoUri ? null : await startLocalMongo('data/db', 27717);
const db = openDb(config.mongoUri || local!.uri, config.dbName);

// Listen first. If the database is paused or slow, the app still opens and says so.
const server = createApp(db, config).listen(config.port, () => console.log(`SahiSpend is on http://localhost:${config.port}  (database: ${local ? 'local' : 'MONGODB_URI'})`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    server.close();
    server.closeAllConnections();
    await db.client?.close().catch(() => {});
    await local?.stop();
    process.exit(0);
  });
}
