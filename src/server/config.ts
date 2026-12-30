import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LlmConfig } from './llm/types.js';

export const DEFAULT_ADMIN_TOKEN = 'capo-admin-2026';
export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_FREQ_CAP = 3;
export const DEFAULT_MIN_INTERVAL_SECONDS = 15;
export const DEFAULT_TOKEN_TTL_MINUTES = 30;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_RATE_LIMIT_PUBLIC_MAX = 300;
export const DEFAULT_RATE_LIMIT_CONTEXT_MAX = 30;
export const DEFAULT_RATE_LIMIT_ADMIN_MAX = 120;
export const DEFAULT_RATE_LIMIT_LOGIN_MAX = 10;

export interface ServerConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  host: string;
  adminToken: string;
  rootDir: string;
  dataDir: string;
  dbPath: string;
  staticDir: string;
  freqCapPerSession: number;
  minIntervalMs: number;
  tokenTtlMs: number;
  seed: boolean;
  trustProxy: boolean | number | string;
  rateLimitWindowMs: number;
  rateLimitPublicMax: number;
  rateLimitContextMax: number;
  rateLimitAdminMax: number;
  rateLimitLoginMax: number;
  accessLog: boolean;
  llm: LlmConfig;
}

export function projectRoot(): string {
  return path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
}

function intFromEnv(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function boolFromEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

export function parseTrustProxy(value: string | undefined): boolean | number | string {
  if (value === undefined || value.trim() === '') return false;
  const normalized = value.trim().toLowerCase();
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (/^\d+$/.test(normalized)) return Number.parseInt(normalized, 10);
  return value.trim();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const rootDir = projectRoot();
  const dataDir = env.DATA_DIR ? path.resolve(rootDir, env.DATA_DIR) : path.join(rootDir, 'data');
  const explicitDbPath = (env.DATABASE_PATH ?? env.DB_PATH ?? '').trim();
  const dbPath = explicitDbPath ? path.resolve(rootDir, explicitDbPath) : path.join(dataDir, 'adserver.db');
  const staticDir = env.STATIC_DIR ? path.resolve(rootDir, env.STATIC_DIR) : path.join(rootDir, 'dist', 'client');

  const nodeEnv = (env.NODE_ENV ?? 'development').trim().toLowerCase() || 'development';
  const isProduction = nodeEnv === 'production';
  const adminToken = (env.ADMIN_TOKEN ?? '').trim() || DEFAULT_ADMIN_TOKEN;
  if (isProduction && adminToken === DEFAULT_ADMIN_TOKEN) {
    throw new Error(
      'Refusing to start in production with the default ADMIN_TOKEN. Set a strong, unique ADMIN_TOKEN environment variable.',
    );
  }

  const providerRaw = (env.LLM_PROVIDER ?? 'mock').trim().toLowerCase();
  if (providerRaw !== 'mock' && providerRaw !== 'openai') {
    throw new Error(`Unsupported LLM_PROVIDER: ${providerRaw} (expected "mock" or "openai")`);
  }
  let llm: LlmConfig;
  if (providerRaw === 'openai') {
    const apiKey = (env.OPENAI_API_KEY ?? '').trim();
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is required when LLM_PROVIDER=openai');
    }
    llm = {
      provider: 'openai',
      apiKey,
      baseUrl: (env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, ''),
      model: (env.OPENAI_MODEL ?? 'gpt-4o-mini').trim() || 'gpt-4o-mini',
      timeoutMs: intFromEnv(env.OPENAI_TIMEOUT_MS, 30_000, 1_000, 120_000),
    };
  } else {
    llm = { provider: 'mock', model: 'codeglow-mock-rules-v1' };
  }

  return {
    nodeEnv,
    isProduction,
    port: intFromEnv(env.PORT, DEFAULT_PORT, 1, 65_535),
    host: (env.HOST ?? DEFAULT_HOST).trim() || DEFAULT_HOST,
    adminToken,
    rootDir,
    dataDir,
    dbPath,
    staticDir,
    freqCapPerSession: intFromEnv(env.AD_FREQ_CAP_PER_SESSION, DEFAULT_FREQ_CAP, 1, 100),
    minIntervalMs: intFromEnv(env.AD_MIN_INTERVAL_SECONDS, DEFAULT_MIN_INTERVAL_SECONDS, 0, 86_400) * 1000,
    tokenTtlMs: intFromEnv(env.AD_TOKEN_TTL_MINUTES, DEFAULT_TOKEN_TTL_MINUTES, 1, 1440) * 60_000,
    seed: boolFromEnv(env.SEED_DATA, true),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    rateLimitWindowMs: intFromEnv(env.RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS, 1_000, 86_400_000),
    rateLimitPublicMax: intFromEnv(env.RATE_LIMIT_PUBLIC_MAX, DEFAULT_RATE_LIMIT_PUBLIC_MAX, 1, 100_000),
    rateLimitContextMax: intFromEnv(env.RATE_LIMIT_CONTEXT_MAX, DEFAULT_RATE_LIMIT_CONTEXT_MAX, 1, 100_000),
    rateLimitAdminMax: intFromEnv(env.RATE_LIMIT_ADMIN_MAX, DEFAULT_RATE_LIMIT_ADMIN_MAX, 1, 100_000),
    rateLimitLoginMax: intFromEnv(env.RATE_LIMIT_LOGIN_MAX, DEFAULT_RATE_LIMIT_LOGIN_MAX, 1, 100_000),
    accessLog: boolFromEnv(env.ACCESS_LOG, nodeEnv !== 'test'),
    llm,
  };
}
