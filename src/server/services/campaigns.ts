import type { Db } from '../db.js';
import { withTransaction } from '../db.js';
import { ApiError } from '../http/errors.js';
import { BILLING_MODELS, computeQuote, type QuoteResult } from '../rateCard.js';
import type { BillingModel, CampaignRow, CampaignStatus } from '../types.js';
import {
  cleanText,
  endOfDayInOffset,
  formatDateOnlyInOffset,
  formatLocalDate,
  isValidDateOnly,
  isValidHttpUrl,
  localEndOfDay,
  localStartOfDay,
  makeId,
  parseBudgetUsd,
  parseTzOffsetMinutes,
  startOfDayInOffset,
} from '../utils.js';
import { getCampaignView, type CampaignView } from './reporting.js';
import { normalizeCampaignTopics } from './topics.js';

export const PUBLIC_PLACEMENT = 'chat_top_banner';
export const DEFAULT_CAMPAIGN_WEIGHT = 3;

function asRecord(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return {};
  return body as Record<string, unknown>;
}

function rawString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

export interface ApplicationResult {
  campaign: CampaignView;
  quote: QuoteResult;
}

export function submitApplication(db: Db, body: unknown, now: number): ApplicationResult {
  const input = asRecord(body);
  const errors: Record<string, string> = {};

  const advertiserName = cleanText(input.advertiser_name);
  if (advertiserName.length < 2 || advertiserName.length > 40) {
    errors.advertiser_name = 'Advertiser name must be 2–40 characters';
  }

  const contact = cleanText(input.contact);
  const emailLike = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact);
  const phoneLike = /^\+?\d[\d\s-]{5,19}$/.test(contact);
  if (contact.length < 5 || contact.length > 80 || (!emailLike && !phoneLike)) {
    errors.contact = 'Enter a valid email address or phone number so we can reach you about the review';
  }

  const objective = cleanText(input.objective);
  if (objective.length < 2 || objective.length > 80) {
    errors.objective = 'Describe your campaign objective (2–80 characters)';
  }

  const billingRaw = rawString(input, 'billing_model');
  const billingModel = BILLING_MODELS.includes(billingRaw as BillingModel) ? (billingRaw as BillingModel) : null;
  if (!billingModel) {
    errors.billing_model = 'Select a billing model (CPM / CPC / Flat)';
  }

  const budgetRaw = input.budget;
  const budgetMissing =
    budgetRaw === undefined ||
    budgetRaw === null ||
    (typeof budgetRaw === 'string' && budgetRaw.trim() === '');
  let budgetMicros: number | null = null;
  if (budgetMissing) {
    // Flat contracts can omit the budget in the quote; the prorated quote becomes the budget.
    if (billingModel !== 'flat') errors.budget = 'Enter a budget amount';
  } else {
    const budgetParsed = parseBudgetUsd(budgetRaw);
    if (!budgetParsed.ok) {
      errors.budget = budgetParsed.message;
    } else {
      budgetMicros = budgetParsed.micros;
    }
  }

  const startDate = rawString(input, 'start_date').trim();
  const endDate = rawString(input, 'end_date').trim();
  if (!isValidDateOnly(startDate)) errors.start_date = 'Select a valid start date';
  if (!isValidDateOnly(endDate)) errors.end_date = 'Select a valid end date';

  const title = cleanText(input.title);
  if (title.length < 2 || title.length > 40) {
    errors.title = 'Ad headline must be 2–40 characters';
  }

  const description = cleanText(input.description);
  if (description.length < 6 || description.length > 120) {
    errors.description = 'Ad description must be 6–120 characters';
  }

  const ctaText = cleanText(input.cta_text);
  if (ctaText.length < 2 || ctaText.length > 12) {
    errors.cta_text = 'CTA text must be 2–12 characters';
  }

  const landingUrl = rawString(input, 'landing_url').trim();
  if (!isValidHttpUrl(landingUrl)) {
    errors.landing_url = 'Landing page URL must be a valid http:// or https:// address';
  }

  const iconUrlRaw = rawString(input, 'icon_url').trim();
  if (iconUrlRaw.length > 0 && !isValidHttpUrl(iconUrlRaw)) {
    errors.icon_url = 'Icon URL must be a valid http:// or https:// address';
  }
  const imageUrlRaw = rawString(input, 'image_url').trim();
  if (imageUrlRaw.length > 0 && !isValidHttpUrl(imageUrlRaw)) {
    errors.image_url = 'Image URL must be a valid http:// or https:// address';
  }

  const campaignNameInput = cleanText(input.campaign_name);
  if (campaignNameInput.length > 60) {
    errors.campaign_name = 'Campaign name cannot exceed 60 characters';
  }

  const topicsResult = normalizeCampaignTopics(input.topics);
  if (!topicsResult.ok) {
    errors.topics = topicsResult.message;
  }
  const topics = topicsResult.ok ? topicsResult.topics : [];

  // The advertiser's calendar days are validated and converted to flight timestamps in their
  // own UTC offset when the browser sends one, so "today" means today for the advertiser even
  // when the server runs in UTC. Without an offset the server's local timezone is used.
  const tzOffset = parseTzOffsetMinutes(input.tz_offset_minutes);
  const todayDate = tzOffset !== null ? formatDateOnlyInOffset(now, tzOffset) : formatLocalDate(now);

  let quote: QuoteResult | null = null;
  if (billingModel) {
    quote = computeQuote({
      billingModel,
      budgetMicros,
      startDate,
      endDate,
      todayDate,
    });
    for (const [field, message] of Object.entries(quote.errors)) {
      if (!errors[field]) errors[field] = message;
    }
  }

  if (Object.keys(errors).length > 0 || !billingModel || !quote) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Please check the form fields', errors);
  }

  const effectiveBudgetMicros = budgetMicros ?? quote.quote_micros;
  const startAt = tzOffset !== null ? startOfDayInOffset(startDate, tzOffset) : localStartOfDay(startDate);
  const endAt = tzOffset !== null ? endOfDayInOffset(endDate, tzOffset) : localEndOfDay(endDate);
  const advertiserId = makeId('adv');
  const campaignId = makeId('cmp');
  const creativeId = makeId('cr');
  const campaignName = (campaignNameInput || `${advertiserName} · ${title}`).slice(0, 60);

  withTransaction(db, () => {
    db.prepare('INSERT INTO advertisers (id, name, contact, created_at) VALUES (?, ?, ?, ?)')
      .run(advertiserId, advertiserName, contact, now);
    db.prepare(`
      INSERT INTO campaigns (
        id, advertiser_id, name, objective, placement, target_devices_json, topics_json, billing_model,
        budget_micros, spent_micros, unit_price_micros, weight, start_at, end_at, start_date, end_date,
        status, review_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'pending_review', '', ?, ?)
    `).run(
      campaignId, advertiserId, campaignName, objective, PUBLIC_PLACEMENT,
      JSON.stringify(['desktop', 'mobile']), JSON.stringify(topics), billingModel, effectiveBudgetMicros,
      quote.unit_price_micros, DEFAULT_CAMPAIGN_WEIGHT,
      startAt, endAt, startDate, endDate, now, now,
    );
    db.prepare(`
      INSERT INTO creatives (
        id, campaign_id, title, description, cta_text, landing_url, icon_url, image_url,
        review_status, review_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?, ?)
    `).run(
      creativeId, campaignId, title, description, ctaText, landingUrl,
      iconUrlRaw || null, imageUrlRaw || null, now, now,
    );
  });

  return {
    campaign: getCampaignView(db, campaignId, now),
    quote: quote!,
  };
}

