import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';
import { forbidden } from './errors.js';

export interface MetricsBundle {
  registry: Registry;
  httpRequestDurationSeconds: Histogram<'method' | 'route' | 'status_code'>;
  issuesCreatedTotal: Counter<'category' | 'routing_status'>;
  issueTransitionsTotal: Counter<'from' | 'to'>;
  uploadFailuresTotal: Counter<'reason'>;
  socketConnectionsGauge: Gauge;
  retentionDeletedTotal: Counter<'collection'>;
  httpMetricsMiddleware: RequestHandler;
  metricsHandler: RequestHandler;
}

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createMetricsBundle(
  options: {
    metricsAuthToken?: string | undefined;
    prefix?: string | undefined;
    collectDefaults?: boolean | undefined;
  } = {},
): MetricsBundle {
  const registry = new Registry();
  const prefix = options.prefix ?? 'civicconnect_';

  if (options.collectDefaults !== false) {
    collectDefaultMetrics({ register: registry, prefix });
  }

  const httpRequestDurationSeconds = new Histogram({
    name: `${prefix}http_request_duration_seconds`,
    help: 'HTTP request duration in seconds by method, route, and status code',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  const issuesCreatedTotal = new Counter({
    name: `${prefix}issues_created_total`,
    help: 'Total civic issues created',
    labelNames: ['category', 'routing_status'] as const,
    registers: [registry],
  });

  const issueTransitionsTotal = new Counter({
    name: `${prefix}issue_transitions_total`,
    help: 'Total issue lifecycle status transitions',
    labelNames: ['from', 'to'] as const,
    registers: [registry],
  });

  const uploadFailuresTotal = new Counter({
    name: `${prefix}upload_failures_total`,
    help: 'Total rejected or failed upload verification attempts',
    labelNames: ['reason'] as const,
    registers: [registry],
  });

  const socketConnectionsGauge = new Gauge({
    name: `${prefix}socket_connections_active`,
    help: 'Number of active authenticated Socket.IO connections',
    registers: [registry],
  });

  const retentionDeletedTotal = new Counter({
    name: `${prefix}retention_deleted_total`,
    help: 'Documents deleted by scheduled data retention jobs',
    labelNames: ['collection'] as const,
    registers: [registry],
  });

  const httpMetricsMiddleware: RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const endTimer = httpRequestDurationSeconds.startTimer();
    res.on('finish', () => {
      const routePath =
        req.route && typeof (req.route as { path?: unknown }).path === 'string'
          ? `${req.baseUrl}${(req.route as { path: string }).path}`
          : req.path.replace(/[0-9a-f]{24}/gi, ':id').replace(/CC-\d{4}-\d+/gi, ':publicId');
      endTimer({
        method: req.method,
        route: routePath,
        status_code: String(res.statusCode),
      });
    });
    next();
  };

  const metricsHandler: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (options.metricsAuthToken) {
      const authHeader = req.header('authorization') ?? '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const headerToken = req.header('x-metrics-token')?.trim() ?? '';
      const provided = bearer || headerToken;
      if (!provided || !safeTokenEquals(provided, options.metricsAuthToken)) {
        next(forbidden('Valid metrics token required'));
        return;
      }
    }

    void registry
      .metrics()
      .then((body) => {
        res.setHeader('Content-Type', registry.contentType);
        res.status(200).send(body);
      })
      .catch(next);
  };

  return {
    registry,
    httpRequestDurationSeconds,
    issuesCreatedTotal,
    issueTransitionsTotal,
    uploadFailuresTotal,
    socketConnectionsGauge,
    retentionDeletedTotal,
    httpMetricsMiddleware,
    metricsHandler,
  };
}
