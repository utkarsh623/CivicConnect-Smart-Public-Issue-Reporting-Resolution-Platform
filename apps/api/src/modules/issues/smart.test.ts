import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SCORING_CONFIG,
  type DuplicateCandidate,
  type PublicIssueDetail,
  type Role,
  type UpvoteResponse,
} from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { clearScoringConfigCache } from '../config/scoringConfig.service.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { UserModel } from '../users/user.model.js';
import { computeTextSimilarity, normalizeAndTokenize } from './duplicate.service.js';
import { IssueModel } from './issue.model.js';
import { IssueHistoryModel } from './issueHistory.model.js';
import { computePriorityScore, recomputeOpenIssuePriorities } from './priority.service.js';
import { UpvoteModel } from './upvote.model.js';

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
    isEmailVerified?: boolean;
    authorityId?: string | null;
  },
) {
  const passwordHash = await hashPassword('StrongPass!2026');
  const user = await UserModel.create({
    name: opts.name,
    email: opts.email,
    passwordHash,
    role: opts.role,
    authorityId: opts.authorityId ?? null,
    isEmailVerified: opts.isEmailVerified ?? true,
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

describe('Phase 8 Priority Scoring, Duplicate Detection (EN/HI), Upvotes & Cluster Merge', () => {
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
    clearScoringConfigCache();
    await Promise.all([
      UpvoteModel.deleteMany({}),
      IssueModel.deleteMany({}),
      IssueHistoryModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  });

  it('computes priority score breakdown with log-scaled affected count and SLA waiting time', () => {
    const start = new Date('2026-12-01T00:00:00Z');
    const due = new Date('2026-12-02T00:00:00Z');
    const halfWay = new Date('2026-12-01T12:00:00Z');

    const fresh = computePriorityScore(
      {
        severity: 'CRITICAL',
        category: 'PUBLIC_SAFETY_HAZARD',
        affectedCount: 1,
        createdAt: start,
        slaDueAt: due,
      },
      DEFAULT_SCORING_CONFIG,
      start,
    );
    expect(fresh.severity).toBe(100);
    expect(fresh.impact).toBe(95);
    expect(fresh.affected).toBe(25);
    expect(fresh.time).toBe(0);
    // 0.4*100 + 0.3*95 + 0.2*25 + 0.1*0 = 73.5 -> 74
    expect(fresh.score).toBe(74);

    const escalated = computePriorityScore(
      {
        severity: 'CRITICAL',
        category: 'PUBLIC_SAFETY_HAZARD',
        affectedCount: 15,
        createdAt: start,
        slaDueAt: due,
      },
      DEFAULT_SCORING_CONFIG,
      halfWay,
    );
    expect(escalated.affected).toBe(100);
    expect(escalated.time).toBe(50);
    expect(escalated.score).toBe(94);
  });

  it('tokenizes English and Hindi Devanagari words with matras intact', () => {
    const hiTokens = normalizeAndTokenize('मुख्य सड़क पर बड़ा गड्ढा है');
    expect(hiTokens).toContain('सड़क');
    expect(hiTokens).toContain('गड्ढा');
    expect(hiTokens).not.toContain('है');

    const simHi = computeTextSimilarity(
      'मुख्य सड़क पर बड़ा गड्ढा पानी भरा',
      'मुख्य सड़क गहरा गड्ढा और पानी',
    );
    expect(simHi).toBeGreaterThan(0.4);

    const simEn = computeTextSimilarity(
      'Deep pothole near metro gate entrance',
      'Deep pothole outside metro gate',
    );
    expect(simEn).toBeGreaterThan(0.4);
  });

  it('enforces duplicate fixtures (same, 80m apart, different category, Hindi) without auto-merging', async () => {
    const app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });
    const citizen = await loginAs(app, {
      name: 'Priya',
      email: 'priya@example.in',
      role: 'CITIZEN',
    });

    // Master pothole at Bengaluru center
    const masterRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Large pothole near MG Road metro entrance',
        description: 'Deep pothole causing traffic slowdown near metro gate.',
        category: 'ROADS_POTHOLES',
        severity: 'HIGH',
        coordinates: [77.5946, 12.9716],
        locationSource: 'MANUAL_PIN',
        address: {},
        images: [],
      });
    expect(masterRes.status).toBe(201);
    const master = (masterRes.body as { issue: PublicIssueDetail }).issue;

    // 1. Same pothole (~8m away, matching text & category) -> flagged as strong match
    const sameCheck = await request(app)
      .post('/api/v1/issues/check-duplicates')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Large pothole near MG Road metro entrance',
        description: 'Traffic slowed by pothole at metro gate.',
        category: 'ROADS_POTHOLES',
        coordinates: [77.59467, 12.97162],
      });
    expect(sameCheck.status).toBe(200);
    const sameCandidates = (sameCheck.body as { candidates: DuplicateCandidate[] }).candidates;
    expect(sameCandidates).toHaveLength(1);
    expect(sameCandidates[0]?.publicId).toBe(master.publicId);
    expect(sameCandidates[0]?.isStrongMatch).toBe(true);

    // 2. Two potholes ~80m apart -> beyond 30m default radius -> NOT flagged
    const farCheck = await request(app)
      .post('/api/v1/issues/check-duplicates')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Large pothole near MG Road metro entrance',
        description: 'Deep pothole causing traffic slowdown.',
        category: 'ROADS_POTHOLES',
        coordinates: [77.5954, 12.9716],
      });
    expect(farCheck.status).toBe(200);
    expect((farCheck.body as { candidates: DuplicateCandidate[] }).candidates).toHaveLength(0);

    // 3. Same exact spot, different category -> NOT flagged
    const diffCatCheck = await request(app)
      .post('/api/v1/issues/check-duplicates')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Large pothole near MG Road metro entrance',
        description: 'Dark street near the same spot.',
        category: 'STREETLIGHTS',
        coordinates: [77.5946, 12.9716],
      });
    expect(diffCatCheck.status).toBe(200);
    expect((diffCatCheck.body as { candidates: DuplicateCandidate[] }).candidates).toHaveLength(0);

    // 4. Creating the duplicate report still succeeds (never auto-merges) and attaches possibleDuplicates
    const dupCreateRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'Large pothole near MG Road metro gate',
        description: 'Same deep pothole near MG Road metro entrance.',
        category: 'ROADS_POTHOLES',
        severity: 'MEDIUM',
        coordinates: [77.59465, 12.97161],
        locationSource: 'MANUAL_PIN',
        address: {},
        images: [],
      });
    expect(dupCreateRes.status).toBe(201);
    const dupIssue = (dupCreateRes.body as { issue: PublicIssueDetail }).issue;
    expect(dupIssue.status).toBe('SUBMITTED');
    expect(dupIssue.possibleDuplicates?.[0]?.publicId).toBe(master.publicId);

    // 5. Hindi Devanagari duplicate detection
    const hiMaster = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'मुख्य सड़क पर बड़ा गड्ढा और पानी भराव',
        description: 'बाजार रोड के पास सड़क पर गहरा गड्ढा है जिससे खतरा है।',
        category: 'WATER_SUPPLY',
        severity: 'HIGH',
        coordinates: [77.61, 12.98],
        locationSource: 'MANUAL_PIN',
        address: {},
        images: [],
      });
    expect(hiMaster.status).toBe(201);
    const hiCheck = await request(app)
      .post('/api/v1/issues/check-duplicates')
      .set('Cookie', citizen.cookieHeader)
      .set('X-CSRF-Token', citizen.csrf)
      .send({
        title: 'मुख्य सड़क बड़ा गड्ढा पानी भराव',
        description: 'बाजार रोड पास गहरा गड्ढा',
        category: 'WATER_SUPPLY',
        coordinates: [77.6101, 12.9801],
      });
    expect((hiCheck.body as { candidates: DuplicateCandidate[] }).candidates.length).toBe(1);
  });

  it('handles atomic upvotes, idempotency, unverified 403, and duplicate cluster merging', async () => {
    const blrAuth = await AuthorityModel.findOne({ name: 'Bengaluru Civic Demo Authority' }).exec();
    const app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });

    const [owner, voter1, voter2, unverified, manager] = await Promise.all([
      loginAs(app, { name: 'Owner', email: 'owner@example.in', role: 'CITIZEN' }),
      loginAs(app, { name: 'Voter1', email: 'v1@example.in', role: 'CITIZEN' }),
      loginAs(app, { name: 'Voter2', email: 'v2@example.in', role: 'CITIZEN' }),
      loginAs(app, {
        name: 'Unver',
        email: 'unver@example.in',
        role: 'CITIZEN',
        isEmailVerified: false,
      }),
      loginAs(app, {
        name: 'Mgr',
        email: 'mgr@blr.example.in',
        role: 'DEPARTMENT_MANAGER',
        authorityId: blrAuth!._id.toString(),
      }),
    ]);

    const masterRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', owner.cookieHeader)
      .set('X-CSRF-Token', owner.csrf)
      .send({
        title: 'Broken main road water pipe leaking continuously',
        description: 'Clean drinking water wasting on the junction road all morning.',
        category: 'WATER_SUPPLY',
        severity: 'HIGH',
        coordinates: [77.5946, 12.9716],
        locationSource: 'MANUAL_PIN',
        address: {},
        images: [],
      });
    const master = (masterRes.body as { issue: PublicIssueDetail }).issue;

    const dupRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', voter2.cookieHeader)
      .set('X-CSRF-Token', voter2.csrf)
      .send({
        title: 'Water pipe leaking near main junction',
        description: 'Same drinking water leak on junction road.',
        category: 'WATER_SUPPLY',
        severity: 'MEDIUM',
        coordinates: [77.59465, 12.97161],
        locationSource: 'MANUAL_PIN',
        address: {},
        images: [],
      });
    const dup = (dupRes.body as { issue: PublicIssueDetail }).issue;

    // Unverified user blocked
    const badVote = await request(app)
      .post(`/api/v1/issues/${master.publicId}/upvote`)
      .set('Cookie', unverified.cookieHeader)
      .set('X-CSRF-Token', unverified.csrf);
    expect(badVote.status).toBe(403);

    // Upvote idempotent (calling twice keeps count = 2)
    const vote1 = await request(app)
      .post(`/api/v1/issues/${master.publicId}/upvote`)
      .set('Cookie', voter1.cookieHeader)
      .set('X-CSRF-Token', voter1.csrf);
    expect(vote1.status).toBe(200);
    expect((vote1.body as UpvoteResponse).affectedCount).toBe(2);
    expect((vote1.body as UpvoteResponse).priorityScore).toBeGreaterThanOrEqual(
      master.priorityScore,
    );

    const vote1Repeat = await request(app)
      .post(`/api/v1/issues/${master.publicId}/upvote`)
      .set('Cookie', voter1.cookieHeader)
      .set('X-CSRF-Token', voter1.csrf);
    expect((vote1Repeat.body as UpvoteResponse).affectedCount).toBe(2);

    // Confirm duplicate merges voter2 (as reporter) into master cluster & increments affectedCount
    await request(app)
      .patch(`/api/v1/issues/${dup.publicId}/status`)
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({ to: 'UNDER_REVIEW' });

    const mergeRes = await request(app)
      .patch(`/api/v1/issues/${dup.publicId}/status`)
      .set('Cookie', manager.cookieHeader)
      .set('X-CSRF-Token', manager.csrf)
      .send({ to: 'DUPLICATE', masterIssueId: master.publicId, remarks: 'Same pipe burst' });
    expect(mergeRes.status).toBe(200);

    const masterAfter = await request(app)
      .get(`/api/v1/issues/${master.publicId}`)
      .set('Cookie', voter1.cookieHeader);
    const detail = (masterAfter.body as { issue: PublicIssueDetail }).issue;
    expect(detail.hasUpvoted).toBe(true);
    expect(detail.clusterSize).toBe(2);
    expect(detail.affectedCount).toBe(3);

    // Remove upvote works cleanly
    const unvote = await request(app)
      .delete(`/api/v1/issues/${master.publicId}/upvote`)
      .set('Cookie', voter1.cookieHeader)
      .set('X-CSRF-Token', voter1.csrf);
    expect((unvote.body as UpvoteResponse).hasUpvoted).toBe(false);
    expect((unvote.body as UpvoteResponse).affectedCount).toBe(2);

    // Recompute job runs cleanly against older issues (bypass Mongoose timestamps guard)
    await IssueModel.collection.updateOne(
      { _id: (await IssueModel.findById(master.id).exec())!._id },
      { $set: { createdAt: new Date(Date.now() - 48 * 3600_000) } },
    );
    const recomputed = await recomputeOpenIssuePriorities();
    expect(recomputed).toBeGreaterThanOrEqual(1);
  });
});
