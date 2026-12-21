import { randomUUID } from 'node:crypto';
import {
  can,
  type ForgotPasswordInput,
  type LoginInput,
  type PolicyActor,
  type PublicUser,
  type RegisterInput,
  type ResetPasswordInput,
  type SessionInfo,
  type VerifyEmailInput,
} from '@civicconnect/shared';
import {
  generateOpaqueToken,
  hashPassword,
  hashSha256,
  signAccessToken,
  signCsrfToken,
  verifyPassword,
} from '../../lib/crypto.js';
import {
  badRequest,
  conflict,
  forbidden,
  locked,
  notFound,
  unauthorized,
} from '../../lib/errors.js';
import type { Mailer } from '../../lib/mailer.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import {
  createUser,
  findActiveUserById,
  findByEmailWithPassword,
  findRawUserById,
  markEmailVerified,
  recordFailedLogin,
  recordSuccessfulLogin,
  toPublicUser,
  updatePasswordAndUnlock,
} from '../users/user.repository.js';
import {
  consumeValidActionToken,
  createActionToken,
  createRefreshTokenRecord,
  findRefreshTokenByHash,
  findSessionById,
  listActiveUserSessions,
  markRefreshTokenRotated,
  revokeAllUserRefreshTokens,
  revokeRefreshFamily,
  revokeSessionById,
} from './token.repository.js';

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

export interface AuthRuntimeConfig {
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  csrfSecret: string;
  jwtAccessTtl: string;
  refreshDays: number;
  appOrigin: string;
  termsVersion: string;
  privacyVersion: string;
  cookieSecure: boolean;
  cookieDomain?: string | undefined;
}

export interface RequestMeta {
  ip: string;
  userAgent: string;
}

