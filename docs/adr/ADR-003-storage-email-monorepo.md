# ADR-003: Media Storage, Transactional Email, Monorepo & TypeScript Version Pin

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0

## Context

1. Node.js `v24.18.0` and npm `11.16.0` are already installed on the workspace machine (`pnpm` is not installed).
2. `npm install` of latest `typescript` currently resolves `7.x` (native Go compiler), whereas `typescript-eslint@8.76.0` officially supports `typescript >=4.8.4 <6.1.0` for type-aware linting (`projectService: true`).
3. Photo uploads must use signed direct-to-storage uploads so large mobile images do not bottleneck the API process, and transactional email needs reliable SPF/DKIM/DMARC support.

## Decision

1. **Monorepo Tooling:** Use **npm workspaces** (`apps/*`, `packages/*`) with `package-lock.json`.
2. **TypeScript Pin:** Pin `"typescript": "~6.0.3"` at the workspace root until `typescript-eslint` adds official support for TypeScript 7.x.
3. **Object Storage:** Use **Cloudflare R2** in staging/production (10 GB/mo free, 1M Class A writes, 10M Class B reads, $0 egress, standard S3 presigned URLs) paired with local **RustFS** in Docker Compose; generate thumbnails and strip EXIF asynchronously in the worker.
4. **Transactional Email:** Use **Mailpit** locally and **Resend** (3,000/mo, 100/day free, no forced vendor footer) in staging/production once a domain is configured.

## Consequences

- Zero extra package-manager installation needed on developer machines or CI.
- Type-aware ESLint (`recommendedTypeChecked` + `boundaries`) runs cleanly without TS 7 incompatibility.
- S3 SDK code works identically against local RustFS and Cloudflare R2 via endpoint configuration.
