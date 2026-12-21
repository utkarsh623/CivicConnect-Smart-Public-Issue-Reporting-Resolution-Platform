import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { CSRF_COOKIE_NAME } from '../lib/cookies.js';
import { verifyCsrfToken } from '../lib/crypto.js';
import { forbidden } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createCsrfMiddleware(csrfSecret: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const method = req.method.toUpperCase();
    // Presigned local PUT uploads authenticate via HMAC query signature rather than cookies
    if (SAFE_METHODS.has(method) || (method === 'PUT' && req.path === '/uploads/direct')) {
      next();
      return;
    }

    const cookies = req.cookies as Record<string, unknown> | undefined;
    const cookieToken =
      typeof cookies?.[CSRF_COOKIE_NAME] === 'string' ? cookies[CSRF_COOKIE_NAME] : '';
    const headerToken = req.header('x-csrf-token') ?? '';

    if (!cookieToken || !headerToken) {
      next(forbidden('Missing CSRF token', 'CSRF_INVALID'));
      return;
    }

    const cookieBuf = Buffer.from(cookieToken, 'utf8');
    const headerBuf = Buffer.from(headerToken, 'utf8');
    const matches = cookieBuf.length === headerBuf.length && timingSafeEqual(cookieBuf, headerBuf);

    if (!matches || !verifyCsrfToken(csrfSecret, headerToken)) {
      next(forbidden('Invalid CSRF token', 'CSRF_INVALID'));
      return;
    }

    next();
  };
}
