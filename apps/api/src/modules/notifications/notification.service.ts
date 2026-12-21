import mongoose from 'mongoose';
import type {
  ListNotificationsQuery,
  NotificationEvent,
  NotificationsListResponse,
  PublicNotification,
} from '@civicconnect/shared';
import type { EmailQueueService } from '../../jobs/emailQueue.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { UserModel } from '../users/user.model.js';
import { NotificationModel, type NotificationDocument } from './notification.model.js';
import type { RealtimeEmitter } from './socket.js';

function toPublicNotification(doc: NotificationDocument): PublicNotification {
  return {
    id: doc._id.toString(),
    issueId: doc.issueId ? doc.issueId.toString() : null,
    issuePublicId: doc.issuePublicId ?? null,
    type: doc.type,
    title: doc.title,
    body: doc.body,
    readAt: doc.readAt ? doc.readAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    channels: {
      inApp: doc.channels?.inApp ?? true,
      emailQueued: doc.channels?.emailQueued ?? false,
    },
  };
}

export interface NotificationDispatcher {
  dispatch(input: {
    recipientUserIds: string[];
    issueId?: string | null | undefined;
    issuePublicId?: string | null | undefined;
    type: NotificationEvent;
    title: string;
    body: string;
    sendEmail?: boolean | undefined;
    rooms?: string[] | undefined;
  }): Promise<PublicNotification[]>;
}

export function createNotificationDispatcher(deps: {
  getRealtimeHub?: (() => RealtimeEmitter | null) | undefined;
  emailQueue?: EmailQueueService | null | undefined;
  getEmailQueue?: (() => EmailQueueService | null) | undefined;
  appOrigin: string;
}): NotificationDispatcher {
  return {
    async dispatch(input) {
      const uniqueIds = [
        ...new Set(input.recipientUserIds.filter((id) => mongoose.Types.ObjectId.isValid(id))),
      ];
      if (uniqueIds.length === 0) {
        return [];
      }

      const activeEmailQueue = deps.getEmailQueue?.() ?? deps.emailQueue ?? null;
      const shouldEmail = Boolean(input.sendEmail && activeEmailQueue);
      const issueObjectId =
        input.issueId && mongoose.Types.ObjectId.isValid(input.issueId)
          ? new mongoose.Types.ObjectId(input.issueId)
          : null;

      // Persist every notification in MongoDB FIRST; Socket.IO only delivers
      const inserted = await NotificationModel.insertMany(
        uniqueIds.map((userId) => ({
          userId: new mongoose.Types.ObjectId(userId),
          issueId: issueObjectId,
          issuePublicId: input.issuePublicId ?? null,
          type: input.type,
          title: input.title,
          body: input.body,
          readAt: null,
          channels: {
            inApp: true,
            emailQueued: shouldEmail,
          },
        })),
      );

      const publicRows = inserted.map((doc) => toPublicNotification(doc));
      const hub = deps.getRealtimeHub?.() ?? null;

      if (hub) {
        for (let i = 0; i < uniqueIds.length; i++) {
          const userId = uniqueIds[i]!;
          const notif = publicRows[i];
          if (notif) {
            hub.emitToUser(userId, 'notification', notif);
            hub.emitToUser(userId, input.type, notif);
          }
        }
        for (const room of input.rooms ?? []) {
          hub.emitToRoom(room, input.type, {
            issuePublicId: input.issuePublicId ?? null,
            type: input.type,
            title: input.title,
          });
        }
      }

      if (shouldEmail && activeEmailQueue) {
        try {
          const users = await UserModel.find({
            _id: { $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) },
            isActive: true,
          })
            .select('name email')
            .exec();

          for (const user of users) {
            await activeEmailQueue.enqueue({
              to: user.email,
              recipientName: user.name,
              title: input.title,
              body: input.body,
              issuePublicId: input.issuePublicId,
              appOrigin: deps.appOrigin,
            });
          }
        } catch (err) {
          logger.warn(
            { err: err instanceof Error ? err.message : 'email enqueue failed' },
            'Could not enqueue notification emails',
          );
        }
      }

      return publicRows;
    },
  };
}

export async function listUserNotifications(
  userId: string,
  query: ListNotificationsQuery,
): Promise<NotificationsListResponse> {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const filter: Record<string, unknown> = { userId: userObjId };
  if (query.unreadOnly) {
    filter.readAt = null;
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total, unreadCount] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).exec(),
    NotificationModel.countDocuments(filter).exec(),
    NotificationModel.countDocuments({ userId: userObjId, readAt: null }).exec(),
  ]);

  return {
    ok: true,
    items: docs.map(toPublicNotification),
    unreadCount,
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
): Promise<PublicNotification> {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    throw notFound('Notification not found');
  }
  const doc = await NotificationModel.findById(notificationId).exec();
  if (!doc) {
    throw notFound('Notification not found');
  }
  if (doc.userId.toString() !== userId) {
    throw forbidden('You cannot modify another user notification');
  }
  if (!doc.readAt) {
    doc.readAt = new Date();
    await doc.save();
  }
  return toPublicNotification(doc);
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  const res = await NotificationModel.updateMany(
    { userId: new mongoose.Types.ObjectId(userId), readAt: null },
    { $set: { readAt: new Date() } },
  ).exec();
  return res.modifiedCount;
}

export async function findAuthorityManagerIds(authorityId: string): Promise<string[]> {
  const users = await UserModel.find({
    authorityId,
    role: 'DEPARTMENT_MANAGER',
    isActive: true,
  })
    .select('_id')
    .exec();
  return users.map((u) => u._id.toString());
}

export async function findStateAdminIds(stateName: string): Promise<string[]> {
  const users = await UserModel.find({
    state: stateName,
    role: 'STATE_ADMIN',
    isActive: true,
  })
    .select('_id')
    .exec();
  return users.map((u) => u._id.toString());
}
