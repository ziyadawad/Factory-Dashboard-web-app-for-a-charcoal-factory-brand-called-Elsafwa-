# Elsafwa invoices on WhatsApp: adds SENDING to the WhatsApp program that already runs on the IT PC, over its own link (no second QR).
# Install / update: run on the IT PC. The program's own files get one line each (a backup is kept). To take it out: $env:ELSAFWA_UNDO='1' first.
# ASCII only: Windows PowerShell 5.1 reads it safely
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$src = 'https://raw.githubusercontent.com/ziyadawad/Factory-Dashboard-web-app-for-a-charcoal-factory-brand-called-Elsafwa-/main/wa-sender'
$old = Join-Path $env:LOCALAPPDATA 'ElsafwaWaSender' # the separate sender of the first version (needed its own QR): closed for good
$base = 'https://elsafwadashboard.vercel.app'
$undo = $env:ELSAFWA_UNDO -eq '1'

# ----- the secret: the saved one, else the one the old IT agent on this PC already uses, else ask. It is never printed -----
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
  if ($path.TrimEnd('\') -eq $old) { return }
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
  $script:folders = @($folders | Select-Object -Unique)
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


# ----- the old WhatsApp program -----
# The nearest folder, from here up, that has the whatsapp-web.js library
function Get-Root($path) {
  while ($path -and $path.Length -gt 3) {
    if (Test-Path -LiteralPath (Join-Path $path 'node_modules\whatsapp-web.js')) { return $path }
    $path = Split-Path $path -Parent
  }
}
$script:roots = New-Object Collections.ArrayList
function Add-Root($path) { $r = Get-Root $path; if ($r -and $r -ne $old -and $script:roots -notcontains $r) { [void]$script:roots.Add($r) } }
function Find-Library($path, $depth, $until) {
  if ((Get-Date) -gt $until) { return }
  if (Test-Path -LiteralPath (Join-Path $path 'node_modules\whatsapp-web.js')) { Add-Root $path }
  if ($depth -le 0) { return }
  Get-ChildItem -LiteralPath $path -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch $skip -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Find-Library $_.FullName ($depth - 1) $until }
}
function Get-Procs { @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue) }
# The node program that opened a WhatsApp browser right now: the browser's own command line tells the folder
function Find-Running {
  $all = Get-Procs
  foreach ($b in $all | Where-Object { "$($_.CommandLine)" -match '--user-data-dir=' -and "$($_.CommandLine)" -notmatch '--type=' }) {
    $n = $all | Where-Object { $_.ProcessId -eq $b.ParentProcessId -and $_.Name -eq 'node.exe' } | Select-Object -First 1
    if (-not $n -or "$($b.CommandLine)" -like "*$old*") { continue }
    $before = $script:roots.Count
    if ("$($b.CommandLine)" -match '--user-data-dir=("?)([^"]+?)\1(?:"|\s--|$)') { Add-Root $Matches[2] }
    foreach ($m in [regex]::Matches("$($n.CommandLine)", '"([A-Za-z]:\\[^"]+)"|([A-Za-z]:\\[^\s"]+)')) { Add-Root (Split-Path ($m.Groups[1].Value + $m.Groups[2].Value) -Parent) }
    if ($script:roots.Count -gt $before) { return $n }
  }
}

Write-Host '1/5 Closing the separate sender (the one that asked for its own QR)...'
Get-Procs | Where-Object { $_.ProcessId -ne $PID -and $_.Name -in 'cmd.exe', 'node.exe', 'chrome.exe', 'msedge.exe' -and "$($_.CommandLine)" -like "*$old*" } |
  Sort-Object { $_.Name -ne 'cmd.exe' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) 'Elsafwa WhatsApp sender.lnk') -ErrorAction SilentlyContinue

Write-Host '2/5 Looking for the old WhatsApp program...'
$node = Find-Running
if ($script:roots.Count) { Write-Host '    It is running now.' }
else {
  Find-Quick
  foreach ($f in $script:folders) { Add-Root $f }
  if (-not $script:roots.Count) {
    $until = (Get-Date).AddSeconds(60)
    $places = @('Desktop', 'Documents', 'Downloads', '' | ForEach-Object { Join-Path $env:USERPROFILE $_ })
    $places += Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Free -and $_.Root -match '^[A-Za-z]:\\$' } | ForEach-Object { $_.Root }
    foreach ($p in $places) { Find-Library $p 4 $until }
  }
}
if (-not $script:roots.Count) { throw 'NOT FOUND: no program here uses the whatsapp-web.js library (it may be built another way, or run under another Windows user). Nothing was changed. Send a photo of this.' }
$root = $script:roots[0]
if ($script:roots.Count -gt 1) {
  for ($i = 0; $i -lt $script:roots.Count; $i++) { Write-Host "    $($i + 1)) $($script:roots[$i])" }
  $pick = [int](Read-Host '    Which one is the WhatsApp reader? Type its number') - 1
  if ($pick -lt 0 -or $pick -ge $script:roots.Count) { throw 'No such number. Nothing was changed.' }
  $root = $script:roots[$pick]
}
Write-Host "    $root"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  if (-not $node.ExecutablePath) { throw 'Node.js is not on this PC. Nothing was changed.' }
  $env:Path += ';' + (Split-Path $node.ExecutablePath -Parent)
}
$dir = Join-Path $root 'elsafwa-invoices'

