import type { NextFunction, Request, Response } from 'express';
import { can, type PolicyAction, type PolicyResource } from '@civicconnect/shared';
import { ACCESS_COOKIE_NAME } from '../lib/cookies.js';
import { verifyAccessToken } from '../lib/crypto.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { findActiveUserById } from '../modules/users/user.repository.js';

export function createRequireAuth(jwtAccessSecret: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken =
      typeof cookies?.[ACCESS_COOKIE_NAME] === 'string' ? cookies[ACCESS_COOKIE_NAME] : '';

    if (!rawToken) {
      next(unauthorized('Authentication cookie missing', 'UNAUTHORIZED'));
      return;
    }

    try {
      const payload = await verifyAccessToken(rawToken, jwtAccessSecret);
      const user = await findActiveUserById(payload.sub);
      if (!user) {
        next(unauthorized('Account unavailable or inactive', 'UNAUTHORIZED'));
        return;
      }

      req.authUser = {
        id: user.id,
        role: user.role,
        isActive: user.isActive,
        isEmailVerified: user.isEmailVerified,
        authorityId: user.authorityId,
        state: user.state,
        email: user.email,
        name: user.name,
      };
      next();
    } catch {
      next(unauthorized('Invalid or expired access token', 'TOKEN_EXPIRED'));
    }
  };
}

export function createOptionalAuth(jwtAccessSecret: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken =
      typeof cookies?.[ACCESS_COOKIE_NAME] === 'string' ? cookies[ACCESS_COOKIE_NAME] : '';
    if (!rawToken) {
      next();
      return;
    }

    try {
      const payload = await verifyAccessToken(rawToken, jwtAccessSecret);
      const user = await findActiveUserById(payload.sub);
      if (user) {
        req.authUser = {
          id: user.id,
          role: user.role,
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
          authorityId: user.authorityId,
          state: user.state,
          email: user.email,
          name: user.name,
        };
      }
    } catch {
      // Optional auth ignores expired/invalid tokens on public read routes
    }
    next();
  };
}

export function requirePolicy(
  action: PolicyAction,
  resolveResource?: (
    req: Request,
  ) => Promise<PolicyResource | undefined> | PolicyResource | undefined,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.authUser) {
      next(unauthorized('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    const resource = resolveResource ? await resolveResource(req) : undefined;
    if (!can(req.authUser, action, resource)) {
      next(forbidden('You do not have permission to perform this action', 'FORBIDDEN'));
      return;
    }

    next();
  };
}
