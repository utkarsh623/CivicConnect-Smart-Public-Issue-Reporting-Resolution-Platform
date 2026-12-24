param([switch]$Drill,[switch]$RestoreTest)
$ErrorActionPreference = 'Stop'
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
$nodeExe = [IO.File]::ReadAllText((Join-Path $folder 'node.path'))
$OutputEncoding = New-Object Text.UTF8Encoding($false)
try {
    $config.uri = Read-ProtectedValue (Join-Path $folder 'atlas.dpapi')
    $config | ConvertTo-Json -Compress | & $nodeExe (Join-Path $PSScriptRoot 'atlas-backup.cjs')
    if ($LASTEXITCODE -ne 0) { throw 'Backup failed' }
    $result = 'OK'
} finally {
    if (!$result) { $result = 'FAILED' }
    [IO.File]::WriteAllText((Join-Path $folder 'status.txt'),"$(Get-Date -Format o) $result")
}
