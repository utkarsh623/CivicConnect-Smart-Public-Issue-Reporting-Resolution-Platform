import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createErrorMiddleware } from './error.middleware.js';
import { validateRequest } from './validate.middleware.js';

describe('validateRequest middleware', () => {
  const app = express();
  app.use(express.json());
  app.post(
    '/items/:id',
    validateRequest({
      params: z.object({ id: z.string().min(3) }),
      query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
      body: z.object({ title: z.string().min(3) }),
    }),
    (_req, res) => {
      res.status(200).json({ ok: true, validated: res.locals.validated as unknown });
    },
  );
  app.use(createErrorMiddleware('test'));

  it('passes parsed params, query, and body to res.locals.validated', async () => {
    const res = await request(app).post('/items/abc?page=2').send({ title: 'Broken road' });
    expect(res.status).toBe(200);
    const body = res.body as { validated?: unknown };
    expect(body.validated).toEqual({
      params: { id: 'abc' },
      query: { page: 2 },
      body: { title: 'Broken road' },
    });
  });

  it('returns 400 VALIDATION_ERROR on invalid body', async () => {
    const res = await request(app).post('/items/abc').send({ title: 'x' });
    expect(res.status).toBe(400);
    const body = res.body as { error?: { code?: string } };
    expect(body.error?.code).toBe('VALIDATION_ERROR');
  });
});
