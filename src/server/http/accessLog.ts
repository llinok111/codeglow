import type { NextFunction, Request, Response } from 'express';

/**
 * Structured access log. Logs only method, pathname, status, and duration.
 * Query strings, request bodies, cookies, tokens, session ids, and chat content are never logged.
 */
export function createAccessLogger(clock: () => number = Date.now) {
  return function accessLog(req: Request, res: Response, next: NextFunction): void {
    const started = clock();
    // Capture the full path before routers rewrite req.url while handling the request.
    const path = req.path;
    res.on('finish', () => {
      if (path.startsWith('/assets/') || path === '/favicon.ico') return;
      const entry = {
        time: new Date().toISOString(),
        level: 'info',
        type: 'access',
        method: req.method,
        path,
        status: res.statusCode,
        duration_ms: Math.max(0, clock() - started),
      };
      process.stdout.write(`${JSON.stringify(entry)}\n`);
    });
    next();
  };
}
