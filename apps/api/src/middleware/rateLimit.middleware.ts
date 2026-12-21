import {
  ipKeyGenerator,
  rateLimit,
  type Options,
  type RateLimitRequestHandler,
} from 'express-rate-limit';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { RedisStore, type RedisReply } from 'rate-limit-redis';

function createStore(
  redisClient: Redis | null | undefined,
  prefix: string,
): RedisStore | undefined {
  if (!redisClient || redisClient.status !== 'ready') {
    return undefined;
  }
  return new RedisStore({
    prefix,
    sendCommand: (...args: string[]) =>
      redisClient.call(args[0] ?? '', ...args.slice(1)) as Promise<RedisReply>,
  });
}

function buildLimiter(options: {
  windowMs: number;
  limit: number;
  message: string;
  store?: RedisStore | undefined;
  keyGenerator?: ((req: Request) => string) | undefined;
}): RateLimitRequestHandler {
  const config: Partial<Options> = {
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      ok: false,
      error: {
        code: 'RATE_LIMITED',
        message: options.message,
      },
    },
  };
  if (options.store) {
    config.store = options.store;
  }
  if (options.keyGenerator) {
    config.keyGenerator = options.keyGenerator;
  }
  return rateLimit(config);
}

export interface AuthRateLimiters {
  authMutation: RateLimitRequestHandler;
  passwordRecovery: RateLimitRequestHandler;
}

export function createAuthRateLimiters(options: {
  redisClient?: Redis | null | undefined;
  authMax?: number | undefined;
  recoveryMax?: number | undefined;
  windowMs?: number | undefined;
}): AuthRateLimiters {
  const windowMs = options.windowMs ?? 15 * 60 * 1000;

  return {
    authMutation: buildLimiter({
      windowMs,
      limit: options.authMax ?? 30,
      message: 'Too many authentication attempts. Please try again later.',
      store: createStore(options.redisClient, 'rl:auth:'),
    }),
    passwordRecovery: buildLimiter({
      windowMs,
      limit: options.recoveryMax ?? 10,
      message: 'Too many password recovery attempts. Please try again later.',
      store: createStore(options.redisClient, 'rl:recovery:'),
    }),
  };
}

export interface IssueRateLimiters {
  issueCreate: RateLimitRequestHandler;
  upload: RateLimitRequestHandler;
  upvote: RateLimitRequestHandler;
}

export function createIssueRateLimiters(options: {
  redisClient?: Redis | null | undefined;
  issueCreateMax?: number | undefined;
  uploadMax?: number | undefined;
  upvoteMax?: number | undefined;
  windowMs?: number | undefined;
}): IssueRateLimiters {
  const dayMs = options.windowMs ?? 24 * 60 * 60 * 1000;
  const uploadWindowMs = options.windowMs ?? 15 * 60 * 1000;
  const upvoteWindowMs = options.windowMs ?? 60 * 1000;

  return {
    issueCreate: buildLimiter({
      windowMs: dayMs,
      limit: options.issueCreateMax ?? 20,
      message: 'Daily report limit reached. Please try again tomorrow.',
      store: createStore(options.redisClient, 'rl:issue-create:'),
      keyGenerator: (req) =>
        req.authUser ? `user:${req.authUser.id}` : `ip:${ipKeyGenerator(req.ip ?? '127.0.0.1')}`,
    }),
    upload: buildLimiter({
      windowMs: uploadWindowMs,
      limit: options.uploadMax ?? 60,
      message: 'Too many image upload requests. Please slow down.',
      store: createStore(options.redisClient, 'rl:upload:'),
    }),
    upvote: buildLimiter({
      windowMs: upvoteWindowMs,
      limit: options.upvoteMax ?? 30,
      message: 'Too many upvote requests. Please slow down.',
      store: createStore(options.redisClient, 'rl:upvote:'),
      keyGenerator: (req) =>
        req.authUser ? `user:${req.authUser.id}` : `ip:${ipKeyGenerator(req.ip ?? '127.0.0.1')}`,
    }),
  };
}
