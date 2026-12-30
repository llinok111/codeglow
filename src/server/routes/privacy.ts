import { Router } from 'express';
import type { ServerConfig } from '../config.js';
import type { Db } from '../db.js';
import { createRateLimiter } from '../http/rateLimit.js';
import {
  deletePrivacyData,
  getPrivacyState,
  saveConsent,
  validateSessionId,
} from '../services/privacy.js';

export interface PrivacyRouteDeps {
  db: Db;
  config: ServerConfig;
  now: () => number;
}

export function createPrivacyRouter(deps: PrivacyRouteDeps): Router {
  const router = Router();
  const { config, now } = deps;

  router.use(
    createRateLimiter(
      { windowMs: config.rateLimitWindowMs, max: config.rateLimitPublicMax, bucket: 'privacy' },
      now,
    ),
  );

  router.get('/consent', (req, res) => {
    const sessionId = validateSessionId(req.query.session_id);
    const state = getPrivacyState(deps.db, sessionId, now());
    const gpcSignal = req.headers['sec-gpc'] === '1' || req.query.gpc === '1';
    const gpcDetected = gpcSignal || state.consent?.gpc === true;
    res.json({
      ...state,
      decided: state.consent !== null,
      banner_required: state.consent === null && !gpcDetected,
      gpc_detected: gpcDetected,
      effective_personalization: !gpcDetected && state.consent?.personalization === true,
    });
  });

  router.post('/consent', (req, res) => {
    const gpcSignal = req.headers['sec-gpc'] === '1' || req.query.gpc === '1';
    const result = saveConsent(deps.db, req.body, now(), gpcSignal);
    res.json(result);
  });

  router.delete('/data', (req, res) => {
    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as { session_id?: unknown };
    const raw = body.session_id ?? req.query.session_id;
    const sessionId = validateSessionId(raw);
    res.json(deletePrivacyData(deps.db, sessionId));
  });

  return router;
}
