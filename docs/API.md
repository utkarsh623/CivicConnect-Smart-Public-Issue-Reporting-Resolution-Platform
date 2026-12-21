# CivicConnect API Specification

> Status: **Phase 0 skeleton** — OpenAPI spec will be generated from Zod schemas in Phase 1+.

## Phase 0 Endpoints

- `GET /health` — Liveness probe returning `{ ok: true, service, version, timestamp }`.

## Planned `/api/v1` Domains

- `/api/v1/auth/*` (Phase 2)
- `/api/v1/geo/*` & `/api/v1/authorities/*` (Phase 3)
- `/api/v1/issues/*` & `/api/v1/uploads/sign` (Phases 4–6)
- `/api/v1/notifications/*` (Phase 7)
- `/api/v1/admin/*` & `/api/v1/moderation/*` (Phases 8–9)
- `/ready` & `/metrics` (Phases 1 & 10)
