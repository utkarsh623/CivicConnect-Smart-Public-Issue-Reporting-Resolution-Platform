# CivicConnect Architecture

> Status: **Final MVP Architecture (Phases 0–11)**

## System Overview

CivicConnect is an npm-workspaces TypeScript monorepo separating UI, API, shared contracts, and infrastructure:

- **`packages/shared`** — Single source of truth for Zod validation schemas, role/status/category enums, the data-driven `STATUS_TRANSITION_RULES` state machine, the `can(actor, action, resource)` RBAC policy, India bounds/CCW geo validators, and default priority/duplicate scoring config.
- **`apps/api`** — Modular-monolith Express 5 + TypeScript API (`app.ts` decoupled from `server.ts` for clean Supertest usage):
  - `config/`: fail-fast Zod `loadEnv()`.
  - `middleware/`: correlation IDs (`AsyncLocalStorage`), Pino structured HTTP logging with PII redaction, Prometheus RED timing, tuned Helmet CSP/HSTS, CORS allowlist, double-submit HMAC CSRF, `$`/`.` sanitizer, Turnstile CAPTCHA hook, Redis/memory rate limiters, JWT auth & policy enforcement.
  - `modules/`: `system`, `auth`, `users`, `audit`, `geo`, `authorities`, `uploads`, `issues` (including `priority`, `duplicate`, `upvote`, `workflow`), `notifications` (REST + Socket.IO Redis adapter), `config`, `analytics`, `moderation`.
  - `jobs/`: `emailQueue` (BullMQ + memory fallback), `sla.job` (`AT_RISK`, `OVERDUE`, 14d auto-close, hourly priority refresh), `retention.job` (token/notification pruning).
  - `lib/`: crypto (Argon2id + `jose` JWT + SHA-256), errors, logger, mailer, metrics (`prom-client`), mongo, redis, sentry (`@sentry/node`).
- **`apps/web`** — React 19 + Vite 8 + TypeScript PWA (`vite-plugin-pwa`, Tailwind v4, TanStack Query, React Router, `i18next` EN/HI):
  - Strict feature isolation enforced by `eslint-plugin-boundaries`: `features/{auth,geo,issues,notifications,analytics,moderation,system}` cannot cross-import directly; `app/router.tsx` composes shared layout (`AppShell`) with feature slots.
  - Heavy modules (`maplibre-gl` v6, `recharts` v3) are lazy-loaded into dedicated route chunks.

## Key Architectural Decisions

- [ADR-001: Map Library License and Tile Provider Strategy](adr/ADR-001-map-library-and-tiles.md)
- [ADR-002: Hosting Architecture and Cookie/Domain Topology](adr/ADR-002-hosting-and-domain.md)
- [ADR-003: Media Storage, Transactional Email, Monorepo & TypeScript Version Pin](adr/ADR-003-storage-email-monorepo.md)
- [ADR-004: Replace Archived MinIO with RustFS for Local S3 Storage](adr/ADR-004-local-s3-rustfs-over-minio.md)
- [ADR-005: Phase 1 Local Test Strategy Without Docker](adr/ADR-005-phase-1-local-test-strategy.md)
