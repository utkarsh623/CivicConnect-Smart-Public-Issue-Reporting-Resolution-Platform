import { describe, expect, it } from 'vitest';
import {
  APP_NAME,
  EMERGENCY_NOTICE,
  INDEPENDENT_PLATFORM_NOTICE,
  healthResponseSchema,
} from './index.js';

describe('@civicconnect/shared metadata & schemas', () => {
  it('exposes honest disclosure and emergency constants', () => {
    expect(APP_NAME).toBe('CivicConnect');
    expect(INDEPENDENT_PLATFORM_NOTICE.toLowerCase()).toContain('independent');
    expect(EMERGENCY_NOTICE).toContain('112');
  });

  it('validates health payload shape', () => {
    const parsed = healthResponseSchema.safeParse({
      ok: true,
      service: 'civicconnect-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    });
    expect(parsed.success).toBe(true);
  });
});
