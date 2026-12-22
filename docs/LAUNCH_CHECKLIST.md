# CivicConnect Public Launch Checklist (Honest Audit)

> Audited at the close of **Phase 11**. Items marked `[x]` are implemented and verified in the repository. Items marked `[ ]` require **your live hosting accounts, domain, legal counsel, or real pilot execution** before announcing a public launch.

## Launch Readiness Items

- [x] **Honest "independent platform" disclosure visible on site, README and emails** — Active in `AppShell` banner, `HomePage`, `TermsPage`, `README.md`, and `renderNotificationEmail` HTML/text templates (alongside the **112** emergency banner).
- [ ] **Privacy, Terms, Community Guidelines live; legal review done or risk explicitly accepted** — Draft bilingual pages (`/privacy`, `/terms`, `/community-guidelines`, `/accessibility`) and [PRIVACY.md](PRIVACY.md) are live in code; **formal legal review (DPDP Act 2023 + current Rules, grievance officer name/SLA, takedown timelines) is still pending before public launch**.
- [ ] **Backups run and a restore was tested this month** — Automated logical parity drill (`apps/api/src/scripts/backupDrill.ts`) passed (`250` docs, `13ms` backup / `82ms` restore). **Live MongoDB Atlas continuous backup + staging restore test pending live Atlas credentials.**
- [ ] **Alerts fire to a real channel (tested)** — Prometheus alert rules ([`infra/prometheus/alerts.yml`](../infra/prometheus/alerts.yml)) and Grafana dashboard ([`civicconnect-api.json`](../infra/grafana/provisioning/dashboards/civicconnect-api.json)) are provisioned. **Routing alerts to your real email/Telegram/Slack and confirming a test alert arrives is pending hosting setup.**
- [ ] **Rate limits, CAPTCHA and moderation queue active** — Per-IP/per-user rate limits, backend Turnstile middleware (`CAPTCHA_PROVIDER=turnstile`), abuse flags (`POST /api/v1/reports`), and `/moderation` queue are implemented and tested. **Pending:** frontend Turnstile widget on `RegisterPage` and `ReportIssuePage` (sending `x-captcha-token` / `captchaToken`) must be wired before enabling `CAPTCHA_PROVIDER=turnstile` in staging/prod — otherwise signup and issue submission return `400 CAPTCHA_FAILED`.
- [x] **Authorisation test suite passes in CI** — 6-role RBAC matrix, IDOR checks, workflow state-machine permissions, internal comment isolation, scoped analytics, and moderation RBAC all pass in Vitest (`102/102` tests across `31` files).
- [ ] **Secrets rotated from any value used in development** — `.env` is gitignored and `render.yaml` generates fresh prod secrets via `generateValue: true`. **Confirm final rotation when provisioning staging/prod.**
- [ ] **Tile provider key/limits and attribution verified** — OpenFreeMap Liberty attribution is rendered cleanly with zero `tile.openstreetmap.org` usage. **Verify production tile SLA/fair-use limits or switch `VITE_MAP_TILE_STYLE_URL` to a keyed provider before high-traffic launch.**
- [x] **Load smoke test passed at 3× expected pilot traffic (local baseline)** — `loadSmoke.ts` achieved `300.9 RPS`, `p95: 97.8ms`, `0` errors on 500 seeded issues locally. _(Re-run against staging once deployed.)_
- [ ] **Rollback rehearsed** — Procedure documented in [RUNBOOK.md](RUNBOOK.md#3-rollback) and wired into `.github/workflows/deploy.yml` smoke-check failure alert. **Rehearse once on Render staging.**
- [ ] **Support/contact email monitored; vulnerability disclosure page live** — `/.well-known/security.txt` is served on both API and web with placeholder `security@civicconnect.example.in`. **Replace with your real monitored domain email and grievance contact.**
- [ ] **Analytics (privacy-respecting) and cookie/consent behaviour reviewed** — Explicit opt-in Terms/Privacy/18+ checkboxes and minimal HttpOnly session cookies implemented. **Confirm final cookie banner / consent language with legal counsel if adding third-party web analytics.**

## Pre-Launch Legal Review Brief (Questions for Counsel)

1. Confirm whether India's **DPDP Act, 2023** and notified Rules require appointing a named Grievance Officer + published SLA on `/privacy` for an independent civic-tech prototype.
2. Confirm whether photos uploaded to public issue reports require mandatory automated face/number-plate blurring before publication in your launch jurisdiction.
3. Review `/terms` intermediary/safe-harbour language and takedown appeal steps under applicable Indian IT Rules.
4. Confirm minimum age verification wording (currently self-declared 18+ checkbox on registration).
5. Confirm retention period for `AuditLog` / SHA-256 IP hashes vs anonymised deleted accounts (`DELETE /me`).
