# CivicConnect Privacy & Compliance Notes (Draft Skeleton)

> **Important:** This is an engineering starting point, not legal advice. Legal review is required before public launch (Phase 11).

## Core Commitments

1. **Honest Status:** CivicConnect is an independent platform, not a government service, unless an authority formally onboards.
2. **Data Minimisation:** Collect minimum personal details; strip EXIF metadata from public photos; display only first name or "Anonymous" on public issue listings.
3. **DPDP Act 2023 Alignment (India):** Plan explicit consent capture (`termsVersion`, `privacyVersion`, timestamp), user data export (`GET /me/export`), account deletion/anonymisation (`DELETE /me`), under-18 targeting exclusion/notice, and a grievance contact before public launch.
4. **Emergency Exclusion:** Prominently instruct users on the UI and report flow to call **112** for emergencies.
