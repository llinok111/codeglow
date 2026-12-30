import { afterEach, describe, expect, it } from 'vitest';
import {
  campaignRow,
  countRows,
  createTestContext,
  grantPersonalization,
  insertCampaign,
  insertHouseAd,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;

afterEach(() => {
  ctx?.close();
});

async function servePaid(context: TestContext, sessionId: string) {
  await grantPersonalization(context, sessionId, false);
  const res = await context.api.get('/api/ads/serve').query({
    placement: 'chat_top_banner',
    session_id: sessionId,
    device: 'desktop',
  });
  expect(res.status).toBe(200);
  expect(res.body.type).toBe('paid');
  return res.body as {
    impression_token: string;
    click_url: string;
    ad: { campaign_id: string; creative_id: string };
  };
}

async function serveRaw(context: TestContext, sessionId: string) {
  return context.api.get('/api/ads/serve').query({
    placement: 'chat_top_banner',
    session_id: sessionId,
    device: 'desktop',
  });
}

describe('Impression tracking and CPM billing (USD)', () => {
  it('records an impression and charges CPM proportionally ($4.00 / 1,000 → $0.004 = 4,000 micros per impression)', async () => {
    ctx = createTestContext();
    const { campaignId, creativeId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpm',
      budgetMicros: 200_000_000,
      unitPriceMicros: 4_000_000,
    });
    const served = await servePaid(ctx, 'sess-1');

    const res = await ctx.api
      .post('/api/ads/impression')
      .send({ token: served.impression_token })
      .expect(200);
    expect(res.body).toEqual({
      recorded: true,
      duplicate: false,
      type: 'paid',
      campaign_id: campaignId,
      creative_id: creativeId,
      cost_micros: 4_000,
      campaign_status: 'active',
      budget_remaining_micros: 200_000_000 - 4_000,
      billable: true,
      non_billable_reason: null,
    });

    const campaign = campaignRow(ctx.db, campaignId);
    expect(campaign.spent_micros).toBe(4_000);
    expect(campaign.status).toBe('active');

    const impression = ctx.db.prepare('SELECT * FROM impressions WHERE token = ?').get(served.impression_token) as {
      cost_micros: number;
      campaign_id: string;
      creative_id: string;
      session_id: string;
      placement: string;
      personalized: number;
    };
    expect(impression).toMatchObject({
      cost_micros: 4_000,
      campaign_id: campaignId,
      creative_id: creativeId,
      session_id: 'sess-1',
      placement: 'chat_top_banner',
      personalized: 0,
    });
  });

  it('deduplicates repeated impression reports for the same token without charging twice', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value);
    const served = await servePaid(ctx, 'sess-1');

    await ctx.api.post('/api/ads/impression').send({ token: served.impression_token }).expect(200);
    const duplicate = await ctx.api
      .post('/api/ads/impression')
      .send({ token: served.impression_token })
      .expect(200);
    expect(duplicate.body).toMatchObject({
      recorded: false,
      duplicate: true,
      cost_micros: 0,
      campaign_id: campaignId,
      billable: false,
      non_billable_reason: 'duplicate',
    });

    expect(countRows(ctx.db, 'impressions')).toBe(1);
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(4_000);
  });

  it('missing / unknown / expired tokens return 400 / 404 / 410', async () => {
    ctx = createTestContext({ config: { tokenTtlMs: 1000 } });

    const missing = await ctx.api.post('/api/ads/impression').send({}).expect(400);
    expect(missing.body.error.code).toBe('INVALID_TOKEN');

    const unknown = await ctx.api.post('/api/ads/impression').send({ token: 'rt_does_not_exist' }).expect(404);
    expect(unknown.body.error.code).toBe('INVALID_TOKEN');

    insertCampaign(ctx.db, ctx.now.value);
    const served = await servePaid(ctx, 'sess-expire');
    ctx.now.value += 1001;
    const expired = await ctx.api
      .post('/api/ads/impression')
      .send({ token: served.impression_token })
      .expect(410);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    expect(countRows(ctx.db, 'impressions')).toBe(0);
  });

  it('exhausts a CPM budget: the last impression charges only the remaining budget; later serves return none', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 10, minIntervalMs: 0 } });
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpm',
      budgetMicros: 10_000,
      unitPriceMicros: 4_000_000,
    });

    const expected = [
      { cost: 4_000, spent: 4_000, status: 'active', remaining: 6_000 },
      { cost: 4_000, spent: 8_000, status: 'active', remaining: 2_000 },
      { cost: 2_000, spent: 10_000, status: 'exhausted', remaining: 0 },
    ];
    for (let i = 0; i < expected.length; i += 1) {
      const served = await servePaid(ctx, `sess-${i}`);
      const res = await ctx.api.post('/api/ads/impression').send({ token: served.impression_token }).expect(200);
      expect(res.body.cost_micros, `impression #${i + 1}`).toBe(expected[i].cost);
      expect(res.body.campaign_status).toBe(expected[i].status);
      expect(res.body.budget_remaining_micros).toBe(expected[i].remaining);
      expect(res.body.billable).toBe(true);
      const campaign = campaignRow(ctx.db, campaignId);
      expect(campaign.spent_micros).toBe(expected[i].spent);
      expect(campaign.status).toBe(expected[i].status);
    }

    const afterExhausted = await serveRaw(ctx, 'sess-after');
    expect(afterExhausted.body.type).toBe('none');
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(10_000);
    expect(campaignRow(ctx.db, campaignId).status).toBe('exhausted');
  });

  it('CPC campaign impressions record data but never charge', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpc',
      budgetMicros: 120_000_000,
      unitPriceMicros: 400_000,
    });
    const served = await servePaid(ctx, 'sess-cpc-imp');
    const res = await ctx.api
      .post('/api/ads/impression')
      .send({ token: served.impression_token })
      .expect(200);
    expect(res.body).toMatchObject({
      recorded: true,
      cost_micros: 0,
      campaign_status: 'active',
      billable: true,
      non_billable_reason: null,
    });
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(0);
    expect(countRows(ctx.db, 'impressions')).toBe(1);
  });
});

