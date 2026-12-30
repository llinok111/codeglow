import { afterEach, describe, expect, it } from 'vitest';
import { CONTEXT_TTL_MS } from '../src/server/services/privacy.js';
import {
  ADMIN_AUTH,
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

function serveRaw(context: TestContext, sessionId: string, extra: Record<string, string> = {}) {
  return context.api.get('/api/ads/serve').query({
    placement: 'chat_top_banner',
    session_id: sessionId,
    device: 'desktop',
    ...extra,
  });
}

async function shareTopics(context: TestContext, sessionId: string, messages: string[]) {
  const res = await context.api.post('/api/ads/context').send({ session_id: sessionId, messages });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { stored: boolean; suppressed: boolean; topics: string[]; expires_at: string | null };
}

describe('Consent-gated ad serving', () => {
  it('undecided visitors (no consent record) receive only house ads, never paid ads', async () => {
    ctx = createTestContext();
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });

    const res = await serveRaw(ctx, 'sess-undecided').expect(200);
    expect(res.body.type).toBe('house');
    expect(res.body.reason).toBe('consent_required');
    expect(res.body.personalized).toBe(false);
    expect(res.body.ad.is_house).toBe(true);
    expect(res.body.why).toBe('Non-personalized: shown based on placement and language only.');

    // House impressions do not consume paid frequency: after choosing "reject", paid ads run.
    await grantPersonalization(ctx, 'sess-undecided', false);
    const afterReject = await serveRaw(ctx, 'sess-undecided').expect(200);
    expect(afterReject.body.type).toBe('paid');
    expect(afterReject.body.ad.campaign_id).toBe('cmp_untargeted');
    expect(afterReject.body.personalized).toBe(false);
  });

  it('undecided visitors receive no ad at all when house ads are unavailable', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    const res = await serveRaw(ctx, 'sess-undecided').expect(200);
    expect(res.body).toMatchObject({
      type: 'none',
      ad: null,
      reason: 'consent_required',
      personalized: false,
    });
  });

  it('rejected consent: only untargeted campaigns are eligible, even if stale topics exist in storage', async () => {
    ctx = createTestContext();
    const untargeted = insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-reject', false);
    ctx.db
      .prepare('INSERT INTO ad_context (session_id, topics_json, expires_at, updated_at) VALUES (?, ?, ?, ?)')
      .run('sess-reject', JSON.stringify(['databases']), ctx.now.value + 60_000, ctx.now.value);

    const res = await serveRaw(ctx, 'sess-reject').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.ad.campaign_id).toBe(untargeted.campaignId);
    expect(res.body.personalized).toBe(false);
    expect(res.body.why).toBe('Non-personalized: shown based on placement and language only.');
    expect(res.body.privacy_note).toContain('Non-personalized');
  });

  it('accepted consent without topics: only untargeted campaigns are eligible', async () => {
    ctx = createTestContext();
    const untargeted = insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-accepted-empty', true);

    const res = await serveRaw(ctx, 'sess-accepted-empty').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.ad.campaign_id).toBe(untargeted.campaignId);
    expect(res.body.personalized).toBe(false);
    expect(res.body.why).toBe('Non-personalized: shown based on placement and language only.');
  });

  it('accepted consent with matching topics: targeted campaign is served with a Matched topic reason', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_db',
      advertiserName: 'Nimbus Data',
      title: 'Managed PostgreSQL',
      topics: ['databases', 'backend'],
    });
    await grantPersonalization(ctx, 'sess-match', true);
    const context = await shareTopics(ctx, 'sess-match', ['Help me optimize a PostgreSQL query with an index']);
    expect(context.stored).toBe(true);
    expect(context.topics).toContain('databases');

    const res = await serveRaw(ctx, 'sess-match').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.ad.campaign_id).toBe('cmp_db');
    expect(res.body.personalized).toBe(true);
    expect(res.body.why).toBe('Matched topic: Databases');
    expect(res.body.matched_topics).toEqual(['databases']);
    expect(res.body.privacy_note).toContain('Personalized with your consent');
    expect(res.body.privacy_note).toContain('Ads are separate from AI answers and never change AI responses.');
  });

  it('lists multiple matched topics in the reason when several topics intersect', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, {
      id: 'cmp_pulse',
      advertiserName: 'Pulse API',
      title: 'Pulse API dashboard',
      topics: ['api', 'backend'],
    });
    await grantPersonalization(ctx, 'sess-multi', true);
    const context = await shareTopics(ctx, 'sess-multi', ['Build an Express REST API endpoint in Node.js']);
    expect(context.topics).toEqual(expect.arrayContaining(['api', 'backend']));

    const res = await serveRaw(ctx, 'sess-multi').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.personalized).toBe(true);
    expect(res.body.why).toBe('Matched topics: API, Backend');
    expect(res.body.matched_topics.sort()).toEqual(['api', 'backend']);
  });

  it('excludes targeted campaigns that do not match the session topics; untargeted campaigns remain eligible', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_db', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-nomatch', true);
    const context = await shareTopics(ctx, 'sess-nomatch', ['Build a React component with Tailwind CSS']);
    expect(context.topics).toContain('frontend');

    const none = await serveRaw(ctx, 'sess-nomatch').expect(200);
    expect(none.body.type).toBe('none');

    const untargeted = insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    const res = await serveRaw(ctx, 'sess-nomatch-2').expect(200);
    // sess-nomatch-2 has no consent yet → house/none; grant consent + same topics instead
    expect(res.body.type).toBe('none');

    await grantPersonalization(ctx, 'sess-nomatch-3', true);
    await shareTopics(ctx, 'sess-nomatch-3', ['Build a React component with Tailwind CSS']);
    const mixed = await serveRaw(ctx, 'sess-nomatch-3').expect(200);
    expect(mixed.body.type).toBe('paid');
    expect(mixed.body.ad.campaign_id).toBe(untargeted.campaignId);
    expect(mixed.body.personalized).toBe(false);
    expect(mixed.body.why).toBe('Non-personalized: shown based on placement and language only.');
  });

  it('Global Privacy Control forces non-personalized delivery even when consent is accepted and topics exist', async () => {
    ctx = createTestContext({ random: () => 0.1 });
    const untargeted = insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-gpc-serve', true);
    await shareTopics(ctx, 'sess-gpc-serve', ['PostgreSQL query optimization']);

    const viaHeader = await serveRaw(ctx, 'sess-gpc-serve').set('Sec-GPC', '1').expect(200);
    expect(viaHeader.body.type).toBe('paid');
    expect(viaHeader.body.ad.campaign_id).toBe(untargeted.campaignId);
    expect(viaHeader.body.personalized).toBe(false);

    const viaQuery = await serveRaw(ctx, 'sess-gpc-serve', { gpc: '1' }).expect(200);
    expect(viaQuery.body.personalized).toBe(false);
    expect(viaQuery.body.ad.campaign_id).toBe(untargeted.campaignId);

    // Without GPC the same session still gets the personalized campaign.
    const normal = await serveRaw(ctx, 'sess-gpc-serve').expect(200);
    expect(normal.body.ad.campaign_id).toBe('cmp_targeted');
    expect(normal.body.personalized).toBe(true);
  });

  it('GPC-only visitors (no consent record) still receive non-personalized paid ads', async () => {
    ctx = createTestContext();
    const untargeted = insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    const res = await serveRaw(ctx, 'sess-gpc-only').set('Sec-GPC', '1').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.ad.campaign_id).toBe(untargeted.campaignId);
    expect(res.body.personalized).toBe(false);
  });

  it('expired topics are ignored (24h TTL) and only non-personalized ads run', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-expired', true);
    await shareTopics(ctx, 'sess-expired', ['PostgreSQL query optimization']);
    expect((await serveRaw(ctx, 'sess-expired')).body.personalized).toBe(true);

    ctx.now.value += CONTEXT_TTL_MS + 1;
    const res = await serveRaw(ctx, 'sess-expired').expect(200);
    expect(res.body.type).toBe('none');
    const state = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-expired' }).expect(200);
    expect(state.body.topics).toEqual([]);
  });

  it('sensitive-topic suppression results in non-personalized delivery only', async () => {
    ctx = createTestContext();
    const untargeted = insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-sensitive-serve', true);
    const context = await shareTopics(ctx, 'sess-sensitive-serve', ['My medical diagnosis and PostgreSQL query']);
    expect(context).toMatchObject({ stored: false, suppressed: true, topics: [] });

    const res = await serveRaw(ctx, 'sess-sensitive-serve').expect(200);
    expect(res.body.type).toBe('paid');
    expect(res.body.ad.campaign_id).toBe(untargeted.campaignId);
    expect(res.body.personalized).toBe(false);
    expect(res.body.why).not.toContain('medical');
  });

  it('DELETE /api/privacy/data returns the session to undecided: no paid ads and no topic use', async () => {
    ctx = createTestContext();
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    await grantPersonalization(ctx, 'sess-delete-serve', true);
    await shareTopics(ctx, 'sess-delete-serve', ['PostgreSQL query optimization']);
    expect((await serveRaw(ctx, 'sess-delete-serve')).body.personalized).toBe(true);

    await ctx.api.delete('/api/privacy/data').send({ session_id: 'sess-delete-serve' }).expect(200);
    const res = await serveRaw(ctx, 'sess-delete-serve').expect(200);
    expect(res.body.type).toBe('house');
    expect(res.body.reason).toBe('consent_required');
    expect(res.body.personalized).toBe(false);
  });

  it('personalized serves still obey frequency caps and budget limits', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 1, minIntervalMs: 0 } });
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'], budgetMicros: 200_000_000 });
    await grantPersonalization(ctx, 'sess-cap', true);
    await shareTopics(ctx, 'sess-cap', ['PostgreSQL query optimization']);

    const first = await serveRaw(ctx, 'sess-cap').expect(200);
    expect(first.body.type).toBe('paid');
    expect(first.body.personalized).toBe(true);
    const second = await serveRaw(ctx, 'sess-cap').expect(200);
    expect(second.body.type).toBe('house');
    expect(second.body.reason).toBe('frequency_capped');
    expect(second.body.personalized).toBe(false);

    ctx.db.prepare("UPDATE campaigns SET spent_micros = budget_micros WHERE id = 'cmp_targeted'").run();
    await grantPersonalization(ctx, 'sess-cap-2', true);
    await shareTopics(ctx, 'sess-cap-2', ['PostgreSQL query optimization']);
    const exhausted = await serveRaw(ctx, 'sess-cap-2').expect(200);
    expect(exhausted.body.type).toBe('house');
    expect(exhausted.body.personalized).toBe(false);
  });

  it('seeded campaigns: non-personalized visitors see only untargeted campaigns; opted-in API users can match Pulse API', async () => {
    ctx = createTestContext({ config: { seed: true }, random: () => 0.8 });

    await grantPersonalization(ctx, 'sess-seed-reject', false);
    const nonPersonalized = await serveRaw(ctx, 'sess-seed-reject').expect(200);
    expect(nonPersonalized.body.type).toBe('paid');
    expect(['cmp_nimbus_cpm', 'cmp_linecraft_flat']).toContain(nonPersonalized.body.ad.campaign_id);
    expect(nonPersonalized.body.personalized).toBe(false);

    await grantPersonalization(ctx, 'sess-seed-accept', true);
    const context = await shareTopics(ctx, 'sess-seed-accept', ['Build an Express REST API endpoint in Node.js']);
    expect(context.topics).toEqual(expect.arrayContaining(['api', 'backend']));
    // Candidates sorted by id: linecraft (w3), nimbus (w5), pulse (w4) → total 12, roll 0.8*12 = 9.6 → pulse
    const personalized = await serveRaw(ctx, 'sess-seed-accept').expect(200);
    expect(personalized.body.type).toBe('paid');
    expect(personalized.body.ad.campaign_id).toBe('cmp_pulse_cpc');
    expect(personalized.body.personalized).toBe(true);
    expect(personalized.body.why).toBe('Matched topics: API, Backend');
    expect(personalized.body.matched_topics).toEqual(['api', 'backend']);
  });
});

