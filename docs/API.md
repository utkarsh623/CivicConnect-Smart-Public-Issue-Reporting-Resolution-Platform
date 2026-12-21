# CivicConnect API Specification

> Status: **Phase 1 Foundations** — OpenAPI generation from Zod schemas will expand in Phase 2+.

## System & Probe Endpoints (Phase 1)

| Method | Path                        | Purpose                                                                | Status Codes                         |
| ------ | --------------------------- | ---------------------------------------------------------------------- | ------------------------------------ |
| `GET`  | `/health`, `/api/v1/health` | Process liveness probe                                                 | `200`                                |
| `GET`  | `/ready`, `/api/v1/ready`   | Readiness probe (pings MongoDB & Redis)                                | `200` (both up), `503` (either down) |
| `GET`  | `/api/v1/meta`              | App name, tagline, honest platform disclosure, 112 notice, environment | `200`                                |

## Response Conventions

- Every response includes `X-Request-Id` (preserved if safe or generated UUID).
- Errors return a uniform envelope:
  ```json
  {
    "ok": false,
    "requestId": "...",
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Request validation failed"
    }
  }
  ```

## Planned `/api/v1` Domains

- `/api/v1/auth/*` (Phase 2)
- `/api/v1/geo/*` & `/api/v1/authorities/*` (Phase 3)
- `/api/v1/issues/*` & `/api/v1/uploads/sign` (Phases 4–6)
- `/api/v1/notifications/*` (Phase 7)
- `/api/v1/admin/*` & `/api/v1/moderation/*` (Phases 8–9)
- `/metrics` (Phase 10)
