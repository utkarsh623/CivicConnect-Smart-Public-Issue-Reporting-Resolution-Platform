# Isolated staging and monitoring

The Render demo remains separate. These commands need Node 24, installed workspaces and a built shared package. On a fresh checkout run `npm ci` and `npm run build --workspace=@civicconnect/shared`. MongoMemoryServer may download its local MongoDB binary on first use.

## Run locally

Run `npm run staging` and open http://127.0.0.1:4174. Stop with Ctrl+C. The server binds to loopback, generates fresh signing keys and discards its temporary database at shutdown. Use synthetic data only. Browser drafts can survive restarts. Mail and uploads stay in memory. Turnstile, Sentry and background workers are not connected. Map tiles may still load from the public map provider.

For a one-shot check run `npm run staging:build` followed by `npm run staging:check`. GitHub CI supplies a separate Redis container. Locally, without a dedicated Redis server, the test explicitly expects degraded readiness (503) and checks MongoDB status independently. To use a disposable local Redis instance set `STAGING_REDIS_PORT` to its port. Never point this at a tunnel to shared data.

The check loads the web bundle and seeded reports, checks protected Prometheus metrics, disconnects the staging database client, confirms degraded readiness, then reconnects it. It makes no changes to hosted databases.

## Citizen workflow

The smoke run also registers a synthetic citizen through the local HTTP API. It reads the verification link from MemoryMailer, checks the actual loopback origin, verifies the account and retrieves a newly submitted report. It uses fresh single-use test challenges and checks rejection of missing, invalid and reused values. No external verification request or message leaves the staging process. The interactive staging server does not use this test verifier.

The simulated checks do not establish browser behavior with a live Turnstile widget. Rehearse offline submission and reconnect with a separate staging widget before public release.

## Restore drill

`npm run backup:check` creates a temporary BSON file from populated synthetic collections, verifies its SHA-256, starts a second empty MongoDB, rebuilds indexes from application models, and compares the restored records and index definitions byte for byte. The temporary archive is removed after the run. The drill covers users, authorities, departments, geographic units and issues. It does not back up Atlas, Redis or R2. The separate Windows backup job has passed an isolated restore of an encrypted Atlas export. It depends on a signed-in PC with network access and an allowed IP.

## Demo health

[Demo health](https://github.com/utkarsh623/civic-connect/actions/workflows/demo-monitor.yml) runs every six hours and can be started manually. Run `npm run monitor:demo` for one read-only check. The probe verifies MongoDB and Redis readiness, the report page, its JavaScript bundle and rejection of unauthenticated metrics access. It retries once after 15 seconds. Cold starts can add delay and use free compute hours.

Failed checks appear in Actions. Check Render events and the [runbook](RUNBOOK.md) before intervening. No email, chat integration or automatic restart is configured by this workflow. GitHub account notification preferences are unchanged. Short outages between checks can go unnoticed.
