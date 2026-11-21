# scripts/install-service.ps1: Registers Project Cockpit as a background scheduled task on Windows.

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$CockpitDir = Split-Path -Parent $ScriptDir
$NodePath = (Get-Command node -ErrorAction SilentlyContinue).Source

if (-not $NodePath) {
    $NodePath = "C:\Program Files\nodejs\node.exe"
}

$TaskName = "CockpitAgent"
$ServerScript = Join-Path $CockpitDir "server.mjs"

Write-Host "=== Installing Project Cockpit Agent on Windows ==="
Write-Host "Cockpit Dir: $CockpitDir"
Write-Host "Node Path:   $NodePath"

# Unregister existing task if present
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

# Create scheduled task action and trigger
$Action = New-ScheduledTaskAction -Execute $NodePath -Argument "$ServerScript --agent" -WorkingDirectory $CockpitDir
$Trigger = New-ScheduledTaskTrigger -AtLogon
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Project Cockpit Machine Agent"

Write-Host "✔ Project Cockpit Agent registered to start at logon!"
