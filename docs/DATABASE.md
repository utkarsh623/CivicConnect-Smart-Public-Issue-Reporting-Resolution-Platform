# CivicConnect Database Design

> Status: **Phase 0 skeleton** — schemas and indexes will be added in Phases 1–8.

## Planned Engines

- **MongoDB 8.0** (Atlas in staging/production; `mongo:8.0` in local Compose) — primary document store & geospatial (`2dsphere`) index engine.
- **Redis 7.4** (`redis:7.4.8-alpine` locally; managed Redis in staging/prod) — rate limiting, BullMQ job queues, Socket.IO Redis adapter, short-lived hotspot caches.

## Implemented Collections (Phase 2)

- `users`: unique lowercased `email`, `passwordHash` (`select: false`), `role`, `authorityId`, `state`, `locale`, `isEmailVerified`, `isActive`, `failedLoginCount`, `lockedUntil`, `consent`, `deletedAt`; indexed on `{ role: 1, state: 1 }` and `{ authorityId: 1, role: 1 }`.
- `refreshtokens`: keyed SHA-256 `tokenHash` (unique), `family` (indexed), `userId` (indexed), `revokedAt`, `replacedByHash`, TTL index `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).
- `actiontokens`: single-use `VERIFY_EMAIL` and `RESET_PASSWORD` SHA-256 token hashes with `usedAt` and TTL index `{ expiresAt: 1 }`.
- `auditlogs`: append-only security/role-change events (`actorId`, `action`, `targetType`, `targetId`, `before`, `after`, `ipHash`, `createdAt: -1`).

## Planned Collections (Phases 3–8)

- `users`, `refreshtokens` (TTL index on `expiresAt`)
- `geounits` (`2dsphere` boundary index, code/parent lookups)
- `authorities`, `departments` (`2dsphere` coverage index, onboarding status)
- `issues` (`2dsphere` `[lng, lat]` point index, `{status, category, createdAt}`, `{authorityId, status, priorityScore: -1}`, `{reportedBy, createdAt}`, `{ 'address.state': 1, 'address.district': 1, 'address.city': 1 }`, text index, unique `publicId`)
- `issuehistories` (append-only), `comments` (`PUBLIC` vs `INTERNAL`), `upvotes` (unique `{issueId, userId}`), `notifications`, `auditlogs`, `reports`
