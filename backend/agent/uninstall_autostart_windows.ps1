$ErrorActionPreference = "Stop"
$taskName = "AdminViewDesktopAgent"
$launcherPath = Join-Path $PSScriptRoot "agent_autostart_launcher.vbs"

if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Host "Removed autostart task: $taskName"
} else {
  Write-Host "Autostart task not found: $taskName"
}

if (Test-Path $launcherPath) {
  Remove-Item -LiteralPath $launcherPath -Force
  Write-Host "Removed launcher: $launcherPath"
}
