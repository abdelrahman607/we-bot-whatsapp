# Quick-Tunnel.ps1 - free HTTPS URL via Cloudflare quick tunnel (no domain needed)
# Gives a https://xxx.trycloudflare.com URL for http://localhost:3000
# Runs as a Windows Scheduled Task (auto-start on boot + auto-restart).
# NOTE: URL changes every time the tunnel restarts.
# Run in PowerShell as Administrator.
$ErrorActionPreference = 'Continue'

$cloudflared = 'C:\cloudflared\cloudflared.exe'
$taskName    = 'WAQuickTunnel'

# ---------- 1. Install cloudflared ----------
if (-not (Test-Path $cloudflared)) {
    Write-Host '>> Installing cloudflared...'
    New-Item -ItemType Directory -Force C:\cloudflared | Out-Null
    Invoke-WebRequest 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' `
        -OutFile $cloudflared
} else {
    Write-Host '>> cloudflared already installed'
}

# ---------- 2. Wrapper script (cloudflared has no daemon mode for quick tunnels) ----------
$wrapper = 'C:\cloudflared\run-tunnel.cmd'
Set-Content -Path $wrapper -Value "@echo off`r`n`"$cloudflared`" tunnel --url http://localhost:3000 >> C:\cloudflared\tunnel.log 2>&1" -Encoding ascii

# ---------- 3. Scheduled task: run at startup, restart on failure, never time out ----------
$action    = New-ScheduledTaskAction -Execute $wrapper
$trigger   = New-ScheduledTaskTrigger -AtStartup
$settings  = New-ScheduledTaskSettingsSet `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
    -User 'SYSTEM' -RunLevel Highest | Out-Null
Start-ScheduledTask -TaskName $taskName

# ---------- 4. Wait for URL ----------
Write-Host '>> Waiting for tunnel URL (up to 40s)...'
$url = $null
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 2
    if (Test-Path 'C:\cloudflared\tunnel.log') {
        $m = Select-String -Path 'C:\cloudflared\tunnel.log' -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' |
             Select-Object -First 1
        if ($m) { $url = $m.Matches[0].Value; break }
    }
}

Write-Host ''
if ($url) {
    Write-Host '=== YOUR PUBLIC HTTPS URL ===' -ForegroundColor Green
    Write-Host $url -ForegroundColor Cyan
    Write-Host '=============================' -ForegroundColor Green
    Write-Host "Put this in config.js on Hostinger:"
    Write-Host "  window.WA_API_BASE = '$url';"
    Write-Host ''
    Write-Host 'To get URL again later:  findstr trycloudflare C:\cloudflared\tunnel.log'
    Write-Host 'Logs:  C:\cloudflared\tunnel.log'
} else {
    Write-Host 'Could not get URL yet - check C:\cloudflared\tunnel.log' -ForegroundColor Red
}