describe('Click tracking, 302 redirects, and CPC billing (USD)', () => {
  it('records a click, charges $0.40 (400,000 micros), and redirects with 302; repeat clicks are free', async () => {
    ctx = createTestContext();
    const landing = 'https://example.com/pulse-api?ref=codeglow';
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpc',
      budgetMicros: 120_000_000,
      unitPriceMicros: 400_000,
      landingUrl: landing,
    });
    const served = await servePaid(ctx, 'sess-click');

    const first = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(302);
    expect(first.headers.location).toBe(landing);
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(400_000);
    expect(campaignRow(ctx.db, campaignId).status).toBe('active');

    const click = ctx.db.prepare('SELECT * FROM clicks WHERE token = ?').get(served.impression_token) as {
      cost_micros: number;
      campaign_id: string;
      session_id: string;
    };
    expect(click).toMatchObject({ cost_micros: 400_000, campaign_id: campaignId, session_id: 'sess-click' });

    const second = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(302);
    expect(second.headers.location).toBe(landing);
    expect(countRows(ctx.db, 'clicks')).toBe(1);
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(400_000);
  });

  it('charges only the remaining CPC budget; once exhausted, old tokens return 410 without redirecting or charging', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 10, minIntervalMs: 0 } });
    const landing = 'https://example.com/pulse-api';
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpc',
      budgetMicros: 500_000,
      unitPriceMicros: 400_000,
      landingUrl: landing,
    });

    const t1 = (await servePaid(ctx, 'sess-1')).impression_token;
    const t2 = (await servePaid(ctx, 'sess-2')).impression_token;
    const t3 = (await servePaid(ctx, 'sess-3')).impression_token;

    await ctx.api.get(`/api/ads/click/${t1}`).redirects(0).expect(302);
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(400_000);
    expect(campaignRow(ctx.db, campaignId).status).toBe('active');

    await ctx.api.get(`/api/ads/click/${t2}`).redirects(0).expect(302);
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(500_000);
    expect(campaignRow(ctx.db, campaignId).status).toBe('exhausted');

    const third = await ctx.api.get(`/api/ads/click/${t3}`).redirects(0).expect(410);
    expect(third.body.error.code).toBe('CAMPAIGN_INACTIVE');
    expect(third.headers.location).toBeUndefined();
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(500_000);
    expect(countRows(ctx.db, 'clicks')).toBe(2);

    const costs = (ctx.db.prepare('SELECT cost_micros FROM clicks ORDER BY id ASC').all() as Array<{ cost_micros: number }>).map(
      (row) => row.cost_micros,
    );
    expect(costs).toEqual([400_000, 100_000]);

    const next = await serveRaw(ctx, 'sess-next');
    expect(next.body.type).toBe('none');
  });

  it('CPM campaign clicks record data without charging', async () => {
    ctx = createTestContext();
    const landing = 'https://example.com/nimbus-cloud';
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpm',
      landingUrl: landing,
    });
    const served = await servePaid(ctx, 'sess-cpm-click');
    const res = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(302);
    expect(res.headers.location).toBe(landing);
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(0);
    expect(countRows(ctx.db, 'clicks')).toBe(1);
  });

  it('flat campaigns never charge on impressions or clicks and remain active', async () => {
    ctx = createTestContext();
    const landing = 'https://example.com/linecraft-icons';
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'flat',
      budgetMicros: 399_000_000,
      unitPriceMicros: 399_000_000,
      landingUrl: landing,
    });
    const served = await servePaid(ctx, 'sess-flat');

    const imp = await ctx.api.post('/api/ads/impression').send({ token: served.impression_token }).expect(200);
    expect(imp.body.cost_micros).toBe(0);
    expect(imp.body.billable).toBe(true);
    const click = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(302);
    expect(click.headers.location).toBe(landing);

    const campaign = campaignRow(ctx.db, campaignId);
    expect(campaign.spent_micros).toBe(0);
    expect(campaign.status).toBe('active');
    expect(countRows(ctx.db, 'impressions')).toBe(1);
    expect(countRows(ctx.db, 'clicks')).toBe(1);
  });

  it('unknown and expired click tokens return 404 / 410 and never redirect', async () => {
    ctx = createTestContext({ config: { tokenTtlMs: 1000 } });
    const unknown = await ctx.api.get('/api/ads/click/rt_unknown_token').redirects(0).expect(404);
    expect(unknown.body.error.code).toBe('INVALID_TOKEN');
    expect(unknown.headers.location).toBeUndefined();

    insertCampaign(ctx.db, ctx.now.value);
    const served = await servePaid(ctx, 'sess-expire-click');
    ctx.now.value += 1001;
    const expired = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(410);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    expect(expired.headers.location).toBeUndefined();
    expect(countRows(ctx.db, 'clicks')).toBe(0);
  });

  it('rejects redirects when the landing URL was tampered to a non-http(s) scheme', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value);
    const served = await servePaid(ctx, 'sess-tamper');
    ctx.db
      .prepare("UPDATE creatives SET landing_url = 'javascript:alert(document.cookie)' WHERE campaign_id = ?")
      .run(campaignId);

    const res = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(500);
    expect(res.body.error.code).toBe('INVALID_LANDING_URL');
    expect(res.headers.location).toBeUndefined();
    expect(countRows(ctx.db, 'clicks')).toBe(0);
  });
});

