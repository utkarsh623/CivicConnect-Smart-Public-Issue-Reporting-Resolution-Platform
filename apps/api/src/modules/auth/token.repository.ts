import mongoose from 'mongoose';
import { ActionTokenModel, type ActionTokenType } from './actionToken.model.js';
import { RefreshTokenModel, type RefreshTokenDocument } from './refreshToken.model.js';

export async function createRefreshTokenRecord(input: {
  userId: string;
  tokenHash: string;
  family: string;
  userAgentHash: string;
  ipHash: string;
  expiresAt: Date;
}): Promise<RefreshTokenDocument> {
  return RefreshTokenModel.create({
    userId: input.userId,
    tokenHash: input.tokenHash,
    family: input.family,
    userAgentHash: input.userAgentHash,
    ipHash: input.ipHash,
    expiresAt: input.expiresAt,
    lastUsedAt: new Date(),
  });
}

export async function findRefreshTokenByHash(
  tokenHash: string,
): Promise<RefreshTokenDocument | null> {
  return RefreshTokenModel.findOne({ tokenHash }).exec();
}

export async function markRefreshTokenRotated(
  currentId: string,
  newTokenHash: string,
): Promise<boolean> {
  const updated = await RefreshTokenModel.findOneAndUpdate(
    { _id: currentId, revokedAt: null },
    {
      $set: {
        revokedAt: new Date(),
        replacedByHash: newTokenHash,
        lastUsedAt: new Date(),
      },
    },
    { returnDocument: 'after' },
  ).exec();
  return updated !== null;
}

export async function revokeRefreshFamily(family: string): Promise<void> {
  await RefreshTokenModel.updateMany(
    { family, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  ).exec();
}

export async function revokeAllUserRefreshTokens(userId: string): Promise<void> {
  await RefreshTokenModel.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  ).exec();
}

export async function listActiveUserSessions(userId: string): Promise<RefreshTokenDocument[]> {
  return RefreshTokenModel.find({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastUsedAt: -1 })
    .exec();
}

export async function findSessionById(id: string): Promise<RefreshTokenDocument | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  return RefreshTokenModel.findById(id).exec();
}

export async function revokeSessionById(id: string): Promise<void> {
  await RefreshTokenModel.updateOne(
    { _id: id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  ).exec();
}

export async function createActionToken(input: {
  userId: string;
  type: ActionTokenType;
  tokenHash: string;
  expiresAt: Date;
}): Promise<void> {
  await ActionTokenModel.updateMany(
    { userId: input.userId, type: input.type, usedAt: null },
    { $set: { usedAt: new Date() } },
  ).exec();

  await ActionTokenModel.create({
    userId: input.userId,
    type: input.type,
    tokenHash: input.tokenHash,
    expiresAt: input.expiresAt,
  });
}

export async function consumeValidActionToken(
  type: ActionTokenType,
  tokenHash: string,
): Promise<{ userId: string } | null> {
  const doc = await ActionTokenModel.findOneAndUpdate(
    {
      type,
      tokenHash,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } },
    { returnDocument: 'after' },
  ).exec();

  if (!doc) {
    return null;
  }
  return { userId: doc.userId.toString() };
}
