import { MongoMemoryServer } from 'mongodb-memory-server';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PublicIssueDetail, PublicIssueSummary } from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { DepartmentModel } from '../authorities/department.model.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { createMemoryStorageAdapter } from '../uploads/storage.adapter.js';
import { UserModel } from '../users/user.model.js';
import { CounterModel } from './counter.model.js';
import { IssueModel } from './issue.model.js';
import { IssueHistoryModel } from './issueHistory.model.js';

function extractCookie(setCookie: string[] | undefined, name: string): string {
  const match = setCookie?.find((item) => item.startsWith(`${name}=`));
  return match ? (match.slice(name.length + 1).split(';')[0] ?? '') : '';
}

async function createAndLoginUser(
  app: ReturnType<typeof createApp>,
  opts: {
    name: string;
    email: string;
    role?: 'CITIZEN' | 'MODERATOR';
    isEmailVerified?: boolean;
  },
) {
  const passwordHash = await hashPassword('StrongPass!2026');
  const user = await UserModel.create({
    name: opts.name,
    email: opts.email,
    passwordHash,
    role: opts.role ?? 'CITIZEN',
    isEmailVerified: opts.isEmailVerified ?? true,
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
    userId: user._id.toString(),
    cookieHeader: `cc_access=${access}; cc_csrf=${csrf}`,
    csrf,
  };
}

describe('Phase 4 Signed Uploads, EXIF Stripping & Issue Reporting APIs', () => {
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
      IssueModel.deleteMany({}),
      IssueHistoryModel.deleteMany({}),
      CounterModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      DepartmentModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  });

  it('signs upload, strips EXIF, generates WebP thumbnail, and enforces key ownership + magic bytes', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const unverified = await createAndLoginUser(app, {
      name: 'Unverified Citizen',
      email: 'unverified@example.in',
      isEmailVerified: false,
    });
    const verifiedA = await createAndLoginUser(app, {
      name: 'Asha Citizen',
      email: 'asha.citizen@example.in',
    });
    const verifiedB = await createAndLoginUser(app, {
      name: 'Vikram Other',
      email: 'vikram@example.in',
    });

    // Unauthenticated & unverified users rejected
    const anonSign = await request(app)
      .post('/api/v1/uploads/sign')
      .send({ contentType: 'image/jpeg', sizeBytes: 1024 });
    expect(anonSign.status).toBe(403); // No CSRF cookie

    const unverifiedSign = await request(app)
      .post('/api/v1/uploads/sign')
      .set('Cookie', unverified.cookieHeader)
      .set('X-CSRF-Token', unverified.csrf)
      .send({ contentType: 'image/jpeg', sizeBytes: 1024 });
    expect(unverifiedSign.status).toBe(403);

    // Owner signs an upload URL
    const signRes = await request(app)
      .post('/api/v1/uploads/sign')
      .set('Cookie', verifiedA.cookieHeader)
      .set('X-CSRF-Token', verifiedA.csrf)
      .send({ contentType: 'image/jpeg', sizeBytes: 50_000 });
    expect(signRes.status).toBe(200);
    const { objectKey, uploadUrl } = signRes.body as { objectKey: string; uploadUrl: string };
    expect(
      objectKey.startsWith(`pending/issues/${new Date().getUTCFullYear()}/${verifiedA.userId}/`),
    ).toBe(true);

    // Tampered signature must fail
    const badPut = await request(app)
      .put(`${uploadUrl}tampered`)
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from('fake'));
    expect(badPut.status).toBe(403);

    // Create a real JPEG with embedded EXIF tags
    const exifJpeg = await sharp({
      create: {
        width: 900,
        height: 600,
        channels: 3,
        background: { r: 200, g: 120, b: 60 },
      },
    })
      .jpeg({ quality: 85 })
      .withMetadata({
        exif: {
          IFD0: {
            Make: 'CivicTestCamera',
            Model: 'Tracker-1',
          },
        },
      })
      .toBuffer();

    const putRes = await request(app)
      .put(uploadUrl)
      .set('Content-Type', 'image/jpeg')
      .send(exifJpeg);
    expect(putRes.status).toBe(200);
    await request(app).get(`/api/v1/uploads/objects/${objectKey}`).expect(404);

    // Another user cannot verify someone else's objectKey (IDOR / prefix check)
    const hijackVerify = await request(app)
      .post('/api/v1/uploads/verify')
      .set('Cookie', verifiedB.cookieHeader)
      .set('X-CSRF-Token', verifiedB.csrf)
      .send({ objectKey });
    expect(hijackVerify.status).toBe(403);

    // Owner verifies: converts to WebP, strips EXIF, creates <= 400px thumb
    const verifyRes = await request(app)
      .post('/api/v1/uploads/verify')
      .set('Cookie', verifiedA.cookieHeader)
      .set('X-CSRF-Token', verifiedA.csrf)
      .send({ objectKey });
    expect(verifyRes.status).toBe(200);
    const { image } = verifyRes.body as {
      image: { objectKey: string; url: string; thumbUrl: string; exifPresent: boolean };
    };
    expect(image.exifPresent).toBe(true);
    expect(image.objectKey.endsWith('.webp')).toBe(true);
    expect(image.objectKey).toBe(objectKey.replace(/^pending\//, '').replace(/\.jpg$/, '.webp'));

    const imgGet = await request(app).get(image.url);
    expect(imgGet.status).toBe(200);
    expect(imgGet.headers['x-content-type-options']).toBe('nosniff');
    const cleanMeta = await sharp(imgGet.body as Buffer).metadata();
    expect(cleanMeta.format).toBe('webp');
    expect(cleanMeta.exif).toBeUndefined();

    const thumbGet = await request(app).get(image.thumbUrl);
    expect(thumbGet.status).toBe(200);
    const thumbMeta = await sharp(thumbGet.body as Buffer).metadata();
    expect(thumbMeta.format).toBe('webp');
    expect(thumbMeta.width).toBeLessThanOrEqual(400);

    // Spoofed file claiming to be image/png fails magic bytes and is purged
    const spoofSign = await request(app)
      .post('/api/v1/uploads/sign')
      .set('Cookie', verifiedA.cookieHeader)
      .set('X-CSRF-Token', verifiedA.csrf)
      .send({ contentType: 'image/png', sizeBytes: 128 });
    const spoofBody = spoofSign.body as { objectKey: string; uploadUrl: string };
    await request(app)
      .put(spoofBody.uploadUrl)
      .set('Content-Type', 'image/png')
      .send(Buffer.from('<script>alert(1)</script>'));

    const spoofVerify = await request(app)
      .post('/api/v1/uploads/verify')
      .set('Cookie', verifiedA.cookieHeader)
      .set('X-CSRF-Token', verifiedA.csrf)
      .send({ objectKey: spoofBody.objectKey });
    expect(spoofVerify.status).toBe(400);
    expect((spoofVerify.body as { error: { code: string } }).error.code).toBe(
      'INVALID_IMAGE_CONTENT',
    );

    const deletedRaw = await request(app).get(`/api/v1/uploads/objects/${spoofBody.objectKey}`);
    expect(deletedRaw.status).toBe(404);
  });

  it('serves processed photos from a private storage adapter across app instances', async () => {
    const backingStore = createMemoryStorageAdapter('test-only-key');
    const storage = { ...backingStore, isLocalMemory: false };
    const key = 'issues/2026/test-user/test-photo.webp';
    const photo = await sharp({
      create: { width: 2, height: 2, channels: 3, background: 'white' },
    })
      .webp()
      .toBuffer();
    await storage.putObject(`pending/${key}`, photo, 'image/webp');
    await storage.putObject(key, photo, 'image/webp');

    const app = createApp({ enableHttpLogs: false, mailer, storage });
    const restartedApp = createApp({ enableHttpLogs: false, mailer, storage });
    await request(app)
      .get(storage.getPublicUrl(`pending/${key}`))
      .expect(404);
    const served = await request(restartedApp).get(storage.getPublicUrl(key)).expect(200);
    expect(served.headers['content-type']).toBe('image/webp');
    expect(served.body).toEqual(photo);
  });

  it('creates issues with sequential publicIds, geo-routing, privacy projection, and owner views', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const unverified = await createAndLoginUser(app, {
      name: 'Unverified Reporter',
      email: 'pending@example.in',
      isEmailVerified: false,
    });
    const asha = await createAndLoginUser(app, {
      name: 'Asha Devi',
      email: 'asha.secret@example.in',
    });
    const kabir = await createAndLoginUser(app, {
      name: 'Kabir Kumar',
      email: 'kabir.secret@example.in',
    });
    const moderator = await createAndLoginUser(app, {
      name: 'Mod Sharma',
      email: 'mod@example.in',
      role: 'MODERATOR',
    });

    // Unverified citizen blocked from reporting
    const blockedCreate = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', unverified.cookieHeader)
      .set('X-CSRF-Token', unverified.csrf)
      .send({
        title: 'Broken culvert near market',
        description: 'Deep hole on the side lane creating hazard for cyclists.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        coordinates: [77.5946, 12.9716],
        locationSource: 'MANUAL_PIN',
        address: { locality: 'MG Road', pincode: '560001' },
        images: [],
      });
    expect(blockedCreate.status).toBe(403);

    // Upload image as Asha
    const signRes = await request(app)
      .post('/api/v1/uploads/sign')
      .set('Cookie', asha.cookieHeader)
      .set('X-CSRF-Token', asha.csrf)
      .send({ contentType: 'image/png', sizeBytes: 1024 });
    const signData = signRes.body as { objectKey: string; uploadUrl: string };
    const pngBuf = await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 60, g: 130, b: 200 } },
    })
      .png()
      .toBuffer();
    await request(app).put(signData.uploadUrl).set('Content-Type', 'image/png').send(pngBuf);
    const verRes = await request(app)
      .post('/api/v1/uploads/verify')
      .set('Cookie', asha.cookieHeader)
      .set('X-CSRF-Token', asha.csrf)
      .send({ objectKey: signData.objectKey });
    const verifiedImg = (
      verRes.body as {
        image: { objectKey: string; url: string; thumbUrl: string; exifPresent: boolean };
      }
    ).image;

    // 1. Bengaluru Ward 111 issue -> routed to active Bengaluru authority
    const blrCreate = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', asha.cookieHeader)
      .set('X-CSRF-Token', asha.csrf)
      .send({
        title: 'Large pothole outside metro gate',
        description: 'Waterlogged pothole near the pedestrian crossing causing daily accidents.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        coordinates: [77.5946, 12.9716],
        locationAccuracyM: 12,
        locationSource: 'GPS',
        address: { locality: 'Church Street', pincode: '560001' },
        images: [verifiedImg],
        anonymousDisplay: false,
      });
    expect(blrCreate.status).toBe(201);
    const issue1 = (blrCreate.body as { issue: PublicIssueDetail }).issue;
    expect(issue1.publicId).toMatch(/^CC-\d{4}-000001$/);
    expect(issue1.routingStatus).toBe('AUTHORITY_ACTIVE');
    expect(issue1.authority?.name).toBe('Bengaluru Civic Demo Authority');
    expect(issue1.departmentName).toBe('Roads & Streetlights Division');
    expect(issue1.slaDueAt).not.toBeNull();
    expect(issue1.reporter).toEqual({ displayName: 'Asha', isAnonymous: false });
    expect(issue1.history).toHaveLength(1);
    expect(issue1.history[0]?.to).toBe('SUBMITTED');

    // 2. Patna issue (anonymousDisplay: true) -> NO_AUTHORITY_ONBOARDED
    const patCreate = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', kabir.cookieHeader)
      .set('X-CSRF-Token', kabir.csrf)
      .send({
        title: 'Uncollected garbage heap near school gate',
        description: 'Solid waste has piled up for 5 days along the main boundary wall.',
        category: 'WASTE_SANITATION',
        severity: 'MEDIUM',
        coordinates: [85.1376, 25.5941],
        locationSource: 'MANUAL_PIN',
        address: { locality: 'Boring Road' },
        images: [],
        anonymousDisplay: true,
      });
    expect(patCreate.status).toBe(201);
    const issue2 = (patCreate.body as { issue: PublicIssueDetail }).issue;
    expect(issue2.publicId).toMatch(/^CC-\d{4}-000002$/);
    expect(issue2.routingStatus).toBe('NO_AUTHORITY_ONBOARDED');
    expect(issue2.authority).toBeNull();
    expect(issue2.slaDueAt).toBeNull();
    expect(issue2.reporter).toEqual({ displayName: 'Anonymous', isAnonymous: true });

    // Public list + filter + strict PII & internal field stripping
    const listRes = await request(app).get('/api/v1/issues?category=ROADS_POTHOLES');
    expect(listRes.status).toBe(200);
    const listBody = listRes.body as { items: PublicIssueSummary[]; total: number };
    expect(listBody.total).toBe(1);
    expect(listBody.items[0]?.publicId).toBe(issue1.publicId);
    const serializedList = JSON.stringify(listBody);
    expect(serializedList).not.toContain('asha.secret@example.in');
    expect(serializedList).not.toContain('Devi'); // First name only
    expect(serializedList).not.toContain('objectKey');

    // Detail lookup by publicId and Mongo ObjectId
    const byPublicId = await request(app).get(`/api/v1/issues/${issue1.publicId}`);
    expect(byPublicId.status).toBe(200);
    expect((byPublicId.body as { issue: PublicIssueDetail }).issue.history).toHaveLength(1);

    const byObjectId = await request(app).get(`/api/v1/issues/${issue2.id}`);
    expect(byObjectId.status).toBe(200);

    // Owner view /me/issues only shows current user's reports
    const ashaMine = await request(app).get('/api/v1/me/issues').set('Cookie', asha.cookieHeader);
    expect(ashaMine.status).toBe(200);
    const mineItems = (ashaMine.body as { items: PublicIssueSummary[]; total: number }).items;
    expect(mineItems).toHaveLength(1);
    expect(mineItems[0]?.publicId).toBe(issue1.publicId);

    // Hidden report visibility enforcement (404 to public/other, 200 to reporter or moderator)
    await IssueModel.updateOne({ _id: issue2.id }, { visibility: 'HIDDEN_PENDING_REVIEW' });
    const publicHidden = await request(app).get(`/api/v1/issues/${issue2.publicId}`);
    expect(publicHidden.status).toBe(404);
    const otherHidden = await request(app)
      .get(`/api/v1/issues/${issue2.publicId}`)
      .set('Cookie', asha.cookieHeader);
    expect(otherHidden.status).toBe(404);
    const ownerHidden = await request(app)
      .get(`/api/v1/issues/${issue2.publicId}`)
      .set('Cookie', kabir.cookieHeader);
    expect(ownerHidden.status).toBe(200);
    const modHidden = await request(app)
      .get(`/api/v1/issues/${issue2.publicId}`)
      .set('Cookie', moderator.cookieHeader);
    expect(modHidden.status).toBe(200);
  });

  it('enforces per-user issue creation rate limits independently of IP', async () => {
    const app = createApp({
      enableHttpLogs: false,
      mailer,
      rateLimitConfig: { issueCreateMax: 1, windowMs: 60_000 },
    });
    const user1 = await createAndLoginUser(app, { name: 'Rate One', email: 'rate1@example.in' });
    const user2 = await createAndLoginUser(app, { name: 'Rate Two', email: 'rate2@example.in' });

    const payload = {
      title: 'Streetlight dark near bus stand',
      description: 'Four consecutive street lights have been off for the entire week.',
      category: 'STREETLIGHTS',
      severity: 'MEDIUM',
      coordinates: [77.5946, 12.9716],
      locationSource: 'MANUAL_PIN',
      address: {},
      images: [],
    };

    const first = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', user1.cookieHeader)
      .set('X-CSRF-Token', user1.csrf)
      .send(payload);
    expect(first.status).toBe(201);

    const secondSameUser = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', user1.cookieHeader)
      .set('X-CSRF-Token', user1.csrf)
      .send(payload);
    expect(secondSameUser.status).toBe(429);

    const otherUser = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', user2.cookieHeader)
      .set('X-CSRF-Token', user2.csrf)
      .send(payload);
    expect(otherUser.status).toBe(201);
  });
});
