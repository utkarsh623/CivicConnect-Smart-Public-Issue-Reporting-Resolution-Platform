import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from '../lib/requestContext.js';

const SAFE_REQUEST_ID_REGEX = /^[a-zA-Z0-9._-]{8,64}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId = incoming && SAFE_REQUEST_ID_REGEX.test(incoming) ? incoming : randomUUID();

  res.setHeader('X-Request-Id', requestId);
  requestContext.run({ requestId }, () => {
    next();
  });
}
