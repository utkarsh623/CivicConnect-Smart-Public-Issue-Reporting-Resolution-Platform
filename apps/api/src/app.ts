import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { defaultPrivacyVersion } from './config/env.js';
import type { CookieConfig } from './lib/cookies.js';
import { AppError, notFound } from './lib/errors.js';
import { logger as defaultLogger } from './lib/logger.js';
import { MemoryMailer, type Mailer } from './lib/mailer.js';
import { createMetricsBundle, type MetricsBundle } from './lib/metrics.js';
import { pingMongo } from './lib/mongo.js';
import { createWebRouter } from './lib/web.js';
import { createOptionalAuth, createRequireAuth } from './middleware/auth.middleware.js';
import { createCaptchaMiddleware, type CaptchaConfig } from './middleware/captcha.middleware.js';
import { createCsrfMiddleware } from './middleware/csrf.middleware.js';
import { createErrorMiddleware } from './middleware/error.middleware.js';
import { createHttpLoggerMiddleware } from './middleware/httpLogger.middleware.js';
import {
  createAuthRateLimiters,
  createIssueRateLimiters,
} from './middleware/rateLimit.middleware.js';
import { requestIdMiddleware } from './middleware/requestId.middleware.js';
import { sanitizeInputMiddleware } from './middleware/sanitize.middleware.js';
import { createAdminAndRoleRoutes } from './modules/admin/admin.routes.js';
import {
  createAdminAnalyticsRouter,
  createAdminConfigRouter,
  createPublicAnalyticsRouter,
} from './modules/analytics/analytics.routes.js';
import { createAdminApiKeysRouter } from './modules/apiKeys/apiKey.routes.js';
import { createOptionalApiKeyMiddleware } from './modules/apiKeys/apiKey.service.js';
import {
  createAuthoritiesAdminRouter,
  createAuthoritiesPublicRouter,
} from './modules/authorities/authority.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService, type AuthRuntimeConfig } from './modules/auth/auth.service.js';
import { createGeoAdminRouter, createGeoPublicRouter } from './modules/geo/geo.routes.js';
import { createOpen311Router } from './modules/interop/open311.routes.js';
import { OPENAPI_SPEC } from './modules/interop/openapi.js';
import { createIssuesRouter } from './modules/issues/issue.routes.js';
import {
  createAbuseReportsRouter,
  createModerationRouter,
} from './modules/moderation/moderation.routes.js';
import { createNotificationsRouter } from './modules/notifications/notification.routes.js';
import {
  createNotificationDispatcher,
  type NotificationDispatcher,
} from './modules/notifications/notification.service.js';
import { createApiSystemRouter, createSystemProbeRouter } from './modules/system/system.routes.js';
import type { ReadinessCheckers } from './modules/system/system.service.js';
import {
  createMemoryStorageAdapter,
  type ObjectStorageAdapter,
} from './modules/uploads/storage.adapter.js';
import { createUploadRouter } from './modules/uploads/upload.routes.js';
import { createMeRouter } from './modules/users/me.routes.js';

export interface CreateAppOptions {
  nodeEnv?: string | undefined;
  webDist?: string | undefined;
  corsOrigins?: string[] | undefined;
  trustProxy?: number | undefined;
  readinessCheckers?: Partial<ReadinessCheckers> | undefined;
  logger?: Logger | undefined;
  enableHttpLogs?: boolean | undefined;
  authConfig?: Partial<AuthRuntimeConfig> | undefined;
  mailer?: Mailer | undefined;
  storage?: ObjectStorageAdapter | undefined;
  notifier?: NotificationDispatcher | undefined;
  redisClient?: Redis | null | undefined;
  captchaConfig?: CaptchaConfig | undefined;
  securityContactEmail?: string | undefined;
  uploadEndpoint?: string | undefined;
  metricsAuthToken?: string | undefined;
  metrics?: MetricsBundle | undefined;
  rateLimitConfig?:
    | {
        authMax?: number | undefined;
        recoveryMax?: number | undefined;
        issueCreateMax?: number | undefined;
        uploadMax?: number | undefined;
        windowMs?: number | undefined;
      }
    | undefined;
}

