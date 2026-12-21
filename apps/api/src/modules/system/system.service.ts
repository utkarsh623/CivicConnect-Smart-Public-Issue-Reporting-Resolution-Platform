import {
  APP_NAME,
  APP_TAGLINE,
  EMERGENCY_NOTICE,
  INDEPENDENT_PLATFORM_NOTICE,
  type DependencyState,
  type HealthResponse,
  type PlatformMeta,
  type ReadyResponse,
} from '@civicconnect/shared';

export interface ReadinessCheckers {
  checkMongo: () => Promise<DependencyState>;
  checkRedis: () => Promise<DependencyState>;
}

export function getHealthPayload(): HealthResponse {
  return {
    ok: true,
    service: 'civicconnect-api',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime() * 100) / 100,
  };
}

export async function getReadinessPayload(
  checkers: ReadinessCheckers,
): Promise<{ statusCode: 200 | 503; body: ReadyResponse }> {
  const [mongo, redis] = await Promise.all([checkers.checkMongo(), checkers.checkRedis()]);
  const ok = mongo === 'up' && redis === 'up';

  return {
    statusCode: ok ? 200 : 503,
    body: {
      ok,
      service: 'civicconnect-api',
      checks: { mongo, redis },
      timestamp: new Date().toISOString(),
    },
  };
}

export function getPlatformMetaPayload(environment: string): PlatformMeta {
  return {
    ok: true,
    appName: APP_NAME,
    tagline: APP_TAGLINE,
    disclosure: INDEPENDENT_PLATFORM_NOTICE,
    emergencyNotice: EMERGENCY_NOTICE,
    environment,
  };
}
