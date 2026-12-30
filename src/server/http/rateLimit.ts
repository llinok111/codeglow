import type { NextFunction, Request, Response } from 'express';
import { sendError } from './errors.js';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  bucket: string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export interface RateLimiter {
  (req: Request, res: Response, next: NextFunction): void;
  reset: () => void;
}

export function createRateLimiter(options: RateLimitOptions, clock: () => number = Date.now): RateLimiter {
  const hits = new Map<string, BucketEntry>();
  let lastSweep = clock();

  const sweep = (now: number): void => {
    if (now - lastSweep < options.windowMs && hits.size < 5000) return;
    lastSweep = now;
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  };

  const limiter = ((req: Request, res: Response, next: NextFunction) => {
    const now = clock();
    sweep(now);
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.bucket}:${ip}`;
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + options.windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, options.max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));
    if (entry.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please try again later.');
      return;
    }
    next();
  }) as RateLimiter;

  limiter.reset = () => hits.clear();
  return limiter;
}
