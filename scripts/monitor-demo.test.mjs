import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { checkDemo, monitor } from './monitor-demo.mjs';

function probe({
  redis = 'up',
  status = 403,
  mime = 'application/javascript',
  worker = 'application/javascript',
  manifest = { short_name: 'CivicConnect', start_url: '/', icons: [{ src: '/icons/icon.svg' }] },
  listing = { items: [], total: 0 },
} = {}) {
  return checkDemo(async (url, options) => {
    assert.equal(options.method ?? 'GET', 'GET');
    assert.equal(options.redirect, 'error');
    const path = new globalThis.URL(url).pathname;
    if (path === '/ready')
      return globalThis.Response.json({
        ok: true,
        service: 'civicconnect-api',
        checks: { mongo: 'up', redis },
      });
    if (path === '/report')
      return new globalThis.Response(
        'CivicConnect <script src="/assets/index-example.js"></script>',
      );
    if (path === '/metrics') return new globalThis.Response('', { status });
    if (path === '/sw.js')
      return new globalThis.Response('', { headers: { 'content-type': worker } });
    if (path === '/manifest.webmanifest') return globalThis.Response.json(manifest);
    if (path === '/api/v1/issues') {
      assert.equal(new globalThis.URL(url).search, '?limit=1');
      return globalThis.Response.json(listing);
    }
    assert.equal(path, '/assets/index-example.js');
    return new globalThis.Response('', { headers: { 'content-type': mime } });
  });
}

test('accepts a healthy demo and detects degraded services even with HTTP 200', async () => {
  await probe();
  await assert.rejects(probe({ redis: 'down' }), /cache unavailable/);
  await assert.rejects(probe({ status: 200 }), /metrics/);
  await assert.rejects(probe({ mime: 'text/html' }), /Invalid web bundle/);
});

test('detects broken offline assets and public listings without reporting user content', async () => {
  await assert.rejects(probe({ worker: 'text/html' }), /Invalid service worker/);
  await assert.rejects(probe({ manifest: {} }), /Invalid web manifest/);
  await assert.rejects(probe({ listing: { items: 'private data' } }), {
    message: 'public reports — Invalid public reports response',
  });
  await assert.rejects(probe({ listing: { items: [{}], total: 0 } }), /Invalid public reports/);
  await assert.rejects(
    probe({ manifest: { short_name: 'CivicConnect', start_url: '/', icons: 'x' } }),
    /Invalid web manifest/,
  );
});

test('allows readiness to warm up once and stays quiet when the retry succeeds', async () => {
  let attempts = 0;
  const waits = [];
  const ms = await monitor({
    probe: () =>
      ++attempts === 1
        ? checkDemo(async () => new globalThis.Response('starting', { status: 503 }))
        : probe(),
    wait: (ms) => waits.push(ms),
    notify: () => assert.fail('Recovery should not send an alert'),
  });
  assert.ok(ms >= 0);
  assert.equal(attempts, 2);
  assert.deepEqual(waits, [60000]);
});

function rateLimited(retryAfter) {
  return checkDemo(
    async () =>
      new globalThis.Response(null, {
        status: 429,
        headers: retryAfter ? { 'retry-after': retryAfter } : {},
      }),
  );
}

test('backs off on 429 and respects both forms of Retry-After', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 25) });
  for (const [header, expected] of [
    [undefined, 90000],
    ['bad value', 90000],
    ['10', 90000],
    ['150', 150000],
    ['Fri, 25 Dec 2026 00:03:00 GMT', 180000],
  ]) {
    let attempts = 0;
    const waits = [];
    await monitor({
      probe: () => (++attempts === 1 ? rateLimited(header) : probe()),
      wait: (ms) => waits.push(ms),
      notify: () => assert.fail('Unexpected alert'),
    });
    assert.deepEqual(waits, [expected]);
    assert.equal(attempts, 2);
  }
});

test('defers a long cooldown without retrying early or claiming two failures', async () => {
  const alerts = [];
  await assert.rejects(
    monitor({
      probe: () => rateLimited('3600'),
      wait: () => assert.fail('Unexpected retry'),
      notify: (message) => alerts.push(message),
    }),
    /Retry deferred/,
  );
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /readiness — HTTP 429/);
  assert.doesNotMatch(alerts[0], /twice|3600/);
});

test('reports each failed stage without exposing network errors or remote bodies', async () => {
  const alerts = [];
  let attempts = 0;
  await assert.rejects(
    monitor({
      probe: () =>
        checkDemo(async () => {
          if (++attempts === 1) throw new Error('private details');
          return new globalThis.Response('private details are not JSON');
        }),
      wait: (ms) => assert.equal(ms, 60000),
      notify: (message) => alerts.push(message),
    }),
    /failed twice/,
  );
  assert.deepEqual(alerts, [
    'CivicConnect health check failed twice. Attempt 1 readiness — request failed. Attempt 2 readiness — invalid response. Review Render health and deployment events.',
  ]);
});

test('keeps the short retry and names the failed downstream check', async () => {
  const alerts = [];
  await assert.rejects(
    monitor({
      probe: () => probe({ status: 200 }),
      wait: (ms) => assert.equal(ms, 15000),
      notify: (message) => alerts.push(message),
    }),
    /metrics — HTTP 200/,
  );
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /Attempt 2 metrics — HTTP 200/);
});

test('outage sends one redacted alert to a temporary loopback receiver and recovery stays quiet', async () => {
  const received = [];
  const receiver = createServer(async (req, res) => {
    let body = '';
    for await (const data of req) body += data;
    received.push(body);
    res.writeHead(204).end();
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  try {
    const { port } = receiver.address();
    const notify = (message) =>
      globalThis.fetch('http://127.0.0.1:' + port, {
        method: 'POST',
        body: message,
        redirect: 'error',
        signal: globalThis.AbortSignal.timeout(3000),
      });
    let attempts = 0;
    const wait = (ms) => assert.equal(ms, 15000);
    const failure = () => {
      attempts++;
      throw new Error('never relay this payload');
    };
    await assert.rejects(monitor({ probe: failure, wait, notify }), /failed twice/);
    assert.equal(attempts, 2);
    assert.deepEqual(received, [
      'CivicConnect health check failed twice. Review Render health and deployment events.',
    ]);
    attempts = 0;
    await monitor({ probe: () => (attempts === 0 ? failure() : probe()), wait, notify });
    assert.equal(received.length, 1);
  } finally {
    receiver.close();
    receiver.closeAllConnections();
  }
});
