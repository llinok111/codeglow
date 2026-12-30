import { afterEach, describe, expect, it } from 'vitest';
import { seedIfEmpty } from '../src/server/seed.js';
import { addDaysToDateOnly, formatLocalDate } from '../src/server/utils.js';
import {
  ADMIN_AUTH,
  campaignRow,
  countRows,
  createTestContext,
  creativeRow,
  insertCampaign,
  insertConsent,
  insertHouseAd,
  validApplication,
  FIXED_NOW,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;

afterEach(() => {
  ctx?.close();
});

function today(): string {
  return formatLocalDate(FIXED_NOW);
}

function serveSession(sessionId: string) {
  insertConsent(ctx.db, sessionId, ctx.now.value, false);
  return ctx.api.get('/api/ads/serve').query({
    placement: 'chat_top_banner',
    session_id: sessionId,
    device: 'desktop',
  });
}

describe('Rate card, USD pricing, and topic catalog', () => {
  it('exposes the USD rate card ($4.00 CPM, $0.40 CPC, $399 flat / 30 days) and minimum budgets', async () => {
    ctx = createTestContext();
    const res = await ctx.api.get('/api/advertise/rate-card').expect(200);
    expect(res.body.rate_card.currency).toBe('USD');
    const plans = Object.fromEntries(
      res.body.rate_card.plans.map((plan: { billing_model: string }) => [plan.billing_model, plan]),
    );
    expect(plans.cpm).toMatchObject({ unit_price_micros: 4_000_000, min_budget_micros: 40_000_000, unit_price_usd: 4 });
    expect(plans.cpc).toMatchObject({ unit_price_micros: 400_000, min_budget_micros: 25_000_000, unit_price_usd: 0.4 });
    expect(plans.flat).toMatchObject({ monthly_micros: 399_000_000, period_days: 30 });
  });

  it('exposes a developer topic catalog of 20–30 allowlisted topics including the required examples', async () => {
    ctx = createTestContext();
    const res = await ctx.api.get('/api/advertise/topics').expect(200);
    const keys = res.body.topics.map((topic: { key: string }) => topic.key);
    expect(keys.length).toBeGreaterThanOrEqual(20);
    expect(keys.length).toBeLessThanOrEqual(30);
    for (const required of ['databases', 'frontend', 'backend', 'cloud', 'devops', 'api', 'security', 'mobile', 'ai-ml', 'testing', 'domain-hosting', 'design-icons', 'career', 'learning']) {
      expect(keys).toContain(required);
    }
    for (const topic of res.body.topics) {
      expect(typeof topic.label).toBe('string');
      expect(topic.label.length).toBeGreaterThan(0);
    }
  });
});

describe('POST /api/advertise/quote — USD quotes and estimates', () => {
  it('CPM: quote equals budget; estimated impressions = budget / $4 per 1,000; clicks at 1.5% CTR', async () => {
    ctx = createTestContext();
    const res = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 500,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 14),
    }).expect(200);
    expect(res.body.quote).toMatchObject({
      billing_model: 'cpm',
      currency: 'USD',
      flight_days: 15,
      unit_price_micros: 4_000_000,
      quote_micros: 500_000_000,
      budget_micros: 500_000_000,
      minimum_budget_micros: 40_000_000,
      estimated_impressions: 125_000,
      estimated_clicks: 1875,
      benchmark_ctr: 0.015,
      valid: true,
    });
    expect(res.body.quote.errors).toEqual({});
  });

  it('CPC: quote equals budget; estimated clicks = budget / $0.40; impressions inferred at 1.5% CTR', async () => {
    ctx = createTestContext();
    const res = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpc',
      budget: 300,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 9),
    }).expect(200);
    expect(res.body.quote).toMatchObject({
      billing_model: 'cpc',
      currency: 'USD',
      flight_days: 10,
      unit_price_micros: 400_000,
      quote_micros: 300_000_000,
      estimated_clicks: 750,
      estimated_impressions: 50_000,
      valid: true,
    });
  });

  it('flat: prorated from $399 / 30 days, rounded up to whole dollars; budgets below the quote are rejected', async () => {
    ctx = createTestContext();
    const thirtyDays = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'flat',
      budget: 399,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 29),
    }).expect(200);
    expect(thirtyDays.body.quote).toMatchObject({
      billing_model: 'flat',
      currency: 'USD',
      flight_days: 30,
      quote_micros: 399_000_000,
      unit_price_micros: 399_000_000,
      minimum_budget_micros: 399_000_000,
      suggested_budget_micros: 399_000_000,
      estimated_impressions: 99_750,
      estimated_clicks: 1496,
      valid: true,
    });

    const fourteenDays = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'flat',
      budget: 187,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 13),
    }).expect(200);
    expect(fourteenDays.body.quote).toMatchObject({
      flight_days: 14,
      quote_micros: 187_000_000,
      unit_price_micros: 187_000_000,
      valid: true,
    });

    const noBudget = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'flat',
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 13),
    }).expect(200);
    expect(noBudget.body.quote).toMatchObject({
      quote_micros: 187_000_000,
      suggested_budget_micros: 187_000_000,
      valid: true,
    });

    const tooLow = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'flat',
      budget: 180,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 13),
    }).expect(200);
    expect(tooLow.body.quote.valid).toBe(false);
    expect(tooLow.body.quote.errors.budget).toContain('187.00');
  });

  it('quote validation: minimum budgets ($40 CPM / $25 CPC), date order, past dates, invalid billing model', async () => {
    ctx = createTestContext();
    const lowCpm = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 20,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 3),
    }).expect(200);
    expect(lowCpm.body.quote.valid).toBe(false);
    expect(lowCpm.body.quote.errors.budget).toContain('Minimum CPM budget');
    expect(lowCpm.body.quote.errors.budget).toContain('40.00');

    const lowCpc = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpc',
      budget: 20,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 3),
    }).expect(200);
    expect(lowCpc.body.quote.valid).toBe(false);
    expect(lowCpc.body.quote.errors.budget).toContain('Minimum CPC budget');
    expect(lowCpc.body.quote.errors.budget).toContain('25.00');

    const reversed = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 100,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), -1),
    }).expect(200);
    expect(reversed.body.quote.valid).toBe(false);
    expect(reversed.body.quote.errors.end_date).toBeTruthy();

    const past = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpm',
      budget: 100,
      start_date: addDaysToDateOnly(today(), -1),
      end_date: addDaysToDateOnly(today(), 5),
    }).expect(200);
    expect(past.body.quote.valid).toBe(false);
    expect(past.body.quote.errors.start_date).toContain('earlier than today');

    const badModel = await ctx.api.post('/api/advertise/quote').send({
      billing_model: 'cpa',
      budget: 100,
      start_date: today(),
      end_date: addDaysToDateOnly(today(), 5),
    }).expect(400);
    expect(badModel.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/advertise/applications — direct-sold order intake', () => {
  it('submits into pending_review; not served until approved and activated', async () => {
    ctx = createTestContext();
    const payload = validApplication(ctx.now.value);
    const res = await ctx.api.post('/api/advertise/applications').send(payload).expect(201);
    const application = res.body.application;
    expect(application).toMatchObject({
      status: 'pending_review',
      billing_model: 'cpm',
      placement: 'chat_top_banner',
      target_devices: ['desktop', 'mobile'],
      topics: [],
      topic_labels: [],
      budget_micros: 500_000_000,
      unit_price_micros: 4_000_000,
      start_date: payload.start_date,
      end_date: payload.end_date,
      flight_days: 15,
      advertiser: { name: 'Stardust DevTools', contact: 'bd@stardust.example.com' },
      creative: {
        title: payload.title,
        description: payload.description,
        cta_text: payload.cta_text,
        landing_url: payload.landing_url,
        review_status: 'pending',
      },
      estimates: { estimated_impressions: 125_000, estimated_clicks: 1875 },
    });
    expect(res.body.quote).toMatchObject({ valid: true, quote_micros: 500_000_000 });
    expect(countRows(ctx.db, 'campaigns')).toBe(1);

    insertHouseAd(ctx.db, ctx.now.value);
    const beforeReview = await serveSession('sess-before-review').expect(200);
    expect(beforeReview.body.type).toBe('house');
    expect(beforeReview.body.ad.campaign_id).toBeNull();

    const review = await ctx.api
      .post(`/api/admin/campaigns/${application.id}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'approve', note: 'Creative and landing page meet requirements' })
      .expect(200);
    expect(review.body.activated).toBe(true);
    expect(review.body.notice).toBeNull();
    expect(review.body.campaign.status).toBe('active');
    expect(review.body.campaign.creative.review_status).toBe('approved');
    expect(review.body.campaign.review_note).toBe('Creative and landing page meet requirements');

    const afterReview = await serveSession('sess-after-review').expect(200);
    expect(afterReview.body.type).toBe('paid');
    expect(afterReview.body.ad.campaign_id).toBe(application.id);
    expect(afterReview.body.ad.title).toBe(payload.title);

    const paused = await ctx.api
      .post(`/api/admin/campaigns/${application.id}/pause`)
      .set(ADMIN_AUTH)
      .expect(200);
    expect(paused.body.campaign.status).toBe('paused');
    const whilePaused = await serveSession('sess-paused').expect(200);
    expect(whilePaused.body.type).toBe('house');

    const activated = await ctx.api
      .post(`/api/admin/campaigns/${application.id}/activate`)
      .set(ADMIN_AUTH)
      .expect(200);
    expect(activated.body.campaign.status).toBe('active');
    const afterResume = await serveSession('sess-resumed').expect(200);
    expect(afterResume.body.type).toBe('paid');
    expect(afterResume.body.ad.campaign_id).toBe(application.id);
  });

  it('stores topic targeting from the application and validates topic keys and limits', async () => {
    ctx = createTestContext();
    const res = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { topics: ['databases', 'backend', 'databases'] }))
      .expect(201);
    expect(res.body.application.topics).toEqual(['databases', 'backend']);
    expect(res.body.application.topic_labels).toEqual(['Databases', 'Backend']);
    expect(JSON.parse(campaignRow(ctx.db, res.body.application.id).topics_json)).toEqual(['databases', 'backend']);

    const unknown = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { topics: ['databases', 'not-a-topic'] }))
      .expect(400);
    expect(unknown.body.error.fields.topics).toContain('Unknown topic');

    const notArray = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { topics: 'databases' }))
      .expect(400);
    expect(notArray.body.error.fields.topics).toBeTruthy();

    const tooMany = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { topics: ['databases', 'frontend', 'backend', 'cloud', 'devops', 'api'] }))
      .expect(400);
    expect(tooMany.body.error.fields.topics).toContain('at most 5');
  });

  it('supports approving without immediate activation, rejection with a required note, and re-review', async () => {
    ctx = createTestContext();
    const submitted = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { advertiser_name: 'Aurora Terminal', title: 'Aurora Terminal Pro discount' }))
      .expect(201);
    const id = submitted.body.application.id as string;

    const noNote = await ctx.api
      .post(`/api/admin/campaigns/${id}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'reject' })
      .expect(400);
    expect(noNote.body.error.fields.note).toBeTruthy();

    const rejected = await ctx.api
      .post(`/api/admin/campaigns/${id}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'reject', note: 'Landing page does not match the description; please revise and resubmit' })
      .expect(200);
    expect(rejected.body.campaign.status).toBe('rejected');
    expect(rejected.body.campaign.creative.review_status).toBe('rejected');
    expect(rejected.body.campaign.creative.review_note).toBe('Landing page does not match the description; please revise and resubmit');
    expect(creativeRow(ctx.db, id).review_status).toBe('rejected');
    expect(campaignRow(ctx.db, id).status).toBe('rejected');

    const servedRejected = await serveSession('sess-rejected').expect(200);
    expect(servedRejected.body.type).toBe('none');

    const activateRejected = await ctx.api
      .post(`/api/admin/campaigns/${id}/activate`)
      .set(ADMIN_AUTH)
      .expect(409);
    expect(activateRejected.body.error.code).toBe('INVALID_STATE');

    const approvedManual = await ctx.api
      .post(`/api/admin/campaigns/${id}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'approve', note: 'Updated copy verified; approved', auto_activate: false })
      .expect(200);
    expect(approvedManual.body.activated).toBe(false);
    expect(approvedManual.body.campaign.status).toBe('pending_review');
    expect(approvedManual.body.campaign.creative.review_status).toBe('approved');

    const stillNotServed = await serveSession('sess-pending-manual').expect(200);
    expect(stillNotServed.body.type).toBe('none');

    const activated = await ctx.api
      .post(`/api/admin/campaigns/${id}/activate`)
      .set(ADMIN_AUTH)
      .expect(200);
    expect(activated.body.campaign.status).toBe('active');

    const served = await serveSession('sess-approved').expect(200);
    expect(served.body.type).toBe('paid');
    expect(served.body.ad.campaign_id).toBe(id);

    const reviewActive = await ctx.api
      .post(`/api/admin/campaigns/${id}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'approve' })
      .expect(409);
    expect(reviewActive.body.error.code).toBe('INVALID_STATE');
  });

  it('auto-activation keeps pending_review with a notice when the flight ended or the budget is exhausted', async () => {
    ctx = createTestContext();
    const expired = insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_expired_pending',
      status: 'pending_review',
      reviewStatus: 'pending',
      startAt: ctx.now.value - 2 * 86_400_000,
      endAt: ctx.now.value - 86_400_000,
    });
    const res = await ctx.api
      .post(`/api/admin/campaigns/${expired.campaignId}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'approve' })
      .expect(200);
    expect(res.body.activated).toBe(false);
    expect(res.body.campaign.status).toBe('pending_review');
    expect(res.body.notice).toContain('flight has already ended');
    expect(creativeRow(ctx.db, expired.campaignId).review_status).toBe('approved');

    const broke = insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_broke_pending',
      status: 'pending_review',
      reviewStatus: 'pending',
      billingModel: 'cpm',
      budgetMicros: 200_000_000,
      spentMicros: 200_000_000,
    });
    const brokeRes = await ctx.api
      .post(`/api/admin/campaigns/${broke.campaignId}/review`)
      .set(ADMIN_AUTH)
      .send({ decision: 'approve' })
      .expect(200);
    expect(brokeRes.body.activated).toBe(false);
    expect(brokeRes.body.campaign.status).toBe('pending_review');
    expect(brokeRes.body.notice).toContain('budget is exhausted');
    expect(creativeRow(ctx.db, broke.campaignId).review_status).toBe('approved');
  });

  it('validates form fields and returns field-level English errors', async () => {
    ctx = createTestContext();
    const empty = await ctx.api.post('/api/advertise/applications').send({}).expect(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(empty.body.error.fields).sort()).toEqual(
      [
        'advertiser_name',
        'billing_model',
        'budget',
        'contact',
        'cta_text',
        'description',
        'end_date',
        'landing_url',
        'objective',
        'start_date',
        'title',
      ].sort(),
    );

    const lowBudget = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { budget: 20 }))
      .expect(400);
    expect(lowBudget.body.error.fields.budget).toContain('Minimum CPM budget');

    const flatLow = await ctx.api
      .post('/api/advertise/applications')
      .send(
        validApplication(ctx.now.value, {
          billing_model: 'flat',
          budget: 100,
          start_date: today(),
          end_date: addDaysToDateOnly(today(), 13),
        }),
      )
      .expect(400);
    expect(flatLow.body.error.fields.budget).toContain('Flat reference quote');

    const badContact = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { contact: 'not-a-contact' }))
      .expect(400);
    expect(badContact.body.error.fields.contact).toBeTruthy();

    const longTitle = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { title: 'A'.repeat(41) }))
      .expect(400);
    expect(longTitle.body.error.fields.title).toBeTruthy();

    const pastStart = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { start_date: addDaysToDateOnly(today(), -1) }))
      .expect(400);
    expect(pastStart.body.error.fields.start_date).toBeTruthy();

    const tooLongFlight = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { end_date: addDaysToDateOnly(today(), 400) }))
      .expect(400);
    expect(tooLongFlight.body.error.fields.end_date).toContain('365');

    const badBudget = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { budget: '12.345' }))
      .expect(400);
    expect(badBudget.body.error.fields.budget).toBeTruthy();
  });

  it('landing page and icon URLs only allow http/https; rejects javascript:, data:, ftp:, and relative URLs', async () => {
    ctx = createTestContext();
    const badUrls = [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.com/file',
      '//example.com/no-scheme',
      'example.com/no-scheme',
      'http://',
      'https://exa mple.com',
      'file:///C:/Windows/win.ini',
    ];
    for (const landing_url of badUrls) {
      const res = await ctx.api
        .post('/api/advertise/applications')
        .send(validApplication(ctx.now.value, { landing_url }))
        .expect(400);
      expect(res.body.error.fields.landing_url, landing_url).toBeTruthy();
    }

    const badIcon = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { icon_url: 'javascript:alert(1)' }))
      .expect(400);
    expect(badIcon.body.error.fields.icon_url).toBeTruthy();

    const httpOk = await ctx.api
      .post('/api/advertise/applications')
      .send(validApplication(ctx.now.value, { landing_url: 'http://example.com/ok' }))
      .expect(201);
    expect(httpOk.body.application.creative.landing_url).toBe('http://example.com/ok');
    expect(countRows(ctx.db, 'campaigns')).toBe(1);
  });

  it('ad copy is stored as plain text (HTML kept verbatim, never executed); whitespace is normalized', async () => {
    ctx = createTestContext();
    const xssTitle = '<img src=x onerror=alert(1)>';
    const xssDescription = "<script>alert('xss')</script> A plain-text ad description";
    const res = await ctx.api
      .post('/api/advertise/applications')
      .send(
        validApplication(ctx.now.value, {
          title: `  ${xssTitle}  `,
          description: xssDescription,
          cta_text: '  Try\nnow  ',
        }),
      )
      .expect(201);
    expect(res.body.application.creative.title).toBe(xssTitle);
    expect(res.body.application.creative.description).toBe(xssDescription);
    expect(res.body.application.creative.cta_text).toBe('Try now');

    const overview = await ctx.api.get('/api/admin/overview').set(ADMIN_AUTH).expect(200);
    const stored = overview.body.campaigns.find((c: { id: string }) => c.id === res.body.application.id);
    expect(stored.creative.title).toBe(xssTitle);
    expect(stored.creative.description).toBe(xssDescription);
  });
});

