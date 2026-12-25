param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'

function Test-BackupHealth($State, $Result, $Next, $Status, $Archive, $Now) {
    if ($State -ne 'Ready') { throw 'Backup task is not ready. If running, check again after completion.' }
    if ($Status -match '^\S+ FAILED (connectivity|authentication|tool|local)$') {
        throw "Backup failed ($($Matches[1])). See docs/WINDOWS-BACKUP.md."
    }
    if ($Result -ne 0) { throw 'Last scheduled backup did not succeed.' }
    if (!$Next -or $Next -le $Now.LocalDateTime -or $Next -gt $Now.LocalDateTime.AddHours(26)) {
        throw 'No upcoming daily backup found.'
    }
    if ($Status -notmatch '^(\S+) OK$') { throw 'Backup status missing or failed.' }
    $success = [DateTimeOffset]::ParseExact($Matches[1], 'o', [Globalization.CultureInfo]::InvariantCulture)
    if ($success -gt $Now -or $success -lt $Now.AddHours(-30)) { throw 'Backup status is stale or in the future.' }
    if (!$Archive -or $Archive.Length -le 36) { throw 'Missing or truncated archive.' }
    $written = $Archive.LastWriteTimeUtc
    if ($written -gt $Now.UtcDateTime -or $written -lt $Now.UtcDateTime.AddHours(-30)) {
        throw 'Archive is stale or in the future.'
    }
    # A second successful run can reuse the same UTC day's verified archive.
    $expected = 'atlas-' + $success.UtcDateTime.ToString('yyyy-MM-dd') + '.ccbak'
    if ($Archive.Name -ne $expected) { throw 'Latest archive does not match the successful run date.' }
}

if ($SelfTest) {
    $now = [DateTimeOffset]::Parse('2026-12-25T04:43:29+05:30')
    $valid = @{
        State='Ready'; Result=0; Next=$now.LocalDateTime.AddHours(3); Status=$now.ToString('o') + ' OK'
        Archive=@{Name='atlas-2026-12-24.ccbak'; Length=200; LastWriteTimeUtc=$now.UtcDateTime.AddMinutes(-1)}
        Now=$now
    }
    Test-BackupHealth @valid
    foreach ($failure in @(
        @{State='Disabled'}, @{Result=1}, @{Next=$null}, @{Status='FAILED'},
        @{Status=$now.AddDays(-2).ToString('o') + ' OK'}, @{Archive=$null},
        @{Archive=@{Length=36}}, @{Archive=@{Length=200; LastWriteTimeUtc=$now.UtcDateTime.AddDays(-2)}},
        @{Archive=@{Length=200; LastWriteTimeUtc=$now.UtcDateTime; Name='atlas-2026-12-25.ccbak'}}
    )) {
        $sample = $valid.Clone()
        foreach ($key in $failure.Keys) { $sample[$key]=$failure[$key] }
        try { Test-BackupHealth @sample } catch { continue }
        throw 'Expected backup health failure was missed.'
    }
    Write-Output 'Backup health self-test passed.'
    return
}

$task = Get-ScheduledTask -TaskName 'CivicConnect Daily Encrypted Backup' -TaskPath '\'
$info = $task | Get-ScheduledTaskInfo
$folder = Join-Path $env:LOCALAPPDATA 'CivicConnectBackup'
$status = [IO.File]::ReadAllText((Join-Path $folder 'status.txt')).Trim()
$latest = Get-ChildItem -LiteralPath $folder -File |
    Where-Object { $_.Name -match '^atlas-\d{4}-\d{2}-\d{2}\.ccbak$' } |
    Sort-Object Name -Descending | Select-Object -First 1
Test-BackupHealth $task.State $info.LastTaskResult $info.NextRunTime $status $latest ([DateTimeOffset]::Now)
Write-Output "Backup metadata OK. Latest $($latest.Name). Next run $($info.NextRunTime.ToString('s'))."