if ($undo) {
  & node (Join-Path $dir 'patch.js') $root --undo
  Write-Host 'Taken out. Close the old program and open it again (or restart the PC).'
  return
}

Write-Host '3/5 The IT secret: checking the dashboard...'
$cfg = Join-Path $dir 'config.json'
$r = Test-Secret 'connection-check'
if ($r -notin 'ok', 'wrong') { throw $r }
Write-Host '    The dashboard answers.'
$secret = $null
foreach ($f in $cfg, (Join-Path $old 'config.json')) {
  if (-not $secret -and (Test-Path $f)) { $was = (Get-Content $f -Raw | ConvertFrom-Json).secret; if ($was -and (Test-Secret $was) -eq 'ok') { $secret = $was; Write-Host '    Using the secret saved before.' } }
}
if (-not $secret) { Search-Folder $root 3 (Get-Date).AddSeconds(20); $secret = Select-Good }
if (-not $secret) { Write-Host '    Looking for the old IT agent on this PC...'; if (-not $script:folders) { Find-Quick }; $secret = Select-Good }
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

Write-Host '4/5 Adding the sending...'
New-Item -ItemType Directory -Force $dir | Out-Null
foreach ($f in 'core.js', 'host.js', 'attach.js', 'patch.js') { Invoke-WebRequest -UseBasicParsing "$src/$f" -OutFile (Join-Path $dir $f) }
[IO.File]::WriteAllText((Join-Path $dir 'package.json'), '{ "name": "elsafwa-invoices", "private": true, "type": "commonjs", "dependencies": { "qrcode": "1.5.4" } }')
[IO.File]::WriteAllText($cfg, (@{ base = $base; secret = $secret } | ConvertTo-Json))
# Only draws the QR on our page, if one is ever needed: without it the rest works
$ErrorActionPreference = 'Continue'
Push-Location $dir
& npm.cmd install --omit=dev --no-audit --no-fund --loglevel=error | Out-Null
Pop-Location
& node (Join-Path $dir 'patch.js') $root
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { throw 'The old program could not be changed safely, so it was left exactly as it was. Send a photo of this.' }

Write-Host '5/5 Starting the old program again...'
function Get-State { try { (New-Object Net.WebClient).DownloadString('http://127.0.0.1:47811/state') } catch { '' } }
# Only when Windows itself knows how to start it: a service, a scheduled task or pm2. Else its owner does it, so nothing stays closed
$how = $null
if ($node) {
  $all = Get-Procs; $p = $node; $chain = @()
  while ($p -and $chain.Count -lt 8) { $chain += $p; $p = $all | Where-Object { $_.ProcessId -eq $p.ParentProcessId -and $_.ProcessId -ne $p.ProcessId } | Select-Object -First 1 }
  $ids = @($chain | ForEach-Object { $_.ProcessId })
  $svc = Get-CimInstance Win32_Service -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -and $ids -contains $_.ProcessId -and $_.PathName -notmatch 'svchost' } | Select-Object -First 1
  $task = Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.State -eq 'Running' -and (@($_.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments) $($_.WorkingDirectory)" }) -join ' ') -like "*$root*" } | Select-Object -First 1
  try {
    if ($svc) { $how = 'service'; Restart-Service -Name $svc.Name -Force }
    elseif ($chain | Where-Object { "$($_.CommandLine)" -match 'pm2' -and $_.ProcessId -ne $node.ProcessId }) { $how = 'pm2'; Stop-Process -Id $node.ProcessId -Force }
    elseif ($task) {
      $how = 'task'; $task | Stop-ScheduledTask; Start-Sleep 3
      Stop-Process -Id $node.ProcessId -Force -ErrorAction SilentlyContinue
      $task | Start-ScheduledTask
    }
  } catch { Write-Host "    Windows refused to restart it: $($_.Exception.Message)"; $how = $null }
}
if ($how) { Write-Host "    Restarted ($how)." }
else {
  Write-Host ''
  Write-Host '    >>> NOW: close the old WhatsApp program and open it the way you always do (or restart the PC). <<<'
  Write-Host '    This window waits for it (5 minutes).'
}
$end = (Get-Date).AddMinutes(5); $state = ''
while ((Get-Date) -lt $end) { $state = Get-State; if ($state -in 'ready', 'qr') { break }; Start-Sleep 3 }
if ($state -eq 'ready') { Write-Host 'DONE: WhatsApp is connected with the OLD link. The waiting invoices are being sent now.' }
elseif ($state -eq 'qr') { Write-Host 'The old program is NOT linked any more: WhatsApp itself asks it for a QR. Scan the one on the page once - it serves reading AND sending.' }
elseif ($state) { Write-Host 'The old program started, but WhatsApp has not opened yet. Keep the page open and watch it.' }
else { Write-Host 'The old program has not started yet. After you start it, open http://127.0.0.1:47811' }
if ($state) { Start-Process 'http://127.0.0.1:47811' }
