# CivicConnect Public Launch Checklist (Honest Audit)

> The independent pilot is deployed. Public launch is on hold. The agreed QA environment is an isolated GitHub runner. Live key rotation, a separate Render staging service, public contacts and external alert delivery are deferred. Revisit these choices before widening access.

## Project status at a glance

| Area            | Working today                                                                                            | Remaining check                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Citizen reports | Create a report, add photos and a map pin, track progress and vote on community resolution               | Chrome restarted offline successfully. Physical devices remain untested                                                |
| Accounts        | Login, email verification, account sessions and role-based dashboards                                    | Captured verification and cross-tab state passed with test keys. Production challenges remain separate                 |
| Administration  | National metrics, moderation and authority management are implemented                                    | Chandigarh routing uses a [local test boundary](CHANDIGARH_PILOT.md). There is no confirmed official pilot partnership |
| Hosting         | Render serves the app with MongoDB, Redis and private R2 storage. A cloud archive restored successfully. | Check daily coverage and independent recovery key access. Hosted rollback and external alerts are deferred.            |
| Public launch   | Independent platform disclosure and public policy pages are available                                    | Finish policy review, support arrangements, provider capacity review and secret rotation checks                        |

### Email verification checks

After verification, a signed-in user should see the verified badge on the account page. A signed-out visitor should see a success message on the sign-in page. Returning to the original account tab should hide the resend button. Never paste a real verification link into logs or issue reports.

## Render pilot checks

See [isolated staging, restore and monitoring](STAGING.md) for commands, evidence and limitations.

