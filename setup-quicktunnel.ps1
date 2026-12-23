# Quick-Tunnel.ps1 - free HTTPS URL via Cloudflare quick tunnel (no domain needed)
# Gives a https://xxx.trycloudflare.com URL for http://localhost:3000
# NOTE: URL changes every time the tunnel restarts.
# Run in PowerShell as Administrator.
$ErrorActionPreference = 'Continue'

$cloudflared = 'C:\cloudflared\cloudflared.exe'

if (-not (Test-Path $cloudflared)) {
    Write-Host '>> Installing cloudflared...'
    New-Item -ItemType Directory -Force C:\cloudflared | Out-Null
    Invoke-WebRequest 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' `
        -OutFile $cloudflared
} else {
    Write-Host '>> cloudflared already installed'
}

Write-Host '>> Starting quick tunnel under PM2...'
cmd /c "pm2 delete cf-quick 2>nul" | Out-Null
pm2 start $cloudflared --name cf-quick -- tunnel --url http://localhost:3000 --no-autoupdate
pm2 save

Write-Host '>> Waiting for tunnel URL (up to 30s)...'
$url = $null
for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 2
    $logs = pm2 logs cf-quick --lines 60 --nostream 2>$null | Out-String
    if ($logs -match 'https://[a-z0-9-]+\.trycloudflare\.com') {
        $url = $Matches[0]
        break
    }
}

Write-Host ''
if ($url) {
    Write-Host "=== YOUR PUBLIC HTTPS URL ===" -ForegroundColor Green
    Write-Host $url -ForegroundColor Cyan
    Write-Host "=============================" -ForegroundColor Green
    Write-Host "Put this in config.js on Hostinger:"
    Write-Host "  window.WA_API_BASE = '$url';"
    Write-Host ''
    Write-Host 'NOTE: this URL changes if the tunnel/server restarts.'
    Write-Host 'Get it again anytime: pm2 logs cf-quick --lines 60 --nostream | findstr trycloudflare'
} else {
    Write-Host 'Could not get URL - check: pm2 logs cf-quick' -ForegroundColor Red
}
