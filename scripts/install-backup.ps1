$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'CivicConnectBackup'
$task = 'CivicConnect Daily Encrypted Backup'
$node = (Get-Command node.exe).Source
if (!(Test-Path (Join-Path $folder 'mongodb-database-tools-windows-x86_64-100.20.1\bin\mongodump.exe'))) { throw 'Database Tools missing' }
if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) { throw 'Task already exists' }
foreach ($file in 'atlas-backup.cjs','run-backup.ps1') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $folder
}
[IO.File]::WriteAllText((Join-Path $folder 'node.path'),$node)
$exe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$action = New-ScheduledTaskAction -Execute $exe -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "' + (Join-Path $folder 'run-backup.ps1') + '"') -WorkingDirectory $folder
$trigger = New-ScheduledTaskTrigger -Daily -At '08:00'
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 30) -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName $task -Action $action -Principal $principal -Trigger $trigger -Settings $settings | Select-Object TaskName,State
Get-ScheduledTaskInfo -TaskName $task | Select-Object NextRunTime
