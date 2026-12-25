// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getSocketOrigin } from './apiClient';
import { initWebSentry, scrubWebSentryEvent } from './sentry';

describe('Web Sentry opt-in init and PII scrubbing', () => {
  it('omits verification links and navigation history from diagnostics', () => {
    expect(
      scrubWebSentryEvent({
        request: {
          url: 'https://example.invalid/verify-email?token=private#extra',
          data: { password: 'private' },
        },
        breadcrumbs: [{ category: 'navigation', data: { from: '/verify-email?token=private' } }],
      }),
    ).toEqual({ request: { url: 'https://example.invalid/verify-email' } });
  });

  it('stays disabled without DSN and strips email/IP from events', () => {
    expect(initWebSentry('')).toBe(false);
    expect(initWebSentry(undefined)).toBe(false);
    expect(scrubWebSentryEvent({})).toEqual({});
    const cleaned = scrubWebSentryEvent({
      user: { id: 'u1', email: 'asha@example.in', ip_address: '10.0.0.1' },
    });
    expect(cleaned.user?.id).toBe('u1');
    expect(cleaned.user?.email).toBeUndefined();
    expect(cleaned.user?.ip_address).toBeUndefined();
  });

  it('derives Socket.IO origin from absolute API base URLs and ignores relative paths', () => {
    expect(getSocketOrigin('https://api.civicconnect.example.in/api/v1')).toBe(
      'https://api.civicconnect.example.in',
    );
    expect(getSocketOrigin('http://localhost:4000/api/v1')).toBe('http://localhost:4000');
    expect(getSocketOrigin('/api/v1')).toBeUndefined();
  });
});
