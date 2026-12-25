import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { Router } from 'express';

const serverRoute = /^\/(?:api|health|ready|metrics|\.well-known|socket\.io)(?:\/|$)/i;

export function createWebRouter(webDist: string): Router {
  const index = join(webDist, 'index.html');
  if (!existsSync(index)) {
    throw new Error('SERVE_WEB requires a built frontend. Run npm run build first.');
  }

  const router = Router();
  const files = express.static(webDist, { redirect: false });
  router.get('/{*path}', (req, res, next) => {
    if (serverRoute.test(req.path)) return next();
    files(req, res, (error?: unknown) => {
      // Only browser navigations should fall back to the SPA, never missing assets.
      if (
        error ||
        req.path.includes('.') ||
        req.path.startsWith('/assets/') ||
        !req.accepts('html')
      ) {
        return next(error);
      }
      res.sendFile(index);
    });
  });
  return router;
}
