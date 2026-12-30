import type { ServerConfig } from '../config.js';
import type { Db } from '../db.js';
import { withTransaction } from '../db.js';
import { ApiError } from '../http/errors.js';
import type {
  AdRequestRow,
  AdvertiserRow,
  BillingModel,
  CampaignRow,
  CreativeRow,
  DeviceType,
  HouseAdRow,
} from '../types.js';
import { isValidHttpUrl, makeToken, parseJsonArray } from '../utils.js';
import { getActiveTopicsForSession, getCurrentConsent } from './privacy.js';
import { topicLabels } from './topics.js';

export const SUPPORTED_PLACEMENTS = ['chat_top_banner'] as const;
export const NON_PERSONALIZED_WHY = 'Non-personalized: shown based on placement and language only.';
export const NON_PERSONALIZED_PRIVACY_NOTE =
  'Non-personalized: shown based on placement and language only. Ads are separate from AI answers and never change AI responses.';
export const PERSONALIZED_PRIVACY_NOTE =
  'Personalized with your consent: matched to chat topics you chose to share. Ads are separate from AI answers and never change AI responses.';

export interface ServeInput {
  placement: string;
  sessionId: string;
  device: DeviceType;
  language?: string;
  gpcSignal?: boolean;
}

export interface AdPayload {
  creative_id: string | null;
  campaign_id: string | null;
  advertiser_id: string | null;
  advertiser_name: string;
  title: string;
  description: string;
  cta_text: string;
  icon_url: string | null;
  image_url: string | null;
  avatar_text: string;
  is_house: boolean;
  billing_model: BillingModel | null;
}

export interface ServeResponse {
  type: 'paid' | 'house' | 'none';
  ad: AdPayload | null;
  impression_token: string | null;
  impression_url: string | null;
  click_url: string | null;
  reason: string;
  personalized: boolean;
  why: string;
  matched_topics: string[];
  privacy_note: string;
  /** Epoch ms when the next paid serve for this session is allowed (paid responses only). */
  next_eligible_at?: number;
  /** Remaining cooldown in ms when a serve is held back by the min-interval cap. */
  retry_after_ms?: number;
}

export interface ImpressionResult {
  recorded: boolean;
  duplicate: boolean;
  type: 'paid' | 'house';
  campaign_id: string | null;
  creative_id: string | null;
  cost_micros: number;
  campaign_status: string | null;
  budget_remaining_micros: number | null;
  billable: boolean;
  non_billable_reason: string | null;
}

export interface ClickResult {
  location: string;
  duplicate: boolean;
  type: 'paid' | 'house';
  campaign_id: string | null;
  cost_micros: number;
  campaign_status: string | null;
  billable: boolean;
  non_billable_reason: string | null;
}

interface CandidateCampaign extends CampaignRow {
  advertiser_name: string;
  creatives: CreativeRow[];
  topics: string[];
}

