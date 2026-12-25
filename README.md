# CivicConnect

CivicConnect lets residents in India report local problems, find nearby reports and follow updates from participating teams. It uses React, TypeScript, Express, MongoDB and Socket.IO.

> **Important Disclosure:** CivicConnect is an **independent civic-tech platform, not an official government service**. Reports can be submitted from anywhere in India, while official resolution tracking exists **only where a local authority or team has onboarded**. Everywhere else, reports operate as a transparent public map and evidence-backed record.  
> **Emergencies:** Do not report emergencies here — **call 112** (India's single national emergency helpline).

---

## Follow a report

Search by tracking ID on the home page to open a report, or enter keywords to filter public reports. The footer links to service diagnostics at `/status`.

Choose the actual location before submitting. New photo uploads need a connection. Saving a report offline keeps references to uploaded photos on this device. Sign in with the same account to resume an account draft. Guest drafts use shared browser storage. When Turnstile is enabled, complete a fresh challenge for each queued report.

A resident spots a broken streetlight, adds a photo and drops a pin on the map. The platform checks nearby reports for possible duplicates before looking up the team responsible for that location.

```mermaid
flowchart TD
    A[Submit photo and location] --> B[Check for duplicates and score priority]
    B --> C{Local team onboarded?}
    C -->|No| D[Keep the report on the public map]
    C -->|Yes| E[Assign to a team]
    E --> F[Upload proof of resolution]
    F --> G{Resident confirms?}
    G -->|Yes| H[Confirm resolution]
    G -->|Reopen| E
```

[Run the demo](docs/PILOT_AND_DEMO.md) · [Explore the architecture](docs/ARCHITECTURE.md) · [Read the API guide](docs/API.md)

## Key Capabilities (Phases 0–12b Implemented)

- **Auth, Sessions & 6-Role RBAC (`Phase 2`):** Argon2id hashing, HttpOnly access (`15m`) + rotating refresh cookies (`30d`) with reuse family revocation, HMAC double-submit CSRF, 5-failure lockout, single-use email verify/reset tokens, DPDP export/deletion (`/me/export`, `DELETE /me`), and central `can(actor, action, resource)` policy across `CITIZEN`, `DEPARTMENT_STAFF`, `DEPARTMENT_MANAGER`, `STATE_ADMIN`, `MODERATOR`, and `SUPER_ADMIN`.
- **India Geo-Routing & Authorities (`Phase 3`):** All 36 official LGD State/UT codes (`GODL-India`), RFC 7946 CCW polygon checks, sparse `2dsphere` authority coverage routing, and honest `NO_AUTHORITY_ONBOARDED` fallback.
- **Privacy-First Media & 3-Step Reporting (`Phase 4`):** Signed direct `PUT` uploads (`S3`/`R2` or local HMAC fallback), magic-byte validation, `sharp` EXIF/GPS stripping (`1600px` & `400px` WebP), client-side image compression, offline draft queue, and atomic `CC-YYYY-NNNNNN` tracking IDs.
- **Interactive Map (`Phase 5`):** `maplibre-gl` v6 (`BSD-3-Clause`) with OpenFreeMap Liberty style (zero public OSM tile requests), server-side grid clustering, heatmap toggle, spherical `$geoNear` nearby search, shareable filter URLs, DOM-only popups, and accessible non-WebGL fallback.
- **Workflow State Machine & Authority Tools (`Phase 6`):** Shared data-driven 9×9 transition table (`409` invalid jumps), mandatory proof photos on `RESOLVED`, 1-time 14-day citizen reopen archiving prior proof in `IssueHistory`, isolated `PUBLIC`/`INTERNAL` comments, staff queue, and bulk assign.
- **Realtime Notifications & Jobs (`Phase 7`):** DB-first `Notification` persistence, Socket.IO with `@socket.io/redis-adapter` and `cc_access` cookie JWT handshake (server-assigned rooms only), BullMQ email queue with HTML-escaped templates & exponential retry fallback, hourly SLA `AT_RISK`/`OVERDUE` escalation, and 14-day auto-close.
- **Smart Features & Analytics (`Phase 8`):** Configurable priority formula (`P = 0.4·S + 0.3·I + 0.2·A + 0.1·T`) with breakdown UI and DB-backed `SUPER_ADMIN` config, deterministic Unicode duplicate detection supporting **English + Hindi Devanagari** (never auto-merges), atomic idempotent upvotes, cached hotspot aggregations, scoped `$facet` Recharts dashboard (`/admin`), and formula-injection-safe CSV export.
- **Security Hardening & Moderation (`Phase 9`):** Tuned Helmet CSP, production HSTS, RFC 9116 `/.well-known/security.txt`, Cloudflare Turnstile CAPTCHA (`TurnstileWidget` + backend verifier), audited abuse flags & moderation queue (`/moderation`, hide/restore/suspend revoking sessions), bilingual EN/HI legal draft pages (`/privacy`, `/terms`, `/community-guidelines`, `/accessibility`, `/error`), and STRIDE + OWASP Top 10 docs.
- **Deployment & Observability (`Phase 10`):** Token-protected Prometheus `/metrics` (`prom-client`) with domain counters and cardinality normalization, opt-in PII-scrubbed Sentry SDK hooks (`@sentry/node` & `@sentry/react`), hourly token/notification retention job, Prometheus alert rules, provisioned Grafana dashboard, `render.yaml` Blueprint, `.github/workflows/deploy.yml`, backup/restore parity drill, and full `docs/RUNBOOK.md`.
- **Interoperability & Public APIs (`Phases 12a–12b`):** Open311 GeoReport v2 read/export endpoints (`/api/v1/open311/v2`), OpenAPI 3.1 spec (`/api/v1/openapi.json`), authority onboarding guide (`docs/AUTHORITY_ONBOARDING.md`), and SHA-256 hashed public read-only API keys with scoped quotas.

---

## Architecture Overview

```mermaid
flowchart LR
  Web["apps/web (React 19 + Vite PWA + MapLibre + Recharts)"]
  API["apps/api (Express + TS + Socket.IO)"]
  Shared["packages/shared (Zod + RBAC + State Machine)"]
  Mongo[("MongoDB 8 / Atlas (2dsphere)")]
  Redis[("Redis 7 (Rate Limit, BullMQ, Pub/Sub)")]
  S3[("S3 / Cloudflare R2 / RustFS")]
  Obs["Prometheus + Grafana + Sentry"]

  Web -- "/api/v1 (CSRF + HttpOnly Cookies) & /api/socket.io" --> API
  Web -.-> Shared
  API -.-> Shared
  API --> Mongo
  API --> Redis
  API --> S3
  Obs -- "scrape /metrics + events" --> API
```

### Monorepo Layout

```text
civicconnect/
├─ apps/
│  ├─ api/          # Node.js + Express + TypeScript REST, Socket.IO & jobs
│  └─ web/          # React 19 + Vite 8 + TypeScript PWA (bilingual EN/HI)
├─ packages/
│  └─ shared/       # Shared Zod schemas, RBAC policies, enums, state machine
├─ infra/           # Dockerfiles, Prometheus alerts, Grafana dashboard, Caddy
├─ docs/            # ADRs, API, DB, Architecture, Security, Privacy, Runbook, Launch Checklist
├─ .github/         # ci.yml, deploy.yml, codeql.yml, Dependabot
└─ render.yaml      # Render Blueprint for managed staging/production hosting
```

---

## Verified Local Engineering Benchmarks

Measured directly on the repository (`npm run test:coverage`, `loadSmoke.ts`, `backupDrill.ts`):

| Check                                                         | Result                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Automated tests (Vitest + Supertest + Testing Library)        | `36` test files, `144` tests passing                                                                         |
| Global v8 code coverage (70% threshold)                       | Statements `82.23%`, Branches `72.74%`, Functions `81.92%`, Lines `84.52%`                                   |
| Production dependency audit (`npm audit --omit=dev`)          | `0` vulnerabilities across `268` packages (`4` moderate dev-only in `vite-plugin-pwa`)                       |
| 10,000-issue map benchmark (`map.test.ts`, in-memory MongoDB) | `GET /issues/map zoom=5`: `61ms`; `zoom=13` (capped 100): `33ms`; `GET /issues/nearby`: `9ms`                |
| Concurrent load smoke (`loadSmoke.ts`, 500 seeded issues)     | `20` concurrency, `600` reqs, `0` errors, **`298.4 RPS`**, `p50: 65.4ms`, **`p95: 104.1ms`**, `p99: 162.7ms` |
| Backup & restore parity drill (`backupDrill.ts`)              | `250` docs backed up (`13ms`) and restored (`82ms`), `parityVerified: true`                                  |

> **Honest Pilot Status:** The independent pilot app is deployed for testing and demo, while public launch and real-world citizen/authority traffic are still pending (see [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md)). Do not quote synthetic test benchmarks as real citizen impact. Use [docs/PILOT_AND_DEMO.md](docs/PILOT_AND_DEMO.md) to run and measure an honest pilot.

---

## Prerequisites & Quickstart

- **Node.js** `>= 24.0.0` (LTS), **npm** `>= 11.0.0`
- Optional: **Docker Desktop** (for full local Compose stack)

### With Docker Compose

```bash
npm install
cp .env.example .env
docker compose up --build
```

- Web UI: `http://localhost:5173` | API: `http://localhost:4000` (`/health`, `/ready`, `/metrics`)
- Mailpit: `http://localhost:8025` | RustFS S3: `http://localhost:9001` (`rustfsadmin`/`rustfsadmin`)
- Prometheus: `http://localhost:9090` | Grafana: `http://localhost:3000` (`admin`/`admin`)

### Without Docker (MongoDB Atlas + In-Memory Dev Fallbacks)

Set `MONGO_URI`, `REDIS_URL`, and required dev secrets in `.env` (never commit `.env`), then run in two terminals:

```bash
npm run dev:api
npm run dev:web
```

Seed official LGD states & Bengaluru demo authority (refuses to run when `NODE_ENV=production`):

```bash
npm run seed
```

### Verification Commands

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npx tsx apps/api/src/scripts/loadSmoke.ts
npx tsx apps/api/src/scripts/backupDrill.ts
```

---

## Deployment

- **Free demo** — [Open the free Blueprint on Render](https://render.com/deploy?repo=https://github.com/utkarsh623/civic-connect/tree/codex/render-free) and follow the [setup guide](docs/RENDER_FREE.md). One free Node service serves the website and API together.
- **Production** — [`render.yaml` on main](https://github.com/utkarsh623/civic-connect/blob/main/render.yaml) uses a paid backend. See [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), [docs/RUNBOOK.md](docs/RUNBOOK.md), and [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [ADRs](docs/adr/) · [Database](docs/DATABASE.md) · [API](docs/API.md)
- [Security (STRIDE & OWASP)](docs/SECURITY.md) · [Privacy (DPDP Draft)](docs/PRIVACY.md) · [Operations Runbook](docs/RUNBOOK.md)
- [Launch Checklist](docs/LAUNCH_CHECKLIST.md) · [Pilot & Demo Guide](docs/PILOT_AND_DEMO.md)
- [Reference Study Notes](docs/REFERENCE_NOTES.md) · [Third-Party Licenses](docs/THIRD_PARTY.md)
