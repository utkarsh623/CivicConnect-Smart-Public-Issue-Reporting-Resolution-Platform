import mongoose from 'mongoose';
import {
  can,
  type CreateAbuseReportInput,
  type ListModerationQuery,
  type ModerationDecisionInput,
  type ModerationQueueResponse,
  type PolicyActor,
  type PublicAbuseReport,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { revokeAllUserRefreshTokens } from '../auth/token.repository.js';
import { CommentModel } from '../issues/comment.model.js';
import { IssueModel } from '../issues/issue.model.js';
import { UserModel } from '../users/user.model.js';
import { AbuseReportModel, type AbuseReportDocument } from './report.model.js';

function toPublicAbuseReport(doc: AbuseReportDocument): PublicAbuseReport {
  return {
    id: doc._id.toString(),
    targetType: doc.targetType,
    targetId: doc.targetId.toString(),
    issuePublicId: doc.issuePublicId ?? null,
    targetSummary: doc.targetSummary,
    reason: doc.reason,
    details: doc.details ?? null,
    status: doc.status,
    decidedByRole: doc.decidedByRole ?? null,
    decisionNote: doc.decisionNote ?? null,
    decidedAt: doc.decidedAt ? doc.decidedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function createAbuseReport(
  actor: PolicyActor,
  input: CreateAbuseReportInput,
  ip: string,
): Promise<PublicAbuseReport> {
  if (!actor.isActive) {
    throw forbidden('Account is not active');
  }

  let targetObjectId: mongoose.Types.ObjectId;
  let targetAuthorId: mongoose.Types.ObjectId;
  let targetSummary: string;
  let issuePublicId: string | null;

  if (input.targetType === 'ISSUE') {
    const isObjId = mongoose.Types.ObjectId.isValid(input.targetId);
    const issue = await IssueModel.findOne(
      isObjId ? { _id: input.targetId } : { publicId: input.targetId.toUpperCase() },
    ).exec();
    if (!issue) throw notFound('Target issue not found');
    targetObjectId = issue._id;
    targetAuthorId = issue.reportedBy;
    targetSummary = issue.title.slice(0, 160);
    issuePublicId = issue.publicId;
  } else {
    if (!mongoose.Types.ObjectId.isValid(input.targetId)) {
      throw notFound('Target comment not found');
    }
    const comment = await CommentModel.findById(input.targetId).exec();
    if (!comment) throw notFound('Target comment not found');
    const parent = await IssueModel.findById(comment.issueId).select('publicId').lean().exec();
    targetObjectId = comment._id;
    targetAuthorId = comment.userId;
    targetSummary = comment.body.slice(0, 160);
    issuePublicId = parent?.publicId ?? null;
  }

  const reporterObjId = new mongoose.Types.ObjectId(actor.id);
  const existingPending = await AbuseReportModel.exists({
    targetType: input.targetType,
    targetId: targetObjectId,
    reporterId: reporterObjId,
    status: 'PENDING',
  }).exec();
  if (existingPending) {
    throw conflict('You already have a pending report for this content', 'DUPLICATE_ABUSE_REPORT');
  }

  const created = await AbuseReportModel.create({
    targetType: input.targetType,
    targetId: targetObjectId,
    issuePublicId,
    targetSummary,
    targetAuthorId,
    reporterId: reporterObjId,
    reason: input.reason,
    details: input.details?.trim() || null,
    status: 'PENDING',
  });

  await recordAuditEvent({
    actorId: actor.id,
    action: 'ABUSE_REPORT_CREATED',
    targetType: input.targetType,
    targetId: targetObjectId.toString(),
    after: { reason: input.reason, reportId: created._id.toString() },
    ipHash: hashSha256(ip),
  });

  return toPublicAbuseReport(created);
}

export async function listModerationQueue(
  actor: PolicyActor,
  query: ListModerationQuery,
): Promise<ModerationQueueResponse> {
  if (!can(actor, 'moderation:queue_read')) {
    throw forbidden('Only moderators and admins can inspect the moderation queue');
  }
  const filter: Record<string, unknown> = {};
  if (query.status) {
    filter.status = query.status;
  }
  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    AbuseReportModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).exec(),
    AbuseReportModel.countDocuments(filter).exec(),
  ]);

  return {
    ok: true,
    items: docs.map(toPublicAbuseReport),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function decideModerationReport(
  actor: PolicyActor,
  reportId: string,
  input: ModerationDecisionInput,
  ip: string,
): Promise<PublicAbuseReport> {
  if (!can(actor, 'moderation:decide')) {
    throw forbidden('Only moderators and admins can decide moderation reports');
  }
  if (!mongoose.Types.ObjectId.isValid(reportId)) {
    throw notFound('Moderation report not found');
  }

  const report = await AbuseReportModel.findById(reportId).exec();
  if (!report) throw notFound('Moderation report not found');

  const previousStatus = report.status;
  if (input.action === 'DISMISS') {
    report.status = 'DISMISSED';
  } else if (input.action === 'HIDE_CONTENT') {
    if (report.targetType === 'ISSUE') {
      await IssueModel.updateOne(
        { _id: report.targetId },
        { $set: { visibility: 'HIDDEN_PENDING_REVIEW' } },
      ).exec();
    } else {
      await CommentModel.deleteOne({ _id: report.targetId }).exec();
    }
    report.status = 'CONTENT_HIDDEN';
  } else if (input.action === 'RESTORE_CONTENT') {
    if (report.targetType === 'ISSUE') {
      await IssueModel.updateOne(
        { _id: report.targetId },
        { $set: { visibility: 'PUBLIC' } },
      ).exec();
    }
    report.status = 'CONTENT_RESTORED';
  } else if (input.action === 'SUSPEND_USER') {
    if (report.targetAuthorId.toString() === actor.id) {
      throw conflict('Cannot suspend your own account', 'SELF_SUSPEND_FORBIDDEN');
    }
    await UserModel.updateOne({ _id: report.targetAuthorId }, { $set: { isActive: false } }).exec();
    await revokeAllUserRefreshTokens(report.targetAuthorId.toString());
    report.status = 'USER_SUSPENDED';
  }

  report.decidedBy = new mongoose.Types.ObjectId(actor.id);
  report.decidedByRole = actor.role;
  report.decisionNote = input.note?.trim() || null;
  report.decidedAt = new Date();
  await report.save();

  await recordAuditEvent({
    actorId: actor.id,
    action: `MODERATION_${input.action}`,
    targetType: 'AbuseReport',
    targetId: report._id.toString(),
    before: { status: previousStatus },
    after: { status: report.status, targetType: report.targetType, note: report.decisionNote },
    ipHash: hashSha256(ip),
  });

  return toPublicAbuseReport(report);
}
