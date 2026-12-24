import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ModerationQueueResponse, PublicIssueDetail, Role } from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuditLogModel } from '../audit/auditLog.model.js';
import { RefreshTokenModel } from '../auth/refreshToken.model.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { CommentModel } from '../issues/comment.model.js';
import { IssueModel } from '../issues/issue.model.js';
import { UserModel } from '../users/user.model.js';
import { AbuseReportModel } from './report.model.js';

function extractCookie(setCookie: string[] | undefined, name: string): string {
  const match = setCookie?.find((item) => item.startsWith(`${name}=`));
  return match ? (match.slice(name.length + 1).split(';')[0] ?? '') : '';
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  opts: { name: string; email: string; role: Role },
) {
  const passwordHash = await hashPassword('StrongPass!2026');
  const user = await UserModel.create({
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

  return {
    id: user._id.toString(),
    cookieHeader: `cc_access=${access}; cc_csrf=${csrf}`,
    csrf,
  };
}

describe('Phase 9 Hardening — CSP, security.txt, CAPTCHA & Moderation Queue', () => {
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
      AbuseReportModel.deleteMany({}),
      CommentModel.deleteMany({}),
      IssueModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      RefreshTokenModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  });

  it('serves tuned CSP headers, disables X-Powered-By, and publishes security.txt', async () => {
    const app = createApp({
      enableHttpLogs: false,
      securityContactEmail: 'sec@civicconnect.example.in',
      uploadEndpoint: 'https://objects.example.invalid/bucket',
    });

    const secTxt = await request(app).get('/.well-known/security.txt');
    expect(secTxt.status).toBe(200);
    expect(secTxt.text).toContain('Contact: mailto:sec@civicconnect.example.in');
    expect(secTxt.text).toContain('Preferred-Languages: en, hi');
    const expiry = secTxt.text.match(/^Expires: (.+)$/m)?.[1];
    expect(Date.parse(expiry ?? '')).toBeGreaterThan(Date.now());
    await request(createApp({ enableHttpLogs: false }))
      .get('/.well-known/security.txt')
      .expect(404);

    const health = await request(app).get('/api/v1/health');
    expect(health.headers['x-powered-by']).toBeUndefined();
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['content-security-policy']).toContain("default-src 'self'");
    expect(health.headers['content-security-policy']).toMatch(
      /connect-src [^;]*https:\/\/objects\.example\.invalid(?: |;)/,
    );
    expect(health.headers['content-security-policy']).toContain('https://tiles.openfreemap.org');
  });

  it('enforces CAPTCHA middleware when provider=turnstile is enabled', async () => {
    const app = createApp({
      enableHttpLogs: false,
      mailer: new MemoryMailer(),
      captchaConfig: {
        provider: 'turnstile',
        verifyFn: (token) => Promise.resolve({ success: token === 'valid-human-token' }),
      },
    });

    const csrfRes = await request(app).get('/api/v1/auth/csrf');
    const csrf = extractCookie(csrfRes.headers['set-cookie'] as string[] | undefined, 'cc_csrf');

    // Missing token -> 400 CAPTCHA_FAILED
    const missing = await request(app)
      .post('/api/v1/auth/register')
      .set('Cookie', `cc_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Bot',
        email: 'bot@example.in',
        password: 'StrongPassword123',
        acceptTerms: true,
        confirmAge18Plus: true,
      });
    expect(missing.status).toBe(400);
    expect((missing.body as { error: { code: string } }).error.code).toBe('CAPTCHA_FAILED');

    // Invalid token -> 400 CAPTCHA_FAILED
    const bad = await request(app)
      .post('/api/v1/auth/register')
      .set('Cookie', `cc_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .set('X-Captcha-Token', 'invalid-token')
      .send({
        name: 'Bot',
        email: 'bot@example.in',
        password: 'StrongPassword123',
        acceptTerms: true,
        confirmAge18Plus: true,
      });
    expect(bad.status).toBe(400);

    // Valid token -> passes through
    const ok = await request(app)
      .post('/api/v1/auth/register')
      .set('Cookie', `cc_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .set('X-Captcha-Token', 'valid-human-token')
      .send({
        name: 'Human User',
        email: 'human@example.in',
        password: 'StrongPassword123',
        acceptTerms: true,
        confirmAge18Plus: true,
      });
    expect(ok.status).toBe(201);
  });

  it('handles abuse reporting, duplicate prevention, moderation RBAC, hide/restore, and user suspension', async () => {
    const app = createApp({ enableHttpLogs: false, mailer: new MemoryMailer() });
    const [author, reporter, moderator] = await Promise.all([
      loginAs(app, { name: 'Author', email: 'author-m@example.in', role: 'CITIZEN' }),
      loginAs(app, { name: 'Reporter', email: 'rep-m@example.in', role: 'CITIZEN' }),
      loginAs(app, { name: 'Mod', email: 'mod-m@example.in', role: 'MODERATOR' }),
    ]);

    const issueRes = await request(app)
      .post('/api/v1/issues')
      .set('Cookie', author.cookieHeader)
      .set('X-CSRF-Token', author.csrf)
      .send({
        title: 'Suspicious spam advertisement posted',
        description: 'Contains irrelevant commercial link violating guidelines.',
        category: 'OTHER',
        severity: 'LOW',
        coordinates: [77.5946, 12.9716],
        locationSource: 'MANUAL_PIN',
        address: {},
        images: [],
      });
    const issue = (issueRes.body as { issue: PublicIssueDetail }).issue;

    // Reporter flags issue
    const flagRes = await request(app)
      .post('/api/v1/reports')
      .set('Cookie', reporter.cookieHeader)
      .set('X-CSRF-Token', reporter.csrf)
      .send({
        targetType: 'ISSUE',
        targetId: issue.publicId,
        reason: 'SPAM_OR_SCAM',
        details: 'Commercial spam link',
      });
    expect(flagRes.status).toBe(201);
    const reportId = (flagRes.body as { report: { id: string } }).report.id;

    // Duplicate pending flag rejected
    const dupFlag = await request(app)
      .post('/api/v1/reports')
      .set('Cookie', reporter.cookieHeader)
      .set('X-CSRF-Token', reporter.csrf)
      .send({
        targetType: 'ISSUE',
        targetId: issue.publicId,
        reason: 'SPAM_OR_SCAM',
      });
    expect(dupFlag.status).toBe(409);

    // Citizen denied moderation queue & decision
    const citQueue = await request(app)
      .get('/api/v1/moderation/queue')
      .set('Cookie', reporter.cookieHeader);
    expect(citQueue.status).toBe(403);

    const citDecide = await request(app)
      .post(`/api/v1/moderation/${reportId}/decision`)
      .set('Cookie', reporter.cookieHeader)
      .set('X-CSRF-Token', reporter.csrf)
      .send({ action: 'HIDE_CONTENT' });
    expect(citDecide.status).toBe(403);

    // Moderator lists queue
    const modQueue = await request(app)
      .get('/api/v1/moderation/queue?status=PENDING')
      .set('Cookie', moderator.cookieHeader);
    expect(modQueue.status).toBe(200);
    expect((modQueue.body as ModerationQueueResponse).items).toHaveLength(1);

    // HIDE_CONTENT removes issue from public reads (404)
    const hideRes = await request(app)
      .post(`/api/v1/moderation/${reportId}/decision`)
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'HIDE_CONTENT', note: 'Hidden pending review' });
    expect(hideRes.status).toBe(200);
    const publicHidden = await request(app).get(`/api/v1/issues/${issue.publicId}`);
    expect(publicHidden.status).toBe(404);

    // RESTORE_CONTENT returns issue to public visibility
    const restoreRes = await request(app)
      .post(`/api/v1/moderation/${reportId}/decision`)
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'RESTORE_CONTENT', note: 'False positive' });
    expect(restoreRes.status).toBe(200);
    const publicRestored = await request(app).get(`/api/v1/issues/${issue.publicId}`);
    expect(publicRestored.status).toBe(200);

    // SUSPEND_USER disables author and revokes active refresh sessions
    const suspendRes = await request(app)
      .post(`/api/v1/moderation/${reportId}/decision`)
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'SUSPEND_USER', note: 'Repeated abuse' });
    expect(suspendRes.status).toBe(200);

    const updatedAuthor = await UserModel.findById(author.id).exec();
    expect(updatedAuthor?.isActive).toBe(false);
    const activeTokens = await RefreshTokenModel.countDocuments({
      userId: author.id,
      revokedAt: null,
    });
    expect(activeTokens).toBe(0);
    expect(await AuditLogModel.countDocuments({ action: 'MODERATION_SUSPEND_USER' })).toBe(1);

    // Comment moderation + dismiss + invalid/missing report + self-suspend guard
    const commentDoc = await CommentModel.create({
      issueId: issue.id,
      userId: moderator.id,
      authorFirstName: 'Mod',
      authorRole: 'MODERATOR',
      body: 'Flagged test comment body',
      kind: 'PUBLIC',
      attachments: [],
    });
    const commentFlag = await request(app)
      .post('/api/v1/reports')
      .set('Cookie', reporter.cookieHeader)
      .set('X-CSRF-Token', reporter.csrf)
      .send({
        targetType: 'COMMENT',
        targetId: commentDoc._id.toString(),
        reason: 'PERSONAL_ATTACK',
      });
    expect(commentFlag.status).toBe(201);
    const commentReportId = (commentFlag.body as { report: { id: string } }).report.id;

    const selfSuspend = await request(app)
      .post(`/api/v1/moderation/${commentReportId}/decision`)
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'SUSPEND_USER' });
    expect(selfSuspend.status).toBe(409);

    const dismissRes = await request(app)
      .post(`/api/v1/moderation/${commentReportId}/decision`)
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'DISMISS', note: 'Reviewed ok' });
    expect(dismissRes.status).toBe(200);

    const hideCommentRes = await request(app)
      .post(`/api/v1/moderation/${commentReportId}/decision`)
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'HIDE_CONTENT' });
    expect(hideCommentRes.status).toBe(200);
    expect(await CommentModel.findById(commentDoc._id).exec()).toBeNull();

    const badTarget = await request(app)
      .post('/api/v1/reports')
      .set('Cookie', reporter.cookieHeader)
      .set('X-CSRF-Token', reporter.csrf)
      .send({ targetType: 'COMMENT', targetId: 'invalid-id', reason: 'OTHER' });
    expect(badTarget.status).toBe(404);

    const badModId = await request(app)
      .post('/api/v1/moderation/not-an-id/decision')
      .set('Cookie', moderator.cookieHeader)
      .set('X-CSRF-Token', moderator.csrf)
      .send({ action: 'DISMISS' });
    expect(badModId.status).toBe(404);
  });
});
