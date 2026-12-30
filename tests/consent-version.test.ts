import { afterEach, describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from '../src/server/services/privacy.js';
import { createTestContext, insertCampaign, insertHouseAd, type TestContext } from './helpers.js';

let ctx: TestContext | null = null;
afterEach(() => {
  ctx?.close();
  ctx = null;
});

function insertStaleConsent(context: TestContext, sessionId: string, personalization = true): void {
  context.db
    .prepare(`
      INSERT INTO consents (session_id, consent_version, choice, personalization, gpc, created_at, updated_at)
      VALUES (?, '2025-01-01', 'accept_all', ?, 0, ?, ?)
    `)
    .run(sessionId, personalization ? 1 : 0, context.now.value, context.now.value);
}

describe('consent version currency', () => {
  it('treats a consent recorded under an older version as undecided: house only, no topic use, banner required', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { billingModel: 'cpm' });
    insertHouseAd(ctx.db, ctx.now.value);
    insertStaleConsent(ctx, 'sess-stale', true);

    const serve = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'chat_top_banner', session_id: 'sess-stale', device: 'desktop' })
      .expect(200);
    expect(serve.body.type).toBe('house');
    expect(serve.body.reason).toBe('consent_required');

    const context = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-stale', messages: ['Explain REST API backend design'] })
      .expect(403);
    expect(context.body.error.code).toBe('CONSENT_REQUIRED');

    const state = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-stale' }).expect(200);
    expect(state.body.consent).toBeNull();
    expect(state.body.decided).toBe(false);
    expect(state.body.banner_required).toBe(true);
    expect(state.body.effective_personalization).toBe(false);
    expect(state.body.topics).toEqual([]);
  });

  it('GPC visitors with a stale consent still receive non-personalized paid ads', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { billingModel: 'cpm' });
    insertHouseAd(ctx.db, ctx.now.value);
    insertStaleConsent(ctx, 'sess-stale-gpc', true);

    const serve = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'chat_top_banner', session_id: 'sess-stale-gpc', device: 'desktop', gpc: '1' })
      .expect(200);
    expect(serve.body.type).toBe('paid');
    expect(serve.body.personalized).toBe(false);
  });

  it('re-consenting under the current version overwrites the stale row and restores paid delivery', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { billingModel: 'cpm' });
    insertHouseAd(ctx.db, ctx.now.value);
    insertStaleConsent(ctx, 'sess-renew', true);

    const saved = await ctx.api
      .post('/api/privacy/consent')
      .send({
        session_id: 'sess-renew',
        choice: 'accept_all',
        personalization: true,
        gpc: false,
        consent_version: CONSENT_VERSION,
      })
      .expect(200);
    expect(saved.body.consent.consent_version).toBe(CONSENT_VERSION);
    expect(saved.body.consent.personalization).toBe(true);

    const serve = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'chat_top_banner', session_id: 'sess-renew', device: 'desktop' })
      .expect(200);
    expect(serve.body.type).toBe('paid');
    expect(serve.body.personalized).toBe(false);
  });

  it('a current-version consent keeps working exactly as before', async () => {
    ctx = createTestContext();
    insertCampaign(ctx.db, ctx.now.value, { billingModel: 'cpm' });
    insertHouseAd(ctx.db, ctx.now.value);
    ctx.db
      .prepare(`
        INSERT INTO consents (session_id, consent_version, choice, personalization, gpc, created_at, updated_at)
        VALUES ('sess-current', ?, 'reject_non_essential', 0, 0, ?, ?)
      `)
      .run(CONSENT_VERSION, ctx.now.value, ctx.now.value);
    const serve = await ctx.api
      .get('/api/ads/serve')
      .query({ placement: 'chat_top_banner', session_id: 'sess-current', device: 'desktop' })
      .expect(200);
    expect(serve.body.type).toBe('paid');
  });
});
