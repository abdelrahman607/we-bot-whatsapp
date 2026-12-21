# Fix-Chrome.ps1 - repairs broken Puppeteer/Chrome installs on Windows VPS
# Run: powershell -ExecutionPolicy Bypass -File fix-chrome.ps1
$ErrorActionPreference = 'Continue'

Set-Location C:\wa-bot
$cache = "$env:USERPROFILE\.cache\puppeteer"

function Install-PuppeteerBrowser($name, $exeRel) {
    $dir = "$cache\$name\win64-146.0.7680.31"
    Write-Host ">> Cleaning $name..."
    cmd /c "rmdir /s /q `"$dir`" 2>nul" | Out-Null

    Write-Host ">> Downloading $name (may take a few minutes)..."
    npx puppeteer browsers install $name 2>&1 | Select-Object -Last 3

    if (-not (Test-Path "$dir\$exeRel")) {
        Write-Host "   >> auto-extract failed, extracting manually..."
        $zip = Get-ChildItem "$cache\$name\*.zip" -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($zip) {
            $tmp = "$cache\manual-$name"
            cmd /c "rmdir /s /q `"$tmp`" 2>nul" | Out-Null
            Expand-Archive $zip.FullName $tmp -Force
            $inner = Get-ChildItem $tmp -Directory | Select-Object -First 1
            New-Item -ItemType Directory -Force $dir | Out-Null
            Move-Item $inner.FullName "$dir\$($inner.Name)" -Force
            Remove-Item -Recurse -Force $tmp
        } else {
            Write-Host "   >> no zip found to extract" -ForegroundColor Red
        }
    }

    if (Test-Path "$dir\$exeRel") {
        Write-Host "   >> $name OK" -ForegroundColor Green
    } else {
        Write-Host "   >> $name FAILED" -ForegroundColor Red
    }
}

Install-PuppeteerBrowser 'chrome' 'chrome-win64\chrome.exe'
Install-PuppeteerBrowser 'chrome-headless-shell' 'chrome-headless-shell-win64\chrome-headless-shell.exe'

Write-Host ''
Write-Host '=== Result ==='
Write-Host ("chrome.exe: " + (Test-Path "$cache\chrome\win64-146.0.7680.31\chrome-win64\chrome.exe"))
Write-Host ("headless-shell.exe: " + (Test-Path "$cache\chrome-headless-shell\win64-146.0.7680.31\chrome-headless-shell-win64\chrome-headless-shell.exe"))
