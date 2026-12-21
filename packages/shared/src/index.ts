import { z } from 'zod';

export const APP_NAME = 'CivicConnect';
export const APP_TAGLINE = 'Report. Track. Resolve.';

export const INDEPENDENT_PLATFORM_NOTICE =
  'CivicConnect is an independent civic-tech platform, not an official government service. Official tracking applies only where a local authority has onboarded.';

export const EMERGENCY_NOTICE = 'Emergency? Call 112 (India national emergency helpline).';

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string().min(1),
  version: z.string().min(1),
  timestamp: z.string().datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
