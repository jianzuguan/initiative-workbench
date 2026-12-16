# Keeps the WSL2 distro that runs Initiative Workbench up while you are logged in to Windows.
# Run once in PowerShell (no admin needed):  .\install-wsl-login-task.ps1 -Distro Ubuntu
# WSL stops a distro soon after its last Windows-side process exits, which would stop the server's
# systemd service too. This task starts a hidden `sleep infinity` in the distro at each logon.
param(
  [Parameter(Mandatory = $true)][string]$Distro,
  [string]$TaskName = 'Initiative Workbench (WSL keep-alive)'
)
$ErrorActionPreference = 'Stop'

$installed = (wsl.exe --list --quiet) -replace "`0", '' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
if ($installed -notcontains $Distro) {
  throw "No WSL distro named '$Distro'. Installed: $($installed -join ', ')"
}

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -Command `"wsl.exe -d '$Distro' --exec sleep infinity`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host "Installed '$TaskName'. It starts at each logon and is running now."
Write-Host "Remove:  Unregister-ScheduledTask -TaskName '$TaskName' -Confirm:`$false"
