import type { BillingModel } from './types.js';
import { flightDaysInclusive, isValidDateOnly, MICROS_PER_USD, microsToUsd } from './utils.js';

export const BENCHMARK_CTR = 0.015;
export const MAX_FLIGHT_DAYS = 365;

export const RATE_CARD = {
  currency: 'USD',
  cpm: {
    billing_model: 'cpm' as const,
    name: 'CPM · per 1,000 impressions',
    description: 'Billed per impression: $4.00 per 1,000 impressions',
    unit_price_micros: 4_000_000,
    unit_label: 'per 1,000 impressions',
    min_budget_micros: 40_000_000,
  },
  cpc: {
    billing_model: 'cpc' as const,
    name: 'CPC · per click',
    description: 'Billed per valid click: $0.40 per click',
    unit_price_micros: 400_000,
    unit_label: 'per click',
    min_budget_micros: 25_000_000,
  },
  flat: {
    billing_model: 'flat' as const,
    name: 'Flat · 30-day contract',
    description: 'Fixed contract price, prorated from $399.00 per 30 days; no per-impression or per-click charges',
    monthly_micros: 399_000_000,
    period_days: 30,
    unit_label: 'per 30 days',
  },
} as const;

export const BILLING_MODELS: BillingModel[] = ['cpm', 'cpc', 'flat'];

export function getRateCardPublic() {
  return {
    currency: RATE_CARD.currency,
    benchmark_ctr: BENCHMARK_CTR,
    max_flight_days: MAX_FLIGHT_DAYS,
    plans: [RATE_CARD.cpm, RATE_CARD.cpc, RATE_CARD.flat].map((plan) => ({
      ...plan,
      unit_price_usd: microsToUsd('unit_price_micros' in plan ? plan.unit_price_micros : plan.monthly_micros),
      min_budget_usd:
        'min_budget_micros' in plan ? microsToUsd(plan.min_budget_micros) : microsToUsd(plan.monthly_micros),
    })),
  };
}

export function flatQuoteMicros(days: number): number {
  const usd = Math.ceil(
    (RATE_CARD.flat.monthly_micros * days) / RATE_CARD.flat.period_days / MICROS_PER_USD,
  );
  return usd * MICROS_PER_USD;
}

export interface QuoteInput {
  billingModel: BillingModel;
  budgetMicros?: number | null;
  startDate: string;
  endDate: string;
  todayDate?: string;
}

export interface QuoteResult {
  billing_model: BillingModel;
  currency: 'USD';
  flight_days: number;
  unit_price_micros: number;
  quote_micros: number;
  budget_micros: number | null;
  minimum_budget_micros: number;
  suggested_budget_micros: number | null;
  estimated_impressions: number;
  estimated_clicks: number;
  benchmark_ctr: number;
  valid: boolean;
  errors: Record<string, string>;
}

