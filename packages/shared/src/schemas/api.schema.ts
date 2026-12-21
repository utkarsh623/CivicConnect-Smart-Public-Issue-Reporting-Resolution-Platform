import { z } from 'zod';

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string().min(1),
  version: z.string().min(1),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const dependencyStateSchema = z.enum(['up', 'down']);
export type DependencyState = z.infer<typeof dependencyStateSchema>;

export const readyResponseSchema = z.object({
  ok: z.boolean(),
  service: z.string().min(1),
  checks: z.object({
    mongo: dependencyStateSchema,
    redis: dependencyStateSchema,
  }),
  timestamp: z.string().datetime(),
});
export type ReadyResponse = z.infer<typeof readyResponseSchema>;

export const platformMetaSchema = z.object({
  ok: z.literal(true),
  appName: z.string().min(1),
  tagline: z.string().min(1),
  disclosure: z.string().min(1),
  emergencyNotice: z.string().min(1),
  environment: z.string().min(1),
});
export type PlatformMeta = z.infer<typeof platformMetaSchema>;

export const apiErrorEnvelopeSchema = z.object({
  ok: z.literal(false),
  requestId: z.string().optional(),
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorEnvelope = z.infer<typeof apiErrorEnvelopeSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
