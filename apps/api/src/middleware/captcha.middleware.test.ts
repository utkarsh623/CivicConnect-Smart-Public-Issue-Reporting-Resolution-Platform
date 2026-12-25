import express from 'express';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import { createCaptchaMiddleware } from './captcha.middleware.js';

afterEach(() => vi.unstubAllGlobals());

function challenge(token: string) {
  const app = express();
  app.post(
    '/',
    createCaptchaMiddleware({
      provider: 'turnstile',
      expectedHostname: 'pilot.example.org',
      secretKey: 'test-only',
    }),
    (_req, res) => res.sendStatus(204),
  );
  app.use(
    (_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.sendStatus(400);
    },
  );
  return request(app).post('/').set('X-Captcha-Token', token);
}

it('requires a successful Siteverify result for the configured hostname', async () => {
  const verify = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ success: true, hostname: 'other.example.org' }))
    .mockResolvedValueOnce(Response.json({ success: true }))
    .mockResolvedValueOnce(Response.json({ success: false, hostname: 'pilot.example.org' }))
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(Response.json({ success: true, hostname: 'pilot.example.org' }));
  vi.stubGlobal('fetch', verify);
  for (let i = 0; i < 4; i++) await challenge('example').expect(400);
  await challenge('example').expect(204);
  expect(verify).toHaveBeenCalledTimes(5);
});

it('rejects missing and oversized tokens locally', async () => {
  const verify = vi.fn();
  vi.stubGlobal('fetch', verify);
  await challenge('').expect(400);
  await challenge('x'.repeat(2049)).expect(400);
  expect(verify).not.toHaveBeenCalled();
});
