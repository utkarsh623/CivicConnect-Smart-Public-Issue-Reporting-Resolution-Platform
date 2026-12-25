param([switch]$Drill,[switch]$RestoreTest,[switch]$SelfTest)
$ErrorActionPreference = 'Stop'
function Invoke-BackupAttempts([scriptblock]$Export, [scriptblock]$Wait) {
    $reason = & $Export
    if ($reason -eq 'connectivity') {
        & $Wait
        $reason = & $Export
    }
    # Never persist raw tool output, connection strings or server messages.
    if ($reason -cin @('OK','connectivity','authentication','tool')) { return $reason }
    return 'local'
}
if ($SelfTest) {
    $responses = New-Object System.Collections.Queue
    $responses.Enqueue('connectivity')
    $responses.Enqueue('OK')
    $result = Invoke-BackupAttempts { $responses.Dequeue() } {}
    if ($result -ne 'OK' -or $responses.Count) { throw 'Retry did not recover' }
    foreach ($reason in 'authentication','tool','unexpected content') {
        $result = Invoke-BackupAttempts { $reason } { throw 'Unexpected retry' }
        if ($result -notin @('authentication','tool','local')) { throw 'Unexpected status' }
    }
    if ((Invoke-BackupAttempts { 'connectivity' } {}) -ne 'connectivity') { throw 'Failure masked' }
    Write-Output 'Backup retry self-test passed.'
    return
}
$folder = Join-Path $env:LOCALAPPDATA 'CivicConnectBackup'
$keyFile = Join-Path $folder 'archive-key.dpapi'
function Read-ProtectedValue([string]$file) {
    $secure = ConvertTo-SecureString ([IO.File]::ReadAllText($file))
    return (New-Object System.Net.NetworkCredential('', $secure)).Password
}
if ($Drill) { & node (Join-Path $PSScriptRoot 'atlas-restore.cjs') drill; exit $LASTEXITCODE }
if (!(Test-Path $keyFile)) {
    if ($RestoreTest -or (Get-ChildItem $folder -Filter '*.ccbak')) { throw 'Missing backup key' }
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $encrypted = ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | ConvertFrom-SecureString
    $stream = [IO.File]::Open($keyFile,'CreateNew','Write')
    try { $buffer = [Text.Encoding]::ASCII.GetBytes($encrypted); $stream.Write($buffer,0,$buffer.Length) } finally { $stream.Dispose() }
}
$config = @{secret = Read-ProtectedValue $keyFile}
if ($RestoreTest) {
    $config | ConvertTo-Json -Compress | & node (Join-Path $PSScriptRoot 'atlas-restore.cjs') verify
    exit $LASTEXITCODE
}
$OutputEncoding = New-Object Text.UTF8Encoding($false)
$result = 'local'
try {
    $nodeExe = [IO.File]::ReadAllText((Join-Path $folder 'node.path'))
    $config.uri = Read-ProtectedValue (Join-Path $folder 'atlas.dpapi')
    $exporter = Join-Path $PSScriptRoot 'atlas-backup.cjs'
    $result = Invoke-BackupAttempts {
        # Windows PowerShell treats redirected native stderr as ErrorRecord objects.
        $ErrorActionPreference = 'Continue'
        $output = @($config | ConvertTo-Json -Compress | & $nodeExe $exporter 2>&1)
        if ($LASTEXITCODE -eq 0 -and "$($output[-1])" -match '^Verified encrypted archive atlas-\d{4}-\d{2}-\d{2}\.ccbak \d+ bytes$') {
            return 'OK'
        }
        if ($LASTEXITCODE -ne 0 -and "$($output[-1])" -cin @('connectivity','authentication','tool')) {
            return "$($output[-1])"
        }
        return 'local'
    } { Start-Sleep -Seconds 60 }
    if ($result -ne 'OK') { throw "Backup failed ($result)" }
    Write-Output 'Verified encrypted archive.'
} finally {
    $status = if ($result -eq 'OK') { 'OK' } else { "FAILED $result" }
    [IO.File]::WriteAllText((Join-Path $folder 'status.txt'),"$(Get-Date -Format o) $status")
}
