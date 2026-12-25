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

## 4. Backup and restore

The Windows task creates a local encrypted MongoDB archive and retains seven UTC dates. It requires a signed-in PC with network access and an allowed Atlas address. Daily recovery is a target, not a guarantee. No off-device copy, continuous Atlas backup or photo recovery is assumed.

1. Follow [Windows backup health checks](WINDOWS-BACKUP.md#read-only-health-check) to check the last result, next run and latest archive. Investigate missed runs before reporting success.
2. From the checkout, run `powershell.exe -NoProfile -File scripts/run-backup.ps1 -RestoreTest` to test the actual encrypted archive against a temporary loopback database. Record the backup date, elapsed time, collection, document and index counts. Never point the drill at a shared database.
3. Run `npm run backup:check` separately for synthetic parity testing. This does not prove the current archive is recoverable. Obtain approval before any production restore, role change or off-device transfer.

## 5. Signing key rotation

1. Rehearse locally with `npm test -- apps/api/src/modules/auth/auth.rbac.test.ts apps/web/src/lib/apiClient.test.ts`. Confirm previous access, refresh and CSRF tokens fail and a new sign-in succeeds.
2. Before release, verify that the deployed client can recover from a rejected CSRF cookie. Review any explicit PRIVACY_VERSION setting against the policy revision. Check for in-flight uploads and agree on a sign-in interruption with the owner.
3. With approval, provision independent random values for JWT_ACCESS_SECRET, JWT_REFRESH_SECRET and CSRF_SECRET in the secret store. Never paste values into logs or tickets. Production startup rejects duplicated signing secrets and sample placeholders. Keep unrelated credentials separate.
4. After rollout, verify the deployed revision and readiness. Test a new session only with authorization. Key rotation invalidates previously signed tokens on updated servers. It does not delete stored session records or guarantee immediate disconnection of open sockets. Do not reuse compromised keys during rollback.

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