- [x] A synthetic image and thumbnail survived a Render restart and a subsequent deployment with matching SHA-256 digests. The private R2 bucket allows browser PUT requests from the pilot origin only. The app can still serve processed images to anyone with the image URL. Avoid uploading personal or sensitive evidence for tests.
- [x] The public origin serves the report form, status, privacy, terms, accessibility, community guidelines, service worker and manifest. Unauthenticated metrics requests receive HTTP 403.
- [x] The pilot served revision `e3bbd79` after the QA merge. [CI](https://github.com/utkarsh623/civic-connect/actions/runs/51776630751) passed and the [demo probe](https://github.com/utkarsh623/civic-connect/actions/runs/51776630724) passed on retry. The initial failure did not identify the failed check. Recheck the exact revision after every deployment.
- [ ] **Physical devices** — Use isolated test data and existing test accounts. On Android Chrome and iPhone Safari, check installation, camera selection, denied GPS with manual pin fallback, draft recovery after backgrounding, offline restart and one queued submission after reconnect. Record the build, OS, browser and outcome without personal data. Keep real production submissions and mail out of this test.
- [x] The Render pilot has a dedicated Managed Turnstile widget restricted to the pilot hostname, with pre-clearance disabled. The frontend uses `VITE_TURNSTILE_SITE_KEY` at build time. Only the API uses `CAPTCHA_SECRET_KEY` and `CAPTCHA_PROVIDER=turnstile`. Rebuild the web app when changing the site key. Keep `APP_ORIGIN` aligned with the exact widget hostname.
- [x] Exercise registration, memory-only verification, simulated single-use challenges, report creation and retrieval against temporary MongoDB.
- [x] Rehearse registration, reporting and offline sync in Chrome using public Turnstile test keys, isolated data and in-memory verification. Desktop and mobile viewport checks passed.

### Verify a release

With Node 24, set `API_URL` to the bare HTTPS API origin and `EXPECTED_REVISION` to the full Git SHA intended for deployment. Run `node scripts/check-deploy.mjs`. The check makes GET requests only. It waits up to ten minutes for the Render revision, MongoDB and Redis to match expectations. A healthy previous revision does not count as success. For GitHub Actions, configure the corresponding staging or production API URL before enabling its deploy hook.

If verification times out, compare the Render deployment commit with the intended commit and review build and runtime logs before considering rollback. Recheck the report map and existing test image after each storage or frontend change.

## Launch Readiness Items

- [x] **Honest "independent platform" disclosure visible on site, README and emails** — Active in `AppShell` banner, `HomePage`, `TermsPage`, `README.md`, and `renderNotificationEmail` HTML/text templates (alongside the **112** emergency banner).
- [ ] **Formal policy review** — Draft bilingual pages (`/privacy`, `/terms`, `/community-guidelines`, `/accessibility`) and [PRIVACY.md](PRIVACY.md) are live in code; **formal legal review (DPDP Act 2023 + current Rules, grievance officer name/SLA, takedown timelines) is still pending before public launch**.
- [x] **Encrypted export and isolated restore** — The Windows job restored an Atlas export to a disposable database. Collection, document and index totals matched the source. This check covered MongoDB only.
- [x] **Local backup health** — The [Windows status check](WINDOWS-BACKUP.md#read-only-health-check) verifies the task result, next scheduled run and local archive freshness without accessing the database.
- [x] **Mobile WebKit automation** — A synthetic photo, draft reload, in-app notification, Hindi and dark mode are covered on a touch viewport. See [device coverage](STAGING.md#browser-and-rollback-rehearsal).
- [x] **Isolated restore coverage** — The synthetic drill compares 17 collections and their indexes, then checks that a restored community vote is counted.
- [ ] **Seven-day history** — After seven daily runs use `scripts/check-backup.ps1 -RequireFullWeek` and verify the latest archive separately. An expired Atlas access entry or changed outbound IP can interrupt future runs.
- [x] **R2 recovery** — On 25 December 2026 the private encrypted MongoDB archive was downloaded, authenticated and restored to an isolated local database. Document counts matched the restore log and indexes were enumerated. This did not recover R2 photos or Redis.
- [x] **Retention rehearsal** — Eight synthetic UTC dates across a year boundary exercised paginated storage, failed verification, a repeat run, seven retained archives and recovery of the newest archive. The test also checks that unrelated objects survive.
- [ ] **Backup continuity** — Confirm a second UTC date using the [Render backup](CLOUD-BACKUP.md) verification logs. Compare the first full week against R2 separately from Windows. A successful rehearsal cannot establish real daily coverage.
- [x] **Local alert delivery** — A loopback receiver got one sanitized alert after two failed probes. A successful retry stayed quiet.
- [ ] **Alerts fire to a real channel (tested)** — Prometheus alert rules ([`infra/prometheus/alerts.yml`](../infra/prometheus/alerts.yml)) and Grafana dashboard ([`civicconnect-api.json`](../infra/grafana/provisioning/dashboards/civicconnect-api.json)) are provisioned. **Routing alerts to your real email/Telegram/Slack and confirming a test alert arrives is pending hosting setup.**
- [x] **Abuse controls in isolated staging** — Missing, invalid and reused synthetic challenges fail. A fourth attempt with a three-request limit returns 429. Duplicate flags return 409. Citizens cannot read or act on the queue. A seeded admin hides and restores a synthetic report, verified through anonymous reads.
- [x] **Authorisation tests pass locally** — Vitest covers the six-role RBAC matrix, object access, workflow transitions, internal comment isolation, scoped analytics, and moderation permissions.
- [x] **Isolated rotation rehearsal** — Previous cookies are rejected and a fresh sign-in works after rotation. See [rotation procedure](RUNBOOK.md#5-signing-key-rotation).
- [ ] **Secrets rotated from any value used in development** — `.env` is gitignored and `render.yaml` generates fresh prod secrets via `generateValue: true`. **Confirm final rotation when provisioning staging/prod.**
- [x] **Pilot map provider** — [OpenFreeMap](https://openfreemap.org/) lists no API key requirement or request limits for the public instance. MapLibre displays source attribution. The free service has no SLA. Decide whether to use a contracted provider before high traffic.
- [x] **Local load smoke test** — `loadSmoke.ts` completed 600 requests with 20 concurrent clients, 500 synthetic issues, zero errors and a 104.1 ms p95. Measure staging separately before estimating live capacity.
- [x] **Isolated rollback** — GitHub Actions checks out the previous baseline in a disposable runner and repeats readiness checks.
- [ ] **Render staging rollback** — Procedure documented in [RUNBOOK.md](RUNBOOK.md#3-rollback) and wired into `.github/workflows/deploy.yml` smoke-check failure alert. **Rehearse once on Render staging.**
- [ ] **Monitored support and security contacts** — Set `SECURITY_CONTACT_EMAIL` to an inbox the project owner monitors. The API publishes `/.well-known/security.txt` when a contact is configured. The combined Render service and Caddy reverse proxy serve the API's file on the public origin. A separately hosted static frontend needs its own disclosure file on its public origin. Confirm the grievance contact separately.
- [x] **Browser storage and diagnostics review** — Access and refresh cookies are HttpOnly. The CSRF cookie is script-readable. Local storage holds language, theme, a verification timestamp, draft reports and the offline queue. Review shared-device risks before collecting real reports. Optional Sentry filters remove request bodies, query strings, navigation history and span details. Turnstile and map tiles use external providers.
- [x] **Privacy notice candidate 2026-12-r3** — English and Hindi drafts cover vote history, account deletion, retained public content and encrypted backups. Review any explicit PRIVACY_VERSION override before deployment. No existing consent records are rewritten.
- [x] **Pilot capacity review** — The [resource review](#pilot-capacity-review) records limits, sample measurements and the assumptions for a small pilot.
- [ ] **Launch sizing** — Obtain traffic estimates and current shared usage before opening access. Avoid load tests on the live demo.

## Pilot capacity review

Reviewed 25 December 2026 for a demo only. These are planning scenarios, not traffic forecasts.

| Resource                                                                            | Observation and decision                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Render Free](https://render.com/docs/free)                                         | One always-running web service would use 744 of the workspace's 750 free hours in a 31-day month. Other services share that allowance. Idle sleep after 15 minutes can delay backups and the first page load. Keep isolated tests on GitHub.                                                                                                                                                                                             |
| [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) | The 0.5 GB limit includes uncompressed data and indexes. The cluster allows 100 database operations per second. API calls can perform multiple operations. Measure actual storage and operations before sizing a launch.                                                                                                                                                                                                                 |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/)                        | The free allowance includes 10 GB-month of storage, one million Class A and ten million Class B operations per month. Seven capped 32 MiB archives use at most 224 MiB for those seven objects. A scenario with 100 reports per day and one stored 1 MiB photo each adds about 2.93 GiB every 30 days before thumbnails. Photos accumulate separately from database rotation. Review total account usage and retention before expanding. |
| [OpenFreeMap](https://openfreemap.org/)                                             | The public instance has no guaranteed service level. Keep manual coordinates and city selection usable when tiles fail.                                                                                                                                                                                                                                                                                                                  |

The current local benchmark used 500 synthetic issues, 20 concurrent clients and 600 reads. It recorded zero errors and a 101.3 ms p95. The short Render CPU and memory sample had no corresponding HTTP latency series. These observations cannot establish peak traffic capacity. No load test was run against the demo.

## Pre-Launch Legal Review Brief (Questions for Counsel)

1. Review the privacy notice, consent and storage disclosures. Confirm whether India's **DPDP Act, 2023** and notified Rules require appointing a named Grievance Officer + published SLA on `/privacy` for an independent civic-tech prototype.
2. Confirm whether photos uploaded to public issue reports require mandatory automated face/number-plate blurring before publication in your launch jurisdiction.
3. Review `/terms` intermediary/safe-harbour language and takedown appeal steps under applicable Indian IT Rules.
4. Confirm minimum age verification wording (currently self-declared 18+ checkbox on registration).
5. Confirm retention period for `AuditLog` / SHA-256 IP hashes vs anonymised deleted accounts (`DELETE /me`).
