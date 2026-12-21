# CivicConnect Database Design

> Status: **Phase 9 — Abuse Reports & Complete Core Schema**

## Planned Engines

- **MongoDB 8.0** (Atlas in staging/production; `mongo:8.0` in local Compose) — primary document store & geospatial (`2dsphere`) index engine.
- **Redis 7.4** (`redis:7.4.8-alpine` locally; managed Redis in staging/prod) — rate limiting, BullMQ job queues, Socket.IO Redis adapter, short-lived hotspot caches.

## Implemented Collections (Phases 2–4)

- `users`, `refreshtokens`, `actiontokens`, `auditlogs` (Phase 2).
- `geounits`: versioned `STATE` / `DISTRICT` / `CITY` / `WARD` boundaries (`2dsphere` index on `boundary`, unique `{ type: 1, code: 1 }`, `{ type: 1, parentId: 1, name: 1 }`), carrying `source`, `sourceLicence`, `version` metadata; seeded with all 36 official India LGD State/UT codes (`GODL-India`) and non-overlapping simplified development polygons.
- `authorities`: `name`, `type`, `stateName`, `geoUnitIds[]` (`{ geoUnitIds: 1, onboardingStatus: 1 }`), optional `coverage` (`2dsphere` sparse index), `categories[]`, `onboardingStatus` (`LISTED` | `INVITED` | `ACTIVE`), `defaultSlaHours`, `slaRules[]`.
- `departments`: `authorityId`, `name` (unique `{ authorityId: 1, name: 1 }`), `categories[]`.
- `counters`: atomic yearly sequences (`key: 'issue:2026'`, `seq`) backing race-free `CC-YYYY-NNNNNN` `publicId` generation.
- `issues`: GeoJSON `location` (`2dsphere`, `[lng, lat]` strictly), sanitized media metadata (`images[]`, `resolutionImages[]`, `reopenAttachments[]`), routing snapshot (`routingStatus`, `authorityId`, `departmentId`, `assignedTo`, `assignedToName`), `rejectionReasonCode`, `duplicateOf`, `reopenCount`, `priorityScore`, `slaDueAt`, `resolvedAt`, `closedAt`, `reporterFirstName`, `anonymousDisplay`, and `visibility`; indexed with `{ location: '2dsphere' }`, unique `publicId`, `{ visibility: 1, status: 1, category: 1, createdAt: -1 }`, `{ authorityId: 1, status: 1, priorityScore: -1 }`, `{ reportedBy: 1, createdAt: -1 }`, `{ 'address.state': 1, 'address.district': 1, 'address.city': 1 }`, and text index on `title` + `description`.
- `issuehistories`: append-only audit trail (`issueId`, `actorId`, `actorRole`, `from`, `to`, `remarks`, `meta` archiving `ipHash`/`uaHash`/prior resolution proof photos, `{ issueId: 1, createdAt: 1 }`).
- `comments`: `issueId`, `userId`, `authorFirstName`, `authorRole`, `body`, `kind` (`PUBLIC` | `INTERNAL`), `attachments[]` (`{ issueId: 1, createdAt: 1 }`).
- `notifications`: persisted alert inbox (`userId`, `issueId`, `issuePublicId`, `type`, `title`, `body`, `readAt`, `channels`), indexed `{ userId: 1, createdAt: -1 }` and `{ userId: 1, readAt: 1 }`.
- `issues` also tracks `slaState` (`ON_TRACK` | `AT_RISK` | `OVERDUE`), `slaAlertedAt`, and `slaEscalatedAt`.

## Added Collections & Indexes (Phase 8)

- `upvotes`: unique compound index `{ issueId: 1, userId: 1 }` enforcing one atomic upvote per user per issue, plus `{ userId: 1, createdAt: -1 }`.
- `scoringconfigs`: singleton `key: 'scoring'` document storing admin-editable priority weights, severity/category impact scores, SLA fallbacks, and duplicate radii/thresholds.
- `issues` additions: `clusterSize`, `possibleDuplicates[]`, `priorityBreakdown.score`, plus analytics indexes `{ visibility: 1, createdAt: -1, status: 1 }`, `{ 'address.state': 1, createdAt: -1 }`, `{ authorityId: 1, createdAt: -1 }`, and `{ category: 1, createdAt: -1 }` (verified via `explain('executionStats')` using `IXSCAN`).

## Added Collection (Phase 9)

- `abusereports`: moderation flag records (`targetType`: `ISSUE` | `COMMENT`, `targetId`, `issuePublicId`, `targetSummary`, `targetAuthorId`, `reporterId`, `reason`, `details`, `status`, `decidedBy`, `decidedByRole`, `decisionNote`, `decidedAt`), indexed `{ status: 1, createdAt: -1 }` and `{ targetType: 1, targetId: 1, reporterId: 1 }`.

## Added Collection (Phase 12b)

- `apikeys`: SHA-256 hashed public read-only API keys (`name`, `keyPrefix`, unique hidden `keyHash`, `scopes[]`, `rateLimitPerMin`, `createdBy`, `lastUsedAt`, `expiresAt`, `revokedAt`), indexed `{ createdAt: -1 }` and sparse `{ expiresAt: 1 }`.
