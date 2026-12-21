# ADR-001: Map Library License and Tile Provider Strategy

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0

## Context

1. `PaulLeCam/react-leaflet` (v3+) is published under the **Hippocratic License 2.1**, an ethical-source license that is not OSI-approved and is flagged by standard OSS compliance tooling.
2. OpenStreetMap's public `tile.openstreetmap.org` servers prohibit production app traffic under the OSM Tile Usage Policy and block heavy/commercial clients (`403`/`418`).
3. CivicConnect's map screen (Phase 5) must render up to 10,000+ seeded points cleanly with clustering and heatmaps.

## Decision

1. **Map Library:** Use **`maplibre-gl`** (`BSD-3-Clause`) with **`react-map-gl`** (`MIT`) instead of `react-leaflet`. Both licenses are OSI-approved, and MapLibre renders large clustered datasets and heat layers natively in WebGL.
2. **Tile Provider:**
   - **Local / Dev / Early MVP:** Use MapLibre demo tiles locally and **MapTiler** (5,000 sessions / 100k API requests/mo non-commercial) or **Stadia Maps** (200k credits/mo non-commercial) behind a configurable `VITE_MAP_TILE_STYLE_URL` env var.
   - **Production / Public Launch:** Host a **Protomaps** India `.pmtiles` extract on Cloudflare R2 (zero per-seat tile API lock-in, egress-free on R2, OpenStreetMap ODbL attribution retained).

## Consequences

- Zero non-OSI license ambiguity across frontend dependencies.
- Tile vendor remains swappable via environment configuration without touching map UI code.
- Map footer must display `© OpenStreetMap contributors` (plus provider attribution where required).