describe('Personalized vs non-personalized impression accounting', () => {
  it('records the personalized flag on ad_requests/impressions and aggregates counts in the admin overview', async () => {
    ctx = createTestContext({ config: { freqCapPerSession: 10, minIntervalMs: 0 }, random: () => 0.1 });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_targeted', topics: ['databases'] });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });

    await grantPersonalization(ctx, 'sess-p13n', true);
    await shareTopics(ctx, 'sess-p13n', ['PostgreSQL query optimization']);
    const personalizedServe = await serveRaw(ctx, 'sess-p13n').expect(200);
    expect(personalizedServe.body.ad.campaign_id).toBe('cmp_targeted');
    expect(personalizedServe.body.personalized).toBe(true);
    const imp1 = await ctx.api
      .post('/api/ads/impression')
      .send({ token: personalizedServe.body.impression_token })
      .expect(200);
    expect(imp1.body).toMatchObject({ recorded: true, cost_micros: 4_000, billable: true });

    const requestRow = ctx.db
      .prepare('SELECT personalized FROM ad_requests WHERE token = ?')
      .get(personalizedServe.body.impression_token) as { personalized: number };
    expect(requestRow.personalized).toBe(1);
    const impressionRow = ctx.db
      .prepare('SELECT personalized, cost_micros FROM impressions WHERE token = ?')
      .get(personalizedServe.body.impression_token) as { personalized: number; cost_micros: number };
    expect(impressionRow).toEqual({ personalized: 1, cost_micros: 4_000 });

    await grantPersonalization(ctx, 'sess-nonp13n', false);
    const nonPersonalizedServe = await serveRaw(ctx, 'sess-nonp13n').expect(200);
    expect(nonPersonalizedServe.body.personalized).toBe(false);
    await ctx.api
      .post('/api/ads/impression')
      .send({ token: nonPersonalizedServe.body.impression_token })
      .expect(200);

    const overview = await ctx.api.get('/api/admin/overview').set(ADMIN_AUTH).expect(200);
    expect(overview.body.summary.personalized_impressions).toBe(1);
    expect(overview.body.summary.non_personalized_impressions).toBe(1);
    expect(overview.body.summary.total_impressions).toBe(2);
    expect(overview.body.summary.paid_impressions).toBe(2);
    expect(overview.body.summary.usage_revenue_micros).toBe(8_000);
  });

  it('house ads are never personalized and never billed, even when consent and topics are present', async () => {
    ctx = createTestContext();
    insertHouseAd(ctx.db, ctx.now.value);
    await grantPersonalization(ctx, 'sess-house-p13n', true);
    await shareTopics(ctx, 'sess-house-p13n', ['PostgreSQL query optimization']);

    const served = await serveRaw(ctx, 'sess-house-p13n').expect(200);
    expect(served.body.type).toBe('house');
    expect(served.body.personalized).toBe(false);
    expect(served.body.why).toBe('Non-personalized: shown based on placement and language only.');
    const imp = await ctx.api
      .post('/api/ads/impression')
      .send({ token: served.body.impression_token })
      .expect(200);
    expect(imp.body).toMatchObject({ type: 'house', cost_micros: 0, billable: false, non_billable_reason: 'house' });

    const overview = await ctx.api.get('/api/admin/overview').set(ADMIN_AUTH).expect(200);
    expect(overview.body.summary.personalized_impressions).toBe(0);
    expect(overview.body.summary.non_personalized_impressions).toBe(1);
    expect(overview.body.summary.revenue_micros).toBe(0);
  });
});
