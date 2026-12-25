# Daily encrypted backup on the Render pilot

The Windows task remains independent. Test with `node --test scripts/cloud-backup.test.cjs` after installing the local MongoDB tools described in [Windows backup](WINDOWS-BACKUP.md). The tests use temporary authenticated databases and an in-memory object store. They do not need Atlas or Cloudflare credentials.

## Activation and recovery key

1. Verify the existing Render demo has access to Atlas and the private Standard R2 bucket civicconnect-media. Check public access is disabled, the existing bucket credential can list, read, conditionally write and delete objects, and no lifecycle rule affects backups. Do not expose a public bucket or widen Atlas access. Confirm shared account usage fits the free allowances.
2. Prepare a separate, random 32-byte AES key encoded as standard base64 in a password manager. Keep a recovery copy outside Render and R2. Losing the key makes recovery impossible. Keep previous keys through the last archive that needs them.
3. The opt-in preload checks Render's RENDER_EXTERNAL_HOSTNAME for civicconnect-demo-b5yh.onrender.com and RENDER_GIT_BRANCH for main. It rejects pull request previews. It expects CLOUD_BACKUP_ENABLED=true, CLOUD_BACKUP_KEY as a Render secret, MONGO_URI, S3_BUCKET=civicconnect-media, S3_ENDPOINT using the account R2 HTTPS endpoint, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY. Leave S3_PUBLIC_BASE_URL unset. Do not place secrets in Git, command arguments, client variables or logs.
4. The existing render.free.yaml Blueprint installs the pinned tools during a build when enabled and loads the scheduler at startup. Manage the two backup variables directly on the service. Save them together, rebuild and deploy the reviewed commit. Check the exact deployed revision and /ready.

5. Confirm the first verified log entry, check the object in R2, download it privately and test recovery. Repeat the check on a second UTC day before relying on the schedule. To pause exports set CLOUD_BACKUP_ENABLED to false and redeploy. Retain the recovery key.

## Operation and limitations

The preload runs on startup and checks every 30 minutes while awake. Failed attempts retry on the next tick or startup. The existing demo monitor requests the app every six hours. If Render sleeps and no request arrives that day, a backup can be missed. GitHub schedules can be delayed or disabled. Check daily archive freshness independently. No extra paid cron, outbound email or new HTTP route is configured.

Each UTC day uses one conditional write under backups/civicconnect/mongo-v1/atlas-YYYY-MM-DD.ccbak. A compressed logical dump is encrypted locally on the server using AES-256-GCM before upload. The job checks the downloaded bytes against the uploaded digest and authenticates the archive before expiring matching names tagged with the job and date older than seven UTC calendar dates including today. A failed verification blocks rotation. A damaged existing object needs manual review. Objects missing the matching metadata, photos and other prefixes are outside the cleanup scope. The 32 MiB compressed archive limit bounds memory use and fails closed. Check growth and shared [R2 quotas](https://developers.cloudflare.com/r2/pricing/) and [Render usage](https://render.com/docs/free). This is a live logical export, without point-in-time consistency across writes. It excludes R2 photos and Redis.

## Isolated recovery on Windows

Download the selected .ccbak outside the checkout. In PowerShell from the repo root use the following command with the actual local file path. Enter the matching base64 key only in the masked prompt.

    $secret = Read-Host 'Cloud archive key' -AsSecureString
    try {
        (New-Object System.Net.NetworkCredential('', $secret)).Password | node scripts/atlas-restore.cjs cloud "C:\private\atlas-YYYY-MM-DD.ccbak"
    } finally { $secret.Dispose() }

The test validates the archive and restores into a temporary authenticated loopback database with TTL expiry disabled. It checks document counts and enumerates indexes, then removes the temporary database. It never points at production.

## Daily check

Look for Cloud backup verified with the UTC date in Render application logs. A created value of false means a previous copy passed verification. On failure, inspect the reported stage. Check database connectivity for export, object storage for upload and readback, and existing storage access for list or retention. Never expand permissions automatically. If no successful entry exists after a full day, keep the Windows copy and investigate. Readback verifies the encrypted bytes. It does not test a database restore.
