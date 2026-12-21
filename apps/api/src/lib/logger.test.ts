import { PassThrough } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { getRequestId, requestContext } from './requestContext.js';

describe('Pino requestContext & PII redaction contract', () => {
  it('propagates requestId via AsyncLocalStorage and redacts sensitive fields', () => {
    const chunks: string[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));

    const testLogger = pino(
      {
        redact: {
          paths: ['password', 'token', 'email'],
          censor: '[REDACTED]',
        },
        mixin() {
          const requestId = getRequestId();
          return requestId ? { requestId } : {};
        },
      },
      stream,
    );

    requestContext.run({ requestId: 'req-abc-123' }, () => {
      testLogger.info(
        { password: 'secret-value', token: 'jwt-123', email: 'a@b.in', action: 'test' },
        'audit event',
      );
    });

    const line = JSON.parse(chunks.join('')) as Record<string, unknown>;
    expect(line.requestId).toBe('req-abc-123');
    expect(line.password).toBe('[REDACTED]');
    expect(line.token).toBe('[REDACTED]');
    expect(line.email).toBe('[REDACTED]');
    expect(line.action).toBe('test');
  });
});
