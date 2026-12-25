import pino, { type Logger } from 'pino';
import { getRequestId } from './requestContext.js';

export function createLogger(level: string = process.env.LOG_LEVEL ?? 'info'): Logger {
  return pino({
    level,
    base: { service: 'civicconnect-api' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-captcha-token"]',
        'req.body.captchaToken',
        '*.captchaToken',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.refreshToken',
        '*.email',
        '*.phone',
      ],
      censor: '[REDACTED]',
    },
    mixin() {
      const requestId = getRequestId();
      return requestId ? { requestId } : {};
    },
  });
}

export const logger = createLogger();
