import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS advertisers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  advertiser_id TEXT NOT NULL REFERENCES advertisers(id),
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  placement TEXT NOT NULL DEFAULT 'chat_top_banner',
  target_devices_json TEXT NOT NULL DEFAULT '["desktop","mobile"]',
  topics_json TEXT NOT NULL DEFAULT '[]',
  billing_model TEXT NOT NULL CHECK (billing_model IN ('cpm','cpc','flat')),
  budget_micros INTEGER NOT NULL CHECK (budget_micros >= 0),
  spent_micros INTEGER NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
  unit_price_micros INTEGER NOT NULL CHECK (unit_price_micros >= 0),
  weight INTEGER NOT NULL DEFAULT 1 CHECK (weight >= 1),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','pending_review','active','paused','rejected','exhausted')),
  review_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

CREATE TABLE IF NOT EXISTS creatives (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  cta_text TEXT NOT NULL,
  landing_url TEXT NOT NULL,
  icon_url TEXT,
  image_url TEXT,
  review_status TEXT NOT NULL CHECK (review_status IN ('pending','approved','rejected')),
  review_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creatives_campaign ON creatives(campaign_id);

CREATE TABLE IF NOT EXISTS house_ads (
  id TEXT PRIMARY KEY,
  advertiser_name TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  cta_text TEXT NOT NULL,
  landing_url TEXT NOT NULL,
  icon_url TEXT,
  weight INTEGER NOT NULL DEFAULT 1 CHECK (weight >= 1),
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT UNIQUE,
  session_id TEXT NOT NULL,
  placement TEXT NOT NULL,
  device TEXT NOT NULL CHECK (device IN ('desktop','mobile')),
  campaign_id TEXT REFERENCES campaigns(id),
  creative_id TEXT REFERENCES creatives(id),
  house_ad_id TEXT REFERENCES house_ads(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('paid','house','none')),
  reason TEXT NOT NULL,
  personalized INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ad_requests_session ON ad_requests(session_id, outcome, created_at);
CREATE INDEX IF NOT EXISTS idx_ad_requests_created ON ad_requests(created_at);

CREATE TABLE IF NOT EXISTS impressions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE REFERENCES ad_requests(token),
  campaign_id TEXT REFERENCES campaigns(id),
  creative_id TEXT REFERENCES creatives(id),
  house_ad_id TEXT REFERENCES house_ads(id),
  session_id TEXT NOT NULL,
  placement TEXT NOT NULL,
  cost_micros INTEGER NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
  personalized INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_impressions_campaign ON impressions(campaign_id);

CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE REFERENCES ad_requests(token),
  campaign_id TEXT REFERENCES campaigns(id),
  creative_id TEXT REFERENCES creatives(id),
  house_ad_id TEXT REFERENCES house_ads(id),
  session_id TEXT NOT NULL,
  placement TEXT NOT NULL,
  cost_micros INTEGER NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clicks_campaign ON clicks(campaign_id);

CREATE TABLE IF NOT EXISTS consents (
  session_id TEXT PRIMARY KEY,
  consent_version TEXT NOT NULL,
  choice TEXT NOT NULL DEFAULT 'custom',
  personalization INTEGER NOT NULL DEFAULT 0 CHECK (personalization IN (0,1)),
  gpc INTEGER NOT NULL DEFAULT 0 CHECK (gpc IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_context (
  session_id TEXT PRIMARY KEY,
  topics_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_context_expires ON ad_context(expires_at);
`;

function hasColumn(db: Db, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

function migrate(db: Db): void {
  if (!hasColumn(db, 'campaigns', 'topics_json')) {
    db.exec("ALTER TABLE campaigns ADD COLUMN topics_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!hasColumn(db, 'ad_requests', 'personalized')) {
    db.exec('ALTER TABLE ad_requests ADD COLUMN personalized INTEGER NOT NULL DEFAULT 0');
  }
  if (!hasColumn(db, 'impressions', 'personalized')) {
    db.exec('ALTER TABLE impressions ADD COLUMN personalized INTEGER NOT NULL DEFAULT 0');
  }
}

export function openDatabase(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw error;
  }
}
