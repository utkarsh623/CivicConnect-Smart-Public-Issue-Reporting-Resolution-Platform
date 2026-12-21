import mongoose from 'mongoose';
import { can, type PolicyActor, type UpvoteResponse } from '@civicconnect/shared';
import { forbidden, notFound } from '../../lib/errors.js';
import { getScoringConfig } from '../config/scoringConfig.service.js';
import { IssueModel } from './issue.model.js';
import { computePriorityScore } from './priority.service.js';
import { UpvoteModel } from './upvote.model.js';

async function findPublicOrOwnedIssue(idOrPublicId: string) {
  const isObjectId = mongoose.Types.ObjectId.isValid(idOrPublicId);
  const query = isObjectId ? { _id: idOrPublicId } : { publicId: idOrPublicId.toUpperCase() };
  const doc = await IssueModel.findOne(query).exec();
  if (!doc || doc.visibility !== 'PUBLIC') {
    throw notFound('Issue not found');
  }
  return doc;
}

async function syncIssuePriorityFromUpvotes(
  issue: Awaited<ReturnType<typeof findPublicOrOwnedIssue>>,
  hasUpvoted: boolean,
): Promise<UpvoteResponse> {
  const [upvoteCount, config] = await Promise.all([
    UpvoteModel.countDocuments({ issueId: issue._id }).exec(),
    getScoringConfig(),
  ]);
  // Reporter counts as 1 baseline affected citizen + distinct upvoters
  const affectedCount = 1 + upvoteCount;
  const breakdown = computePriorityScore(
    {
      severity: issue.severity,
      category: issue.category,
      affectedCount,
      createdAt: issue.createdAt,
      slaDueAt: issue.slaDueAt,
    },
    config,
  );

  issue.affectedCount = affectedCount;
  issue.priorityScore = breakdown.score;
  issue.priorityBreakdown = breakdown;
  await issue.save();

  return {
    ok: true,
    affectedCount,
    hasUpvoted,
    priorityScore: breakdown.score,
    priorityBreakdown: breakdown,
  };
}

export async function addIssueUpvote(
  actor: PolicyActor,
  idOrPublicId: string,
): Promise<UpvoteResponse> {
  if (!can(actor, 'issue:upvote')) {
    throw forbidden('Please verify your email before upvoting an issue');
  }
  const issue = await findPublicOrOwnedIssue(idOrPublicId);
  const userObjId = new mongoose.Types.ObjectId(actor.id);

  await UpvoteModel.updateOne(
    { issueId: issue._id, userId: userObjId },
    { $setOnInsert: { issueId: issue._id, userId: userObjId } },
    { upsert: true },
  ).exec();

  return syncIssuePriorityFromUpvotes(issue, true);
}

export async function removeIssueUpvote(
  actor: PolicyActor,
  idOrPublicId: string,
): Promise<UpvoteResponse> {
  if (!can(actor, 'issue:upvote')) {
    throw forbidden('Please verify your email before modifying upvotes');
  }
  const issue = await findPublicOrOwnedIssue(idOrPublicId);
  await UpvoteModel.deleteOne({
    issueId: issue._id,
    userId: new mongoose.Types.ObjectId(actor.id),
  }).exec();

  return syncIssuePriorityFromUpvotes(issue, false);
}
