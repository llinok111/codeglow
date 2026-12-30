import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { loadConfig, type ServerConfig } from './config.js';
import { openDatabase, type Db } from './db.js';
import { createAccessLogger } from './http/accessLog.js';
import { ApiError, sendError } from './http/errors.js';
import { createLLMProvider, type LLMProvider } from './llm/index.js';
import { createAdminRouter } from './routes/admin.js';
import { createAdsRouter } from './routes/ads.js';
import { createAdvertiseRouter } from './routes/advertise.js';
import { createChatRouter } from './routes/chat.js';
import { createPrivacyRouter } from './routes/privacy.js';
import { seedIfEmpty } from './seed.js';
import { CONSENT_VERSION } from './services/privacy.js';
import { toIso } from './utils.js';

export interface CreateAppOptions {
  config?: ServerConfig;
  now?: () => number;
  random?: () => number;
  llm?: LLMProvider;
  db?: Db;
}

export interface AppBundle {
  app: Express;
  db: Db;
  config: ServerConfig;
  close: () => void;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https: http:",
  "connect-src 'self'",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const SPA_ROUTES = ['/', '/advertise', '/admin', '/privacy', '/terms', '/privacy-settings', '/settings/privacy'];

export function createApp(options: CreateAppOptions = {}): AppBundle {
  const config = options.config ?? loadConfig();
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const db = options.db ?? openDatabase(config.dbPath);
  const llm = options.llm ?? createLLMProvider(config.llm);

  if (config.seed) {
    seedIfEmpty(db, now());
  }

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy !== false) {
    app.set('trust proxy', config.trustProxy);
  }

  if (config.accessLog) {
    app.use(createAccessLogger(now));
  }

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Content-Security-Policy', CSP);
    }
    next();
  });

  // The ad-context endpoint accepts only up to 3 short user messages, so it gets a stricter body cap.
  app.use('/api/ads/context', express.json({ limit: '8kb' }));
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'codeglow-adcoder',
      placement: 'chat_top_banner',
      llm: { provider: llm.name, model: llm.model },
      personalization: 'consent-gated',
      consent_version: CONSENT_VERSION,
      time: toIso(now()),
    });
  });

  app.use('/api/ads', createAdsRouter({ db, config, now, random }));
  app.use('/api/advertise', createAdvertiseRouter({ db, config, now }));
  app.use('/api/admin', createAdminRouter({ db, config, now }));
  app.use('/api/chat', createChatRouter({ llm }));
  app.use('/api/privacy', createPrivacyRouter({ db, config, now }));

  app.use('/api', (_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'API route not found');
  });

  const indexPath = path.join(config.staticDir, 'index.html');
  const hasBuiltClient = fs.existsSync(indexPath);

  if (hasBuiltClient) {
    app.use(
      express.static(config.staticDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path.startsWith('/api') || req.path.startsWith('/assets/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: config.staticDir });
    });
  } else {
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method === 'GET' && SPA_ROUTES.includes(req.path)) {
        res
          .status(503)
          .type('text/plain; charset=utf-8')
          .send('The frontend has not been built yet. Run "npm run build" in the project root and then "npm start", or use "npm run dev".');
        return;
      }
      next();
    });
  }

  app.use((_req: Request, res: Response) => {
    sendError(res, 404, 'NOT_FOUND', 'Resource not found');
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (err instanceof ApiError) {
      sendError(res, err.status, err.code, err.message, err.fields);
      return;
    }
    const typed = err as { type?: string; status?: number };
    if (typed?.type === 'entity.parse.failed') {
      sendError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
      return;
    }
    if (typed?.type === 'entity.too.large') {
      sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
      return;
    }
    console.error(
      JSON.stringify({
        time: new Date().toISOString(),
        level: 'error',
        type: 'unhandled_error',
        message: err instanceof Error ? err.message.slice(0, 200) : 'unknown error',
      }),
    );
    sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
  });

  return {
    app,
    db,
    config,
    close: () => {
      try {
        db.close();
      } catch {
        // already closed
      }
    },
  };
}
