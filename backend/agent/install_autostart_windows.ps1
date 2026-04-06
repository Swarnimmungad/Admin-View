$ErrorActionPreference = "Stop"

$pythonCommand = Get-Command python -ErrorAction SilentlyContinue
if (-not $pythonCommand) {
  throw "Python not found in PATH. Install Python and ensure it is on the system PATH."
}
$python = $pythonCommand.Source

$projectRoot = Resolve-Path "$PSScriptRoot\..\.."
$agentDir    = Join-Path $projectRoot "backend\agent"
$scriptPath  = Join-Path $agentDir "windows_mvp_agent.py"
$taskName    = "AdminViewDesktopAgent"

if (-not (Test-Path $scriptPath)) {
  throw "Agent script not found: $scriptPath"
}

# Action: run the agent with the agent directory as the working directory so
# that relative paths (telemetry_spool.jsonl, .env, etc.) resolve correctly.
$action = New-ScheduledTaskAction `
  -Execute        $python `
  -Argument       "`"$scriptPath`"" `
  -WorkingDirectory $agentDir

# Trigger at every user logon.  The agent's restore_lock_if_needed() call at
# startup will re-display the lock overlay if the PC was shut down while still
# locked (lock_state.json present in C:\ProgramData\AdminView\).
$trigger = New-ScheduledTaskTrigger -AtLogOn

# Settings:
#   - No execution time limit (agent runs indefinitely as a background process).
#   - Allow start on battery / do not stop on battery (laptop support).
#   - Restart up to 3 times with a 1-minute delay if the process exits unexpectedly,
#     ensuring the lock overlay comes back even after a crash.
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit        ([System.TimeSpan]::Zero) `
  -RestartCount              3 `
  -RestartInterval           (New-TimeSpan -Minutes 1)

# Principal: run as the current (interactive) user with the highest available
# privilege level so the overlay can render on top of all other windows and
# the Win32 hardening calls (SetWindowPos HWND_TOPMOST, etc.) succeed.
$principal = New-ScheduledTaskPrincipal `
  -UserId    ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) `
  -RunLevel  Highest `
  -LogonType Interactive

Register-ScheduledTask `
  -TaskName  $taskName `
  -Action    $action `
  -Trigger   $trigger `
  -Settings  $settings `
  -Principal $principal `
  -Force | Out-Null

Write-Host ""
Write-Host "AdminView autostart task installed: $taskName"
Write-Host "  Agent script : $scriptPath"
Write-Host "  Working dir  : $agentDir"
Write-Host "  Trigger      : At logon (current user, RunLevel Highest)"
Write-Host "  Restart      : up to 3 x after 1-minute delay on unexpected exit"
Write-Host ""
Write-Host "Shutdown-while-locked recovery: if the PC is shut down while the lock"
Write-Host "overlay is active, lock_state.json is preserved in C:\ProgramData\AdminView\"
Write-Host "and the agent will restore the lock screen automatically on the next logon."
