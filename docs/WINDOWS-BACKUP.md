# Windows Atlas backup

This job is independent of Render and Atlas snapshots. The signed-in Windows user needs Node 24, network access to the existing cluster and a working Atlas connection. Keep the PC online. Windows Task Scheduler runs at 08:00 local time, catches up missed starts when available and retries failures three times at 30-minute intervals. It does not send mail. Check the **Last Run Result** of **CivicConnect Daily Encrypted Backup** and the timestamp in `%LOCALAPPDATA%\CivicConnectBackup\status.txt`. A stale file or nonzero result needs investigation.

## Read-only health check

Run `powershell.exe -NoProfile -File scripts/check-backup.ps1` from the checkout after the task finishes. The command checks Task Scheduler, the status timestamp and the latest archive's name, size and modification time. It fails if either timestamp is over 30 hours old or the next run is missing. Archive dates use UTC. An early morning backup in India can have the previous calendar date.

The check also lists missing dates and files too short to contain a complete encrypted archive for the seven UTC days ending on the latest verified archive date. An incomplete first week produces a warning. Add `-RequireFullWeek` to fail on any gap. A 7/7 count describes filenames and file sizes only. Verify recovery separately.

Use `-SelfTest` to check failure detection with synthetic metadata. Neither check reads credentials, decrypts data, changes scheduled tasks or contacts Atlas. A passing status cannot establish recoverability. Use the separate restore test below to check archive contents.

## Local installation

Use Windows PowerShell from the project root. Install the project dependencies for restore tests. Extract the [Windows x64 Database Tools archive](https://fastdl.mongodb.org/tools/db/mongodb-database-tools-windows-x86_64-100.20.1.zip) under `%LOCALAPPDATA%\CivicConnectBackup` with its versioned directory intact. Verify SHA256 `5a1a8aa2c87ca0685ffdcad403601b110d495d44afe579473b8f75ec46621c80` before extraction.

1. Run `.\scripts\run-backup.ps1 -Drill` to test with two disposable databases and synthetic data.
2. Run `.\scripts\install-backup.ps1` once. The scheduled task uses a local copy of the exporter and wrapper. Git changes do not automatically update this copy.
3. Run `.\scripts\setup-backup.ps1` and paste the full Atlas MONGO_URI value into the masked local dialog. Prefer a dedicated read-only user. Do not paste the value into shell history, chat, logs or Git. The script does not grant access. The exporter uses the application database in the URI (default test), TLS and admin authentication.
4. Run `& "$env:LOCALAPPDATA\CivicConnectBackup\run-backup.ps1"` and check for a verified archive. Run `.\scripts\run-backup.ps1 -RestoreTest` from the checkout to verify the latest real archive.

## Recovery limits

### When a scheduled run fails

Run `powershell.exe -NoProfile -File scripts/run-backup.ps1 -SelfTest` to check retry handling with synthetic responses. The wrapper waits 60 seconds and retries once on a connectivity failure. Other failures return immediately to Task Scheduler. The installed copy must be updated separately when the wrapper changes.

- **connectivity** — Check the current network, DNS and the Atlas project IP access list. Changing the network or VPN may change the outbound IP. A retry cannot grant access. Obtain approval for an exact address and expiration before changing the list.
- **authentication** — Check the backup account with the owner. Keep the URI out of logs and chat.
- **tool** or **local** — Check Database Tools, Node, local storage, the Windows profile and file access. Preserve the original archive key and all earlier archives.

After correcting the cause, run the existing scheduled task and wait for it to finish. Check its exit code and archive date, then run the isolated restore test. A manual invocation of the wrapper alone does not update Task Scheduler's last result.

### Archive coverage

The exporter streams a gzipped mongodump archive through AES-256-GCM, checks authentication and promotes the completed file. It keeps one archive per UTC date and expires dates before the last seven calendar days after success. Failures preserve older backups. Interrupted jobs can leave encrypted partial files. A live logical dump can span concurrent writes. It excludes Redis, R2 photos, other databases and Atlas account configuration.

Windows DPAPI protects the local URI and archive key separately. Keep the Windows profile, key file and archives safe. A lost machine or Windows profile can make every local backup unrecoverable. The Windows job creates no off-device copy. The [independent Render backup](CLOUD-BACKUP.md) uses a different key. Check its last verified date separately.

The restore test authenticates the archive before starting an authenticated disposable MongoDB bound to loopback with TTL expiry disabled. It restores into civic_restore, checks tool counts, required collections and index enumeration, then stops the server and removes its temporary data. Allow local disk space for the temporary uncompressed database and RAM for the compressed archive. This test never connects to Atlas or runs app workers. It cannot restore production in place.
