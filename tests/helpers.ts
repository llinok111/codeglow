import type { Express } from 'express';
import request from 'supertest';
import { createApp, type AppBundle } from '../src/server/app.js';
import { loadConfig, type ServerConfig } from '../src/server/config.js';
import type { Db } from '../src/server/db.js';
import type { LLMProvider } from '../src/server/llm/types.js';
import type {
  BillingModel,
  CampaignStatus,
  CreativeReviewStatus,
} from '../src/server/types.js';
import {
  addDaysToDateOnly,
  formatLocalDate,
  localEndOfDay,
  localStartOfDay,
  makeId,
} from '../src/server/utils.js';

export const ADMIN_TOKEN = 'test-admin-token';
export const FIXED_NOW = new Date(2026, 11, 29, 12, 0, 0, 0).getTime();
export const ADMIN_AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const base = loadConfig({ ADMIN_TOKEN, NODE_ENV: 'test', ACCESS_LOG: 'false' });
  return {
    ...base,
    dbPath: ':memory:',
    seed: false,
    freqCapPerSession: 5,
    minIntervalMs: 0,
    tokenTtlMs: 30 * 60 * 1000,
    adminToken: ADMIN_TOKEN,
    accessLog: false,
    ...overrides,
  };
}

export interface TestContext {
  bundle: AppBundle;
  app: Express;
  db: Db;
  now: { value: number };
  api: ReturnType<typeof request>;
  close: () => void;
}

export interface CreateContextOptions {
  config?: Partial<ServerConfig>;
  now?: number;
  random?: () => number;
  llm?: LLMProvider;
}

export function createTestContext(options: CreateContextOptions = {}): TestContext {
  const config = testConfig(options.config);
  const now = { value: options.now ?? FIXED_NOW };
  const bundle = createApp({
    config,
    now: () => now.value,
    random: options.random ?? (() => 0.5),
    llm: options.llm,
  });
  return {
    bundle,
    app: bundle.app,
    db: bundle.db,
    now,
    api: request(bundle.app),
    close: () => bundle.close(),
  };
}

export interface InsertCampaignOptions {
  id?: string;
  advertiserId?: string;
  advertiserName?: string;
  advertiserContact?: string;
  name?: string;
  objective?: string;
  placement?: string;
  targetDevices?: string[];
  topics?: string[];
  status?: CampaignStatus;
  billingModel?: BillingModel;
  budgetMicros?: number;
  spentMicros?: number;
  unitPriceMicros?: number;
  weight?: number;
  startAt?: number;
  endAt?: number;
  startDate?: string;
  endDate?: string;
  creativeId?: string;
  title?: string;
  description?: string;
  ctaText?: string;
  landingUrl?: string;
  iconUrl?: string | null;
  imageUrl?: string | null;
  reviewStatus?: CreativeReviewStatus;
  reviewNote?: string;
  campaignReviewNote?: string;
}

