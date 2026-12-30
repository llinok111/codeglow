import { afterEach, describe, expect, it } from 'vitest';
import { CONSENT_VERSION, CONTEXT_TTL_MS } from '../src/server/services/privacy.js';
import { SENSITIVE_CATEGORIES, detectSensitiveCategory, extractTopics, TOPICS } from '../src/server/services/topics.js';
import {
  countRows,
  createTestContext,
  grantPersonalization,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;

afterEach(() => {
  ctx?.close();
});

describe('Consent API — GET/POST /api/privacy/consent', () => {
  it('returns an undecided state for an unknown session', async () => {
    ctx = createTestContext();
    const res = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-new' }).expect(200);
    expect(res.body).toMatchObject({
      consent: null,
      decided: false,
      banner_required: true,
      gpc_detected: false,
      effective_personalization: false,
      topics: [],
      topics_expires_at: null,
    });
  });

  it('rejects missing or malformed session ids and invalid consent payloads', async () => {
    ctx = createTestContext();
    const noSession = await ctx.api.get('/api/privacy/consent').expect(400);
    expect(noSession.body.error.code).toBe('INVALID_SESSION_ID');

    const badSession = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'bad id!', personalization: true })
      .expect(400);
    expect(badSession.body.error.code).toBe('INVALID_SESSION_ID');

    const missingFlag = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-1' })
      .expect(400);
    expect(missingFlag.body.error.code).toBe('VALIDATION_ERROR');
    expect(missingFlag.body.error.fields.personalization).toBeTruthy();

    const badChoice = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-1', personalization: true, choice: 'accept_everything' })
      .expect(400);
    expect(badChoice.body.error.fields.choice).toBeTruthy();

    const badGpc = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-1', personalization: true, gpc: 'yes' })
      .expect(400);
    expect(badGpc.body.error.fields.gpc).toBeTruthy();

    const badVersion = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-1', personalization: true, consent_version: 'v 1/2!' })
      .expect(400);
    expect(badVersion.body.error.fields.consent_version).toBeTruthy();
  });

  it('saves and returns consent with version, boolean personalization, and timestamps', async () => {
    ctx = createTestContext();
    const res = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-1', personalization: true, choice: 'accept_all', gpc: false, consent_version: CONSENT_VERSION })
      .expect(200);
    expect(res.body.context_cleared).toBe(false);
    expect(res.body.consent).toMatchObject({
      session_id: 'sess-1',
      consent_version: CONSENT_VERSION,
      choice: 'accept_all',
      personalization: true,
      gpc: false,
    });
    expect(res.body.consent.created_at).toBe(new Date(ctx.now.value).toISOString());
    expect(res.body.consent.updated_at).toBe(new Date(ctx.now.value).toISOString());

    const fetched = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-1' }).expect(200);
    expect(fetched.body).toMatchObject({
      decided: true,
      banner_required: false,
      gpc_detected: false,
      effective_personalization: true,
    });
    expect(fetched.body.consent.personalization).toBe(true);
  });

  it('treats Global Privacy Control (body.gpc or Sec-GPC header) as a binding opt-out', async () => {
    ctx = createTestContext();
    const viaBody = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-gpc-body', personalization: true, gpc: true, choice: 'accept_all' })
      .expect(200);
    expect(viaBody.body.consent).toMatchObject({ personalization: false, gpc: true });

    const fetched = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-gpc-body' }).expect(200);
    expect(fetched.body).toMatchObject({
      decided: true,
      gpc_detected: true,
      effective_personalization: false,
    });

    const viaHeader = await ctx.api
      .post('/api/privacy/consent')
      .set('Sec-GPC', '1')
      .send({ session_id: 'sess-gpc-header', personalization: true, choice: 'accept_all' })
      .expect(200);
    expect(viaHeader.body.consent).toMatchObject({ personalization: false, gpc: true });

    const headerGet = await ctx.api
      .get('/api/privacy/consent')
      .query({ session_id: 'sess-undecided' })
      .set('Sec-GPC', '1')
      .expect(200);
    expect(headerGet.body).toMatchObject({
      decided: false,
      banner_required: false,
      gpc_detected: true,
      effective_personalization: false,
    });

    await grantPersonalization(ctx, 'sess-gpc-context', true);
    const context = await ctx.api
      .post('/api/ads/context')
      .set('Sec-GPC', '1')
      .send({ session_id: 'sess-gpc-context', messages: ['PostgreSQL index tuning'] })
      .expect(403);
    expect(context.body.error.code).toBe('CONSENT_REQUIRED');
  });

  it('withdrawing personalization clears any stored topics immediately', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-withdraw', true);
    await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-withdraw', messages: ['Help me tune a PostgreSQL query'] })
      .expect(200);
    expect(countRows(ctx.db, 'ad_context')).toBe(1);

    const res = await ctx.api
      .post('/api/privacy/consent')
      .send({ session_id: 'sess-withdraw', personalization: false, choice: 'reject_non_essential' })
      .expect(200);
    expect(res.body.context_cleared).toBe(true);
    expect(res.body.consent.personalization).toBe(false);
    expect(countRows(ctx.db, 'ad_context')).toBe(0);
  });
});