describe('D-02: tokens issued before a campaign becomes inactive never bill', () => {
  it('pausing a CPM campaign after serve makes the old impression token non-billable', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpm',
      budgetMicros: 200_000_000,
      unitPriceMicros: 4_000_000,
    });
    const served = await servePaid(ctx, 'sess-pause-cpm');

    const paused = await ctx.api
      .post(`/api/admin/campaigns/${campaignId}/pause`)
      .set({ Authorization: 'Bearer test-admin-token' })
      .expect(200);
    expect(paused.body.campaign.status).toBe('paused');

    const imp = await ctx.api.post('/api/ads/impression').send({ token: served.impression_token }).expect(200);
    expect(imp.body).toMatchObject({
      recorded: true,
      duplicate: false,
      type: 'paid',
      campaign_id: campaignId,
      cost_micros: 0,
      campaign_status: 'paused',
      billable: false,
      non_billable_reason: 'campaign_inactive',
    });
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(0);
    expect(campaignRow(ctx.db, campaignId).status).toBe('paused');

    const click = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(410);
    expect(click.body.error.code).toBe('CAMPAIGN_INACTIVE');
    expect(click.headers.location).toBeUndefined();
    expect(countRows(ctx.db, 'clicks')).toBe(0);
  });

  it('pausing a CPC campaign after serve makes the old click token return 410 without charging or redirecting', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      billingModel: 'cpc',
      budgetMicros: 120_000_000,
      unitPriceMicros: 400_000,
      landingUrl: 'https://example.com/pause-click',
    });
    const served = await servePaid(ctx, 'sess-pause-cpc');

    await ctx.api
      .post(`/api/admin/campaigns/${campaignId}/pause`)
      .set({ Authorization: 'Bearer test-admin-token' })
      .expect(200);

    const click = await ctx.api.get(`/api/ads/click/${served.impression_token}`).redirects(0).expect(410);
    expect(click.body.error.code).toBe('CAMPAIGN_INACTIVE');
    expect(click.headers.location).toBeUndefined();
    expect(campaignRow(ctx.db, campaignId).spent_micros).toBe(0);
    expect(countRows(ctx.db, 'clicks')).toBe(0);
  });

  it('rejecting the creative or exhausting the budget after serve also blocks billing and redirects', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 10, minIntervalMs: 0 } });
    const rejected = insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_reject_after_serve',
      billingModel: 'cpm',
    });
    const tokenA = (await servePaid(ctx, 'sess-a')).impression_token;
    ctx.db.prepare("UPDATE creatives SET review_status = 'rejected' WHERE campaign_id = ?").run(rejected.campaignId);
    const impA = await ctx.api.post('/api/ads/impression').send({ token: tokenA }).expect(200);
    expect(impA.body.cost_micros).toBe(0);
    expect(impA.body.billable).toBe(false);
    expect(impA.body.non_billable_reason).toBe('campaign_inactive');
    const clickA = await ctx.api.get(`/api/ads/click/${tokenA}`).redirects(0).expect(410);
    expect(clickA.body.error.code).toBe('CAMPAIGN_INACTIVE');

    const exhausted = insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_exhaust_after_serve',
      billingModel: 'cpm',
      budgetMicros: 200_000_000,
      spentMicros: 0,
    });
    const tokenB = (await servePaid(ctx, 'sess-b')).impression_token;
    ctx.db.prepare('UPDATE campaigns SET spent_micros = budget_micros WHERE id = ?').run(exhausted.campaignId);
    const impB = await ctx.api.post('/api/ads/impression').send({ token: tokenB }).expect(200);
    expect(impB.body.cost_micros).toBe(0);
    expect(impB.body.billable).toBe(false);
    expect(impB.body.non_billable_reason).toBe('campaign_inactive');
    const clickB = await ctx.api.get(`/api/ads/click/${tokenB}`).redirects(0).expect(410);
    expect(clickB.body.error.code).toBe('CAMPAIGN_INACTIVE');
  });
});

