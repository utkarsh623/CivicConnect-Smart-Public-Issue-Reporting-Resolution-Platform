import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyDeploy } from './check-deploy.mjs';

const settings = { API_URL: 'https://example.invalid', EXPECTED_REVISION: 'a'.repeat(40) };
test('waits for both the intended revision and healthy dependencies', async () => {
  let attempts = 0;
  await verifyDeploy(
    settings,
    async (url) => {
      assert.equal(url.href, settings.API_URL + '/ready');
      attempts++;
      if (attempts === 1) throw new Error('network unavailable');
      return {
        ok: true,
        headers: { get: () => (attempts === 2 ? 'b'.repeat(40) : settings.EXPECTED_REVISION) },
        json: async () => ({
          ok: true,
          service: 'civicconnect-api',
          checks: { mongo: 'up', redis: attempts === 3 ? 'down' : 'up' },
        }),
      };
    },
    async () => assert.ok(attempts < 4),
  );
  assert.equal(attempts, 4);
});

test('rejects missing revisions and credential-bearing URLs before fetching', async () => {
  await assert.rejects(verifyDeploy({ API_URL: settings.API_URL }), /EXPECTED_REVISION/);
  await assert.rejects(
    verifyDeploy({ ...settings, API_URL: 'https://user@example.invalid' }),
    /bare HTTPS/,
  );
});
