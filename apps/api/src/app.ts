import express, { type Express, type Request, type Response } from 'express';
import type { HealthResponse } from '@civicconnect/shared';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({
      ok: true,
      service: 'civicconnect-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  return app;
}
