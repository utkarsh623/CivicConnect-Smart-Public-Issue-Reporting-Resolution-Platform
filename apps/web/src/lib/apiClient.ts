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

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { allowStatus?: number[] } = {},
): Promise<{ status: number; data: T }> {
  const { allowStatus, headers, ...init } = options;
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...headers,
    },
  });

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
