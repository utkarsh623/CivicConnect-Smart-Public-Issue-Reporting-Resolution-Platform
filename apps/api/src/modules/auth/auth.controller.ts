import type { Request, Response } from 'express';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from '@civicconnect/shared';
import {
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  setAuthCookies,
  setCsrfCookie,
  type CookieConfig,
} from '../../lib/cookies.js';
import { unauthorized } from '../../lib/errors.js';
import { findActiveUserById } from '../users/user.repository.js';
import type { AuthService, RequestMeta } from './auth.service.js';

function getRequestMeta(req: Request): RequestMeta {
  return {
    ip: req.ip ?? req.socket.remoteAddress ?? 'unknown',
    userAgent: req.header('user-agent') ?? 'unknown',
  };
}

function getRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const val = cookies?.[REFRESH_COOKIE_NAME];
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

export function createAuthController(options: {
  authService: AuthService;
  cookieConfig: CookieConfig;
}) {
  const { authService, cookieConfig } = options;

  return {
    csrf(_req: Request, res: Response): void {
      const csrfToken = authService.issueCsrfToken();
      setCsrfCookie(res, csrfToken, cookieConfig);
      res.status(200).json({ ok: true, csrfToken });
    },

    async register(req: Request, res: Response): Promise<void> {
      const body = (res.locals.validated as { body: RegisterInput }).body;
      const result = await authService.register(body, getRequestMeta(req));
      setAuthCookies(res, result.tokens, cookieConfig);
      res.status(201).json({ ok: true, user: result.user });
    },

    async login(req: Request, res: Response): Promise<void> {
      const body = (res.locals.validated as { body: LoginInput }).body;
      const result = await authService.login(body, getRequestMeta(req));
      setAuthCookies(res, result.tokens, cookieConfig);
      res.status(200).json({ ok: true, user: result.user });
    },

    async refresh(req: Request, res: Response): Promise<void> {
      try {
        const result = await authService.refresh(getRefreshCookie(req), getRequestMeta(req));
        setAuthCookies(res, result.tokens, cookieConfig);
        res.status(200).json({ ok: true, user: result.user });
      } catch (err) {
        clearAuthCookies(res, cookieConfig);
        throw err;
      }
    },

    async logout(req: Request, res: Response): Promise<void> {
      await authService.logout(getRefreshCookie(req), getRequestMeta(req));
      clearAuthCookies(res, cookieConfig);
      res.status(200).json({ ok: true });
    },

    async verifyEmail(req: Request, res: Response): Promise<void> {
      const body = (res.locals.validated as { body: VerifyEmailInput }).body;
      const user = await authService.verifyEmail(body, getRequestMeta(req));
      res.status(200).json({ ok: true, user });
    },

    async resendVerification(req: Request, res: Response): Promise<void> {
      if (!req.authUser) {
        throw unauthorized();
      }
      await authService.resendVerification(req.authUser.id);
      res.status(200).json({ ok: true });
    },

    async forgotPassword(req: Request, res: Response): Promise<void> {
      const body = (res.locals.validated as { body: ForgotPasswordInput }).body;
      await authService.forgotPassword(body, getRequestMeta(req));
      res.status(200).json({
        ok: true,
        message: 'If an account with that email exists, a reset link has been sent.',
      });
    },

    async resetPassword(req: Request, res: Response): Promise<void> {
      const body = (res.locals.validated as { body: ResetPasswordInput }).body;
      await authService.resetPassword(body, getRequestMeta(req));
      clearAuthCookies(res, cookieConfig);
      res.status(200).json({ ok: true });
    },

    async me(req: Request, res: Response): Promise<void> {
      if (!req.authUser) {
        throw unauthorized();
      }
      const user = await findActiveUserById(req.authUser.id);
      if (!user) {
        throw unauthorized();
      }
      res.status(200).json({ ok: true, user });
    },

    async listSessions(req: Request, res: Response): Promise<void> {
      if (!req.authUser) {
        throw unauthorized();
      }
      const sessions = await authService.listSessions(req.authUser.id, getRefreshCookie(req));
      res.status(200).json({ ok: true, sessions });
    },

    async revokeSession(req: Request, res: Response): Promise<void> {
      if (!req.authUser) {
        throw unauthorized();
      }
      const params = (res.locals.validated as { params: { id: string } }).params;
      await authService.revokeSession(req.authUser, params.id, getRequestMeta(req));
      res.status(200).json({ ok: true });
    },
  };
}
