import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  createAuthoritySchema,
  createDepartmentSchema,
  listAuthoritiesQuerySchema,
  updateAuthoritySchema,
  type CreateAuthorityInput,
  type CreateDepartmentInput,
  type ListAuthoritiesQuery,
  type UpdateAuthorityInput,
} from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createAuthority,
  createDepartmentForAuthority,
  listDepartmentsForAuthority,
  listManagedAuthorities,
  listPublicAuthorities,
  updateAuthority,
} from './authority.service.js';

const authorityIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function createAuthoritiesPublicRouter(): Router {
  const router = Router();

  router.get(
    '/',
    validateRequest({ query: listAuthoritiesQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: ListAuthoritiesQuery }).query;
      const result = await listPublicAuthorities(query);
      res.status(200).json({ ok: true, ...result });
    },
  );

  return router;
}

export function createAuthoritiesAdminRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/',
    options.requireAuth,
    requirePolicy('authority:manage'),
    validateRequest({ query: listAuthoritiesQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { query } = res.locals.validated as { query: ListAuthoritiesQuery };
      res.json({ ok: true, ...(await listManagedAuthorities(req.authUser, query)) });
    },
  );

  router.post(
    '/',
    options.requireAuth,
    requirePolicy('authority:manage'),
    validateRequest({ body: createAuthoritySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: CreateAuthorityInput }).body;
      const authority = await createAuthority(req.authUser, body, req.ip ?? 'unknown');
      res.status(201).json({ ok: true, authority });
    },
  );

  router.patch(
    '/:id',
    options.requireAuth,
    requirePolicy('authority:manage'),
    validateRequest({ params: authorityIdParamSchema, body: updateAuthoritySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: UpdateAuthorityInput;
      };
      const authority = await updateAuthority(req.authUser, params.id, body, req.ip ?? 'unknown');
      res.status(200).json({ ok: true, authority });
    },
  );

  router.post(
    '/:id/departments',
    options.requireAuth,
    requirePolicy('authority:manage'),
    validateRequest({ params: authorityIdParamSchema, body: createDepartmentSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: CreateDepartmentInput;
      };
      const department = await createDepartmentForAuthority(
        req.authUser,
        params.id,
        body,
        req.ip ?? 'unknown',
      );
      res.status(201).json({ ok: true, department });
    },
  );

  router.get(
    '/:id/departments',
    options.requireAuth,
    requirePolicy('staff:queue_read'),
    validateRequest({ params: authorityIdParamSchema }),
    async (_req: Request, res: Response) => {
      const { params } = res.locals.validated as { params: { id: string } };
      const items = await listDepartmentsForAuthority(params.id);
      res.status(200).json({ ok: true, items });
    },
  );

  return router;
}
