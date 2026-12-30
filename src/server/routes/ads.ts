import { Router } from 'express';
import type { ServerConfig } from '../config.js';
import type { Db } from '../db.js';
import { ApiError } from '../http/errors.js';
import { createRateLimiter } from '../http/rateLimit.js';
import {
  SUPPORTED_PLACEMENTS,
  recordClick,
  recordImpression,
  serveAd,
} from '../services/ads.js';
import { storeAdContext } from '../services/privacy.js';
import type { DeviceType } from '../types.js';

export interface AdRouteDeps {
  db: Db;
  config: ServerConfig;
  now: () => number;
  random: () => number;
}

export function createAdsRouter(deps: AdRouteDeps): Router {
  const router = Router();
  const { config, now } = deps;
  const limit = (bucket: string, max: number) =>
    createRateLimiter({ windowMs: config.rateLimitWindowMs, max, bucket }, now);

  router.get('/serve', limit('ads-serve', config.rateLimitPublicMax), (req, res) => {
    const placement = typeof req.query.placement === 'string' ? req.query.placement.trim() : '';
    if (!placement) {
      throw new ApiError(400, 'PLACEMENT_REQUIRED', 'Missing placement parameter');
    }
    if (!(SUPPORTED_PLACEMENTS as readonly string[]).includes(placement)) {
      throw new ApiError(400, 'UNSUPPORTED_PLACEMENT', 'Unsupported placement; only chat_top_banner is supported');
    }

    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id.trim() : '';
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(sessionId)) {
      throw new ApiError(
        400,
        'INVALID_SESSION_ID',
        'session_id is missing or invalid (1–128 characters: letters, digits, . _ : -)',
      );
    }

    const deviceRaw =
      typeof req.query.device === 'string' && req.query.device.trim().length > 0
        ? req.query.device.trim().toLowerCase()
        : 'desktop';
    if (deviceRaw !== 'desktop' && deviceRaw !== 'mobile') {
      throw new ApiError(400, 'INVALID_DEVICE', 'device must be desktop or mobile');
    }

    const languageRaw = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : '';
    const language = languageRaw === 'zh' ? 'zh' : 'en';
    const gpcSignal = req.headers['sec-gpc'] === '1' || req.query.gpc === '1';

    const result = serveAd(
      deps.db,
      deps.config,
      { placement, sessionId, device: deviceRaw as DeviceType, language, gpcSignal },
      deps.now(),
      deps.random,
    );
    res.json(result);
  });

  router.post('/context', limit('ads-context', config.rateLimitContextMax), (req, res) => {
    const gpcSignal = req.headers['sec-gpc'] === '1' || req.query.gpc === '1';
    const result = storeAdContext(deps.db, req.body, now(), gpcSignal);
    res.json(result);
  });

  router.post('/impression', limit('ads-impression', config.rateLimitPublicMax), (req, res) => {
    const body = req.body as { token?: unknown } | undefined;
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    if (!token) {
      throw new ApiError(400, 'INVALID_TOKEN', 'Missing token');
    }
    const result = recordImpression(deps.db, deps.config, token, deps.now());
    res.json(result);
  });

  router.get('/click/:token', limit('ads-click', config.rateLimitPublicMax), (req, res) => {
    const token = typeof req.params.token === 'string' ? req.params.token : '';
    const result = recordClick(deps.db, deps.config, token, deps.now());
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, result.location);
  });

  return router;
}
