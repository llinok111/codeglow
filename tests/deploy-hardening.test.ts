import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ADMIN_TOKEN,
  loadConfig,
  parseTrustProxy,
  projectRoot,
} from '../src/server/config.js';
import { openDatabase } from '../src/server/db.js';
import { createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;

afterEach(() => {
  ctx?.close();
});

describe('Production configuration and environment variables', () => {
  it('refuses to start in production when ADMIN_TOKEN is missing or still the default', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/default ADMIN_TOKEN/);
    expect(() =>
      loadConfig({ NODE_ENV: 'production', ADMIN_TOKEN: DEFAULT_ADMIN_TOKEN }),
    ).toThrow(/default ADMIN_TOKEN/);
    expect(() =>
      loadConfig({ NODE_ENV: 'production', ADMIN_TOKEN: `  ${DEFAULT_ADMIN_TOKEN}  ` }),
    ).toThrow(/default ADMIN_TOKEN/);

    const prod = loadConfig({ NODE_ENV: 'production', ADMIN_TOKEN: 'prod-strong-token-2026' });
    expect(prod.isProduction).toBe(true);
    expect(prod.nodeEnv).toBe('production');
    expect(prod.adminToken).toBe('prod-strong-token-2026');

    // Development mode keeps the local demo token for zero-config local runs.
    const dev = loadConfig({});
    expect(dev.isProduction).toBe(false);
    expect(dev.adminToken).toBe(DEFAULT_ADMIN_TOKEN);
    expect(dev.host).toBe('127.0.0.1');
    expect(dev.port).toBe(8787);
    expect(dev.llm.provider).toBe('mock');
  });

  it('parses HOST, PORT, DATABASE_PATH, TRUST_PROXY, rate limits, and LLM settings from env', () => {
    const env = loadConfig({
      NODE_ENV: 'production',
      ADMIN_TOKEN: 'prod-strong-token-2026',
      HOST: '0.0.0.0',
      PORT: '9000',
      DATABASE_PATH: 'var/prod.db',
      TRUST_PROXY: 'true',
      RATE_LIMIT_WINDOW_MS: '30000',
      RATE_LIMIT_PUBLIC_MAX: '50',
      RATE_LIMIT_CONTEXT_MAX: '10',
      RATE_LIMIT_ADMIN_MAX: '20',
      RATE_LIMIT_LOGIN_MAX: '5',
      AD_FREQ_CAP_PER_SESSION: '4',
      AD_MIN_INTERVAL_SECONDS: '5',
      AD_TOKEN_TTL_MINUTES: '10',
    });
    expect(env.host).toBe('0.0.0.0');
    expect(env.port).toBe(9000);
    expect(env.dbPath).toBe(path.resolve(projectRoot(), 'var/prod.db'));
    expect(env.trustProxy).toBe(true);
    expect(env.rateLimitWindowMs).toBe(30_000);
    expect(env.rateLimitPublicMax).toBe(50);
    expect(env.rateLimitContextMax).toBe(10);
    expect(env.rateLimitAdminMax).toBe(20);
    expect(env.rateLimitLoginMax).toBe(5);
    expect(env.freqCapPerSession).toBe(4);
    expect(env.minIntervalMs).toBe(5_000);
    expect(env.tokenTtlMs).toBe(600_000);
    expect(env.accessLog).toBe(true);

    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy('1')).toBe(true);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy('loopback')).toBe('loopback');

    const testEnv = loadConfig({ NODE_ENV: 'test' });
    expect(testEnv.accessLog).toBe(false);
  });

  it('configures the OpenAI-compatible LLM adapter and requires a key only when selected', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
    expect(() => loadConfig({ LLM_PROVIDER: 'anthropic' })).toThrow(/Unsupported LLM_PROVIDER/);

    const llm = loadConfig({
      LLM_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_BASE_URL: 'https://api.example.com/v1/',
      OPENAI_MODEL: 'my-model',
      OPENAI_TIMEOUT_MS: '15000',
    });
    expect(llm.llm).toEqual({
      provider: 'openai',
      apiKey: 'sk-test',
      baseUrl: 'https://api.example.com/v1',
      model: 'my-model',
      timeoutMs: 15_000,
    });

    const defaults = loadConfig({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-test' });
    expect(defaults.llm).toMatchObject({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      timeoutMs: 30_000,
    });

    const mock = loadConfig({});
    expect(mock.llm).toEqual({ provider: 'mock', model: 'codeglow-mock-rules-v1' });
  });
});

