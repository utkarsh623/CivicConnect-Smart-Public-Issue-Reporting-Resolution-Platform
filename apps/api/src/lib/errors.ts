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

export function notFound(message = 'Route not found'): AppError {
  return new AppError({ statusCode: 404, code: 'NOT_FOUND', message });
}

export function serviceUnavailable(message: string, details?: unknown): AppError {
  return new AppError({
    statusCode: 503,
    code: 'SERVICE_UNAVAILABLE',
    message,
    details,
  });
}
