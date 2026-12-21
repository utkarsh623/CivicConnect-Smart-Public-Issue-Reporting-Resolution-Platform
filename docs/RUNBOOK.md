# CivicConnect Operations Runbook

> Status: **Phase 0 skeleton** — expanded with deploy, rollback, backup/restore drills, secret rotation, and incident procedures by Phase 10.

## Local Development Verification

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:coverage
npm run build
docker compose up --build
```

## Incident & Operations Checklist (to populate in Phases 9–10)

- [ ] Deployment & one-step rollback procedure
- [ ] MongoDB backup & verified restore drill (with measured RTO/RPO)
- [ ] JWT / CSRF / S3 / SMTP secret rotation and all-session revocation
- [ ] Abuse/spam spike response & moderation escalation
- [ ] DPDP data-deletion request workflow
