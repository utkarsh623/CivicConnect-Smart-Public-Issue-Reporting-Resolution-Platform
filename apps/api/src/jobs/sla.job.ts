import mongoose from 'mongoose';
import { logger } from '../lib/logger.js';
import type { MetricsBundle } from '../lib/metrics.js';
import { IssueModel } from '../modules/issues/issue.model.js';
import { IssueHistoryModel } from '../modules/issues/issueHistory.model.js';
import { recomputeOpenIssuePriorities } from '../modules/issues/priority.service.js';
import { runDataRetentionOnce } from './retention.job.js';
import {
  findAuthorityManagerIds,
  findStateAdminIds,
  type NotificationDispatcher,
} from '../modules/notifications/notification.service.js';

export async function runSlaCheckOnce(options: {
  dispatcher: NotificationDispatcher;
  now?: Date | undefined;
}): Promise<{ atRiskFlagged: number; overdueFlagged: number }> {
  const now = options.now ?? new Date();
  const candidates = await IssueModel.find({
    status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'] },
    authorityId: { $ne: null },
    slaDueAt: { $ne: null },
    slaState: { $ne: 'OVERDUE' },
  }).exec();

  let atRiskFlagged = 0;
  let overdueFlagged = 0;

  for (const issue of candidates) {
    if (!issue.slaDueAt || !issue.authorityId) continue;
    const dueMs = issue.slaDueAt.getTime();
    const startMs = issue.createdAt.getTime();
    const windowMs = Math.max(1, dueMs - startMs);
    const ratio = (now.getTime() - startMs) / windowMs;
    const authIdStr = issue.authorityId.toString();

    if (now.getTime() >= dueMs) {
      issue.slaState = 'OVERDUE';
      issue.slaEscalatedAt = now;
      await issue.save();
      overdueFlagged += 1;

      const managerIds = await findAuthorityManagerIds(authIdStr);
      const stateAdminIds = issue.address?.state
        ? await findStateAdminIds(issue.address.state)
        : [];
      const recipients = [...managerIds, ...stateAdminIds];
      const rooms = [
        `authority:${authIdStr}`,
        ...(issue.address?.state ? [`state:${issue.address.state}`] : []),
      ];

      await options.dispatcher.dispatch({
        recipientUserIds: recipients,
        issueId: issue._id.toString(),
        issuePublicId: issue.publicId,
        type: 'sla.overdue',
        title: `SLA Overdue: ${issue.publicId}`,
        body: `"${issue.title}" has breached its SLA target and was escalated for action.`,
        sendEmail: true,
        rooms,
      });
    } else if (ratio >= 0.8 && issue.slaState === 'ON_TRACK') {
      issue.slaState = 'AT_RISK';
      issue.slaAlertedAt = now;
      await issue.save();
      atRiskFlagged += 1;

      const managerIds = await findAuthorityManagerIds(authIdStr);
      await options.dispatcher.dispatch({
        recipientUserIds: managerIds,
        issueId: issue._id.toString(),
        issuePublicId: issue.publicId,
        type: 'sla.at_risk',
        title: `SLA At Risk: ${issue.publicId}`,
        body: `"${issue.title}" has reached over 80% of its SLA window.`,
        sendEmail: false,
        rooms: [`authority:${authIdStr}`],
      });
    }
  }

  return { atRiskFlagged, overdueFlagged };
}

export async function runAutoCloseResolvedIssues(options: {
  dispatcher: NotificationDispatcher;
  metrics?: MetricsBundle | undefined;
  now?: Date | undefined;
  days?: number | undefined;
}): Promise<{ closedCount: number }> {
  const now = options.now ?? new Date();
  const days = options.days ?? 14;
  const cutoff = new Date(now.getTime() - days * 86_400_000);

  const resolvedIssues = await IssueModel.find({
    status: 'RESOLVED',
    resolvedAt: { $ne: null, $lte: cutoff },
  }).exec();

  let closedCount = 0;
  const systemActorId = new mongoose.Types.ObjectId('000000000000000000000000');

  for (const issue of resolvedIssues) {
    issue.status = 'CLOSED';
    issue.closedAt = now;
    await issue.save();
    options.metrics?.issueTransitionsTotal.inc({ from: 'RESOLVED', to: 'CLOSED' });

    await IssueHistoryModel.create({
      issueId: issue._id,
      actorId: systemActorId,
      actorRole: 'SUPER_ADMIN',
      from: 'RESOLVED',
      to: 'CLOSED',
      remarks: `Auto-closed after ${days} days without citizen dispute`,
      meta: { systemJob: 'auto-close-resolved' },
    });

    await options.dispatcher.dispatch({
      recipientUserIds: [issue.reportedBy.toString()],
      issueId: issue._id.toString(),
      issuePublicId: issue.publicId,
      type: 'issue.closed',
      title: `Issue Closed: ${issue.publicId}`,
      body: `"${issue.title}" was automatically closed after ${days} days without dispute.`,
      sendEmail: true,
    });

    closedCount += 1;
  }

  return { closedCount };
}

export function startScheduledJobs(options: {
  dispatcher: NotificationDispatcher;
  metrics?: MetricsBundle | undefined;
  intervalMs?: number | undefined;
}): { stop: () => void } {
  const intervalMs = options.intervalMs ?? 60 * 60 * 1000;
  const timer = setInterval(() => {
    void Promise.allSettled([
      runSlaCheckOnce({ dispatcher: options.dispatcher }),
      runAutoCloseResolvedIssues({ dispatcher: options.dispatcher, metrics: options.metrics }),
      recomputeOpenIssuePriorities(),
      runDataRetentionOnce().then((res) => {
        if (options.metrics) {
          options.metrics.retentionDeletedTotal.inc(
            { collection: 'refresh_tokens' },
            res.refreshTokensDeleted,
          );
          options.metrics.retentionDeletedTotal.inc(
            { collection: 'action_tokens' },
            res.actionTokensDeleted,
          );
          options.metrics.retentionDeletedTotal.inc(
            { collection: 'notifications' },
            res.notificationsDeleted,
          );
        }
        return res;
      }),
    ]).catch((err) => {
      logger.warn(
        { err: err instanceof Error ? err.message : 'job failure' },
        'Scheduled job cycle encountered an error',
      );
    });
  }, intervalMs);
  timer.unref();

  return {
    stop: () => clearInterval(timer),
  };
}
