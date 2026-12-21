import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@civicconnect/shared';
import type { CookieConfig } from '../../lib/cookies.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import type { AuthRateLimiters } from '../../middleware/rateLimit.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createAuthController } from './auth.controller.js';
import type { AuthService } from './auth.service.js';

const idParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function createAuthRouter(options: {
  authService: AuthService;
  cookieConfig: CookieConfig;
  requireAuth: RequestHandler;
  rateLimiters: AuthRateLimiters;
  captchaMiddleware?: RequestHandler | undefined;
}): Router {
  const router = Router();
  const controller = createAuthController({
    authService: options.authService,
    cookieConfig: options.cookieConfig,
  });

  router.get('/csrf', (req, res) => controller.csrf(req, res));

  const registerHandlers: RequestHandler[] = options.captchaMiddleware
    ? [
        options.rateLimiters.authMutation,
        options.captchaMiddleware,
        validateRequest({ body: registerSchema }),
      ]
    : [options.rateLimiters.authMutation, validateRequest({ body: registerSchema })];

  router.post('/register', ...registerHandlers, (req, res) => controller.register(req, res));
  router.post(
    '/login',
    options.rateLimiters.authMutation,
    validateRequest({ body: loginSchema }),
    (req, res) => controller.login(req, res),
  );
  router.post('/refresh', options.rateLimiters.authMutation, (req, res) =>
    controller.refresh(req, res),
  );
  router.post('/logout', (req, res) => controller.logout(req, res));

  router.post(
    '/verify-email',
    options.rateLimiters.authMutation,
    validateRequest({ body: verifyEmailSchema }),
    (req, res) => controller.verifyEmail(req, res),
  );
  router.post(
    '/resend-verification',
    options.rateLimiters.authMutation,
    options.requireAuth,
    (req, res) => controller.resendVerification(req, res),
  );

  router.post(
    '/forgot-password',
    options.rateLimiters.passwordRecovery,
    validateRequest({ body: forgotPasswordSchema }),
    (req, res) => controller.forgotPassword(req, res),
  );
  router.post(
    '/reset-password',
    options.rateLimiters.passwordRecovery,
    validateRequest({ body: resetPasswordSchema }),
    (req, res) => controller.resetPassword(req, res),
  );

  router.get('/me', options.requireAuth, requirePolicy('me:read'), (req, res) =>
    controller.me(req, res),
  );
  router.get('/sessions', options.requireAuth, requirePolicy('auth:manage_sessions'), (req, res) =>
    controller.listSessions(req, res),
  );
  router.delete(
    '/sessions/:id',
    options.requireAuth,
    requirePolicy('auth:manage_sessions'),
    validateRequest({ params: idParamSchema }),
    (req, res) => controller.revokeSession(req, res),
  );

  return router;
}
