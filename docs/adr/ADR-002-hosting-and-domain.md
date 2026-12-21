# ADR-002: Hosting Architecture and Cookie/Domain Topology

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0

## Context

1. Socket.IO requires a long-running Node.js process with persistent WebSocket support (not serverless functions).
2. Free PaaS tiers spin down idle containers (Render: 15 min inactivity unless active WS traffic; Railway: 5–10 min without outbound traffic; Fly.io: $5/mo credit with card can keep one 256 MB instance up via `min_machines_running = 1`).
3. Cross-site `HttpOnly` cookies fail or degrade when frontend (`*.vercel.app`) and API (`*.onrender.com`) sit on unrelated domains (`SameSite` restrictions).

## Decision

1. **Hosting Option:** Adopt **Option A (Managed/Low-Ops)** for MVP and staging (CDN static web + long-running container API host such as Fly.io or always-on Render/Railway tier + MongoDB Atlas + managed Redis), while maintaining production Dockerfiles + `infra/caddy/Caddyfile` so migrating to **Option B (Single India/SG VPS)** at launch remains a configuration change.
2. **Domain & Cookie Topology:**
   - **Local dev:** Vite proxies `/api/*` and `/health` to `api:4000` on the same origin.
   - **Staging/Production:** Serve web and `/api/*` under **one parent domain** (e.g., `civicconnect.in` via Caddy/CDN reverse proxy, or `app.<domain>` + `api.<domain>` with parent-domain cookies) plus explicit CSRF protection for state-changing cookie requests.

## Consequences

- Avoids `SameSite=None` cross-origin cookie headaches in browsers.
- Keeps infrastructure interchangeable between managed PaaS and a single Docker Compose VPS.
