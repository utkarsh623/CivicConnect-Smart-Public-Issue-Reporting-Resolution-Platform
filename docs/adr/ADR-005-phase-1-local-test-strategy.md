# ADR-005: Proceed with Phase 1 Using In-Memory Test Dependencies While Local Docker Install Is Pending

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0 → Phase 1 transition

## Context

Docker Desktop is not yet installed on the developer's Windows workstation, whereas Node.js `v24.18.0`, npm `11.16.0`, and MongoDB Atlas are available. Waiting indefinitely on the local Docker Desktop install would stall Phase 1 progress.

## Decision

1. Proceed into **Phase 1 — Foundations** on feature branch `feat/phase-1-foundations`.
2. Use `mongodb-memory-server` and a clean Redis ping/client abstraction in automated integration tests so `/health` and `/ready` (both `200` and `503` degradation paths) run deterministically in CI and on Windows without requiring Docker.
3. Keep `docker-compose.yml` validation and multi-stage Dockerfile builds active in `.github/workflows/ci.yml` and run `docker compose up --build` locally as soon as Docker Desktop is installed.

## Consequences

- Phase 1–2 API and Web testing stays fast and reproducible offline and in CI.
- Local full-stack Docker container runtime smoke check remains tracked as an open verification item until Docker Desktop is ready.
