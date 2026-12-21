// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { initWebSentry, scrubWebSentryEvent } from './sentry';

describe('Web Sentry opt-in init and PII scrubbing', () => {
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
});
