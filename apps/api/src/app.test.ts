import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@civicconnect/shared';
import { createApp } from './app.js';

describe('API Phase 0 skeleton', () => {
  const app = createApp();

  it('GET /health returns 200 and matches shared schema', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    const parsed = healthResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
  });

  it('returns uniform 404 JSON on unknown route', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });
});
