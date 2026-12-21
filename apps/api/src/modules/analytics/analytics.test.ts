import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SCORING_CONFIG,
  type AnalyticsOverviewResponse,
  type HotspotsResponse,
  type PublicSummaryResponse,
  type Role,
} from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuditLogModel } from '../audit/auditLog.model.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { clearScoringConfigCache } from '../config/scoringConfig.service.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { IssueModel } from '../issues/issue.model.js';
import { UserModel } from '../users/user.model.js';
import { buildHotspotsPipeline, clearAnalyticsCache, escapeCsvCell } from './analytics.service.js';

function extractCookie(setCookie: string[] | undefined, name: string): string {
  const match = setCookie?.find((item) => item.startsWith(`${name}=`));
  return match ? (match.slice(name.length + 1).split(';')[0] ?? '') : '';
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  opts: {
    name: string;
    email: string;
    role: Role;
    authorityId?: string | null;
    state?: string | null;
  },
) {
  const passwordHash = await hashPassword('StrongPass!2026');
  const user = await UserModel.create({
    name: opts.name,
    email: opts.email,
    passwordHash,
    role: opts.role,
    authorityId: opts.authorityId ?? null,
    state: opts.state ?? null,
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

  return {
    id: user._id.toString(),
    cookieHeader: `cc_access=${access}; cc_csrf=${csrf}`,
    csrf,
  };
}

describe('Phase 8 Analytics, Hotspots Cache, CSV Safety, Scoring Config & explain()', () => {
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
    clearAnalyticsCache();
    clearScoringConfigCache();
    await Promise.all([
      IssueModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  });

  it('neutralizes CSV spreadsheet formula injection characters cleanly', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe('"\'=SUM(A1:A2)"');
    expect(escapeCsvCell("+cmd|' /C calc'!A0")).toContain("'+cmd");
    expect(escapeCsvCell('@alert')).toBe('"\'@alert"');
    expect(escapeCsvCell('Simple, "quoted" text')).toBe('"Simple, ""quoted"" text"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('serves cached hotspots/summary, enforces scoped analytics RBAC, exports safe CSV, audits config, and uses indexes in explain()', async () => {
    const blrAuth = await AuthorityModel.findOne({ name: 'Bengaluru Civic Demo Authority' }).exec();
    const app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });

    const [citizen, mgr, stateAdmin, superAdmin] = await Promise.all([
      loginAs(app, { name: 'Citizen', email: 'cit-an@example.in', role: 'CITIZEN' }),
      loginAs(app, {
        name: 'Mgr',
        email: 'mgr-an@example.in',
        role: 'DEPARTMENT_MANAGER',
        authorityId: blrAuth!._id.toString(),
      }),
      loginAs(app, {
        name: 'StateAdm',
        email: 'sa-an@example.in',
        role: 'STATE_ADMIN',
        state: 'Maharashtra',
      }),
      loginAs(app, { name: 'SuperAdm', email: 'super-an@example.in', role: 'SUPER_ADMIN' }),
    ]);

    const now = new Date();
    const threeHoursAgo = new Date(now.getTime() - 3 * 3600_000);
    const docs = [
      // Hotspot cluster in Bengaluru (2 issues in same cell, 1 resolved, 1 formula payload)
      {
        publicId: 'CC-2026-008001',
        title: '=SUM(1+1) pothole test',
        description: 'Formula injection defense test payload.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        status: 'RESOLVED',
        slaState: 'ON_TRACK',
        priorityScore: 76,
        location: { type: 'Point', coordinates: [77.5946, 12.9716] },
        locationSource: 'MANUAL_PIN',
        address: { state: 'Karnataka', district: 'Bengaluru Urban', city: 'Bengaluru' },
        reportedBy: citizen.id,
        reporterFirstName: 'SecretCitizen',
        anonymousDisplay: true,
        routingStatus: 'AUTHORITY_ACTIVE',
        authorityId: blrAuth!._id,
        createdAt: threeHoursAgo,
        resolvedAt: now,
      },
      {
        publicId: 'CC-2026-008002',
        title: 'Water leakage near junction',
        description: 'Open valve overflowing road.',
        category: 'WATER_SUPPLY',
        severity: 'CRITICAL',
        status: 'IN_PROGRESS',
        slaState: 'OVERDUE',
        priorityScore: 92,
        location: { type: 'Point', coordinates: [77.5949, 12.9719] },
        locationSource: 'MANUAL_PIN',
        address: { state: 'Karnataka', district: 'Bengaluru Urban', city: 'Bengaluru' },
        reportedBy: citizen.id,
        reporterFirstName: 'SecretCitizen',
        anonymousDisplay: false,
        routingStatus: 'AUTHORITY_ACTIVE',
        authorityId: blrAuth!._id,
        createdAt: threeHoursAgo,
      },
      // Separate issue in Maharashtra (no authority active)
      {
        publicId: 'CC-2026-008003',
        title: 'Streetlight dark near station',
        description: 'Broken lamp post outside exit.',
        category: 'STREETLIGHTS',
        severity: 'MEDIUM',
        status: 'SUBMITTED',
        slaState: 'ON_TRACK',
        priorityScore: 55,
        location: { type: 'Point', coordinates: [72.8777, 19.076] },
        locationSource: 'MANUAL_PIN',
        address: { state: 'Maharashtra', district: 'Mumbai Suburban', city: 'Mumbai' },
        reportedBy: citizen.id,
        reporterFirstName: 'SecretCitizen',
        anonymousDisplay: false,
        routingStatus: 'AUTHORITY_NOT_ACTIVE',
        createdAt: now,
      },
    ];
    await IssueModel.insertMany(docs);

    // Public hotspots caching check
    const hs1 = await request(app).get('/api/v1/analytics/hotspots?days=30&limit=5');
    expect(hs1.status).toBe(200);
    const hs1Body = hs1.body as HotspotsResponse;
    expect(hs1Body.cached).toBe(false);
    expect(hs1Body.items[0]?.count).toBe(2);
    expect(hs1Body.items[0]?.city).toBe('Bengaluru');

    const hs2 = await request(app).get('/api/v1/analytics/hotspots?days=30&limit=5');
    expect((hs2.body as HotspotsResponse).cached).toBe(true);

    const sumRes = await request(app).get('/api/v1/analytics/summary');
    expect(sumRes.status).toBe(200);
    expect((sumRes.body as PublicSummaryResponse).totalPublicIssues).toBe(3);

    // RBAC denial for citizen
    const citDenied = await request(app)
      .get('/api/v1/admin/analytics/overview')
      .set('Cookie', citizen.cookieHeader);
    expect(citDenied.status).toBe(403);

    // DEPARTMENT_MANAGER scoped to own authority (2 Karnataka issues)
    const mgrRes = await request(app)
      .get('/api/v1/admin/analytics/overview?days=30')
      .set('Cookie', mgr.cookieHeader);
    expect(mgrRes.status).toBe(200);
    const mgrBody = mgrRes.body as AnalyticsOverviewResponse;
    expect(mgrBody.scope.level).toBe('AUTHORITY');
    expect(mgrBody.kpis.total).toBe(2);
    expect(mgrBody.kpis.slaOverdue).toBe(1);
    expect(mgrBody.kpis.avgTimeToResolveHours).toBe(3);

    // STATE_ADMIN scoped to Maharashtra (1 issue)
    const saRes = await request(app)
      .get('/api/v1/admin/analytics/overview?days=30')
      .set('Cookie', stateAdmin.cookieHeader);
    expect((saRes.body as AnalyticsOverviewResponse).kpis.total).toBe(1);

    // SUPER_ADMIN sees NATIONAL (3 issues)
    const superRes = await request(app)
      .get('/api/v1/admin/analytics/overview?days=30')
      .set('Cookie', superAdmin.cookieHeader);
    const superBody = superRes.body as AnalyticsOverviewResponse;
    expect(superBody.scope.level).toBe('NATIONAL');
    expect(superBody.kpis.total).toBe(3);
    expect(superBody.byAuthority[0]?.name).toBe('Bengaluru Civic Demo Authority');

    // Safe CSV export: neutralized formula + zero PII
    const csvRes = await request(app)
      .get('/api/v1/admin/analytics/export.csv?days=30')
      .set('Cookie', superAdmin.cookieHeader);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['x-content-type-options']).toBe('nosniff');
    expect(csvRes.text).toContain("'=SUM(1+1) pothole test");
    expect(csvRes.text).not.toContain('cit-an@example.in');
    expect(csvRes.text).not.toContain('SecretCitizen');

    // Scoring config RBAC & AuditLog
    const nonAdminCfg = await request(app)
      .patch('/api/v1/admin/config/scoring')
      .set('Cookie', mgr.cookieHeader)
      .set('X-CSRF-Token', mgr.csrf)
      .send(DEFAULT_SCORING_CONFIG);
    expect(nonAdminCfg.status).toBe(403);

    const badWeights = await request(app)
      .patch('/api/v1/admin/config/scoring')
      .set('Cookie', superAdmin.cookieHeader)
      .set('X-CSRF-Token', superAdmin.csrf)
      .send({
        ...DEFAULT_SCORING_CONFIG,
        weights: { severity: 0.9, impact: 0.3, affected: 0.2, time: 0.1 },
      });
    expect(badWeights.status).toBe(400);

    const okCfg = await request(app)
      .patch('/api/v1/admin/config/scoring')
      .set('Cookie', superAdmin.cookieHeader)
      .set('X-CSRF-Token', superAdmin.csrf)
      .send({
        ...DEFAULT_SCORING_CONFIG,
        duplicate: { ...DEFAULT_SCORING_CONFIG.duplicate, defaultRadiusM: 45 },
      });
    expect(okCfg.status).toBe(200);
    expect(await AuditLogModel.countDocuments({ action: 'SCORING_CONFIG_UPDATED' })).toBe(1);

    // explain('executionStats') verification on indexed hotspot pipeline
    const explainResult: unknown = await IssueModel.aggregate(
      buildHotspotsPipeline({
        match: {
          visibility: 'PUBLIC',
          createdAt: { $gte: new Date(now.getTime() - 30 * 86_400_000) },
        },
        cellDeg: 0.01,
        limit: 10,
      }),
    ).explain('executionStats');

    const explainJson = JSON.stringify(explainResult);
    expect(explainJson).toContain('IXSCAN');
    expect(explainJson).toContain('visibility_1_createdAt_-1_status_1');
  });
});
