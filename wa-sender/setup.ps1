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

# ----- 3/4 the secret: the saved one, else the one the old IT agent on this PC already uses, else ask. It is never printed -----
# Only letters, digits and signs stay: pasting can add spaces, new lines or hidden characters
function Get-CleanSecret($s) { ("$s" -replace '[^\x21-\x7E]', '').Trim('"', "'") }

# Returns 'ok', 'wrong', or a sentence that says exactly what is the matter (with the HTTP status)
function Test-Secret($secret) {
  $status = 0; $body = ''
  try {
    $req = [Net.HttpWebRequest]::Create("$base/api/wa/check")
    $req.Timeout = 30000
    $req.Headers.Add('x-it-secret', $secret)
    $res = $req.GetResponse()
  } catch {
    $e = $_.Exception; while ($e.InnerException -and $e -isnot [Net.WebException]) { $e = $e.InnerException }
    if ($e -isnot [Net.WebException]) { return "Could not ask the dashboard: $($e.Message)" }
    if (-not $e.Response) {
      if ($e.Status -eq 'Timeout') { return 'TIMEOUT: the dashboard did not answer in 30 seconds (no HTTP status).' }
      return "NO CONNECTION to the dashboard: $($e.Status) (no HTTP status)."
    }
    $res = $e.Response
  }
  $status = [int]$res.StatusCode
  try { $body = (New-Object IO.StreamReader($res.GetResponseStream())).ReadToEnd() } catch {}
  $res.Close()
  if ($status -eq 200 -and $body -match '"ok"') { return 'ok' }
  if ($status -eq 401 -and $body -match 'x-it-secret') { return 'wrong' }
  if ($status -eq 401 -or $status -eq 404) { return "HTTP ${status}: the check address is not deployed on the dashboard yet. Wait 2 minutes and run this again." }
  if ($status -eq 503) { return 'HTTP 503: IT_AGENT_SECRET is not set on Vercel.' }
  return "HTTP ${status}: the dashboard has a problem right now. Run this again in a minute."
}

