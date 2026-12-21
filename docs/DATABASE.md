# CivicConnect Database Design

> Status: **Phase 0 skeleton** — schemas and indexes will be added in Phases 1–8.

## Planned Engines

- **MongoDB 8.0** (Atlas in staging/production; `mongo:8.0` in local Compose) — primary document store & geospatial (`2dsphere`) index engine.
- **Redis 7.4** (`redis:7.4.8-alpine` locally; managed Redis in staging/prod) — rate limiting, BullMQ job queues, Socket.IO Redis adapter, short-lived hotspot caches.

## Implemented Collections (Phases 2–3)

- `users`, `refreshtokens`, `actiontokens`, `auditlogs` (Phase 2).
- `geounits`: versioned `STATE` / `DISTRICT` / `CITY` / `WARD` boundaries (`2dsphere` index on `boundary`, unique `{ type: 1, code: 1 }`, `{ type: 1, parentId: 1, name: 1 }`), carrying `source`, `sourceLicence`, `version` metadata; seeded with all 36 official India LGD State/UT codes (`GODL-India`) and non-overlapping simplified development polygons.
- `authorities`: `name`, `type`, `stateName`, `geoUnitIds[]` (`{ geoUnitIds: 1, onboardingStatus: 1 }`), optional `coverage` (`2dsphere` sparse index), `categories[]`, `onboardingStatus` (`LISTED` | `INVITED` | `ACTIVE`), `defaultSlaHours`, `slaRules[]`.
- `departments`: `authorityId`, `name` (unique `{ authorityId: 1, name: 1 }`), `categories[]`.

## Planned Collections (Phases 4–8)

- `users`, `refreshtokens` (TTL index on `expiresAt`)
- `geounits` (`2dsphere` boundary index, code/parent lookups)
- `authorities`, `departments` (`2dsphere` coverage index, onboarding status)
- `issues` (`2dsphere` `[lng, lat]` point index, `{status, category, createdAt}`, `{authorityId, status, priorityScore: -1}`, `{reportedBy, createdAt}`, `{ 'address.state': 1, 'address.district': 1, 'address.city': 1 }`, text index, unique `publicId`)
- `issuehistories` (append-only), `comments` (`PUBLIC` vs `INTERNAL`), `upvotes` (unique `{issueId, userId}`), `notifications`, `auditlogs`, `reports`
