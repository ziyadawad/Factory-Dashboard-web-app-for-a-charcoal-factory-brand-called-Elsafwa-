# Elsafwa WhatsApp invoice sender - install / update (run on the IT PC). ASCII only: Windows PowerShell 5.1 reads it safely
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$src = 'https://raw.githubusercontent.com/ziyadawad/Factory-Dashboard-web-app-for-a-charcoal-factory-brand-called-Elsafwa-/main/wa-sender'
$dir = Join-Path $env:LOCALAPPDATA 'ElsafwaWaSender'
$base = 'https://elsafwadashboard.vercel.app'

function Update-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '1/4 Installing Node.js (press Yes if Windows asks)...'
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  Update-Path
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js was not installed. Install it from https://nodejs.org then run this again.' }
}

# An older copy of this same program is closed first (nothing else is touched)
Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -in 'cmd.exe', 'node.exe', 'chrome.exe', 'msedge.exe' -and "$($_.CommandLine)" -like "*$dir*" } |
  Sort-Object { $_.Name -ne 'cmd.exe' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Write-Host '2/4 Downloading the program...'
New-Item -ItemType Directory -Force $dir | Out-Null
foreach ($f in 'package.json', 'core.js', 'sender.js') { Invoke-WebRequest -UseBasicParsing "$src/$f" -OutFile (Join-Path $dir $f) }

[IO.File]::WriteAllText((Join-Path $dir 'run.cmd'), (@('@echo off', 'title Elsafwa WhatsApp sender', ':again', 'node "%~dp0sender.js"', 'if %errorlevel%==3 exit /b', 'timeout /t 10 /nobreak >nul', 'goto again', '') -join "`r`n"))

$cfg = Join-Path $dir 'config.json'
if (-not (Test-Path $cfg)) {
  $sec = Read-Host '3/4 Paste the IT secret (IT_AGENT_SECRET from Vercel), then Enter' -AsSecureString
  $secret = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
  try { Invoke-WebRequest -UseBasicParsing "$base/api/wa/status" -Headers @{ 'x-it-secret' = $secret } | Out-Null }
  catch { throw 'The dashboard refused this secret (or there is no internet). Nothing was saved - run this again.' }
  [IO.File]::WriteAllText($cfg, (@{ base = $base; secret = $secret } | ConvertTo-Json))
}

Write-Host '4/4 Installing the WhatsApp library (a few minutes)...'
$env:PUPPETEER_SKIP_DOWNLOAD = '1'
Push-Location $dir
try { & npm.cmd install --omit=dev --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'npm install failed - check the internet and run this again.' } } finally { Pop-Location }

$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Elsafwa WhatsApp sender.lnk'))
$link.TargetPath = Join-Path $dir 'run.cmd'
$link.WorkingDirectory = $dir
$link.WindowStyle = 7
$link.Save()
Start-Process (Join-Path $dir 'run.cmd') -WorkingDirectory $dir -WindowStyle Minimized
Write-Host 'Done. A page with the QR code opens by itself: http://127.0.0.1:47811'
