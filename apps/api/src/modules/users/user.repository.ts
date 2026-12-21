import mongoose from 'mongoose';
import type { PublicUser, Role, SupportedLocale } from '@civicconnect/shared';
import { UserModel, type UserDocument } from './user.model.js';

export function toPublicUser(doc: UserDocument): PublicUser {
  return {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    authorityId: doc.authorityId ?? null,
    state: doc.state ?? null,
    locale: doc.locale,
    isEmailVerified: doc.isEmailVerified,
    isActive: doc.isActive,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function createUser(input: {
  name: string;
  email: string;
  passwordHash: string;
  locale: SupportedLocale;
  termsVersion: string;
  privacyVersion: string;
}): Promise<UserDocument> {
  return UserModel.create({
    name: input.name,
    email: input.email,
    passwordHash: input.passwordHash,
    role: 'CITIZEN',
    locale: input.locale,
    isEmailVerified: false,
    isActive: true,
    consent: {
      termsVersion: input.termsVersion,
      privacyVersion: input.privacyVersion,
      at: new Date(),
    },
  });
}

export async function findByEmailWithPassword(
  email: string,
): Promise<(UserDocument & { passwordHash: string }) | null> {
  return UserModel.findOne({ email: email.toLowerCase(), deletedAt: null })
    .select('+passwordHash')
    .exec();
}

export async function findActiveUserById(id: string): Promise<PublicUser | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  const doc = await UserModel.findOne({ _id: id, isActive: true, deletedAt: null }).exec();
  return doc ? toPublicUser(doc) : null;
}

export async function findRawUserById(id: string): Promise<UserDocument | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  return UserModel.findOne({ _id: id, deletedAt: null }).exec();
}

export async function recordFailedLogin(
  userId: string,
  maxFailures: number,
  lockDurationMs: number,
): Promise<{ locked: boolean; failedLoginCount: number }> {
  const user = await UserModel.findById(userId).exec();
  if (!user) {
    return { locked: false, failedLoginCount: 0 };
  }
  const nextCount = user.failedLoginCount + 1;
  const shouldLock = nextCount >= maxFailures;
  user.failedLoginCount = nextCount;
  if (shouldLock) {
    user.lockedUntil = new Date(Date.now() + lockDurationMs);
  }
  await user.save();
  return { locked: shouldLock, failedLoginCount: nextCount };
}

export async function recordSuccessfulLogin(userId: string): Promise<void> {
  await UserModel.updateOne(
    { _id: userId },
    {
      $set: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    },
  ).exec();
}

export async function markEmailVerified(userId: string): Promise<UserDocument | null> {
  return UserModel.findOneAndUpdate(
    { _id: userId, deletedAt: null },
    { $set: { isEmailVerified: true } },
    { returnDocument: 'after' },
  ).exec();
}

export async function updatePasswordAndUnlock(
  userId: string,
  newPasswordHash: string,
): Promise<void> {
  await UserModel.updateOne(
    { _id: userId, deletedAt: null },
    {
      $set: {
        passwordHash: newPasswordHash,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    },
  ).exec();
}

export async function updateUserProfile(
  userId: string,
  updates: { name?: string | undefined; locale?: SupportedLocale | undefined },
): Promise<PublicUser | null> {
  const setFields: Record<string, unknown> = {};
  if (updates.name !== undefined) setFields.name = updates.name;
  if (updates.locale !== undefined) setFields.locale = updates.locale;

  const doc = await UserModel.findOneAndUpdate(
    { _id: userId, isActive: true, deletedAt: null },
    { $set: setFields },
    { returnDocument: 'after' },
  ).exec();

  return doc ? toPublicUser(doc) : null;
}

export async function anonymizeUser(userId: string, tombstonedHash: string): Promise<void> {
  await UserModel.updateOne(
    { _id: userId, deletedAt: null },
    {
      $set: {
        name: 'Deleted User',
        email: `deleted-${userId}@anonymized.invalid`,
        passwordHash: tombstonedHash,
        phone: null,
        isPhoneVerified: false,
        isEmailVerified: false,
        isActive: false,
        authorityId: null,
        state: null,
        deletedAt: new Date(),
      },
    },
  ).exec();
}

export async function listUsersPaginated(
  page: number,
  limit: number,
): Promise<{
  items: PublicUser[];
  total: number;
}> {
  const skip = (page - 1) * limit;
  const filter = { deletedAt: null };
  const [docs, total] = await Promise.all([
    UserModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
    UserModel.countDocuments(filter).exec(),
  ]);
  return { items: docs.map(toPublicUser), total };
}

export async function updateUserRoleAndStatus(
  userId: string,
  updates: {
    role: Role;
    authorityId?: string | null | undefined;
    state?: string | null | undefined;
    isActive?: boolean | undefined;
  },
): Promise<PublicUser | null> {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return null;
  }
  const setFields: Record<string, unknown> = {
    role: updates.role,
  };
  if (updates.authorityId !== undefined) setFields.authorityId = updates.authorityId;
  if (updates.state !== undefined) setFields.state = updates.state;
  if (updates.isActive !== undefined) setFields.isActive = updates.isActive;

  const doc = await UserModel.findOneAndUpdate(
    { _id: userId, deletedAt: null },
    { $set: setFields },
    { returnDocument: 'after' },
  ).exec();

  return doc ? toPublicUser(doc) : null;
}
