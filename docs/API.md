# CivicConnect API Specification

> Status: **Phase 9 — Hardening, Moderation Queue, CSP & CAPTCHA**

## System & Probe Endpoints

| Method | Path                        | Auth                                                       | Purpose                                                                      |
| ------ | --------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET`  | `/health`, `/api/v1/health` | Public                                                     | Liveness probe (`200`)                                                       |
| `GET`  | `/ready`, `/api/v1/ready`   | Public                                                     | Readiness probe (`200` if Mongo+Redis up, else `503`)                        |
| `GET`  | `/metrics`                  | Bearer / `X-Metrics-Token` (when `METRICS_AUTH_TOKEN` set) | Prometheus text format (`prom-client` default + custom RED & domain metrics) |
| `GET`  | `/api/v1/meta`              | Public                                                     | App name, tagline, independent disclosure, 112 notice                        |
| `GET`  | `/.well-known/security.txt` | Public                                                     | Security contact and languages, or 404 when no contact is configured         |

## Authentication & Sessions (`/api/v1/auth/*`)

All state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api/v1` require a valid HMAC-signed `cc_csrf` cookie + matching `X-CSRF-Token` header.

| Method   | Path                               | Auth                            | Purpose                                                                            |
| -------- | ---------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/auth/csrf`                | Public                          | Issue signed double-submit CSRF cookie + token                                     |
| `POST`   | `/api/v1/auth/register`            | Public (rate-limited)           | Register `CITIZEN` with consent & age 18+ confirmation                             |
| `POST`   | `/api/v1/auth/login`               | Public (rate-limited + lockout) | Login with Argon2id verification; sets `cc_access` + `cc_refresh` HttpOnly cookies |
| `POST`   | `/api/v1/auth/refresh`             | Cookie + CSRF                   | Rotates refresh token; detects reuse & revokes family (`401`)                      |
| `POST`   | `/api/v1/auth/logout`              | Cookie + CSRF                   | Revokes current refresh family & clears cookies                                    |
| `POST`   | `/api/v1/auth/verify-email`        | Public + CSRF                   | Consumes single-use verification token                                             |
| `POST`   | `/api/v1/auth/resend-verification` | Authenticated + CSRF            | Re-queues verification email                                                       |
| `POST`   | `/api/v1/auth/forgot-password`     | Public (rate-limited)           | Uniform `200` response; sends 30-min reset token if active                         |
| `POST`   | `/api/v1/auth/reset-password`      | Public (rate-limited)           | Resets password & revokes all refresh sessions                                     |
| `GET`    | `/api/v1/auth/me`                  | Authenticated                   | Returns sanitized current user                                                     |
| `GET`    | `/api/v1/auth/sessions`            | Authenticated                   | Lists active sessions for current user                                             |
| `DELETE` | `/api/v1/auth/sessions/:id`        | Authenticated (owner only)      | Revokes specific session (`403` on IDOR attempt)                                   |

## Self-Service Profile & DPDP Privacy (`/api/v1/me/*`)

| Method   | Path                | Auth                 | Purpose                                               |
| -------- | ------------------- | -------------------- | ----------------------------------------------------- |
| `GET`    | `/api/v1/me`        | Authenticated        | Current user profile                                  |
| `PATCH`  | `/api/v1/me`        | Authenticated + CSRF | Update `name` / `locale`                              |
| `GET`    | `/api/v1/me/issues` | Authenticated        | Paginated list of issues reported by current user     |
| `GET`    | `/api/v1/me/export` | Authenticated        | Export user profile & active sessions JSON            |
| `DELETE` | `/api/v1/me`        | Authenticated + CSRF | Anonymize account, revoke all sessions, clear cookies |

## Role-Protected Endpoints (RBAC Matrix)

| Method  | Path                           | Policy Action              | Allowed Roles                                                          |
| ------- | ------------------------------ | -------------------------- | ---------------------------------------------------------------------- |
| `GET`   | `/api/v1/staff/queue`          | `staff:queue_read`         | `DEPARTMENT_STAFF`, `DEPARTMENT_MANAGER`, `STATE_ADMIN`, `SUPER_ADMIN` |
| `GET`   | `/api/v1/authority/analytics`  | `authority:analytics_read` | `DEPARTMENT_MANAGER`, `STATE_ADMIN`, `SUPER_ADMIN`                     |
| `GET`   | `/api/v1/state/overview`       | `state:overview_read`      | `STATE_ADMIN`, `SUPER_ADMIN`                                           |
| `GET`   | `/api/v1/moderation/queue`     | `moderation:queue_read`    | `MODERATOR`, `SUPER_ADMIN`                                             |
| `GET`   | `/api/v1/admin/users`          | `admin:users_manage`       | `SUPER_ADMIN`                                                          |
| `PATCH` | `/api/v1/admin/users/:id/role` | `admin:users_manage`       | `SUPER_ADMIN`                                                          |
| `GET`   | `/api/v1/admin/audit-logs`     | `admin:audit_logs_read`    | `SUPER_ADMIN`                                                          |

## Geo Reference & Authority Routing (`/api/v1/geo/*`, `/api/v1/authorities/*`)

| Method  | Path                                                     | Auth                                      | Purpose                                                                                                |
| ------- | -------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET`   | `/api/v1/geo/resolve?lng=&lat=&category=`                | Public                                    | Resolves `[lng, lat]` → State/District/City/Ward & active authority or honest `NO_AUTHORITY_ONBOARDED` |
| `GET`   | `/api/v1/geo/units?type=&parentId=&q=`                   | Public                                    | Lists versioned `geo_units` for cascading India location selectors                                     |
| `GET`   | `/api/v1/authorities?stateName=&onboardingStatus=&page=` | Public                                    | Paginated authority directory (contact emails omitted)                                                 |
| `POST`  | `/api/v1/admin/geo/units`                                | `SUPER_ADMIN`                             | Import/version a GeoJSON `geo_units` entry (enforces CCW outer ring)                                   |
| `GET`   | `/api/v1/admin/authorities`                              | `STATE_ADMIN` (own state) / `SUPER_ADMIN` | List managed authorities, including disabled entries, area names and contact emails                    |
| `POST`  | `/api/v1/admin/authorities`                              | `STATE_ADMIN` (own state) / `SUPER_ADMIN` | Create authority with coverage & SLA config (audited)                                                  |
| `PATCH` | `/api/v1/admin/authorities/:id`                          | `STATE_ADMIN` (own state) / `SUPER_ADMIN` | Update onboarding status / coverage / SLA rules (audited)                                              |
| `POST`  | `/api/v1/admin/authorities/:id/departments`              | `STATE_ADMIN` (own state) / `SUPER_ADMIN` | Add department under an authority                                                                      |
| `GET`   | `/api/v1/admin/authorities/:id/departments`              | Staff / Manager / Admin                   | List active departments for an authority                                                               |

## Media Uploads & Issue Reporting (`/api/v1/uploads/*`, `/api/v1/issues/*`)

| Method  | Path                          | Auth                                  | Purpose                                                                                                                   |
| ------- | ----------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `POST`  | `/api/v1/uploads/sign`        | Verified user + CSRF + IP limit       | Returns presigned PUT URL & user-scoped `objectKey` (`<= 5 MB`, `jpeg`/`png`/`webp`)                                      |
| `PUT`   | `/api/v1/uploads/direct`      | HMAC query sig (local dev/test only)  | Direct upload sink when S3 credentials are absent; bypassed from CSRF cookie via signed query token                       |
| `GET`   | `/api/v1/uploads/objects/*`   | Public (local dev/test only)          | Serves sanitized WebP photos & thumbnails with `X-Content-Type-Options: nosniff`                                          |
| `POST`  | `/api/v1/uploads/verify`      | Verified user + CSRF + owner prefix   | Magic-byte validation + `sharp` EXIF stripping & `1600px`/`400px` WebP transcoding                                        |
| `GET`   | `/api/v1/issues`              | Public                                | Paginated (`limit <= 50`), filtered (`bbox`, `state`, `city`, `category`, `status`, `severity`, `q`), sorted list         |
| `GET`   | `/api/v1/issues/map`          | Public                                | Bbox + zoom server-side grid clustering (`zoom < 12`) or capped points (`limit <= 500`, `mode=auto\|heat`), zero PII      |
| `GET`   | `/api/v1/issues/nearby`       | Public                                | Spherical `$geoNear` + `$facet` pagination sorted by `distanceM` (`radius` 50m–50km, India bounds validated)              |
| `POST`  | `/api/v1/issues`              | Verified user + CSRF + daily limit    | Creates issue with atomic `CC-YYYY-NNNNNN` ID, geo-routing, SLA due date, and `IssueHistory` entry                        |
| `GET`   | `/api/v1/issues/:id`          | Public (owner/mod for hidden)         | Full public issue detail + chronological `IssueHistory` timeline (accepts `_id` or `publicId`)                            |
| `PATCH` | `/api/v1/issues/:id/status`   | Scoped staff/manager/mod/admin + CSRF | State-machine transition (`409` invalid jump, `403` wrong role/authority); enforces proof photo / reason code / master ID |
| `PATCH` | `/api/v1/issues/:id/assign`   | Manager / State / Super Admin + CSRF  | Assigns authority, department, and staff; transitions `UNDER_REVIEW`/`REOPENED` → `ASSIGNED` (audited)                    |
| `POST`  | `/api/v1/issues/:id/confirm`  | Reporter / State / Super Admin + CSRF | Confirms resolution (`RESOLVED` → `CLOSED`, audited)                                                                      |
| `POST`  | `/api/v1/issues/:id/reopen`   | Reporter only (once, ≤14d) + CSRF     | Reopens (`RESOLVED`/`CLOSED` → `REOPENED`); archives prior proof photos in `IssueHistory.meta`                            |
| `GET`   | `/api/v1/issues/:id/comments` | Public (internal filtered)            | Lists `PUBLIC` comments; `INTERNAL` notes returned strictly to authority-scoped staff/managers/admins/mods                |
| `POST`  | `/api/v1/issues/:id/comments` | Verified user + CSRF                  | Posts `PUBLIC` comment; `kind: 'INTERNAL'` returns `403` for citizens or out-of-scope staff                               |

## Staff Queue & Bulk Assignment (`/api/v1/staff/*`)

| Method | Path                        | Auth                            | Purpose                                                                       |
| ------ | --------------------------- | ------------------------------- | ----------------------------------------------------------------------------- |
| `GET`  | `/api/v1/staff/queue`       | Staff / Manager / State / Super | Priority/SLA-sorted issue queue strictly scoped to authority/state            |
| `GET`  | `/api/v1/staff/assignees`   | Staff / Manager / State / Super | Lists active staff & managers within caller's assignment scope                |
| `POST` | `/api/v1/staff/bulk-assign` | Manager / State / Super + CSRF  | Bulk assigns up to 25 issues with per-issue result tracking (`403` for staff) |

## Notifications (`/api/v1/notifications/*` + Socket.IO)

| Method  | Path                             | Auth                   | Purpose                                                                  |
| ------- | -------------------------------- | ---------------------- | ------------------------------------------------------------------------ |
| `GET`   | `/api/v1/notifications`          | Authenticated          | Paginated caller notifications (`?unreadOnly=true`) + `unreadCount`      |
| `PATCH` | `/api/v1/notifications/:id/read` | Authenticated (owner)  | Marks single notification read (`403` on IDOR attempt)                   |
| `POST`  | `/api/v1/notifications/read-all` | Authenticated + CSRF   | Marks all caller's unread notifications read                             |
| `WS`    | `/api/socket.io`                 | `cc_access` cookie JWT | Private server-assigned rooms (`user:`, `authority:`, `state:`, `role:`) |

## Smart Features, Analytics & Config (`/api/v1/issues/*`, `/api/v1/analytics/*`, `/api/v1/admin/*`)

| Method   | Path                                 | Auth                                  | Purpose                                                                                                            |
| -------- | ------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `POST`   | `/api/v1/issues/check-duplicates`    | Public + CSRF (optional auth)         | Geo (`2dsphere`) + Hindi/English token similarity + time-decay duplicate candidates (never auto-merges)            |
| `POST`   | `/api/v1/issues/:id/upvote`          | Verified user + CSRF + per-user limit | Atomic idempotent "I'm affected too" upvote; updates `affectedCount` & recomputes `priorityScore`                  |
| `DELETE` | `/api/v1/issues/:id/upvote`          | Verified user + CSRF + per-user limit | Removes upvote and recomputes `priorityScore`                                                                      |
| `GET`    | `/api/v1/analytics/hotspots`         | Public (cached 180s)                  | Grid-aggregated hotspot areas (`days`, `cellDeg`, `state`, `category`, `limit`)                                    |
| `GET`    | `/api/v1/analytics/summary`          | Public (cached 180s)                  | Public transparency totals (issues, resolved/closed, active authorities, states)                                   |
| `GET`    | `/api/v1/admin/analytics/overview`   | Manager / State / Super Admin         | Scoped `$facet` KPIs, SLA breach rate, avg resolve time, monthly trend, category/state/authority metrics, hotspots |
| `GET`    | `/api/v1/admin/analytics/export.csv` | Manager / State / Super Admin         | Sanitized RFC 4180 CSV export with formula-injection neutralization (no reporter PII)                              |
| `GET`    | `/api/v1/admin/config/scoring`       | `SUPER_ADMIN`                         | Fetches active priority/SLA/duplicate scoring configuration                                                        |
| `PATCH`  | `/api/v1/admin/config/scoring`       | `SUPER_ADMIN` + CSRF                  | Updates scoring weights/thresholds (validated sum = 1.0, audited via `AuditLog`)                                   |

## Independent community checks

`PUT /api/v1/issues/:id/community-resolution` accepts one field, `vote`, with value `FIXED`, `OPEN` or `WITHDRAW`. Requires CSRF and an active email-verified citizen other than the reporter. Shares the upvote rate limiter. A public submitted issue without an active authority or assignee qualifies. The operation updates a single observation per account and issue in `communityvotes`. It does not send email or modify official status, assignment, history, SLA or priority.

Read the issue again for `communityResolution`. Counts use the latest response per eligible account within 30 days. At least three fixed votes and 75% agreement give a reversible community badge. Public and personal lists include `communityVerified`. Email verification does not establish physical presence or unique people.

Before deployment, review the new MongoDB collection and its issue/time index, retention and the citizen voting capability with the owner. No backfill is required.

## Content Moderation & Abuse Flags (`/api/v1/reports`, `/api/v1/moderation/*`)

| Method | Path                              | Auth                        | Purpose                                                                                                         |
| ------ | --------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/reports`                 | Authenticated + CSRF        | Flags an `ISSUE` or `COMMENT` for abuse (`409` on duplicate pending flag by same user; audited)                 |
| `GET`  | `/api/v1/moderation/queue`        | `MODERATOR` / `SUPER_ADMIN` | Paginated abuse report queue (`?status=PENDING`, etc.)                                                          |
| `POST` | `/api/v1/moderation/:id/decision` | `MODERATOR` / `SUPER_ADMIN` | `DISMISS`, `HIDE_CONTENT` (hides issue / removes comment), `RESTORE_CONTENT`, `SUSPEND_USER` (revokes sessions) |

## Interoperability & OpenAPI (`Phase 12a`)

| Method   | Path                                   | Auth                 | Purpose                                                                           |
| -------- | -------------------------------------- | -------------------- | --------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/openapi.json`                 | Public               | Machine-readable OpenAPI 3.1.0 specification                                      |
| `GET`    | `/api/v1/open311/v2/services.json`     | Public               | Open311 GeoReport v2 service codes (9 civic categories)                           |
| `GET`    | `/api/v1/open311/v2/requests.json`     | Public               | Read-only Open311 public requests (`status=open\|closed`, `service_code`, no PII) |
| `GET`    | `/api/v1/open311/v2/requests/:id.json` | Public               | Single public Open311 request (`404` when hidden or missing)                      |
| `GET`    | `/api/v1/admin/api-keys`               | `SUPER_ADMIN`        | List public API keys (prefix + metadata only, hashes never exposed)               |
| `POST`   | `/api/v1/admin/api-keys`               | `SUPER_ADMIN` + CSRF | Create scoped read-only API key (raw `cc_pk_*` returned once, SHA-256 stored)     |
| `DELETE` | `/api/v1/admin/api-keys/:id`           | `SUPER_ADMIN` + CSRF | Revoke API key immediately (audited via `AuditLog`)                               |
