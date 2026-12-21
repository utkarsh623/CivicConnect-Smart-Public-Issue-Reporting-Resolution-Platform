import { describe, expect, it } from 'vitest';
import {
  APP_NAME,
  EMERGENCY_NOTICE,
  INDEPENDENT_PLATFORM_NOTICE,
  ISSUE_STATUSES,
  ROLES,
  canRoleTransitionIssue,
  healthResponseSchema,
  isWithinIndiaBounds,
  paginationQuerySchema,
  readyResponseSchema,
} from './index.js';

describe('@civicconnect/shared Phase 1 contracts', () => {
  it('exposes honest disclosure and 112 helpline notice', () => {
    expect(APP_NAME).toBe('CivicConnect');
    expect(INDEPENDENT_PLATFORM_NOTICE.toLowerCase()).toContain('independent');
    expect(EMERGENCY_NOTICE).toContain('112');
  });

  it('validates health and readiness schemas', () => {
    expect(
      healthResponseSchema.safeParse({
        ok: true,
        service: 'civicconnect-api',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
        uptimeSeconds: 12.4,
      }).success,
    ).toBe(true);

    expect(
      readyResponseSchema.safeParse({
        ok: false,
        service: 'civicconnect-api',
        checks: { mongo: 'up', redis: 'down' },
        timestamp: new Date().toISOString(),
      }).success,
    ).toBe(true);
  });

  it('enforces bounded pagination (limit <= 50)', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(paginationQuerySchema.safeParse({ page: 1, limit: 51 }).success).toBe(false);
  });

  it('validates India coordinates ([lng, lat]) and rejects swapped coords', () => {
    // New Delhi: lng ~77.209, lat ~28.6139
    expect(isWithinIndiaBounds(77.209, 28.6139)).toBe(true);
    // Swapped [lat, lng] fails
    expect(isWithinIndiaBounds(28.6139, 77.209)).toBe(false);
  });

  it('enforces state machine transitions by role', () => {
    expect(ROLES).toContain('MODERATOR');
    expect(ISSUE_STATUSES).toContain('DUPLICATE');
    expect(canRoleTransitionIssue('SUBMITTED', 'RESOLVED', 'SUPER_ADMIN')).toBe(false);
    expect(canRoleTransitionIssue('IN_PROGRESS', 'RESOLVED', 'CITIZEN')).toBe(false);
    expect(canRoleTransitionIssue('IN_PROGRESS', 'RESOLVED', 'DEPARTMENT_STAFF')).toBe(true);
    expect(canRoleTransitionIssue('RESOLVED', 'REOPENED', 'CITIZEN')).toBe(true);
  });
});
