# CivicConnect API Specification

> Status: **Phase 2 — Auth & RBAC**

## System & Probe Endpoints

| Method | Path                        | Auth   | Purpose                                               |
| ------ | --------------------------- | ------ | ----------------------------------------------------- |
| `GET`  | `/health`, `/api/v1/health` | Public | Liveness probe (`200`)                                |
| `GET`  | `/ready`, `/api/v1/ready`   | Public | Readiness probe (`200` if Mongo+Redis up, else `503`) |
| `GET`  | `/api/v1/meta`              | Public | App name, tagline, independent disclosure, 112 notice |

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