describe('Rate limiting, security headers, and structured logging', () => {
  it('rate-limits public endpoints per IP + route bucket with 429 and Retry-After, then recovers', async () => {
    ctx = createTestContext({ config: { rateLimitPublicMax: 2, rateLimitWindowMs: 60_000 } });
    const query = { placement: 'chat_top_banner', session_id: 'sess-rl', device: 'desktop' };

    const first = await ctx.api.get('/api/ads/serve').query(query).expect(200);
    expect(first.headers['x-ratelimit-limit']).toBe('2');
    expect(first.headers['x-ratelimit-remaining']).toBe('1');
    await ctx.api.get('/api/ads/serve').query(query).expect(200);
    const limited = await ctx.api.get('/api/ads/serve').query(query).expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeTruthy();
    expect(limited.headers['x-ratelimit-remaining']).toBe('0');

    // Other route buckets are unaffected by the serve limiter.
    await ctx.api.get('/api/advertise/rate-card').expect(200);

    ctx.now.value += 60_001;
    await ctx.api.get('/api/ads/serve').query(query).expect(200);
  });

  it('rate-limits admin login separately from authenticated admin routes', async () => {
    ctx = createTestContext({ config: { rateLimitLoginMax: 2, rateLimitAdminMax: 2 } });
    await ctx.api.post('/api/admin/login').send({ token: 'wrong' }).expect(401);
    await ctx.api.post('/api/admin/login').send({ token: 'wrong' }).expect(401);
    const loginLimited = await ctx.api.post('/api/admin/login').send({ token: 'wrong' }).expect(429);
    expect(loginLimited.body.error.code).toBe('RATE_LIMITED');

    const auth = { Authorization: 'Bearer test-admin-token' };
    await ctx.api.get('/api/admin/overview').set(auth).expect(200);
    await ctx.api.get('/api/admin/overview').set(auth).expect(200);
    const adminLimited = await ctx.api.get('/api/admin/overview').set(auth).expect(429);
    expect(adminLimited.body.error.code).toBe('RATE_LIMITED');
    expect(adminLimited.headers['retry-after']).toBeTruthy();
  });

  it('keeps security headers (CSP, nosniff, frame deny, referrer policy, no x-powered-by) and HSTS behind TLS proxies', async () => {
    ctx = createTestContext({ config: { trustProxy: true } });
    const health = await ctx.api.get('/api/health').expect(200);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(health.headers['permissions-policy']).toContain('camera=()');
    expect(health.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['x-powered-by']).toBeUndefined();
    expect(health.headers['strict-transport-security']).toBeUndefined();

    const httpsHealth = await ctx.api
      .get('/api/health')
      .set('X-Forwarded-Proto', 'https')
      .expect(200);
    expect(httpsHealth.headers['strict-transport-security']).toContain('max-age=31536000');

    const page = await ctx.api.get('/privacy');
    expect(page.headers['content-security-policy']).toContain("script-src 'self'");
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(page.headers['content-security-policy']).not.toContain('unsafe-eval');
  });

  it('writes structured access logs without query strings, session ids, tokens, or request bodies', async () => {
    const captured: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stdout.write);
    try {
      ctx = createTestContext({ config: { accessLog: true } });
      await ctx.api
        .get('/api/ads/serve')
        .query({ placement: 'chat_top_banner', session_id: 'secret-session-id', device: 'desktop' })
        .expect(200);
      await ctx.api
        .post('/api/privacy/consent')
        .send({ session_id: 'secret-session-id', personalization: true, choice: 'accept_all' })
        .expect(200);
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      spy.mockRestore();
    }
    const output = captured.join('');
    const lines = output
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const serveLine = lines.find((line) => line.path === '/api/ads/serve');
    expect(serveLine).toMatchObject({ level: 'info', type: 'access', method: 'GET', path: '/api/ads/serve', status: 200 });
    expect(typeof serveLine?.duration_ms).toBe('number');
    expect(output).not.toContain('secret-session-id');
    expect(output).not.toContain('session_id');
    expect(output).not.toContain('personalization');
    expect(output).not.toContain('accept_all');
  });
});

