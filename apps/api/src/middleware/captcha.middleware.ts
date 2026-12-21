import type { Request, RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';

export interface CaptchaConfig {
  provider: 'none' | 'turnstile';
  secretKey?: string | undefined;
  verifyFn?: ((token: string, remoteIp: string) => Promise<{ success: boolean }>) | undefined;
}

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function createCaptchaMiddleware(config: CaptchaConfig): RequestHandler {
  if (config.provider === 'none') {
    return (_req, _res, next) => next();
  }

  const verify =
    config.verifyFn ??
    (async (token: string, remoteIp: string): Promise<{ success: boolean }> => {
      if (!config.secretKey) {
        return { success: false };
      }
      const body = new URLSearchParams({
        secret: config.secretKey,
        response: token,
        remoteip: remoteIp,
      });
      const response = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!response.ok) return { success: false };
      const parsed = (await response.json()) as { success?: boolean };
      return { success: parsed.success === true };
    });

  return (req: Request, _res, next) => {
    void (async () => {
      const headerToken = req.header('x-captcha-token')?.trim() ?? '';
      const bodyToken =
        req.body &&
        typeof req.body === 'object' &&
        typeof (req.body as { captchaToken?: unknown }).captchaToken === 'string'
          ? (req.body as { captchaToken: string }).captchaToken.trim()
          : '';
      const token = headerToken || bodyToken;

      if (!token) {
        next(
          new AppError({
            statusCode: 400,
            code: 'CAPTCHA_FAILED',
            message: 'Human verification challenge token is required.',
          }),
        );
        return;
      }

      const result = await verify(token, req.ip ?? 'unknown').catch(() => ({ success: false }));
      if (!result.success) {
        next(
          new AppError({
            statusCode: 400,
            code: 'CAPTCHA_FAILED',
            message: 'Human verification challenge failed. Please try again.',
          }),
        );
        return;
      }
      next();
    })();
  };
}
