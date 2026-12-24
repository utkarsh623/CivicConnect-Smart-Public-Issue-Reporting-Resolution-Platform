import { MongoMemoryServer } from 'mongodb-memory-server';
import { readFileSync } from 'node:fs';
import { geoBoundarySchema, ISSUE_SEVERITIES, type IssueCategory } from '@civicconnect/shared';
import { createGeoUnit, resolveLocationAndAuthority } from '../geo/geo.service.js';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PublicComment, PublicIssueDetail, Role } from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuditLogModel } from '../audit/auditLog.model.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { DepartmentModel } from '../authorities/department.model.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { UserModel } from '../users/user.model.js';
import { CommentModel } from './comment.model.js';
import { CounterModel } from './counter.model.js';
import { IssueModel } from './issue.model.js';
import { IssueHistoryModel } from './issueHistory.model.js';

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
  const initialCsrf = extractCookie(
    csrfRes.headers['set-cookie'] as string[] | undefined,
    'cc_csrf',
  );

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .set('Cookie', `cc_csrf=${initialCsrf}`)
    .set('X-CSRF-Token', initialCsrf)
    .send({ email: opts.email, password: 'StrongPass!2026' });
  expect(loginRes.status).toBe(200);
  const setCookie = loginRes.headers['set-cookie'] as string[] | undefined;
  const access = extractCookie(setCookie, 'cc_access');
  const csrf = extractCookie(setCookie, 'cc_csrf') || initialCsrf;
  return {
    id: user._id.toString(),
    cookieHeader: `cc_access=${access}; cc_csrf=${csrf}`,
    csrf,
  };
}

async function uploadProofImage(
  app: ReturnType<typeof createApp>,
  session: { cookieHeader: string; csrf: string },
) {
  const signRes = await request(app)
    .post('/api/v1/uploads/sign')
    .set('Cookie', session.cookieHeader)
    .set('X-CSRF-Token', session.csrf)
    .send({ contentType: 'image/png', sizeBytes: 1024 });
  const signData = signRes.body as { objectKey: string; uploadUrl: string };
  const pngBuf = await sharp({
    create: { width: 320, height: 240, channels: 3, background: { r: 30, g: 160, b: 120 } },
  })
    .png()
    .toBuffer();
  await request(app).put(signData.uploadUrl).set('Content-Type', 'image/png').send(pngBuf);
  const verifyRes = await request(app)
    .post('/api/v1/uploads/verify')
    .set('Cookie', session.cookieHeader)
    .set('X-CSRF-Token', session.csrf)
    .send({ objectKey: signData.objectKey });
  expect(verifyRes.status).toBe(200);
  return (
    verifyRes.body as {
      image: { objectKey: string; url: string; thumbUrl: string; exifPresent: boolean };
    }
  ).image;
}

const pilotName = 'CivicConnect Chandigarh Pilot';
const teams: [IssueCategory, string, number][] = [
  ['ROADS_POTHOLES', 'Roads & Infrastructure', 72],
  ['STREETLIGHTS', 'Street Lighting', 48],
  ['WATER_SUPPLY', 'Water Supply', 24],
  ['WASTE_SANITATION', 'Sanitation', 24],
  ['DRAINAGE_SEWAGE', 'Drainage', 48],
  ['PARKS_PUBLIC_SPACES', 'Parks & Public Spaces', 96],
];
// Test-only fixture, loaded exclusively into this suite's MongoMemoryServer.
async function setupPilotAreas() {
  const data = JSON.parse(
    readFileSync(new URL('./chandigarh.fixture.json', import.meta.url), 'utf8'),
  ) as { region: unknown; city: unknown; ward: unknown; inside: [number, number][] };
  let parentId: string | null = null;
  for (const [type, key] of [
    ['STATE', 'region'],
    ['DISTRICT', 'region'],
    ['CITY', 'city'],
    ['WARD', 'ward'],
  ] as const) {
    const unit = await createGeoUnit({
      type,
      code: 'CHD-' + type,
      name: type === 'WARD' ? 'Ward 2 (local approximation)' : 'Chandigarh',
      parentId,
      boundary: geoBoundarySchema.parse(data[key]),
      source: 'DataMeet Chandigarh derived pilot, test only',
      sourceLicence: 'CC BY-SA 2.5 India',
      version: '7d32738',
    });
    parentId = unit.id;
  }
  if (!parentId) throw new Error('Pilot ward missing');
  return { parentId, data };
}

