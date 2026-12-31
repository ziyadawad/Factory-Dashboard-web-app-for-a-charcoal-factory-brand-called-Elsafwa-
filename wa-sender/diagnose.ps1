# Why does the WhatsApp program on the IT PC close by itself? Runs it once with Node's own exit tracing and writes ONE file on the Desktop:
# wa-diag.txt (the reason, locks, other copies, tasks, missing settings, logs, and its sending code). Changes nothing in the program.
# Secrets are blanked, the file is sent nowhere. ASCII only: Windows PowerShell 5.1 reads it safely
& {
$ErrorActionPreference = 'Continue'
$skip = '^(node_modules|\..*|Windows|Program Files.*|ProgramData|AppData|\$.*|System Volume Information|Recovery|PerfLogs|session.*)$'
function Test-Program($p) { $p -and (Test-Path -LiteralPath (Join-Path $p 'node_modules\whatsapp-web.js')) -and (Test-Path -LiteralPath (Join-Path $p 'index.js')) }
$script:root = $null
function Find-Program($p, $depth, $until) {
  if ($script:root -or (Get-Date) -gt $until) { return }
  if (Test-Program $p) { $script:root = $p; return }
  if ($depth -le 0) { return }
  Get-ChildItem -LiteralPath $p -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch $skip -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Find-Program $_.FullName ($depth - 1) $until }
}
Write-Host '1/3 Looking for the WhatsApp program...'
foreach ($p in $env:ELSAFWA_DIR, (Get-Location).Path) { if (-not $script:root -and (Test-Program $p)) { $script:root = $p } }
if (-not $script:root) {
  $until = (Get-Date).AddSeconds(60)
  $places = @('Desktop', 'Documents', 'Downloads', '' | ForEach-Object { Join-Path $env:USERPROFILE $_ })
  $places += Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Free -and $_.Root -match '^[A-Za-z]:\\$' } | ForEach-Object { $_.Root }
  foreach ($p in $places) { Find-Program $p 4 $until }
}
if (-not $script:root) { $p = (Read-Host '    Not found. Paste its folder, then Enter').Trim().Trim('"'); if (Test-Program $p) { $script:root = $p } }
if (-not $script:root) { Write-Host 'NOT FOUND: no index.js with whatsapp-web.js there.' -ForegroundColor Red; return }
$root = $script:root.TrimEnd('\')
Write-Host "    $root"

$sb = New-Object Text.StringBuilder
function Say($t) { [void]$sb.AppendLine("$t") }
function Head($t) { Say ''; Say "########## $t" }
function Read-Shared($f) { # also when the program holds the file open
  try { $s = New-Object IO.FileStream($f, 'Open', 'Read', 'ReadWrite,Delete'); $r = New-Object IO.StreamReader($s, [Text.Encoding]::UTF8); $r.ReadToEnd(); $r.Close() } catch { "(cannot read: $($_.Exception.Message))" }
}

Head 'OTHER COPIES RUNNING (before the test)'
$procs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -in 'node.exe', 'pm2.exe', 'nssm.exe' -or ($_.Name -in 'chrome.exe', 'msedge.exe' -and "$($_.CommandLine)" -match '--headless|puppeteer|wwebjs' -and "$($_.CommandLine)" -notmatch '--type=') })
if (-not $procs.Count) { Say 'none' }
foreach ($p in $procs) { Say "$($p.ProcessId) parent $($p.ParentProcessId) since $($p.CreationDate) $($p.Name) $($p.CommandLine)" }

Head 'STARTED BY ITSELF (tasks / services / startup)'
$leaf = [regex]::Escape((Split-Path $root -Leaf))
Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object {
  $a = @($_.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments) in $($_.WorkingDirectory)" }) -join ' ; '
  if ($a -match "$leaf|node|npm|\.vbs|\.bat|\.cmd") { $i = $_ | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue; Say "TASK $($_.TaskName) [$($_.State)] last $($i.LastRunTime) result $($i.LastTaskResult) user $($_.Principal.UserId): $a" }
}
Get-CimInstance Win32_Service -ErrorAction SilentlyContinue | Where-Object { $_.PathName -match "$leaf|nssm|node\.exe" } | ForEach-Object { Say "SERVICE $($_.Name) [$($_.State)] $($_.PathName)" }
foreach ($s in 'Startup', 'CommonStartup') { Get-ChildItem ([Environment]::GetFolderPath($s)) -ErrorAction SilentlyContinue | ForEach-Object { Say "STARTUP $($_.Name)" } }
foreach ($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run') { $r = Get-ItemProperty $k -ErrorAction SilentlyContinue; if ($r) { $r.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' -and "$($_.Value)" -match "$leaf|node|\.vbs|\.bat|\.cmd" } | ForEach-Object { Say "RUN $($_.Name) $($_.Value)" } } }

