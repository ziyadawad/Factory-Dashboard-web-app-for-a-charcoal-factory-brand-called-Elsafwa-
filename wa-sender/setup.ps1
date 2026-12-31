# Repairs the WhatsApp program on the IT PC: takes OUT everything our earlier add-on put in its folder, so its safety guard lets it start.
# It never touches the guard and adds no code: sending belongs only to the program's own path (index.js -> lib/outbox.js).
# Nothing is deleted: our folder and the backup are moved to %LOCALAPPDATA%\ElsafwaWaBackup. Safe to run again.
# ASCII only: Windows PowerShell 5.1 reads it safely
& {
$ErrorActionPreference = 'Stop'
$mark = '/* elsafwa-invoices */'
$latin = [Text.Encoding]::GetEncoding(28591) # every byte stays as it is
$store = Join-Path $env:LOCALAPPDATA ('ElsafwaWaBackup\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$first = Join-Path $env:LOCALAPPDATA 'ElsafwaWaSender' # the first version (a separate sender): must not run either
$skip = '^(node_modules|\..*|Windows|Program Files.*|ProgramData|AppData|\$.*|System Volume Information|Recovery|PerfLogs|session.*)$'

$script:roots = New-Object Collections.ArrayList
function Add-Root($p) {
  while ($p -and $p.Length -gt 3) {
    if ((Test-Path -LiteralPath (Join-Path $p 'elsafwa-invoices')) -or (Test-Path -LiteralPath (Join-Path $p 'node_modules\whatsapp-web.js'))) {
      if ($p -ne $first -and $script:roots -notcontains $p) { [void]$script:roots.Add($p) }
      return
    }
    $p = Split-Path $p -Parent
  }
}
function Find-Program($p, $depth, $until) {
  if ((Get-Date) -gt $until) { return }
  if ((Test-Path -LiteralPath (Join-Path $p 'elsafwa-invoices')) -or (Test-Path -LiteralPath (Join-Path $p 'node_modules\whatsapp-web.js'))) { Add-Root $p; return }
  if ($depth -le 0) { return }
  Get-ChildItem -LiteralPath $p -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch $skip -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Find-Program $_.FullName ($depth - 1) $until }
}
# The program's own code files (not its libraries, WhatsApp session or data)
function Get-Code($p, $depth) {
  foreach ($f in Get-ChildItem -LiteralPath $p -Force -ErrorAction SilentlyContinue) {
    if ($f.PSIsContainer) { if ($depth -gt 0 -and $f.Name -notmatch '^(node_modules|\..*|session.*|logs?|media|data|elsafwa-invoices)$') { Get-Code $f.FullName ($depth - 1) } }
    elseif ($f.Extension -match '^\.(js|cjs|mjs)$' -and $f.Length -lt 3MB) { $f.FullName }
  }
}

Write-Host '1/4 Looking for the WhatsApp program...'
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne $PID -and $_.Name -in 'cmd.exe', 'node.exe', 'chrome.exe', 'msedge.exe' -and "$($_.CommandLine)" -like "*$first*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) 'Elsafwa WhatsApp sender.lnk') -ErrorAction SilentlyContinue
if ($env:ELSAFWA_DIR) { Add-Root $env:ELSAFWA_DIR } else { Add-Root (Get-Location).Path }
if (-not $script:roots.Count) {
  $until = (Get-Date).AddSeconds(90)
  $places = @('Desktop', 'Documents', 'Downloads', '' | ForEach-Object { Join-Path $env:USERPROFILE $_ })
  $places += Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Free -and $_.Root -match '^[A-Za-z]:\\$' } | ForEach-Object { $_.Root }
  foreach ($p in $places) { Find-Program $p 4 $until }
}
if (-not $script:roots.Count) {
  $p = (Read-Host '    Not found by itself. Paste the folder of the WhatsApp program, then Enter').Trim().Trim('"')
  if ($p) { Add-Root $p }
}
if (-not $script:roots.Count) { Write-Host 'NOT FOUND. Nothing was changed. Send a photo of this.' -ForegroundColor Red; return }

