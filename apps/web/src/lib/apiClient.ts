export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string | undefined;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    requestId?: string | undefined;
  }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
  }
}

export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export function getSocketOrigin(baseUrl: string = API_BASE): string | undefined {
  if (/^https?:\/\//i.test(baseUrl)) {
    return new URL(baseUrl).origin;
  }
  return undefined;
}
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return undefined;
}

async function ensureCsrfToken(): Promise<string | undefined> {
  const existing = readCookie('cc_csrf');
  if (existing) {
    return existing;
  }
  const res = await fetch(`${API_BASE}/auth/csrf`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    return undefined;
  }
  const body = (await res.json()) as { csrfToken?: unknown };
  return typeof body.csrfToken === 'string' ? body.csrfToken : readCookie('cc_csrf');
}

async function tryRefreshSession(): Promise<boolean> {
  const csrf = await ensureCsrfToken();
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
  });
  return res.ok;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { allowStatus?: number[]; skipRefresh?: boolean } = {},
): Promise<{ status: number; data: T }> {
  const { allowStatus, skipRefresh, headers, ...init } = options;
  const method = (init.method ?? 'GET').toUpperCase();
  const extraHeaders: Record<string, string> = {};

  if (!SAFE_METHODS.has(method)) {
    const csrf = await ensureCsrfToken();
    if (csrf) {
      extraHeaders['X-CSRF-Token'] = csrf;
    }
  }

  const execute = () =>
    fetch(`${API_BASE}${path}`, {
      ...init,
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...extraHeaders,
        ...headers,
      },
    });

  let response = await execute();

  if (
    response.status === 401 &&
    !skipRefresh &&
    !path.startsWith('/auth/refresh') &&
    !path.startsWith('/auth/login')
  ) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      const updatedCsrf = readCookie('cc_csrf');
      if (!SAFE_METHODS.has(method) && updatedCsrf) {
        extraHeaders['X-CSRF-Token'] = updatedCsrf;
      }
      response = await execute();
    }
  }

  const rawPayload: unknown = await response.json();
  const payload =
    typeof rawPayload === 'object' && rawPayload !== null
      ? (rawPayload as Record<string, unknown>)
      : {};
  const isAllowed = response.ok || (allowStatus?.includes(response.status) ?? false);

  if (!isAllowed) {
    const errorObj =
      typeof payload.error === 'object' && payload.error !== null
        ? (payload.error as Record<string, unknown>)
        : undefined;
    throw new ApiClientError({
      status: response.status,
      code: typeof errorObj?.code === 'string' ? errorObj.code : 'REQUEST_FAILED',
      message: typeof errorObj?.message === 'string' ? errorObj.message : `HTTP ${response.status}`,
      requestId: typeof payload.requestId === 'string' ? payload.requestId : undefined,
    });
  }

  return { status: response.status, data: rawPayload as T };
}