describe('Admin authentication and state transitions', () => {
  it('requires the admin token; login validates it; X-Admin-Token also works', async () => {
    ctx = createTestContext();
    const missing = await ctx.api.get('/api/admin/overview').expect(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    const wrong = await ctx.api
      .get('/api/admin/overview')
      .set({ Authorization: 'Bearer wrong-token' })
      .expect(401);
    expect(wrong.body.error.code).toBe('UNAUTHORIZED');

    const wrongLogin = await ctx.api.post('/api/admin/login').send({ token: 'nope' }).expect(401);
    expect(wrongLogin.body.error.code).toBe('INVALID_TOKEN');
    const okLogin = await ctx.api.post('/api/admin/login').send({ token: 'test-admin-token' }).expect(200);
    expect(okLogin.body.ok).toBe(true);

    const viaHeader = await ctx.api
      .get('/api/admin/overview')
      .set('X-Admin-Token', 'test-admin-token')
      .expect(200);
    expect(viaHeader.body.summary.total_campaigns).toBe(0);

    const unknown = await ctx.api.get('/api/admin/campaigns/cmp_missing').set(ADMIN_AUTH).expect(404);
    expect(unknown.body.error.code).toBe('CAMPAIGN_NOT_FOUND');
  });

  it('activation and pause constraints: unapproved cannot activate, non-active cannot pause, unknown returns 404', async () => {
    ctx = createTestContext();
    const pending = insertCampaign(ctx.db, ctx.now.value, { status: 'pending_review', reviewStatus: 'pending' });
    const noCreative = await ctx.api
      .post(`/api/admin/campaigns/${pending.campaignId}/activate`)
      .set(ADMIN_AUTH)
      .expect(409);
    expect(noCreative.body.error.code).toBe('NO_APPROVED_CREATIVE');

    const active = insertCampaign(ctx.db, ctx.now.value, { status: 'active' });
    const paused = await ctx.api
      .post(`/api/admin/campaigns/${active.campaignId}/pause`)
      .set(ADMIN_AUTH)
      .expect(200);
    expect(paused.body.campaign.status).toBe('paused');
    const pauseAgain = await ctx.api
      .post(`/api/admin/campaigns/${active.campaignId}/pause`)
      .set(ADMIN_AUTH)
      .expect(409);
    expect(pauseAgain.body.error.code).toBe('INVALID_STATE');

    const exhausted = insertCampaign(ctx.db, ctx.now.value, {
      status: 'paused',
      billingModel: 'cpm',
      budgetMicros: 200_000_000,
      spentMicros: 200_000_000,
    });
    const cannotActivate = await ctx.api
      .post(`/api/admin/campaigns/${exhausted.campaignId}/activate`)
      .set(ADMIN_AUTH)
      .expect(409);
    expect(cannotActivate.body.error.code).toBe('BUDGET_EXHAUSTED');

    await ctx.api.post('/api/admin/campaigns/cmp_unknown/activate').set(ADMIN_AUTH).expect(404);
    await ctx.api.post('/api/admin/campaigns/cmp_unknown/pause').set(ADMIN_AUTH).expect(404);
  });
});

describe('Seed data and admin dashboard', () => {
  it('seeds 4 demo campaigns + 1 pending application + 1 house ad on first launch and is idempotent', () => {
    ctx = createTestContext({ config: { seed: true } });
    expect(seedIfEmpty(ctx.db, ctx.now.value)).toBe(false);
    expect(countRows(ctx.db, 'campaigns')).toBe(5);

    const rows = ctx.db.prepare('SELECT id, status FROM campaigns ORDER BY id').all() as Array<{
      id: string;
      status: string;
    }>;
    expect(rows).toEqual([
      { id: 'cmp_aurora_pending', status: 'pending_review' },
      { id: 'cmp_domainharbor_cpm', status: 'paused' },
      { id: 'cmp_linecraft_flat', status: 'active' },
      { id: 'cmp_nimbus_cpm', status: 'active' },
      { id: 'cmp_pulse_cpc', status: 'active' },
    ]);

    const house = ctx.db.prepare('SELECT id, enabled FROM house_ads').all() as Array<{ id: string; enabled: number }>;
    expect(house).toEqual([{ id: 'hs_codeglow', enabled: 1 }]);

    const advertisers = ctx.db.prepare('SELECT name FROM advertisers ORDER BY id').all() as Array<{ name: string }>;
    expect(advertisers.map((row) => row.name)).toEqual([
      'Aurora Terminal',
      'Domain Harbor',
      'Linecraft Icons',
      'Nimbus Cloud',
      'Pulse API',
    ]);
  });

  it('seeds unpredictable, already-expired historical tokens that cannot be replayed (D-01)', async () => {
    ctx = createTestContext({ config: { seed: true } });
    const rows = ctx.db
      .prepare("SELECT token, expires_at, created_at FROM ad_requests WHERE outcome = 'paid' LIMIT 50")
      .all() as Array<{ token: string; expires_at: number | null; created_at: number }>;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.token).toMatch(/^sd_[A-Za-z0-9_-]{20,}$/);
      expect(row.token).not.toMatch(/^seed_/);
      expect(row.expires_at).not.toBeNull();
      expect(row.expires_at!).toBeLessThanOrEqual(ctx.now.value);
    }
    const uniqueTokens = ctx.db.prepare('SELECT COUNT(DISTINCT token) AS count FROM ad_requests WHERE outcome = \'paid\'').get() as { count: number };
    expect(Number(uniqueTokens.count)).toBe(11_800);

    const sample = rows[0].token;
    const click = await ctx.api.get(`/api/ads/click/${sample}`).redirects(0).expect(410);
    expect(click.body.error.code).toBe('TOKEN_EXPIRED');
    const imp = await ctx.api.post('/api/ads/impression').send({ token: sample }).expect(410);
    expect(imp.body.error.code).toBe('TOKEN_EXPIRED');

    const predictable = await ctx.api.get('/api/ads/click/seed_pulse_100').redirects(0).expect(404);
    expect(predictable.body.error.code).toBe('INVALID_TOKEN');
    expect(countRows(ctx.db, 'clicks')).toBe(198);
  });

  it('dashboard totals and per-campaign metrics are accurate (impressions, clicks, CTR, spend, progress, fill, revenue)', async () => {
    ctx = createTestContext({ config: { seed: true } });
    const res = await ctx.api.get('/api/admin/overview').set(ADMIN_AUTH).expect(200);
    const { summary, campaigns } = res.body;

    expect(summary.total_requests).toBe(12_400);
    expect(summary.paid_serves).toBe(11_800);
    expect(summary.house_serves).toBe(600);
    expect(summary.unfilled_requests).toBe(0);
    expect(summary.fill_rate).toBeCloseTo(11_800 / 12_400, 10);
    expect(summary.paid_impressions).toBe(11_800);
    expect(summary.total_impressions).toBe(11_800);
    expect(summary.personalized_impressions).toBe(0);
    expect(summary.non_personalized_impressions).toBe(11_800);
    expect(summary.paid_clicks).toBe(198);
    expect(summary.total_clicks).toBe(198);
    expect(summary.ctr).toBeCloseTo(198 / 11_800, 10);
    expect(summary.usage_revenue_micros).toBe(44_800_000);
    expect(summary.flat_contract_revenue_micros).toBe(399_000_000);
    expect(summary.revenue_micros).toBe(443_800_000);
    expect(summary.pending_review_count).toBe(1);
    expect(summary.active_campaigns).toBe(3);
    expect(summary.total_campaigns).toBe(5);

    expect(campaigns[0].id).toBe('cmp_aurora_pending');
    expect(campaigns[0].status).toBe('pending_review');
    expect(campaigns[0].creative.review_status).toBe('pending');
    expect(campaigns[0].stats.impressions).toBe(0);
    expect(campaigns[0].topics).toEqual(['devops', 'cli-tools']);

    const byId = Object.fromEntries(campaigns.map((c: { id: string }) => [c.id, c]));
    expect(byId.cmp_nimbus_cpm).toMatchObject({
      status: 'active',
      billing_model: 'cpm',
      topics: [],
      budget_micros: 200_000_000,
      spent_micros: 16_800_000,
      remaining_micros: 183_200_000,
      revenue_micros: 16_800_000,
      in_flight: true,
      stats: { impressions: 4200, clicks: 84, ctr: 0.02, cost_micros: 16_800_000 },
      estimates: { estimated_impressions: 50_000, estimated_clicks: 750 },
    });
    expect(byId.cmp_nimbus_cpm.budget_progress).toBeCloseTo(0.084, 10);

    expect(byId.cmp_pulse_cpc).toMatchObject({
      billing_model: 'cpc',
      topics: ['api', 'backend'],
      topic_labels: ['API', 'Backend'],
      spent_micros: 21_600_000,
      remaining_micros: 98_400_000,
      revenue_micros: 21_600_000,
      stats: { impressions: 2400, clicks: 54, ctr: 0.0225, cost_micros: 21_600_000 },
      estimates: { estimated_impressions: 20_000, estimated_clicks: 300 },
    });
    expect(byId.cmp_pulse_cpc.budget_progress).toBeCloseTo(0.18, 10);

    expect(byId.cmp_linecraft_flat).toMatchObject({
      billing_model: 'flat',
      topics: [],
      spent_micros: 0,
      remaining_micros: null,
      contract_micros: 399_000_000,
      revenue_micros: 399_000_000,
      stats: { impressions: 3600, clicks: 38 },
      estimates: { estimated_impressions: 99_750, estimated_clicks: 1496 },
    });
    expect(byId.cmp_linecraft_flat.budget_progress).toBe(1);

    expect(byId.cmp_domainharbor_cpm).toMatchObject({
      status: 'paused',
      topics: ['domain-hosting', 'devops'],
      spent_micros: 6_400_000,
      revenue_micros: 6_400_000,
      stats: { impressions: 1600, clicks: 22 },
      estimates: { estimated_impressions: 25_000, estimated_clicks: 375 },
    });
    expect(byId.cmp_domainharbor_cpm.budget_progress).toBeCloseTo(0.064, 10);
    expect(byId.cmp_aurora_pending.revenue_micros).toBe(0);
    expect(res.body.house_ad.id).toBe('hs_codeglow');
    expect(res.body.rate_card.currency).toBe('USD');
  });

  it('admin list supports status filters and rejects invalid status with 400', async () => {
    ctx = createTestContext({ config: { seed: true } });
    const pending = await ctx.api
      .get('/api/admin/campaigns')
      .query({ status: 'pending_review' })
      .set(ADMIN_AUTH)
      .expect(200);
    expect(pending.body.campaigns).toHaveLength(1);
    expect(pending.body.campaigns[0].id).toBe('cmp_aurora_pending');

    const active = await ctx.api
      .get('/api/admin/campaigns')
      .query({ status: 'active' })
      .set(ADMIN_AUTH)
      .expect(200);
    expect(active.body.campaigns.map((c: { id: string }) => c.id).sort()).toEqual([
      'cmp_linecraft_flat',
      'cmp_nimbus_cpm',
      'cmp_pulse_cpc',
    ]);

    const invalid = await ctx.api
      .get('/api/admin/campaigns')
      .query({ status: 'unknown' })
      .set(ADMIN_AUTH)
      .expect(400);
    expect(invalid.body.error.code).toBe('INVALID_STATUS');
  });

  it('reviewing the seeded pending application activates it; pausing and reactivating works', async () => {
    ctx = createTestContext({ config: { seed: true } });
    const review = await ctx.api
      .post('/api/admin/campaigns/cmp_aurora_pending/review')
      .set(ADMIN_AUTH)
      .send({ decision: 'approve', note: 'Education discount eligibility verified' })
      .expect(200);
    expect(review.body.activated).toBe(true);
    expect(review.body.campaign.status).toBe('active');

    const reactivated = await ctx.api
      .post('/api/admin/campaigns/cmp_domainharbor_cpm/activate')
      .set(ADMIN_AUTH)
      .expect(200);
    expect(reactivated.body.campaign.status).toBe('active');

    const overview = await ctx.api.get('/api/admin/overview').set(ADMIN_AUTH).expect(200);
    expect(overview.body.summary.active_campaigns).toBe(5);
    expect(overview.body.summary.pending_review_count).toBe(0);
  });

  it('live serve, impression, and click events update dashboard metrics and campaign spend', async () => {
    ctx = createTestContext({ config: { seed: true } });
    const served = await serveSession('sess-live-metrics').expect(200);
    expect(served.body.type).toBe('paid');
    // Non-personalized candidates sorted by id: linecraft (weight 3) + nimbus (weight 5), random=0.5 → Nimbus
    expect(served.body.ad.campaign_id).toBe('cmp_nimbus_cpm');
    const token = served.body.impression_token as string;

    const imp = await ctx.api.post('/api/ads/impression').send({ token }).expect(200);
    expect(imp.body.cost_micros).toBe(4_000);
    await ctx.api.get(`/api/ads/click/${token}`).redirects(0).expect(302);

    const overview = await ctx.api.get('/api/admin/overview').set(ADMIN_AUTH).expect(200);
    const { summary } = overview.body;
    expect(summary.total_requests).toBe(12_401);
    expect(summary.paid_serves).toBe(11_801);
    expect(summary.fill_rate).toBeCloseTo(11_801 / 12_401, 10);
    expect(summary.paid_impressions).toBe(11_801);
    expect(summary.personalized_impressions).toBe(0);
    expect(summary.non_personalized_impressions).toBe(11_801);
    expect(summary.paid_clicks).toBe(199);
    expect(summary.usage_revenue_micros).toBe(44_800_000 + 4_000);
    expect(summary.revenue_micros).toBe(443_800_000 + 4_000);

    const nimbus = overview.body.campaigns.find((c: { id: string }) => c.id === 'cmp_nimbus_cpm');
    expect(nimbus.stats.impressions).toBe(4201);
    expect(nimbus.stats.clicks).toBe(85);
    expect(nimbus.spent_micros).toBe(16_804_000);
  });

  it('frequency capping applies to seeded campaigns: after the cap, a house ad is returned', async () => {
    ctx = createTestContext({ config: { seed: true, freqCapPerSession: 2, minIntervalMs: 0 } });
    const first = await serveSession('sess-seed-cap').expect(200);
    const second = await serveSession('sess-seed-cap').expect(200);
    const third = await serveSession('sess-seed-cap').expect(200);
    expect(first.body.type).toBe('paid');
    expect(second.body.type).toBe('paid');
    expect(third.body.type).toBe('house');
    expect(third.body.reason).toBe('frequency_capped');
    expect(third.body.ad.advertiser_name).toBe('CodeGlow');
  });
});