interface ActivationBlocker {
  code: string;
  message: string;
}

function activationBlocker(db: Db, campaign: CampaignRow, now: number): ActivationBlocker | null {
  const approved = db.prepare(`
    SELECT COUNT(*) AS count FROM creatives WHERE campaign_id = ? AND review_status = 'approved'
  `).get(campaign.id) as { count: number };
  if (Number(approved.count ?? 0) === 0) {
    return { code: 'NO_APPROVED_CREATIVE', message: 'No approved creative yet; the campaign cannot be activated' };
  }
  if (now > campaign.end_at) {
    return { code: 'FLIGHT_ENDED', message: 'The flight has already ended and the campaign cannot be activated' };
  }
  if (campaign.billing_model !== 'flat' && campaign.budget_micros - campaign.spent_micros <= 0) {
    return { code: 'BUDGET_EXHAUSTED', message: 'The budget is exhausted and the campaign cannot be activated' };
  }
  return null;
}

export interface ReviewResult {
  campaign: CampaignView;
  activated: boolean;
  notice: string | null;
}

export function reviewCampaign(db: Db, id: string, body: unknown, now: number): ReviewResult {
  const input = asRecord(body);
  const decision = rawString(input, 'decision');
  if (decision !== 'approve' && decision !== 'reject') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Review decision must be approve or reject', {
      decision: 'decision must be approve or reject',
    });
  }
  const note = cleanText(input.note, { max: 300 });
  if (decision === 'reject' && note.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'A reason is required when rejecting an application', {
      note: 'Enter a rejection reason',
    });
  }
  const autoActivate = input.auto_activate !== false;

  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as unknown as CampaignRow | undefined;
  if (!campaign) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');
  if (campaign.status !== 'pending_review' && campaign.status !== 'rejected') {
    throw new ApiError(409, 'INVALID_STATE', 'Only pending or rejected campaigns can be reviewed');
  }

  let activated = false;
  let notice: string | null = null;

  withTransaction(db, () => {
    if (decision === 'reject') {
      db.prepare("UPDATE creatives SET review_status = 'rejected', review_note = ?, updated_at = ? WHERE campaign_id = ?")
        .run(note, now, id);
      db.prepare("UPDATE campaigns SET status = 'rejected', review_note = ?, updated_at = ? WHERE id = ?")
        .run(note, now, id);
      return;
    }

    db.prepare("UPDATE creatives SET review_status = 'approved', review_note = ?, updated_at = ? WHERE campaign_id = ?")
      .run(note, now, id);

    let nextStatus: CampaignStatus = 'pending_review';
    if (autoActivate) {
      const blocker = activationBlocker(db, campaign, now);
      if (blocker) {
        notice = `${blocker.message}. Kept in pending review.`;
      } else {
        nextStatus = 'active';
        activated = true;
      }
    }
    db.prepare('UPDATE campaigns SET status = ?, review_note = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, note, now, id);
  });

  return { campaign: getCampaignView(db, id, now), activated, notice };
}

