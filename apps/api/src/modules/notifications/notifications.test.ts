import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAdapter } from '@socket.io/redis-adapter';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as createClientSocket, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  REALTIME_PATH,
  type NotificationsListResponse,
  type PublicNotification,
  type Role,
} from '@civicconnect/shared';
import { createApp } from '../../app.js';
import { createMemoryEmailQueue, renderNotificationEmail } from '../../jobs/emailQueue.js';
import { runAutoCloseResolvedIssues, runSlaCheckOnce } from '../../jobs/sla.job.js';
import { hashPassword } from '../../lib/crypto.js';
import { MemoryMailer, type OutgoingEmail } from '../../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from '../../scripts/seedService.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { IssueModel } from '../issues/issue.model.js';
import { IssueHistoryModel } from '../issues/issueHistory.model.js';
import { UserModel } from '../users/user.model.js';
import { NotificationModel } from './notification.model.js';
import { createNotificationDispatcher } from './notification.service.js';
import { createRealtimeHub, parseCookieHeader } from './socket.js';

const TEST_ACCESS_SECRET = 'test-access-secret-minimum-32-characters!!';

function extractCookie(setCookie: string[] | undefined, name: string): string {
  const match = setCookie?.find((item) => item.startsWith(`${name}=`));
  return match ? (match.slice(name.length + 1).split(';')[0] ?? '') : '';
}