$n = 0; $bad = @(); $secrets = @(); $report = New-Object Text.StringBuilder
foreach ($root in $script:roots) {
  Write-Host "    $root"
  $n++
  $ours = Join-Path $root 'elsafwa-invoices'
  $keep = Join-Path $store "$n"
  if (Test-Path -LiteralPath (Join-Path $ours 'config.json')) { try { $secrets += (Get-Content -LiteralPath (Join-Path $ours 'config.json') -Raw | ConvertFrom-Json).secret } catch {} }

  Write-Host '2/4 Putting its own files back as they were...'
  foreach ($f in @(Get-Code $root 4)) {
    $text = $latin.GetString([IO.File]::ReadAllBytes($f))
    if (-not $text.Contains($mark)) { continue }
    $rel = $f.Substring($root.TrimEnd('\').Length + 1)
    $copy = Join-Path $keep "before-repair\$rel"
    New-Item -ItemType Directory -Force (Split-Path $copy -Parent) | Out-Null
    Copy-Item -LiteralPath $f $copy
    $clean = $latin.GetBytes([regex]::Replace($text, '[^\n]*' + [regex]::Escape($mark) + '[^\n]*(\n|$)', ''))
    [IO.File]::WriteAllBytes($f, $clean)
    $backup = Join-Path $ours "elsafwa-backup\$rel"
    $same = (Test-Path -LiteralPath $backup) -and ([Convert]::ToBase64String([IO.File]::ReadAllBytes($backup)) -ceq [Convert]::ToBase64String($clean))
    if ($same) { Write-Host "    $rel : our line is out, and the file is exactly the original (checked byte by byte)" }
    else { Write-Host "    $rel : our line is out (the file differs from our backup: someone else changed it, so that change was kept)" }
  }

  Write-Host '3/4 Moving our folder and the backup OUT of the program...'
  if (Test-Path -LiteralPath $ours) {
    # Copied, checked, then removed: a plain move fails between two drives. Only the QR drawing library is not kept
    $to = Join-Path $keep 'elsafwa-invoices'
    & robocopy $ours $to /E /XD (Join-Path $ours 'node_modules') /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Could not copy $ours to $to. It was left where it is." }
    try { Remove-Item -LiteralPath $ours -Recurse -Force } catch { throw "Could not remove $ours (is the program open? close it and run this again): $($_.Exception.Message)" }
    Write-Host "    moved to $to"
  } else { Write-Host '    already out.' }

  if (Test-Path -LiteralPath $ours) { $bad += $ours }
  foreach ($f in @(Get-Code $root 4)) {
    $text = [IO.File]::ReadAllText($f)
    if ($text.Contains($mark) -or $text -match 'elsafwa-invoices') { $bad += $f }
    $rel = $f.Substring($root.TrimEnd('\').Length + 1)
    if ($rel -match '^(index\.js|lib\\.*\.js)$' -or $text -match 'api/wa/outbox') { [void]$report.AppendLine("===== $rel`r`n$text`r`n") }
  }
}
if ($bad.Count) { Write-Host 'STILL THERE (send a photo of this):' -ForegroundColor Red; $bad | ForEach-Object { Write-Host "    $_" }; return }

# The program's sending code in one text file, so the picture sending can be written INSIDE its own path. Secrets are blanked; sent nowhere
Write-Host '4/4 Writing the code file...'
$text = $report.ToString()
foreach ($s in $secrets) { if ($s) { $text = $text.Replace($s, '***') } }
$text = [regex]::Replace($text, '(?i)((?:secret|password|passwd|token|api_?key|authorization)["''\])]*\s*(?:[:=,]|\|\||\?\?)\s*)(["''`])[^"''`\r\n]+\2', '$1$2***$2')
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'wa-code.txt'
if ($env:ELSAFWA_OUT) { $out = $env:ELSAFWA_OUT }
[IO.File]::WriteAllText($out, $text, (New-Object Text.UTF8Encoding($true)))
Write-Host "    $out"

Write-Host ''
Write-Host 'REPAIRED: nothing of ours is left in the program folder. START THE PROGRAM NOW with:' -ForegroundColor Green
foreach ($root in $script:roots) {
  $run = 'node index.js'
  try { if ((Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).scripts.start) { $run = 'npm.cmd start' } } catch {}
  Write-Host "    cd `"$root`"; $run" -ForegroundColor Yellow
}
}
