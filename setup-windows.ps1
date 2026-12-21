# WA Bot - Windows VPS setup (run in PowerShell as Administrator)
# Usage: powershell -ExecutionPolicy Bypass -File setup-windows.ps1
$ErrorActionPreference = 'Stop'

Write-Host "=== WA Bot - Windows VPS Setup ===" -ForegroundColor Cyan

# ---------- 1. Node.js (latest LTS) ----------
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host ">> Installing Node.js..."
    $v = (Invoke-RestMethod "https://nodejs.org/dist/index.json" |
          Where-Object { $_.lts } | Select-Object -First 1).version
    Write-Host "   Version: $v"
    $msi = "$env:TEMP\node-$v-x64.msi"
    Invoke-WebRequest "https://nodejs.org/dist/$v/node-$v-x64.msi" -OutFile $msi
    Start-Process msiexec -ArgumentList "/i `"$msi`" /qn /norestart" -Wait
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
} else {
    Write-Host ">> Node.js already installed: $(node --version)"
}

# ---------- 2. Git ----------
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host ">> Installing Git..."
    $exe = "$env:TEMP\git.exe"
    Invoke-WebRequest "https://github.com/git-for-windows/git/releases/download/v2.47.1.windows.1/Git-2.47.1-64-bit.exe" -OutFile $exe
    Start-Process $exe -ArgumentList '/VERYSILENT','/NORESTART','/NOCANCEL','/SP-','/CLOSEAPPLICATIONS','/RESTARTAPPLICATIONS','/COMPONENTS="icons,ext\\reg\\shellhere,assoc,assoc_sh"' -Wait
    $env:Path = "$env:Path;C:\Program Files\Git\cmd"
} else {
    Write-Host ">> Git already installed"
}

# ---------- 3. Clone / update code ----------
$APP = 'C:\wa-bot'
if (Test-Path "$APP\.git") {
    Write-Host ">> Updating code..."
    Push-Location $APP; git pull; Pop-Location
} else {
    Write-Host ">> Cloning repo..."
    git clone https://github.com/abdelrahman607/we-bot-whatsapp.git $APP
}

# ---------- 4. Install npm deps ----------
Write-Host ">> Installing npm packages..."
Push-Location $APP
npm install --no-audit --no-fund

# npm v11+ blocks puppeteer's postinstall script — download browsers manually.
# Auto-extraction sometimes fails; fall back to manual Expand-Archive.
Write-Host ">> Downloading Chromium for Puppeteer (this takes a few minutes)..."
$cache = "$env:USERPROFILE\.cache\puppeteer"

function Install-PuppeteerBrowser($name, $exeRel) {
    $dir = "$cache\$name\win64-146.0.7680.31"
    cmd /c "rmdir /s /q `"$dir`" 2>nul" | Out-Null
    npx puppeteer browsers install $name 2>&1 | Select-Object -Last 3
    if (-not (Test-Path "$dir\$exeRel")) {
        Write-Host "   >> auto-extract failed, extracting manually..."
        $zip = Get-ChildItem "$cache\$name\*.zip" | Select-Object -First 1
        if ($zip) {
            $tmp = "$cache\manual-$name"
            Expand-Archive $zip.FullName $tmp -Force
            $inner = Get-ChildItem $tmp -Directory | Select-Object -First 1
            New-Item -ItemType Directory -Force $dir | Out-Null
            Move-Item $inner.FullName "$dir\$($inner.Name)"
            Remove-Item -Recurse -Force $tmp
        }
    }
    if (Test-Path "$dir\$exeRel") { Write-Host "   >> $name OK" -ForegroundColor Green }
    else { Write-Host "   >> $name FAILED" -ForegroundColor Red }
}

Install-PuppeteerBrowser 'chrome' 'chrome-win64\chrome.exe'
Install-PuppeteerBrowser 'chrome-headless-shell' 'chrome-headless-shell-win64\chrome-headless-shell.exe'

# ---------- 5. .env ----------
if (-not (Test-Path .env)) {
    function New-Rand($n) {
        -join ((48..57) + (97..122) | Get-Random -Count $n | ForEach-Object {[char]$_})
    }
    $dash = New-Rand 16
    $api  = New-Rand 24
    @"
PORT=3000
DASHBOARD_PASSWORD=$dash
API_KEY=$api
"@ | Out-File .env -Encoding ascii
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Yellow
    Write-Host " SAVED CREDENTIALS (also in C:\wa-bot\.env):"
    Write-Host " Dashboard password: $dash"
    Write-Host " API key:            $api"
    Write-Host "==============================================" -ForegroundColor Yellow
} else {
    Write-Host ">> .env exists, keeping it"
}

# ---------- 6. PM2 (auto-start on boot + auto-restart) ----------
Write-Host ">> Setting up PM2..."
npm install -g pm2 pm2-windows-startup
cmd /c "pm2 delete wa-bot 2>nul" | Out-Null
pm2 start server.js --name wa-bot
pm2-startup install
pm2 save

Write-Host ""
Write-Host "=== Done! ===" -ForegroundColor Green
Write-Host "Dashboard: http://localhost:3000"
Write-Host "Logs:     pm2 logs wa-bot"
Write-Host ""
Write-Host "NEXT: expose it publicly - see README (Cloudflare Tunnel or port 3000)"
Pop-Location
