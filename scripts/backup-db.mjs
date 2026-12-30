#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: node scripts/backup-db.mjs [source.db] [destination.db]

Creates a consistent SQLite backup using VACUUM INTO (safe while the server is running).
Defaults:
  source       DATABASE_PATH / DB_PATH env, or ./data/adserver.db
  destination  ./backups/adserver-<timestamp>.db`);
  process.exit(0);
}

const rootDir = process.cwd();
const source = path.resolve(
  process.env.DATABASE_PATH || process.env.DB_PATH || args[0] || path.join(rootDir, 'data', 'adserver.db'),
);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.resolve(args[1] || path.join(rootDir, 'backups', `adserver-${stamp}.db`));

if (!fs.existsSync(source)) {
  console.error(`Backup failed: source database not found at ${source}`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(destination), { recursive: true });
if (fs.existsSync(destination)) {
  console.error(`Backup failed: destination already exists at ${destination}`);
  process.exit(1);
}

let integrity = 'unknown';
let tables = 0;
const db = new DatabaseSync(source);
try {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const escaped = destination.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
} finally {
  db.close();
}

const backup = new DatabaseSync(destination);
try {
  const check = backup.prepare('PRAGMA integrity_check').get();
  integrity = check ? String(Object.values(check)[0]) : 'unknown';
  const tableRow = backup.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table'").get();
  tables = Number(tableRow?.count ?? 0);
} finally {
  backup.close();
}

if (integrity !== 'ok') {
  console.error(`Backup verification failed: integrity_check returned "${integrity}"`);
  process.exit(1);
}

const bytes = fs.statSync(destination).size;
console.log(
  JSON.stringify({
    ok: true,
    source,
    backup: destination,
    bytes,
    tables,
    integrity,
    created_at: new Date().toISOString(),
  }),
);
