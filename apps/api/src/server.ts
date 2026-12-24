import 'dotenv/config';
import { bootstrapAdmin } from './modules/admin/bootstrap.js';
import http from 'node:http';
import { resolve } from 'node:path';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import {
  createBullMqEmailQueue,
  createMemoryEmailQueue,
  type EmailQueueService,
} from './jobs/emailQueue.js';
import { startScheduledJobs } from './jobs/sla.job.js';
import { createLogger } from './lib/logger.js';
import { createSmtpMailer } from './lib/mailer.js';
import { createMetricsBundle } from './lib/metrics.js';
import { connectMongo, disconnectMongo, pingMongo } from './lib/mongo.js';
import { connectRedis, createRedisClient, disconnectRedis, pingRedis } from './lib/redis.js';
import { initApiSentry } from './lib/sentry.js';
import { createNotificationDispatcher } from './modules/notifications/notification.service.js';
import { createRealtimeHub, type RealtimeHub } from './modules/notifications/socket.js';
import {
  createMemoryStorageAdapter,
  createS3StorageAdapter,
} from './modules/uploads/storage.adapter.js';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
initApiSentry({
  dsn: env.SENTRY_DSN,
  environment: env.NODE_ENV,
  release: env.APP_RELEASE,
});
const metrics = createMetricsBundle({ metricsAuthToken: env.METRICS_AUTH_TOKEN });
const redisClient = createRedisClient(env.REDIS_URL);
const mailer = createSmtpMailer({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  from: env.EMAIL_FROM,
  user: env.SMTP_USER,
  pass: env.SMTP_PASS,
});

const storage =
  env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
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

let realtimeHub: RealtimeHub | null = null;
let emailQueue: EmailQueueService = createMemoryEmailQueue(mailer);
let scheduledJobs: { stop: () => void } | null = null;
let redisSubClient: ReturnType<typeof createRedisClient> | null = null;

const dispatcher = createNotificationDispatcher({
  appOrigin: env.APP_ORIGIN,
  getRealtimeHub: () => realtimeHub,
  getEmailQueue: () => emailQueue,
});

const app = createApp({
  nodeEnv: env.NODE_ENV,
  webDist: env.SERVE_WEB ? resolve(import.meta.dirname, '../../web/dist') : undefined,
  corsOrigins: env.CORS_ORIGINS,
  trustProxy: env.TRUST_PROXY,
  logger,
  mailer,
  storage,
  notifier: dispatcher,
  redisClient,
  captchaConfig: {
    provider: env.CAPTCHA_PROVIDER,
    secretKey: env.CAPTCHA_SECRET_KEY,
    expectedHostname: new URL(env.APP_ORIGIN).hostname,
  },
  securityContactEmail: env.SECURITY_CONTACT_EMAIL,
  uploadEndpoint: env.S3_ENDPOINT,
  metrics,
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

  const adminId = process.env.BOOTSTRAP_ADMIN_USER_ID?.trim();
  if (adminId && results[0].status === 'fulfilled') {
    const outcome = await bootstrapAdmin(adminId);
    logger.info({ outcome }, 'Admin bootstrap');
  }

  if (redisClient.status === 'ready') {
    redisSubClient = redisClient.duplicate();
    await redisSubClient.connect().catch(() => {
      redisSubClient = null;
    });
    const parsedRedisUrl = new URL(env.REDIS_URL);
    emailQueue = createBullMqEmailQueue({
      connection: {
        host: parsedRedisUrl.hostname,
        port: Number(parsedRedisUrl.port || '6379'),
        ...(parsedRedisUrl.password
          ? { password: decodeURIComponent(parsedRedisUrl.password) }
          : {}),
        ...(parsedRedisUrl.username
          ? { username: decodeURIComponent(parsedRedisUrl.username) }
          : {}),
        ...(parsedRedisUrl.protocol === 'rediss:' ? { tls: {} } : {}),
        maxRetriesPerRequest: null,
      },
      mailer,
    });
  }

  realtimeHub = createRealtimeHub({
    httpServer: server,
    corsOrigins: env.CORS_ORIGINS,
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    redisPubClient: redisClient.status === 'ready' ? redisClient : null,
    redisSubClient,
  });
  realtimeHub.io.on('connection', (socket) => {
    metrics.socketConnectionsGauge.inc();
    socket.on('disconnect', () => {
      metrics.socketConnectionsGauge.dec();
    });
  });

  scheduledJobs = startScheduledJobs({ dispatcher, metrics });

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

  scheduledJobs?.stop();
  await Promise.allSettled([realtimeHub?.close(), emailQueue.close()]);
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await Promise.allSettled([
    disconnectRedis(redisSubClient),
    disconnectRedis(redisClient),
    disconnectMongo(),
  ]);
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
