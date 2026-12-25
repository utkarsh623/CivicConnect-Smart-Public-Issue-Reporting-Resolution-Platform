# Isolated staging and monitoring

The Render demo remains separate. These commands need Node 24, installed workspaces and a built shared package. On a fresh checkout run `npm ci` and `npm run build --workspace=@civicconnect/shared`. MongoMemoryServer may download its local MongoDB binary on first use.

## Run locally

Run `npm run staging` and open http://127.0.0.1:4174. Stop with Ctrl+C. The server binds to loopback, generates fresh signing keys and discards its temporary database at shutdown. Use synthetic data only. Browser drafts can survive restarts. Mail and uploads stay in memory. Turnstile, Sentry and background workers are not connected. Map tiles may still load from the public map provider.

For a one-shot check run `npm run staging:build` followed by `npm run staging:check`. GitHub CI supplies a separate Redis container. Locally, without a dedicated Redis server, the test explicitly expects degraded readiness (503) and checks MongoDB status independently. To use a disposable local Redis instance set `STAGING_REDIS_PORT` to its port. Never point this at a tunnel to shared data.

The check loads the web bundle and seeded reports, checks protected Prometheus metrics, disconnects the staging database client, confirms degraded readiness, then reconnects it. It makes no changes to hosted databases.

## Citizen workflow

The smoke run also registers a synthetic citizen through the local HTTP API. It reads the verification link from MemoryMailer, checks the actual loopback origin, verifies the account and retrieves a newly submitted report. It uses fresh single-use test challenges and checks rejection of missing, invalid and reused values. No external verification request or message leaves the staging process. In smoke mode, a test limit of three issue attempts checks the 429 response. A synthetic citizen flags a seeded issue, retries the flag and is denied access to moderation. The seeded administrator then hides and restores the issue. Anonymous requests check both states. The interactive staging server does not use this test verifier.

## Browser and rollback rehearsal

Run `npm run staging:browser` with Chrome installed. This builds a separate staging-browser bundle with [Cloudflare public test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/). The loopback API verifies the test responses with Cloudflare. Never deploy the test bundle or use test keys for real users. Only synthetic accounts are registered. A fresh browser context at 1366 and 375 CSS pixels checks the verification link in another tab, the original verified badge, denied GPS access, city selection, offline submission, reconnect, queued submission, tracking link, reload and timeline width. After the service worker takes control, the test opens the cached report page in a second offline tab and checks the offline notice. The original tab reconnects and submits its queued report. Signing out in one tab must redirect the second tab from the protected account screen to sign-in. Cross-tab updates require browser storage. A separate disposable Chrome profile loads the app online, exits and reopens offline to verify the cached report shell. This does not verify signed-in state across restarts. Physical phones and production challenges remain separate checks.

Run `npx playwright-core install webkit` once and `npm run staging:webkit` for a mobile WebKit test. The test uses loopback HTTP, a touch viewport, a seeded account and a synthetic PNG. It checks a Socket.IO notification, photo compression and preview, draft recovery, removal, Hindi, dark mode and menu width. It blocks external requests and service workers. Real Android and iPhone tests still need to cover camera capture, installation, GPS, background resume and offline storage on actual devices.

The staging-rehearsal workflow runs on the QA branches listed in its push filter, including codex/pilot-validation, and supports manual dispatch. It uses a temporary runner, local Redis and disposable MongoDB without deployment credentials. The load smoke test uses a separate loopback server and 500 synthetic issues. Its results cannot predict Render capacity. The last step switches that runner to reviewed revision 62ea3fc, reinstalls dependencies and repeats baseline smoke tests even if the candidate failed. It never rolls back Render, migrations or live user data. Review both candidate and baseline job logs.

Run `node --test scripts/monitor-demo.test.mjs` to simulate downtime, deliver a sanitized alert to a temporary HTTP receiver on loopback, and check recovery without a duplicate alert. The actual monitor writes a GitHub Actions error annotation on persistent failure. External delivery is disabled.

### Device evidence still needed

WebKit uses a simulated GPS denial, a city preset, a second tab and a reload to check draft persistence. Chrome counts issue creation requests to check that a queued report sends nothing offline and submits once after reconnect. Neither emulates native camera permissions or a phone OS terminating the app.

Use a disposable fixture and synthetic data. Run the following on both Android Chrome and iPhone Safari, recording commit, OS, browser version, result and failure step. Use only an approved isolated test origin. Keep public sharing, live submissions and email disabled.

1. Install from the browser, reopen from the home screen and confirm that the report page fits the viewport.
2. Capture an image of a blank surface. Cancel a second selection. Deny GPS and select a city manually.
3. Add a title, switch apps and return. Check that the draft and photo survived. Remove the photo and check again after reload.
4. Go offline, queue one synthetic report and close the app. Reopen offline and check the cached page. Reconnect, sign in if needed and sync once. Check for one receipt and an empty queue after reload.

## Restore drill

`npm run backup:check` creates a temporary BSON file from synthetic collections, verifies its SHA-256, starts a second empty MongoDB, rebuilds indexes from application models, and compares the restored records and index definitions byte for byte. The temporary archive is removed after the run. The drill checks 17 collections including empty collections and their indexes. It restores synthetic reports, comments, votes and history, then verifies that a restored citizen vote contributes to the Still open count. It does not back up Atlas, Redis or R2. The separate Windows backup job has passed an isolated restore of an encrypted Atlas export. It depends on a signed-in PC with network access and an allowed IP.

## Demo health

[Demo health](https://github.com/utkarsh623/civic-connect/actions/workflows/demo-monitor.yml) runs every six hours and can be started manually. Run `npm run monitor:demo` for one read-only check. The probe verifies MongoDB and Redis readiness, the report page, its JavaScript bundle, the service worker, manifest, a public issue listing limited to one entry and rejection of unauthenticated metrics access. On HTTP 429 the probe waits at least 90 seconds and honors longer Retry-After values. If the requested pause exceeds five minutes, it reports a deferred retry and stops. For other failures it retries once after 60 seconds for readiness network failures, invalid responses, server errors or unavailable dependencies, and after 15 seconds otherwise. Each attempt has a two-minute request budget. Two failures produce one alert with the check names and safe failure categories when available. Response bodies, generated asset names and raw exception text stay out of the alert. Cold starts can add delay and use free compute hours.

Failed checks appear in Actions. Check Render events and the [runbook](RUNBOOK.md) before intervening. No email, chat integration or automatic restart is configured by this workflow. GitHub account notification preferences are unchanged. Short outages between checks can go unnoticed.
