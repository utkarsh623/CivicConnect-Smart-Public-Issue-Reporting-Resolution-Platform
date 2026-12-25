// The access cookie is scoped to /api, including the Socket.IO handshake.
export const REALTIME_PATH = '/api/socket.io';

export const APP_NAME = 'CivicConnect';
export const APP_TAGLINE = 'Report. Track. Resolve.';

export const INDEPENDENT_PLATFORM_NOTICE =
  'CivicConnect is an independent civic-tech platform, not an official government service. Official tracking applies only where a local authority has onboarded.';

export const EMERGENCY_NOTICE = 'Emergency? Call 112 (India national emergency helpline).';

export * from './constants/roles.js';
export * from './constants/issueStatus.js';
export * from './constants/categories.js';
export * from './schemas/api.schema.js';
export * from './schemas/apiKey.schema.js';
export * from './schemas/auth.schema.js';
export * from './schemas/geo.schema.js';
export * from './schemas/issue.schema.js';
export * from './schemas/moderation.schema.js';
export * from './schemas/notification.schema.js';
export * from './schemas/smart.schema.js';
export * from './policies/rbac.policy.js';
export * from './telemetry.js';
