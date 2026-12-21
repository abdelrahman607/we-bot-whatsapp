# Fix-Chrome.ps1 - repairs broken Puppeteer/Chrome installs on Windows VPS
# Run: powershell -ExecutionPolicy Bypass -File fix-chrome.ps1
$ErrorActionPreference = 'Continue'

Set-Location C:\wa-bot
$cache = "$env:USERPROFILE\.cache\puppeteer"

# Disk space check
$freeGB = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
Write-Host ">> C: free space: $freeGB GB"
if ($freeGB -lt 2) { Write-Host "   WARNING: low disk space - Chrome needs ~1.5GB" -ForegroundColor Yellow }

function Install-PuppeteerBrowser($name, $exeName, $exeRel) {
    $dir = "$cache\$name\win64-146.0.7680.31"
    Write-Host ">> Cleaning $name..."
    cmd /c "rmdir /s /q `"$dir`" 2>nul" | Out-Null

    Write-Host ">> Downloading $name (may take a few minutes)..."
    npx puppeteer browsers install $name 2>&1 | Select-Object -Last 3

    if (-not (Test-Path "$dir\$exeRel")) {
        Write-Host "   >> auto-extract failed, extracting manually (.NET)..."
        $zip = Get-ChildItem "$cache\$name\*.zip" -ErrorAction SilentlyContinue |
               Sort-Object Length -Descending | Select-Object -First 1
        if ($zip) {
            Write-Host "   >> zip: $($zip.Name) ($([math]::Round($zip.Length/1MB)) MB)"
            $tmp = "$cache\manual-$name"
            cmd /c "rmdir /s /q `"$tmp`" 2>nul" | Out-Null
            try {
                Add-Type -AssemblyName System.IO.Compression.FileSystem
                [System.IO.Compression.ZipFile]::ExtractToDirectory($zip.FullName, $tmp)
                $inner = Get-ChildItem $tmp -Directory | Select-Object -First 1
                if ($inner) {
                    New-Item -ItemType Directory -Force $dir | Out-Null
                    Copy-Item -Recurse -Force $inner.FullName "$dir\$($inner.Name)"
                }
                Write-Host "   >> extracted OK"
            } catch {
                Write-Host "   >> extraction error: $_" -ForegroundColor Red
            }
            Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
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

Install-PuppeteerBrowser 'chrome' 'chrome.exe' 'chrome-win64\chrome.exe'
Install-PuppeteerBrowser 'chrome-headless-shell' 'chrome-headless-shell.exe' 'chrome-headless-shell-win64\chrome-headless-shell.exe'

Write-Host ''
Write-Host '=== Result ==='
Write-Host ("chrome.exe: " + (Test-Path "$cache\chrome\win64-146.0.7680.31\chrome-win64\chrome.exe"))
Write-Host ("headless-shell.exe: " + (Test-Path "$cache\chrome-headless-shell\win64-146.0.7680.31\chrome-headless-shell-win64\chrome-headless-shell.exe"))
