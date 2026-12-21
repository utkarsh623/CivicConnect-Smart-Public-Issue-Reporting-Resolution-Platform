import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  paginationQuerySchema,
  updateProfileSchema,
  type PaginationQuery,
  type UpdateProfileInput,
} from '@civicconnect/shared';
import { clearAuthCookies, type CookieConfig } from '../../lib/cookies.js';
import { generateOpaqueToken, hashSha256 } from '../../lib/crypto.js';
import { notFound, unauthorized } from '../../lib/errors.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { listActiveUserSessions, revokeAllUserRefreshTokens } from '../auth/token.repository.js';
import { listUserIssues } from '../issues/issue.service.js';
import { anonymizeUser, findActiveUserById, updateUserProfile } from './user.repository.js';

export function createMeRouter(options: {
  requireAuth: RequestHandler;
  cookieConfig: CookieConfig;
}): Router {
  const router = Router();

  router.get(
    '/',
    options.requireAuth,
    requirePolicy('me:read'),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const user = await findActiveUserById(req.authUser.id);
      if (!user) throw notFound('User not found');
      res.status(200).json({ ok: true, user });
    },
  );

  router.patch(
    '/',
    options.requireAuth,
    requirePolicy('me:update'),
    validateRequest({ body: updateProfileSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: UpdateProfileInput }).body;
      const updated = await updateUserProfile(req.authUser.id, body);
      if (!updated) throw notFound('User not found');
      res.status(200).json({ ok: true, user: updated });
    },
  );

  router.get(
    '/issues',
    options.requireAuth,
    requirePolicy('me:read'),
    validateRequest({ query: paginationQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { page, limit } = (res.locals.validated as { query: PaginationQuery }).query;
      const result = await listUserIssues(req.authUser.id, page, limit);
      res.status(200).json({ ok: true, ...result });
    },
  );

  router.get(
    '/export',
    options.requireAuth,
    requirePolicy('me:export'),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const [user, sessions] = await Promise.all([
        findActiveUserById(req.authUser.id),
        listActiveUserSessions(req.authUser.id),
      ]);
      if (!user) throw notFound('User not found');

      res.status(200).json({
        ok: true,
        exportedAt: new Date().toISOString(),
        profile: user,
        activeSessions: sessions.map((s) => ({
          id: s._id.toString(),
          createdAt: s.createdAt.toISOString(),
          lastUsedAt: s.lastUsedAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
        })),
      });
    },
  );

  router.delete(
    '/',
    options.requireAuth,
    requirePolicy('me:delete'),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const userId = req.authUser.id;
      await anonymizeUser(userId, hashSha256(generateOpaqueToken()));
      await revokeAllUserRefreshTokens(userId);
      await recordAuditEvent({
        actorId: userId,
        action: 'ACCOUNT_DELETED',
        targetType: 'User',
        targetId: userId,
        ipHash: hashSha256(req.ip ?? 'unknown'),
      });
      clearAuthCookies(res, options.cookieConfig);
      res.status(200).json({ ok: true });
    },
  );

  return router;
}
