import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  bulkAssignIssuesSchema,
  paginationQuerySchema,
  staffQueueQuerySchema,
  updateUserRoleSchema,
  type BulkAssignIssuesInput,
  type PaginationQuery,
  type StaffQueueQuery,
  type UpdateUserRoleInput,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { badRequest, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { listAuditLogsPaginated, recordAuditEvent } from '../audit/auditLog.repository.js';
import {
  bulkAssignIssues,
  listStaffAssignees,
  listStaffQueue,
} from '../issues/workflow.service.js';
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
      if (existing._id.toString() === req.authUser.id)
        throw forbidden('Cannot change your own access');
      if (body.role !== 'CITIZEN' && !existing.isEmailVerified) {
        throw badRequest('Verify the account email before granting access');
      }
      let authorityId = null;
      if (body.role === 'DEPARTMENT_STAFF' || body.role === 'DEPARTMENT_MANAGER') {
        if (
          !body.authorityId ||
          !/^[a-f\d]{24}$/i.test(body.authorityId) ||
          !(await AuthorityModel.exists({ _id: body.authorityId, isActive: true }))
        ) {
          throw badRequest('Select an enabled authority');
        }
        authorityId = body.authorityId.toLowerCase();
      }
      if (body.role === 'STATE_ADMIN' && !body.state) throw badRequest('Select a state');

      const updated = await updateUserRoleAndStatus(params.id, {
        role: body.role,
        authorityId,
        state: body.role === 'STATE_ADMIN' ? body.state : null,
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
    '/staff/queue',
    options.requireAuth,
    requirePolicy('staff:queue_read'),
    validateRequest({ query: staffQueueQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const query = (res.locals.validated as { query: StaffQueueQuery }).query;
      const result = await listStaffQueue(req.authUser, query);
      res.status(200).json({ ok: true, scope: 'staff', ...result });
    },
  );

  router.get(
    '/staff/assignees',
    options.requireAuth,
    requirePolicy('staff:queue_read'),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const items = await listStaffAssignees(req.authUser);
      res.status(200).json({ ok: true, items });
    },
  );

  router.post(
    '/staff/bulk-assign',
    options.requireAuth,
    requirePolicy('staff:queue_read'),
    validateRequest({ body: bulkAssignIssuesSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      if (req.authUser.role === 'DEPARTMENT_STAFF') {
        throw forbidden('Only managers and admins can bulk assign issues');
      }
      const body = (res.locals.validated as { body: BulkAssignIssuesInput }).body;
      const result = await bulkAssignIssues(req.authUser, body, {
        ip: req.ip ?? 'unknown',
        userAgent: req.header('user-agent') ?? 'unknown',
      });
      res.status(200).json({ ok: true, ...result });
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
