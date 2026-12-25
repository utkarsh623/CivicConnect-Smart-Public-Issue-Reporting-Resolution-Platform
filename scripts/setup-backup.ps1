$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
$folder = Join-Path $env:LOCALAPPDATA 'CivicConnectBackup'
[IO.Directory]::CreateDirectory($folder) | Out-Null
$form = New-Object Windows.Forms.Form
$form.Text = 'CivicConnect - encrypted local backup'
$form.Width = 530
$form.Height = 210
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$label = New-Object Windows.Forms.Label
$label.SetBounds(15,12,485,62)
$label.Text = "Paste the full Render MONGO_URI for CivicConnect here. It will be stored on this PC using Windows current-user encryption. Do not paste it into chat."
$field = New-Object Windows.Forms.TextBox
$field.SetBounds(15,80,480,25)
$field.UseSystemPasswordChar = $true
$save = New-Object Windows.Forms.Button
$save.SetBounds(315,120,180,30)
$save.Text = 'Save on this PC'
$save.DialogResult = 'OK'
$form.Controls.AddRange(@($label,$field,$save))
$form.AcceptButton = $save
try {
    if ($form.ShowDialog() -ne 'OK') { exit 1 }
    $uri = $field.Text.Trim()
    if ($uri -cnotmatch '^mongodb\+srv://[^@\s]+:[^@\s]+@civicconnect\.qq2e90g\.mongodb\.net/[^\s]*$' -or $uri.Contains('<')) {
        [Windows.Forms.MessageBox]::Show('Invalid CivicConnect URI. Nothing saved.') | Out-Null
        exit 1
    }
    $protected = ConvertTo-SecureString $uri -AsPlainText -Force | ConvertFrom-SecureString
    [IO.File]::WriteAllText((Join-Path $folder 'atlas.dpapi'),$protected)
} finally { $form.Dispose() }
