# WA Bot - Cloudflare Tunnel setup (Windows VPS)
# Exposes http://localhost:3000 as https://<your-domain> with auto HTTPS.
# PREREQUISITE: your domain must be added to Cloudflare (free) and nameservers
# changed at your registrar. Wait until Cloudflare shows the zone as "Active".
# Run in PowerShell as Administrator.
$ErrorActionPreference = 'Stop'

$cloudflared = 'C:\cloudflared\cloudflared.exe'
$tunnelName  = 'wa-bot'

# ---------- 1. Install cloudflared ----------
if (-not (Test-Path $cloudflared)) {
    Write-Host '>> Installing cloudflared...'
    New-Item -ItemType Directory -Force C:\cloudflared | Out-Null
    Invoke-WebRequest 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' `
        -OutFile $cloudflared
} else {
    Write-Host '>> cloudflared already installed'
}

# ---------- 2. Login (opens browser on the VPS - pick your domain) ----------
if (-not (Test-Path "$env:USERPROFILE\.cloudflared\cert.pem")) {
    Write-Host '>> Cloudflare login - a browser window will open on THIS VPS.'
    Write-Host '   Log in and SELECT YOUR DOMAIN, then come back here.'
    & $cloudflared tunnel login
    if (-not (Test-Path "$env:USERPROFILE\.cloudflared\cert.pem")) {
        Write-Host 'ERROR: login failed - cert.pem not found' -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host '>> Already logged in to Cloudflare'
}

# ---------- 3. Create tunnel ----------
$existing = Get-ChildItem "$env:USERPROFILE\.cloudflared\config.yml" -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host '>> Tunnel config already exists - skipping creation.'
    Write-Host '   To recreate, delete C:\Users\Administrator\.cloudflared first.'
    exit 0
}

Write-Host ">> Creating tunnel '$tunnelName'..."
& $cloudflared tunnel create $tunnelName | Out-Null

$json = Get-ChildItem "$env:USERPROFILE\.cloudflared\*.json" |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $json) { Write-Host 'ERROR: tunnel credentials json not found' -ForegroundColor Red; exit 1 }
$tunnelId = $json.BaseName
Write-Host "   Tunnel ID: $tunnelId"

# ---------- 4. Domain + config ----------
$domain = Read-Host 'Domain for the bot (e.g. bot.example.com)'
if (-not $domain) { Write-Host 'ERROR: domain required' -ForegroundColor Red; exit 1 }

@"
tunnel: $tunnelId
credentials-file: $($json.FullName)
ingress:
  - hostname: $domain
    service: http://localhost:3000
  - service: http_status:404
"@ | Out-File "$env:USERPROFILE\.cloudflared\config.yml" -Encoding ascii

# ---------- 5. DNS route ----------
Write-Host ">> Creating DNS route $domain ..."
& $cloudflared tunnel route dns $tunnelName $domain

# ---------- 6. Run under PM2 ----------
Write-Host '>> Starting tunnel under PM2...'
cmd /c "pm2 delete cf-tunnel 2>nul" | Out-Null
pm2 start $cloudflared --name cf-tunnel -- tunnel run $tunnelName
pm2 save

Write-Host ''
Write-Host "=== Done! ===" -ForegroundColor Green
Write-Host "Dashboard + API live at: https://$domain"
Write-Host "Logs: pm2 logs cf-tunnel"
