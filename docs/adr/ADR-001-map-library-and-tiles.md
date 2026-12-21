# ADR-001: Map Library License and Tile Provider Strategy

- **Status:** Accepted
- **Date:** 2026-12-21
- **Phase:** Phase 0

## Context

1. `PaulLeCam/react-leaflet` (v3+) is published under the **Hippocratic License 2.1**, an ethical-source license that is not OSI-approved and is flagged by standard OSS compliance tooling.
2. OpenStreetMap's public `tile.openstreetmap.org` servers prohibit production app traffic under the OSM Tile Usage Policy and block heavy/commercial clients (`403`/`418`).
3. CivicConnect's map screen (Phase 5) must render up to 10,000+ seeded points cleanly with clustering and heatmaps.

## Decision

1. **Map Library:** Use **`maplibre-gl`** (`6.23.0`, `BSD-3-Clause`) directly inside thin React components (instead of `react-leaflet`'s Hippocratic License or an extra `react-map-gl` wrapper) for zero non-OSI license ambiguity, clean React 19 compatibility, explicit v6 Vite worker bundling (`?worker&url`), and native WebGL clustering/heatmaps.
2. **Tile Provider:**
   - **Local / Dev / Early MVP:** Default to **OpenFreeMap Liberty** (`https://tiles.openfreemap.org/styles/liberty`, OpenMapTiles + OpenStreetMap data, no API key/tracking) or MapLibre demo tiles via configurable `VITE_MAP_TILE_STYLE_URL`; also swappable to MapTiler or Stadia Maps.
   - **Production / Public Launch:** Host a **Protomaps** India `.pmtiles` extract on Cloudflare R2 (zero per-seat tile API lock-in, egress-free on R2, OpenStreetMap ODbL attribution retained).

## Consequences

- Zero non-OSI license ambiguity across frontend dependencies.
- Tile vendor remains swappable via environment configuration without touching map UI code.
- Map footer must display `© OpenStreetMap contributors` (plus provider attribution where required).