async function setupPilot() {
  const { parentId, data } = await setupPilotAreas();
  const authority = await AuthorityModel.create({
    name: pilotName,
    type: 'OTHER',
    stateName: 'Chandigarh',
    geoUnitIds: [parentId],
    categories: teams.map(([category]) => category),
    onboardingStatus: 'INVITED',
    defaultSlaHours: 72,
    slaRules: teams.flatMap(([category, , hours]) =>
      ISSUE_SEVERITIES.map((severity) => ({ category, severity, hours })),
    ),
  });
  for (const [category, name] of teams)
    await DepartmentModel.create({ authorityId: authority._id, name, categories: [category] });
  const resolve = ([lng, lat]: [number, number], category: IssueCategory) =>
    resolveLocationAndAuthority({ lng, lat, category });
  const point = data.inside[0]!;
  expect((await resolve(point, 'ROADS_POTHOLES')).routing.status).toBe('AUTHORITY_NOT_ACTIVE');
  authority.onboardingStatus = 'ACTIVE';
  await authority.save();
  expect(data.inside).toHaveLength(10);
  for (const coords of data.inside) {
    const result = await resolve(coords, 'ROADS_POTHOLES');
    expect(result.jurisdiction.ward?.id).toBe(parentId);
    expect(result.routing.authority?.id).toBe(authority._id.toString());
  }
  expect((await resolve([76.782514, 30.739968], 'ROADS_POTHOLES')).routing.status).toBe(
    'NO_AUTHORITY_ONBOARDED',
  );
  expect((await resolve(point, 'OTHER')).routing.status).toBe('NO_AUTHORITY_ONBOARDED');
  return point;
}