Head 'FILES'
Get-ChildItem -LiteralPath $root -Force | ForEach-Object { Say ("{0:yyyy-MM-dd HH:mm:ss} {1,10} {2}{3}" -f $_.LastWriteTime, $_.Length, $_.Name, $(if ($_.PSIsContainer) { '\' })) }
Say "whatsapp-web.js folder present, node: $(try { & node --version } catch { 'NOT FOUND' })"
$files = @(Get-ChildItem -LiteralPath $root -Force -File) + @(Get-ChildItem -LiteralPath $root -Force -Directory | Where-Object { $_.Name -notmatch '^(node_modules|\.git|media|elsafwa.*)$' } | ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -Force -File -ErrorAction SilentlyContinue } | Select-Object -First 400)
Head 'LOCK / PID FILES'
foreach ($f in $files | Where-Object { $_.Name -match '(\.lock|\.pid|^lock|lockfile)$' -and $_.Name -notmatch 'package-lock' -and $_.Length -lt 5KB }) { Say "$($f.FullName) [$($f.LastWriteTime)]: $(Read-Shared $f.FullName)" }

# Settings: the names only, never the values
Head 'SETTINGS (.env names only)'
$values = @()
$have = @{}
foreach ($f in $files | Where-Object { $_.Name -like '.env*' }) {
  foreach ($l in (Read-Shared $f.FullName) -split "`r?`n") { if ($l -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { $v = $Matches[2].Trim().Trim('"', "'"); $name = $Matches[1]; $have[$name] = $true; Say "$($f.Name): $name = $(if ($v) { "set ($($v.Length) characters)" } else { 'EMPTY' })"; if ($v.Length -ge 6 -and $name -match 'SECRET|TOKEN|PASS|KEY|AUTH|DATABASE|PIN') { $values += $v } } }
}
foreach ($f in $files | Where-Object { $_.Extension -eq '.json' -and $_.Length -lt 100KB }) { foreach ($m in [regex]::Matches((Read-Shared $f.FullName), '(?i)"[^"]*(?:secret|token|password|api_?key)[^"]*"\s*:\s*"([^"]{6,})"')) { $values += $m.Groups[1].Value } }
$v = [Environment]::GetEnvironmentVariable('IT_AGENT_SECRET'); if ($v) { $values += $v }

$code = @(Get-ChildItem -LiteralPath $root -Force -File) + @(Get-ChildItem -LiteralPath $root -Force -Directory | Where-Object { $_.Name -notmatch '^(node_modules|\..*|session.*|logs?|media|data)$' } | ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '\\node_modules\\' } }) | Where-Object { $_.Extension -match '^\.(js|cjs|mjs|bat|cmd|vbs|ps1)$' -and $_.Length -lt 300KB }
$all = @{}; foreach ($f in $code) { $all[$f.FullName] = Read-Shared $f.FullName }
Say ('asked for by the code but not in .env or Windows: ' + (@($all.Values | ForEach-Object { [regex]::Matches($_, 'process\.env\.([A-Za-z_][A-Za-z0-9_]*)') } | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique | Where-Object { -not $have[$_] -and -not [Environment]::GetEnvironmentVariable($_) }) -join ', '))

Head 'ITS OWN LOGS (last 40 lines each)'
foreach ($f in $files | Where-Object { $_.Extension -match '^\.(log|out|err)$' } | Sort-Object LastWriteTime -Descending | Select-Object -First 5) {
  Say "--- $($f.FullName) [$($f.LastWriteTime)]"
  (Read-Shared $f.FullName) -split "`r?`n" | Select-Object -Last 40 | ForEach-Object { Say $_.Substring(0, [Math]::Min(300, $_.Length)) }
}

Write-Host '2/3 Starting it once, watched (up to 25 seconds)...'
$tmp = Join-Path $env:TEMP ('wa-diag-' + (Get-Date -Format 'HHmmss') + "-$PID")
$alive = $false
try {
  $p = Start-Process node -ArgumentList '--trace-exit', '--trace-uncaught', '--trace-warnings', 'index.js' -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$tmp.out" -RedirectStandardError "$tmp.err"
  $null = $p.Handle # keeps the exit code readable
  $alive = -not $p.WaitForExit(25000)
  $result = if ($alive) { "STILL RUNNING after 25 seconds (process $($p.Id)). It did not close this time and was left running, hidden." } else { "CLOSED after $([math]::Round(($p.ExitTime - $p.StartTime).TotalSeconds, 1)) seconds, exit code $($p.ExitCode)" }
} catch { $result = "node could not be started: $($_.Exception.Message)" }
$said = @(); foreach ($x in 'err', 'out') { if (Test-Path "$tmp.$x") { $t = Read-Shared "$tmp.$x"; $said += "--- $x"; $said += $t } }
Head 'THE TEST'
Say $result; $said | ForEach-Object { Say $_ }

Head 'CODE'
foreach ($k in $all.Keys | Sort-Object) { Say "===== $($k.Substring($root.Length + 1))"; Say $all[$k] }
Say '===== package.json'; Say (Read-Shared (Join-Path $root 'package.json'))

Write-Host '3/3 Writing the file...'
function Hide($t) {
  foreach ($s in $values | Sort-Object Length -Descending -Unique) { $t = $t.Replace($s, '***') }
  [regex]::Replace($t, '(?i)((?:secret|password|passwd|token|api_?key|authorization)["''\])]*\s*(?:[:=,]|\|\||\?\?)\s*)(["''`])[^"''`\r\n]+\2', '$1$2***$2')
}
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'wa-diag.txt'
if ($env:ELSAFWA_OUT) { $out = $env:ELSAFWA_OUT }
[IO.File]::WriteAllText($out, (Hide $sb.ToString()), (New-Object Text.UTF8Encoding($true)))
Write-Host ''
Write-Host "RESULT: $result" -ForegroundColor Yellow
Write-Host (Hide ((($said -join "`n") -split "`n" | Select-Object -First 30) -join "`n"))
Write-Host "FILE: $out" -ForegroundColor Green
}
