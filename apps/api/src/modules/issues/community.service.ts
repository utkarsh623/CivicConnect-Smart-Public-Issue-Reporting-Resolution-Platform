import mongoose, { Schema } from 'mongoose';
import {
  COMMUNITY_RULE,
  type PolicyActor,
  type CommunityResolution,
  type CommunityVote,
} from '@civicconnect/shared';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { UserModel } from '../users/user.model.js';
import { IssueModel, type IssueDocument } from './issue.model.js';

const schema = new Schema({
  _id: { type: String, required: true },
  issueId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true },
  vote: { type: String, enum: ['FIXED', 'OPEN', 'WITHDRAW'], required: true },
  observedAt: { type: Date, required: true },
});
schema.index({ issueId: 1, observedAt: -1 });
export const CommunityVoteModel = mongoose.model('CommunityVote', schema);

function eligible(issue: IssueDocument) {
  return (
    issue.visibility === 'PUBLIC' &&
    issue.status === 'SUBMITTED' &&
    !issue.authorityId &&
    !issue.assignedTo &&
    issue.routingStatus !== 'AUTHORITY_ACTIVE'
  );
}

function canVote(issue: IssueDocument, actor?: PolicyActor | null) {
  return Boolean(
    actor?.isActive &&
    actor.isEmailVerified &&
    actor.role === 'CITIZEN' &&
    !issue.reportedBy.equals(actor.id),
  );
}

// Count current observations only. Grouping keeps voter identities out of API responses.
export async function communityResults(docs: IssueDocument[], viewer?: PolicyActor | null) {
  const issues = docs.filter(eligible);
  const results = new Map<string, CommunityResolution>();
  if (!issues.length) return results;
  const since = new Date(Date.now() - COMMUNITY_RULE.days * 86400000);
  const rows = await CommunityVoteModel.aggregate<{
    _id: string;
    fixed: number;
    open: number;
    mine: CommunityResolution['myVote'];
  }>([
    {
      $match: {
        issueId: { $in: issues.map((d) => d._id) },
        vote: { $in: ['FIXED', 'OPEN'] },
        observedAt: { $gt: since },
      },
    },
    {
      $lookup: {
        from: UserModel.collection.name,
        localField: 'userId',
        foreignField: '_id',
        as: 'account',
      },
    },
    { $unwind: '$account' },
    {
      $match: {
        'account.role': 'CITIZEN',
        'account.isActive': true,
        'account.isEmailVerified': true,
        'account.deletedAt': null,
      },
    },
    {
      $group: {
        _id: { $toString: '$issueId' },
        fixed: { $sum: { $cond: [{ $eq: ['$vote', 'FIXED'] }, 1, 0] } },
        open: { $sum: { $cond: [{ $eq: ['$vote', 'OPEN'] }, 1, 0] } },
        mine: {
          $max: { $cond: [{ $eq: [{ $toString: '$userId' }, viewer?.id ?? ''] }, '$vote', null] },
        },
      },
    },
  ]);
  for (const issue of issues) {
    const id = issue._id.toString();
    const row = rows.find((r) => r._id === id);
    const fixed = row?.fixed ?? 0,
      open = row?.open ?? 0;
    results.set(id, {
      fixed,
      open,
      myVote: row?.mine ?? null,
      canVote: canVote(issue, viewer),
      verified:
        fixed >= COMMUNITY_RULE.minimum && fixed * 100 >= (fixed + open) * COMMUNITY_RULE.percent,
    });
  }
  return results;
}

export async function recordCommunityVote(actor: PolicyActor, id: string, vote: CommunityVote) {
  const issue = await IssueModel.findOne(
    mongoose.isObjectIdOrHexString(id) ? { _id: id } : { publicId: id.toUpperCase() },
  );
  if (!issue || issue.visibility !== 'PUBLIC') throw notFound('Issue not found');
  if (!eligible(issue)) throw conflict('Community checks are unavailable for this report');
  if (!canVote(issue, actor)) throw forbidden('Only other verified citizens can check this report');
  // The primary key prevents duplicate observations even on simultaneous requests.
  const key = issue._id.toString() + '-' + actor.id;
  await CommunityVoteModel.updateOne(
    { _id: key },
    { $set: { issueId: issue._id, userId: actor.id, vote, observedAt: new Date() } },
    { upsert: vote !== 'WITHDRAW', runValidators: true },
  );
}
