import { ActionTokenModel } from '../modules/auth/actionToken.model.js';
import { RefreshTokenModel } from '../modules/auth/refreshToken.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';

export interface RetentionResult {
  refreshTokensDeleted: number;
  actionTokensDeleted: number;
  notificationsDeleted: number;
}

/**
 * Purges expired tokens and old read notifications (> 90 days by default)
 * to keep collections bounded and minimize stored user history.
 */
export async function runDataRetentionOnce(
  options: { now?: Date | undefined; notificationRetentionDays?: number | undefined } = {},
): Promise<RetentionResult> {
  const now = options.now ?? new Date();
  const notifDays = options.notificationRetentionDays ?? 90;
  const notifCutoff = new Date(now.getTime() - notifDays * 86_400_000);

  const [refreshRes, actionRes, notifRes] = await Promise.all([
    RefreshTokenModel.deleteMany({ expiresAt: { $lte: now } }).exec(),
    ActionTokenModel.deleteMany({
      $or: [{ expiresAt: { $lte: now } }, { usedAt: { $ne: null, $lte: notifCutoff } }],
    }).exec(),
    NotificationModel.deleteMany({ readAt: { $ne: null, $lte: notifCutoff } }).exec(),
  ]);

  return {
    refreshTokensDeleted: refreshRes.deletedCount ?? 0,
    actionTokensDeleted: actionRes.deletedCount ?? 0,
    notificationsDeleted: notifRes.deletedCount ?? 0,
  };
}