$script:found = New-Object Collections.ArrayList
$named = '(?i)(?:IT_AGENT_SECRET|x-it-secret|it_?agent_?secret|it_?secret|agent_?secret)\\?["'']?\s*\]?\s*[:=,]\s*\\?["'']?([^\s"''\\,;<>]{6,200})'
$spare = '(?i)IT_AGENT_SECRET["''\])]*\s*(?:\|\||\?\?|or)\s*["'']([^\s"''\\,;<>]{6,200})'
$plain = '(?i)["'']?\b(?:[a-z_]*secret)\\?["'']?\s*[:=]\s*\\?["'']?([^\s"''\\,;<>]{6,200})'
function Add-FromText($text, $where) {
  $rules = @($named, $spare); if ($text -match 'elsafwadashboard') { $rules += $plain }
  foreach ($r in $rules) { foreach ($m in [regex]::Matches($text, $r)) {
    $v = Get-CleanSecret $m.Groups[1].Value
    # A name of a variable is not a secret (process.env.X, $env:X, os.environ, config.secret ...)
    if ($v.Length -lt 6 -or $v -match '^[\$%{(]|^(process|os|env|config|cfg|settings|options|this|self|args|import|require)\b[.\[(]|[(){}]|^(string|IT_AGENT_SECRET)$') { continue }
    if (-not ($script:found | Where-Object { $_.v -ceq $v })) { [void]$script:found.Add(@{ v = $v; where = $where; tried = $false }) }
  } }
}
$types = '.json', '.js', '.cjs', '.mjs', '.ts', '.py', '.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.ini', '.cfg', '.conf', '.config', '.yml', '.yaml', '.toml', '.txt', '.xml', '.properties', '.pm2'
$skip = '^(node_modules|\..*cache.*|\.git|\.next|Windows|Program Files.*|ProgramData|AppData|\$.*|System Volume Information|Recovery|PerfLogs|site-packages|session|Cache)$'
$script:seen = @{}
function Search-Folder($path, $depth, $until) {
  if ((Get-Date) -gt $until -or -not $path -or $script:seen["$path|$depth"]) { return }
  $script:seen["$path|$depth"] = $true
  if ($path.TrimEnd('\') -eq $dir) { return }
  $items = @(Get-ChildItem -LiteralPath $path -Force -ErrorAction SilentlyContinue)
  foreach ($f in $items) {
    if ($f.PSIsContainer -or $f.Length -gt 400KB) { continue }
    if ($f.Name -notlike '.env*' -and $types -notcontains $f.Extension.ToLower()) { continue }
    try { Add-FromText ([IO.File]::ReadAllText($f.FullName)) $f.FullName } catch {}
  }
  if ($depth -le 0) { return }
  foreach ($d in $items) { if ($d.PSIsContainer -and $d.Name -notmatch $skip -and -not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Search-Folder $d.FullName ($depth - 1) $until } }
}
function Find-Quick {
  foreach ($t in 'Process', 'User', 'Machine') { $v = [Environment]::GetEnvironmentVariable('IT_AGENT_SECRET', $t); if ($v) { Add-FromText "IT_AGENT_SECRET=$(Get-CleanSecret $v)" 'the Windows environment' } }
  # Where programs that start by themselves (or run now) live
  $lines = @()
  $lines += Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object { $_.CommandLine }
  $lines += Get-CimInstance Win32_Service -ErrorAction SilentlyContinue | ForEach-Object { $_.PathName }
  $lines += Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object { $_.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments)"; if ($_.WorkingDirectory) { "`"$($_.WorkingDirectory)\x.js`"" } } }
  foreach ($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run') { $p = Get-ItemProperty $k -ErrorAction SilentlyContinue; if ($p) { $lines += $p.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { "$($_.Value)" } } }
  $shell = New-Object -ComObject WScript.Shell
  foreach ($s in 'Startup', 'CommonStartup') { Get-ChildItem ([Environment]::GetFolderPath($s)) -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Extension -eq '.lnk') { $l = $shell.CreateShortcut($_.FullName); $lines += "`"$($l.TargetPath)`" $($l.Arguments)"; if ($l.WorkingDirectory) { $lines += "`"$($l.WorkingDirectory)\x.js`"" } } else { $lines += "`"$($_.FullName)`"" } } }
  # Programs kept as a service by NSSM
  Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Services' -ErrorAction SilentlyContinue | ForEach-Object {
    $p = Get-ItemProperty "$($_.PSPath)\Parameters" -ErrorAction SilentlyContinue
    if ($p.AppDirectory) { $lines += "`"$($p.AppDirectory)\x.js`""; Add-FromText (@($p.AppEnvironmentExtra) + @($p.AppEnvironment) -join "`n") 'the agent service' }
  }
  $pm2 = Join-Path $env:USERPROFILE '.pm2\dump.pm2'
  if (Test-Path $pm2) { $t = [IO.File]::ReadAllText($pm2); Add-FromText $t $pm2; foreach ($m in [regex]::Matches($t, '"pm_cwd"\s*:\s*"([^"]+)"')) { $lines += "`"$($m.Groups[1].Value -replace '\\\\', '\')\x.js`"" } }
  $folders = @()
  foreach ($l in $lines) {
    foreach ($m in [regex]::Matches("$l", '"([A-Za-z]:\\[^"]+)"|([A-Za-z]:\\[^\s"]+)')) {
      $p = $m.Groups[1].Value + $m.Groups[2].Value
      if ($p -match '^[A-Za-z]:\\(Windows|Program Files)' -or $p -match '\\(AppData|node_modules)\\') { continue }
      $folder = Split-Path $p -Parent
      if ($folder -and $folder.Length -gt 3) { $folders += $folder }
    }
  }
  $until = (Get-Date).AddSeconds(25)
  foreach ($f in ($folders | Select-Object -Unique)) { Search-Folder $f 2 $until }
}
function Find-Wide {
  $until = (Get-Date).AddSeconds(60)
  $roots = @('Desktop', 'Documents', 'Downloads', '' | ForEach-Object { Join-Path $env:USERPROFILE $_ })
  $roots += Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Free -and $_.Root -match '^[A-Za-z]:\\$' } | ForEach-Object { $_.Root }
  foreach ($r in $roots) { Search-Folder $r 4 $until }
}
# Tries what was found (against our own dashboard only). A real problem (no internet, not deployed) stops here: no secret would pass
function Select-Good {
  foreach ($c in @($script:found | Where-Object { -not $_.tried } | Select-Object -First 15)) {
    $c.tried = $true
    $r = Test-Secret $c.v
    if ($r -eq 'ok') { Write-Host "    Found the old IT agent's secret, and the dashboard accepts it (from $($c.where))"; return $c.v }
    if ($r -ne 'wrong') { throw $r }
  }
}

Write-Host '3/4 The IT secret: checking the dashboard...'
$cfg = Join-Path $dir 'config.json'
$r = Test-Secret 'connection-check'
if ($r -notin 'ok', 'wrong') { throw $r }
Write-Host '    The dashboard answers.'
$secret = $null
if (Test-Path $cfg) { $old = (Get-Content $cfg -Raw | ConvertFrom-Json).secret; if ($old -and (Test-Secret $old) -eq 'ok') { $secret = $old; Write-Host '    Using the secret saved before.' } }
if (-not $secret) { Write-Host '    Looking for the old IT agent on this PC...'; Find-Quick; $secret = Select-Good }
if (-not $secret) { Write-Host '    Searching the folders (up to a minute)...'; Find-Wide; $secret = Select-Good }
if (-not $secret) {
  Write-Host "    Not found by itself ($($script:found.Count) tried)."
  for ($i = 1; $i -le 5 -and -not $secret; $i++) {
    $sec = Read-Host '    Paste IT_AGENT_SECRET with a RIGHT CLICK (not Ctrl+V), then Enter' -AsSecureString
    $v = Get-CleanSecret ([Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)))
    if (-not $v) { Write-Host '    EMPTY: nothing was pasted. The clipboard did not reach this PC.'; continue }
    $r = Test-Secret $v
    if ($r -eq 'ok') { $secret = $v } elseif ($r -eq 'wrong') { Write-Host "    WRONG SECRET (HTTP 401): $($v.Length) characters arrived, but it is not the one on Vercel." } else { Write-Host "    $r" }
  }
  if (-not $secret) { throw 'No accepted secret. Nothing was saved - run this again.' }
}
[IO.File]::WriteAllText($cfg, (@{ base = $base; secret = $secret } | ConvertTo-Json))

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
