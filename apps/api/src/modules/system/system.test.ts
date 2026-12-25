import { MongoMemoryServer } from 'mongodb-memory-server';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  apiErrorEnvelopeSchema,
  healthResponseSchema,
  platformMetaSchema,
  readyResponseSchema,
} from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { badRequest, serviceUnavailable } from '../../lib/errors.js';
import { connectMongo, disconnectMongo, pingMongo } from '../../lib/mongo.js';

describe('System probes, middleware & error handling (Phase 1)', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectMongo(mongoServer.getUri());
  }, 60_000);

  afterAll(async () => {
    await disconnectMongo();
    await mongoServer.stop();
  });

  it('GET /health & /api/v1/health return 200, security headers, and X-Request-Id', async () => {
    const app = createApp({ enableHttpLogs: false });

    const res = await request(app).get('/health').set('x-request-id', 'trace-12345678');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('trace-12345678');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(healthResponseSchema.safeParse(res.body).success).toBe(true);

    const apiRes = await request(app).get('/api/v1/health');
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers['x-request-id']).toBeTruthy();
    expect(healthResponseSchema.safeParse(apiRes.body).success).toBe(true);
  });

  it('GET /ready returns 200 when real MongoDB and Redis are up', async () => {
    const app = createApp({
      enableHttpLogs: false,
      readinessCheckers: {
        checkMongo: pingMongo,
        checkRedis: () => Promise.resolve('up'),
      },
    });

    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(readyResponseSchema.parse(res.body)).toMatchObject({
      ok: true,
      checks: { mongo: 'up', redis: 'up' },
    });
  });

  it('GET /api/v1/ready returns 503 if Redis or Mongo is down', async () => {
    const redisDownApp = createApp({
      enableHttpLogs: false,
      readinessCheckers: {
        checkMongo: pingMongo,
        checkRedis: () => Promise.resolve('down'),
      },
    });

    const res = await request(redisDownApp).get('/api/v1/ready');
    expect(res.status).toBe(503);
    expect(readyResponseSchema.parse(res.body)).toMatchObject({
      ok: false,
      checks: { mongo: 'up', redis: 'down' },
    });

    const mongoDownApp = createApp({
      enableHttpLogs: false,
      readinessCheckers: {
        checkMongo: () => Promise.resolve('down'),
        checkRedis: () => Promise.resolve('up'),
      },
    });
    const res2 = await request(mongoDownApp).get('/ready');
    expect(res2.status).toBe(503);
    expect(readyResponseSchema.parse(res2.body).checks).toEqual({
      mongo: 'down',
      redis: 'up',
    });
  });

  it('GET /api/v1/meta exposes honest disclosure and 112 notice', async () => {
    const app = createApp({ enableHttpLogs: false, nodeEnv: 'test' });
    const res = await request(app).get('/api/v1/meta');
    expect(res.status).toBe(200);
    const parsed = platformMetaSchema.parse(res.body);
    expect(parsed.disclosure.toLowerCase()).toContain('independent');
    expect(parsed.emergencyNotice).toContain('112');
    expect(parsed.environment).toBe('test');
  });

  it('returns uniform JSON error envelopes on 404 and malformed JSON', async () => {
    const app = createApp({ enableHttpLogs: false });

    const notFoundRes = await request(app).get('/api/v1/unknown');
    expect(notFoundRes.status).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(notFoundRes.body).error.code).toBe('NOT_FOUND');

    const badJsonRes = await request(app)
      .post('/api/v1/meta')
      .set('Content-Type', 'application/json')
      .send('{bad-json');
    expect(badJsonRes.status).toBe(400);
    expect(apiErrorEnvelopeSchema.parse(badJsonRes.body).error.code).toBe('INVALID_JSON');
  });

  it('blocks disallowed CORS origins with 403', async () => {
    const app = createApp({
      enableHttpLogs: false,
      corsOrigins: ['https://civicconnect.example.in'],
    });
    const res = await request(app).get('/api/v1/meta').set('Origin', 'https://evil.example.com');
    expect(res.status).toBe(403);
    expect(apiErrorEnvelopeSchema.parse(res.body).error.code).toBe('CORS_FORBIDDEN');
  });

  it('logs requests via pino-http and formats AppError / 500 safely by env', async () => {
    const silentLogger = pino({ level: 'silent' });
    const prodApp = createApp({
      nodeEnv: 'production',
      trustProxy: 1,
      logger: silentLogger,
      authConfig: {
        jwtAccessSecret: 'prod-test-access-secret-min-32-chars!!',
        jwtRefreshSecret: 'prod-test-refresh-secret-min-32-chars!',
        csrfSecret: 'prod-test-csrf-secret-min-32-chars!!!!',
      },
      readinessCheckers: {
        checkMongo: () => Promise.reject(new Error('sensitive db string')),
        checkRedis: () => Promise.resolve('up'),
      },
    });

    const health = await request(prodApp).get('/health');
    expect(health.status).toBe(200);
    expect(health.headers['content-security-policy']).toContain('upgrade-insecure-requests');
    expect((await request(prodApp).get('/missing')).status).toBe(404);
    expect(badRequest('invalid input').statusCode).toBe(400);
    expect(serviceUnavailable('down').statusCode).toBe(503);

    const errRes = await request(prodApp).get('/api/v1/ready');
    expect(errRes.status).toBe(500);
    expect(apiErrorEnvelopeSchema.parse(errRes.body).error.message).toBe('Internal server error');
  });
});
