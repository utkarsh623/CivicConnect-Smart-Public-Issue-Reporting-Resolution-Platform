export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(options: {
    statusCode: number;
    code: string;
    message: string;
    details?: unknown;
    isOperational?: boolean | undefined;
  }) {
    super(options.message);
    this.name = 'AppError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.isOperational = options.isOperational ?? true;
    this.details = options.details;
  }
}

export function badRequest(message: string, details?: unknown): AppError {
  return new AppError({ statusCode: 400, code: 'BAD_REQUEST', message, details });
}

export function unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED'): AppError {
  return new AppError({ statusCode: 401, code, message });
}

export function forbidden(message = 'Insufficient permissions', code = 'FORBIDDEN'): AppError {
  return new AppError({ statusCode: 403, code, message });
}

export function notFound(message = 'Route not found'): AppError {
  return new AppError({ statusCode: 404, code: 'NOT_FOUND', message });
}

export function conflict(message: string, code = 'CONFLICT'): AppError {
  return new AppError({ statusCode: 409, code, message });
}

export function locked(message: string, code = 'ACCOUNT_LOCKED'): AppError {
  return new AppError({ statusCode: 423, code, message });
}

export function tooManyRequests(message = 'Too many requests'): AppError {
  return new AppError({ statusCode: 429, code: 'RATE_LIMITED', message });
}

export function serviceUnavailable(message: string, details?: unknown): AppError {
  return new AppError({
    statusCode: 503,
    code: 'SERVICE_UNAVAILABLE',
    message,
    details,
  });
}
