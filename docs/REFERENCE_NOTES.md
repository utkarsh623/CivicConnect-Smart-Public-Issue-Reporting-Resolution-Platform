# Reference Repository Study Notes

Short phase-by-phase notes recording ideas borrowed and changes made (zero code copied from AGPL/GPL repositories).

## Phase 0 — Monorepo, Architecture & Licensing Foundations

- **`mysociety/fixmystreet` (AGPLv3):** Studied its core product flow—pinpointing a location on a map, routing to a responsible authority from geographic boundaries, public issue pages, and Open311 interoperability. _Changed:_ No Perl/AGPL code used; building in TypeScript/MERN with explicit "no authority onboarded yet" fallback across India instead of assuming every municipality is integrated.
- **`goldbergyoni/nodebestpractices` (CC-BY-SA-4.0):** Adopted separating Express `app.ts` from `server.ts` for clean Supertest usage, graceful `SIGTERM`/`SIGINT` shutdown, structured stdout JSON logs, non-root multi-stage Dockerfiles, and `npm ci`. _Changed:_ Enforced via npm workspaces + Vitest + TypeScript strict mode from day one.
- **`practicajs/practica`:** Adopted component-oriented backend folder structure (`apps/api/src/modules/<component>`) where entry-points, services, and data-access stay separated. _Changed:_ Adapted to Mongoose repositories and a shared Zod workspace (`packages/shared`) instead of Prisma/Sequelize.
- **`alan2207/bulletproof-react` (MIT):** Adopted feature-based frontend architecture (`apps/web/src/features/*`) and unidirectional imports enforced via `eslint-plugin-boundaries` so features cannot cross-import directly. _Changed:_ Tailored to React 19 + Vite 8 + TypeScript 6.0 flat ESLint config.
- **`maplibre/maplibre-gl-js` (BSD-3-Clause) & `visgl/react-map-gl` (MIT):** Selected instead of `PaulLeCam/react-leaflet` (Hippocratic-2.1) for clean OSI licensing and WebGL performance on dense issue maps; paired with Protomaps/provider tiles instead of OSM's public tile server.

## Phase 1 — Foundations (Config, Logging, Health/Ready, Shared Zod, Web Shell)

- **`goldbergyoni/nodebestpractices` & `practicajs/practica`:** Adopted startup environment validation (Zod fail-fast), AsyncLocalStorage correlation/request IDs propagated into Pino structured JSON logs with PII redaction (`password`, `token`, `cookie`, `authorization`, `email`), central operational `AppError` envelope, and clean separation of `/health` (liveness) vs `/ready` (Mongo + Redis ping checks) with `SIGTERM`/`SIGINT` cleanup.
- **`alan2207/bulletproof-react` & `TanStack/query`:** Structured `apps/web/src` into `app/` (providers, router, error boundary), `components/ui/`, `lib/` (typed API client, i18n), and isolated `features/` (`status`, `issues` landing shell) with a QueryClient error/retry configuration.
- **PWA & India-first i18n:** Built bilingual English (`en`) + Hindi (`hi`) translation resources from day one with `i18next`, accessible contrast/focus styling in Tailwind v4, and `vite-plugin-pwa` offline app-shell caching (`registerType: 'autoUpdate'`).

## Phase 2 — Authentication, Sessions & Central RBAC Policy

- **`tamasszoke/mern-seed`:** Adopted HTTP-only cookie JWT transport instead of `localStorage` to block XSS token exfiltration. _Changed:_ Upgraded from single static JWTs to short-lived access JWTs (`jose`) + rotating DB-backed refresh tokens with family reuse detection, HMAC double-submit CSRF protection, `@node-rs/argon2` Argon2id hashing, and TanStack Query instead of Redux Toolkit.
- **`goldbergyoni/nodebestpractices` & `alan2207/bulletproof-react`:** Kept central `can(actor, action, resource)` authorization logic in `@civicconnect/shared` so both API middleware (`requirePolicy`) and Web guards (`RoleGuard`) share one policy contract without cross-feature imports.

## Phase 3 — Geo Reference Data, Jurisdiction Lookup & Authority Routing