function resolveAuthConfig(
  nodeEnv: string,
  overrides?: Partial<AuthRuntimeConfig>,
): AuthRuntimeConfig {
  const isTest = nodeEnv === 'test';
  const jwtAccessSecret =
    overrides?.jwtAccessSecret ??
    (isTest ? 'test-access-secret-minimum-32-characters!!' : undefined);
  const jwtRefreshSecret =
    overrides?.jwtRefreshSecret ??
    (isTest ? 'test-refresh-secret-minimum-32-characters!' : undefined);
  const csrfSecret =
    overrides?.csrfSecret ?? (isTest ? 'test-csrf-secret-minimum-32-characters!!!' : undefined);

  if (!jwtAccessSecret || !jwtRefreshSecret || !csrfSecret) {
    throw new Error('Auth secrets must be explicitly configured outside test environment');
  }

  return {
    jwtAccessSecret,
    jwtRefreshSecret,
    csrfSecret,
    jwtAccessTtl: overrides?.jwtAccessTtl ?? '15m',
    refreshDays: overrides?.refreshDays ?? 30,
    appOrigin: overrides?.appOrigin ?? 'http://localhost:5173',
    termsVersion: overrides?.termsVersion ?? '2026-12',
    privacyVersion: overrides?.privacyVersion ?? defaultPrivacyVersion,
    cookieSecure: overrides?.cookieSecure ?? nodeEnv === 'production',
    cookieDomain: overrides?.cookieDomain,
  };
}

