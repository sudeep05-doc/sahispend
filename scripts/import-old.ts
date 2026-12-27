// Copies accounts and expenses from the first Expense Tracker. See "Moving your old data" in the README.
import { existsSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import { formatMoney } from '../shared/money.ts';
import { connectDb } from '../server/db.ts';
import { importOld } from '../server/import.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const { OLD_MONGODB_URI, MONGODB_URI, DB_NAME = 'sahispend' } = process.env;
if (!OLD_MONGODB_URI || !MONGODB_URI) throw new Error('Set OLD_MONGODB_URI and MONGODB_URI in .env first.');
const write = process.argv.includes('--write');
const old = new MongoClient(OLD_MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
const db = await connectDb(MONGODB_URI, DB_NAME);
if (old.db().databaseName === DB_NAME && OLD_MONGODB_URI === MONGODB_URI) throw new Error('The old and new databases are the same. Set DB_NAME to a new name.');
for (const r of await importOld(old.db(), db, write)) {
  console.log(`${r.email}: ${r.result}. ${r.expenses} expenses, ${formatMoney(r.paise)}`);
  for (const s of r.skipped) console.log(`   left out ${s.id}: ${s.reason}`);
}
if (!write) console.log('\nNothing was changed. Run again with --write to copy.');
await Promise.all([old.close(), db.client.close()]);
