# Third-Party Licenses & Attribution Log

Every external template, asset, dataset, or code snippet reused in CivicConnect must be recorded here with its source URL and license.

> **Policy:** Do NOT copy source code from AGPL/GPL-licensed repositories (such as `mysociety/fixmystreet`) into this codebase.

## Reference Materials (Ideas Only — No Code Copied)

| Name                   | URL                                               | License      | Usage in CivicConnect                          |
| ---------------------- | ------------------------------------------------- | ------------ | ---------------------------------------------- |
| FixMyStreet            | https://github.com/mysociety/fixmystreet          | AGPL-3.0     | Product workflow ideas only (zero code copied) |
| Node.js Best Practices | https://github.com/goldbergyoni/nodebestpractices | CC-BY-SA-4.0 | Architectural checklist & Dockerfile practices |
| Practica.js            | https://github.com/practicajs/practica            | MIT          | Component-based backend folder ideas           |
| Bulletproof React      | https://github.com/alan2207/bulletproof-react     | MIT          | Feature-folder & ESLint boundary conventions   |

## Geographic Reference Datasets

| Dataset / Source                                     | URL                              | License                                           | Usage in CivicConnect                                                                   |
| ---------------------------------------------------- | -------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Government of India Local Government Directory (LGD) | https://lgdirectory.gov.in       | GODL-India (Government Open Data License - India) | Official State/UT codes (`1`–`38`) and administrative hierarchy metadata in `geo_units` |
| Data{Meet} Community India Maps (reference)          | https://github.com/datameet/maps | CC-BY                                             | Referenced format/boundary standard for future full District/Ward GeoJSON imports       |

## Map Tiles & Frontend Map Engine

| Name                  | URL                                            | License / Attribution                                             | Usage in CivicConnect                                                                                              |
| --------------------- | ---------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| MapLibre GL JS 6.23.0 | https://github.com/maplibre/maplibre-gl-js     | BSD-3-Clause                                                      | Interactive WebGL map, clustering, heatmaps & pin picker (`apps/web`)                                              |
| OpenFreeMap (Liberty) | https://openfreemap.org                        | MIT stack; `© OpenFreeMap © OpenMapTiles Data from OpenStreetMap` | Default dev/MVP vector style URL (`VITE_MAP_TILE_STYLE_URL`)                                                       |
| Recharts 3.11.3       | https://github.com/recharts/recharts           | MIT                                                               | Lazy-loaded analytics trend & category charts (`apps/web`)                                                         |
| prom-client 15.1.3    | https://github.com/siimon/prom-client          | Apache-2.0                                                        | Prometheus metrics registry & HTTP histogram (`apps/api`; deprecated upstream in favor of `@prometheus-io/client`) |
| @sentry/node 11.28.0  | https://github.com/getsentry/sentry-javascript | MIT                                                               | Opt-in API error tracking with PII scrubbing (`apps/api`)                                                          |
| @sentry/react 11.28.0 | https://github.com/getsentry/sentry-javascript | MIT                                                               | Opt-in Web error tracking with PII scrubbing (`apps/web`)                                                          |

## Container Images Used in Local Dev / Infra

| Image                     | License / Source           | Notes                                                        |
| ------------------------- | -------------------------- | ------------------------------------------------------------ |
| `node:24.18.0-alpine`     | MIT / Node.js              | Base runtime and builder                                     |
| `mongo:8.0`               | SSPL (local dev container) | Local MongoDB database                                       |
| `redis:7.4.8-alpine`      | RSALv2 / SSPLv1            | Local Redis for queues/rate limits/pub-sub                   |
| `rustfs/rustfs:1.0.7`     | Apache-2.0                 | Local S3-compatible object store (replaces archived MinIO)   |
| `axllent/mailpit:v1.35.1` | MIT                        | Local SMTP test sink                                         |
| `caddy:2.9.1-alpine`      | Apache-2.0                 | Static web server & reverse proxy                            |
| `prom/prometheus:v2.55.0` | Apache-2.0                 | Metrics scraper                                              |
| `grafana/grafana:11.0.0`  | AGPL-3.0 (standalone tool) | Local metrics dashboard container (not linked into app code) |
