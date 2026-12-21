# CivicConnect Architecture

> Status: **Phase 0 skeleton** — updated incrementally as each phase is built.

## System Overview

CivicConnect is structured as an npm-workspaces TypeScript monorepo:

- `apps/web` — React + Vite + TypeScript PWA (`react-map-gl` + `maplibre-gl` in Phase 5, TanStack Query, React Router, i18next). Feature folders are isolated via `eslint-plugin-boundaries`.
- `apps/api` — Node.js + Express + TypeScript modular monolith (`app.ts` separated from `server.ts`, component folders under `src/modules/<component>`).
- `packages/shared` — Shared Zod schemas, role/status enums, and data-driven state-machine definitions imported by both API and Web.

## Key Architectural Decisions

- [ADR-001: Map Library License and Tile Provider Strategy](adr/ADR-001-map-library-and-tiles.md)
- [ADR-002: Hosting Architecture and Cookie/Domain Topology](adr/ADR-002-hosting-and-domain.md)
- [ADR-003: Media Storage, Transactional Email, Monorepo & TypeScript Version Pin](adr/ADR-003-storage-email-monorepo.md)
- [ADR-004: Replace Archived MinIO with RustFS for Local S3 Storage](adr/ADR-004-local-s3-rustfs-over-minio.md)
