import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDemo } from './monitor-demo.mjs';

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
