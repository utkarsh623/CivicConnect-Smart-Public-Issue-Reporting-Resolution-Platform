import 'dotenv/config';
import http from 'node:http';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createSmtpMailer } from './lib/mailer.js';
import { connectMongo, disconnectMongo, pingMongo } from './lib/mongo.js';
import { connectRedis, createRedisClient, disconnectRedis, pingRedis } from './lib/redis.js';
import {
  createMemoryStorageAdapter,
  createS3StorageAdapter,
} from './modules/uploads/storage.adapter.js';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
const redisClient = createRedisClient(env.REDIS_URL);
const mailer = createSmtpMailer({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  from: env.EMAIL_FROM,
});

const storage =
  env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_PUBLIC_BASE_URL
    ? createS3StorageAdapter({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        bucket: env.S3_BUCKET,
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        publicBaseUrl: env.S3_PUBLIC_BASE_URL,
        forcePathStyle: env.S3_FORCE_PATH_STYLE ?? Boolean(env.S3_ENDPOINT),
      })
    : createMemoryStorageAdapter(env.CSRF_SECRET);

const app = createApp({
  nodeEnv: env.NODE_ENV,
  corsOrigins: env.CORS_ORIGINS,
  trustProxy: env.TRUST_PROXY,
  logger,
  mailer,
  storage,
  redisClient,
  authConfig: {
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    jwtRefreshSecret: env.JWT_REFRESH_SECRET,
    csrfSecret: env.CSRF_SECRET,
    jwtAccessTtl: env.JWT_ACCESS_TTL,
    refreshDays: env.JWT_REFRESH_DAYS,
    appOrigin: env.APP_ORIGIN,
    termsVersion: env.TERMS_VERSION,
    privacyVersion: env.PRIVACY_VERSION,
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    cookieDomain: env.COOKIE_DOMAIN,
  },
  readinessCheckers: {
    checkMongo: pingMongo,
    checkRedis: () => pingRedis(redisClient),
  },
});

const server = http.createServer(app);
const host = '0.0.0.0';

async function start(): Promise<void> {
  const results = await Promise.allSettled([
    connectMongo(env.MONGO_URI),
    connectRedis(redisClient),
  ]);

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.warn(
        { err: result.reason instanceof Error ? result.reason.message : String(result.reason) },
        'Initial dependency connection failed; /ready will report 503 until available',
      );
    }
  }

  server.listen(env.API_PORT, host, () => {
    logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'CivicConnect API started');
  });
}

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  logger.info({ signal }, 'Graceful shutdown initiated');

  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await Promise.allSettled([disconnectRedis(redisClient), disconnectMongo()]);
  logger.info('Shutdown complete');
  process.exit(0);
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

void start();
