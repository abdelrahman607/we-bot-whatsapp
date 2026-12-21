# Fix-Chrome.ps1 - installs official Google Chrome and points Puppeteer to it.
# Bypasses the flaky puppeteer browser downloader entirely.
# Run: powershell -ExecutionPolicy Bypass -File fix-chrome.ps1
$ErrorActionPreference = 'Continue'
Set-Location C:\wa-bot

$freeGB = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
Write-Host ">> C: free space: $freeGB GB"
if ($freeGB -lt 2) { Write-Host "   WARNING: low disk space" -ForegroundColor Yellow }

$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'

if (-not (Test-Path $chrome)) {
    Write-Host '>> Downloading Chrome Enterprise MSI (~100MB)...'
    $msi = "$env:TEMP\chrome-enterprise.msi"
    try {
        Invoke-WebRequest 'https://dl.google.com/chrome/install/GoogleChromeStandaloneEnterprise64.msi' -OutFile $msi
    } catch {
        Write-Host "   download failed: $_" -ForegroundColor Red
        exit 1
    }
    Write-Host '>> Installing Chrome silently (1-2 min)...'
    Start-Process msiexec -ArgumentList "/i `"$msi`" /qn /norestart" -Wait
} else {
    Write-Host '>> Chrome already installed'
}

if (Test-Path $chrome) {
    Write-Host ">> Chrome OK: $chrome" -ForegroundColor Green

    # Point puppeteer at system Chrome via .env
    $envFile = 'C:\wa-bot\.env'
    $content = Get-Content $envFile -Raw -ErrorAction SilentlyContinue
    if ($content -notmatch 'PUPPETEER_EXECUTABLE_PATH') {
        Add-Content $envFile "`nPUPPETEER_EXECUTABLE_PATH=$chrome"
        Write-Host '>> Added PUPPETEER_EXECUTABLE_PATH to .env'
    } else {
        Write-Host '>> PUPPETEER_EXECUTABLE_PATH already in .env'
    }

    cmd /c "pm2 restart wa-bot" | Out-Null
    Write-Host '>> wa-bot restarted' -ForegroundColor Green
    Write-Host '=== DONE - open dashboard and add a number ===' -ForegroundColor Green
} else {
    Write-Host '>> Chrome install FAILED - check if Chrome exists elsewhere' -ForegroundColor Red
    Get-ChildItem 'C:\Program Files\Google','C:\Program Files (x86)\Google' -Recurse -Filter chrome.exe -ErrorAction SilentlyContinue |
        Select-Object -First 3 -ExpandProperty FullName
}