describe('House ad fallback tracking', () => {
  it('house ads record impressions and clicks without billing and redirect to their own landing page', async () => {
    ctx = createTestContext();
    const houseLanding = 'https://example.com/codeglow/advertise';
    insertHouseAd(ctx.db, ctx.now.value, { id: 'hs_test', landingUrl: houseLanding });
    await grantPersonalization(ctx, 'sess-house', false);
    const res = await serveRaw(ctx, 'sess-house');
    expect(res.body.type).toBe('house');
    const token = res.body.impression_token as string;

    const imp = await ctx.api.post('/api/ads/impression').send({ token }).expect(200);
    expect(imp.body).toMatchObject({
      recorded: true,
      duplicate: false,
      type: 'house',
      campaign_id: null,
      creative_id: null,
      cost_micros: 0,
      billable: false,
      non_billable_reason: 'house',
    });

    const click = await ctx.api.get(`/api/ads/click/${token}`).redirects(0).expect(302);
    expect(click.headers.location).toBe(houseLanding);

    const clickRow = ctx.db.prepare('SELECT * FROM clicks WHERE token = ?').get(token) as {
      house_ad_id: string | null;
      campaign_id: string | null;
      cost_micros: number;
    };
    expect(clickRow).toMatchObject({ house_ad_id: 'hs_test', campaign_id: null, cost_micros: 0 });
  });
});
