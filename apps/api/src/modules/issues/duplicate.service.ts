import mongoose from 'mongoose';
import type {
  CheckDuplicatesInput,
  DuplicateCandidate,
  IssueCategory,
  IssueStatus,
  ScoringConfig,
} from '@civicconnect/shared';
import { DEFAULT_SCORING_CONFIG } from '@civicconnect/shared';
import type { NotificationDispatcher } from '../notifications/notification.service.js';
import { getScoringConfig } from '../config/scoringConfig.service.js';
import { IssueModel } from './issue.model.js';
import { computePriorityScore } from './priority.service.js';
import { UpvoteModel } from './upvote.model.js';

const STOPWORDS = new Set([
  // English stopwords
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'in',
  'on',
  'at',
  'to',
  'of',
  'for',
  'by',
  'and',
  'or',
  'near',
  'with',
  'from',
  'this',
  'that',
  'has',
  'have',
  'not',
  'very',
  // Hindi stopwords (Devanagari)
  'है',
  'हैं',
  'था',
  'थे',
  'थी',
  'का',
  'की',
  'के',
  'को',
  'में',
  'पर',
  'से',
  'और',
  'या',
  'पास',
  'यह',
  'वह',
  'ने',
  'भी',
  'एक',
]);

/**
 * Unicode-aware tokenizer supporting both English Latin scripts and Hindi Devanagari
 * (including combining vowel matras & halant via \p{M}).
 */
export function normalizeAndTokenize(text: string): string[] {
  const normalized = text.toLowerCase().normalize('NFKC');
  const matches = normalized.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return matches.filter((tok) => tok.length > 1 && !STOPWORDS.has(tok));
}

export function computeTextSimilarity(textA: string, textB: string): number {
  const setA = new Set(normalizeAndTokenize(textA));
  const setB = new Set(normalizeAndTokenize(textB));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Math.round((intersection / union) * 1000) / 1000;
}

export function scoreDuplicateCandidate(params: {
  distanceM: number;
  radiusM: number;
  textA: string;
  textB: string;
  ageDays: number;
  lookbackDays: number;
  config?: ScoringConfig;
}): { geoScore: number; textScore: number; timeScore: number; score: number } {
  const cfg = (params.config ?? DEFAULT_SCORING_CONFIG).duplicate;
  const geoScore = Math.max(0, Math.min(1, 1 - params.distanceM / Math.max(1, params.radiusM)));
  const textScore = computeTextSimilarity(params.textA, params.textB);
  const timeScore = Math.max(0, Math.min(1, 1 - params.ageDays / Math.max(1, params.lookbackDays)));

  const raw =
    cfg.weights.geo * geoScore + cfg.weights.text * textScore + cfg.weights.time * timeScore;
  return {
    geoScore: Math.round(geoScore * 1000) / 1000,
    textScore,
    timeScore: Math.round(timeScore * 1000) / 1000,
    score: Math.round(raw * 1000) / 1000,
  };
}

interface GeoCandidateDoc {
  _id: mongoose.Types.ObjectId;
  publicId: string;
  title: string;
  description: string;
  status: IssueStatus;
  category: IssueCategory;
  affectedCount: number;
  createdAt: Date;
  distanceM: number;
}

