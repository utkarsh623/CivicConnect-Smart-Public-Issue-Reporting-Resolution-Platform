import mongoose from 'mongoose';
import {
  DEFAULT_SCORING_CONFIG,
  scoringConfigSchema,
  type PolicyActor,
  type ScoringConfig,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { forbidden } from '../../lib/errors.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { ScoringConfigModel } from './scoringConfig.model.js';

let cachedConfig: { value: ScoringConfig; expiresAt: number } | null = null;
const CACHE_TTL_MS = 30_000;

export function clearScoringConfigCache(): void {
  cachedConfig = null;
}

export async function getScoringConfig(): Promise<ScoringConfig> {
  if (cachedConfig && cachedConfig.expiresAt > Date.now()) {
    return cachedConfig.value;
  }

  const doc = await ScoringConfigModel.findOne({ key: 'scoring' }).lean().exec();
  if (!doc || !doc.config) {
    cachedConfig = { value: DEFAULT_SCORING_CONFIG, expiresAt: Date.now() + CACHE_TTL_MS };
    return DEFAULT_SCORING_CONFIG;
  }

  const parsed = scoringConfigSchema.safeParse(doc.config);
  const resolved = parsed.success ? parsed.data : DEFAULT_SCORING_CONFIG;
  cachedConfig = { value: resolved, expiresAt: Date.now() + CACHE_TTL_MS };
  return resolved;
}

export async function updateScoringConfig(
  actor: PolicyActor,
  nextConfig: ScoringConfig,
  ip: string,
): Promise<ScoringConfig> {
  if (actor.role !== 'SUPER_ADMIN') {
    throw forbidden('Only SUPER_ADMIN can update scoring configuration');
  }

  const previous = await getScoringConfig();
  await ScoringConfigModel.findOneAndUpdate(
    { key: 'scoring' },
    {
      $set: {
        config: nextConfig,
        updatedBy: new mongoose.Types.ObjectId(actor.id),
      },
    },
    { upsert: true, returnDocument: 'after' },
  ).exec();

  clearScoringConfigCache();

  await recordAuditEvent({
    actorId: actor.id,
    action: 'SCORING_CONFIG_UPDATED',
    targetType: 'ScoringConfig',
    targetId: 'scoring',
    before: previous,
    after: nextConfig,
    ipHash: hashSha256(ip),
  });

  return nextConfig;
}
