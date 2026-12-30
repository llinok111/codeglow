import type { Db } from '../db.js';
import { ApiError } from '../http/errors.js';
import { estimateForCampaign, getRateCardPublic } from '../rateCard.js';
import type {
  BillingModel,
  CampaignStatus,
  CampaignWithAdvertiserRow,
  CreativeReviewStatus,
  CreativeRow,
  HouseAdRow,
} from '../types.js';
import { clamp, flightDaysInclusive, parseJsonArray, toIso } from '../utils.js';
import { topicLabels } from './topics.js';

export interface CampaignView {
  id: string;
  name: string;
  objective: string;
  status: CampaignStatus;
  placement: string;
  target_devices: string[];
  topics: string[];
  topic_labels: string[];
  billing_model: BillingModel;
  weight: number;
  advertiser: {
    id: string;
    name: string;
    contact: string;
  };
  creative: {
    id: string;
    title: string;
    description: string;
    cta_text: string;
    landing_url: string;
    icon_url: string | null;
    image_url: string | null;
    review_status: CreativeReviewStatus;
    review_note: string;
    updated_at: string;
  };
  budget_micros: number;
  spent_micros: number;
  unit_price_micros: number;
  remaining_micros: number | null;
  contract_micros: number | null;
  budget_progress: number;
  revenue_micros: number;
  start_at: string;
  end_at: string;
  start_date: string;
  end_date: string;
  flight_days: number;
  in_flight: boolean;
  stats: {
    impressions: number;
    clicks: number;
    ctr: number;
    cost_micros: number;
  };
  estimates: {
    estimated_impressions: number;
    estimated_clicks: number;
  };
  review_note: string;
  created_at: string;
  updated_at: string;
}

export interface Overview {
  summary: {
    total_requests: number;
    paid_serves: number;
    house_serves: number;
    unfilled_requests: number;
    fill_rate: number;
    paid_impressions: number;
    house_impressions: number;
    total_impressions: number;
    personalized_impressions: number;
    non_personalized_impressions: number;
    paid_clicks: number;
    house_clicks: number;
    total_clicks: number;
    ctr: number;
    revenue_micros: number;
    usage_revenue_micros: number;
    flat_contract_revenue_micros: number;
    pending_review_count: number;
    active_campaigns: number;
    total_campaigns: number;
  };
  campaigns: CampaignView[];
  house_ad: {
    id: string;
    advertiser_name: string;
    title: string;
    description: string;
    cta_text: string;
    landing_url: string;
    enabled: boolean;
    weight: number;
  } | null;
  rate_card: ReturnType<typeof getRateCardPublic>;
  server_time: string;
}

function getCampaignJoinRow(db: Db, id: string): CampaignWithAdvertiserRow | null {
  const row = db.prepare(`
    SELECT c.*, a.name AS advertiser_name, a.contact AS advertiser_contact
    FROM campaigns c
    JOIN advertisers a ON a.id = c.advertiser_id
    WHERE c.id = ?
  `).get(id) as unknown as CampaignWithAdvertiserRow | undefined;
  return row ?? null;
}

export function buildCampaignView(
  db: Db,
  campaign: CampaignWithAdvertiserRow,
  now: number,
): CampaignView {
  const creative = db
    .prepare('SELECT * FROM creatives WHERE campaign_id = ? ORDER BY created_at ASC, id ASC LIMIT 1')
    .get(campaign.id) as unknown as CreativeRow | undefined;

  const impressionStats = db.prepare(`
    SELECT COUNT(*) AS impressions, COALESCE(SUM(cost_micros), 0) AS cost
    FROM impressions WHERE campaign_id = ?
  `).get(campaign.id) as { impressions: number; cost: number };

  const clickStats = db.prepare(`
    SELECT COUNT(*) AS clicks, COALESCE(SUM(cost_micros), 0) AS cost
    FROM clicks WHERE campaign_id = ?
  `).get(campaign.id) as { clicks: number; cost: number };

  const impressions = Number(impressionStats.impressions ?? 0);
  const clicks = Number(clickStats.clicks ?? 0);
  const isFlat = campaign.billing_model === 'flat';
  const remaining = isFlat ? null : Math.max(0, campaign.budget_micros - campaign.spent_micros);
  const contractMicros = isFlat ? campaign.unit_price_micros : null;
  const budgetProgress = isFlat
    ? campaign.budget_micros > 0
      ? clamp(campaign.unit_price_micros / campaign.budget_micros, 0, 1)
      : 0
    : campaign.budget_micros > 0
      ? clamp(campaign.spent_micros / campaign.budget_micros, 0, 1)
      : 0;
  const flatBooked = isFlat && (campaign.status === 'active' || campaign.status === 'paused');
  const revenueMicros = isFlat ? (flatBooked ? campaign.unit_price_micros : 0) : campaign.spent_micros;
  const topics = parseJsonArray(campaign.topics_json, []);

  return {
    id: campaign.id,
    name: campaign.name,
    objective: campaign.objective,
    status: campaign.status,
    placement: campaign.placement,
    target_devices: parseJsonArray(campaign.target_devices_json, ['desktop', 'mobile']),
    topics,
    topic_labels: topicLabels(topics),
    billing_model: campaign.billing_model,
    weight: campaign.weight,
    advertiser: {
      id: campaign.advertiser_id,
      name: campaign.advertiser_name,
      contact: campaign.advertiser_contact,
    },
    creative: creative
      ? {
          id: creative.id,
          title: creative.title,
          description: creative.description,
          cta_text: creative.cta_text,
          landing_url: creative.landing_url,
          icon_url: creative.icon_url,
          image_url: creative.image_url,
          review_status: creative.review_status,
          review_note: creative.review_note,
          updated_at: toIso(creative.updated_at),
        }
      : {
          id: '',
          title: '',
          description: '',
          cta_text: '',
          landing_url: '',
          icon_url: null,
          image_url: null,
          review_status: 'pending',
          review_note: '',
          updated_at: toIso(campaign.updated_at),
        },
    budget_micros: campaign.budget_micros,
    spent_micros: campaign.spent_micros,
    unit_price_micros: campaign.unit_price_micros,
    remaining_micros: remaining,
    contract_micros: contractMicros,
    budget_progress: budgetProgress,
    revenue_micros: revenueMicros,
    start_at: toIso(campaign.start_at),
    end_at: toIso(campaign.end_at),
    start_date: campaign.start_date,
    end_date: campaign.end_date,
    flight_days: flightDaysInclusive(campaign.start_date, campaign.end_date),
    in_flight: now >= campaign.start_at && now <= campaign.end_at,
    stats: {
      impressions,
      clicks,
      ctr: impressions > 0 ? clicks / impressions : 0,
      cost_micros: Number(impressionStats.cost ?? 0) + Number(clickStats.cost ?? 0),
    },
    estimates: estimateForCampaign(campaign),
    review_note: campaign.review_note,
    created_at: toIso(campaign.created_at),
    updated_at: toIso(campaign.updated_at),
  };
}