export async function findDuplicateCandidates(
  input: CheckDuplicatesInput,
  options: {
    excludeIssueId?: string | undefined;
    config?: ScoringConfig | undefined;
    now?: Date | undefined;
  } = {},
): Promise<DuplicateCandidate[]> {
  const config = options.config ?? (await getScoringConfig());
  const now = options.now ?? new Date();
  const radiusM =
    config.duplicate.categoryRadiusM[input.category] ?? config.duplicate.defaultRadiusM;
  const cutoff = new Date(now.getTime() - config.duplicate.lookbackDays * 86_400_000);

  const matchQuery: Record<string, unknown> = {
    visibility: 'PUBLIC',
    category: input.category,
    status: { $nin: ['CLOSED', 'REJECTED', 'DUPLICATE'] },
    createdAt: { $gte: cutoff },
  };
  if (options.excludeIssueId && mongoose.Types.ObjectId.isValid(options.excludeIssueId)) {
    matchQuery._id = { $ne: new mongoose.Types.ObjectId(options.excludeIssueId) };
  }

  const [lng, lat] = input.coordinates;
  const docs = await IssueModel.aggregate<GeoCandidateDoc>([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceM',
        maxDistance: radiusM,
        spherical: true,
        query: matchQuery,
      },
    },
    { $limit: 20 },
    {
      $project: {
        publicId: 1,
        title: 1,
        description: 1,
        status: 1,
        category: 1,
        affectedCount: 1,
        createdAt: 1,
        distanceM: 1,
      },
    },
  ]).exec();

  const inputText = `${input.title} ${input.description}`.trim();
  const candidates: DuplicateCandidate[] = [];

  for (const doc of docs) {
    const ageDays = Math.max(0, (now.getTime() - new Date(doc.createdAt).getTime()) / 86_400_000);
    const candidateText = `${doc.title} ${doc.description}`.trim();
    const scores = scoreDuplicateCandidate({
      distanceM: doc.distanceM,
      radiusM,
      textA: inputText,
      textB: candidateText,
      ageDays,
      lookbackDays: config.duplicate.lookbackDays,
      config,
    });

    if (scores.score >= config.duplicate.flagThreshold) {
      candidates.push({
        issueId: doc._id.toString(),
        publicId: doc.publicId,
        title: doc.title,
        status: doc.status,
        category: doc.category,
        affectedCount: doc.affectedCount,
        distanceM: Math.round(doc.distanceM),
        geoScore: scores.geoScore,
        textScore: scores.textScore,
        timeScore: scores.timeScore,
        score: scores.score,
        isStrongMatch: scores.score >= config.duplicate.suggestThreshold,
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score);
}

/**
 * Merges a confirmed duplicate into its master issue:
 * - Moves distinct upvotes (deduplicated by unique index)
 * - Increments cluster size & recalculates master affectedCount + priorityScore
 * - Never deletes the duplicate record (preserved for auditability)
 */
export async function mergeDuplicateIntoMaster(
  dupIssueId: mongoose.Types.ObjectId,
  masterIssueId: mongoose.Types.ObjectId,
  notifier?: NotificationDispatcher,
): Promise<void> {
  const [dupIssue, masterIssue] = await Promise.all([
    IssueModel.findById(dupIssueId).exec(),
    IssueModel.findById(masterIssueId).exec(),
  ]);
  if (!dupIssue || !masterIssue) return;

  const dupUpvotes = await UpvoteModel.find({ issueId: dupIssue._id })
    .select('userId')
    .lean()
    .exec();
  const userIdsToCopy = new Set<string>(dupUpvotes.map((u) => u.userId.toString()));
  // Also count the duplicate reporter as affected unless they are the master reporter
  if (dupIssue.reportedBy.toString() !== masterIssue.reportedBy.toString()) {
    userIdsToCopy.add(dupIssue.reportedBy.toString());
  }

  if (userIdsToCopy.size > 0) {
    const ops = [...userIdsToCopy].map((uid) => ({
      updateOne: {
        filter: { issueId: masterIssue._id, userId: new mongoose.Types.ObjectId(uid) },
        update: {
          $setOnInsert: {
            issueId: masterIssue._id,
            userId: new mongoose.Types.ObjectId(uid),
          },
        },
        upsert: true,
      },
    }));
    await UpvoteModel.bulkWrite(ops, { ordered: false });
  }

  const [masterUpvoteCount, mergedClusterCount, config] = await Promise.all([
    UpvoteModel.countDocuments({ issueId: masterIssue._id }).exec(),
    IssueModel.countDocuments({ duplicateOf: masterIssue._id, status: 'DUPLICATE' }).exec(),
    getScoringConfig(),
  ]);

  const clusterSize = 1 + mergedClusterCount;
  const affectedCount = Math.max(1, 1 + masterUpvoteCount);
  const breakdown = computePriorityScore(
    {
      severity: masterIssue.severity,
      category: masterIssue.category,
      affectedCount,
      createdAt: masterIssue.createdAt,
      slaDueAt: masterIssue.slaDueAt,
    },
    config,
  );

  masterIssue.clusterSize = clusterSize;
  masterIssue.affectedCount = affectedCount;
  masterIssue.priorityScore = breakdown.score;
  masterIssue.priorityBreakdown = breakdown;
  await masterIssue.save();

  if (notifier) {
    await notifier.dispatch({
      recipientUserIds: [masterIssue.reportedBy.toString()],
      issueId: masterIssue._id.toString(),
      issuePublicId: masterIssue.publicId,
      type: 'issue.duplicate',
      title: `Duplicate Linked: ${masterIssue.publicId}`,
      body: `Report ${dupIssue.publicId} was confirmed as a duplicate and merged into your report.`,
      sendEmail: false,
    });
  }
}
