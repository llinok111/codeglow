import { afterEach, describe, expect, it } from 'vitest';
import { addDaysToDateOnly, formatLocalDate } from '../src/server/utils.js';
import { createTestContext, validApplication, type TestContext } from './helpers.js';

let ctx: TestContext | null = null;
afterEach(() => {
  ctx?.close();
  ctx = null;
});

describe('flat contract budget handling (quote vs submit consistency)', () => {
  it('accepts a flat application with an empty or omitted budget and stores the prorated quote as budget', async () => {
    ctx = createTestContext();
    const today = formatLocalDate(ctx.now.value);
    for (const budget of ['', undefined]) {
      const quote = await ctx.api.post('/api/advertise/quote').send({
        billing_model: 'flat',
        budget,
        start_date: today,
        end_date: addDaysToDateOnly(today, 13),
      }).expect(200);
      expect(quote.body.quote.valid).toBe(true);
      expect(quote.body.quote.quote_micros).toBe(187_000_000);

      const res = await ctx.api
        .post('/api/advertise/applications')
        .send(
          validApplication(ctx.now.value, {
            billing_model: 'flat',
            budget: budget ?? '',
            start_date: today,
            end_date: addDaysToDateOnly(today, 13),
          }),
        )
        .expect(201);
      expect(res.body.application.billing_model).toBe('flat');
      expect(res.body.application.budget_micros).toBe(187_000_000);
      expect(res.body.application.unit_price_micros).toBe(187_000_000);
      expect(res.body.quote.quote_micros).toBe(187_000_000);
      expect(res.body.quote.valid).toBe(true);
    }
  });

  it('still rejects flat budgets below the prorated quote and invalid budget strings', async () => {
    ctx = createTestContext();
    const today = formatLocalDate(ctx.now.value);
    const low = await ctx.api
      .post('/api/advertise/applications')
      .send(
        validApplication(ctx.now.value, {
          billing_model: 'flat',
          budget: '100',
          start_date: today,
          end_date: addDaysToDateOnly(today, 13),
        }),
      )
      .expect(400);
    expect(low.body.error.fields.budget).toContain('Flat reference quote');

    const junk = await ctx.api
      .post('/api/advertise/applications')
      .send(
        validApplication(ctx.now.value, {
          billing_model: 'flat',
          budget: 'abc',
          start_date: today,
          end_date: addDaysToDateOnly(today, 13),
        }),
      )
      .expect(400);
    expect(junk.body.error.fields.budget).toBeTruthy();
  });

  it('requires a budget for CPM and CPC applications (empty string or omitted)', async () => {
    ctx = createTestContext();
    const today = formatLocalDate(ctx.now.value);
    for (const billing_model of ['cpm', 'cpc'] as const) {
      const empty = await ctx.api
        .post('/api/advertise/applications')
        .send(
          validApplication(ctx.now.value, {
            billing_model,
            budget: '',
            start_date: today,
            end_date: addDaysToDateOnly(today, 13),
          }),
        )
        .expect(400);
      expect(empty.body.error.fields.budget).toBeTruthy();
    }
  });
});