/** Minimal ioredis-compatible Pub/Sub bus backing @socket.io/redis-adapter across two API instances */
function createMockRedisBus() {
  const bus = new EventEmitter();
  return () => {
    const subEmitter = new EventEmitter();
    const patterns: { pattern: string; regex: RegExp }[] = [];
    const exactHandlers = new Map<string, (channel: string, msg: Buffer) => void>();

    const onPublish = (channel: string, msg: Buffer) => {
      const exact = exactHandlers.get(channel);
      if (exact) exact(channel, msg);
      for (const entry of patterns) {
        if (entry.regex.test(channel)) {
          subEmitter.emit('pmessageBuffer', Buffer.from(entry.pattern), Buffer.from(channel), msg);
          subEmitter.emit('pmessage', entry.pattern, channel, msg.toString());
        }
      }
    };
    bus.on('__pub', onPublish);

    return {
      publish(channel: string, message: unknown) {
        const buf = Buffer.isBuffer(message) ? message : Buffer.from(String(message));
        setImmediate(() => bus.emit('__pub', channel, buf));
        return Promise.resolve(1);
      },
      subscribe(channel: string, cb?: (err: Error | null) => void) {
        exactHandlers.set(channel, (ch, msg) => {
          subEmitter.emit('messageBuffer', Buffer.from(ch), msg);
          subEmitter.emit('message', ch, msg.toString());
        });
        cb?.(null);
        return Promise.resolve(1);
      },
      psubscribe(pattern: string, cb?: (err: Error | null) => void) {
        const regex = new RegExp(
          `^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
        );
        patterns.push({ pattern, regex });
        cb?.(null);
        return Promise.resolve(1);
      },
      unsubscribe(channel: string) {
        exactHandlers.delete(channel);
        return Promise.resolve(1);
      },
      on(ev: string, listener: (...args: unknown[]) => void) {
        subEmitter.on(ev, listener);
        return this;
      },
      once(ev: string, listener: (...args: unknown[]) => void) {
        subEmitter.once(ev, listener);
        return this;
      },
      removeListener(ev: string, listener: (...args: unknown[]) => void) {
        subEmitter.removeListener(ev, listener);
        return this;
      },
    };
  };
}

async function loginUser(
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
    accessCookie: `cc_access=${access}`,
    cookieHeader: `cc_access=${access}; cc_csrf=${csrf}`,
    csrf,
  };
}

describe('Phase 7 Notifications, Socket.IO Multi-Instance, Email Retry Queue & SLA Jobs', () => {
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
      NotificationModel.deleteMany({}),
      IssueModel.deleteMany({}),
      IssueHistoryModel.deleteMany({}),
      GeoUnitModel.deleteMany({}),
      AuthorityModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  });

  it('delivers persisted notifications across two browser sessions and two Socket.IO API instances, enforcing auth & IDOR', async () => {
    const mailer = new MemoryMailer();
    const emailQueue = createMemoryEmailQueue(mailer, { baseDelayMs: 5 });

    const serverA = http.createServer();
    const serverB = http.createServer();
    const makeRedis = createMockRedisBus();
    const adapterA = createAdapter(makeRedis(), makeRedis());
    const adapterB = createAdapter(makeRedis(), makeRedis());

    const hubA = createRealtimeHub({
      httpServer: serverA,
      corsOrigins: ['http://localhost:5173'],
      jwtAccessSecret: TEST_ACCESS_SECRET,
      customAdapter: adapterA,
    });
    const hubB = createRealtimeHub({
      httpServer: serverB,
      corsOrigins: ['http://localhost:5173'],
      jwtAccessSecret: TEST_ACCESS_SECRET,
      customAdapter: adapterB,
    });

    await Promise.all([
      new Promise<void>((res) => serverA.listen(0, res)),
      new Promise<void>((res) => serverB.listen(0, res)),
    ]);

    const portA = (serverA.address() as AddressInfo).port;
    const portB = (serverB.address() as AddressInfo).port;

    const dispatcherA = createNotificationDispatcher({
      appOrigin: 'http://localhost:5173',
      getRealtimeHub: () => hubA,
      emailQueue,
    });
    const app = createApp({ enableHttpLogs: false, mailer, notifier: dispatcherA });

    const userA = await loginUser(app, { name: 'Asha', email: 'asha@example.in', role: 'CITIZEN' });
    const userB = await loginUser(app, {
      name: 'Other',
      email: 'other@example.in',
      role: 'CITIZEN',
    });

    const clients: ClientSocket[] = [];
    try {
      // Unauthenticated WebSocket handshake rejected
      const rejected = createClientSocket(`http://127.0.0.1:${portA}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        reconnection: false,
      });
      clients.push(rejected);
      await expect(
        new Promise<void>((resolve, reject) => {
          rejected.on('connect', () => resolve());
          rejected.on('connect_error', (err) => reject(err));
        }),
      ).rejects.toThrow(/UNAUTHORIZED/);

      // Malformed JWT cookie handshake rejected
      const badCookie = createClientSocket(`http://127.0.0.1:${portA}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { Cookie: 'cc_access=not-a-valid-jwt' },
      });
      clients.push(badCookie);
      await expect(
        new Promise<void>((resolve, reject) => {
          badCookie.on('connect', () => resolve());
          badCookie.on('connect_error', (err) => reject(err));
        }),
      ).rejects.toThrow(/UNAUTHORIZED/);

      // Authenticate role-scoped users before connecting sockets (avoids argon2 delay missing 'connect')
      const blrAuth = await AuthorityModel.findOne({
        name: 'Bengaluru Civic Demo Authority',
      }).exec();
      const [mgrUser, saUser, superUser] = await Promise.all([
        loginUser(app, {
          name: 'MgrSocket',
          email: 'mgr-sock@blr.example.in',
          role: 'DEPARTMENT_MANAGER',
          authorityId: blrAuth!._id.toString(),
        }),
        loginUser(app, {
          name: 'SaSocket',
          email: 'sa-sock@ka.example.in',
          role: 'STATE_ADMIN',
          state: 'Karnataka',
        }),
        loginUser(app, {
          name: 'SuperSocket',
          email: 'super-sock@example.in',
          role: 'SUPER_ADMIN',
        }),
      ]);

      // Session 1 connects to Instance A; Session 2 connects to Instance B
      const s1 = createClientSocket(`http://127.0.0.1:${portA}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        extraHeaders: { Cookie: userA.accessCookie },
      });
      const s2 = createClientSocket(`http://127.0.0.1:${portB}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        extraHeaders: { Cookie: userA.accessCookie },
      });
      const sMgr = createClientSocket(`http://127.0.0.1:${portA}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        extraHeaders: { Cookie: mgrUser.accessCookie },
      });
      const sSa = createClientSocket(`http://127.0.0.1:${portA}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        extraHeaders: { Cookie: saUser.accessCookie },
      });
      const sSuper = createClientSocket(`http://127.0.0.1:${portA}`, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        extraHeaders: { Cookie: superUser.accessCookie },
      });
      clients.push(s1, s2, sMgr, sSa, sSuper);

      const waitConnected = (sock: ClientSocket) =>
        sock.connected
          ? Promise.resolve()
          : new Promise<void>((resolve, reject) => {
              sock.once('connect', () => resolve());
              sock.once('connect_error', (err) => reject(err));
            });

      await Promise.all([
        waitConnected(s1),
        waitConnected(s2),
        waitConnected(sMgr),
        waitConnected(sSa),
        waitConnected(sSuper),
      ]);

      const receivedOnA = new Promise<PublicNotification>((resolve) =>
        s1.on('issue.submitted', (p: PublicNotification) => resolve(p)),
      );
      const receivedOnB = new Promise<PublicNotification>((resolve) =>
        s2.on('issue.submitted', (p: PublicNotification) => resolve(p)),
      );

      // Submitting an issue emits through Instance A -> reaches BOTH sessions across Instance A & B
      const createRes = await request(app)
        .post('/api/v1/issues')
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrf)
        .send({
          title: 'Overflowing culvert near market road',
          description: 'Water spilling across footpath for 3 consecutive days.',
          category: 'DRAINAGE_SEWAGE',
          severity: 'HIGH',
          coordinates: [77.5946, 12.9716],
          locationSource: 'MANUAL_PIN',
          address: {},
          images: [],
        });
      expect(createRes.status).toBe(201);

      const [notifA, notifB] = await Promise.all([receivedOnA, receivedOnB]);
      expect(notifA.type).toBe('issue.submitted');
      expect(notifB.issuePublicId).toBe(notifA.issuePublicId);

      // REST API verifies persistence, unreadCount, owner-only IDOR (403), and mark-all read
      const listRes = await request(app)
        .get('/api/v1/notifications?unreadOnly=true')
        .set('Cookie', userA.cookieHeader);
      expect(listRes.status).toBe(200);
      const listBody = listRes.body as NotificationsListResponse;
      expect(listBody.unreadCount).toBe(1);

      const invalidIdRead = await request(app)
        .patch('/api/v1/notifications/not-an-id/read')
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrf);
      expect(invalidIdRead.status).toBe(404);

      const missingIdRead = await request(app)
        .patch('/api/v1/notifications/000000000000000000000000/read')
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrf);
      expect(missingIdRead.status).toBe(404);

      const emptyDispatch = await dispatcherA.dispatch({
        recipientUserIds: ['not-an-objectid'],
        type: 'issue.submitted',
        title: 'Ignored',
        body: 'Ignored',
      });
      expect(emptyDispatch).toEqual([]);

      const idorRead = await request(app)
        .patch(`/api/v1/notifications/${notifA.id}/read`)
        .set('Cookie', userB.cookieHeader)
        .set('X-CSRF-Token', userB.csrf);
      expect(idorRead.status).toBe(403);

      const readOne = await request(app)
        .patch(`/api/v1/notifications/${notifA.id}/read`)
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrf);
      expect(readOne.status).toBe(200);

      const readAll = await request(app)
        .post('/api/v1/notifications/read-all')
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrf);
      expect(readAll.status).toBe(200);

      await emailQueue.close();
      expect(emailQueue.getStats().sent).toBeGreaterThanOrEqual(1);
    } finally {
      for (const c of clients) c.disconnect();
      await Promise.allSettled([hubA.close(), hubB.close()]);
      await Promise.allSettled([
        new Promise<void>((res) => serverA.close(() => res())),
        new Promise<void>((res) => serverB.close(() => res())),
      ]);
    }
  }, 30_000);

  it('retries failed email deliveries with exponential backoff and escapes HTML', async () => {
    let attempts = 0;
    const flakyMailer = {
      sendMail(msg: OutgoingEmail): Promise<void> {
        attempts += 1;
        if (attempts < 3) {
          return Promise.reject(new Error('Transient SMTP timeout'));
        }
        expect(msg.html).not.toContain('<script>');
        expect(msg.html).toContain('&lt;script&gt;');
        expect(msg.text).toContain('not an official government service');
        return Promise.resolve();
      },
    };

    const rendered = renderNotificationEmail({
      to: 'u@example.in',
      recipientName: 'Asha <script>',
      title: 'Test Alert',
      body: 'Safe body',
      issuePublicId: 'CC-2026-000010',
      appOrigin: 'http://localhost:5173',
    });
    expect(rendered.html).toContain('&lt;script&gt;');

    const queue = createMemoryEmailQueue(flakyMailer, { maxAttempts: 3, baseDelayMs: 5 });
    await queue.enqueue({
      to: 'u@example.in',
      recipientName: 'Asha <script>',
      title: 'Test Alert',
      body: 'Safe body',
      issuePublicId: 'CC-2026-000010',
      appOrigin: 'http://localhost:5173',
    });
    await queue.close();

    expect(queue.getStats()).toEqual({
      mode: 'memory',
      queued: 1,
      sent: 1,
      failed: 0,
      retried: 2,
    });

    const alwaysFailMailer = {
      sendMail(): Promise<void> {
        return Promise.reject(new Error('Permanent SMTP failure'));
      },
    };
    const failQueue = createMemoryEmailQueue(alwaysFailMailer, { maxAttempts: 2, baseDelayMs: 5 });
    await failQueue.enqueue({
      to: 'u@example.in',
      recipientName: 'Asha',
      title: 'Alert',
      body: 'Body',
      appOrigin: 'http://localhost:5173',
    });
    await failQueue.close();
    expect(failQueue.getStats()).toEqual({
      mode: 'memory',
      queued: 1,
      sent: 0,
      failed: 1,
      retried: 1,
    });
    expect(parseCookieHeader('a=1; cc_access=tok%201')).toEqual({ a: '1', cc_access: 'tok 1' });
  });

  it('flags SLA AT_RISK (80%), escalates OVERDUE to STATE_ADMIN, and auto-closes RESOLVED issues after 14d', async () => {
    const blrAuth = await AuthorityModel.findOne({ name: 'Bengaluru Civic Demo Authority' }).exec();
    const dispatcher = createNotificationDispatcher({ appOrigin: 'http://localhost:5173' });
    const app = createApp({
      enableHttpLogs: false,
      mailer: new MemoryMailer(),
      notifier: dispatcher,
    });

    const citizen = await loginUser(app, { name: 'Cit', email: 'cit@example.in', role: 'CITIZEN' });
    const manager = await loginUser(app, {
      name: 'Mgr',
      email: 'mgr@blr.example.in',
      role: 'DEPARTMENT_MANAGER',
      authorityId: blrAuth!._id.toString(),
    });
    const stateAdmin = await loginUser(app, {
      name: 'SA',
      email: 'sa@ka.example.in',
      role: 'STATE_ADMIN',
      state: 'Karnataka',
    });

    const now = new Date();
    const tenHoursAgo = new Date(now.getTime() - 10 * 3600_000);

    // AT_RISK (9 of 10 hours elapsed = 90%)
    const riskIssue = await IssueModel.create({
      publicId: 'CC-2026-000901',
      title: 'Near breach pothole',
      description: 'Approaching SLA deadline.',
      category: 'ROADS_POTHOLES',
      severity: 'HIGH',
      status: 'IN_PROGRESS',
      location: { type: 'Point', coordinates: [77.59, 12.97] },
      locationSource: 'MANUAL_PIN',
      address: { state: 'Karnataka', city: 'Bengaluru' },
      reportedBy: citizen.id,
      reporterFirstName: 'Cit',
      anonymousDisplay: true,
      routingStatus: 'AUTHORITY_ACTIVE',
      authorityId: blrAuth!._id,
      slaDueAt: new Date(now.getTime() + 1 * 3600_000),
      createdAt: tenHoursAgo,
      updatedAt: now,
    });

    // OVERDUE (past slaDueAt)
    const overdueIssue = await IssueModel.create({
      publicId: 'CC-2026-000902',
      title: 'Overdue water burst',
      description: 'Past SLA deadline.',
      category: 'WATER_SUPPLY',
      severity: 'CRITICAL',
      status: 'ASSIGNED',
      location: { type: 'Point', coordinates: [77.59, 12.97] },
      locationSource: 'MANUAL_PIN',
      address: { state: 'Karnataka', city: 'Bengaluru' },
      reportedBy: citizen.id,
      reporterFirstName: 'Cit',
      anonymousDisplay: true,
      routingStatus: 'AUTHORITY_ACTIVE',
      authorityId: blrAuth!._id,
      slaDueAt: new Date(now.getTime() - 2 * 3600_000),
      createdAt: tenHoursAgo,
      updatedAt: now,
    });

    // Stale RESOLVED (16 days ago -> auto-close)
    const staleResolved = await IssueModel.create({
      publicId: 'CC-2026-000903',
      title: 'Old resolved lamp',
      description: 'Unconfirmed for 16 days.',
      category: 'STREETLIGHTS',
      severity: 'MEDIUM',
      status: 'RESOLVED',
      resolvedAt: new Date(now.getTime() - 16 * 86_400_000),
      location: { type: 'Point', coordinates: [77.59, 12.97] },
      locationSource: 'MANUAL_PIN',
      address: { state: 'Karnataka', city: 'Bengaluru' },
      reportedBy: citizen.id,
      reporterFirstName: 'Cit',
      anonymousDisplay: true,
      routingStatus: 'AUTHORITY_ACTIVE',
      authorityId: blrAuth!._id,
    });

    const slaResult = await runSlaCheckOnce({ dispatcher, now });
    expect(slaResult).toEqual({ atRiskFlagged: 1, overdueFlagged: 1 });

    expect((await IssueModel.findById(riskIssue._id).exec())?.slaState).toBe('AT_RISK');
    expect((await IssueModel.findById(overdueIssue._id).exec())?.slaState).toBe('OVERDUE');

    expect(
      await NotificationModel.countDocuments({ userId: manager.id, type: 'sla.at_risk' }),
    ).toBe(1);
    expect(
      await NotificationModel.countDocuments({ userId: stateAdmin.id, type: 'sla.overdue' }),
    ).toBe(1);

    const autoCloseRes = await runAutoCloseResolvedIssues({ dispatcher, now, days: 14 });
    expect(autoCloseRes.closedCount).toBe(1);
    expect((await IssueModel.findById(staleResolved._id).exec())?.status).toBe('CLOSED');
    expect(
      await NotificationModel.countDocuments({ userId: citizen.id, type: 'issue.closed' }),
    ).toBe(1);
  });
});
