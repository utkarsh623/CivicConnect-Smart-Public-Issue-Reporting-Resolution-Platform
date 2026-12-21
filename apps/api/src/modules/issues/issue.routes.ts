import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import { z } from 'zod';
import {
  createIssueSchema,
  listIssuesQuerySchema,
  mapIssuesQuerySchema,
  nearbyIssuesQuerySchema,
  type CreateIssueInput,
  type ListIssuesQuery,
  type MapIssuesQuery,
  type NearbyIssuesQuery,
} from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createIssue,
  getIssueByIdOrPublicId,
  getMapIssues,
  getNearbyIssues,
  listPublicIssues,
} from './issue.service.js';

const issueIdParamSchema = z.object({
  id: z.string().trim().min(3).max(64),
});

export function createIssuesRouter(options: {
  requireAuth: RequestHandler;
  optionalAuth: RequestHandler;
  issueCreateLimiter: RateLimitRequestHandler;
}): Router {
  const router = Router();

  router.get(
    '/',
    validateRequest({ query: listIssuesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: ListIssuesQuery }).query;
      const result = await listPublicIssues(query);
      res.status(200).json({ ok: true, ...result });
    },
  );

  router.post(
    '/',
    options.requireAuth,
    options.issueCreateLimiter,
    requirePolicy('issue:create'),
    validateRequest({ body: createIssueSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: CreateIssueInput }).body;
      const issue = await createIssue(req.authUser, body, req.ip ?? 'unknown');
      res.status(201).json({ ok: true, issue });
    },
  );

  router.get(
    '/map',
    validateRequest({ query: mapIssuesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: MapIssuesQuery }).query;
      const result = await getMapIssues(query);
      res.status(200).json(result);
    },
  );

  router.get(
    '/nearby',
    validateRequest({ query: nearbyIssuesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: NearbyIssuesQuery }).query;
      const result = await getNearbyIssues(query);
      res.status(200).json(result);
    },
  );

  router.get(
    '/:id',
    options.optionalAuth,
    validateRequest({ params: issueIdParamSchema }),
    async (req: Request, res: Response) => {
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const issue = await getIssueByIdOrPublicId(id, req.authUser ?? null);
      res.status(200).json({ ok: true, issue });
    },
  );

  return router;
}
