import type {
  IssueCategory,
  IssueSeverity,
  PriorityBreakdown,
  ScoringConfig,
} from '@civicconnect/shared';
import { DEFAULT_SCORING_CONFIG } from '@civicconnect/shared';
import { getScoringConfig } from '../config/scoringConfig.service.js';
import { IssueModel } from './issue.model.js';

export interface PriorityComputeInput {
  severity: IssueSeverity;
  category: IssueCategory;
  affectedCount: number;
  createdAt?: Date | undefined;
  slaDueAt?: Date | null | undefined;
}

/**
 * Rule-based priority score (0–100):
 * P = w.severity*S + w.impact*I + w.affected*A + w.time*T
 *
 * All weights and category tables come from config (DB-overridable by SUPER_ADMIN).
 */
export function computePriorityScore(
  input: PriorityComputeInput,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
  now: Date = new Date(),
): PriorityBreakdown {
  const S = Math.max(0, Math.min(100, config.severityScores[input.severity] ?? 50));
  const I = Math.max(0, Math.min(100, config.categoryImpactScores[input.category] ?? 50));

  // Log-scaled community impact: 1 -> 25, 3 -> 50, 7 -> 75, 15+ -> 100
  const safeAffected = Math.max(1, input.affectedCount);
  const A = Math.min(100, Math.round(25 * Math.log2(1 + safeAffected)));

  let T = 0;
  if (input.createdAt) {
    const startMs = input.createdAt.getTime();
    const targetMs = input.slaDueAt
      ? input.slaDueAt.getTime()
      : startMs + (config.defaultSlaHoursBySeverity[input.severity] ?? 72) * 3600_000;
    const windowMs = Math.max(1, targetMs - startMs);
    const elapsedMs = Math.max(0, now.getTime() - startMs);
    T = Math.min(100, Math.round((elapsedMs / windowMs) * 100));
  }

  const w = config.weights;
  const rawScore = w.severity * S + w.impact * I + w.affected * A + w.time * T;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    severity: S,
    impact: I,
    affected: A,
    time: T,
    score,
  };
}

export async function recomputeOpenIssuePriorities(now: Date = new Date()): Promise<number> {
  const config = await getScoringConfig();
  const openIssues = await IssueModel.find({
    status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'] },
  })
    .select('_id severity category affectedCount createdAt slaDueAt priorityScore')
    .exec();

  let updated = 0;
  const ops = [];
  for (const issue of openIssues) {
    const breakdown = computePriorityScore(
      {
        severity: issue.severity,
        category: issue.category,
        affectedCount: issue.affectedCount,
        createdAt: issue.createdAt,
        slaDueAt: issue.slaDueAt,
      },
      config,
      now,
    );
    if (breakdown.score !== issue.priorityScore) {
      ops.push({
        updateOne: {
          filter: { _id: issue._id },
          update: {
            $set: {
              priorityScore: breakdown.score,
              priorityBreakdown: breakdown,
            },
          },
        },
      });
      updated += 1;
    }
  }

  if (ops.length > 0) {
    await IssueModel.bulkWrite(ops);
  }
  return updated;
}