export function insertCampaign(
  db: Db,
  now: number,
  options: InsertCampaignOptions = {},
): { campaignId: string; creativeId: string; advertiserId: string } {
  const advertiserId = options.advertiserId ?? makeId('adv');
  const campaignId = options.id ?? makeId('cmp');
  const creativeId = options.creativeId ?? makeId('cr');
  const startAt = options.startAt ?? now - 60 * 60 * 1000;
  const endAt = options.endAt ?? now + 60 * 60 * 1000;
  const startDate = options.startDate ?? formatLocalDate(startAt);
  const endDate = options.endDate ?? formatLocalDate(endAt);
  const advertiserName = options.advertiserName ?? 'Test Advertiser';
  const billingModel = options.billingModel ?? 'cpm';
  const defaultUnit = billingModel === 'cpm' ? 4_000_000 : billingModel === 'cpc' ? 400_000 : 399_000_000;
  const defaultBudget = billingModel === 'cpm' ? 200_000_000 : billingModel === 'cpc' ? 120_000_000 : 399_000_000;

  if (!options.advertiserId) {
    db.prepare('INSERT INTO advertisers (id, name, contact, created_at) VALUES (?, ?, ?, ?)')
      .run(advertiserId, advertiserName, options.advertiserContact ?? 'test@example.com', now - 1000);
  }

  db.prepare(`
    INSERT INTO campaigns (
      id, advertiser_id, name, objective, placement, target_devices_json, topics_json, billing_model,
      budget_micros, spent_micros, unit_price_micros, weight, start_at, end_at, start_date, end_date,
      status, review_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    campaignId,
    advertiserId,
    options.name ?? `${advertiserName} test campaign`,
    options.objective ?? 'Sign-ups',
    options.placement ?? 'chat_top_banner',
    JSON.stringify(options.targetDevices ?? ['desktop', 'mobile']),
    JSON.stringify(options.topics ?? []),
    billingModel,
    options.budgetMicros ?? defaultBudget,
    options.spentMicros ?? 0,
    options.unitPriceMicros ?? defaultUnit,
    options.weight ?? 1,
    startAt,
    endAt,
    startDate,
    endDate,
    options.status ?? 'active',
    options.campaignReviewNote ?? '',
    now - 5000,
    now - 5000,
  );

  db.prepare(`
    INSERT INTO creatives (
      id, campaign_id, title, description, cta_text, landing_url, icon_url, image_url,
      review_status, review_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    creativeId,
    campaignId,
    options.title ?? `${advertiserName} test ad headline`,
    options.description ?? 'A test ad description used by the automated test suite.',
    options.ctaText ?? 'Learn more',
    options.landingUrl ?? 'https://example.com/landing?from=test',
    options.iconUrl ?? null,
    options.imageUrl ?? null,
    options.reviewStatus ?? 'approved',
    options.reviewNote ?? '',
    now - 5000,
    now - 5000,
  );

  return { campaignId, creativeId, advertiserId };
}

export function insertHouseAd(
  db: Db,
  now: number,
  options: { id?: string; enabled?: boolean; title?: string; landingUrl?: string; weight?: number } = {},
): string {
  const id = options.id ?? makeId('hs');
  db.prepare(`
    INSERT INTO house_ads (id, advertiser_name, title, description, cta_text, landing_url, icon_url, weight, enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    id,
    'CodeGlow',
    options.title ?? 'House fallback ad',
    'Shown when no paid ad matches.',
    'Learn more',
    options.landingUrl ?? 'https://example.com/codeglow/advertise',
    options.weight ?? 1,
    options.enabled === false ? 0 : 1,
    now - 1000,
  );
  return id;
}

export function validApplication(now: number = FIXED_NOW, overrides: Record<string, unknown> = {}) {
  const today = formatLocalDate(now);
  return {
    advertiser_name: 'Stardust DevTools',
    contact: 'bd@stardust.example.com',
    objective: 'Sign-ups',
    billing_model: 'cpm',
    budget: 500,
    start_date: today,
    end_date: addDaysToDateOnly(today, 14),
    title: 'Stardust CLI: ship faster',
    description: 'One command for builds, previews, and rollbacks. Free tier available for developers.',
    cta_text: 'Start free',
    landing_url: 'https://example.com/stardust-cli?ref=codeglow',
    ...overrides,
  };
}

export function campaignRow(db: Db, id: string) {
  return db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as {
    id: string;
    status: CampaignStatus;
    spent_micros: number;
    budget_micros: number;
    updated_at: number;
    review_note: string;
    topics_json: string;
  };
}

export function creativeRow(db: Db, campaignId: string) {
  return db.prepare('SELECT * FROM creatives WHERE campaign_id = ? ORDER BY created_at ASC LIMIT 1').get(campaignId) as {
    id: string;
    review_status: CreativeReviewStatus;
    review_note: string;
    landing_url: string;
  };
}

export function countRows(
  db: Db,
  table: 'ad_requests' | 'impressions' | 'clicks' | 'campaigns' | 'consents' | 'ad_context',
): number {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return Number(row.count);
}

export function localBoundsForDates(startDate: string, endDate: string): { startAt: number; endAt: number } {
  return { startAt: localStartOfDay(startDate), endAt: localEndOfDay(endDate) };
}

export function insertConsent(
  db: Db,
  sessionId: string,
  now: number,
  personalization = false,
  gpc = false,
): void {
  db.prepare(`
    INSERT INTO consents (session_id, consent_version, choice, personalization, gpc, created_at, updated_at)
    VALUES (?, '2026-12-29', ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      choice = excluded.choice,
      personalization = excluded.personalization,
      gpc = excluded.gpc,
      updated_at = excluded.updated_at
  `).run(
    sessionId,
    personalization ? 'accept_all' : 'reject_non_essential',
    personalization ? 1 : 0,
    gpc ? 1 : 0,
    now,
    now,
  );
}

export async function grantPersonalization(
  context: TestContext,
  sessionId: string,
  personalization = true,
  gpc = false,
): Promise<void> {
  const res = await context.api
    .post('/api/privacy/consent')
    .send({
      session_id: sessionId,
      personalization,
      gpc,
      choice: personalization ? 'accept_all' : 'reject_non_essential',
    });
  if (res.status !== 200) {
    throw new Error(`Failed to save consent: ${res.status} ${JSON.stringify(res.body)}`);
  }
}
