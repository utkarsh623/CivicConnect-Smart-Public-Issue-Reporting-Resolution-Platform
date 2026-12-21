import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { AppError, notFound } from './lib/errors.js';
import { logger as defaultLogger } from './lib/logger.js';
import { pingMongo } from './lib/mongo.js';
import { createErrorMiddleware } from './middleware/error.middleware.js';
import { createHttpLoggerMiddleware } from './middleware/httpLogger.middleware.js';
import { requestIdMiddleware } from './middleware/requestId.middleware.js';
import { createApiSystemRouter, createSystemProbeRouter } from './modules/system/system.routes.js';
import type { ReadinessCheckers } from './modules/system/system.service.js';

export interface CreateAppOptions {
  nodeEnv?: string | undefined;
  corsOrigins?: string[] | undefined;
  trustProxy?: number | undefined;
  readinessCheckers?: Partial<ReadinessCheckers> | undefined;
  logger?: Logger | undefined;
  enableHttpLogs?: boolean | undefined;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const corsOrigins = options.corsOrigins ?? ['http://localhost:5173'];
  const readinessCheckers: ReadinessCheckers = {
    checkMongo: options.readinessCheckers?.checkMongo ?? pingMongo,
    checkRedis: options.readinessCheckers?.checkRedis ?? (() => Promise.resolve('down')),
  };

  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy && options.trustProxy > 0) {
    app.set('trust proxy', options.trustProxy);
  }

  app.use(requestIdMiddleware);
  if (options.enableHttpLogs !== false) {
    app.use(createHttpLoggerMiddleware(options.logger ?? defaultLogger));
  }

  app.use(helmet());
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

  app.use('/', createSystemProbeRouter({ readinessCheckers, environment: nodeEnv }));
  app.use('/api/v1', createApiSystemRouter({ readinessCheckers, environment: nodeEnv }));

  app.use((_req, _res, next) => {
    next(notFound());
  });

  app.use(createErrorMiddleware(nodeEnv));

  return app;
}