describe('DELETE /api/privacy/data', () => {
  it('deletes the consent record and stored topics for the session', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-delete', true);
    await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-delete', messages: ['Kubernetes deployment pipeline'] })
      .expect(200);
    expect(countRows(ctx.db, 'consents')).toBe(1);
    expect(countRows(ctx.db, 'ad_context')).toBe(1);

    const del = await ctx.api.delete('/api/privacy/data').send({ session_id: 'sess-delete' }).expect(200);
    expect(del.body).toEqual({
      session_id: 'sess-delete',
      deleted: { consent: true, context: true },
    });
    expect(countRows(ctx.db, 'consents')).toBe(0);
    expect(countRows(ctx.db, 'ad_context')).toBe(0);

    const again = await ctx.api.delete('/api/privacy/data').query({ session_id: 'sess-delete' }).expect(200);
    expect(again.body.deleted).toEqual({ consent: false, context: false });

    const state = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-delete' }).expect(200);
    expect(state.body).toMatchObject({ consent: null, decided: false, banner_required: true, topics: [] });

    const noSession = await ctx.api.delete('/api/privacy/data').send({}).expect(400);
    expect(noSession.body.error.code).toBe('INVALID_SESSION_ID');
  });

  it('does not affect other sessions', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-a', true);
    await grantPersonalization(ctx, 'sess-b', true);
    await ctx.api.delete('/api/privacy/data').send({ session_id: 'sess-a' }).expect(200);
    const b = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-b' }).expect(200);
    expect(b.body.consent.personalization).toBe(true);
  });
});

