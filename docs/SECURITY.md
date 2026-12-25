# CivicConnect Security Architecture, STRIDE Threat Model & OWASP Mapping

> Status: **Phase 9 — Hardening Complete** (pre-launch pen-test & legal/compliance sign-off remain in Phases 10–11).

## Security Controls Active Across Phases 0–9

- **Secrets & Supply Chain:** `.gitignore` excludes `.env*` (except `.env.example`), CI enforces CodeQL, Gitleaks secret scanning, PR dependency review, lockfile `npm ci`, non-root multi-stage Dockerfiles (`node`), and `X-Powered-By` disabled.
- **HTTP Headers & Disclosure:** Tuned Helmet CSP (`default-src 'self'`, `script-src 'self' https://challenges.cloudflare.com`, `connect-src` allowlisting `ws:`, `wss:`, `https://tiles.openfreemap.org`, and Turnstile, `object-src 'none'`, `frame-ancestors 'none'`, `crossOriginResourcePolicy: cross-origin`), production HSTS (`maxAge: 31536000; includeSubDomains`), and RFC 9116 `/.well-known/security.txt` (API route only). It returns 404 until an approved, monitored contact is configured. A separate static host must route the request to the API or publish its own approved file.
- **Passwords & Sessions:** Argon2id (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`), 10-char letter+digit minimum, 5-failure lockout (`423 ACCOUNT_LOCKED`), `HttpOnly` `SameSite=Lax` (`Secure` in prod) short-lived access JWT (`15m`) + rotating DB-backed refresh tokens (`30d`) with reuse family revocation (`REFRESH_REUSE_DETECTED`).
- **CSRF & Input Sanitization:** HMAC double-submit `cc_csrf` cookie + `X-CSRF-Token` header (`timingSafeEqual`) on every unsafe `/api/v1` route; Zod validation on every body/query/param; recursive `$`/`.` Mongo operator key stripping.
- **Central RBAC & IDOR Defense:** Shared `can(actor, action, resource)` policy verified across all 6 roles (`CITIZEN`, `DEPARTMENT_STAFF`, `DEPARTMENT_MANAGER`, `STATE_ADMIN`, `MODERATOR`, `SUPER_ADMIN`); owner-only checks on session revocation, notifications, and reopen; authority/state scoping on queues, transitions, and analytics.
- **Media & Privacy Pipeline:** Signed direct PUT uploads, `issues/<year>/<userId>/...` key ownership checks, raw magic-byte sniffing, `sharp` re-encoding removing EXIF/GPS metadata, and sanitized public projections (first name or `"Anonymous"` only).
- **Workflow, Realtime & CSV Integrity:** Shared data-driven state machine (`409 INVALID_STATUS_TRANSITION`, proof photo requirement on `RESOLVED`, archived proof history on reopen), `INTERNAL` comment isolation, Socket.IO `cc_access` cookie JWT handshake with server-assigned rooms only, HTML-escaped email templates, and formula-injection-neutralized CSV exports (`'`, RFC 4180, `X-Content-Type-Options: nosniff`).
- **Abuse & Moderation Controls:** Per-user daily report quota, per-user minute upvote limiter, per-IP upload/auth limiters (RedisStore when Redis is ready), optional privacy-friendly Turnstile CAPTCHA middleware (`CAPTCHA_PROVIDER=none|turnstile` returning `400 CAPTCHA_FAILED`), user abuse reporting (`POST /api/v1/reports` with duplicate pending guard), and audited moderator actions (`DISMISS`, `HIDE_CONTENT`, `RESTORE_CONTENT`, `SUSPEND_USER` revoking active refresh sessions).

## STRIDE Threat Model (Top Risks & Mitigations)

| Category                   | Threat                                                                                                | Mitigation                                                                                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Spoofing**               | Forged JWT, stolen session cookie, or fake WebSocket client                                           | `jose` HS256 secret ≥32 chars, `HttpOnly`/`Secure` cookies, rotating refresh token family revocation, Socket.IO handshake verifies `cc_access` cookie & active user status.                            |
| **Tampering**              | Illegal issue status jump, Mongo operator injection, CSV formula payload, or spoofed MIME upload      | Data-driven state machine (`409`), recursive `$`/`.` sanitizer + Zod strict parsing, magic-byte inspection + `sharp` transcoding, CSV formula prefix neutralization.                                   |
| **Repudiation**            | Staff denying resolution change, moderator denying content removal, or admin denying role/config edit | Append-only `IssueHistory` (with `ipHash`, `uaHash`, archived proof photos) and `AuditLog` entries for role changes, scoring config updates, and moderation decisions.                                 |
| **Information Disclosure** | Leaking reporter email/phone, EXIF GPS tags, `INTERNAL` notes, or cross-authority analytics           | Explicit public projections, `sharp` transcoding without `.withMetadata()`, `can('issue:read_internal_notes')` filter, authority/state scoping on `/staff/*` and `/admin/analytics/*`, Pino redaction. |
| **Denial of Service**      | Spam reporting, bot signups, massive bbox queries, or unbounded list responses                        | `express-rate-limit` per IP & user, Turnstile CAPTCHA hook, `limit <= 50` on lists & `<= 500` on map points, server-side grid clustering, body limit `100kb`.                                          |
| **Elevation of Privilege** | Citizen mutating status/config, moderator suspending self, cross-authority reassignment               | Central `can()` policy returning `403`, `SELF_SUSPEND_FORBIDDEN` check, `SUPER_ADMIN` gate on `/admin/config/scoring` & `/admin/users`, 6-role RBAC integration matrix tests.                          |

## OWASP Top 10 Mapping

| OWASP Category                         | CivicConnect Control & Verification                                                                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 Broken Access Control              | Central `can()` policy, IDOR tests (sessions, notifications, upload keys), authority/state scoping, moderation RBAC (`moderation.test.ts`).          |
| A02 Cryptographic Failures             | Argon2id password hashing, SHA-256 token/IP hashing, HMAC double-submit CSRF, `Secure` cookies & HSTS in production.                                 |
| A03 Injection                          | Zod schemas, recursive `$`/`.` operator stripping, DOM-only MapLibre popups (no `innerHTML`), HTML-escaped emails, CSV formula neutralization.       |
| A04 Insecure Design                    | Independent platform & 112 notices, non-destructive duplicate detection, human-confirmed merges, explicit state machine.                             |
| A05 Security Misconfiguration          | Startup Zod env validation, tuned Helmet CSP, disabled `X-Powered-By`, multi-stage non-root Dockerfiles.                                             |
| A06 Vulnerable Components              | Automated `npm audit`, Dependabot, PR dependency review, lockfile `npm ci` (see triage below).                                                       |
| A07 Identification & Auth Failures     | Lockout after 5 failed logins, rotating refresh tokens with reuse detection, single-use email verification/reset tokens, optional Turnstile CAPTCHA. |
| A08 Software & Data Integrity Failures | `npm ci`, Conventional Commits, Husky/lint-staged, CodeQL, signed upload object-key prefix validation.                                               |
| A09 Security Logging & Monitoring      | Pino JSON stdout logs with correlation IDs & PII redaction, `AuditLog` for sensitive ops, Prometheus/Grafana/Sentry wired in Phase 10.               |
| A10 SSRF                               | No user-supplied outbound fetch URLs; Turnstile verification hits a fixed Cloudflare endpoint; S3 endpoints configured solely via server env.        |

## Dependency Audit Triage (Phase 9)

- **Production dependencies (`npm audit --omit=dev`):** **0 vulnerabilities** across `268` packages.
- **Dev/build-only dependencies (`npm audit`):** `4` moderate transitive advisories confined strictly to the Vite build-time PWA plugin (`vite-plugin-pwa` → `workbox-build` → `glob` / `minimatch`), which are never shipped to the API runtime or client bundle. Left unforced because `npm audit fix --force` proposes a breaking major downgrade; revisit on next `vite-plugin-pwa` upstream release.
