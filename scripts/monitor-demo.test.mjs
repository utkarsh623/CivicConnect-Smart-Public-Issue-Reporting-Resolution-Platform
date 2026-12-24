import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { checkDemo, monitor } from './monitor-demo.mjs';

function probe({ redis = 'up', status = 403, mime = 'application/javascript' } = {}) {
  return checkDemo(async (url) => {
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
