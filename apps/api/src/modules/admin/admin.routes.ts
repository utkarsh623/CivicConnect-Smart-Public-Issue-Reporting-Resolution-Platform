import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  paginationQuerySchema,
  updateUserRoleSchema,
  type PaginationQuery,
  type UpdateUserRoleInput,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { notFound, unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { listAuditLogsPaginated, recordAuditEvent } from '../audit/auditLog.repository.js';
import {
  findRawUserById,
  listUsersPaginated,
  updateUserRoleAndStatus,
} from '../users/user.repository.js';

const userIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function createAdminAndRoleRoutes(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/admin/users',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    validateRequest({ query: paginationQuerySchema }),
    async (_req: Request, res: Response) => {
      const { page, limit } = (res.locals.validated as { query: PaginationQuery }).query;
      const result = await listUsersPaginated(page, limit);
      res.status(200).json({ ok: true, page, limit, ...result });
    },
  );

  router.patch(
    '/admin/users/:id/role',
    options.requireAuth,
    requirePolicy('admin:users_manage'),
    validateRequest({ params: userIdParamSchema, body: updateUserRoleSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { params, body } = res.locals.validated as {
        params: { id: string };
        body: UpdateUserRoleInput;
      };

      const existing = await findRawUserById(params.id);
      if (!existing) throw notFound('User not found');

      const updated = await updateUserRoleAndStatus(params.id, {
        role: body.role,
        authorityId: body.authorityId,
        state: body.state,
        isActive: body.isActive,
      });
      if (!updated) throw notFound('User not found');

      await recordAuditEvent({
        actorId: req.authUser.id,
        action: 'USER_ROLE_UPDATED',
        targetType: 'User',
        targetId: params.id,
        before: {
          role: existing.role,
          authorityId: existing.authorityId,
          state: existing.state,
          isActive: existing.isActive,
        },
        after: {
          role: updated.role,
          authorityId: updated.authorityId,
          state: updated.state,
          isActive: updated.isActive,
        },
        ipHash: hashSha256(req.ip ?? 'unknown'),
      });

      res.status(200).json({ ok: true, user: updated });
    },
  );

  router.get(
    '/admin/audit-logs',
    options.requireAuth,
    requirePolicy('admin:audit_logs_read'),
    validateRequest({ query: paginationQuerySchema }),
    async (_req: Request, res: Response) => {
      const { page, limit } = (res.locals.validated as { query: PaginationQuery }).query;
      const result = await listAuditLogsPaginated(page, limit);
      res.status(200).json({ ok: true, page, limit, ...result });
    },
  );

  router.get(
    '/moderation/queue',
    options.requireAuth,
    requirePolicy('moderation:queue_read'),
    (_req: Request, res: Response) => {
      res.status(200).json({ ok: true, scope: 'moderation', items: [] });
    },
  );

  router.get(
    '/staff/queue',
    options.requireAuth,
    requirePolicy('staff:queue_read'),
    (_req: Request, res: Response) => {
      res.status(200).json({ ok: true, scope: 'staff', items: [] });
    },
  );

  router.get(
    '/authority/analytics',
    options.requireAuth,
    requirePolicy('authority:analytics_read'),
    (_req: Request, res: Response) => {
      res.status(200).json({ ok: true, scope: 'authority', items: [] });
    },
  );

  router.get(
    '/state/overview',
    options.requireAuth,
    requirePolicy('state:overview_read'),
    (_req: Request, res: Response) => {
      res.status(200).json({ ok: true, scope: 'state', items: [] });
    },
  );

  return router;
}
