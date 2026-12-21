import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  createGeoUnitSchema,
  listGeoUnitsQuerySchema,
  resolveLocationQuerySchema,
  type CreateGeoUnitInput,
  type ListGeoUnitsQuery,
  type ResolveLocationQuery,
} from '@civicconnect/shared';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createGeoUnit, listGeoUnits, resolveLocationAndAuthority } from './geo.service.js';

export function createGeoPublicRouter(): Router {
  const router = Router();

  router.get(
    '/resolve',
    validateRequest({ query: resolveLocationQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: ResolveLocationQuery }).query;
      const result = await resolveLocationAndAuthority(query);
      res.status(200).json(result);
    },
  );

  router.get(
    '/units',
    validateRequest({ query: listGeoUnitsQuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: ListGeoUnitsQuery }).query;
      const items = await listGeoUnits(query);
      res.status(200).json({ ok: true, items });
    },
  );

  return router;
}

export function createGeoAdminRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.post(
    '/units',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    validateRequest({ body: createGeoUnitSchema }),
    async (_req: Request, res: Response) => {
      const body = (res.locals.validated as { body: CreateGeoUnitInput }).body;
      const item = await createGeoUnit(body);
      res.status(201).json({ ok: true, item });
    },
  );

  return router;
}
