import mongoose from 'mongoose';
import {
  can,
  findTransitionRule,
  MAX_REOPEN_COUNT,
  REOPEN_WINDOW_DAYS,
  type AssignIssueInput,
  type BulkAssignIssuesInput,
  type ConfirmIssueInput,
  type CreateCommentInput,
  type IssueStatus,
  type NotificationEvent,
  type PolicyActor,
  type PublicComment,
  type PublicIssueDetail,
  type ReopenIssueInput,
  type StaffAssigneeSummary,
  type StaffQueueQuery,
  type TransitionIssueStatusInput,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import type { MetricsBundle } from '../../lib/metrics.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { DepartmentModel } from '../authorities/department.model.js';
import { UserModel } from '../users/user.model.js';
import { CommentModel, type CommentDocument } from './comment.model.js';
import { mergeDuplicateIntoMaster } from './duplicate.service.js';
import { IssueModel, type IssueDocument } from './issue.model.js';
import { buildAuthorityMap, buildIssueDetailFromParts, toPublicSummary } from './issue.service.js';
import { IssueHistoryModel } from './issueHistory.model.js';
import {
  findAuthorityManagerIds,
  type NotificationDispatcher,
} from '../notifications/notification.service.js';

const STATUS_TO_EVENT: Partial<Record<IssueStatus, NotificationEvent>> = {
  UNDER_REVIEW: 'issue.under_review',
  ASSIGNED: 'issue.assigned',
  IN_PROGRESS: 'issue.in_progress',
  RESOLVED: 'issue.resolved',
  CLOSED: 'issue.closed',
  REOPENED: 'issue.reopened',
  REJECTED: 'issue.rejected',
  DUPLICATE: 'issue.duplicate',
};

export interface RequestMeta {
  ip: string;
  userAgent: string;
}

function toPublicComment(doc: CommentDocument): PublicComment {
  return {
    id: doc._id.toString(),
    issueId: doc.issueId.toString(),
    authorDisplayName: doc.authorFirstName,
    authorRole: doc.authorRole,
    body: doc.body,
    kind: doc.kind,
    attachments: doc.attachments.map((att) => ({
      url: att.url,
      thumbUrl: att.thumbUrl,
    })),
    createdAt: doc.createdAt.toISOString(),
  };
}

async function findIssueByIdOrPublicId(idOrPublicId: string): Promise<IssueDocument> {
  const isObjectId = mongoose.Types.ObjectId.isValid(idOrPublicId);
  const query = isObjectId ? { _id: idOrPublicId } : { publicId: idOrPublicId.toUpperCase() };
  const doc = await IssueModel.findOne(query).exec();
  if (!doc) {
    throw notFound('Issue not found');
  }
  return doc;
}

function verifyOwnedUploadKeys(actorId: string, images: readonly { objectKey: string }[]): void {
  for (const img of images) {
    const segments = img.objectKey.split('/');
    if (segments[0] !== 'issues' || segments[2] !== actorId) {
      throw forbidden('Image attachment does not belong to current user');
    }
  }
}

export async function transitionIssueStatus(
  actor: PolicyActor & { name: string },
  idOrPublicId: string,
  input: TransitionIssueStatusInput,
  meta: RequestMeta,
  notifier?: NotificationDispatcher,
  metrics?: MetricsBundle,
): Promise<PublicIssueDetail> {
  const issue = await findIssueByIdOrPublicId(idOrPublicId);
  const previousStatus = issue.status;
  const rule = findTransitionRule(previousStatus, input.to);

  if (!rule) {
    throw conflict(
      `Cannot transition issue from ${previousStatus} to ${input.to}`,
      'INVALID_STATUS_TRANSITION',
    );
  }

  const resource = {
    reportedBy: issue.reportedBy.toString(),
    authorityId: issue.authorityId ? issue.authorityId.toString() : null,
    assignedTo: issue.assignedTo ? issue.assignedTo.toString() : null,
    state: issue.address?.state ?? null,
    fromStatus: previousStatus,
    toStatus: input.to,
  };

  if (!can(actor, 'issue:transition', resource)) {
    throw forbidden('You do not have permission to perform this status transition');
  }

  const remarks = input.remarks?.trim() ?? '';
  if (rule.requiresRemarks && remarks.length < 3) {
    throw badRequest(`Remarks (at least 3 characters) are required for ${input.to}`);
  }

  if (input.to === 'REJECTED' && !input.rejectionReasonCode) {
    throw badRequest('A rejectionReasonCode is required when rejecting an issue');
  }

  if (rule.requiresResolutionPhoto) {
    if (input.resolutionImages.length === 0) {
      throw badRequest('At least one resolution proof photo is required to mark RESOLVED');
    }
    verifyOwnedUploadKeys(actor.id, input.resolutionImages);
  }

  let masterIssueObjectId: mongoose.Types.ObjectId | null = null;
  if (rule.requiresMasterIssueId) {
    if (!input.masterIssueId) {
      throw badRequest('masterIssueId is required when marking an issue as DUPLICATE');
    }
    const masterDoc = await findIssueByIdOrPublicId(input.masterIssueId);
    if (masterDoc._id.toString() === issue._id.toString()) {
      throw badRequest('An issue cannot be marked as a duplicate of itself');
    }
    masterIssueObjectId = masterDoc._id;
  }

  const historyMeta: Record<string, unknown> = {
    ipHash: hashSha256(meta.ip),
    uaHash: hashSha256(meta.userAgent),
  };

  if (input.to === 'REOPENED') {
    if (issue.reopenCount >= MAX_REOPEN_COUNT) {
      throw conflict(
        `This issue has already been reopened the maximum of ${MAX_REOPEN_COUNT} time(s)`,
        'REOPEN_LIMIT_REACHED',
      );
    }
    const refTime = issue.closedAt ?? issue.resolvedAt;
    if (!refTime || Date.now() - refTime.getTime() > REOPEN_WINDOW_DAYS * 86_400_000) {
      throw conflict(
        `The ${REOPEN_WINDOW_DAYS}-day reopen window for this issue has expired`,
        'REOPEN_WINDOW_EXPIRED',
      );
    }
    // Preserve previous proof images in audit history before resetting for the next resolution attempt
    if (issue.resolutionImages.length > 0) {
      historyMeta.archivedResolutionImages = issue.resolutionImages.map((img) => ({
        url: img.url,
        thumbUrl: img.thumbUrl,
      }));
    }
    issue.reopenCount += 1;
    issue.resolutionImages.splice(0, issue.resolutionImages.length);
  }

  if (input.to === 'RESOLVED') {
    issue.resolutionImages.splice(
      0,
      issue.resolutionImages.length,
      ...input.resolutionImages.map((img) => ({
        objectKey: img.objectKey,
        url: img.url,
        thumbUrl: img.thumbUrl,
        exifPresent: img.exifPresent,
        takenAt: img.takenAt ? new Date(img.takenAt) : null,
      })),
    );
    issue.resolvedAt = new Date();
    historyMeta.resolutionPhotoCount = input.resolutionImages.length;
  }

  if (input.to === 'CLOSED') {
    issue.closedAt = new Date();
  }

  if (input.to === 'REJECTED' && input.rejectionReasonCode) {
    issue.rejectionReasonCode = input.rejectionReasonCode;
    historyMeta.rejectionReasonCode = input.rejectionReasonCode;
  }

  if (input.to === 'DUPLICATE' && masterIssueObjectId) {
    issue.duplicateOf = masterIssueObjectId;
    historyMeta.masterIssueId = masterIssueObjectId.toString();
  }

  if (input.to === 'ASSIGNED' && input.authorityId) {
    if (!mongoose.Types.ObjectId.isValid(input.authorityId)) {
      throw badRequest('Invalid authorityId');
    }
    const authDoc = await AuthorityModel.findById(input.authorityId).exec();
    if (!authDoc) throw notFound('Authority not found');
    issue.authorityId = authDoc._id;
    issue.routingStatus =
      authDoc.onboardingStatus === 'ACTIVE' ? 'AUTHORITY_ACTIVE' : 'AUTHORITY_NOT_ACTIVE';
  }

  issue.status = input.to;
  await issue.save();
  metrics?.issueTransitionsTotal.inc({ from: previousStatus, to: input.to });

  if (input.to === 'DUPLICATE' && masterIssueObjectId) {
    await mergeDuplicateIntoMaster(issue._id, masterIssueObjectId, notifier);
  }

  await IssueHistoryModel.create({
    issueId: issue._id,
    actorId: new mongoose.Types.ObjectId(actor.id),
    actorRole: actor.role,
    from: previousStatus,
    to: input.to,
    remarks: remarks || null,
    meta: historyMeta,
  });

  await recordAuditEvent({
    actorId: actor.id,
    action:
      input.to === 'REOPENED'
        ? 'ISSUE_REOPENED'
        : input.to === 'CLOSED'
          ? 'ISSUE_CONFIRMED'
          : 'ISSUE_STATUS_CHANGED',
    targetType: 'Issue',
    targetId: issue._id.toString(),
    before: { status: previousStatus },
    after: {
      status: input.to,
      rejectionReasonCode: input.rejectionReasonCode ?? null,
      masterIssueId: masterIssueObjectId?.toString() ?? null,
    },
    ipHash: hashSha256(meta.ip),
  });

  const [authMap, historyDocs] = await Promise.all([
    buildAuthorityMap([issue]),
    IssueHistoryModel.find({ issueId: issue._id }).sort({ createdAt: 1 }).exec(),
  ]);

  if (notifier) {
    const event = STATUS_TO_EVENT[input.to];
    if (event) {
      const recipients: string[] = [];
      if (issue.reportedBy.toString() !== actor.id) {
        recipients.push(issue.reportedBy.toString());
      }
      if (issue.assignedTo && issue.assignedTo.toString() !== actor.id) {
        recipients.push(issue.assignedTo.toString());
      }
      if (input.to === 'REOPENED' && issue.authorityId) {
        recipients.push(...(await findAuthorityManagerIds(issue.authorityId.toString())));
      }
      await notifier.dispatch({
        recipientUserIds: recipients,
        issueId: issue._id.toString(),
        issuePublicId: issue.publicId,
        type: event,
        title: `Status Updated (${input.to}): ${issue.publicId}`,
        body: remarks || `"${issue.title}" moved from ${previousStatus} to ${input.to}.`,
        sendEmail: input.to === 'RESOLVED' || input.to === 'REJECTED' || input.to === 'REOPENED',
        rooms: issue.authorityId ? [`authority:${issue.authorityId.toString()}`] : [],
      });
    }
  }

  return buildIssueDetailFromParts(issue, authMap, historyDocs, actor);
}

export async function assignIssue(
  actor: PolicyActor & { name: string },
  idOrPublicId: string,
  input: AssignIssueInput,
  meta: RequestMeta,
  notifier?: NotificationDispatcher,
  metrics?: MetricsBundle,
): Promise<PublicIssueDetail> {
  if (
    actor.role !== 'DEPARTMENT_MANAGER' &&
    actor.role !== 'STATE_ADMIN' &&
    actor.role !== 'SUPER_ADMIN'
  ) {
    throw forbidden('Only managers and admins can assign issues');
  }

  const issue = await findIssueByIdOrPublicId(idOrPublicId);
  if (actor.role === 'DEPARTMENT_MANAGER') {
    if (!actor.authorityId || actor.authorityId !== input.authorityId) {
      throw forbidden('Managers can only assign within their own authority');
    }
    if (issue.authorityId && issue.authorityId.toString() !== actor.authorityId) {
      throw forbidden('Issue belongs to a different authority');
    }
  }
  if (actor.role === 'STATE_ADMIN') {
    if (!actor.state || issue.address?.state !== actor.state) {
      throw forbidden('State admins can only assign issues within their own state');
    }
  }

  if (!mongoose.Types.ObjectId.isValid(input.authorityId)) {
    throw badRequest('Invalid authorityId');
  }
  const authority = await AuthorityModel.findById(input.authorityId).exec();
  if (!authority) throw notFound('Authority not found');

  let departmentId: mongoose.Types.ObjectId | null = null;
  let departmentName: string | null = null;
  if (input.departmentId) {
    if (!mongoose.Types.ObjectId.isValid(input.departmentId)) {
      throw badRequest('Invalid departmentId');
    }
    const dept = await DepartmentModel.findOne({
      _id: input.departmentId,
      authorityId: authority._id,
    }).exec();
    if (!dept) throw badRequest('Department does not belong to selected authority');
    departmentId = dept._id;
    departmentName = dept.name;
  }

  let assignedToId: mongoose.Types.ObjectId | null = null;
  let assignedToName: string | null = null;
  if (input.assignedTo) {
    if (!mongoose.Types.ObjectId.isValid(input.assignedTo)) {
      throw badRequest('Invalid assignedTo user id');
    }
    const staff = await UserModel.findOne({
      _id: input.assignedTo,
      isActive: true,
      role: { $in: ['DEPARTMENT_STAFF', 'DEPARTMENT_MANAGER'] },
      authorityId: authority._id.toString(),
    }).exec();
    if (!staff) {
      throw badRequest('Selected assignee must be active staff/manager in the target authority');
    }
    assignedToId = staff._id;
    assignedToName = staff.name.trim().split(/\s+/)[0] || staff.name;
  }

  const previousStatus = issue.status;
  const previousAssignee = issue.assignedTo?.toString() ?? null;
  let nextStatus = previousStatus;

  if (previousStatus === 'UNDER_REVIEW' || previousStatus === 'REOPENED') {
    nextStatus = 'ASSIGNED';
  } else if (previousStatus !== 'ASSIGNED' && previousStatus !== 'IN_PROGRESS') {
    throw conflict(
      `Cannot assign issue while in ${previousStatus} status; move to UNDER_REVIEW first`,
      'INVALID_STATUS_TRANSITION',
    );
  }

  issue.authorityId = authority._id;
  issue.routingStatus =
    authority.onboardingStatus === 'ACTIVE' ? 'AUTHORITY_ACTIVE' : 'AUTHORITY_NOT_ACTIVE';
  issue.departmentId = departmentId;
  issue.departmentName = departmentName;
  issue.assignedTo = assignedToId;
  issue.assignedToName = assignedToName;
  issue.status = nextStatus;
  if (!issue.slaDueAt && authority.onboardingStatus === 'ACTIVE') {
    issue.slaDueAt = new Date(Date.now() + authority.defaultSlaHours * 3600_000);
  }
  await issue.save();
  if (nextStatus !== previousStatus) {
    metrics?.issueTransitionsTotal.inc({ from: previousStatus, to: nextStatus });
  }

  const remarks =
    input.remarks?.trim() ||
    `Assigned to ${authority.name}${assignedToName ? ` (${assignedToName})` : ''}`;

  await IssueHistoryModel.create({
    issueId: issue._id,
    actorId: new mongoose.Types.ObjectId(actor.id),
    actorRole: actor.role,
    from: previousStatus,
    to: nextStatus,
    remarks,
    meta: {
      authorityId: authority._id.toString(),
      departmentId: departmentId?.toString() ?? null,
      assignedTo: assignedToId?.toString() ?? null,
      ipHash: hashSha256(meta.ip),
      uaHash: hashSha256(meta.userAgent),
    },
  });

  await recordAuditEvent({
    actorId: actor.id,
    action: 'ISSUE_ASSIGNED',
    targetType: 'Issue',
    targetId: issue._id.toString(),
    before: { status: previousStatus, assignedTo: previousAssignee },
    after: {
      status: nextStatus,
      authorityId: authority._id.toString(),
      assignedTo: assignedToId?.toString() ?? null,
    },
    ipHash: hashSha256(meta.ip),
  });

  const [authMap, historyDocs] = await Promise.all([
    buildAuthorityMap([issue]),
    IssueHistoryModel.find({ issueId: issue._id }).sort({ createdAt: 1 }).exec(),
  ]);

  if (notifier) {
    const recipients = [issue.reportedBy.toString()];
    if (assignedToId) {
      recipients.push(assignedToId.toString());
    }
    await notifier.dispatch({
      recipientUserIds: recipients.filter((id) => id !== actor.id),
      issueId: issue._id.toString(),
      issuePublicId: issue.publicId,
      type: 'issue.assigned',
      title: `Issue Assigned: ${issue.publicId}`,
      body: remarks,
      sendEmail: Boolean(assignedToId),
      rooms: [`authority:${authority._id.toString()}`],
    });
  }

  return buildIssueDetailFromParts(issue, authMap, historyDocs, actor);
}

export async function confirmIssueResolution(
  actor: PolicyActor & { name: string },
  idOrPublicId: string,
  input: ConfirmIssueInput,
  meta: RequestMeta,
  notifier?: NotificationDispatcher,
  metrics?: MetricsBundle,
): Promise<PublicIssueDetail> {
  return transitionIssueStatus(
    actor,
    idOrPublicId,
    {
      to: 'CLOSED',
      remarks: input.remarks?.trim() || 'Resolution confirmed by reporter',
      resolutionImages: [],
    },
    meta,
    notifier,
    metrics,
  );
}

export async function reopenIssueByReporter(
  actor: PolicyActor & { name: string },
  idOrPublicId: string,
  input: ReopenIssueInput,
  meta: RequestMeta,
  notifier?: NotificationDispatcher,
  metrics?: MetricsBundle,
): Promise<PublicIssueDetail> {
  if (input.attachments.length > 0) {
    verifyOwnedUploadKeys(actor.id, input.attachments);
  }
  const issue = await findIssueByIdOrPublicId(idOrPublicId);
  if (input.attachments.length > 0) {
    issue.reopenAttachments.push(
      ...input.attachments.map((img) => ({
        objectKey: img.objectKey,
        url: img.url,
        thumbUrl: img.thumbUrl,
        exifPresent: img.exifPresent,
        takenAt: img.takenAt ? new Date(img.takenAt) : null,
      })),
    );
    await issue.save();
  }

  return transitionIssueStatus(
    actor,
    idOrPublicId,
    {
      to: 'REOPENED',
      remarks: input.remarks,
      resolutionImages: [],
    },
    meta,
    notifier,
    metrics,
  );
}

export async function listIssueComments(
  idOrPublicId: string,
  viewer?: PolicyActor | null,
): Promise<PublicComment[]> {
  const issue = await findIssueByIdOrPublicId(idOrPublicId);
  if (issue.visibility !== 'PUBLIC') {
    const isOwner = Boolean(viewer && issue.reportedBy.toString() === viewer.id);
    const isMod = Boolean(viewer && can(viewer, 'moderation:queue_read'));
    if (!isOwner && !isMod) {
      throw notFound('Issue not found');
    }
  }

  const canReadInternal = Boolean(
    viewer &&
    can(viewer, 'issue:read_internal_notes', {
      authorityId: issue.authorityId ? issue.authorityId.toString() : null,
      state: issue.address?.state ?? null,
    }),
  );

  const filter: Record<string, unknown> = { issueId: issue._id };
  if (!canReadInternal) {
    filter.kind = 'PUBLIC';
  }

  const docs = await CommentModel.find(filter).sort({ createdAt: 1 }).exec();
  return docs.map(toPublicComment);
}

export async function createIssueComment(
  actor: PolicyActor & { name: string },
  idOrPublicId: string,
  input: CreateCommentInput,
): Promise<PublicComment> {
  const issue = await findIssueByIdOrPublicId(idOrPublicId);
  const resource = {
    authorityId: issue.authorityId ? issue.authorityId.toString() : null,
    state: issue.address?.state ?? null,
  };

  if (input.kind === 'INTERNAL') {
    if (!can(actor, 'issue:read_internal_notes', resource)) {
      throw forbidden('Only authorized authority staff/admins can post internal notes');
    }
  } else if (!can(actor, 'issue:comment_public')) {
    throw forbidden('Please verify your email before posting a comment');
  }

  if (input.attachments.length > 0) {
    verifyOwnedUploadKeys(actor.id, input.attachments);
  }

  const authorFirstName = actor.name.trim().split(/\s+/)[0] || 'User';
  const doc = await CommentModel.create({
    issueId: issue._id,
    userId: new mongoose.Types.ObjectId(actor.id),
    authorFirstName,
    authorRole: actor.role,
    body: input.body,
    kind: input.kind,
    attachments: input.attachments.map((att) => ({
      objectKey: att.objectKey,
      url: att.url,
      thumbUrl: att.thumbUrl,
    })),
  });

  return toPublicComment(doc);
}

export async function listStaffQueue(actor: PolicyActor, query: StaffQueueQuery) {
  const filter: Record<string, unknown> = {};

  if (actor.role === 'DEPARTMENT_STAFF' || actor.role === 'DEPARTMENT_MANAGER') {
    if (!actor.authorityId || !mongoose.Types.ObjectId.isValid(actor.authorityId)) {
      return { items: [], page: query.page, limit: query.limit, total: 0 };
    }
    filter.authorityId = new mongoose.Types.ObjectId(actor.authorityId);
  } else if (actor.role === 'STATE_ADMIN') {
    if (!actor.state) {
      return { items: [], page: query.page, limit: query.limit, total: 0 };
    }
    filter['address.state'] = actor.state;
  }

  if (query.status) filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.severity) filter.severity = query.severity;
  if (query.assignedTo && mongoose.Types.ObjectId.isValid(query.assignedTo)) {
    filter.assignedTo = new mongoose.Types.ObjectId(query.assignedTo);
  }

  const sortMap: Record<StaffQueueQuery['sort'], Record<string, 1 | -1>> = {
    priority: { priorityScore: -1, slaDueAt: 1, createdAt: -1 },
    sla: { slaDueAt: 1, priorityScore: -1 },
    newest: { createdAt: -1 },
  };

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    IssueModel.find(filter).sort(sortMap[query.sort]).skip(skip).limit(query.limit).exec(),
    IssueModel.countDocuments(filter).exec(),
  ]);

  const authMap = await buildAuthorityMap(docs);

  return {
    items: docs.map((doc) => ({
      ...toPublicSummary(doc, authMap),
      assignedTo: doc.assignedTo ? doc.assignedTo.toString() : null,
      assignedToName: doc.assignedToName ?? null,
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function listStaffAssignees(actor: PolicyActor): Promise<StaffAssigneeSummary[]> {
  const filter: Record<string, unknown> = {
    isActive: true,
    role: { $in: ['DEPARTMENT_STAFF', 'DEPARTMENT_MANAGER'] },
  };
  if (actor.role === 'DEPARTMENT_STAFF' || actor.role === 'DEPARTMENT_MANAGER') {
    if (!actor.authorityId) return [];
    filter.authorityId = actor.authorityId;
  } else if (actor.role === 'STATE_ADMIN') {
    if (!actor.state) return [];
    filter.state = actor.state;
  }

  const users = await UserModel.find(filter)
    .select('name role authorityId')
    .sort({ name: 1 })
    .limit(100)
    .exec();

  return users.map((u) => ({
    id: u._id.toString(),
    name: u.name,
    role: u.role,
    authorityId: u.authorityId ?? null,
  }));
}

export async function bulkAssignIssues(
  actor: PolicyActor & { name: string },
  input: BulkAssignIssuesInput,
  meta: RequestMeta,
): Promise<{ updatedIds: string[]; errors: { issueId: string; message: string }[] }> {
  const updatedIds: string[] = [];
  const errors: { issueId: string; message: string }[] = [];

  for (const issueId of input.issueIds) {
    try {
      const updated = await assignIssue(
        actor,
        issueId,
        {
          authorityId: input.authorityId,
          departmentId: input.departmentId,
          assignedTo: input.assignedTo,
          remarks: input.remarks,
        },
        meta,
      );
      updatedIds.push(updated.publicId);
    } catch (err) {
      errors.push({
        issueId,
        message: err instanceof Error ? err.message : 'Assignment failed',
      });
    }
  }

  return { updatedIds, errors };
}
