$ErrorActionPreference = "Stop"

$python = (Get-Command python -ErrorAction SilentlyContinue)?.Source
if (-not $python) {
  throw "Python not found in PATH."
}

$projectRoot = Resolve-Path "$PSScriptRoot\..\.."
$scriptPath = Join-Path $projectRoot "backend\agent\windows_mvp_agent.py"
$taskName = "AdminViewDesktopAgent"

$action = New-ScheduledTaskAction -Execute $python -Argument "`"$scriptPath`""
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Installed autostart task: $taskName"
