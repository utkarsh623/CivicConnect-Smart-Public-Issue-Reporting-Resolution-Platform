# ADR-002: Hosting Architecture and Cookie/Domain Topology

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0

## Context

1. Socket.IO requires a long-running Node.js process with persistent WebSocket support (not serverless functions).
2. Free PaaS tiers spin down idle containers (Render: 15 min inactivity unless active WS traffic; Railway: 5–10 min without outbound traffic; Fly.io: $5/mo credit with card can keep one 256 MB instance up via `min_machines_running = 1`).
3. Cross-site `HttpOnly` cookies fail or degrade when frontend (`*.vercel.app`) and API (`*.onrender.com`) sit on unrelated domains (`SameSite` restrictions).

## Decision

1. **Hosting Platform (Confirmed):** Use **Render** (Option A, Managed/Low-Ops) paired with **MongoDB Atlas** (already set up by developer) and managed Redis (or Render Key Value / Upstash) in staging/production:
   - `apps/web` deploys as a **Render Static Site** (free on Hobby plan, global CDN, SPA rewrite to `/index.html`).
   - `apps/api` deploys as a **Render Web Service** (Docker / `infra/docker/api.Dockerfile`, supports persistent WebSockets for Socket.IO).
   - **Free vs Launch Tier:** Render's Hobby free Web Service spins down after 15 minutes of inactivity (~30–60 s cold start) and includes 5 GB/mo outbound bandwidth; acceptable for Phase 1–9 staging, while public launch (Phase 10–11) requires upgrading `api` to **Starter ($7/mo, always-on)** so WebSockets and BullMQ/cron jobs stay active.
   - Maintain `infra/caddy/Caddyfile` + Dockerfiles so migrating to a single India/SG VPS (Option B) remains possible later.
2. **Domain & Cookie Topology:**
   - **Local dev:** Vite proxies `/api/*`, `/api/socket.io/*`, and `/health` to `api:4000` on `localhost` (`civicconnect.example.in` used only as a doc/config placeholder until a real domain is purchased in Phase 10).
   - **Staging/Production:** Because `*.onrender.com` is on the Public Suffix List (preventing shared parent-domain cookies across `web.onrender.com` and `api.onrender.com`), use **either** one custom `.in` / `.org.in` parent domain (Render Hobby includes 2 free custom domains + TLS: `app.<domain>` + `api.<domain>` with parent-domain cookies + CSRF, or Cloudflare/Caddy routing `/api/*` and `/api/socket.io/*` on the same origin) **or** temporarily run staging API + static bundle from one Render origin until the custom domain is attached.

## Consequences

- Avoids `SameSite=None` cross-site cookie failures between Render Static Site and Render Web Service.
- MongoDB Atlas handles production/staging DB + backups; local Docker Compose `mongo:8.0` keeps offline development independent.
- Starter ($7/mo) budget noted explicitly for Phase 10 public launch.
