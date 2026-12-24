# CivicConnect Privacy Policy & DPDP Compliance Notes (Draft)

> **Important:** This document is a starting-point engineering draft, **not legal advice**. Obtain formal legal review before public launch (Phase 11).

## 1. Honest Platform Status & Emergency Exclusion

- CivicConnect is an **independent civic-tech platform**, not a government service, unless a specific municipal body or authority formally onboards.
- Submitting a report does **not** guarantee official government dispatch where no authority is onboarded.
- For life-threatening or urgent emergencies in India, call **112**.

## 2. Data Minimisation & Purpose Limitation

Community resolution checks store the issue ID, account ID, latest response and timestamp. The public sees aggregate counts and a community label. A signed-in viewer can also see their own current response. Withdrawing replaces the response with a withdrawal marker. After 30 days responses stop counting. The stored records do not automatically expire. No location evidence is collected for a vote.

- Account creation collects only: full name, email address, password hash (Argon2id), consent version/timestamps, and optional locale (`en` / `hi`).
- Public issue views expose **only** first name or `"Anonymous"` — emails, phone numbers, internal notes, and raw user IDs are stripped from public API responses and CSV exports.
- Uploaded evidence photos are validated by magic bytes and re-encoded via `sharp` without metadata to **strip EXIF camera and GPS tags** before public URLs are issued.
- Precise coordinates submitted with a report are treated as public civic infrastructure locations; users are warned not to photograph private homes, faces, or license plates unnecessarily.

## 3. Alignment with India's Digital Personal Data Protection (DPDP) Act, 2023

> _Note:_ Verify the latest DPDP Rules commencement dates and grievance officer timelines with legal counsel prior to launch.

- **Consent & Notice:** Explicit opt-in checkboxes at registration capturing `termsVersion`, `privacyVersion`, and timestamp.
- **Children's Data:** CivicConnect is not targeted at under-18 users; registration enforces an explicit 18+ confirmation checkbox.
- **Right to Access & Portability:** Authenticated users can download their account profile and active session JSON via `GET /api/v1/me/export`.
- **Right to Erasure / Anonymisation:** Authenticated users can delete/anonymise their account and revoke all active sessions via `DELETE /api/v1/me`.
- **Takedown & Moderation:** Flagged issues or comments containing doxxing, PII, or harassment are routed to `MODERATOR` / `SUPER_ADMIN` review via `POST /api/v1/reports` and hidden immediately upon confirmation (`HIDE_CONTENT`).
- **Grievance Redressal (pre-launch action):** Publish a monitored grievance officer name, email address, and response SLA before public announcement.

## 4. Retention & Security

- Expired refresh tokens and single-use action tokens are purged via MongoDB TTL indexes.
- Operational logs redact passwords, tokens, cookies, authorization headers, and emails.
- IP addresses and User-Agent headers recorded in `AuditLog` / `IssueHistory` are stored as SHA-256 hashes only.
