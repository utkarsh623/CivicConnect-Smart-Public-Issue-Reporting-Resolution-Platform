# ADR-004: Replace Archived MinIO with RustFS for Local S3 Storage

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0

## Context

The master build specification lists `minio` in local `docker-compose.yml` for S3-compatible testing. Verification against current upstream status (2025–2026) shows that MinIO removed admin console features from Community Edition in mid-2025, discontinued free community Docker images in late 2025, and archived `minio/minio` as unmaintained in early 2026.

## Decision

Use **`rustfs/rustfs:1.0.7`** (`Apache-2.0` license) in `docker-compose.yml` on ports `9000` (S3 API) and `9001` (web console) with a named Docker volume (`rustfs_data`).

## Consequences

- Provides a maintained, Apache-2.0 licensed, S3-compatible local server with a web management console.
- Avoids depending on unpatched or unavailable `minio/minio` Docker images.
- Note: RustFS runs as non-root UID `10001`; using a named Docker volume (`rustfs_data`) avoids Windows/Linux host bind-mount permission conflicts.
