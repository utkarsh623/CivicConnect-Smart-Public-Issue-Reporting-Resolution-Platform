import { z } from 'zod';

export const API_KEY_SCOPES = ['open311:read', 'analytics:read'] as const;
export const apiKeyScopeSchema = z.enum(API_KEY_SCOPES);
export type ApiKeyScope = z.infer<typeof apiKeyScopeSchema>;

export const createApiKeySchema = z.object({
  name: z.string().trim().min(3, 'Name must be at least 3 characters').max(80),
  scopes: z.array(apiKeyScopeSchema).min(1).default(['open311:read']),
  rateLimitPerMin: z.coerce.number().int().min(5).max(600).default(60),
  expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
});
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

export interface PublicApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  rateLimitPerMin: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateApiKeyResponse {
  ok: true;
  apiKey: PublicApiKey;
  /** Raw secret shown ONLY once at creation; store safely in a secret manager. */
  rawKey: string;
}
