import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { Redis } from 'ioredis';
import {
  analyticsQuerySchema,
  hotspotsQuerySchema,
  scoringConfigSchema,
  type AnalyticsQuery,
  type HotspotsQuery,
  type ScoringConfig,
} from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { getScoringConfig, updateScoringConfig } from '../config/scoringConfig.service.js';
import {
  exportAnalyticsCsv,
  getAdminAnalyticsOverview,
  getHotspots,
  getPublicSummary,
} from './analytics.service.js';

export function createPublicAnalyticsRouter(options: {
  redisClient?: Redis | null | undefined;
}): Router {
  const router = Router();

  router.get(
    '/hotspots',
    validateRequest({ query: hotspotsQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: HotspotsQuery }).query;
      const result = await getHotspots(query, options.redisClient);
      res.status(200).json(result);
    },
  );

  router.get('/summary', async (_req: Request, res: Response) => {
    const result = await getPublicSummary(options.redisClient);
    res.status(200).json(result);
  });

  return router;
}

export function createAdminAnalyticsRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/overview',
    options.requireAuth,
    requirePolicy('authority:analytics_read'),
    validateRequest({ query: analyticsQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const query = (res.locals.validated as { query: AnalyticsQuery }).query;
      const result = await getAdminAnalyticsOverview(req.authUser, query);
      res.status(200).json(result);
    },
  );

  router.get(
    '/export.csv',
    options.requireAuth,
    requirePolicy('authority:analytics_read'),
    validateRequest({ query: analyticsQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const query = (res.locals.validated as { query: AnalyticsQuery }).query;
      const csv = await exportAnalyticsCsv(req.authUser, query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="civicconnect-analytics.csv"');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(csv);
    },
  );

  return router;
}

export function createAdminConfigRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/scoring',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    async (_req: Request, res: Response) => {
      const config = await getScoringConfig();
      res.status(200).json({ ok: true, config });
    },
  );

  router.patch(
    '/scoring',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    validateRequest({ body: scoringConfigSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: ScoringConfig }).body;
      const config = await updateScoringConfig(req.authUser, body, req.ip ?? 'unknown');
      res.status(200).json({ ok: true, config });
    },
  );

  return router;
}
