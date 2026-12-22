# CivicConnect Operations Runbook

> Status: **Phase 10 — Deployment & Observability Active**

## 1. Local & CI Verification

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npx tsx apps/api/src/scripts/loadSmoke.ts
npx tsx apps/api/src/scripts/backupDrill.ts
docker compose up --build
```

## 2. Deployment Procedure (Render Blueprint + GitHub Actions)

1. Provision MongoDB Atlas (M0/M10), managed Redis (TLS `rediss://`), Cloudflare R2 bucket, Resend SMTP, and Sentry projects for **staging** and **production**.
2. Import [`render.yaml`](../render.yaml) into Render (Option A managed hosting) and populate every `sync: false` secret in Render Environment Groups.
3. Configure GitHub Environment secrets:
   - `staging`: `RENDER_STAGING_DEPLOY_HOOK_URL`, `STAGING_API_URL`
   - `production`: `RENDER_PROD_DEPLOY_HOOK_URL`, `PROD_API_URL` (require manual approval reviewer on the `production` GitHub Environment).
4. Pushing to `main` triggers `.github/workflows/deploy.yml` → Docker image build check → staging deploy → `/ready` smoke test.
5. Promote to production via **Actions → Deploy → Run workflow (`target_env: production`)**.

## 3. Rollback

1. If `/ready` smoke check fails or `CivicConnectHigh5xxRate` fires (>2% 5xx for 5 min):
   - In **Render Dashboard → Service → Events**, click **Rollback** on the previous green deploy.
   - Verify `curl -fsS https://<api-host>/ready` returns `{"ok":true,...,"mongo":"up","redis":"up"}`.
   - Record incident timeline and root cause before re-promoting.

## 4. Backup & Restore Drill (Measured RTO / RPO)

- **Target RPO:** ≤ 24 h (scheduled daily Atlas snapshot / `mongodump --uri="$MONGO_URI" --archive=backup.gz --gzip` to a separate restricted bucket).
- **Restore command:** `mongorestore --uri="$TARGET_MONGO_URI" --archive=backup.gz --gzip --drop`.
- **Automated parity drill:** Run `npx tsx apps/api/src/scripts/backupDrill.ts` monthly to verify logical export/restore parity and measure RTO (Phase 10 baseline output recorded in Phase 10 report).
- **Note:** Atlas production continuous backups + point-in-time restore drill must be repeated on staging once live credentials are provisioned.

## 5. Secret Rotation & Revoking All Sessions

- **Rotate `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`:** Update secrets in Render, trigger redeploy. All existing access/refresh cookies invalidate immediately; users re-authenticate cleanly.
- **Revoke all sessions manually:** Run `db.refreshtokens.updateMany({ revokedAt: null }, { $set: { revokedAt: new Date() } })` against Atlas (or rotate `JWT_REFRESH_SECRET`).
- **Rotate `METRICS_AUTH_TOKEN`, `CSRF_SECRET`, `S3_*`, `SMTP_*`:** Update Render env group + Prometheus scrape bearer token in sync, then redeploy.

## 6. Abuse Wave Response

1. Confirm `CAPTCHA_PROVIDER=turnstile`, `CAPTCHA_SECRET_KEY` (API), and `VITE_TURNSTILE_SITE_KEY` (Web) are active on staging/prod.
2. Inspect `GET /api/v1/moderation/queue?status=PENDING` (as `MODERATOR`/`SUPER_ADMIN`).
3. Hide spam reports (`HIDE_CONTENT`) and suspend offending accounts (`SUSPEND_USER`, which revokes all active refresh sessions automatically).
4. Monitor `civicconnect_upload_failures_total` and `429 RATE_LIMITED` logs for repeat IP/user bursts; tighten limits in `rateLimit.middleware.ts` if needed.

## 7. DPDP Data-Deletion Request Workflow

- Self-service: direct the user to **Account & Sessions → Delete my account** (`DELETE /api/v1/me`), which anonymizes account PII and revokes all refresh sessions.
- Manual grievance ticket: verify requester email ownership, execute `DELETE /api/v1/me` equivalent or anonymization script, log completion in the grievance register within DPDP statutory timelines (confirm exact days with legal counsel before launch).

## 8. Incident Checklist

1. Acknowledge alert (`CivicConnectApiDown`, `CivicConnectHigh5xxRate`, `CivicConnectHighP95Latency`, `CivicConnectEventLoopLagHigh`, or `CivicConnectUploadFailureSpike`).
2. Check `/ready`, Render logs, Sentry release errors, and Grafana dashboard (`infra/grafana/provisioning/dashboards/civicconnect-api.json`).
3. Mitigate first (rollback / scale / enable Turnstile / suspend abuser), then diagnose.
4. Post brief blameless note covering timeline, root cause, impact, and follow-up test/guardrail.
