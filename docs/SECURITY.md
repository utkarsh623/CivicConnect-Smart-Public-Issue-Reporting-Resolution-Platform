# CivicConnect Security Architecture & Threat Model

> Status: **Phase 0 skeleton** — STRIDE threat model and OWASP Top 10 mapping will be completed in Phases 2 & 9.

## Baseline Controls Active in Phase 0

- `.gitignore` excludes `.env`, `.env.*`, `node_modules/`, `dist/`, and `coverage/`.
- CI enforces formatting, ESLint (`boundaries` + strict TS), typechecking, coverage tests, CodeQL static analysis, PR dependency review, and Gitleaks secret scanning.
- Dockerfiles use multi-stage builds, pinned base image tags, and run the API as non-root user `node`.
- `X-Powered-By` disabled on Express; static Caddy config enforces `nosniff`, `DENY` framing, and strict referrer policy.

## Planned Controls (Phases 1–9)

- Argon2id password hashing + account lockout + rotating refresh tokens with reuse detection + CSRF protection.
- Central `can(user, action, resource)` server-side authorization policy with full RBAC & IDOR test matrix.
- Magic-byte file validation, EXIF stripping, signed direct-to-storage uploads, Redis-backed rate limits, Helmet CSP, and PII log redaction.
