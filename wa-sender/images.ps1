# Lets the WhatsApp program on the IT PC send invoice PICTURES through its own path (index.js -> lib/guard.js sender -> lib/outbox.js).
# The guard change was approved by the owner on 2026-12-31: one PNG/JPEG (max 4 MB) + caption per one-shot permit; all else stays blocked.
# Backup outside the program folder, the program's own no-send check must pass, .wwebjs_auth is never touched, and any problem puts the
# old files back. Safe to run again. ASCII only: Windows PowerShell 5.1 reads it safely
& {
$ErrorActionPreference = 'Stop'
$patch = @'
// Lets lib/outbox.js send ONE kind of picture (PNG / JPEG receipts from the dashboard outbox) through the guard's own sender.
// node patch.js <program folder>. All replacements must fit exactly, or nothing is written.
const fs = require('fs');
const path = require('path');
const root = process.argv[2];
const EDITS = {
  'lib/guard.js': [
    ["const crypto = require('crypto');\n",
     "//\n// SECOND EXCEPTION (owner's request, 2026-12-31): invoice pictures from the same outbox. The same one-shot permit may carry ONE\n// PNG/JPEG (max 4 MB) with its caption: the page lets it through only if the chat, the caption and every byte are the armed ones.\n// Documents, video, audio, stickers, view-once and everything else stay blocked.\nconst crypto = require('crypto');\n"],
    ["// The ONLY way this process can send:",
     "// A real PNG / JPEG of at most 4 MB (checked by its first bytes), as { mime, data: base64 }. Anything else throws.\nconst IMAGE_MAX = 4 * 1024 * 1024;\nfunction checkImage(image) {\n  if (!image || typeof image.data !== 'string' || image.data.length > IMAGE_MAX * 1.4) throw new Error('bad picture');\n  const b = Buffer.from(image.data, 'base64');\n  if (!b.length || b.length > IMAGE_MAX || b.toString('base64') !== image.data) throw new Error('bad picture');\n  const png = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';\n  const jpg = b.subarray(0, 3).toString('hex') === 'ffd8ff';\n  if (!(png && image.mime === 'image/png') && !(jpg && image.mime === 'image/jpeg')) throw new Error('only a PNG or JPEG picture can be sent');\n  return { mime: image.mime, data: image.data };\n}\n\n// The ONLY way this process can send:"],
    ["Returns async (client, {chatId, text, quotedMessageId}).", "Returns async (client, {chatId, text, quotedMessageId, image})."],
    ["async function sendOutboxText(client, { chatId, text, quotedMessageId }) {", "async function sendOutboxText(client, { chatId, text, quotedMessageId, image }) {"],
    ["    const page = client.pupPage;\n    const armed = await page.evaluate((t, c, x) => (typeof window.__elsafwaArmOutbox === 'function'\n      ? window.__elsafwaArmOutbox(t, c, x) : false), PAGE_TOKEN, chatId, text);",
     "    const pic = image == null ? null : checkImage(image);\n    const page = client.pupPage;\n    const armed = await page.evaluate((t, c, x, i) => (typeof window.__elsafwaArmOutbox === 'function'\n      ? window.__elsafwaArmOutbox(t, c, x, i) : false), PAGE_TOKEN, chatId, text, pic);"],
    ["    // text only: no media, no mentions,", "    // text, or one armed picture with the text as its caption: no mentions,"],
    ["      return await realSend.call(client, chatId, text, opts);",
     "      if (pic) {\n        const { MessageMedia } = require('whatsapp-web.js');\n        return await realSend.call(client, chatId, new MessageMedia(pic.mime, pic.data), { ...opts, caption: text });\n      }\n      return await realSend.call(client, chatId, text, opts);"],
    ["        value: (t, chatId, text) => {", "        value: (t, chatId, text, image) => {"],
    ["? { chatId, text, exp: Date.now() + 15000 } : null;", "? { chatId, text, image: image || null, exp: Date.now() + 15000 } : null;"],
    ["        if (p && Date.now() < p.exp && id === p.chatId && content === p.text && typeof content === 'string'\n            && !options.media && !options.location",
     "        const m = options.media;\n        const fits = p && (p.image\n          ? !!m && content === '' && options.caption === p.text && m.mimetype === p.image.mime && m.data === p.image.data\n            && !options.sendMediaAsDocument && !options.sendMediaAsSticker && !options.sendVideoAsGif && !options.sendAudioAsVoice\n            && !options.isViewOnce && !options.extraOptions\n          : content === p.text && typeof content === 'string' && !m);\n        if (fits && Date.now() < p.exp && id === p.chatId && !options.location"],
  ],
  'lib/outbox.js': [
    ["//   - only items from that endpoint; only groups this archiver archives (store.groups[id].included); text only",
     "//   - only items from that endpoint; only groups this archiver archives (store.groups[id].included); text, or one\n//     PNG/JPEG picture with the text as its caption (item.image, downloaded from the same endpoint's /file)"],
    ["const ok2xx = (r) =>",
     "// the picture of an item: only from this very outbox address. { mime, data } or { error } (final) or { retry }\nconst IMAGE_MAX = 4 * 1024 * 1024;\nasync function fetchImage(image, base, secret) {\n  let url;\n  try { url = new URL(image.url, base); } catch { return { error: 'bad picture address' }; }\n  const home = new URL(base);\n  if (url.origin !== home.origin || url.pathname !== home.pathname + '/file') return { error: 'picture address is not the outbox' };\n  if (!['image/png', 'image/jpeg'].includes(image.mime)) return { error: 'only PNG / JPEG pictures can be sent' };\n  try {\n    const r = await fetch(url, { redirect: 'error', headers: { 'x-it-secret': secret }, signal: AbortSignal.timeout(30_000) });\n    if (r.status === 404) return { error: 'the picture is no longer on the dashboard' };\n    if (!r.ok) return { retry: `picture -> ${r.status}` };\n    const b = Buffer.from(await r.arrayBuffer());\n    if (!b.length || b.length > IMAGE_MAX) return { error: 'the picture is empty or larger than 4 MB' };\n    return { mime: image.mime, data: b.toString('base64') };\n  } catch (e) { return { retry: `picture -> ${e.name || 'error'}` }; }\n}\nconst sleep = (ms) => new Promise((r) => setTimeout(r, ms));\nconst ok2xx = (r) =>"],
    ["    hasOther: !!(raw.media ||", "    image: raw.image && typeof raw.image === 'object' ? { url: String(raw.image.url || ''), mime: String(raw.image.mime || '') } : null,\n    hasOther: !!(raw.document || raw.media ||"],
    ["return 'only plain text can be sent (media / location / poll / mentions refused)'", "return 'only text or a picture can be sent (documents / location / poll / mentions refused)'"],
    ["  // returns an error string, or null when the item may be sent\n",
     "  // a picture counts as sent only when WhatsApp's own server has it (ack >= 1, the first tick)\n  async function confirmed(msg, waId) {\n    let ack = msg.ack;\n    for (const end = Date.now() + 45_000; ; ) {\n      if (ack >= 1) return true;\n      if (ack < 0 || Date.now() > end) return false;\n      await sleep(1500);\n      try { const m = await client.getMessageById(waId); if (m) ack = m.ack; } catch { /* asked again */ }\n    }\n  }\n\n  // returns an error string, or null when the item may be sent\n"],
    ["      const r = await call('GET', base() + '?limit=5', secret);",
     "      // not while the 10 s gap runs: an item taken now would only be offered again a minute later\n      if (ledger.sends.length && now - ledger.sends[ledger.sends.length - 1] < L.gapMs) return;\n      const r = await call('GET', base() + '?limit=1&images=1', secret);"],
    ["        ledger.sends.push(t);\n",
     "        let image;\n        if (item.image) {\n          const p = await fetchImage(item.image, base(), secret);\n          if (p.retry) { warnOnce(p.retry); return; } // stays pending: offered again in a minute\n          if (p.error) { finish(item, { status: 'failed', error: p.error }); await report(item.id); continue; }\n          image = p;\n        }\n\n        ledger.sends.push(t);\n"],
    ["text: item.text, quotedMessageId: item.replyTo || undefined });", "text: item.text, quotedMessageId: item.replyTo || undefined, image });"],
    ["          fields = waId ? { status: 'sent', waMessageId: waId } :",
     "          fields = waId && image && !(await confirmed(msg, waId))\n            ? { status: 'failed', waMessageId: waId, error: 'WhatsApp did not confirm the picture within 45 s - check the group before sending again' }\n            : waId ? { status: 'sent', waMessageId: waId } :"],
  ],
};
const DONE = { 'lib/guard.js': 'SECOND EXCEPTION', 'lib/outbox.js': 'images=1' };
const out = [];
for (const [rel, edits] of Object.entries(EDITS)) {
  const f = path.join(root, rel);
  const raw = fs.readFileSync(f, 'utf8');
  if (raw.includes(DONE[rel])) { console.log(`    ${rel}: already has it`); continue; }
  const crlf = raw.includes('\r\n');
  let t = raw.replace(/\r\n/g, '\n');
  for (const [a, b] of edits) {
    if (t.split(a).length !== 2) { console.error(`    ${rel}: this part was not found: ${a.trim().slice(0, 80)}`); process.exit(3); }
    t = t.split(a).join(b);
  }
  out.push([f, crlf ? t.replace(/\n/g, '\r\n') : t, rel]);
}
for (const [f, t, rel] of out) { fs.writeFileSync(f, t); console.log(`    ${rel}: updated`); }

'@
$name = 'ElSafwa WhatsApp Archiver'
if (-not $env:ELSAFWA_TEST -and -not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Open PowerShell with "Run as administrator" and paste the line again. Nothing was changed.' -ForegroundColor Red; return
}
$task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if (-not $task) { Write-Host "NOT FOUND: the task '$name'. Nothing was changed." -ForegroundColor Red; return }
$root = "$(@($task.Actions)[0].WorkingDirectory)".Trim('"').TrimEnd('\')
if (-not (Test-Path -LiteralPath "$root\lib\guard.js")) { Write-Host "NOT FOUND: $root\lib\guard.js. Nothing was changed." -ForegroundColor Red; return }
$node = "$(@($task.Actions)[0].Execute)".Trim('"')
if (-not (Test-Path -LiteralPath $node)) { $node = 'node' }
$files = 'lib\guard.js', 'lib\outbox.js'
$wait = 240; $stuck = 90; if ($env:ELSAFWA_TEST) { $wait = [int]$env:ELSAFWA_TEST; $stuck = 4 }

# node writes its errors to stderr; with 'Stop' that would end the script here instead of being read
function Invoke-Node { $ErrorActionPreference = 'Continue'; & $node @args 2>&1 | ForEach-Object { Write-Host "    $_" }; $script:code = $LASTEXITCODE }
function Get-State { try { [IO.File]::ReadAllText("$root\state\status.json") | ConvertFrom-Json } catch { $null } }
# The same steps as the program's own restart.ps1
function Restart-Program {
  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  Start-Sleep 2
  $st = Get-State
  if ($st -and $st.pid) { $p = Get-Process -Id $st.pid -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $st.pid -Force -ErrorAction SilentlyContinue } }
  Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue | Where-Object { "$($_.ExecutablePath)".StartsWith("$root\.cache\", 'OrdinalIgnoreCase') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 2
  $script:since = (Get-Date).ToUniversalTime()
  Start-ScheduledTask -TaskName $name
}
# 'stuck' = linked, but not ready long after. whatsapp-web.js asks for parts of the WhatsApp page that a slow connection has not brought yet; that
# step fails once and is never tried again, whatever our files are (the same happens with the old ones). Waiting does not help, a restart does
function Wait-Ready($seconds) {
  $end = (Get-Date).AddSeconds($seconds); $shown = ''; $linked = $null
  while ((Get-Date) -lt $end) {
    Start-Sleep 2
    $st = Get-State
    if (-not $st -or ([DateTime]::Parse("$($st.since)", [Globalization.CultureInfo]::InvariantCulture, 'AdjustToUniversal, AssumeUniversal')) -lt $script:since) { continue }
    if ($st.state -ne $shown) { $shown = $st.state; Write-Host "    $shown" }
    if ($shown -in 'ready', 'qr') { return $shown }
    if ($shown -ne 'authenticated') { $linked = $null } elseif (-not $linked) { $linked = Get-Date } elseif (((Get-Date) - $linked).TotalSeconds -gt $stuck) { return 'stuck' }
  }
  return "$shown"
}
# Starts it up to $tries times, until WhatsApp is ready
function Start-Until($tries) {
  for ($i = 1; $i -le $tries; $i++) {
    Write-Host "    start $i of $tries"
    Restart-Program
    $s = Wait-Ready $wait
    if ($s -in 'ready', 'qr') { return $s }
    if ($s -eq 'stuck') { Write-Host '    WhatsApp hung while opening (slow internet) - starting it again.' -ForegroundColor Yellow }
  }
  return $s
}
function Read-Tail($f, $n) { try { $s = New-Object IO.FileStream($f, 'Open', 'Read', 'ReadWrite,Delete'); $r = New-Object IO.StreamReader($s, [Text.Encoding]::UTF8); $x = $r.ReadToEnd(); $r.Close(); @($x -split "`r?`n" | Where-Object { $_ } | Select-Object -Last $n) } catch { @() } }
# The program's last log lines go to our own dashboard (admins only, 24 hours), so nobody has to photograph them. The secret is blanked
function Send-Log($how) {
  try {
    $up = Split-Path $root -Parent
    $m = [regex]::Match([IO.File]::ReadAllText("$up\.env"), '(?m)^\s*IT_AGENT_SECRET\s*=\s*(.*?)\s*$'); $key = $m.Groups[1].Value.Trim('"', "'")
    if (-not $key) { return }
    $text = (@("images.ps1: $how", "status: $(Get-State | ConvertTo-Json -Compress)", '--- whatsapp-send.log') + (Read-Tail "$up\logs\whatsapp-send.log" 15) + '--- whatsapp.log' + (Read-Tail "$up\logs\whatsapp.log" 250)) -join "`n"
    $bytes = [Text.Encoding]::UTF8.GetBytes($text.Replace($key, '***'))
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $base = 'https://elsafwadashboard.vercel.app'; if ($env:ELSAFWA_BASE) { $base = $env:ELSAFWA_BASE }
    $q = [Net.HttpWebRequest]::Create("$base/api/wa/diag"); $q.Method = 'POST'; $q.Timeout = 60000; $q.ContentType = 'text/plain; charset=utf-8'; $q.Headers.Add('x-it-secret', $key); $q.ContentLength = $bytes.Length
    $s = $q.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close(); $q.GetResponse().Close()
    Write-Host '    The log was uploaded to the dashboard (admins only, 24 hours).'
  } catch { Write-Host "    The log could not be uploaded: $($_.Exception.Message)" }
}
$keep = Join-Path $env:LOCALAPPDATA ('ElsafwaWaBackup\' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-images')
function Restore-Files { foreach ($f in $files) { Copy-Item -LiteralPath "$keep\$f" "$root\$f" -Force }; Write-Host '    the old files are back.' -ForegroundColor Yellow }

Write-Host "1/4 Backup, outside the program: $keep"
New-Item -ItemType Directory -Force "$keep\lib" | Out-Null
foreach ($f in $files) { Copy-Item -LiteralPath "$root\$f" "$keep\$f" }
[IO.File]::WriteAllText("$keep\patch.js", $patch)

Write-Host '2/4 Adding pictures to lib\guard.js and lib\outbox.js...'
Invoke-Node "$keep\patch.js" $root
if ($script:code -ne 0) { Restore-Files; Write-Host 'STOPPED: the program is not the version I know. Nothing was changed, and it is still running. Send a photo of this.' -ForegroundColor Red; return }

Write-Host '3/4 The program''s own checks...'
$good = $true
Push-Location -LiteralPath $root
try {
  foreach ($a in @(, @('--check', 'lib\guard.js')), @(, @('--check', 'lib\outbox.js')), @(, @('scripts\check-no-send.js')), @(, @('-e', 'require(''./lib/guard'').installNodeGuard(require(''whatsapp-web.js''), console); console.log(''guard self-test OK'')'))) { $a = @($a[0]); Invoke-Node @a; if ($script:code -ne 0) { $good = $false } }
} finally { Pop-Location }
if (-not $good) { Restore-Files; Write-Host 'STOPPED: a check refused the change. The program is as it was, and still running. Send a photo of this.' -ForegroundColor Red; return }

Write-Host '4/4 Restarting the task (a few minutes; it starts again by itself if WhatsApp hangs)...'
$log = Join-Path (Split-Path $root -Parent) 'logs\whatsapp-send.log'
function Get-Sends { try { $s = New-Object IO.FileStream($log, 'Open', 'Read', 'ReadWrite,Delete'); $r = New-Object IO.StreamReader($s, [Text.Encoding]::UTF8); $t = $r.ReadToEnd(); $r.Close(); @($t -split "`r?`n" | Where-Object { $_ }) } catch { @() } }
$had = @(Get-Sends).Count
$state = Start-Until 4
if ($state -eq 'qr') { Write-Host "WhatsApp asks for a QR: run  & `"$root\pair.ps1`"  and scan it. The pictures go after that." -ForegroundColor Yellow; return }
if ($state -ne 'ready') {
  Write-Host "    WhatsApp did not get ready (last state: '$state')." -ForegroundColor Red
  Send-Log "not ready with the new files: $state"
  Restore-Files; $s = Start-Until 3
  Write-Host "Back on the old files: $s. Tell me it failed; I can read the log." -ForegroundColor Red; return
}
Write-Host 'READY. Watching the waiting invoices go (up to 3 minutes)...' -ForegroundColor Green
$end = (Get-Date).AddMinutes(3); $n = $had; $sent = 0
if ($env:ELSAFWA_TEST) { $end = (Get-Date).AddSeconds($wait) }
while ((Get-Date) -lt $end -and $sent -lt 3) {
  Start-Sleep 2
  $all = @(Get-Sends)
  for (; $n -lt $all.Count; $n++) {
    try { $j = $all[$n].Substring($all[$n].IndexOf('{')) | ConvertFrom-Json } catch { continue }
    if ($j.result -eq 'sent') { $sent++; Write-Host "    SENT  (message $($j.id))" -ForegroundColor Green } else { Write-Host "    FAILED (message $($j.id)): $($j.error)" -ForegroundColor Red }
  }
}
Send-Log "ready, $sent sent"
Write-Host "DONE: $sent sent. New invoices go by themselves from now on." -ForegroundColor Green
}
