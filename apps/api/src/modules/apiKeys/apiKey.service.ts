import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import mongoose from 'mongoose';
import type {
  ApiKeyScope,
  CreateApiKeyInput,
  CreateApiKeyResponse,
  PolicyActor,
  PublicApiKey,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { AppError, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { ApiKeyModel, type ApiKeyDocument } from './apiKey.model.js';

const quotaBuckets = new Map<string, { count: number; resetAt: number }>();

export function clearApiKeyQuotaBuckets(): void {
  quotaBuckets.clear();
}

function toPublicApiKey(doc: ApiKeyDocument): PublicApiKey {
  return {
    id: doc._id.toString(),
    name: doc.name,
    keyPrefix: doc.keyPrefix,
    scopes: doc.scopes,
    rateLimitPerMin: doc.rateLimitPerMin,
    lastUsedAt: doc.lastUsedAt ? doc.lastUsedAt.toISOString() : null,
    expiresAt: doc.expiresAt ? doc.expiresAt.toISOString() : null,
    revokedAt: doc.revokedAt ? doc.revokedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function createApiKey(
  actor: PolicyActor,
  input: CreateApiKeyInput,
  ip: string,
): Promise<CreateApiKeyResponse> {
  if (actor.role !== 'SUPER_ADMIN') {
    throw forbidden('Only SUPER_ADMIN can create public API keys');
  }

  const rawKey = `cc_pk_${crypto.randomBytes(24).toString('base64url')}`;
  const keyPrefix = rawKey.slice(0, 12);
  const keyHash = hashSha256(rawKey);
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 86_400_000)
    : null;

  const doc = await ApiKeyModel.create({
    name: input.name,
    keyPrefix,
    keyHash,
    scopes: input.scopes,
    rateLimitPerMin: input.rateLimitPerMin,
    createdBy: new mongoose.Types.ObjectId(actor.id),
    expiresAt,
  });

  await recordAuditEvent({
    actorId: actor.id,
    action: 'API_KEY_CREATED',
    targetType: 'ApiKey',
    targetId: doc._id.toString(),
    after: { name: doc.name, keyPrefix, scopes: doc.scopes, rateLimitPerMin: doc.rateLimitPerMin },
    ipHash: hashSha256(ip),
  });

  return {
    ok: true,
    apiKey: toPublicApiKey(doc),
    rawKey,
  };
}

export async function listApiKeys(): Promise<PublicApiKey[]> {
  const docs = await ApiKeyModel.find({}).sort({ createdAt: -1 }).limit(100).exec();
  return docs.map(toPublicApiKey);
}

export async function revokeApiKey(
  actor: PolicyActor,
  keyId: string,
  ip: string,
): Promise<PublicApiKey> {
  if (actor.role !== 'SUPER_ADMIN') {
    throw forbidden('Only SUPER_ADMIN can revoke API keys');
  }
  if (!mongoose.Types.ObjectId.isValid(keyId)) {
    throw notFound('API key not found');
  }

  const doc = await ApiKeyModel.findById(keyId).exec();
  if (!doc) throw notFound('API key not found');

  if (!doc.revokedAt) {
    doc.revokedAt = new Date();
    await doc.save();
  }

  await recordAuditEvent({
    actorId: actor.id,
    action: 'API_KEY_REVOKED',
    targetType: 'ApiKey',
    targetId: doc._id.toString(),
    after: { keyPrefix: doc.keyPrefix, revokedAt: doc.revokedAt.toISOString() },
    ipHash: hashSha256(ip),
  });

  return toPublicApiKey(doc);
}

/**
 * Validates optional `X-API-Key` header on read-only interop endpoints.
 * Anonymous requests pass through untouched; callers supplying a key are
 * strictly authenticated, scope-checked, and rate-limited per key.
 */
export function createOptionalApiKeyMiddleware(requiredScope: ApiKeyScope): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const rawKey = req.header('x-api-key')?.trim();
    if (!rawKey) {
      next();
      return;
    }

    void (async () => {
      try {
        const keyHash = hashSha256(rawKey);
        const doc = await ApiKeyModel.findOne({ keyHash }).select('+keyHash').exec();
        if (!doc || doc.revokedAt) {
          next(unauthorized('Invalid or revoked API key'));
          return;
        }
        if (doc.expiresAt && doc.expiresAt.getTime() <= Date.now()) {
          next(unauthorized('API key has expired'));
          return;
        }
        if (!doc.scopes.includes(requiredScope)) {
          next(forbidden(`API key lacks required scope: ${requiredScope}`));
          return;
        }

        const bucketKey = doc._id.toString();
        const now = Date.now();
        const current = quotaBuckets.get(bucketKey);
        if (!current || current.resetAt <= now) {
          quotaBuckets.set(bucketKey, { count: 1, resetAt: now + 60_000 });
        } else if (current.count >= doc.rateLimitPerMin) {
          next(
            new AppError({
              statusCode: 429,
              code: 'API_KEY_RATE_LIMITED',
              message: 'API key per-minute rate limit exceeded.',
            }),
          );
          return;
        } else {
          current.count += 1;
        }

        await ApiKeyModel.updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date() } }).exec();
        next();
      } catch (err) {
        next(err);
      }
    })();
  };
}
