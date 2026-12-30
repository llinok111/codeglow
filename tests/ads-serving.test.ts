import { afterEach, describe, expect, it } from 'vitest';
import { pickWeighted } from '../src/server/services/ads.js';
import {
  campaignRow,
  countRows,
  createTestContext,
  insertCampaign,
  insertConsent,
  insertHouseAd,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;

afterEach(() => {
  ctx?.close();
});

function serve(
  context: TestContext,
  sessionId = 'session-1',
  device: 'desktop' | 'mobile' = 'desktop',
) {
  insertConsent(context.db, sessionId, context.now.value, false);
  return context.api.get('/api/ads/serve').query({
    placement: 'chat_top_banner',
    session_id: sessionId,
    device,
  });
}

describe('GET /api/ads/serve — ad decisioning', () => {
  it('returns an approved, active, in-flight ad with full disclosure fields and tokens', async () => {
    ctx = createTestContext();
    const { campaignId, creativeId, advertiserId } = insertCampaign(ctx.db, ctx.now.value, {
      advertiserName: 'Nimbus Cloud',
      title: 'Nimbus Cloud new-customer offer',
      description: 'Elastic cloud servers for developers.',
      ctaText: 'Claim offer',
    });

    const res = await serve(ctx).expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.reason).toBe('eligible');
    expect(res.body.personalized).toBe(false);
    expect(res.body.why).toBe('Non-personalized: shown based on placement and language only.');
    expect(res.body.matched_topics).toEqual([]);
    expect(res.body.ad).toMatchObject({
      campaign_id: campaignId,
      creative_id: creativeId,
      advertiser_id: advertiserId,
      advertiser_name: 'Nimbus Cloud',
      title: 'Nimbus Cloud new-customer offer',
      description: 'Elastic cloud servers for developers.',
      cta_text: 'Claim offer',
      is_house: false,
      billing_model: 'cpm',
      avatar_text: 'N',
    });
    expect(res.body.ad.landing_url).toBeUndefined();
    expect(res.body.impression_token).toMatch(/^rt_/);
    expect(res.body.impression_url).toBe('/api/ads/impression');
    expect(res.body.click_url).toBe(`/api/ads/click/${res.body.impression_token}`);
    expect(res.body.privacy_note).toContain('Non-personalized: shown based on placement and language only.');
    expect(res.body.privacy_note).toContain('Ads are separate from AI answers and never change AI responses.');

    const second = await serve(ctx, 'session-2').expect(200);
    expect(second.body.impression_token).not.toBe(res.body.impression_token);
  });

  it('validates placement, session_id, and device parameters', async () => {
    ctx = createTestContext();
    const noPlacement = await ctx.api.get('/api/ads/serve').query({ session_id: 's-1' });
    expect(noPlacement.status).toBe(400);
    expect(noPlacement.body.error.code).toBe('PLACEMENT_REQUIRED');

    const badPlacement = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'sidebar', session_id: 's-1' });
    expect(badPlacement.status).toBe(400);
    expect(badPlacement.body.error.code).toBe('UNSUPPORTED_PLACEMENT');

    const noSession = await ctx.api.get('/api/ads/serve').query({ placement: 'chat_top_banner' });
    expect(noSession.status).toBe(400);
    expect(noSession.body.error.code).toBe('INVALID_SESSION_ID');

    const badSession = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'chat_top_banner', session_id: 'has space!' });
    expect(badSession.status).toBe(400);
    expect(badSession.body.error.code).toBe('INVALID_SESSION_ID');

    const badDevice = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'chat_top_banner', session_id: 's-1', device: 'tablet' });
    expect(badDevice.status).toBe(400);
    expect(badDevice.body.error.code).toBe('INVALID_DEVICE');
  });

  it('device targeting: desktop-only campaigns are not served to mobile requests', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, { targetDevices: ['desktop'] });

    const mobile = await serve(ctx, 'sess-mobile', 'mobile').expect(200);
    expect(mobile.body.type).toBe('none');
    expect(mobile.body.ad).toBeNull();
    expect(mobile.body.reason).toBe('no_campaign');

    const desktop = await serve(ctx, 'sess-desktop', 'desktop').expect(200);
    expect(desktop.body.type).toBe('paid');
    expect(desktop.body.ad.campaign_id).toBe(campaignId);
  });

  it('out-of-flight campaigns are not served (before start / after end)', async () => {
    ctx = createTestContext();
    const startAt = ctx.now.value + 60_000;
    const endAt = ctx.now.value + 120_000;
    insertCampaign(ctx.db, ctx.now.value, { startAt, endAt });

    const before = await serve(ctx, 'sess-before').expect(200);
    expect(before.body.type).toBe('none');

    ctx.now.value += 61_000;
    const during = await serve(ctx, 'sess-during').expect(200);
    expect(during.body.type).toBe('paid');

    ctx.now.value = endAt + 1;
    const after = await serve(ctx, 'sess-after').expect(200);
    expect(after.body.type).toBe('none');
  });

  it('pending or rejected creatives are never served; approved creatives are served', async () => {
    ctx = createTestContext();
    const { campaignId, creativeId } = insertCampaign(ctx.db, ctx.now.value, {
      reviewStatus: 'pending',
    });

    const pending = await serve(ctx, 'sess-1').expect(200);
    expect(pending.body.type).toBe('none');

    ctx.db.prepare("UPDATE creatives SET review_status = 'rejected' WHERE id = ?").run(creativeId);
    const rejected = await serve(ctx, 'sess-2').expect(200);
    expect(rejected.body.type).toBe('none');

    ctx.db.prepare("UPDATE creatives SET review_status = 'approved' WHERE id = ?").run(creativeId);
    const approved = await serve(ctx, 'sess-3').expect(200);
    expect(approved.body.type).toBe('paid');
    expect(approved.body.ad.campaign_id).toBe(campaignId);
  });

  it('non-active statuses (draft / pending_review / paused / rejected / exhausted) are not served', async () => {
    for (const status of ['draft', 'pending_review', 'paused', 'rejected', 'exhausted'] as const) {
      ctx = createTestContext();
      insertCampaign(ctx.db, ctx.now.value, { status, spentMicros: status === 'exhausted' ? 200_000_000 : 0 });
      const res = await serve(ctx, `sess-${status}`).expect(200);
      expect(res.body.type, `status=${status}`).toBe('none');
      ctx.close();
    }
  });

  it('exhausted budgets are not served and the campaign is synced to exhausted', async () => {
    ctx = createTestContext();
    const { campaignId } = insertCampaign(ctx.db, ctx.now.value, {
      status: 'active',
      billingModel: 'cpm',
      budgetMicros: 200_000_000,
      spentMicros: 200_000_000,
    });

    const res = await serve(ctx, 'sess-exhausted').expect(200);
    expect(res.body.type).toBe('none');
    expect(campaignRow(ctx.db, campaignId).status).toBe('exhausted');
  });

  it('exhausted CPC campaigns are not served; flat campaigns are not limited by budget consumption', async () => {
    ctx = createTestContext();
    const cpc = insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_cpc_full',
      billingModel: 'cpc',
      budgetMicros: 120_000_000,
      spentMicros: 120_000_000,
    });
    const flat = insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_flat_ok',
      billingModel: 'flat',
      budgetMicros: 399_000_000,
      spentMicros: 0,
    });

    const res = await serve(ctx, 'sess-1').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.ad.campaign_id).toBe(flat.campaignId);
    expect(campaignRow(ctx.db, cpc.campaignId).status).toBe('exhausted');
  });

  it('creatives with non-http(s) landing URLs are skipped', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { landingUrl: 'javascript:alert(1)' });
    const res = await serve(ctx, 'sess-1').expect(200);
    expect(res.body.type).toBe('none');
  });

  it('per-session frequency cap: after the cap, a house ad is returned without affecting other sessions', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 2, minIntervalMs: 0 } });
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_a' });

    const first = await serve(ctx, 'sess-a').expect(200);
    const second = await serve(ctx, 'sess-a').expect(200);
    const third = await serve(ctx, 'sess-a').expect(200);
    expect(first.body.type).toBe('paid');
    expect(second.body.type).toBe('paid');
    expect(third.body.type).toBe('house');
    expect(third.body.reason).toBe('frequency_capped');
    expect(third.body.ad.is_house).toBe(true);
    expect(third.body.impression_token).toBeTruthy();

    const otherSession = await serve(ctx, 'sess-b').expect(200);
    expect(otherSession.body.type).toBe('paid');
  });

  it('minimum interval: within the interval a house ad is returned; after it, paid ads resume', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 5, minIntervalMs: 60_000 } });
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_a' });

    const first = await serve(ctx, 'sess-a').expect(200);
    expect(first.body.type).toBe('paid');

    const tooSoon = await serve(ctx, 'sess-a').expect(200);
    expect(tooSoon.body.type).toBe('house');
    expect(tooSoon.body.reason).toBe('min_interval');

    ctx.now.value += 59_999;
    const stillTooSoon = await serve(ctx, 'sess-a').expect(200);
    expect(stillTooSoon.body.type).toBe('house');
    expect(stillTooSoon.body.reason).toBe('min_interval');

    ctx.now.value += 1;
    const afterInterval = await serve(ctx, 'sess-a').expect(200);
    expect(afterInterval.body.type).toBe('paid');
  });

  it('weighted rotation: picks candidates proportionally to weight (injectable random source)', async () => {
    const sequence = [0.1, 0.5, 0.99, 0.0, 0.26];
    let cursor = 0;
    ctx = createTestContext({
      config: { freqCapPerSession: 10, minIntervalMs: 0 },
      random: () => sequence[Math.min(cursor++, sequence.length - 1)],
    });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_a', weight: 1 });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_b', weight: 3 });

    const results: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await serve(ctx, `sess-${i}`).expect(200);
      results.push(res.body.ad.campaign_id);
    }
    // total weight = 4; roll = r * 4 → [0.4 → A, 2.0 → B, 3.96 → B, 0.0 → A, 1.04 → B]
    expect(results).toEqual(['cmp_a', 'cmp_b', 'cmp_b', 'cmp_a', 'cmp_b']);
  });

  it('pickWeighted boundaries: minimum weight is 1, random boundaries land correctly', () => {
    const items = [
      { id: 'a', weight: 2 },
      { id: 'b', weight: 3 },
      { id: 'c', weight: 0 },
    ];
    // weights: a=2, b=3, c=max(1,0)=1 → total 6
    expect(pickWeighted(items, () => 0).id).toBe('a');
    expect(pickWeighted(items, () => 0.33).id).toBe('a');
    expect(pickWeighted(items, () => 0.34).id).toBe('b');
    expect(pickWeighted(items, () => 0.83).id).toBe('b');
    expect(pickWeighted(items, () => 0.84).id).toBe('c');
    expect(pickWeighted(items, () => 0.999999999).id).toBe('c');
  });

  it('falls back to the house ad when no campaign is eligible; returns none when house ads are disabled', async () => {
    ctx = createTestContext();
    const houseId = insertHouseAd(ctx.db, ctx.now.value);

    const house = await serve(ctx, 'sess-house').expect(200);
    expect(house.body.type).toBe('house');
    expect(house.body.reason).toBe('no_campaign');
    expect(house.body.personalized).toBe(false);
    expect(house.body.why).toBe('Non-personalized: shown based on placement and language only.');
    expect(house.body.ad).toMatchObject({
      is_house: true,
      campaign_id: null,
      creative_id: null,
      advertiser_name: 'CodeGlow',
      title: 'House fallback ad',
    });
    expect(house.body.impression_token).toMatch(/^rt_/);
    expect(house.body.click_url).toContain(house.body.impression_token);

    ctx.db.prepare('UPDATE house_ads SET enabled = 0 WHERE id = ?').run(houseId);
    const none = await serve(ctx, 'sess-none').expect(200);
    expect(none.body).toMatchObject({
      type: 'none',
      ad: null,
      impression_token: null,
      click_url: null,
      reason: 'no_campaign',
      personalized: false,
    });
    expect(none.body.privacy_note).toContain('Non-personalized: shown based on placement and language only.');

    const requests = ctx.db.prepare('SELECT outcome, token FROM ad_requests ORDER BY id ASC').all() as Array<{
      outcome: string;
      token: string | null;
    }>;
    expect(requests.map((r) => r.outcome)).toEqual(['house', 'none']);
    expect(requests[1].token).toBeNull();
    expect(countRows(ctx.db, 'ad_requests')).toBe(2);
  });

  it('frequency fallback prefers house ads and house impressions do not consume paid frequency', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 1, minIntervalMs: 0 } });
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_a' });

    expect((await serve(ctx, 'sess-a')).body.type).toBe('paid');
    expect((await serve(ctx, 'sess-a')).body.type).toBe('house');
    expect((await serve(ctx, 'sess-a')).body.type).toBe('house');

    const paidCount = ctx.db
      .prepare("SELECT COUNT(*) AS count FROM ad_requests WHERE session_id = 'sess-a' AND outcome = 'paid'")
      .get() as { count: number };
    expect(Number(paidCount.count)).toBe(1);
  });
});
