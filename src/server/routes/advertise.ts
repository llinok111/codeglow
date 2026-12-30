import { Router } from 'express';
import type { ServerConfig } from '../config.js';
import type { Db } from '../db.js';
import { ApiError } from '../http/errors.js';
import { createRateLimiter } from '../http/rateLimit.js';
import { BILLING_MODELS, computeQuote, getRateCardPublic } from '../rateCard.js';
import { submitApplication } from '../services/campaigns.js';
import { getTopicCatalog } from '../services/topics.js';
import type { BillingModel } from '../types.js';
import { formatDateOnlyInOffset, formatLocalDate, isValidDateOnly, parseBudgetUsd, parseTzOffsetMinutes } from '../utils.js';

export interface AdvertiseRouteDeps {
  db: Db;
  config: ServerConfig;
  now: () => number;
}

export function createAdvertiseRouter(deps: AdvertiseRouteDeps): Router {
  const router = Router();
  const { config, now } = deps;

  router.use(
    createRateLimiter(
      { windowMs: config.rateLimitWindowMs, max: config.rateLimitPublicMax, bucket: 'advertise' },
      now,
    ),
  );

  router.get('/rate-card', (_req, res) => {
    res.json({ rate_card: getRateCardPublic() });
  });

  router.get('/topics', (_req, res) => {
    res.json({ topics: getTopicCatalog() });
  });

  router.post('/quote', (req, res) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<string, unknown>;
    const billingRaw = typeof body.billing_model === 'string' ? body.billing_model : '';
    if (!BILLING_MODELS.includes(billingRaw as BillingModel)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Select a valid billing model', {
        billing_model: 'Billing model must be cpm, cpc, or flat',
      });
    }
    const billingModel = billingRaw as BillingModel;
    const startDate = typeof body.start_date === 'string' ? body.start_date.trim() : '';
    const endDate = typeof body.end_date === 'string' ? body.end_date.trim() : '';

    let budgetMicros: number | null = null;
    let budgetError: string | null = null;
    if (body.budget !== undefined && body.budget !== null && body.budget !== '') {
      const parsed = parseBudgetUsd(body.budget);
      if (parsed.ok) {
        budgetMicros = parsed.micros;
      } else {
        budgetError = parsed.message;
      }
    }

    const tzOffset = parseTzOffsetMinutes(body.tz_offset_minutes);
    const quote = computeQuote({
      billingModel,
      budgetMicros,
      startDate,
      endDate,
      todayDate:
        tzOffset !== null ? formatDateOnlyInOffset(now(), tzOffset) : formatLocalDate(now()),
    });
    if (budgetError) {
      quote.errors.budget = budgetError;
      quote.valid = false;
    }
    if (!isValidDateOnly(startDate) && !quote.errors.start_date) {
      quote.errors.start_date = 'Select a valid start date';
      quote.valid = false;
    }
    res.json({ quote });
  });

  router.post('/applications', (req, res) => {
    const result = submitApplication(deps.db, req.body, now());
    res.status(201).json({ application: result.campaign, quote: result.quote });
  });

  return router;
}