describe('POST /api/ads/context — consent-gated topic extraction', () => {
  it('rejects requests without opt-in consent (undecided or rejected) and stores nothing', async () => {
    ctx = createTestContext();
    const undecided = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-undecided', messages: ['PostgreSQL query optimization'] })
      .expect(403);
    expect(undecided.body.error.code).toBe('CONSENT_REQUIRED');
    expect(countRows(ctx.db, 'ad_context')).toBe(0);

    await grantPersonalization(ctx, 'sess-rejected', false);
    const rejected = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-rejected', messages: ['PostgreSQL query optimization'] })
      .expect(403);
    expect(rejected.body.error.code).toBe('CONSENT_REQUIRED');
    expect(countRows(ctx.db, 'ad_context')).toBe(0);
  });

  it('extracts deterministic allowlisted topics and stores only session_id + topics + expiry (never raw text)', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-extract', true);
    const rawText = 'Help me optimize a PostgreSQL query with an index for our Node.js Express API';
    const res = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-extract', messages: [rawText] })
      .expect(200);
    expect(res.body.stored).toBe(true);
    expect(res.body.suppressed).toBe(false);
    expect(res.body.topics).toContain('databases');
    expect(res.body.topics).toContain('backend');
    expect(res.body.expires_at).toBe(new Date(ctx.now.value + CONTEXT_TTL_MS).toISOString());

    const allowedKeys = new Set(TOPICS.map((topic) => topic.key));
    for (const topic of res.body.topics) expect(allowedKeys.has(topic)).toBe(true);
    expect(res.body.topics.length).toBeLessThanOrEqual(5);

    const row = ctx.db.prepare('SELECT * FROM ad_context WHERE session_id = ?').get('sess-extract') as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual(['expires_at', 'session_id', 'topics_json', 'updated_at']);
    expect(JSON.parse(String(row.topics_json))).toEqual(res.body.topics);
    expect(JSON.stringify(row)).not.toContain('PostgreSQL');
    expect(JSON.stringify(row)).not.toContain('Express');
    expect(Number(row.expires_at)).toBe(ctx.now.value + CONTEXT_TTL_MS);

    const state = await ctx.api.get('/api/privacy/consent').query({ session_id: 'sess-extract' }).expect(200);
    expect(state.body.topics).toEqual(res.body.topics);
    expect(state.body.topics_expires_at).toBe(new Date(ctx.now.value + CONTEXT_TTL_MS).toISOString());
  });

  it('validates message count, types, and truncates each message to 500 characters', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-limits', true);

    const tooMany = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-limits', messages: ['one', 'two', 'three', 'four'] })
      .expect(400);
    expect(tooMany.body.error.code).toBe('VALIDATION_ERROR');

    const notArray = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-limits', messages: 'PostgreSQL' })
      .expect(400);
    expect(notArray.body.error.code).toBe('VALIDATION_ERROR');

    const nonString = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-limits', messages: [123] })
      .expect(400);
    expect(nonString.body.error.code).toBe('VALIDATION_ERROR');

    const empty = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-limits', messages: ['   '] })
      .expect(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    // Keyword beyond 500 chars is truncated away and never extracted.
    const lateKeyword = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-limits', messages: [`${'x'.repeat(520)} kubernetes docker`] })
      .expect(200);
    expect(lateKeyword.body.stored).toBe(false);
    expect(lateKeyword.body.topics).toEqual([]);

    const earlyKeyword = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-limits', messages: [`kubernetes docker ${'x'.repeat(600)}`] })
      .expect(200);
    expect(earlyKeyword.body.stored).toBe(true);
    expect(earlyKeyword.body.topics).toContain('devops');
  });

  it('enforces a request body cap on /api/ads/context (8kb → 413)', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-big', true);
    const huge = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-big', messages: ['PostgreSQL '.repeat(1200)] })
      .expect(413);
    expect(huge.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(countRows(ctx.db, 'ad_context')).toBe(0);
  });

  it('rate-limits the context endpoint per IP with 429 and Retry-After, then recovers after the window', async () => {
    ctx = createTestContext({ config: { rateLimitContextMax: 2, rateLimitWindowMs: 60_000 } });
    await grantPersonalization(ctx, 'sess-rate', true);
    const body = { session_id: 'sess-rate', messages: ['PostgreSQL query'] };

    await ctx.api.post('/api/ads/context').send(body).expect(200);
    await ctx.api.post('/api/ads/context').send(body).expect(200);
    const limited = await ctx.api.post('/api/ads/context').send(body).expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeTruthy();
    expect(limited.headers['x-ratelimit-remaining']).toBe('0');

    ctx.now.value += 60_001;
    await ctx.api.post('/api/ads/context').send(body).expect(200);
  });
});

