# CivicConnect Security Architecture & Threat Model

> Status: **Phases 0–4 Controls Active** — final STRIDE threat model and OWASP Top 10 mapping completed in Phase 9.

## Baseline Controls Active in Phase 0

- `.gitignore` excludes `.env`, `.env.*`, `node_modules/`, `dist/`, and `coverage/`.
- CI enforces formatting, ESLint (`boundaries` + strict TS), typechecking, coverage tests, CodeQL static analysis, PR dependency review, and Gitleaks secret scanning.
- Dockerfiles use multi-stage builds, pinned base image tags, and run the API as non-root user `node`.
- `X-Powered-By` disabled on Express; static Caddy config enforces `nosniff`, `DENY` framing, and strict referrer policy.

## Controls Implemented in Phase 2

- **Password hashing:** Argon2id (`@node-rs/argon2`, `memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`), minimum 10 chars with letter+digit requirement, `passwordHash` excluded from queries by default (`select: false`).
- **Sessions & Rotation:** `HttpOnly`, `SameSite=Lax` (`Secure` in production) access (`15m`) + rotating refresh cookies (`30d`). Replaying a revoked refresh token immediately revokes the entire token family and writes `REFRESH_REUSE_DETECTED` to `auditlogs`.
- **CSRF Protection:** HMAC-signed `cc_csrf` double-submit cookie + `X-CSRF-Token` verification (`timingSafeEqual`) on every unsafe `/api/v1` request.
- **Brute-force & Abuse Defense:** 5-failure account lockout (15 min `423 ACCOUNT_LOCKED`), `express-rate-limit` (with RedisStore when Redis is ready), and recursive `$`/`.` Mongo operator key stripping.
- **Central RBAC & IDOR Defense:** Shared `can(actor, action, resource)` policy enforced across every protected route and verified by the 6-role × 8-route integration matrix + IDOR session revocation test.

## Controls Implemented in Phase 4 (Media & Reporting)

- **Email Verification Gate:** Unverified accounts cannot sign uploads or submit issues (`can(user, 'issue:create')` returns `403`).
- **Signed Direct Uploads & Prefix Ownership:** Presigned S3/R2 PUT URLs (or HMAC query-signed local PUT endpoint) upload directly without buffering multipart streams through core JSON handlers; `/uploads/verify` enforces `issues/<year>/<userId>/...` prefix ownership before touching any stored object.
- **Magic-Byte Inspection & EXIF Removal:** `/uploads/verify` checks actual binary headers (`FF D8 FF`, `89 50 4E 47`, `RIFF....WEBP`), rejects spoofed files while deleting the raw upload immediately, auto-orients and re-encodes via `sharp` to `1600px` and `400px` WebP **without** `.withMetadata()` so camera make/model and GPS EXIF tags are stripped before public URLs are issued.
- **Public Privacy Projection:** Public issue APIs omit reporter emails, phone numbers, raw `reportedBy` IDs, and internal storage `objectKey` values, exposing only first name or `"Anonymous"`.
- **Abuse Rate Limits:** `issueCreateLimiter` enforces per-user daily quotas (`user:<id>`); `uploadLimiter` throttles upload signing/verification by IP.

## Planned Controls (Phases 5–9)

- Redis-backed distributed rate limits, Helmet CSP for external tile/storage hosts, PII log redaction, CAPTCHA, and moderation queue.
