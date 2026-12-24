import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { MemoryMailer } from '../lib/mailer.js';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { connectRedis, createRedisClient, disconnectRedis, pingRedis } from '../lib/redis.js';
import { seedIndiaGeoAndDemoAuthorities } from './seedService.js';
import { seedSyntheticIssues } from './seedIssuesService.js';

// Never load server.ts, .env, production services or background notification jobs.
const secret = () => randomBytes(32).toString('hex');
const smoke = process.argv.includes('--smoke');
const port = smoke ? 0 : 4174;
const host = '127.0.0.1';
const origin = 'http://' + host + ':' + port;
const metricsAuthToken = secret();
const mailer = new MemoryMailer();
const redisPort = process.env.STAGING_REDIS_PORT;
if (redisPort && !/^\d{1,5}$/.test(redisPort)) throw new Error('Invalid staging Redis port');
if (process.env.GITHUB_ACTIONS && !redisPort) throw new Error('CI requires isolated Redis');
const redis = redisPort ? createRedisClient('redis://127.0.0.1:' + redisPort) : null;
const mongo = await MongoMemoryServer.create();
const server = createServer();
try {
  await connectMongo(mongo.getUri());
  if (redis) await connectRedis(redis);
  await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test', includeDemoUsers: true });
  await seedSyntheticIssues({ nodeEnv: 'test', count: 25 });
  const app = createApp({
    nodeEnv: 'test',
    enableHttpLogs: false,
    webDist: resolve(import.meta.dirname, '../../../web/build/staging'),
    mailer,
    metricsAuthToken,
    corsOrigins: [origin],
    authConfig: {
      jwtAccessSecret: secret(),
      jwtRefreshSecret: secret(),
      csrfSecret: secret(),
      appOrigin: origin,
    },
    redisClient: redis,
    readinessCheckers: { checkRedis: () => pingRedis(redis) },
  });
  server.on('request', app);
  server.listen(port, host);
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = 'http://' + host + ':' + address.port;
  const get = async (path: string, status = 200, headers?: Record<string, string>) => {
    const result = await fetch(base + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: headers ?? {},
    });
    assert.equal(result.status, status, path + ' returned ' + result.status);
    return result;
  };
  const html = await (await get('/report')).text();
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert(asset, 'Missing frontend bundle');
  assert.match((await get(asset)).headers.get('content-type') ?? '', /javascript/);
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
  if (smoke) {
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
} finally {
  server.close();
  server.closeAllConnections();
  await Promise.allSettled([disconnectRedis(redis), disconnectMongo()]);
  await mongo.stop();
}
