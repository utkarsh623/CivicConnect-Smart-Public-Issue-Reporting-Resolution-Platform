# CivicConnect Security Architecture & Threat Model

> Status: **Phase 0 skeleton** — STRIDE threat model and OWASP Top 10 mapping will be completed in Phases 2 & 9.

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

## Planned Controls (Phases 3–9)

- Argon2id password hashing + account lockout + rotating refresh tokens with reuse detection + CSRF protection.
- Central `can(user, action, resource)` server-side authorization policy with full RBAC & IDOR test matrix.
- Magic-byte file validation, EXIF stripping, signed direct-to-storage uploads, Redis-backed rate limits, Helmet CSP, and PII log redaction.
