import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { ServerConfig } from '../config.js';
import type { Db } from '../db.js';
import { ApiError } from '../http/errors.js';
import { createRateLimiter } from '../http/rateLimit.js';
import {
  activateCampaign,
  pauseCampaign,
  reviewCampaign,
} from '../services/campaigns.js';
import { getCampaignView, getOverview, listCampaignViews } from '../services/reporting.js';
import type { CampaignStatus } from '../types.js';

export interface AdminRouteDeps {
  db: Db;
  config: ServerConfig;
  now: () => number;
}

const CAMPAIGN_STATUSES: CampaignStatus[] = [
  'draft',
  'pending_review',
  'active',
  'paused',
  'rejected',
  'exhausted',
];

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractAdminToken(req: Request): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const headerToken = req.headers['x-admin-token'];
  if (typeof headerToken === 'string') return headerToken.trim();
  return '';
}

export function createAdminRouter(deps: AdminRouteDeps): Router {
  const router = Router();
  const { config, now } = deps;

  const loginLimiter = createRateLimiter(
    { windowMs: config.rateLimitWindowMs, max: config.rateLimitLoginMax, bucket: 'admin-login' },
    now,
  );
  const adminLimiter = createRateLimiter(
    { windowMs: config.rateLimitWindowMs, max: config.rateLimitAdminMax, bucket: 'admin' },
    now,
  );

  router.post('/login', loginLimiter, (req, res) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as { token?: unknown };
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token || !timingSafeStringEqual(token, deps.config.adminToken)) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Incorrect admin token');
    }
    res.json({ ok: true });
  });

  router.use(adminLimiter);

  router.use((req: Request, _res: Response, next: NextFunction) => {
    const token = extractAdminToken(req);
    if (!token || !timingSafeStringEqual(token, deps.config.adminToken)) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Admin token required. Send Authorization: Bearer <token>'));
      return;
    }
    next();
  });

  router.get('/overview', (_req, res) => {
    res.json(getOverview(deps.db, deps.now()));
  });

  router.get('/campaigns', (req, res) => {
    const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (statusRaw && !CAMPAIGN_STATUSES.includes(statusRaw as CampaignStatus)) {
      throw new ApiError(400, 'INVALID_STATUS', 'Unsupported status filter');
    }
    const status = statusRaw ? (statusRaw as CampaignStatus) : undefined;
    res.json({ campaigns: listCampaignViews(deps.db, deps.now(), status) });
  });

  router.get('/campaigns/:id', (req, res) => {
    res.json({ campaign: getCampaignView(deps.db, req.params.id, deps.now()) });
  });

  router.post('/campaigns/:id/review', (req, res) => {
    const result = reviewCampaign(deps.db, req.params.id, req.body, deps.now());
    res.json(result);
  });

  router.post('/campaigns/:id/activate', (req, res) => {
    const campaign = activateCampaign(deps.db, req.params.id, deps.now());
    res.json({ campaign });
  });

  router.post('/campaigns/:id/pause', (req, res) => {
    const campaign = pauseCampaign(deps.db, req.params.id, deps.now());
    res.json({ campaign });
  });

  return router;
}
