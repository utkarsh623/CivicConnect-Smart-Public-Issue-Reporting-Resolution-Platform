import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreateApiKeyResponse, PublicApiKey, Role } from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { AuditLogModel } from '../audit/auditLog.model.js';
import { UserModel } from '../users/user.model.js';
import { ApiKeyModel } from './apiKey.model.js';
import { clearApiKeyQuotaBuckets } from './apiKey.service.js';

function extractCookie(setCookie: string[] | undefined, name: string): string {
  const match = setCookie?.find((item) => item.startsWith(`${name}=`));
  return match ? (match.slice(name.length + 1).split(';')[0] ?? '') : '';
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  opts: { name: string; email: string; role: Role },
) {
  const passwordHash = await hashPassword('StrongPass!2026');
  await UserModel.create({
    name: opts.name,
    email: opts.email,
    passwordHash,
    role: opts.role,
    isEmailVerified: true,
    isActive: true,
    consent: { termsVersion: '2026-12', privacyVersion: '2026-12', at: new Date() },
  });

  const csrfRes = await request(app).get('/api/v1/auth/csrf');
  const initCsrf = extractCookie(csrfRes.headers['set-cookie'] as string[] | undefined, 'cc_csrf');
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .set('Cookie', `cc_csrf=${initCsrf}`)
    .set('X-CSRF-Token', initCsrf)
    .send({ email: opts.email, password: 'StrongPass!2026' });
  const setCookie = loginRes.headers['set-cookie'] as string[] | undefined;
  const access = extractCookie(setCookie, 'cc_access');
  const csrf = extractCookie(setCookie, 'cc_csrf') || initCsrf;

  return { cookieHeader: `cc_access=${access}; cc_csrf=${csrf}`, csrf };
}

describe('Phase 12b Public Read-Only API Keys & Per-Key Quotas', () => {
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
    clearApiKeyQuotaBuckets();
    await Promise.all([
      ApiKeyModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
  });

  it('stores only SHA-256 hash, enforces SUPER_ADMIN RBAC, scopes, per-key rate limits, and revocation', async () => {
    const app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });
    const [citizen, superAdmin] = await Promise.all([
      loginAs(app, { name: 'Cit', email: 'cit-key@example.in', role: 'CITIZEN' }),
      loginAs(app, { name: 'Admin', email: 'sa-key@example.in', role: 'SUPER_ADMIN' }),
    ]);

    // Citizen denied
    const denied = await request(app)
      .post('/api/v1/admin/api-keys')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ name: 'Unauthorized Key' });
    expect(denied.status).toBe(403);

    // SUPER_ADMIN creates key with rateLimitPerMin=5
    const createRes = await request(app)
      .post('/api/v1/admin/api-keys')
      .set('Cookie', superAdmin.cookieHeader)
      .set('X-CSRF-Token', superAdmin.csrf)
      .send({ name: 'Civic Research Portal', scopes: ['open311:read'], rateLimitPerMin: 5 });
    expect(createRes.status).toBe(201);
    const created = createRes.body as CreateApiKeyResponse;
    expect(created.rawKey.startsWith('cc_pk_')).toBe(true);

    // Raw key is NEVER persisted or returned on list
    const stored = await ApiKeyModel.findById(created.apiKey.id).select('+keyHash').lean().exec();
    expect(stored?.keyHash).not.toBe(created.rawKey);
    expect(stored?.keyHash).toHaveLength(64);

    const listRes = await request(app)
      .get('/api/v1/admin/api-keys')
      .set('Cookie', superAdmin.cookieHeader);
    expect(listRes.status).toBe(200);
    const listed = (listRes.body as { items: PublicApiKey[] }).items;
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(created.rawKey);

    // Anonymous Open311 access still works
    expect((await request(app).get('/api/v1/open311/v2/services.json')).status).toBe(200);

    // Invalid key rejected
    expect(
      (
        await request(app)
          .get('/api/v1/open311/v2/services.json')
          .set('X-API-Key', 'cc_pk_not-valid')
      ).status,
    ).toBe(401);

    // Valid key works for 5 requests, then 6th triggers 429 API_KEY_RATE_LIMITED
    for (let i = 0; i < 5; i++) {
      const ok = await request(app)
        .get('/api/v1/open311/v2/services.json')
        .set('X-API-Key', created.rawKey);
      expect(ok.status).toBe(200);
    }
    const throttled = await request(app)
      .get('/api/v1/open311/v2/services.json')
      .set('X-API-Key', created.rawKey);
    expect(throttled.status).toBe(429);

    // Scope mismatch rejected (403)
    const scopedRes = await request(app)
      .post('/api/v1/admin/api-keys')
      .set('Cookie', superAdmin.cookieHeader)
      .set('X-CSRF-Token', superAdmin.csrf)
      .send({ name: 'Analytics Only Key', scopes: ['analytics:read'], rateLimitPerMin: 5 });
    const analyticsKey = (scopedRes.body as CreateApiKeyResponse).rawKey;
    expect(
      (await request(app).get('/api/v1/open311/v2/services.json').set('X-API-Key', analyticsKey))
        .status,
    ).toBe(403);

    // Revoking key invalidates further use & writes audit log
    const revRes = await request(app)
      .delete(`/api/v1/admin/api-keys/${created.apiKey.id}`)
      .set('Cookie', superAdmin.cookieHeader)
      .set('X-CSRF-Token', superAdmin.csrf);
    expect(revRes.status).toBe(200);
    clearApiKeyQuotaBuckets();
    expect(
      (await request(app).get('/api/v1/open311/v2/services.json').set('X-API-Key', created.rawKey))
        .status,
    ).toBe(401);

    expect(await AuditLogModel.countDocuments({ action: 'API_KEY_CREATED' })).toBe(2);
    expect(await AuditLogModel.countDocuments({ action: 'API_KEY_REVOKED' })).toBe(1);
  });
});