describe('Phase 6 Issue Workflow State Machine, Proof Upload, Comments & Staff Queue', () => {
  let mongoServer: MongoMemoryServer;
  let app: ReturnType<typeof createApp>;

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
      IssueModel.deleteMany({}),
      IssueHistoryModel.deleteMany({}),
      CommentModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      CounterModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      DepartmentModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
    app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });
  });

  async function setupCity(city: string) {
    if (city === 'Chandigarh')
      return { name: pilotName, coordinates: await setupPilot(), locality: 'Sector 1' };
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
    return {
      name: 'Bengaluru Civic Demo Authority',
      coordinates: [77.5946, 12.9716],
      locality: 'Church Street',
    };
  }
  const cities = ['Bengaluru', 'Chandigarh'];
  it('Chandigarh onboards the review draft through the admin API without activating routing', async () => {
    const draft = JSON.parse(
      readFileSync(
        new URL('../../../../../docs/chandigarh-onboarding.draft.json', import.meta.url),
        'utf8',
      ),
    ) as {
      stage: string;
      authority: { name: string; onboardingStatus: string; contactEmails: string[] };
      departments: { category: IssueCategory; name: string; hours: number }[];
    };
    expect(draft.stage).toBe('LOCAL_REVIEW_ONLY');
    expect(draft.authority).toMatchObject({
      name: pilotName,
      onboardingStatus: 'INVITED',
      contactEmails: [],
      type: 'OTHER',
    });
    expect(draft.departments.map(({ category, name, hours }) => [category, name, hours])).toEqual(
      teams,
    );
    const { parentId, data } = await setupPilotAreas();
    const admin = await loginAs(app, {
      name: 'Local Pilot Admin',
      email: 'local-admin@example.invalid',
      role: 'SUPER_ADMIN',
    });
    const post = (path: string) =>
      request(app)
        .post('/api/v1/admin/authorities' + path)
        .set('Cookie', admin.cookieHeader)
        .set('X-CSRF-Token', admin.csrf);
    const payload = {
      ...draft.authority,
      geoUnitIds: [parentId],
      categories: draft.departments.map((d) => d.category),
      slaRules: draft.departments.flatMap(({ category, hours }) =>
        ISSUE_SEVERITIES.map((severity) => ({ category, severity, hours })),
      ),
    };
    const result = await post('').send(payload).expect(201);
    const { authority } = result.body as { authority: { id: string } };
    await post('').send(payload).expect(409);
    for (const { name, category } of draft.departments) {
      await post('/' + authority.id + '/departments')
        .send({ name, categories: [category] })
        .expect(201);
    }
    expect(await DepartmentModel.countDocuments({ authorityId: authority.id })).toBe(6);
    expect(
      await AuditLogModel.countDocuments({
        action: { $in: ['AUTHORITY_CREATED', 'DEPARTMENT_CREATED'] },
      }),
    ).toBe(7);
    const directory = await request(app).get('/api/v1/authorities').expect(200);
    expect(directory.body).toMatchObject({
      total: 1,
      items: [{ name: pilotName, onboardingStatus: 'INVITED' }],
    });
    const [lng, lat] = data.inside[0]!;
    const resolved = await resolveLocationAndAuthority({ lng, lat, category: 'WATER_SUPPLY' });
    expect(resolved.routing).toMatchObject({ status: 'AUTHORITY_NOT_ACTIVE', department: null });
    expect(await IssueModel.countDocuments()).toBe(0);
  });
  it('Chandigarh routes all six categories and computes deadlines on new reports', async () => {
    const coordinates = await setupPilot();
    const citizen = await loginAs(app, {
      name: 'Pilot Citizen',
      email: 'pilot@example.invalid',
      role: 'CITIZEN',
    });
    for (const [category, departmentName, hours] of teams) {
      const response = await request(app)
        .post('/api/v1/issues')
        .set('Cookie', citizen.cookieHeader)
        .set('X-CSRF-Token', citizen.csrf)
        .send({
          title: 'Local pilot ' + category,
          description: 'Isolated Chandigarh service request for a routing test.',
          category,
          severity: 'HIGH',
          coordinates,
          locationSource: 'MANUAL_PIN',
          address: {},
          images: [],
        })
        .expect(201);
      const { issue } = response.body as { issue: PublicIssueDetail };
      expect(issue.departmentName).toBe(departmentName);
      expect(
        Math.abs(Date.parse(issue.slaDueAt!) - Date.parse(issue.createdAt) - hours * 3600000),
      ).toBeLessThan(5000);
    }
  });
  it.each(cities)('%s lifecycle, proof and comment privacy', async (city) => {
    const site = await setupCity(city);
    const localAuthority = await AuthorityModel.findOne({ name: site.name }).exec();
    const roadsDepartment = await DepartmentModel.findOne({
      authorityId: localAuthority!._id,
      categories: 'ROADS_POTHOLES',
    }).exec();
    const otherAuth = await AuthorityModel.create({
      name: 'Other City Authority',
      type: 'MUNICIPAL_CORPORATION',
      stateName: 'Maharashtra',
      geoUnitIds: [],
      categories: ['ROADS_POTHOLES'],
      onboardingStatus: 'ACTIVE',
      defaultSlaHours: 48,
      isActive: true,
    });

    const citizen = await loginAs(app, {
      name: 'Asha Citizen',
      email: 'asha@example.in',
      role: 'CITIZEN',
    });
    const manager = await loginAs(app, {
      name: 'Meera Manager',
      email: 'manager@blr.example.in',
      role: 'DEPARTMENT_MANAGER',
      authorityId: localAuthority!._id.toString(),
    });
    const staff = await loginAs(app, {
      name: 'Raju Staff',
      email: 'staff@blr.example.in',
      role: 'DEPARTMENT_STAFF',
      authorityId: localAuthority!._id.toString(),
    });
    const otherManager = await loginAs(app, {
      name: 'Foreign Manager',
      email: 'manager@other.example.in',
      role: 'DEPARTMENT_MANAGER',
      authorityId: otherAuth._id.toString(),
    });

    // Citizen creates an issue in the selected service area.
    const createRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Broken footpath slab near ' + site.locality,
        description: 'Loose concrete slab causing pedestrians to trip after evening rain.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        coordinates: site.coordinates,
        locationSource: 'MANUAL_PIN',
        address: { locality: site.locality },
        images: [],
      });
    expect(createRes.status).toBe(201);
    const created = (createRes.body as { issue: PublicIssueDetail }).issue;

    // Illegal jump SUBMITTED -> RESOLVED returns 409
    const illegalJump = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ to: 'RESOLVED', remarks: 'Trying to skip workflow' });
    expect(illegalJump.status).toBe(409);
    expect((illegalJump.body as { error: { code: string } }).error.code).toBe(
      'INVALID_STATUS_TRANSITION',
    );

    // Citizen attempting UNDER_REVIEW gets 403
    const citizenReview = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ to: 'UNDER_REVIEW' });
    expect(citizenReview.status).toBe(403);

    // Cross-authority manager cannot touch the issue
    const foreignReview = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', otherManager.cookieHeader)
      .set('X-CSRF-Token', otherManager.csrf)
      .send({ to: 'UNDER_REVIEW' });
    expect(foreignReview.status).toBe(403);

    // Manager moves SUBMITTED -> UNDER_REVIEW
    const reviewRes = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({ to: 'UNDER_REVIEW', remarks: 'Verified location and severity' });
    expect(reviewRes.status).toBe(200);
    expect((reviewRes.body as { issue: PublicIssueDetail }).issue.status).toBe('UNDER_REVIEW');

    // Manager assigns to staff & department (UNDER_REVIEW -> ASSIGNED)
    const assignRes = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/assign`)
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({
        authorityId: localAuthority!._id.toString(),
        departmentId: roadsDepartment!._id.toString(),
        assignedTo: staff.id,
        remarks: 'Dispatching ward repair crew',
      });
    expect(assignRes.status).toBe(200);
    const assigned = (assignRes.body as { issue: PublicIssueDetail }).issue;
    expect(assigned.status).toBe('ASSIGNED');
    expect(assigned.assignedToName).toBe('Raju');

    // Staff queue scoped strictly to authority
    const localQueue = await request(app)
      .get('/api/v1/staff/queue')
      .set('Cookie', staff.cookieHeader);
    expect(localQueue.status).toBe(200);
    expect((localQueue.body as { total: number }).total).toBe(1);

    const otherQueue = await request(app)
      .get('/api/v1/staff/queue')
      .set('Cookie', otherManager.cookieHeader);
    expect(otherQueue.status).toBe(200);
    expect((otherQueue.body as { total: number }).total).toBe(0);

    // Staff lists assignees & posts INTERNAL + PUBLIC comments
    const assigneesRes = await request(app)
      .get('/api/v1/staff/assignees')
      .set('Cookie', manager.cookieHeader);
    expect(assigneesRes.status).toBe(200);
    expect((assigneesRes.body as { items: unknown[] }).items.length).toBeGreaterThanOrEqual(2);

    const internalPost = await request(app)
      .post(`/api/v1/issues/${created.publicId}/comments`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ kind: 'INTERNAL', body: 'Secret internal dispatch vehicle #42 assigned' });
    expect(internalPost.status).toBe(201);

    const publicPost = await request(app)
      .post(`/api/v1/issues/${created.publicId}/comments`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ kind: 'PUBLIC', body: 'Repair crew scheduled for tomorrow morning.' });
    expect(publicPost.status).toBe(201);

    // Citizen attempting INTERNAL note gets 403
    const citizenInternal = await request(app)
      .post(`/api/v1/issues/${created.publicId}/comments`)
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ kind: 'INTERNAL', body: 'Trying to post internal note' });
    expect(citizenInternal.status).toBe(403);

    // Citizens and public viewers NEVER see INTERNAL comments; staff DO
    const citizenComments = await request(app)
      .get(`/api/v1/issues/${created.publicId}/comments`)
      .set('Cookie', citizen.cookieHeader);
    expect(citizenComments.status).toBe(200);
    const citizenItems = (citizenComments.body as { items: PublicComment[] }).items;
    expect(citizenItems).toHaveLength(1);
    expect(citizenItems[0]?.kind).toBe('PUBLIC');
    expect(JSON.stringify(citizenItems)).not.toContain('vehicle #42');

    const staffComments = await request(app)
      .get(`/api/v1/issues/${created.publicId}/comments`)
      .set('Cookie', staff.cookieHeader);
    expect((staffComments.body as { items: PublicComment[] }).items).toHaveLength(2);

    // Staff transitions ASSIGNED -> IN_PROGRESS
    const inProgRes = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ to: 'IN_PROGRESS', remarks: 'Arrived on site with cement slabs' });
    expect(inProgRes.status).toBe(200);

    // Trying RESOLVED without proof photo fails (400)
    const missingPhoto = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ to: 'RESOLVED', remarks: 'Completed repairs without proof' });
    expect(missingPhoto.status).toBe(400);

    // Upload proof image as staff & transition IN_PROGRESS -> RESOLVED
    const proofImg = await uploadProofImage(app, staff);
    const resolvedRes = await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({
        to: 'RESOLVED',
        remarks: 'Replaced slab and leveled surface',
        resolutionImages: [proofImg],
      });
    expect(resolvedRes.status).toBe(200);
    const resolved = (resolvedRes.body as { issue: PublicIssueDetail }).issue;
    expect(resolved.status).toBe('RESOLVED');
    expect(resolved.resolutionImages).toHaveLength(1);

    // Citizen reopens once (RESOLVED -> REOPENED) -> archives previous proof in IssueHistory.meta
    const reopenRes = await request(app)
      .post(`/api/v1/issues/${created.publicId}/reopen`)
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ remarks: 'Slab is still rocking when stepped on' });
    expect(reopenRes.status).toBe(200);
    const reopened = (reopenRes.body as { issue: PublicIssueDetail }).issue;
    expect(reopened.status).toBe('REOPENED');
    expect(reopened.reopenCount).toBe(1);
    expect(reopened.resolutionImages).toHaveLength(0);

    const reopenHistory = await IssueHistoryModel.findOne({
      issueId: reopened.id,
      to: 'REOPENED',
    }).exec();
    expect(reopenHistory?.meta).toMatchObject({
      archivedResolutionImages: [{ url: proofImg.url, thumbUrl: proofImg.thumbUrl }],
    });

    // Manager reassigns REOPENED -> ASSIGNED -> staff resolves again -> citizen confirms CLOSED
    await request(app)
      .patch(`/api/v1/issues/${created.publicId}/assign`)
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({ authorityId: localAuthority!._id.toString(), assignedTo: staff.id });
    await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ to: 'IN_PROGRESS' });
    await request(app)
      .patch(`/api/v1/issues/${created.publicId}/status`)
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({
        to: 'RESOLVED',
        remarks: 'Re-grouted base completely',
        resolutionImages: [proofImg],
      });

    const confirmRes = await request(app)
      .post(`/api/v1/issues/${created.publicId}/confirm`)
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ remarks: 'Confirmed fixed in person' });
    expect(confirmRes.status).toBe(200);
    expect((confirmRes.body as { issue: PublicIssueDetail }).issue.status).toBe('CLOSED');

    // Second reopen blocked with 409 REOPEN_LIMIT_REACHED
    const secondReopen = await request(app)
      .post(`/api/v1/issues/${created.publicId}/reopen`)
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ remarks: 'Trying to reopen a second time' });
    expect(secondReopen.status).toBe(409);
    expect((secondReopen.body as { error: { code: string } }).error.code).toBe(
      'REOPEN_LIMIT_REACHED',
    );
  });

  it.each(cities)('%s rejection, duplicates, reopen and bulk assignment', async (city) => {
    const site = await setupCity(city);
    const localAuthority = await AuthorityModel.findOne({ name: site.name }).exec();
    const citizen = await loginAs(app, {
      name: 'Kiran User',
      email: 'kiran@example.in',
      role: 'CITIZEN',
    });
    const mod = await loginAs(app, {
      name: 'Maya Mod',
      email: 'maya.mod@example.in',
      role: 'MODERATOR',
    });
    const manager = await loginAs(app, {
      name: 'Raj Manager',
      email: 'raj.mgr@example.in',
      role: 'DEPARTMENT_MANAGER',
      authorityId: localAuthority!._id.toString(),
    });
    const staff = await loginAs(app, {
      name: 'Sunil Staff',
      email: 'sunil@example.in',
      role: 'DEPARTMENT_STAFF',
      authorityId: localAuthority!._id.toString(),
    });

    const createPayload = {
      title: 'Street drain cover damaged near park',
      description: 'Concrete cover split in half leaving an open drop near the footpath.',
      category: 'DRAINAGE_SEWAGE',
      severity: 'HIGH',
      coordinates: site.coordinates,
      locationSource: 'MANUAL_PIN',
      address: {},
      images: [],
    };
    const r1 = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send(createPayload);
    const r2 = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ ...createPayload, title: 'Duplicate drain cover report' });

    const issue1 = (r1.body as { issue: PublicIssueDetail }).issue;
    const issue2 = (r2.body as { issue: PublicIssueDetail }).issue;

    // Move both to UNDER_REVIEW
    for (const id of [issue1.publicId, issue2.publicId]) {
      await request(app)
        .patch(`/api/v1/issues/${id}/status`)
        .set('Cookie', mod.cookieHeader)
        .set('X-CSRF-Token', mod.csrf)
        .send({ to: 'UNDER_REVIEW' });
    }

    // Reject without rejectionReasonCode fails (400)
    const badReject = await request(app)
      .patch(`/api/v1/issues/${issue2.publicId}/status`)
      .set('Cookie', mod.cookieHeader)
      .set('X-CSRF-Token', mod.csrf)
      .send({ to: 'REJECTED', remarks: 'Private driveway outside scope' });
    expect(badReject.status).toBe(400);

    // Self-duplicate fails (400)
    const selfDup = await request(app)
      .patch(`/api/v1/issues/${issue2.publicId}/status`)
      .set('Cookie', mod.cookieHeader)
      .set('X-CSRF-Token', mod.csrf)
      .send({ to: 'DUPLICATE', masterIssueId: issue2.publicId });
    expect(selfDup.status).toBe(400);

    // Valid DUPLICATE link succeeds
    const validDup = await request(app)
      .patch(`/api/v1/issues/${issue2.publicId}/status`)
      .set('Cookie', mod.cookieHeader)
      .set('X-CSRF-Token', mod.csrf)
      .send({ to: 'DUPLICATE', masterIssueId: issue1.publicId });
    expect(validDup.status).toBe(200);
    expect((validDup.body as { issue: PublicIssueDetail }).issue.duplicateOfId).toBe(issue1.id);

    // Staff cannot bulk assign (403); manager bulk assigns cleanly
    const staffBulk = await request(app)
      .post('/api/v1/staff/bulk-assign')
      .set('Cookie', staff.cookieHeader)
      .set('X-CSRF-Token', staff.csrf)
      .send({ issueIds: [issue1.publicId], authorityId: localAuthority!._id.toString() });
    expect(staffBulk.status).toBe(403);

    const mgrBulk = await request(app)
      .post('/api/v1/staff/bulk-assign')
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({
        issueIds: [issue1.publicId],
        authorityId: localAuthority!._id.toString(),
        assignedTo: staff.id,
      });
    expect(mgrBulk.status).toBe(200);
    expect((mgrBulk.body as { updatedIds: string[] }).updatedIds).toEqual([issue1.publicId]);

    // Expired reopen window (>14d) returns 409 REOPEN_WINDOW_EXPIRED
    await IssueModel.updateOne(
      { _id: issue1.id },
      { status: 'RESOLVED', resolvedAt: new Date(Date.now() - 20 * 86_400_000) },
    );
    const expiredReopen = await request(app)
      .post(`/api/v1/issues/${issue1.publicId}/reopen`)
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({ remarks: 'Issue reappeared after 20 days' });
    expect(expiredReopen.status).toBe(409);
    expect((expiredReopen.body as { error: { code: string } }).error.code).toBe(
      'REOPEN_WINDOW_EXPIRED',
    );
  });
});
