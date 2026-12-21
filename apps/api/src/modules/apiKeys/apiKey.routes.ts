import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { createApiKeySchema, type CreateApiKeyInput } from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createApiKey, listApiKeys, revokeApiKey } from './apiKey.service.js';

const keyIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function createAdminApiKeysRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    async (_req: Request, res: Response) => {
      const items = await listApiKeys();
      res.status(200).json({ ok: true, items });
    },
  );

  router.post(
    '/',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    validateRequest({ body: createApiKeySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: CreateApiKeyInput }).body;
      const result = await createApiKey(req.authUser, body, req.ip ?? 'unknown');
      res.status(201).json(result);
    },
  );

  router.delete(
    '/:id',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    validateRequest({ params: keyIdParamSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const apiKey = await revokeApiKey(req.authUser, id, req.ip ?? 'unknown');
      res.status(200).json({ ok: true, apiKey });
    },
  );

  return router;
}
