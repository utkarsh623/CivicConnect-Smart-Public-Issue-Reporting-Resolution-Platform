import type { Request, Response } from 'express';
import {
  getHealthPayload,
  getPlatformMetaPayload,
  getReadinessPayload,
  type ReadinessCheckers,
} from './system.service.js';

export function createSystemController(options: {
  readinessCheckers: ReadinessCheckers;
  environment: string;
}) {
  return {
    health(_req: Request, res: Response): void {
      res.status(200).json(getHealthPayload());
    },

    async ready(_req: Request, res: Response): Promise<void> {
      const { statusCode, body } = await getReadinessPayload(options.readinessCheckers);
      res.set('Cache-Control', 'no-store');
      const revision = process.env.RENDER_GIT_COMMIT;
      if (revision && /^[a-f0-9]{40}$/.test(revision)) {
        res.set('X-CivicConnect-Revision', revision);
      }
      res.status(statusCode).json(body);
    },

    meta(_req: Request, res: Response): void {
      res.status(200).json(getPlatformMetaPayload(options.environment));
    },
  };
}
