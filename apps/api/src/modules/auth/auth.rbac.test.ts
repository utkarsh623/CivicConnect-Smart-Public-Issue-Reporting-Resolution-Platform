import { randomBytes } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { AuditLogModel } from '../audit/auditLog.model.js';
import { bootstrapAdmin } from '../admin/bootstrap.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { UserModel } from '../users/user.model.js';
import { ActionTokenModel } from './actionToken.model.js';
import { RefreshTokenModel } from './refreshToken.model.js';

function extractCookieValue(setCookie: string[] | undefined, name: string): string | undefined {
  if (!setCookie) return undefined;
  const match = setCookie.find((entry) => entry.startsWith(`${name}=`));
  if (!match) return undefined;
  return match.slice(name.length + 1).split(';')[0];
}

function buildCookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .filter(([, val]) => val.length > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function updateJar(jar: Record<string, string>, setCookie: string[] | undefined): void {
  if (!setCookie) return;
  for (const name of ['cc_access', 'cc_refresh', 'cc_csrf']) {
    const val = extractCookieValue(setCookie, name);
    if (val !== undefined) {
      if (val === '') {
        delete jar[name];
      } else {
        jar[name] = val;
      }
    }
  }
}

describe('Phase 2 Auth, CSRF, Rotation, Lockout, IDOR & 6-Role RBAC Matrix', () => {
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
      UserModel.deleteMany({}),
      RefreshTokenModel.deleteMany({}),
      ActionTokenModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
    ]);
  });

  it('bootstraps only the named verified active account and stops once an admin exists', async () => {
    const fields = {
      name: 'Owner',
      passwordHash: 'test-only',
      consent: { termsVersion: '1', privacyVersion: '1', at: new Date() },
    };
    const user = await UserModel.create({ ...fields, email: 'owner@example.in' });
    const other = await UserModel.create({
      ...fields,
      email: 'second@example.in',
      isEmailVerified: true,
    });
    const id = user._id.toString();
    expect(await bootstrapAdmin('bad')).toBe('invalid account ID');
    expect(await bootstrapAdmin(id)).toBe('account missing or ineligible');
    await UserModel.updateOne({ _id: id }, { isEmailVerified: true, isActive: false });
    expect(await bootstrapAdmin(id)).toBe('account missing or ineligible');
    await UserModel.updateOne({ _id: id }, { isActive: true });
    expect(await bootstrapAdmin(id)).toBe('admin created');
    expect(await bootstrapAdmin(other._id.toString())).toBe('admin already exists');
    expect((await UserModel.findById(id))?.role).toBe('SUPER_ADMIN');
    expect(await AuditLogModel.countDocuments({ action: 'ADMIN_BOOTSTRAPPED', targetId: id })).toBe(
      1,
    );
  });

  async function initCsrf(agent: ReturnType<typeof createApp>) {
    const jar: Record<string, string> = {};
    const csrfRes = await request(agent).get('/api/v1/auth/csrf');
    expect(csrfRes.status).toBe(200);
    updateJar(jar, csrfRes.headers['set-cookie'] as string[] | undefined);
    return jar;
  }

  async function registerUser(
    app: ReturnType<typeof createApp>,
    email: string,
    password = 'StrongPassword123',
    extra: Record<string, unknown> = {},
  ) {
    const jar = await initCsrf(app);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({
        name: 'Asha Citizen',
        email,
        password,
        locale: 'en',
        acceptTerms: true,
        confirmAge18Plus: true,
        ...extra,
      });
    updateJar(jar, res.headers['set-cookie'] as string[] | undefined);
    return { res, jar };
  }

  it('registers CITIZEN safely, blocks role escalation, hides passwordHash, and verifies email once', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });

    const weakRes = await registerUser(app, 'weak@example.in', 'short1');
    expect(weakRes.res.status).toBe(400);

    // Attempted privilege escalation in register payload must not elevate role
    const { res, jar } = await registerUser(app, 'asha@example.in', 'ValidPass1234', {
      role: 'SUPER_ADMIN',
    });
    expect(res.status).toBe(201);
    const body = res.body as {
      user: { role: string; passwordHash?: unknown; isEmailVerified: boolean };
    };
    expect(body.user.role).toBe('CITIZEN');
    expect(body.user.passwordHash).toBeUndefined();
    expect(body.user.isEmailVerified).toBe(false);

    // Extract real email verification token from MemoryMailer
    expect(mailer.sent).toHaveLength(1);
    const match = mailer.sent[0]?.text.match(/token=([^\s]+)/);
    const rawToken = decodeURIComponent(match?.[1] ?? '');
    expect(rawToken.length).toBeGreaterThan(16);

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ token: rawToken });
    expect(verifyRes.status).toBe(200);
    expect((verifyRes.body as { user: { isEmailVerified: boolean } }).user.isEmailVerified).toBe(
      true,
    );

    // Replaying single-use verification token fails
    const replayRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ token: rawToken });
    expect(replayRes.status).toBe(400);
  });

  it('rejects missing or forged CSRF tokens on state-changing routes', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const jar = await initCsrf(app);

    const noHeader = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .send({ email: 'a@b.in', password: 'ValidPass1234' });
    expect(noHeader.status).toBe(403);
    expect((noHeader.body as { error: { code: string } }).error.code).toBe('CSRF_INVALID');

    const forgedHeader = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', 'forged.signature')
      .send({ email: 'a@b.in', password: 'ValidPass1234' });
    expect(forgedHeader.status).toBe(403);
  });

  it('rejects previous signing keys and accepts a fresh login after rotation', async () => {
    const original = createApp({ enableHttpLogs: false, mailer });
    const email = 'rotation@example.invalid';
    const { res, jar } = await registerUser(original, email);
    expect(res.status).toBe(201);
    expect((await UserModel.findOne({ email }))?.consent?.privacyVersion).toBe('2026-12-r3');
    await request(original)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(jar))
      .expect(200);
    const secret = () => randomBytes(32).toString('hex');
    const next = createApp({
      enableHttpLogs: false,
      mailer,
      authConfig: {
        jwtAccessSecret: secret(),
        jwtRefreshSecret: secret(),
        csrfSecret: secret(),
      },
    });
    await request(next).get('/api/v1/auth/me').set('Cookie', buildCookieHeader(jar)).expect(401);
    const post = (path: string) =>
      request(next)
        .post('/api/v1/auth/' + path)
        .set('Cookie', buildCookieHeader(jar))
        .set('X-CSRF-Token', jar.cc_csrf ?? '');
    const credentials = { email, password: 'StrongPassword123' };
    const denied = await post('login').send(credentials).expect(403);
    expect((denied.body as { error: { code: string } }).error.code).toBe('CSRF_INVALID');
    Object.assign(jar, await initCsrf(next));
    await post('refresh').expect(401);
    const login = await post('login').send(credentials).expect(200);
    updateJar(jar, login.headers['set-cookie'] as string[] | undefined);
    await request(next).get('/api/v1/auth/me').set('Cookie', buildCookieHeader(jar)).expect(200);
    expect(mailer.sent).toHaveLength(1);
  });

  it('rotates refresh tokens and revokes entire family on reuse detection', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const { jar } = await registerUser(app, 'rotate@example.in');
    const staleRefresh = jar.cc_refresh ?? '';

    const refreshRes1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '');
    expect(refreshRes1.status).toBe(200);
    updateJar(jar, refreshRes1.headers['set-cookie'] as string[] | undefined);
    const newerRefresh = jar.cc_refresh ?? '';
    expect(newerRefresh).not.toBe(staleRefresh);

    // Replay the old refresh token -> triggers family-wide revocation
    const replayJar: Record<string, string> = { ...jar, cc_refresh: staleRefresh };
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(replayJar))
      .set('X-CSRF-Token', replayJar.cc_csrf ?? '');
    expect(reuseRes.status).toBe(401);
    expect((reuseRes.body as { error: { code: string } }).error.code).toBe('TOKEN_REUSE_DETECTED');

    // Even the newer token in the same family is now revoked
    const newerJar: Record<string, string> = { ...jar, cc_refresh: newerRefresh };
    const newerAfterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(newerJar))
      .set('X-CSRF-Token', newerJar.cc_csrf ?? '');
    expect(newerAfterReuse.status).toBe(401);
  });

  it('enforces account lockout after 5 failures and revokes sessions on password reset', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const { jar } = await registerUser(app, 'lock@example.in', 'CorrectPass123');

    for (let i = 0; i < 4; i++) {
      const fail = await request(app)
        .post('/api/v1/auth/login')
        .set('Cookie', buildCookieHeader(jar))
        .set('X-CSRF-Token', jar.cc_csrf ?? '')
        .send({ email: 'lock@example.in', password: 'WrongPassword1' });
      expect(fail.status).toBe(401);
    }

    const fifthFail = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'lock@example.in', password: 'WrongPassword1' });
    expect(fifthFail.status).toBe(423);

    // Even correct password is blocked while locked
    const lockedGoodPass = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'lock@example.in', password: 'CorrectPass123' });
    expect(lockedGoodPass.status).toBe(423);

    // Uniform forgot-password response even for unknown email
    const unknownForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'nobody@example.in' });
    expect(unknownForgot.status).toBe(200);

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'lock@example.in' });
    expect(forgotRes.status).toBe(200);

    const resetEmail = mailer.sent.find((m) => m.subject.includes('Reset'));
    const tokenMatch = resetEmail?.text.match(/token=([^\s]+)/);
    const resetToken = decodeURIComponent(tokenMatch?.[1] ?? '');

    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ token: resetToken, newPassword: 'NewStrongPass99' });
    expect(resetRes.status).toBe(200);

    // Old refresh token was revoked during password reset
    const oldRefreshCheck = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '');
    expect(oldRefreshCheck.status).toBe(401);

    // Can now log in with new password (lockout cleared)
    const freshJar = await initCsrf(app);
    const loginNew = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(freshJar))
      .set('X-CSRF-Token', freshJar.cc_csrf ?? '')
      .send({ email: 'lock@example.in', password: 'NewStrongPass99' });
    expect(loginNew.status).toBe(200);
  });

  it('strips Mongo $ / . operator keys and enforces rate limiting on auth bursts', async () => {
    const app = createApp({
      enableHttpLogs: false,
      mailer,
      rateLimitConfig: { authMax: 3, recoveryMax: 2, windowMs: 60_000 },
    });
    const jar = await initCsrf(app);

    const sqliNoSql = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: { $gt: '' }, password: 'ValidPass123' });
    expect(sqliNoSql.status).toBe(400);

    // Trigger rate limit on 4th request
    await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'a@b.in', password: 'x' });
    await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'a@b.in', password: 'x' });
    const limited = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', buildCookieHeader(jar))
      .set('X-CSRF-Token', jar.cc_csrf ?? '')
      .send({ email: 'a@b.in', password: 'x' });
    expect(limited.status).toBe(429);
  });

  it('blocks IDOR on session revocation and supports DPDP /me export & anonymization', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const userA = await registerUser(app, 'usera@example.in');
    const userB = await registerUser(app, 'userb@example.in');

    const sessionsB = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Cookie', buildCookieHeader(userB.jar));
    expect(sessionsB.status).toBe(200);
    const sessionBId = (sessionsB.body as { sessions: { id: string }[] }).sessions[0]?.id ?? '';

    // User A tries to delete User B's session -> 403 FORBIDDEN
    const idorAttempt = await request(app)
      .delete(`/api/v1/auth/sessions/${sessionBId}`)
      .set('Cookie', buildCookieHeader(userA.jar))
      .set('X-CSRF-Token', userA.jar.cc_csrf ?? '');
    expect(idorAttempt.status).toBe(403);

    // User A exports and deletes own account
    const patchRes = await request(app)
      .patch('/api/v1/me')
      .set('Cookie', buildCookieHeader(userA.jar))
      .set('X-CSRF-Token', userA.jar.cc_csrf ?? '')
      .send({ name: 'Asha Updated', locale: 'hi' });
    expect(patchRes.status).toBe(200);

    const exportRes = await request(app)
      .get('/api/v1/me/export')
      .set('Cookie', buildCookieHeader(userA.jar));
    expect(exportRes.status).toBe(200);
    expect((exportRes.body as { profile: { name: string } }).profile.name).toBe('Asha Updated');

    const delRes = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', buildCookieHeader(userA.jar))
      .set('X-CSRF-Token', userA.jar.cc_csrf ?? '');
    expect(delRes.status).toBe(200);

    // Existing access token is immediately rejected once account is anonymized/inactive
    const afterDelete = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(userA.jar));
    expect(afterDelete.status).toBe(401);
  });

  it('enforces the full 6-role x protected-route authorization matrix and audit logs', async () => {
    const app = createApp({ enableHttpLogs: false, mailer });
    const password = 'RoleTestPass123';
    const passHash = await hashPassword(password);

    const roles: Role[] = [
      'CITIZEN',
      'DEPARTMENT_STAFF',
      'DEPARTMENT_MANAGER',
      'STATE_ADMIN',
      'MODERATOR',
      'SUPER_ADMIN',
    ];

    const jarsByRole = {} as Record<Role, Record<string, string>>;

    for (const role of roles) {
      const email = `${role.toLowerCase()}@civic.example.in`;
      await UserModel.create({
        name: role,
        email,
        passwordHash: passHash,
        role,
        authorityId: role.startsWith('DEPARTMENT_') ? 'auth-blr' : null,
        state: role === 'STATE_ADMIN' ? 'Karnataka' : null,
        locale: 'en',
        isEmailVerified: true,
        isActive: true,
        consent: { termsVersion: '2026-12', privacyVersion: '2026-12', at: new Date() },
      });

      const jar = await initCsrf(app);
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('Cookie', buildCookieHeader(jar))
        .set('X-CSRF-Token', jar.cc_csrf ?? '')
        .send({ email, password });
      expect(loginRes.status).toBe(200);
      updateJar(jar, loginRes.headers['set-cookie'] as string[] | undefined);
      jarsByRole[role] = jar;
    }

    const matrix: {
      path: string;
      allowed: Role[];
    }[] = [
      { path: '/api/v1/auth/me', allowed: roles },
      { path: '/api/v1/me', allowed: roles },
      {
        path: '/api/v1/staff/queue',
        allowed: ['DEPARTMENT_STAFF', 'DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
      },
      {
        path: '/api/v1/authority/analytics',
        allowed: ['DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
      },
      { path: '/api/v1/state/overview', allowed: ['STATE_ADMIN', 'SUPER_ADMIN'] },
      { path: '/api/v1/moderation/queue', allowed: ['MODERATOR', 'SUPER_ADMIN'] },
      { path: '/api/v1/admin/users', allowed: ['SUPER_ADMIN'] },
      { path: '/api/v1/admin/authorities', allowed: ['SUPER_ADMIN', 'STATE_ADMIN'] },
      { path: '/api/v1/admin/audit-logs', allowed: ['SUPER_ADMIN'] },
    ];

    // Unauthenticated gets 401 on every protected route
    for (const row of matrix) {
      const unauthRes = await request(app).get(row.path);
      expect(unauthRes.status).toBe(401);
    }

    // Every role x every protected route
    for (const row of matrix) {
      for (const role of roles) {
        const res = await request(app)
          .get(row.path)
          .set('Cookie', buildCookieHeader(jarsByRole[role]));
        const expectedStatus = row.allowed.includes(role) ? 200 : 403;
        expect(res.status, `Expected ${role} on ${row.path} to return ${expectedStatus}`).toBe(
          expectedStatus,
        );
      }
    }

    // SUPER_ADMIN updates CITIZEN role and writes an AuditLog
    const citizenDoc = await UserModel.findOne({ email: 'citizen@civic.example.in' }).exec();
    const changeRole = (id: string, body: Record<string, string>) =>
      request(app)
        .patch('/api/v1/admin/users/' + id + '/role')
        .set('Cookie', buildCookieHeader(jarsByRole.SUPER_ADMIN))
        .set('X-CSRF-Token', jarsByRole.SUPER_ADMIN.cc_csrf ?? '')
        .send(body);
    const admin = await UserModel.findOne({ role: 'SUPER_ADMIN' });
    await changeRole(String(admin?._id), { role: 'CITIZEN' }).expect(403);
    const memberId = String(citizenDoc?._id);
    await changeRole(memberId, { role: 'DEPARTMENT_STAFF' }).expect(400);
    const team = await AuthorityModel.create({
      name: 'Local team',
      stateName: 'Bihar',
      type: 'PWD',
      categories: ['ROADS_POTHOLES'],
    });
    await changeRole(memberId, { role: 'DEPARTMENT_STAFF', authorityId: String(team._id) }).expect(
      200,
    );
    expect((await UserModel.findById(memberId))?.authorityId).toBe(String(team._id));
    const promoteRes = await request(app)
      .patch(`/api/v1/admin/users/${citizenDoc?._id.toString()}/role`)
      .set('Cookie', buildCookieHeader(jarsByRole.SUPER_ADMIN))
      .set('X-CSRF-Token', jarsByRole.SUPER_ADMIN.cc_csrf ?? '')
      .send({ role: 'MODERATOR' });
    expect(promoteRes.status).toBe(200);
    expect((await UserModel.findById(memberId))?.authorityId).toBeNull();
    expect((promoteRes.body as { user: { role: string } }).user.role).toBe('MODERATOR');

    // CITIZEN cannot promote someone
    const forbiddenPromote = await request(app)
      .patch(`/api/v1/admin/users/${citizenDoc?._id.toString()}/role`)
      .set('Cookie', buildCookieHeader(jarsByRole.CITIZEN))
      .set('X-CSRF-Token', jarsByRole.CITIZEN.cc_csrf ?? '')
      .send({ role: 'SUPER_ADMIN' });
    expect(forbiddenPromote.status).toBe(403);

    const logsRes = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', buildCookieHeader(jarsByRole.SUPER_ADMIN));
    expect(logsRes.status).toBe(200);
    const actions = (logsRes.body as { items: { action: string }[] }).items.map((x) => x.action);
    expect(actions).toContain('USER_ROLE_UPDATED');
  });
});