function hashRefreshSecret(rawToken: string, secret: string): string {
  return hashSha256(`${rawToken}:${secret}`);
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

export function createAuthService(deps: { config: AuthRuntimeConfig; mailer: Mailer }) {
  const { config, mailer } = deps;
  const refreshMaxAgeMs = config.refreshDays * 24 * 60 * 60 * 1000;

  async function issueSessionTokens(
    user: PublicUser,
    meta: RequestMeta,
    existingFamily?: string,
  ): Promise<{ accessToken: string; refreshToken: string; csrfToken: string }> {
    const family = existingFamily ?? randomUUID();
    const rawRefresh = generateOpaqueToken();
    const refreshHash = hashRefreshSecret(rawRefresh, config.jwtRefreshSecret);

    await createRefreshTokenRecord({
      userId: user.id,
      tokenHash: refreshHash,
      family,
      userAgentHash: hashSha256(meta.userAgent || 'unknown'),
      ipHash: hashSha256(meta.ip || 'unknown'),
      expiresAt: new Date(Date.now() + refreshMaxAgeMs),
    });

    const { token: accessToken } = await signAccessToken(
      {
        sub: user.id,
        role: user.role,
        authorityId: user.authorityId,
        state: user.state,
      },
      config.jwtAccessSecret,
      config.jwtAccessTtl,
    );

    const csrfToken = signCsrfToken(config.csrfSecret);
    return { accessToken, refreshToken: rawRefresh, csrfToken };
  }

  async function sendVerificationEmail(user: PublicUser): Promise<void> {
    const rawToken = generateOpaqueToken();
    await createActionToken({
      userId: user.id,
      type: 'VERIFY_EMAIL',
      tokenHash: hashSha256(rawToken),
      expiresAt: new Date(Date.now() + VERIFY_TOKEN_TTL_MS),
    });

    const verifyUrl = `${config.appOrigin}/verify-email?token=${encodeURIComponent(rawToken)}`;
    await mailer.sendMail({
      to: user.email,
      subject: 'Verify your CivicConnect email',
      text: `Hello ${user.name},\n\nVerify your email for CivicConnect (independent civic-tech platform) by opening:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    });
  }

  return {
    issueCsrfToken(): string {
      return signCsrfToken(config.csrfSecret);
    },

    async register(
      input: RegisterInput,
      meta: RequestMeta,
    ): Promise<{
      user: PublicUser;
      tokens: { accessToken: string; refreshToken: string; csrfToken: string };
    }> {
      const passwordHash = await hashPassword(input.password);
      let created;
      try {
        created = await createUser({
          name: input.name,
          email: input.email,
          passwordHash,
          locale: input.locale,
          termsVersion: config.termsVersion,
          privacyVersion: config.privacyVersion,
        });
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          throw conflict('An account with this email already exists', 'EMAIL_IN_USE');
        }
        throw err;
      }

      const user = toPublicUser(created);
      await sendVerificationEmail(user);
      const tokens = await issueSessionTokens(user, meta);

      await recordAuditEvent({
        actorId: user.id,
        action: 'REGISTER',
        targetType: 'User',
        targetId: user.id,
        after: { role: user.role, locale: user.locale },
        ipHash: hashSha256(meta.ip),
      });

      return { user, tokens };
    },

    async login(
      input: LoginInput,
      meta: RequestMeta,
    ): Promise<{
      user: PublicUser;
      tokens: { accessToken: string; refreshToken: string; csrfToken: string };
    }> {
      const userDoc = await findByEmailWithPassword(input.email);
      if (!userDoc || !userDoc.isActive) {
        throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      if (userDoc.lockedUntil && userDoc.lockedUntil.getTime() > Date.now()) {
        throw locked('Account temporarily locked due to repeated failed logins. Try again later.');
      }

      const passwordValid = await verifyPassword(userDoc.passwordHash, input.password);
      if (!passwordValid) {
        const lockState = await recordFailedLogin(
          userDoc._id.toString(),
          MAX_FAILED_LOGINS,
          LOCKOUT_DURATION_MS,
        );
        await recordAuditEvent({
          actorId: userDoc._id.toString(),
          action: lockState.locked ? 'LOGIN_LOCKOUT' : 'LOGIN_FAILED',
          targetType: 'User',
          targetId: userDoc._id.toString(),
          after: { failedLoginCount: lockState.failedLoginCount },
          ipHash: hashSha256(meta.ip),
        });
        if (lockState.locked) {
          throw locked(
            'Account temporarily locked due to repeated failed logins. Try again later.',
          );
        }
        throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      await recordSuccessfulLogin(userDoc._id.toString());
      const user = toPublicUser(userDoc);
      const tokens = await issueSessionTokens(user, meta);

      await recordAuditEvent({
        actorId: user.id,
        action: 'LOGIN_SUCCESS',
        targetType: 'User',
        targetId: user.id,
        ipHash: hashSha256(meta.ip),
      });

      return { user, tokens };
    },

    async refresh(
      rawRefreshToken: string | undefined,
      meta: RequestMeta,
    ): Promise<{
      user: PublicUser;
      tokens: { accessToken: string; refreshToken: string; csrfToken: string };
    }> {
      if (!rawRefreshToken) {
        throw unauthorized('Refresh token missing', 'REFRESH_INVALID');
      }

      const tokenHash = hashRefreshSecret(rawRefreshToken, config.jwtRefreshSecret);
      const existing = await findRefreshTokenByHash(tokenHash);
      if (!existing) {
        throw unauthorized('Invalid refresh token', 'REFRESH_INVALID');
      }

      if (existing.revokedAt !== null) {
        await revokeRefreshFamily(existing.family);
        await recordAuditEvent({
          actorId: existing.userId.toString(),
          action: 'REFRESH_REUSE_DETECTED',
          targetType: 'RefreshTokenFamily',
          targetId: existing.family,
          ipHash: hashSha256(meta.ip),
        });
        throw unauthorized('Session compromised; please sign in again', 'TOKEN_REUSE_DETECTED');
      }

      if (existing.expiresAt.getTime() <= Date.now()) {
        await revokeSessionById(existing._id.toString());
        throw unauthorized('Refresh token expired', 'REFRESH_EXPIRED');
      }

      const user = await findActiveUserById(existing.userId.toString());
      if (!user) {
        await revokeRefreshFamily(existing.family);
        throw unauthorized('Account unavailable', 'UNAUTHORIZED');
      }

      const nextRawRefresh = generateOpaqueToken();
      const nextRefreshHash = hashRefreshSecret(nextRawRefresh, config.jwtRefreshSecret);
      const rotated = await markRefreshTokenRotated(existing._id.toString(), nextRefreshHash);
      if (!rotated) {
        await revokeRefreshFamily(existing.family);
        throw unauthorized('Session compromised; please sign in again', 'TOKEN_REUSE_DETECTED');
      }

      await createRefreshTokenRecord({
        userId: user.id,
        tokenHash: nextRefreshHash,
        family: existing.family,
        userAgentHash: hashSha256(meta.userAgent || 'unknown'),
        ipHash: hashSha256(meta.ip || 'unknown'),
        expiresAt: new Date(Date.now() + refreshMaxAgeMs),
      });

      const { token: accessToken } = await signAccessToken(
        {
          sub: user.id,
          role: user.role,
          authorityId: user.authorityId,
          state: user.state,
        },
        config.jwtAccessSecret,
        config.jwtAccessTtl,
      );

      return {
        user,
        tokens: {
          accessToken,
          refreshToken: nextRawRefresh,
          csrfToken: signCsrfToken(config.csrfSecret),
        },
      };
    },

    async logout(rawRefreshToken: string | undefined, meta: RequestMeta): Promise<void> {
      if (!rawRefreshToken) {
        return;
      }
      const tokenHash = hashRefreshSecret(rawRefreshToken, config.jwtRefreshSecret);
      const existing = await findRefreshTokenByHash(tokenHash);
      if (existing) {
        await revokeRefreshFamily(existing.family);
        await recordAuditEvent({
          actorId: existing.userId.toString(),
          action: 'LOGOUT',
          targetType: 'RefreshTokenFamily',
          targetId: existing.family,
          ipHash: hashSha256(meta.ip),
        });
      }
    },

    async verifyEmail(input: VerifyEmailInput, meta: RequestMeta): Promise<PublicUser> {
      const consumed = await consumeValidActionToken('VERIFY_EMAIL', hashSha256(input.token));
      if (!consumed) {
        throw badRequest('Verification token is invalid or expired', { code: 'TOKEN_INVALID' });
      }
      const updated = await markEmailVerified(consumed.userId);
      if (!updated) {
        throw notFound('User account not found');
      }
      await recordAuditEvent({
        actorId: updated._id.toString(),
        action: 'EMAIL_VERIFIED',
        targetType: 'User',
        targetId: updated._id.toString(),
        ipHash: hashSha256(meta.ip),
      });
      return toPublicUser(updated);
    },

    async resendVerification(userId: string): Promise<void> {
      const user = await findActiveUserById(userId);
      if (!user) {
        throw notFound('User account not found');
      }
      if (!user.isEmailVerified) {
        await sendVerificationEmail(user);
      }
    },

    async forgotPassword(input: ForgotPasswordInput, meta: RequestMeta): Promise<void> {
      const userDoc = await findByEmailWithPassword(input.email);
      if (!userDoc || !userDoc.isActive) {
        return;
      }

      const rawToken = generateOpaqueToken();
      await createActionToken({
        userId: userDoc._id.toString(),
        type: 'RESET_PASSWORD',
        tokenHash: hashSha256(rawToken),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      });

      const resetUrl = `${config.appOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      await mailer.sendMail({
        to: userDoc.email,
        subject: 'Reset your CivicConnect password',
        text: `Hello ${userDoc.name},\n\nUse this link within 30 minutes to reset your CivicConnect password:\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
      });

      await recordAuditEvent({
        actorId: userDoc._id.toString(),
        action: 'PASSWORD_RESET_REQUESTED',
        targetType: 'User',
        targetId: userDoc._id.toString(),
        ipHash: hashSha256(meta.ip),
      });
    },

    async resetPassword(input: ResetPasswordInput, meta: RequestMeta): Promise<void> {
      const consumed = await consumeValidActionToken('RESET_PASSWORD', hashSha256(input.token));
      if (!consumed) {
        throw badRequest('Password reset token is invalid or expired', { code: 'TOKEN_INVALID' });
      }

      const user = await findRawUserById(consumed.userId);
      if (!user || !user.isActive) {
        throw notFound('User account not found');
      }

      const newHash = await hashPassword(input.newPassword);
      await updatePasswordAndUnlock(consumed.userId, newHash);
      await revokeAllUserRefreshTokens(consumed.userId);

      await recordAuditEvent({
        actorId: consumed.userId,
        action: 'PASSWORD_RESET_COMPLETED',
        targetType: 'User',
        targetId: consumed.userId,
        ipHash: hashSha256(meta.ip),
      });
    },

    async listSessions(
      userId: string,
      currentRawRefreshToken: string | undefined,
    ): Promise<SessionInfo[]> {
      const currentHash = currentRawRefreshToken
        ? hashRefreshSecret(currentRawRefreshToken, config.jwtRefreshSecret)
        : null;
      const sessions = await listActiveUserSessions(userId);
      return sessions.map((session) => ({
        id: session._id.toString(),
        family: session.family,
        createdAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        isCurrent: currentHash !== null && session.tokenHash === currentHash,
      }));
    },

    async revokeSession(actor: PolicyActor, sessionId: string, meta: RequestMeta): Promise<void> {
      const session = await findSessionById(sessionId);
      if (!session) {
        throw notFound('Session not found');
      }
      if (!can(actor, 'session:revoke', { ownerId: session.userId.toString() })) {
        throw forbidden('Cannot revoke another user session', 'FORBIDDEN');
      }
      await revokeSessionById(session._id.toString());
      await recordAuditEvent({
        actorId: actor.id,
        action: 'SESSION_REVOKED',
        targetType: 'RefreshToken',
        targetId: session._id.toString(),
        ipHash: hashSha256(meta.ip),
      });
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
