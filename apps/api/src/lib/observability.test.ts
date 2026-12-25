import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import nodemailer from 'nodemailer';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { runDataRetentionOnce } from '../jobs/retention.job.js';
import { createErrorMiddleware } from '../middleware/error.middleware.js';
import { ActionTokenModel } from '../modules/auth/actionToken.model.js';
import { RefreshTokenModel } from '../modules/auth/refreshToken.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { createSmtpMailer } from './mailer.js';
import { createMetricsBundle } from './metrics.js';
import { connectMongo, disconnectMongo } from './mongo.js';
import * as sentry from './sentry.js';
import { initApiSentry, scrubApiSentryEvent } from './sentry.js';

describe('Phase 10 Observability — Prometheus /metrics, Sentry Init & Data Retention Job', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectMongo(mongoServer.getUri());
  }, 60_000);

  afterAll(async () => {
    await disconnectMongo();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      RefreshTokenModel.deleteMany({}),
      ActionTokenModel.deleteMany({}),
      NotificationModel.deleteMany({}),
    ]);
  });

  it('protects /metrics with METRICS_AUTH_TOKEN and exposes normalized RED histogram metrics', async () => {
    const metrics = createMetricsBundle({
      metricsAuthToken: 'secret-prom-token-123',
      collectDefaults: false,
    });
    const app = createApp({ enableHttpLogs: false, metrics });

    // Generate traffic with dynamic ID to verify cardinality normalization
    await request(app).get('/api/v1/health');
    await request(app).get('/api/v1/issues/CC-2026-000123');
    metrics.issuesCreatedTotal.inc({
      category: 'ROADS_POTHOLES',
      routing_status: 'AUTHORITY_ACTIVE',
    });
    metrics.issueTransitionsTotal.inc({ from: 'SUBMITTED', to: 'UNDER_REVIEW' });
    metrics.uploadFailuresTotal.inc({ reason: 'bad_magic_bytes' });
    metrics.socketConnectionsGauge.set(4);
    metrics.retentionDeletedTotal.inc({ collection: 'notifications' }, 2);

    const unauth = await request(app).get('/metrics');
    expect(unauth.status).toBe(403);

    const wrongToken = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer wrong-token');
    expect(wrongToken.status).toBe(403);

    const okRes = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer secret-prom-token-123');
    expect(okRes.status).toBe(200);
    expect(okRes.headers['content-type']).toContain('text/plain');
    expect(okRes.text).toContain('civicconnect_http_request_duration_seconds');
    expect(okRes.text).toContain('civicconnect_issues_created_total');
    expect(okRes.text).toContain('civicconnect_socket_connections_active 4');
    expect(okRes.text).not.toContain('CC-2026-000123');

    // Also supports X-Metrics-Token header
    const headerOk = await request(app)
      .get('/metrics')
      .set('X-Metrics-Token', 'secret-prom-token-123');
    expect(headerOk.status).toBe(200);

    // Default Node metrics & ObjectId cardinality normalization
    const defaultMetrics = createMetricsBundle({ collectDefaults: true });
    const openApp = createApp({ enableHttpLogs: false, metrics: defaultMetrics });
    await request(openApp).get('/api/v1/issues/507f1f77bcf86cd799439011');
    const openRes = await request(openApp).get('/metrics');
    expect(openRes.status).toBe(200);
    expect(openRes.text).toContain('civicconnect_process_resident_memory_bytes');
    expect(openRes.text).not.toContain('507f1f77bcf86cd799439011');
  });

  it('keeps Sentry opt-in when DSN is absent and scrubs PII fields in beforeSend', () => {
    expect(initApiSentry({ dsn: undefined, environment: 'test' })).toBe(false);
    expect(initApiSentry({ dsn: '', environment: 'test' })).toBe(false);

    const scrubbed = scrubApiSentryEvent({
      spans: [
        {
          span_id: '1234567890123456',
          trace_id: '1'.repeat(32),
          start_timestamp: 1,
          status: 'ok',
          description: 'private',
          data: { body: 'private' },
        },
      ],
      request: {
        data: { password: 'private' },
        query_string: 'token=private',
        url: '/reset?token=private',
        cookies: { cc_access: 'secret' },
        headers: {
          Authorization: 'Bearer private',
          'X-Captcha-Token': 'private',
          authorization: 'Bearer secret',
          cookie: 'cc_access=secret',
          'x-csrf-token': 'csrf',
          'x-request-id': 'req-1',
        },
      },
      user: { id: 'u1', email: 'secret@example.in', ip_address: '1.2.3.4' },
    });
    expect(scrubbed.request?.cookies).toBeUndefined();
    expect(JSON.stringify(scrubbed)).not.toContain('private');
    expect(scrubbed.request.url).toBe('/reset');
    expect(scrubbed.request?.headers?.authorization).toBeUndefined();
    expect(scrubbed.request?.headers?.cookie).toBeUndefined();
    expect(scrubbed.request?.headers?.['x-csrf-token']).toBeUndefined();
    expect(scrubbed.request?.headers?.['x-request-id']).toBe('req-1');
    expect(scrubbed.user?.email).toBeUndefined();
    expect(scrubbed.user?.ip_address).toBeUndefined();
    expect(scrubbed.user?.id).toBe('u1');
  });

  it('purges expired tokens and >90d read notifications while keeping active/unread rows', async () => {
    const now = new Date('2026-12-21T00:00:00Z');
    const old = new Date(now.getTime() - 120 * 86_400_000);
    const future = new Date(now.getTime() + 7 * 86_400_000);
    const uid = new mongoose.Types.ObjectId();

    await RefreshTokenModel.insertMany([
      {
        userId: uid,
        tokenHash: 'exp-hash',
        family: 'f1',
        userAgentHash: 'ua',
        ipHash: 'ip',
        expiresAt: old,
      },
      {
        userId: uid,
        tokenHash: 'live-hash',
        family: 'f2',
        userAgentHash: 'ua',
        ipHash: 'ip',
        expiresAt: future,
      },
    ]);

    await ActionTokenModel.insertMany([
      { userId: uid, type: 'VERIFY_EMAIL', tokenHash: 'a-exp', expiresAt: old },
      { userId: uid, type: 'VERIFY_EMAIL', tokenHash: 'a-live', expiresAt: future },
    ]);

    await NotificationModel.insertMany([
      {
        userId: uid,
        type: 'issue.resolved',
        title: 'Old read',
        body: 'Pruned',
        readAt: old,
        createdAt: old,
      },
      {
        userId: uid,
        type: 'issue.resolved',
        title: 'Old unread',
        body: 'Retained',
        readAt: null,
        createdAt: old,
      },
    ]);

    const result = await runDataRetentionOnce({ now, notificationRetentionDays: 90 });
    expect(result).toEqual({
      refreshTokensDeleted: 1,
      actionTokensDeleted: 1,
      notificationsDeleted: 1,
    });
    expect(await RefreshTokenModel.countDocuments()).toBe(1);
    expect(await ActionTokenModel.countDocuments()).toBe(1);
    expect(await NotificationModel.countDocuments()).toBe(1);
  });

  it('rethrows SMTP failures for queue retries and wires auth/TLS options', async () => {
    const smtpErr = new Error('SMTP connection refused');
    const sendMailMock = vi.fn().mockRejectedValue(smtpErr);
    const transportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail: sendMailMock } as unknown as ReturnType<
        typeof nodemailer.createTransport
      >);

    try {
      const mailer = createSmtpMailer({
        host: 'smtp.example.in',
        port: 465,
        from: 'CivicConnect <no-reply@example.in>',
        user: 'apikey',
        pass: 'secret-smtp-pass',
      });

      expect(transportSpy).toHaveBeenCalledWith({
        host: 'smtp.example.in',
        port: 465,
        secure: true,
        auth: { user: 'apikey', pass: 'secret-smtp-pass' },
      });

      createSmtpMailer({ host: 'smtp.example.in', port: 2525, from: 'no-reply@example.in' });
      expect(transportSpy).toHaveBeenLastCalledWith({
        host: 'smtp.example.in',
        port: 2525,
        secure: false,
        requireTLS: true,
      });

      await expect(
        mailer.sendMail({
          to: 'citizen@example.in',
          subject: 'Test',
          text: 'Hello',
        }),
      ).rejects.toThrow('SMTP connection refused');
    } finally {
      transportSpy.mockRestore();
    }
  });

  it('maps PORT to API_PORT when API_PORT is unset and captures unhandled 500 errors in Sentry', async () => {
    const baseEnv = {
      MONGO_URI: 'mongodb://127.0.0.1:27017/civicconnect',
      REDIS_URL: 'redis://127.0.0.1:6379',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      CSRF_SECRET: 'c'.repeat(32),
    };

    expect(loadEnv({ ...baseEnv, PORT: '10000' }).API_PORT).toBe(10000);
    expect(loadEnv({ ...baseEnv, PORT: '10000', API_PORT: '4000' }).API_PORT).toBe(4000);

    const captureSpy = vi.spyOn(sentry, 'captureApiException').mockImplementation(() => undefined);
    try {
      const errorApp = express();
      errorApp.get('/boom', () => {
        throw new Error('Unexpected database timeout');
      });
      errorApp.use(createErrorMiddleware('production'));

      const res = await request(errorApp).get('/boom');
      expect(res.status).toBe(500);
      expect((res.body as { error: { message: string } }).error.message).toBe(
        'Internal server error',
      );
      expect(captureSpy).toHaveBeenCalledTimes(1);
    } finally {
      captureSpy.mockRestore();
    }
  });

  it('increments uploadFailuresTotal when /uploads/direct rejects a bad signature', async () => {
    const metrics = createMetricsBundle({ collectDefaults: false });
    const app = createApp({ enableHttpLogs: false, metrics });

    const badUpload = await request(app)
      .put('/api/v1/uploads/direct')
      .query({ key: 'issues/2026/u1/test.jpg', ct: 'image/jpeg', exp: '9999999999', sig: 'bad' })
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('not-an-image'));
    expect(badUpload.status).toBe(403);

    const metricsRes = await request(app).get('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain(
      'civicconnect_upload_failures_total{reason="bad_signature"} 1',
    );
  });
});
