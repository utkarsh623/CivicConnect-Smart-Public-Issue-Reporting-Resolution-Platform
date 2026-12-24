import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LocationResolutionResult } from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { DepartmentModel } from '../authorities/department.model.js';
import { UserModel } from '../users/user.model.js';
import { GeoUnitModel } from './geoUnit.model.js';
import { createGeoUnit } from './geo.service.js';

function extractCookie(setCookie: string[] | undefined, name: string): string {
  const match = setCookie?.find((item) => item.startsWith(`${name}=`));
  return match ? (match.slice(name.length + 1).split(';')[0] ?? '') : '';
}

describe('Phase 3 Geo Reference Data, Jurisdiction Routing & Authority APIs', () => {
  let mongoServer: MongoMemoryServer;
  let mailer: MemoryMailer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectMongo(mongoServer.getUri());
  }, 60_000);

  afterAll(async () => {
    await disconnectMongo();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    mailer = new MemoryMailer();
    await Promise.all([
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      DepartmentModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
  });

  it('rejects missing, invalid and wrong-level area parents before writing', async () => {
    const base = {
      code: '01',
      name: 'Test area',
      version: '1',
      source: 'Test',
      sourceLicence: 'Test',
      boundary: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [77, 12],
            [78, 12],
            [78, 13],
            [77, 12],
          ] as [number, number][],
        ],
      },
    };
    const state = await createGeoUnit({ ...base, type: 'STATE', parentId: null });
    for (const parentId of [null, 'bad', '000000000000000000000000', state.id]) {
      await expect(createGeoUnit({ ...base, type: 'CITY', parentId })).rejects.toThrow(/DISTRICT/);
    }
    await expect(createGeoUnit({ ...base, type: 'STATE', parentId: state.id })).rejects.toThrow(
      /cannot have a parent/,
    );
    expect(await GeoUnitModel.countDocuments()).toBe(1);
    const district = await createGeoUnit({ ...base, type: 'DISTRICT', parentId: state.id });
    const city = await createGeoUnit({ ...base, type: 'CITY', parentId: district.id });
    const ward = await createGeoUnit({ ...base, type: 'WARD', parentId: city.id });
    expect(ward.parentId).toBe(city.id);
  });

  it('refuses seeding in production and seeds 36 LGD states/UTs idempotently in non-prod', async () => {
    await expect(seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'production' })).rejects.toThrow(
      /production/,
    );

    const first = await seedIndiaGeoAndDemoAuthorities({
      nodeEnv: 'test',
      includeDemoUsers: true,
    });
    expect(first.geoUnitsUpserted).toBeGreaterThanOrEqual(45);
    expect(first.authoritiesUpserted).toBe(2);
    expect(first.departmentsUpserted).toBe(2);

    // Running twice remains idempotent
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test', includeDemoUsers: true });
    expect(await GeoUnitModel.countDocuments({ type: 'STATE' })).toBe(36);
    expect(await AuthorityModel.countDocuments({})).toBe(2);
  });

  it('resolves coordinates across active, listed-not-active, no-authority, and swapped cases', async () => {
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
    const app = createApp({ enableHttpLogs: false, mailer });

    // 1. Bengaluru Ward 111 -> ACTIVE authority + category-matched department
    const blrRes = await request(app).get(
      '/api/v1/geo/resolve?lng=77.5946&lat=12.9716&category=ROADS_POTHOLES',
    );
    expect(blrRes.status).toBe(200);
    const blrBody = blrRes.body as LocationResolutionResult;
    expect(blrBody.inIndiaBounds).toBe(true);
    expect(blrBody.jurisdiction.state?.name).toBe('Karnataka');
    expect(blrBody.jurisdiction.district?.name).toBe('Bengaluru Urban');
    expect(blrBody.jurisdiction.city?.name).toBe('Bengaluru');
    expect(blrBody.jurisdiction.ward?.code).toBe('BLR-W111');
    expect(blrBody.routing.status).toBe('AUTHORITY_ACTIVE');
    expect(blrBody.routing.authority?.name).toBe('Bengaluru Civic Demo Authority');
    expect(blrBody.routing.department?.name).toBe('Roads & Streetlights Division');

    // 2. Mumbai -> LISTED directory authority (not onboarded yet)
    const mumRes = await request(app).get('/api/v1/geo/resolve?lng=72.8777&lat=19.0760');
    expect(mumRes.status).toBe(200);
    const mumBody = mumRes.body as LocationResolutionResult;
    expect(mumBody.jurisdiction.state?.name).toBe('Maharashtra');
    expect(mumBody.jurisdiction.city?.name).toBe('Mumbai');
    expect(mumBody.routing.status).toBe('AUTHORITY_NOT_ACTIVE');

    // 3. Patna -> valid state/district/city, NO authority onboarded
    const patRes = await request(app).get('/api/v1/geo/resolve?lng=85.1376&lat=25.5941');
    expect(patRes.status).toBe(200);
    const patBody = patRes.body as LocationResolutionResult;
    expect(patBody.jurisdiction.state?.name).toBe('Bihar');
    expect(patBody.jurisdiction.city?.name).toBe('Patna');
    expect(patBody.routing.status).toBe('NO_AUTHORITY_ONBOARDED');
    expect(patBody.routing.authority).toBeNull();

    // 4. Swapped [lat, lng] coordinates -> outside India bounds
    const swappedRes = await request(app).get('/api/v1/geo/resolve?lng=12.9716&lat=77.5946');
    expect(swappedRes.status).toBe(200);
    const swappedBody = swappedRes.body as LocationResolutionResult;
    expect(swappedBody.inIndiaBounds).toBe(false);
    expect(swappedBody.routing.status).toBe('NO_AUTHORITY_ONBOARDED');
  });

  it('lists cascading geo units and public authorities without leaking contactEmails', async () => {
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
    const app = createApp({ enableHttpLogs: false, mailer });

    const statesRes = await request(app).get('/api/v1/geo/units?type=STATE');
    expect(statesRes.status).toBe(200);
    const states = (statesRes.body as { items: { id: string; name: string }[] }).items;
    expect(states).toHaveLength(36);

    const karnataka = states.find((s) => s.name === 'Karnataka');
    const districtsRes = await request(app).get(
      `/api/v1/geo/units?type=DISTRICT&parentId=${karnataka?.id ?? ''}`,
    );
    expect(districtsRes.status).toBe(200);
    expect((districtsRes.body as { items: { name: string }[] }).items[0]?.name).toBe(
      'Bengaluru Urban',
    );

    const authRes = await request(app).get('/api/v1/authorities');
    expect(authRes.status).toBe(200);
    const items = (authRes.body as { items: Record<string, unknown>[] }).items;
    expect(items).toHaveLength(2);
    expect(items[0]?.contactEmails).toBeUndefined();
  });

  it('enforces state-scoped authority RBAC, clockwise validation, and polygon coverage routing', async () => {
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
    const app = createApp({ enableHttpLogs: false, mailer });
    const passHash = await hashPassword('StateAdmin123!');

    await UserModel.create({
      name: 'Karnataka State Admin',
      email: 'ka.admin@example.in',
      passwordHash: passHash,
      role: 'STATE_ADMIN',
      state: 'Karnataka',
      isEmailVerified: true,
      isActive: true,
      consent: { termsVersion: '2026-12', privacyVersion: '2026-12', at: new Date() },
    });

    const csrfRes = await request(app).get('/api/v1/auth/csrf');
    const csrfCookie = extractCookie(
      csrfRes.headers['set-cookie'] as string[] | undefined,
      'cc_csrf',
    );
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', `cc_csrf=${csrfCookie}`)
      .set('X-CSRF-Token', csrfCookie)
      .send({ email: 'ka.admin@example.in', password: 'StateAdmin123!' });
    const setCookies = loginRes.headers['set-cookie'] as string[] | undefined;
    const accessCookie = extractCookie(setCookies, 'cc_access');
    const nextCsrf = extractCookie(setCookies, 'cc_csrf');
    const cookieHeader = `cc_access=${accessCookie}; cc_csrf=${nextCsrf}`;

    const kaState = await GeoUnitModel.findOne({ type: 'STATE', code: '29' }).exec();
    const biharState = await GeoUnitModel.findOne({ type: 'STATE', code: '10' }).exec();

    // Cross-state authority creation blocked (403)
    const crossState = await request(app)
      .post('/api/v1/admin/authorities')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', nextCsrf)
      .send({
        name: 'Bihar Road Body',
        type: 'PWD',
        stateName: 'Bihar',
        geoUnitIds: [biharState?._id.toString() ?? ''],
        categories: ['ROADS_POTHOLES'],
      });
    expect(crossState.status).toBe(403);
    await request(app)
      .post('/api/v1/admin/authorities')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', nextCsrf)
      .send({
        name: 'Wrong area',
        type: 'PWD',
        stateName: 'Karnataka',
        geoUnitIds: [String(biharState?._id)],
        categories: ['ROADS_POTHOLES'],
      })
      .expect(400);
    await AuthorityModel.updateMany({ stateName: 'Karnataka' }, { isActive: false });
    const managed = await request(app)
      .get('/api/v1/admin/authorities?stateName=Maharashtra')
      .set('Cookie', cookieHeader)
      .expect(200);
    expect(managed.body).toMatchObject({
      total: 1,
      items: [{ stateName: 'Karnataka', isActive: false }],
    });

    // Clockwise exterior polygon rejected by RFC 7946 validation (400)
    const cwPolygon = [
      [76.5, 12.2],
      [76.5, 12.4],
      [76.7, 12.4],
      [76.7, 12.2],
      [76.5, 12.2],
    ];
    const invalidPolyRes = await request(app)
      .post('/api/v1/admin/authorities')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', nextCsrf)
      .send({
        name: 'Mysuru Water Board',
        type: 'WATER_BOARD',
        stateName: 'Karnataka',
        geoUnitIds: [kaState?._id.toString() ?? ''],
        coverage: { type: 'Polygon', coordinates: [cwPolygon] },
        categories: ['WATER_SUPPLY'],
        onboardingStatus: 'ACTIVE',
      });
    expect(invalidPolyRes.status).toBe(400);

    // Valid CCW polygon authority created (201) -> routes Mysuru coordinates
    const ccwPolygon = [...cwPolygon].reverse();
    const createAuthRes = await request(app)
      .post('/api/v1/admin/authorities')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', nextCsrf)
      .send({
        name: 'Mysuru Water Board',
        type: 'WATER_BOARD',
        stateName: 'Karnataka',
        geoUnitIds: [kaState?._id.toString() ?? ''],
        coverage: { type: 'Polygon', coordinates: [ccwPolygon] },
        categories: ['WATER_SUPPLY'],
        onboardingStatus: 'ACTIVE',
      });
    expect(createAuthRes.status).toBe(201);
    const createdAuthId = (createAuthRes.body as { authority: { id: string } }).authority.id;

    const deptRes = await request(app)
      .post(`/api/v1/admin/authorities/${createdAuthId}/departments`)
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', nextCsrf)
      .send({ name: 'Mysuru Pipeline Ops', categories: ['WATER_SUPPLY'] });
    expect(deptRes.status).toBe(201);

    const resolveMysuru = await request(app).get(
      '/api/v1/geo/resolve?lng=76.6&lat=12.3&category=WATER_SUPPLY',
    );
    expect(resolveMysuru.status).toBe(200);
    const mysuruBody = resolveMysuru.body as LocationResolutionResult;
    expect(mysuruBody.routing.status).toBe('AUTHORITY_ACTIVE');
    expect(mysuruBody.routing.authority?.name).toBe('Mysuru Water Board');
    expect(mysuruBody.routing.department?.name).toBe('Mysuru Pipeline Ops');
  });
});
