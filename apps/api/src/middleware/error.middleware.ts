import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getRequestId } from '../lib/requestContext.js';
import { captureApiException } from '../lib/sentry.js';

interface JsonSyntaxError extends SyntaxError {
  status?: number;
  body?: unknown;
}

function isMalformedJsonError(err: unknown): err is JsonSyntaxError {
  return (
    err instanceof SyntaxError &&
    typeof (err as JsonSyntaxError).status === 'number' &&
    (err as JsonSyntaxError).status === 400 &&
    'body' in err
  );
}

export function createErrorMiddleware(nodeEnv = process.env.NODE_ENV ?? 'development') {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const requestId = getRequestId();

    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        ok: false,
        ...(requestId ? { requestId } : {}),
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        ok: false,
        ...(requestId ? { requestId } : {}),
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      });
      return;
    }

    if (isMalformedJsonError(err)) {
      res.status(400).json({
        ok: false,
        ...(requestId ? { requestId } : {}),
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body',
        },
      });
      return;
    }

    const message =
      nodeEnv === 'production'
        ? 'Internal server error'
        : err instanceof Error
          ? err.message
          : 'Internal server error';

    logger.error({ err }, 'Unhandled error in Express request');
    captureApiException(err);

    res.status(500).json({
      ok: false,
      ...(requestId ? { requestId } : {}),
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    });
  };
}
