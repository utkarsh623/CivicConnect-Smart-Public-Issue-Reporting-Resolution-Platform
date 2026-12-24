import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';

describe('Serving the web build alongside the API', () => {
  const webDist = mkdtempSync(join(tmpdir(), 'civicconnect-web-'));
  const options = { enableHttpLogs: false, webDist };

  beforeAll(() => {
    mkdirSync(join(webDist, 'assets'));
    writeFileSync(join(webDist, 'index.html'), '<title>CivicConnect</title>');
    writeFileSync(join(webDist, 'assets', 'app.js'), 'export default 1');
  });

  afterAll(() => {
    rmSync(webDist, { recursive: true, force: true });
  });

  it('serves the app, direct links, and JS assets with security headers', async () => {
    const app = createApp(options);
    for (const path of ['/', '/issues/CC-2026-001', '/verify-email?token=example']) {
      const res = await request(app).get(path).accept('html').expect(200);
      expect(res.text).toContain('<title>CivicConnect</title>');
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    }
    await request(app)
      .get('/assets/app.js')
      .expect('Content-Type', /javascript/)
      .expect(200);
  });

  it('returns only validated deployment revisions and never caches readiness', async () => {
    const app = createApp(options);
    try {
      vi.stubEnv('RENDER_GIT_COMMIT', 'a'.repeat(40));
      await request(app)
        .get('/ready')
        .expect('Cache-Control', 'no-store')
        .expect('X-CivicConnect-Revision', 'a'.repeat(40));
      vi.stubEnv('RENDER_GIT_COMMIT', 'invalid');
      const response = await request(app).get('/ready');
      expect(response.headers['x-civicconnect-revision']).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('preserves API errors, health checks and missing file responses', async () => {
    const app = createApp({ ...options, metricsAuthToken: 'test' });
    await request(app).get('/health').accept('html').expect('Content-Type', /json/).expect(200);
    await request(app).get('/ready').accept('html').expect('Content-Type', /json/).expect(503);
    await request(app).get('/metrics').accept('html').expect(403);
    await request(app).get('/api/v1/meta').expect('Content-Type', /json/).expect(200);
    await request(app)
      .get('/api/v1/missing')
      .accept('html')
      .expect('Content-Type', /json/)
      .expect(404);
    await request(app).get('/assets/missing.js').accept('html').expect(404);
    await request(app).get('/login').accept('json').expect(404);
    await request(app).post('/login').accept('html').expect(404);
  });

  it('keeps the default server API-only and fails early for a missing web build', async () => {
    await request(createApp({ enableHttpLogs: false }))
      .get('/login')
      .accept('html')
      .expect(404);
    expect(() => createApp({ ...options, webDist: join(webDist, 'missing') })).toThrow(/SERVE_WEB/);
  });
});
