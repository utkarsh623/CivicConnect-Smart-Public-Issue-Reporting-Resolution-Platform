import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { listNotificationsQuerySchema, type ListNotificationsQuery } from '@civicconnect/shared';
import { unauthorized } from '../../lib/errors.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notification.service.js';

const notificationIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function createNotificationsRouter(options: { requireAuth: RequestHandler }): Router {
  const router = Router();

  router.get(
    '/',
    options.requireAuth,
    validateRequest({ query: listNotificationsQuerySchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const query = (res.locals.validated as { query: ListNotificationsQuery }).query;
      const result = await listUserNotifications(req.authUser.id, query);
      res.status(200).json(result);
    },
  );

  router.patch(
    '/:id/read',
    options.requireAuth,
    validateRequest({ params: notificationIdParamSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const notification = await markNotificationRead(req.authUser.id, id);
      res.status(200).json({ ok: true, notification });
    },
  );

  router.post('/read-all', options.requireAuth, async (req: Request, res: Response) => {
    if (!req.authUser) throw unauthorized();
    const updatedCount = await markAllNotificationsRead(req.authUser.id);
    res.status(200).json({ ok: true, updatedCount });
  });

  return router;
}