describe('Sensitive-topic blocklist and topic taxonomy', () => {
  it('has 13 sensitive categories and discards ALL topics when any category matches', async () => {
    expect(SENSITIVE_CATEGORIES).toHaveLength(13);
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-sensitive', true);

    const samples = [
      'I need medical advice about cancer treatment while writing a SQL query',
      'Tell me about church prayer and React components',
      'Who should I vote for in the election? Also PostgreSQL',
      'I am gay and learning Kubernetes deployment',
      'My racial ethnicity and CSS layout question',
      'Trade union membership and Docker containers',
      'A genetic test and genome data with Python pandas',
      'I am bankrupt with debt and need a loan while coding SQL',
      'My child is a teenager and I am building an Express API',
      'Best casino betting and lottery strategy with React',
      'I drink beer and smoke cigarettes while writing SQL',
      'I have a criminal record and a lawsuit, also Docker',
      'Thinking about suicide and self-harm while learning JavaScript',
    ];
    for (const [index, sample] of samples.entries()) {
      const sessionId = `sess-sensitive-${index}`;
      await grantPersonalization(ctx, sessionId, true);
      const res = await ctx.api
        .post('/api/ads/context')
        .send({ session_id: sessionId, messages: [sample] })
        .expect(200);
      expect(res.body, sample).toMatchObject({ stored: false, suppressed: true, topics: [] });
    }
  });

  it('discards all topics on a sensitive hit, stores no matched words, and keeps suppressing for the TTL window', async () => {
    ctx = createTestContext();
    await grantPersonalization(ctx, 'sess-sensitive-detail', true);

    const first = await ctx.api
      .post('/api/ads/context')
      .send({
        session_id: 'sess-sensitive-detail',
        messages: ['My medical diagnosis and PostgreSQL query optimization'],
      })
      .expect(200);
    expect(first.body).toMatchObject({ stored: false, suppressed: true, topics: [] });

    const row = ctx.db.prepare('SELECT * FROM ad_context WHERE session_id = ?').get('sess-sensitive-detail') as {
      topics_json: string;
      expires_at: number;
    };
    expect(JSON.parse(row.topics_json)).toEqual([]);
    const serialized = JSON.stringify(row);
    expect(serialized).not.toContain('medical');
    expect(serialized).not.toContain('diagnosis');
    expect(serialized).not.toContain('PostgreSQL');

    // Sticky within TTL: a later innocuous developer question still yields no topics.
    const second = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-sensitive-detail', messages: ['Now let us talk about PostgreSQL indexes'] })
      .expect(200);
    expect(second.body).toMatchObject({ stored: false, suppressed: true, topics: [] });

    // After the TTL window expires, extraction works again.
    ctx.now.value += CONTEXT_TTL_MS + 1;
    const third = await ctx.api
      .post('/api/ads/context')
      .send({ session_id: 'sess-sensitive-detail', messages: ['Now let us talk about PostgreSQL indexes'] })
      .expect(200);
    expect(third.body.stored).toBe(true);
    expect(third.body.topics).toContain('databases');
  });

  it('does not treat benign developer phrases like "health check" or "race condition" as sensitive', () => {
    expect(detectSensitiveCategory('Add a health check endpoint to my Express API')).toBeNull();
    expect(detectSensitiveCategory('Fix the race condition in this JavaScript code')).toBeNull();
    expect(detectSensitiveCategory('Use a TypeScript union type for the props')).toBeNull();
    const extraction = extractTopics(['How do I add a health check endpoint to Express?']);
    expect(extraction.sensitive).toBe(false);
    expect(extraction.topics).toContain('api');
  });

  it('extracts expected developer topics deterministically across English and Chinese prompts', () => {
    const cases: Array<{ text: string; expected: string[] }> = [
      { text: 'Build a React component with Tailwind CSS', expected: ['frontend'] },
      { text: 'Docker Kubernetes CI/CD deployment pipeline', expected: ['devops'] },
      { text: 'Stripe checkout subscription billing', expected: ['ecommerce'] },
      { text: 'Fine-tune an LLM with embeddings and RAG', expected: ['ai-ml'] },
      { text: 'Playwright end-to-end tests with coverage', expected: ['testing'] },
      { text: 'Configure DNS and a .dev domain name with a VPS', expected: ['domain-hosting'] },
      { text: 'Figma icon library and SVG typography', expected: ['design-icons'] },
      { text: 'Prepare for a technical interview and update my resume', expected: ['career'] },
      { text: '用 Python 写一个快速排序', expected: ['languages'] },
      { text: '数据库查询优化与索引', expected: ['databases'] },
    ];
    for (const testCase of cases) {
      const result = extractTopics([testCase.text]);
      expect(result.sensitive, testCase.text).toBe(false);
      for (const topic of testCase.expected) {
        expect(result.topics, `${testCase.text} → ${topic}`).toContain(topic);
      }
    }
    // Deterministic: same input yields the same topics and order.
    const a = extractTopics(['React TypeScript PostgreSQL Docker Kubernetes']);
    const b = extractTopics(['React TypeScript PostgreSQL Docker Kubernetes']);
    expect(a).toEqual(b);
  });
});
