import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  createAbuseReportSchema,
  listModerationQuerySchema,
  moderationDecisionSchema,
  type CreateAbuseReportInput,
  type ListModerationQuery,
  type ModerationDecisionInput,
} from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createAbuseReport,
  decideModerationReport,
  listModerationQueue,
} from './moderation.service.js';

const reportIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function createAbuseReportsRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.post(
    '/',
    options.requireAuth,
    validateRequest({ body: createAbuseReportSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: CreateAbuseReportInput }).body;
      const report = await createAbuseReport(req.authUser, body, req.ip ?? 'unknown');
      res.status(201).json({ ok: true, report });
    },
  );

  return router;
}

export function createModerationRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/queue',
    options.requireAuth,
    requirePolicy('moderation:queue_read'),
    validateRequest({ query: listModerationQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const query = (res.locals.validated as { query: ListModerationQuery }).query;
      const result = await listModerationQueue(req.authUser, query);
      res.status(200).json(result);
    },
  );

  router.post(
    '/:id/decision',
    options.requireAuth,
    requirePolicy('moderation:decide'),
    validateRequest({ params: reportIdParamSchema, body: moderationDecisionSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: ModerationDecisionInput;
      };
      const report = await decideModerationReport(
        req.authUser,
        params.id,
        body,
        req.ip ?? 'unknown',
      );
      res.status(200).json({ ok: true, report });
    },
  );

  return router;
}
