import type { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE_NAME = 'cc_access';
export const REFRESH_COOKIE_NAME = 'cc_refresh';
export const CSRF_COOKIE_NAME = 'cc_csrf';

export interface CookieConfig {
  secure: boolean;
  domain?: string | undefined;
  accessMaxAgeMs: number;
  refreshMaxAgeMs: number;
}

function baseCookieOptions(config: CookieConfig): CookieOptions {
  return {
    secure: config.secure,
    sameSite: 'lax',
    ...(config.domain ? { domain: config.domain } : {}),
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string; csrfToken: string },
  config: CookieConfig,
): void {
  const base = baseCookieOptions(config);

  res.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
    ...base,
    httpOnly: true,
    path: '/api',
    maxAge: config.accessMaxAgeMs,
  });

  res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...base,
    httpOnly: true,
    path: '/api/v1/auth',
    maxAge: config.refreshMaxAgeMs,
  });

  res.cookie(CSRF_COOKIE_NAME, tokens.csrfToken, {
    ...base,
    httpOnly: false,
    path: '/',
    maxAge: config.refreshMaxAgeMs,
  });
}

export function setCsrfCookie(res: Response, csrfToken: string, config: CookieConfig): void {
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...baseCookieOptions(config),
    httpOnly: false,
    path: '/',
    maxAge: config.refreshMaxAgeMs,
  });
}

export function clearAuthCookies(res: Response, config: CookieConfig): void {
  const base = baseCookieOptions(config);
  res.clearCookie(ACCESS_COOKIE_NAME, { ...base, httpOnly: true, path: '/api' });
  res.clearCookie(REFRESH_COOKIE_NAME, { ...base, httpOnly: true, path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE_NAME, { ...base, httpOnly: false, path: '/' });
}
