# Pilot Kit, Demo Walkthrough & Phase 12 Growth Backlog

> No real pilot has been conducted yet. Fill the metrics table **only** with real observations after running a campus or locality pilot.

## 1. Suggested Small Pilot Setup (2–4 Weeks)

1. **Pick one bounded scope:** e.g., a college campus, housing society, or single municipal ward (10–25 volunteer testers).
2. **Stay honest:** Label the pilot clearly as an independent prototype unless the campus estate office or ward office officially opts in.
3. **Run the independent workflow:** Share the agreed pilot area with volunteers. Have them submit public reports and use Community Resolution to record observations. Keep official routing inactive. Use the [Chandigarh local fixture](CHANDIGARH_PILOT.md) to test routing locally. Official routing requires authoritative boundaries and a participating authority.
4. **Collect real feedback:** Ask testers to report from phones on mobile data (testing client-side compression, offline queue, GPS pin accuracy, EN/HI toggle, and duplicate prompts).

## 2. Honest Pilot Metrics Template (Fill Post-Pilot)

| Metric                                   | Measured Value | Notes                                     |
| ---------------------------------------- | -------------- | ----------------------------------------- |
| Pilot area & dates                       | `[TBD]`        | e.g., Campus / Ward, DD MMM – DD MMM YYYY |
| Volunteer reporters                      | `[TBD]`        | Real accounts created                     |
| Reports submitted (excluding test noise) | `[TBD]`        | Verified `CC-YYYY-NNNNNN` issues          |
| Duplicates flagged / confirmed merged    | `[TBD]`        | False positives vs true positives         |
| Median time to first triage              | `[TBD]`        | Hours from `SUBMITTED` → `UNDER_REVIEW`   |
| Issues resolved with proof photo         | `[TBD]`        | Confirmed closed vs reopened              |
| Top 3 bugs or UX friction points         | `[TBD]`        | Prioritized for fixes                     |

## 3. 5-Minute Live Demo Script

1. **Honesty & Accessibility (`/`):** Point out the **112 emergency banner**, independent platform notice, bilingual **EN / हिन्दी** toggle, and dark/light theme. Open a recent report and search for its tracking ID from the home page.
2. **Explore Map (`/explore`):** Show MapLibre clusters, switch to Heatmap & List view, run **Near me** search, and share filtered URL.
3. **Report Flow (`/report`):** Walk through 3 steps (photo compression + EXIF strip, GPS/manual pin routing check, duplicate check prompt with English & Hindi tokens). Save a draft with an uploaded photo to the offline queue, reload the page, reconnect, and verify that the submitted report still includes the photo.
4. **Issue Detail & Accountability (`/issues/:publicId`):** Toggle **"I'm affected too"** upvote (priority breakdown updates), submit a public comment, show citizen **Confirm / Reopen** controls, and demonstrate `Report abuse`.
5. **Authority & Admin Views (`/staff`, `/admin`, `/moderation`):** Show priority/SLA work queue, bulk assign, scoped Recharts dashboard + safe CSV export, `SUPER_ADMIN` scoring config editor, and moderator hide/restore/suspend queue.

## 4. Phase 12 — Growth Roadmap (Post-Launch Backlog)

- **Municipal integration pilot** with a participating authority. The read-only Open311 GeoReport v2 endpoints are already implemented.
- **Authority onboarding kit** (self-service invite workflow, CSV ward import, SLA templates).
- **Additional Indian languages** beyond English & Hindi (via existing `i18next` resource structure).
- **Web Push notifications** for PWA subscribers alongside Socket.IO & email.
- **Researcher onboarding** for the existing read-only API keys and quotas.
- **Automated face & license-plate blurring pipeline** during `/uploads/verify` transcoding.
- **Upgrade `prom-client`** to `@prometheus-io/client` once stabilized.
- **Native mobile wrapper** (only if pilot usage justifies going beyond the installable PWA).