export function createApp(options: CreateAppOptions = {}): Express {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const corsOrigins = options.corsOrigins ?? ['http://localhost:5173'];
  const readinessCheckers: ReadinessCheckers = {
    checkMongo: options.readinessCheckers?.checkMongo ?? pingMongo,
    checkRedis: options.readinessCheckers?.checkRedis ?? (() => Promise.resolve('down')),
  };

  const authConfig = resolveAuthConfig(nodeEnv, options.authConfig);
  const cookieConfig: CookieConfig = {
    secure: authConfig.cookieSecure,
    domain: authConfig.cookieDomain,
    accessMaxAgeMs: 15 * 60 * 1000,
    refreshMaxAgeMs: authConfig.refreshDays * 24 * 60 * 60 * 1000,
  };
  const mailer = options.mailer ?? new MemoryMailer();
  const storage = options.storage ?? createMemoryStorageAdapter(authConfig.csrfSecret);
  const notifier =
    options.notifier ?? createNotificationDispatcher({ appOrigin: authConfig.appOrigin });
  const authService = createAuthService({ config: authConfig, mailer });
  const requireAuth = createRequireAuth(authConfig.jwtAccessSecret);
  const optionalAuth = createOptionalAuth(authConfig.jwtAccessSecret);
  const captchaMiddleware = createCaptchaMiddleware(options.captchaConfig ?? { provider: 'none' });
  const securityContactEmail = options.securityContactEmail;
  const securityContactExpiresAt = new Date(Date.now() + 180 * 86_400_000).toISOString();
  const metrics =
    options.metrics ??
    createMetricsBundle({
      metricsAuthToken: options.metricsAuthToken,
      collectDefaults: nodeEnv !== 'test',
    });
  const rateLimiters = createAuthRateLimiters({
    redisClient: options.redisClient,
    authMax: options.rateLimitConfig?.authMax ?? (nodeEnv === 'test' ? 100 : 30),
    recoveryMax: options.rateLimitConfig?.recoveryMax ?? (nodeEnv === 'test' ? 100 : 10),
    windowMs: options.rateLimitConfig?.windowMs,
  });
  const issueRateLimiters = createIssueRateLimiters({
    redisClient: options.redisClient,
    issueCreateMax: options.rateLimitConfig?.issueCreateMax ?? (nodeEnv === 'test' ? 100 : 20),
    uploadMax: options.rateLimitConfig?.uploadMax ?? (nodeEnv === 'test' ? 200 : 60),
    windowMs: options.rateLimitConfig?.windowMs,
  });

  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy && options.trustProxy > 0) {
    app.set('trust proxy', options.trustProxy);
  }

  app.use(requestIdMiddleware);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: nodeEnv === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      contentSecurityPolicy: {
        directives: {
          // WebKit upgrades loopback HTTP assets to HTTPS in the disposable test server.
          ...(nodeEnv === 'test' ? { upgradeInsecureRequests: null } : {}),
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://challenges.cloudflare.com'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: [
            "'self'",
            'ws:',
            'wss:',
            'https://tiles.openfreemap.org',
            'https://challenges.cloudflare.com',
            ...(options.uploadEndpoint ? [new URL(options.uploadEndpoint).origin] : []),
            ...corsOrigins,
          ],
          workerSrc: ["'self'", 'blob:'],
          frameSrc: ['https://challenges.cloudflare.com'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  // Serve the optional SPA before API logging so email-link tokens stay out of request logs.
  if (options.webDist) {
    app.use(createWebRouter(options.webDist));
  }
  app.use(metrics.httpMetricsMiddleware);
  if (options.enableHttpLogs !== false) {
    app.use(createHttpLoggerMiddleware(options.logger ?? defaultLogger));
  }
  app.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        if (!origin || corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(
          new AppError({
            statusCode: 403,
            code: 'CORS_FORBIDDEN',
            message: 'Origin not allowed by CORS policy',
          }),
        );
      },
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use(sanitizeInputMiddleware);

  app.get('/.well-known/security.txt', (_req, res) => {
    if (!securityContactEmail || securityContactEmail === 'security@civicconnect.example.in') {
      res.status(404).type('text/plain').send('Security contact has not been configured.\n');
      return;
    }
    res
      .type('text/plain; charset=utf-8')
      .send(
        [
          `Contact: mailto:${securityContactEmail}`,
          `Expires: ${securityContactExpiresAt}`,
          'Preferred-Languages: en, hi',
        ].join('\n') + '\n',
      );
  });

  app.get('/metrics', metrics.metricsHandler);
  app.use('/', createSystemProbeRouter({ readinessCheckers, environment: nodeEnv }));

  const apiV1 = express.Router();
  apiV1.use(createApiSystemRouter({ readinessCheckers, environment: nodeEnv }));
  apiV1.use(createCsrfMiddleware(authConfig.csrfSecret));
  apiV1.use(
    '/auth',
    createAuthRouter({
      authService,
      cookieConfig,
      requireAuth,
      rateLimiters,
      captchaMiddleware,
    }),
  );
  apiV1.use('/me', createMeRouter({ requireAuth, cookieConfig }));
  apiV1.use('/geo', createGeoPublicRouter());
  apiV1.use('/authorities', createAuthoritiesPublicRouter());
  apiV1.use(
    '/uploads',
    createUploadRouter({
      requireAuth,
      storage,
      signingSecret: authConfig.csrfSecret,
      uploadLimiter: issueRateLimiters.upload,
      metrics,
    }),
  );
  apiV1.use(
    '/issues',
    createIssuesRouter({
      requireAuth,
      optionalAuth,
      issueCreateLimiter: issueRateLimiters.issueCreate,
      upvoteLimiter: issueRateLimiters.upvote,
      captchaMiddleware,
      notifier,
      metrics,
    }),
  );
  apiV1.use('/reports', createAbuseReportsRouter({ requireAuth }));
  apiV1.use('/moderation', createModerationRouter({ requireAuth }));
  apiV1.use('/analytics', createPublicAnalyticsRouter({ redisClient: options.redisClient }));
  apiV1.use('/admin/analytics', createAdminAnalyticsRouter({ requireAuth }));
  apiV1.use('/admin/config', createAdminConfigRouter({ requireAuth }));
  apiV1.get('/openapi.json', (_req, res) => {
    res.status(200).json(OPENAPI_SPEC);
  });
  apiV1.use('/open311/v2', createOptionalApiKeyMiddleware('open311:read'), createOpen311Router());
  apiV1.use('/admin/api-keys', createAdminApiKeysRouter({ requireAuth }));
  apiV1.use('/notifications', createNotificationsRouter({ requireAuth }));
  apiV1.use('/admin/geo', createGeoAdminRouter({ requireAuth }));
  apiV1.use('/admin/authorities', createAuthoritiesAdminRouter({ requireAuth }));
  apiV1.use('/', createAdminAndRoleRoutes({ requireAuth }));

  app.use('/api/v1', apiV1);

  app.use((_req, _res, next) => {
    next(notFound());
  });

  app.use(createErrorMiddleware(nodeEnv));

  return app;
}
