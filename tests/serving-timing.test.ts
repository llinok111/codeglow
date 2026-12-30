import { afterEach, describe, expect, it } from 'vitest';
import {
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

const DEFAULT_MIN_INTERVAL_MS = 15_000;
const DEFAULT_FREQ_CAP = 3;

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

describe('Default min-interval / frequency-cap timing', () => {
  it('exposes next_eligible_at on paid serves and retry_after_ms on min_interval fallbacks without relaxing the cap', async () => {
    ctx = createTestContext({
      config: { freqCapPerSession: DEFAULT_FREQ_CAP, minIntervalMs: DEFAULT_MIN_INTERVAL_MS },
    });
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_untargeted' });

    const undecided = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(undecided.body.type).toBe('house');
    expect(undecided.body.reason).toBe('consent_required');
    expect(undecided.body.next_eligible_at).toBeUndefined();
    expect(undecided.body.retry_after_ms).toBeUndefined();

    await grantPersonalization(ctx, 'sess-timing', false);
    const paid = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(paid.body.type).toBe('paid');
    expect(paid.body.personalized).toBe(false);
    expect(paid.body.next_eligible_at).toBe(ctx.now.value + DEFAULT_MIN_INTERVAL_MS);
    expect(paid.body.retry_after_ms).toBeUndefined();

    // A second request inside the interval is still held back by the server with a house ad,
    // but now reports exactly how long the client must wait before retrying.
    const tooSoon = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(tooSoon.body.type).toBe('house');
    expect(tooSoon.body.reason).toBe('min_interval');
    expect(tooSoon.body.retry_after_ms).toBe(DEFAULT_MIN_INTERVAL_MS);

    ctx.now.value += 5_000;
    const halfway = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(halfway.body.type).toBe('house');
    expect(halfway.body.reason).toBe('min_interval');
    expect(halfway.body.retry_after_ms).toBe(DEFAULT_MIN_INTERVAL_MS - 5_000);

    ctx.now.value += DEFAULT_MIN_INTERVAL_MS - 5_000;
    const eligible = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(eligible.body.type).toBe('paid');
    expect(eligible.body.next_eligible_at).toBe(ctx.now.value + DEFAULT_MIN_INTERVAL_MS);

    // Frequency cap still applies after the third paid serve.
    ctx.now.value += DEFAULT_MIN_INTERVAL_MS;
    const third = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(third.body.type).toBe('paid');
    ctx.now.value += DEFAULT_MIN_INTERVAL_MS;
    const capped = await serveRaw(ctx, 'sess-timing').expect(200);
    expect(capped.body.type).toBe('house');
    expect(capped.body.reason).toBe('frequency_capped');
    expect(capped.body.retry_after_ms).toBeUndefined();
  });

  it('serves a topic-matched personalized ad as soon as the min interval allows it (default config)', async () => {
    ctx = createTestContext({
      config: { freqCapPerSession: DEFAULT_FREQ_CAP, minIntervalMs: DEFAULT_MIN_INTERVAL_MS },
      random: () => 0.1,
    });
    insertHouseAd(ctx.db, ctx.now.value);
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_a_untargeted', weight: 5 });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_b_targeted', topics: ['api', 'backend'], weight: 4 });

    await grantPersonalization(ctx, 'sess-default-flow', true);
    const firstPaid = await serveRaw(ctx, 'sess-default-flow').expect(200);
    expect(firstPaid.body.type).toBe('paid');
    expect(firstPaid.body.ad.campaign_id).toBe('cmp_a_untargeted');
    expect(firstPaid.body.personalized).toBe(false);

    const context = await shareTopics(ctx, 'sess-default-flow', ['Explain REST API backend design']);
    expect(context.stored).toBe(true);
    expect(context.topics).toEqual(expect.arrayContaining(['api', 'backend']));

    // Within the 15s window the server keeps its frequency semantics: house(min_interval).
    const blocked = await serveRaw(ctx, 'sess-default-flow').expect(200);
    expect(blocked.body.type).toBe('house');
    expect(blocked.body.reason).toBe('min_interval');
    expect(blocked.body.retry_after_ms).toBe(DEFAULT_MIN_INTERVAL_MS);

    ctx.now.value += DEFAULT_MIN_INTERVAL_MS;
    const personalized = await serveRaw(ctx, 'sess-default-flow').expect(200);
    expect(personalized.body.type).toBe('paid');
    expect(personalized.body.ad.campaign_id).toBe('cmp_b_targeted');
    expect(personalized.body.personalized).toBe(true);
    expect(personalized.body.why).toBe('Matched topics: API, Backend');
    expect(personalized.body.matched_topics).toEqual(['api', 'backend']);
    expect(personalized.body.next_eligible_at).toBe(ctx.now.value + DEFAULT_MIN_INTERVAL_MS);
  });

  it('prefers topic-matched campaigns over contextual ones when both match, and falls back to contextual when none do', async () => {
    ctx = createTestContext({
      config: { freqCapPerSession: 10, minIntervalMs: 0 },
      random: () => 0.1,
    });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_a_untargeted', weight: 5 });
    insertCampaign(ctx.db, ctx.now.value, { id: 'cmp_b_targeted', topics: ['databases'], weight: 1 });

    await grantPersonalization(ctx, 'sess-priority', true);
    await shareTopics(ctx, 'sess-priority', ['PostgreSQL query optimization']);

    // Without prioritization, roll 0.1 * 6 = 0.6 would pick the higher-weight untargeted campaign.
    const matched = await serveRaw(ctx, 'sess-priority').expect(200);
    expect(matched.body.type).toBe('paid');
    expect(matched.body.ad.campaign_id).toBe('cmp_b_targeted');
    expect(matched.body.personalized).toBe(true);
    expect(matched.body.why).toBe('Matched topic: Databases');

    await grantPersonalization(ctx, 'sess-fallback', true);
    await shareTopics(ctx, 'sess-fallback', ['Build a React component with Tailwind CSS']);
    const contextual = await serveRaw(ctx, 'sess-fallback').expect(200);
    expect(contextual.body.type).toBe('paid');
    expect(contextual.body.ad.campaign_id).toBe('cmp_a_untargeted');
    expect(contextual.body.personalized).toBe(false);
    expect(contextual.body.why).toBe('Non-personalized: shown based on placement and language only.');
  });
});