- **`mysociety/fixmystreet` & `6aika/issue-reporting`:** Adopted the "pin → polygon lookup → responsible body" routing model. _Changed:_ Added explicit `onboardingStatus` (`LISTED` / `INVITED` / `ACTIVE`) and a `NO_AUTHORITY_ONBOARDED` state so areas without an onboarded authority stay honestly framed as a public advocacy map rather than implying official dispatch.
- **India LGD (`lgdirectory.gov.in`, GODL-India) & MongoDB RFC 7946 `2dsphere`:** Stored official 36 State/UT LGD codes with explicit `source`, `sourceLicence`, and `version` fields, enforced counter-clockwise exterior polygon ring validation (`ringSignedArea` + `ensureCcwExteriorPolygonRings`) to avoid inverted spherical polygons, and used sparse `2dsphere` indexing on optional `Authority.coverage`.

## Phase 4 — Signed Uploads, Privacy-First Media & Issue Reporting

- **`goldbergyoni/nodebestpractices` & S3 Presigned Direct Uploads:** Avoided heavy API-process multipart streaming in favor of presigned `PUT` URLs (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`) paired with a clean `ObjectStorageAdapter` memory fallback when S3 credentials are absent (so Dockerless local dev and Supertest run identically).
- **`sharp` EXIF Privacy Pipeline:** Added post-upload `/uploads/verify` validation using raw magic-byte signatures plus `sharp` `.rotate()` without `.withMetadata()`, generating stripped `1600px` WebP and `400px` WebP thumbnails while deleting rejected raw uploads immediately.
- **PWA / Low-Bandwidth India Reporting:** Combined client-side Canvas image resizing before upload, `localStorage` form drafts, and an explicit offline submission queue with automatic online recovery instead of silent failures on flaky 3G/4G connections.

## Phase 5 — Interactive MapLibre GL JS Map, Server Clustering & Nearby Search

- **`maplibre/maplibre-gl-js` v6.23.0 (`BSD-3-Clause`) & OpenFreeMap Liberty:** Chose native `maplibre-gl` v6 named imports with Vite's explicit `?worker&url` worker entry (`setWorkerUrl`) rather than `react-leaflet` (Hippocratic License) or an extra React wrapper. Defaulted `VITE_MAP_TILE_STYLE_URL` to OpenFreeMap Liberty (`https://tiles.openfreemap.org/styles/liberty`, OSM attribution) with zero public `tile.openstreetmap.org` usage.
- **Server-Side Grid Clustering & `$geoNear` + `$facet`:** Used MongoDB RFC 7946 CCW polygon `$geoWithin` queries + `$floor`/`$divide` grid grouping for low zoom levels (`zoom < 12`), capped high-zoom point responses (`limit <= 500`), and `$geoNear` + `$facet` for paginated spherical nearby distances — keeping 10,000-issue queries sub-100ms in local benchmarks.
- **Safe Map Popups & WebGL Fallbacks:** Constructed MapLibre popups via DOM APIs (`createElement` / `textContent`) to eliminate `innerHTML` XSS vectors, and built accessible non-WebGL fallbacks displaying cluster counts, city presets, and manual `[lng, lat]` inputs.

## Phase 6 — Workflow State Machine, Proof Upload & Authority Tools

- **`mysociety/fixmystreet` & `City-of-Bloomington/uReport`:** Studied staff queue triage and explicit closure/dispute lifecycles. _Changed:_ Enforced a single shared, data-driven `STATUS_TRANSITION_RULES` table tested across all 81 `(from, to)` pairs and 6 roles, separating append-only `IssueHistory` (archiving prior proof photos on reopen) from `PUBLIC`/`INTERNAL` `Comment` records gated strictly by `can(viewer, 'issue:read_internal_notes', resource)`.

## Phase 7 — Realtime Notifications, Socket.IO Redis Adapter, Email Queue & SLA Jobs

- **`socketio/socket.io` v4.8.4 & `@socket.io/redis-adapter` v8.3.0:** Authenticated WebSocket handshakes with the same `cc_access` HttpOnly JWT cookie used on REST routes, assigned rooms exclusively server-side, persisted every notification in MongoDB prior to socket emission, and validated two-instance fanout across two separate HTTP/Socket.IO servers bridged by a Redis pub/sub adapter interface.
- **`bullmq` v6.9.0:** Wired BullMQ `Queue`/`Worker` (3 attempts, exponential backoff) when Redis is ready, paired with an in-process exponential-retry fallback queue so Dockerless local dev and automated tests verify retry semantics without requiring a local Redis daemon.

## Phase 8 — Smart Features, Hotspots, Analytics & Safe CSV Export

- **Unicode-Aware Duplicate Matching (EN + HI):** Implemented deterministic `geoScore` + Jaccard token similarity + `timeScore` over `$geoNear` (`2dsphere` index) using `/[\p{L}\p{M}\p{N}]+/gu` so Devanagari combining vowel marks and halants stay intact alongside English tokens.
- **MongoDB `$facet` + `explain()` Indexing & `recharts` v3.11.3 (MIT):** Combined scoped KPIs, monthly trends, category/severity/state/authority metrics in a single `$facet` pipeline backed by `{ visibility: 1, createdAt: -1, status: 1 }` (`IXSCAN` verified in tests); lazy-loaded `recharts` charts out of the main bundle and neutralized CSV formula injection on exports.

## Phase 9 — Hardening, Security Review, Moderation & Load Smoke Test

- **`helmetjs/helmet` CSP & RFC 9116 `security.txt`:** Configured explicit CSP directives (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, allowlisting `https://tiles.openfreemap.org`, WebSockets, and Turnstile), production HSTS, and `crossOriginResourcePolicy: cross-origin` for media serving.
- **Privacy-Friendly Abuse Controls & Legal Transparency:** Added optional Cloudflare Turnstile middleware hook (`CAPTCHA_PROVIDER=none|turnstile`), audited moderation queue (`AbuseReportModel`) with content hiding/restoration and user session revocation, and accessible legal/error pages (`/privacy`, `/terms`, `/community-guidelines`, `/accessibility`, `/error`) flagged as drafts requiring legal review prior to public launch.

## Phase 10 — Deployment, Observability & Operations

- **`prom-client` v15.1.3 (`Apache-2.0`) & Grafana/Prometheus Provisioning:** Instrumented normalized RED HTTP histograms (replacing ObjectIds and `CC-YYYY-NNNNNN` IDs with `:id`/`:publicId` to prevent label cardinality explosions), domain counters (`issues_created`, `issue_transitions`, `upload_failures`, `retention_deleted`), and active Socket.IO connection gauges. Protected `/metrics` with constant-time Bearer/`X-Metrics-Token` verification. Noted upstream npm notice that `prom-client` has transitioned to `@prometheus-io/client`.
- **Opt-In Sentry & Render Blueprint CI/CD:** Added `@sentry/node` and `@sentry/react` (`11.28.0`, MIT) gated on DSN with explicit `beforeSend` header/cookie/email/IP scrubbing (`sendDefaultPii` removed in v11 types); provisioned `infra/prometheus/alerts.yml`, `infra/grafana/provisioning/dashboards/civicconnect-api.json`, `render.yaml`, `.github/workflows/deploy.yml` (staging auto-deploy + gated prod approval + `/ready` smoke test), hourly token/notification retention job, and an automated backup/restore parity drill script.

## Phase 11 — Legal Review Brief, Pilot Kit & Final Launch Audit

- Updated `README.md` and `docs/ARCHITECTURE.md` with final verified benchmarks (zero fabricated pilot numbers).
- Audited every Master Build Prompt launch checklist item honestly in `docs/LAUNCH_CHECKLIST.md`, clearly separating code-verified items from external actions requiring hosting credentials, domain setup, legal counsel, or a real pilot.
- Prepared `docs/PILOT_AND_DEMO.md` with a real pilot metrics template (`[TBD]`), 5-minute demo script, and Phase 12 backlog.

## Phase 12a — Open311 GeoReport v2, OpenAPI 3.1 & Authority Onboarding Kit

- **`open311.org` GeoReport v2 spec (no external code copied):** Built read-only JSON interoperability endpoints (`/open311/v2/services.json`, `/requests.json`, `/requests/:id.json`) mapping MongoDB `[lng, lat]` GeoJSON accurately to Open311's explicit `lat`/`long` fields with zero PII leakage and `visibility: 'PUBLIC'` filtering.
- Published `/api/v1/openapi.json` (OpenAPI 3.1.0) and `docs/AUTHORITY_ONBOARDING.md`.