export function pickWeighted<T extends { weight: number }>(items: T[], random: () => number): T {
  if (items.length === 0) throw new Error('pickWeighted requires at least one item');
  const weights = items.map((item) => Math.max(1, Math.floor(item.weight)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const roll = Math.min(Math.max(random(), 0), 0.999999999) * total;
  let cursor = 0;
  for (let i = 0; i < items.length; i += 1) {
    cursor += weights[i];
    if (roll < cursor) return items[i];
  }
  return items[items.length - 1];
}

function avatarFor(name: string): string {
  const chars = Array.from(name.trim());
  return chars.length > 0 ? chars[0].toUpperCase() : 'A';
}

function paidResponse(
  campaign: CampaignRow & { advertiser_name: string },
  creative: CreativeRow,
  token: string,
  personalized: boolean,
  why: string,
  matchedTopics: string[],
  nextEligibleAt: number,
): ServeResponse {
  return {
    type: 'paid',
    ad: {
      creative_id: creative.id,
      campaign_id: campaign.id,
      advertiser_id: campaign.advertiser_id,
      advertiser_name: campaign.advertiser_name,
      title: creative.title,
      description: creative.description,
      cta_text: creative.cta_text,
      icon_url: creative.icon_url,
      image_url: creative.image_url,
      avatar_text: avatarFor(campaign.advertiser_name),
      is_house: false,
      billing_model: campaign.billing_model,
    },
    impression_token: token,
    impression_url: '/api/ads/impression',
    click_url: `/api/ads/click/${token}`,
    reason: 'eligible',
    personalized,
    why,
    matched_topics: matchedTopics,
    privacy_note: personalized ? PERSONALIZED_PRIVACY_NOTE : NON_PERSONALIZED_PRIVACY_NOTE,
    next_eligible_at: nextEligibleAt,
  };
}

function houseResponse(house: HouseAdRow, token: string, reason: string): ServeResponse {
  return {
    type: 'house',
    ad: {
      creative_id: null,
      campaign_id: null,
      advertiser_id: null,
      advertiser_name: house.advertiser_name,
      title: house.title,
      description: house.description,
      cta_text: house.cta_text,
      icon_url: house.icon_url,
      image_url: null,
      avatar_text: avatarFor(house.advertiser_name),
      is_house: true,
      billing_model: null,
    },
    impression_token: token,
    impression_url: '/api/ads/impression',
    click_url: `/api/ads/click/${token}`,
    reason,
    personalized: false,
    why: NON_PERSONALIZED_WHY,
    matched_topics: [],
    privacy_note: NON_PERSONALIZED_PRIVACY_NOTE,
  };
}

function serveFallback(
  db: Db,
  config: ServerConfig,
  input: ServeInput,
  now: number,
  random: () => number,
  reason: string,
): ServeResponse {
  const houseRows = db
    .prepare('SELECT * FROM house_ads WHERE enabled = 1 ORDER BY created_at ASC, id ASC')
    .all() as unknown as HouseAdRow[];
  const houseAds = houseRows.filter((house) => isValidHttpUrl(house.landing_url));

  if (houseAds.length === 0) {
    db.prepare(`
      INSERT INTO ad_requests (token, session_id, placement, device, campaign_id, creative_id, house_ad_id, outcome, reason, personalized, created_at, expires_at)
      VALUES (NULL, ?, ?, ?, NULL, NULL, NULL, 'none', ?, 0, ?, NULL)
    `).run(input.sessionId, input.placement, input.device, reason, now);
    return {
      type: 'none',
      ad: null,
      impression_token: null,
      impression_url: null,
      click_url: null,
      reason,
      personalized: false,
      why: NON_PERSONALIZED_WHY,
      matched_topics: [],
      privacy_note: NON_PERSONALIZED_PRIVACY_NOTE,
    };
  }

  const house = pickWeighted(houseAds, random);
  const token = makeToken();
  db.prepare(`
    INSERT INTO ad_requests (token, session_id, placement, device, campaign_id, creative_id, house_ad_id, outcome, reason, personalized, created_at, expires_at)
    VALUES (?, ?, ?, ?, NULL, NULL, ?, 'house', ?, 0, ?, ?)
  `).run(token, input.sessionId, input.placement, input.device, house.id, reason, now, now + config.tokenTtlMs);
  return houseResponse(house, token, reason);
}

export function serveAd(
  db: Db,
  config: ServerConfig,
  input: ServeInput,
  now: number,
  random: () => number,
): ServeResponse {
  // Keep campaign status in sync with budgets before making a decision.
  db.prepare(`
    UPDATE campaigns
    SET status = 'exhausted', updated_at = ?
    WHERE status = 'active'
      AND billing_model IN ('cpm', 'cpc')
      AND spent_micros >= budget_micros
  `).run(now);

  // Before the visitor makes a privacy choice (no current-version consent record, no GPC), only
  // house ads may run. Global Privacy Control is treated as a binding opt-out: non-personalized
  // ads only, no topic use.
  const consent = getCurrentConsent(db, input.sessionId);
  const gpcSignal = input.gpcSignal === true;
  if (!consent && !gpcSignal) {
    return serveFallback(db, config, input, now, random, 'consent_required');
  }

  const frequency = db.prepare(`
    SELECT COUNT(*) AS count, MAX(created_at) AS last_at
    FROM ad_requests
    WHERE session_id = ? AND outcome = 'paid'
  `).get(input.sessionId) as { count: number; last_at: number | null };

  if (frequency.count >= config.freqCapPerSession) {
    return serveFallback(db, config, input, now, random, 'frequency_capped');
  }
  if (frequency.last_at !== null && now - frequency.last_at < config.minIntervalMs) {
    return {
      ...serveFallback(db, config, input, now, random, 'min_interval'),
      retry_after_ms: Math.max(0, config.minIntervalMs - (now - frequency.last_at)),
    };
  }

  // Personalization is strictly consent-gated: opt-in consent + active topics + no GPC.
  const consentAllowsPersonalization =
    !gpcSignal && consent !== null && consent.personalization === 1 && consent.gpc === 0;
  const sessionTopics = consentAllowsPersonalization
    ? getActiveTopicsForSession(db, input.sessionId, now)
    : [];
  const personalizedMode = consentAllowsPersonalization && sessionTopics.length > 0;

  const rows = db.prepare(`
    SELECT c.*, a.name AS advertiser_name
    FROM campaigns c
    JOIN advertisers a ON a.id = c.advertiser_id
    WHERE c.status = 'active'
      AND c.placement = ?
      AND c.start_at <= ?
      AND c.end_at >= ?
    ORDER BY c.id ASC
  `).all(input.placement, now, now) as unknown as Array<CampaignRow & { advertiser_name: string }>;

  const candidates: CandidateCampaign[] = [];
  for (const campaign of rows) {
    const devices = parseJsonArray(campaign.target_devices_json, ['desktop', 'mobile']);
    if (!devices.includes(input.device)) continue;
    if (campaign.billing_model !== 'flat' && campaign.budget_micros - campaign.spent_micros <= 0) continue;

    const campaignTopics = parseJsonArray(campaign.topics_json, []);
    if (personalizedMode) {
      const matchesTopic =
        campaignTopics.length === 0 || campaignTopics.some((topic) => sessionTopics.includes(topic));
      if (!matchesTopic) continue;
    } else if (campaignTopics.length > 0) {
      // Topic-targeted campaigns only run for users who explicitly opted in and shared matching topics.
      continue;
    }

    const creatives = db
      .prepare("SELECT * FROM creatives WHERE campaign_id = ? AND review_status = 'approved' ORDER BY created_at ASC, id ASC")
      .all(campaign.id) as unknown as CreativeRow[];
    const validCreatives = creatives.filter((creative) => isValidHttpUrl(creative.landing_url));
    if (validCreatives.length === 0) continue;

    candidates.push({ ...campaign, creatives: validCreatives, topics: campaignTopics });
  }

  if (candidates.length === 0) {
    return serveFallback(db, config, input, now, random, 'no_campaign');
  }

  // When the visitor opted in and shared topic tags that match live campaigns, prefer the
  // topic-matched campaigns over contextual ones so personalization is actually visible;
  // contextual campaigns remain the fallback when nothing matches.
  let pool = candidates;
  if (personalizedMode) {
    const matchedCandidates = candidates.filter((candidate) =>
      candidate.topics.some((topic) => sessionTopics.includes(topic)),
    );
    if (matchedCandidates.length > 0) pool = matchedCandidates;
  }

  const campaign = pickWeighted(pool, random);
  const creative =
    campaign.creatives.length === 1
      ? campaign.creatives[0]
      : pickWeighted(
          campaign.creatives.map((item) => ({ ...item, weight: 1 })),
          random,
        );
  const matchedTopics = personalizedMode
    ? campaign.topics.filter((topic) => sessionTopics.includes(topic))
    : [];
  const personalized = matchedTopics.length > 0;
  const why = personalized
    ? `Matched topic${matchedTopics.length > 1 ? 's' : ''}: ${topicLabels(matchedTopics).join(', ')}`
    : NON_PERSONALIZED_WHY;

  const token = makeToken();
  db.prepare(`
    INSERT INTO ad_requests (token, session_id, placement, device, campaign_id, creative_id, house_ad_id, outcome, reason, personalized, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, 'paid', 'eligible', ?, ?, ?)
  `).run(
    token,
    input.sessionId,
    input.placement,
    input.device,
    campaign.id,
    creative.id,
    personalized ? 1 : 0,
    now,
    now + config.tokenTtlMs,
  );

  return paidResponse(campaign, creative, token, personalized, why, matchedTopics, now + config.minIntervalMs);
}

function getRequestByToken(db: Db, token: string): AdRequestRow | null {
  if (typeof token !== 'string' || token.length < 8 || token.length > 200) return null;
  const row = db.prepare('SELECT * FROM ad_requests WHERE token = ?').get(token) as unknown as AdRequestRow | undefined;
  return row ?? null;
}

function assertTokenUsable(request: AdRequestRow, now: number): void {
  if (request.expires_at !== null && now > request.expires_at) {
    throw new ApiError(410, 'TOKEN_EXPIRED', 'Ad token has expired. Please reload the ad.');
  }
}

/**
 * Re-validate that a campaign is still deliverable at tracking time.
 * Paused, rejected, exhausted, out-of-flight, or unapproved campaigns are never billed.
 */
export function isCampaignDeliverable(db: Db, request: AdRequestRow, campaign: CampaignRow, now: number): boolean {
  if (campaign.status !== 'active') return false;
  if (now < campaign.start_at || now > campaign.end_at) return false;
  if (campaign.billing_model !== 'flat' && campaign.spent_micros >= campaign.budget_micros) return false;
  if (!request.creative_id) return false;
  const creative = db
    .prepare('SELECT review_status FROM creatives WHERE id = ? AND campaign_id = ?')
    .get(request.creative_id, campaign.id) as { review_status: string } | undefined;
  return creative?.review_status === 'approved';
}

export function recordImpression(db: Db, _config: ServerConfig, token: string, now: number): ImpressionResult {
  const request = getRequestByToken(db, token);
  if (!request) throw new ApiError(404, 'INVALID_TOKEN', 'Invalid impression token');
  if (request.outcome === 'none') throw new ApiError(400, 'INVALID_TOKEN', 'This token has no ad to record');

  const type: 'paid' | 'house' = request.outcome === 'house' ? 'house' : 'paid';
  assertTokenUsable(request, now);
  const existing = db.prepare('SELECT id FROM impressions WHERE token = ?').get(token) as { id: number } | undefined;
  if (existing) {
    return {
      recorded: false,
      duplicate: true,
      type,
      campaign_id: request.campaign_id,
      creative_id: request.creative_id,
      cost_micros: 0,
      campaign_status: null,
      budget_remaining_micros: null,
      billable: false,
      non_billable_reason: 'duplicate',
    };
  }

  return withTransaction(db, () => {
    if (type === 'house') {
      db.prepare(`
        INSERT INTO impressions (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, personalized, created_at)
        VALUES (?, NULL, NULL, ?, ?, ?, 0, 0, ?)
      `).run(token, request.house_ad_id, request.session_id, request.placement, now);
      return {
        recorded: true,
        duplicate: false,
        type,
        campaign_id: null,
        creative_id: null,
        cost_micros: 0,
        campaign_status: null,
        budget_remaining_micros: null,
        billable: false,
        non_billable_reason: 'house',
      };
    }

    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(request.campaign_id) as unknown as
      | CampaignRow
      | undefined;
    if (!campaign) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');

    if (!isCampaignDeliverable(db, request, campaign, now)) {
      db.prepare(`
        INSERT INTO impressions (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, personalized, created_at)
        VALUES (?, ?, ?, NULL, ?, ?, 0, ?, ?)
      `).run(token, campaign.id, request.creative_id, request.session_id, request.placement, request.personalized, now);
      return {
        recorded: true,
        duplicate: false,
        type,
        campaign_id: campaign.id,
        creative_id: request.creative_id,
        cost_micros: 0,
        campaign_status: campaign.status,
        budget_remaining_micros: Math.max(0, campaign.budget_micros - campaign.spent_micros),
        billable: false,
        non_billable_reason: 'campaign_inactive',
      };
    }

    let cost = 0;
    let newSpent = campaign.spent_micros;
    let newStatus = campaign.status;

    if (campaign.billing_model === 'cpm') {
      const unitCost = Math.round(campaign.unit_price_micros / 1000);
      const remaining = Math.max(0, campaign.budget_micros - campaign.spent_micros);
      cost = Math.min(unitCost, remaining);
      newSpent = campaign.spent_micros + cost;
      if (newSpent >= campaign.budget_micros) newStatus = 'exhausted';
    }

    db.prepare(`
      INSERT INTO impressions (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, personalized, created_at)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)
    `).run(token, campaign.id, request.creative_id, request.session_id, request.placement, cost, request.personalized, now);

    if (cost > 0 || newStatus !== campaign.status) {
      db.prepare('UPDATE campaigns SET spent_micros = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(newSpent, newStatus, now, campaign.id);
    }

    return {
      recorded: true,
      duplicate: false,
      type,
      campaign_id: campaign.id,
      creative_id: request.creative_id,
      cost_micros: cost,
      campaign_status: newStatus,
      budget_remaining_micros: Math.max(0, campaign.budget_micros - newSpent),
      billable: true,
      non_billable_reason: null,
    };
  });
}

function resolveLandingUrl(db: Db, request: AdRequestRow): string {
  let landingUrl: string | null = null;
  if (request.campaign_id) {
    const creative = request.creative_id
      ? (db.prepare('SELECT landing_url FROM creatives WHERE id = ?').get(request.creative_id) as
          | { landing_url: string }
          | undefined)
      : undefined;
    landingUrl = creative?.landing_url ?? null;
  } else if (request.house_ad_id) {
    const house = db.prepare('SELECT landing_url FROM house_ads WHERE id = ?').get(request.house_ad_id) as
      | { landing_url: string }
      | undefined;
    landingUrl = house?.landing_url ?? null;
  }
  if (!landingUrl || !isValidHttpUrl(landingUrl)) {
    throw new ApiError(500, 'INVALID_LANDING_URL', 'Invalid landing page URL');
  }
  return landingUrl;
}

export function recordClick(db: Db, _config: ServerConfig, token: string, now: number): ClickResult {
  const request = getRequestByToken(db, token);
  if (!request) throw new ApiError(404, 'INVALID_TOKEN', 'Invalid click token');
  if (request.outcome === 'none') throw new ApiError(400, 'INVALID_TOKEN', 'This token has no ad to redirect to');

  const type: 'paid' | 'house' = request.outcome === 'house' ? 'house' : 'paid';
  assertTokenUsable(request, now);

  if (type === 'paid') {
    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(request.campaign_id) as unknown as
      | CampaignRow
      | undefined;
    if (!campaign) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');
    if (!isCampaignDeliverable(db, request, campaign, now)) {
      throw new ApiError(410, 'CAMPAIGN_INACTIVE', 'This ad is no longer available');
    }
  }

  const existing = db.prepare('SELECT id FROM clicks WHERE token = ?').get(token) as { id: number } | undefined;
  if (existing) {
    return {
      location: resolveLandingUrl(db, request),
      duplicate: true,
      type,
      campaign_id: request.campaign_id,
      cost_micros: 0,
      campaign_status: null,
      billable: false,
      non_billable_reason: 'duplicate',
    };
  }

  return withTransaction(db, () => {
    const location = resolveLandingUrl(db, request);

    if (type === 'house') {
      db.prepare(`
        INSERT INTO clicks (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, created_at)
        VALUES (?, NULL, NULL, ?, ?, ?, 0, ?)
      `).run(token, request.house_ad_id, request.session_id, request.placement, now);
      return {
        location,
        duplicate: false,
        type,
        campaign_id: null,
        cost_micros: 0,
        campaign_status: null,
        billable: false,
        non_billable_reason: 'house',
      };
    }

    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(request.campaign_id) as unknown as
      | CampaignRow
      | undefined;
    if (!campaign) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');

    let cost = 0;
    let newSpent = campaign.spent_micros;
    let newStatus = campaign.status;

    if (campaign.billing_model === 'cpc') {
      const remaining = Math.max(0, campaign.budget_micros - campaign.spent_micros);
      cost = Math.min(campaign.unit_price_micros, remaining);
      newSpent = campaign.spent_micros + cost;
      if (newSpent >= campaign.budget_micros) newStatus = 'exhausted';
    }

    db.prepare(`
      INSERT INTO clicks (token, campaign_id, creative_id, house_ad_id, session_id, placement, cost_micros, created_at)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?)
    `).run(token, campaign.id, request.creative_id, request.session_id, request.placement, cost, now);

    if (cost > 0 || newStatus !== campaign.status) {
      db.prepare('UPDATE campaigns SET spent_micros = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(newSpent, newStatus, now, campaign.id);
    }

    return {
      location,
      duplicate: false,
      type,
      campaign_id: campaign.id,
      cost_micros: cost,
      campaign_status: newStatus,
      billable: true,
      non_billable_reason: null,
    };
  });
}

export function getAdvertiserById(db: Db, id: string): AdvertiserRow | null {
  const row = db.prepare('SELECT * FROM advertisers WHERE id = ?').get(id) as unknown as AdvertiserRow | undefined;
  return row ?? null;
}
