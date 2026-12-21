import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { hash as argonHash, verify as argonVerify, type Options } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';
import type { Role } from '@civicconnect/shared';

const ARGON2ID_ALGORITHM = 2; // Algorithm.Argon2id (const enum value in @node-rs/argon2)

const ARGON2ID_OPTIONS: Options = {
  algorithm: ARGON2ID_ALGORITHM,
  memoryCost: 19456, // 19 MiB (OWASP minimum recommended memory for Argon2id)
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

const JWT_ISSUER = 'civicconnect-api';
const JWT_AUDIENCE = 'civicconnect-web';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  authorityId: string | null;
  state: string | null;
  jti: string;
}

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password, ARGON2ID_OPTIONS);
}

export async function verifyPassword(storedHash: string, plainPassword: string): Promise<boolean> {
  try {
    return await argonVerify(storedHash, plainPassword);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function signCsrfToken(secret: string): string {
  const nonce = randomBytes(24).toString('base64url');
  const sig = createHmac('sha256', secret).update(nonce).digest('base64url');
  return `${nonce}.${sig}`;
}

export function verifyCsrfToken(secret: string, token: string): boolean {
  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0 || dotIndex === token.length - 1) {
    return false;
  }
  const nonce = token.slice(0, dotIndex);
  const providedSig = token.slice(dotIndex + 1);
  const expectedSig = createHmac('sha256', secret).update(nonce).digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

export async function signAccessToken(
  claims: Omit<AccessTokenPayload, 'jti'>,
  secret: string,
  ttl: string,
): Promise<{ token: string; jti: string }> {
  const jti = randomUUID();
  const key = new TextEncoder().encode(secret);
  const token = await new SignJWT({
    role: claims.role,
    authorityId: claims.authorityId,
    state: claims.state,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setSubject(claims.sub)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(key);

  return { token, jti };
}

export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenPayload> {
  const key = new TextEncoder().encode(secret);
  const { payload } = await jwtVerify(token, key, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  if (
    typeof payload.sub !== 'string' ||
    typeof payload.role !== 'string' ||
    typeof payload.jti !== 'string'
  ) {
    throw new Error('Malformed access token claims');
  }

  return {
    sub: payload.sub,
    role: payload.role as Role,
    authorityId: typeof payload.authorityId === 'string' ? payload.authorityId : null,
    state: typeof payload.state === 'string' ? payload.state : null,
    jti: payload.jti,
  };
}