export function getCampaignView(db: Db, id: string, now: number): CampaignView {
  const row = getCampaignJoinRow(db, id);
  if (!row) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');
  return buildCampaignView(db, row, now);
}

export function listCampaignViews(db: Db, now: number, status?: CampaignStatus): CampaignView[] {
  const rows = db.prepare(`
    SELECT c.*, a.name AS advertiser_name, a.contact AS advertiser_contact
    FROM campaigns c
    JOIN advertisers a ON a.id = c.advertiser_id
    ORDER BY
      CASE c.status
        WHEN 'pending_review' THEN 0
        WHEN 'active' THEN 1
        WHEN 'paused' THEN 2
        WHEN 'exhausted' THEN 3
        WHEN 'rejected' THEN 4
        ELSE 5
      END,
      c.created_at DESC
  `).all() as unknown as CampaignWithAdvertiserRow[];
  const filtered = status ? rows.filter((row) => row.status === status) : rows;
  return filtered.map((row) => buildCampaignView(db, row, now));
}

export function getOverview(db: Db, now: number): Overview {
  const campaigns = listCampaignViews(db, now);

  const requestRows = db.prepare('SELECT outcome, COUNT(*) AS count FROM ad_requests GROUP BY outcome').all() as Array<{
    outcome: string;
    count: number;
  }>;
  const requestCounts: Record<string, number> = { paid: 0, house: 0, none: 0 };
  for (const row of requestRows) requestCounts[row.outcome] = Number(row.count ?? 0);
  const totalRequests = requestCounts.paid + requestCounts.house + requestCounts.none;

  const impressionRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN campaign_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS paid,
      COALESCE(SUM(CASE WHEN house_ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS house,
      COALESCE(SUM(CASE WHEN personalized = 1 THEN 1 ELSE 0 END), 0) AS personalized
    FROM impressions
  `).get() as { total: number; paid: number; house: number; personalized: number };

  const clickRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN campaign_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS paid,
      COALESCE(SUM(CASE WHEN house_ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS house
    FROM clicks
  `).get() as { total: number; paid: number; house: number };

  const paidImpressions = Number(impressionRow.paid ?? 0);
  const paidClicks = Number(clickRow.paid ?? 0);
  const totalImpressions = Number(impressionRow.total ?? 0);
  const personalizedImpressions = Number(impressionRow.personalized ?? 0);
  const usageRevenue = campaigns
    .filter((campaign) => campaign.billing_model !== 'flat')
    .reduce((sum, campaign) => sum + campaign.revenue_micros, 0);
  const flatRevenue = campaigns
    .filter((campaign) => campaign.billing_model === 'flat')
    .reduce((sum, campaign) => sum + campaign.revenue_micros, 0);

  const houseRow = db.prepare('SELECT * FROM house_ads ORDER BY created_at ASC LIMIT 1').get() as unknown as
    | HouseAdRow
    | undefined;

  return {
    summary: {
      total_requests: totalRequests,
      paid_serves: requestCounts.paid,
      house_serves: requestCounts.house,
      unfilled_requests: requestCounts.none,
      fill_rate: totalRequests > 0 ? requestCounts.paid / totalRequests : 0,
      paid_impressions: paidImpressions,
      house_impressions: Number(impressionRow.house ?? 0),
      total_impressions: totalImpressions,
      personalized_impressions: personalizedImpressions,
      non_personalized_impressions: Math.max(0, totalImpressions - personalizedImpressions),
      paid_clicks: paidClicks,
      house_clicks: Number(clickRow.house ?? 0),
      total_clicks: Number(clickRow.total ?? 0),
      ctr: paidImpressions > 0 ? paidClicks / paidImpressions : 0,
      revenue_micros: usageRevenue + flatRevenue,
      usage_revenue_micros: usageRevenue,
      flat_contract_revenue_micros: flatRevenue,
      pending_review_count: campaigns.filter((campaign) => campaign.status === 'pending_review').length,
      active_campaigns: campaigns.filter((campaign) => campaign.status === 'active').length,
      total_campaigns: campaigns.length,
    },
    campaigns,
    house_ad: houseRow
      ? {
          id: houseRow.id,
          advertiser_name: houseRow.advertiser_name,
          title: houseRow.title,
          description: houseRow.description,
          cta_text: houseRow.cta_text,
          landing_url: houseRow.landing_url,
          enabled: houseRow.enabled === 1,
          weight: houseRow.weight,
        }
      : null,
    rate_card: getRateCardPublic(),
    server_time: toIso(now),
  };
}