export function computeQuote(input: QuoteInput): QuoteResult {
  const errors: Record<string, string> = {};
  const { billingModel, budgetMicros, startDate, endDate, todayDate } = input;

  let flightDays = 0;
  if (!isValidDateOnly(startDate)) {
    errors.start_date = 'Select a valid start date';
  }
  if (!isValidDateOnly(endDate)) {
    errors.end_date = 'Select a valid end date';
  }
  if (!errors.start_date && !errors.end_date) {
    flightDays = flightDaysInclusive(startDate, endDate);
    if (flightDays < 1) {
      errors.end_date = 'End date cannot be earlier than start date';
    } else if (flightDays > MAX_FLIGHT_DAYS) {
      errors.end_date = `Flight length cannot exceed ${MAX_FLIGHT_DAYS} days`;
    }
  }
  if (todayDate && !errors.start_date && startDate < todayDate) {
    errors.start_date = 'Start date cannot be earlier than today';
  }
  if (todayDate && !errors.end_date && endDate < todayDate) {
    errors.end_date = 'End date cannot be earlier than today';
  }

  const hasBudget = typeof budgetMicros === 'number' && Number.isFinite(budgetMicros) && budgetMicros > 0;
  if (!hasBudget && billingModel !== 'flat') {
    errors.budget = 'Enter a budget amount';
  }

  let unitPriceMicros = 0;
  let quoteMicros = 0;
  let minimumBudgetMicros = 0;
  let suggestedBudgetMicros: number | null = null;
  let estimatedImpressions = 0;
  let estimatedClicks = 0;

  if (billingModel === 'cpm') {
    unitPriceMicros = RATE_CARD.cpm.unit_price_micros;
    minimumBudgetMicros = RATE_CARD.cpm.min_budget_micros;
    if (hasBudget) {
      if (budgetMicros! < minimumBudgetMicros) {
        errors.budget = `Minimum CPM budget is $${microsToUsd(minimumBudgetMicros).toFixed(2)}`;
      } else {
        quoteMicros = budgetMicros!;
        estimatedImpressions = Math.floor((quoteMicros * 1000) / unitPriceMicros);
        estimatedClicks = Math.round(estimatedImpressions * BENCHMARK_CTR);
      }
    }
  } else if (billingModel === 'cpc') {
    unitPriceMicros = RATE_CARD.cpc.unit_price_micros;
    minimumBudgetMicros = RATE_CARD.cpc.min_budget_micros;
    if (hasBudget) {
      if (budgetMicros! < minimumBudgetMicros) {
        errors.budget = `Minimum CPC budget is $${microsToUsd(minimumBudgetMicros).toFixed(2)}`;
      } else {
        quoteMicros = budgetMicros!;
        estimatedClicks = Math.floor(quoteMicros / unitPriceMicros);
        estimatedImpressions = Math.round(estimatedClicks / BENCHMARK_CTR);
      }
    }
  } else {
    // flat
    if (flightDays >= 1 && flightDays <= MAX_FLIGHT_DAYS) {
      quoteMicros = flatQuoteMicros(flightDays);
      unitPriceMicros = quoteMicros;
      minimumBudgetMicros = quoteMicros;
      suggestedBudgetMicros = quoteMicros;
      if (hasBudget && budgetMicros! < quoteMicros) {
        errors.budget = `Flat reference quote is $${microsToUsd(quoteMicros).toFixed(2)} for ${flightDays} days; budget cannot be lower than that`;
      }
      const exposureBudget = quoteMicros;
      estimatedImpressions = Math.floor((exposureBudget * 1000) / RATE_CARD.cpm.unit_price_micros);
      estimatedClicks = Math.round(estimatedImpressions * BENCHMARK_CTR);
    }
  }

  return {
    billing_model: billingModel,
    currency: 'USD',
    flight_days: flightDays > 0 ? flightDays : 0,
    unit_price_micros: unitPriceMicros,
    quote_micros: quoteMicros,
    budget_micros: hasBudget ? budgetMicros! : null,
    minimum_budget_micros: minimumBudgetMicros,
    suggested_budget_micros: suggestedBudgetMicros,
    estimated_impressions: estimatedImpressions,
    estimated_clicks: estimatedClicks,
    benchmark_ctr: BENCHMARK_CTR,
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function estimateForCampaign(campaign: {
  billing_model: BillingModel;
  budget_micros: number;
  unit_price_micros: number;
}): { estimated_impressions: number; estimated_clicks: number } {
  if (campaign.billing_model === 'cpm') {
    const impressions = campaign.unit_price_micros > 0
      ? Math.floor((campaign.budget_micros * 1000) / campaign.unit_price_micros)
      : 0;
    return { estimated_impressions: impressions, estimated_clicks: Math.round(impressions * BENCHMARK_CTR) };
  }
  if (campaign.billing_model === 'cpc') {
    const clicks = campaign.unit_price_micros > 0
      ? Math.floor(campaign.budget_micros / campaign.unit_price_micros)
      : 0;
    return { estimated_impressions: Math.round(clicks / BENCHMARK_CTR), estimated_clicks: clicks };
  }
  const impressions = Math.floor((campaign.unit_price_micros * 1000) / RATE_CARD.cpm.unit_price_micros);
  return { estimated_impressions: impressions, estimated_clicks: Math.round(impressions * BENCHMARK_CTR) };
}
