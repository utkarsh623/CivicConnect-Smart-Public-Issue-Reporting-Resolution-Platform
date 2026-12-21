import { MongoMemoryServer } from 'mongodb-memory-server';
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
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
    app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });
  });

  it('runs complete lifecycle with proof photo, enforces 409/403 rules, and isolates INTERNAL comments', async () => {
    const blrAuth = await AuthorityModel.findOne({ name: 'Bengaluru Civic Demo Authority' }).exec();
    const blrDept = await DepartmentModel.findOne({ authorityId: blrAuth!._id }).exec();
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
      authorityId: blrAuth!._id.toString(),
    });
    const staff = await loginAs(app, {
      name: 'Raju Staff',
      email: 'staff@blr.example.in',
      role: 'DEPARTMENT_STAFF',
      authorityId: blrAuth!._id.toString(),
    });
    const otherManager = await loginAs(app, {
      name: 'Foreign Manager',
      email: 'manager@other.example.in',
      role: 'DEPARTMENT_MANAGER',
      authorityId: otherAuth._id.toString(),
    });

    // Citizen creates issue routed to Bengaluru active authority
    const createRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Broken footpath slab near Church Street',
        description: 'Loose concrete slab causing pedestrians to trip after evening rain.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        coordinates: [77.5946, 12.9716],
        locationSource: 'MANUAL_PIN',
        address: { locality: 'Church Street', pincode: '560001' },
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

    // Cross-authority manager cannot touch Bengaluru issue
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
        authorityId: blrAuth!._id.toString(),
        departmentId: blrDept!._id.toString(),
        assignedTo: staff.id,
        remarks: 'Dispatching ward repair crew',
      });
    expect(assignRes.status).toBe(200);
    const assigned = (assignRes.body as { issue: PublicIssueDetail }).issue;
    expect(assigned.status).toBe('ASSIGNED');
    expect(assigned.assignedToName).toBe('Raju');

    // Staff queue scoped strictly to authority
    const blrQueue = await request(app)
      .get('/api/v1/staff/queue')
      .set('Cookie', staff.cookieHeader);
    expect(blrQueue.status).toBe(200);
    expect((blrQueue.body as { total: number }).total).toBe(1);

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
      .send({ authorityId: blrAuth!._id.toString(), assignedTo: staff.id });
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

  it('handles REJECTED reason codes, DUPLICATE linking, expired reopen window, and bulk assign', async () => {
    const blrAuth = await AuthorityModel.findOne({ name: 'Bengaluru Civic Demo Authority' }).exec();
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
      authorityId: blrAuth!._id.toString(),
    });
    const staff = await loginAs(app, {
      name: 'Sunil Staff',
      email: 'sunil@example.in',
      role: 'DEPARTMENT_STAFF',
      authorityId: blrAuth!._id.toString(),
    });

    const createPayload = {
      title: 'Street drain cover damaged near park',
      description: 'Concrete cover split in half leaving an open drop near the footpath.',
      category: 'DRAINAGE_SEWAGE',
      severity: 'HIGH',
      coordinates: [77.5946, 12.9716],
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
      .send({ issueIds: [issue1.publicId], authorityId: blrAuth!._id.toString() });
    expect(staffBulk.status).toBe(403);

    const mgrBulk = await request(app)
      .post('/api/v1/staff/bulk-assign')
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({
        issueIds: [issue1.publicId],
        authorityId: blrAuth!._id.toString(),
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