export function activateCampaign(db: Db, id: string, now: number): CampaignView {
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as unknown as CampaignRow | undefined;
  if (!campaign) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');

  if (campaign.status === 'active') return getCampaignView(db, id, now);
  if (campaign.status === 'rejected') {
    throw new ApiError(409, 'INVALID_STATE', 'This application was rejected; review and approve it first');
  }
  if (campaign.status === 'exhausted') {
    throw new ApiError(409, 'BUDGET_EXHAUSTED', 'The budget is exhausted and the campaign cannot be activated');
  }
  if (campaign.status !== 'pending_review' && campaign.status !== 'paused' && campaign.status !== 'draft') {
    throw new ApiError(409, 'INVALID_STATE', 'The campaign cannot be activated in its current state');
  }

  const blocker = activationBlocker(db, campaign, now);
  if (blocker) {
    if (blocker.code === 'BUDGET_EXHAUSTED' && campaign.status !== 'paused') {
      db.prepare("UPDATE campaigns SET status = 'exhausted', updated_at = ? WHERE id = ?").run(now, id);
    }
    throw new ApiError(409, blocker.code, blocker.message);
  }

  db.prepare("UPDATE campaigns SET status = 'active', updated_at = ? WHERE id = ?").run(now, id);
  return getCampaignView(db, id, now);
}

export function pauseCampaign(db: Db, id: string, now: number): CampaignView {
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as unknown as CampaignRow | undefined;
  if (!campaign) throw new ApiError(404, 'CAMPAIGN_NOT_FOUND', 'Ad campaign not found');
  if (campaign.status !== 'active') {
    throw new ApiError(409, 'INVALID_STATE', 'Only active campaigns can be paused');
  }
  db.prepare("UPDATE campaigns SET status = 'paused', updated_at = ? WHERE id = ?").run(now, id);
  return getCampaignView(db, id, now);
}
