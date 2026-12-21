# CivicConnect

**Report. Track. Resolve.**

CivicConnect is a civic-issue reporting and resolution platform built for India.

> **Important Disclosure:** CivicConnect is an **independent civic-tech platform, not an official government service**. Reports can be submitted from anywhere in India, while official resolution tracking exists **only where an authority or team has onboarded**. Everywhere else, reports operate as a public map and evidence-backed record.  
> **Emergencies:** Do not report emergencies here — **call 112** (India's single emergency helpline).

---

## Monorepo Layout

```text
civicconnect/
├─ apps/
│  ├─ api/          # Node.js + Express + TypeScript REST & Socket.IO API
│  └─ web/          # React + Vite + TypeScript PWA
├─ packages/
│  └─ shared/       # Shared Zod schemas, enums, constants, state-machine table
├─ infra/           # Dockerfiles, Prometheus, Grafana provisioning, Caddy
├─ docs/            # ADRs, architecture, security, privacy, API, runbooks
└─ .github/         # CI/CD workflows & Dependabot
```

## Prerequisites

- **Node.js** `>= 24.0.0` (LTS) and **npm** `>= 11.0.0`
- **Docker Desktop** (for local MongoDB, Redis, Mailpit, RustFS S3, Prometheus, Grafana)

## Local Quickstart

```bash
# 1. Install workspace dependencies
npm install

# 2. Copy environment template
cp .env.example .env

# 3. Start full local stack (API, Web, MongoDB, Redis, Mailpit, RustFS, Prometheus, Grafana)
docker compose up --build
```

Local endpoints once running:

- Web UI: `http://localhost:5173`
- API Liveness & Readiness: `http://localhost:4000/health` & `http://localhost:4000/ready`
- API Meta (proxied via Web `/api/v1/meta`): `http://localhost:4000/api/v1/meta`
- Mailpit UI: `http://localhost:8025`
- RustFS S3 Console: `http://localhost:9001` (`rustfsadmin` / `rustfsadmin`)
- Prometheus: `http://localhost:9090`
- Grafana: `http://localhost:3000` (`admin` / `admin`)

### Local Run Without Docker (with MongoDB Atlas)

If Docker Desktop is not installed yet, set `MONGO_URI` (your Atlas URI) and `REDIS_URL` in `.env` (never commit `.env`), then run in two terminals:

```bash
npm run dev:api
npm run dev:web
```

_(In-memory integration and UI tests run without Docker via `npm run test:coverage`.)_

## Verification Commands

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

## Documentation

- [Architecture Decision Records](docs/adr/)
- [Reference Study Notes](docs/REFERENCE_NOTES.md)
- [Third-Party Notices](docs/THIRD_PARTY.md)
- [Architecture](docs/ARCHITECTURE.md) | [Database](docs/DATABASE.md) | [API](docs/API.md)
- [Security](docs/SECURITY.md) | [Privacy](docs/PRIVACY.md) | [Runbook](docs/RUNBOOK.md)
