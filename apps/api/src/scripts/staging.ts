import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { MemoryMailer } from '../lib/mailer.js';
import { createRealtimeHub, type RealtimeHub } from '../modules/notifications/socket.js';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { connectRedis, createRedisClient, disconnectRedis, pingRedis } from '../lib/redis.js';
import { seedIndiaGeoAndDemoAuthorities } from './seedService.js';
import { seedSyntheticIssues } from './seedIssuesService.js';

// Never load server.ts, .env, production services or background notification jobs.
const secret = () => randomBytes(32).toString('hex');
const smoke = process.argv.includes('--smoke');
const browser = process.argv.includes('--browser');
const mobile = process.argv.includes('--webkit');
const port = smoke || browser || mobile ? 0 : 4174;
const host = '127.0.0.1';
const challenges = new Set([secret(), secret()]);
const metricsAuthToken = secret();
const mailer = new MemoryMailer();
const redisPort = process.env.STAGING_REDIS_PORT;
if (redisPort && !/^\d{1,5}$/.test(redisPort)) throw new Error('Invalid staging Redis port');
if (process.env.GITHUB_ACTIONS && !redisPort) throw new Error('CI requires isolated Redis');
const redis = redisPort ? createRedisClient('redis://127.0.0.1:' + redisPort) : null;
const mongo = await MongoMemoryServer.create();
const server = createServer();
let hub: RealtimeHub | undefined;
let stage = 'fixture setup';
try {
  await connectMongo(mongo.getUri());
  if (redis) await connectRedis(redis);
  await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test', includeDemoUsers: true });
  await seedSyntheticIssues({ nodeEnv: 'test', count: 25 });
  server.listen(port, host);
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = 'http://' + host + ':' + address.port;
  const jwtAccessSecret = secret();
  const app = createApp({
    nodeEnv: 'test',
    enableHttpLogs: false,
    rateLimitConfig: smoke ? { issueCreateMax: 3 } : undefined,
    webDist: resolve(
      import.meta.dirname,
      '../../../web/build',
      browser ? 'staging-browser' : 'staging',
    ),
    mailer,
    metricsAuthToken,
    corsOrigins: [base],
    // Only the isolated smoke run uses synthetic single-use challenges.
    captchaConfig: browser
      ? {
          provider: 'turnstile',
          // Public Cloudflare test key, only for the disposable loopback process.
          verifyFn: async (response) => {
            const result = await fetch(
              'https://challenges.cloudflare.com/turnstile/v0/siteverify',
              {
                method: 'POST',
                redirect: 'error',
                signal: AbortSignal.timeout(10000),
                body: new URLSearchParams({
                  secret: '1x0000000000000000000000000000000AA',
                  response,
                }),
              },
            );
            return {
              success:
                result.ok && ((await result.json()) as { success?: boolean }).success === true,
            };
          },
        }
      : smoke
        ? {
            provider: 'turnstile',
            verifyFn: (token) => Promise.resolve({ success: challenges.delete(token) }),
          }
        : undefined,
    authConfig: {
      jwtAccessSecret,
      jwtRefreshSecret: secret(),
      csrfSecret: secret(),
      appOrigin: base,
    },
    redisClient: redis,
    readinessCheckers: { checkRedis: () => pingRedis(redis) },
  });
  server.on('request', app);
  if (mobile || browser) {
    hub = createRealtimeHub({ httpServer: server, corsOrigins: [base], jwtAccessSecret });
    if (mobile)
      hub.io.on('connection', (socket) => {
        socket.emit('notification', {
          title: 'Staging socket connected',
          body: 'Synthetic notification',
        });
      });
  }
  const get = async (path: string, status = 200, headers?: Record<string, string>) => {
    const result = await fetch(base + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: headers ?? {},
    });
    assert.equal(result.status, status, path + ' returned ' + result.status);
    return result;
  };
  stage = 'web bundle';
  const html = await (await get('/report')).text();
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert(asset, 'Missing frontend bundle');
  assert.match((await get(asset)).headers.get('content-type') ?? '', /javascript/);
  stage = 'readiness and metrics';
  const readiness = (await (await get('/ready', redis ? 200 : 503)).json()) as { checks: unknown };
  assert.deepEqual(readiness.checks, { mongo: 'up', redis: redis ? 'up' : 'down' });
  const issues = await (await get('/api/v1/issues?limit=10')).text();
  assert.match(issues, /CC-SEED/);
  await get('/metrics', 403);
  const metrics = await (
    await get('/metrics', 200, { Authorization: 'Bearer ' + metricsAuthToken })
  ).text();
  assert.match(metrics, /civicconnect_http_request_duration_seconds_count\{[^}]*status_code="200"/);
  assert.equal(mailer.sent.length, 0);
  console.log('Staging UI, reports, metrics and access checks passed.', readiness.checks);
  if (mobile) {
    stage = 'mobile WebKit';
    const { runMobileChecks } = await import('./stagingMobile.js');
    await runMobileChecks(base);
    assert.equal(mailer.sent.length, 0);
  } else if (browser) {
    stage = 'Chrome';
    const { runBrowserChecks } = await import('./stagingBrowser.js');
    await runBrowserChecks(base, mailer);
  } else if (smoke) {
    const [signup, submit] = [...challenges];
    assert(signup && submit);
    const jar = new Map<string, string>();
    async function api(path: string, status: number, body?: object, challenge?: string) {
      const headers = new Headers({ origin: base });
      headers.set('cookie', Array.from(jar, ([key, value]) => key + '=' + value).join('; '));
      if (challenge) headers.set('x-captcha-token', challenge);
      if (body) {
        headers.set('content-type', 'application/json');
        headers.set('x-csrf-token', jar.get('cc_csrf') ?? '');
      }
      const response = await fetch(base + '/api/v1' + path, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0] ?? '';
        const eq = pair.indexOf('=');
        if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
      assert.equal(response.status, status, path + ' returned ' + response.status);
      return (await response.json()) as {
        user?: { isEmailVerified: boolean };
        error?: { code: string };
        issue?: { publicId: string };
        report?: { id: string };
        items?: Array<{ id: string }>;
      };
    }
    stage = 'citizen registration';
    await api('/auth/csrf', 200);
    const citizen = {
      name: 'Staging Citizen',
      email: 'smoke@example.invalid',
      password: secret() + 'a7',
      locale: 'en',
      acceptTerms: true,
      confirmAge18Plus: true,
    };
    assert.equal((await api('/auth/register', 400, citizen)).error?.code, 'CAPTCHA_FAILED');
    assert.equal((await api('/auth/register', 201, citizen, signup)).user?.isEmailVerified, false);
    assert.equal(mailer.sent.length, 1);
    const link = mailer.sent[0]?.text.match(/https?:\/\/\S+/)?.[0];
    assert(link);
    const url = new URL(link);
    assert(url.origin === base && url.pathname === '/verify-email');
    const token = url.searchParams.get('token');
    assert(token);
    await api('/auth/verify-email', 200, { token });
    assert.equal((await api('/auth/me', 200)).user?.isEmailVerified, true);
    stage = 'report creation and throttling';
    const report = {
      title: 'Staging road test',
      description: 'A broken section of road near the local park.',
      category: 'ROADS_POTHOLES',
      severity: 'HIGH',
      coordinates: [76.804797, 30.758046],
      locationSource: 'MANUAL_PIN',
      address: {},
      images: [],
    };
    for (const stale of [signup, 'expired']) {
      assert.equal((await api('/issues', 400, report, stale)).error?.code, 'CAPTCHA_FAILED');
    }
    const id = (await api('/issues', 201, report, submit)).issue?.publicId;
    assert(id);
    assert.equal((await api('/issues/' + id, 200)).issue?.publicId, id);
    assert.equal((await api('/issues', 429, report, submit)).error?.code, 'RATE_LIMITED');
    const targetId = (JSON.parse(issues) as { items: Array<{ publicId: string }> }).items[0]
      ?.publicId;
    assert(targetId?.startsWith('CC-SEED'));
    stage = 'moderation';
    const flag = {
      targetType: 'ISSUE',
      targetId,
      reason: 'SPAM_OR_SCAM',
      details: 'Synthetic spam report',
    };
    const reportId = (await api('/reports', 201, flag)).report?.id;
    assert(reportId);
    await api('/reports', 409, flag);
    await api('/moderation/queue', 403);
    const decision = '/moderation/' + reportId + '/decision';
    const hide = { action: 'HIDE_CONTENT', note: 'Hidden pending review' };
    await api(decision, 403, hide);
    jar.clear();
    await api('/auth/csrf', 200);
    await api('/auth/login', 200, {
      email: 'demo.admin@civicconnect.example.in',
      password: 'DemoUser1234!',
    });
    const queue = await api('/moderation/queue?status=PENDING', 200);
    assert(queue.items?.some((entry) => entry.id === reportId));
    await api(decision, 200, hide);
    await get('/api/v1/issues/' + targetId, 404);
    await api(decision, 200, { action: 'RESTORE_CONTENT', note: 'False positive' });
    await get('/api/v1/issues/' + targetId, 200);
    console.log('Report throttling, duplicate flags, moderation access, hide and restore passed.');
    console.log(
      'Local signup, captured verification, simulated challenges and report retrieval passed.',
    );
    stage = 'database recovery';
    await disconnectMongo();
    const failure = (await (await get('/ready', 503)).json()) as { checks: { mongo: string } };
    assert.equal(failure.checks.mongo, 'down');
    await connectMongo(mongo.getUri());
    const recovery = (await (await get('/ready', redis ? 200 : 503)).json()) as {
      checks: { mongo: string };
    };
    assert.equal(recovery.checks.mongo, 'up');
    console.log('Isolated MongoDB outage and recovery detected.');
  } else {
    console.log('Local staging with synthetic data only at ' + base + ' . Stop with Ctrl+C.');
    await Promise.race([once(process, 'SIGINT'), once(process, 'SIGTERM')]);
  }
} catch (error) {
  // Only fixed stage names are suitable for public workflow annotations.
  if (process.env.GITHUB_ACTIONS) console.error('::error::Isolated staging failed at ' + stage);
  throw error;
} finally {
  await hub?.close();
  server.close();
  server.closeAllConnections();
  await Promise.allSettled([disconnectRedis(redis), disconnectMongo()]);
  await mongo.stop();
}
