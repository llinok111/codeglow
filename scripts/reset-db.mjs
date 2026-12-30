import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR ? path.resolve(rootDir, process.env.DATA_DIR) : path.join(rootDir, 'data');
const explicitDbPath = (process.env.DATABASE_PATH || process.env.DB_PATH || '').trim();
const dbPath = explicitDbPath ? path.resolve(rootDir, explicitDbPath) : path.join(dataDir, 'adserver.db');

let removed = 0;
for (const suffix of ['', '-wal', '-shm']) {
  const target = `${dbPath}${suffix}`;
  if (fs.existsSync(target)) {
    fs.rmSync(target);
    removed += 1;
    console.log(`Removed ${target}`);
  }
}
if (removed === 0) {
  console.log('No local database file found; nothing to reset.');
} else {
  console.log('Local database reset. Demo seed data will be recreated on the next server start.');
}