describe('Deployment artifacts and backup script', () => {
  it('ships Dockerfile, docker-compose.yml, .dockerignore, .env.example, DEPLOY.md, and README files', () => {
    const root = projectRoot();
    const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/FROM node:24-alpine AS build/i);
    expect(dockerfile).toMatch(/FROM node:24-alpine/i);
    expect(dockerfile).toContain('USER node');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).toContain('NODE_ENV=production');
    expect(dockerfile).toContain('CMD ["node", "dist/server/index.js"]');

    const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('services:');
    expect(compose).toContain('volumes:');
    expect(compose).toContain('codeglow_data');
    expect(compose).toContain('/app/data');
    expect(compose).toContain('ADMIN_TOKEN');
    expect(compose).toContain('HOST: 0.0.0.0');
    expect(compose).toContain('healthcheck:');

    const dockerignore = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
    for (const entry of ['node_modules', 'dist', 'data', '.env']) {
      expect(dockerignore).toContain(entry);
    }

    const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    for (const key of [
      'NODE_ENV',
      'PORT',
      'HOST',
      'ADMIN_TOKEN',
      'DATABASE_PATH',
      'OPENAI_API_KEY',
      'OPENAI_BASE_URL',
      'OPENAI_MODEL',
      'RATE_LIMIT_PUBLIC_MAX',
      'TRUST_PROXY',
    ]) {
      expect(envExample).toContain(key);
    }

    const deploy = fs.readFileSync(path.join(root, 'DEPLOY.md'), 'utf8');
    expect(deploy).toContain('Fly.io');
    expect(deploy).toContain('Render');
    expect(deploy).toContain('VPS');
    expect(deploy).toContain('Docker');
    expect(deploy).toMatch(/backup/i);

    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    expect(readme).toContain('$4.00');
    expect(readme).toContain('Privacy Policy');
    expect(fs.existsSync(path.join(root, 'README.zh-CN.md'))).toBe(true);
  });

  it('backup script creates a consistent, verified SQLite copy that can be restored', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-backup-'));
    try {
      const sourceDb = path.join(tempDir, 'adserver.db');
      const backupDb = path.join(tempDir, 'backup', 'copy.db');
      const db = openDatabase(sourceDb);
      db.prepare('INSERT INTO advertisers (id, name, contact, created_at) VALUES (?, ?, ?, ?)').run(
        'adv_backup_test',
        'Backup Test Co',
        'backup@example.com',
        123,
      );
      db.close();

      const result = spawnSync(
        process.execPath,
        [path.join(projectRoot(), 'scripts', 'backup-db.mjs'), sourceDb, backupDb],
        { cwd: projectRoot(), encoding: 'utf8' },
      );
      expect(result.status, result.stderr).toBe(0);
      const parsed = JSON.parse(result.stdout.trim()) as { ok: boolean; integrity: string; tables: number; bytes: number };
      expect(parsed.ok).toBe(true);
      expect(parsed.integrity).toBe('ok');
      expect(parsed.tables).toBeGreaterThanOrEqual(8);
      expect(parsed.bytes).toBeGreaterThan(0);

      const restored = openDatabase(backupDb);
      try {
        const row = restored.prepare('SELECT name FROM advertisers WHERE id = ?').get('adv_backup_test') as
          | { name: string }
          | undefined;
        expect(row?.name).toBe('Backup Test Co');
      } finally {
        restored.close();
      }

      const missing = spawnSync(
        process.execPath,
        [path.join(projectRoot(), 'scripts', 'backup-db.mjs'), path.join(tempDir, 'missing.db')],
        { cwd: projectRoot(), encoding: 'utf8' },
      );
      expect(missing.status).toBe(1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
