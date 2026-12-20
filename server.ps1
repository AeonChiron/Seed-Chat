# Seed Chat local server.
# Serves SeedChat.html on http://localhost:8765 (this PC only) and saves chats to data\chats.json.
# It goes online only when you ask: to download the voice model, or to check for and install updates
# from github.com/AeonChiron/Seed-Chat. Close this window to stop it.

param([switch]$NoOpen)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$port = 8765
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$page = Join-Path $root 'SeedChat.html'
$dataDir = Join-Path $root 'data'
$chatsFile = Join-Path $dataDir 'chats.json'
$vendorDir = Join-Path $root 'vendor'
$modelsDir = Join-Path $root 'models'
$base = "http://localhost:$port/"
$repo = 'AeonChiron/Seed-Chat'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$Host.UI.RawUI.WindowTitle = 'Seed Chat'

# Whisper base (English, French and more), 8-bit. About 80 MB.
$voiceRepo = 'onnx-community/whisper-base'
$voiceFiles = @('config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json',
  'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx')
$voiceDir = Join-Path $modelsDir 'whisper-base'
# The speech libraries come from npm (pinned versions). Each must match the SHA-256 tested with Seed Chat.
$vendorFiles = @(
  @{ name = 'transformers.min.js'; url = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js'; sha = '8B5A3171F8876BAB2B1820A7D65EB87628E3D30BB5EA85B9DD398E76EB34DECB' },
  @{ name = 'ort-wasm-simd-threaded.asyncify.mjs'; url = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.asyncify.mjs'; sha = '0966B6105CD936744498AA60DF7A22CBD47AF3374DBC64A9AB561C08A71E3611' },
  @{ name = 'ort-wasm-simd-threaded.asyncify.wasm'; url = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.asyncify.wasm'; sha = '49871F5A4409519797E127440868A6D1923339D9185907F301A5B2A1D90AF082' }
)

function Get-Edge {
  @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
}
# Once Seed Chat is installed as an app in Edge, Edge makes a Start menu shortcut that opens it with
# its own icon and taskbar spot. Find it so Seed Chat can open that instead of a plain Edge window.
function Find-AppShortcut {
  $dir = [Environment]::GetFolderPath('Programs')
  if (-not $dir -or -not (Test-Path $dir)) { return $null }
  $ws = New-Object -ComObject WScript.Shell
  foreach ($f in Get-ChildItem -Path $dir -Filter 'Seed Chat*.lnk' -Recurse -ErrorAction SilentlyContinue) {
    try { if ($ws.CreateShortcut($f.FullName).Arguments -match '--app-id=') { return $f.FullName } } catch {}
  }
  return $null
}
function Open-Window {
  $app = Find-AppShortcut
  if ($app) { Start-Process $app; return }
  # Not installed yet: open a normal Edge window, where Seed Chat offers "Install Seed Chat" right away.
  $edge = Get-Edge
  if ($edge) { Start-Process $edge @('--new-window', "$($base)#install") } else { Start-Process $base }
}

function Get-AppVersion {
  $f = Join-Path $root 'version.txt'
  if (Test-Path $f) { (Get-Content $f -Raw).Trim() } else { '0.0.0' }
}

# Seed Chat installs itself in its own app folder (outside OneDrive, which would upload the chats)
# and adds "Seed Chat" to the desktop and Start menu. From there it can be pinned to the taskbar.
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\SeedChat'
function New-HelperShortcut([string]$path, [string]$dir, [string]$extra) {
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($path)
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $dir 'server.ps1')`" $extra".Trim()
  $lnk.WorkingDirectory = $dir
  $lnk.IconLocation = (Join-Path $dir 'seedchat.ico') + ',0'
  $lnk.Description = 'Seed Chat'
  $lnk.Save()
}
function Install-Shortcuts([string]$dir) {
  foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    if ($folder) { New-HelperShortcut (Join-Path $folder 'Seed Chat.lnk') $dir '' }
  }
}
# Start the helper (hidden, no window) when Windows starts, so the Seed Chat app icon always opens straight away.
$autoStartLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Seed Chat helper.lnk'
function Set-AutoStart([bool]$on) {
  $off = Join-Path $installDir 'data\autostart-off'
  if ($on) { New-HelperShortcut $autoStartLink $installDir '-NoOpen'; Remove-Item -Force $off -ErrorAction SilentlyContinue }
  else { Remove-Item -Force $autoStartLink -ErrorAction SilentlyContinue; New-Item -ItemType File -Force -Path $off | Out-Null }
}
# Once Edge's own "Seed Chat" app shortcut exists, remove the older helper shortcuts with the same name
# (they opened a plain Edge window with Edge's logo).
function Remove-OldShortcuts {
  $ws = New-Object -ComObject WScript.Shell
  foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $p = Join-Path $folder 'Seed Chat.lnk'
    try { if ((Test-Path $p) -and ($ws.CreateShortcut($p).TargetPath -match 'powershell\.exe$')) { Remove-Item -Force $p } } catch {}
  }
}
function Start-Installed([bool]$noOpen) {
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$(Join-Path $installDir 'server.ps1')`"")
  if ($noOpen) { $a += '-NoOpen' }
  Start-Process powershell -ArgumentList $a -WindowStyle Hidden
}
$here = [IO.Path]::GetFullPath($root).TrimEnd('\')
$target = [IO.Path]::GetFullPath($installDir).TrimEnd('\')
if ($here -ine $target) {
  if (Test-Path (Join-Path $installDir 'server.ps1')) {
    # Already installed: never copy old chats over newer ones, just open the installed app.
    Start-Installed $NoOpen.IsPresent; exit
  }
  New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  & robocopy $root $installDir /E /XD (Join-Path $root 'backup') /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -lt 8) {
    try { Install-Shortcuts $installDir } catch {}
    try { [IO.File]::WriteAllText((Join-Path $root 'MOVED.txt'), "Seed Chat now lives in $installDir.`r`nOpen it from the Seed Chat icon on your desktop or Start menu.`r`nYour chats were copied there, so you can delete this folder.", $utf8) } catch {}
    Start-Installed $NoOpen.IsPresent; exit
  }
  # If copying failed, keep running from here.
} else {
  try {
    if (Find-AppShortcut) { Remove-OldShortcuts }
    elseif (-not (Test-Path (Join-Path ([Environment]::GetFolderPath('Programs')) 'Seed Chat.lnk'))) { Install-Shortcuts $installDir }
    if (-not (Test-Path (Join-Path $installDir 'data\autostart-off')) -and -not (Test-Path $autoStartLink)) { Set-AutoStart $true }
  } catch {}
}

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($base)
$started = $false
for ($i = 0; $i -lt 20 -and -not $started; $i++) {
  try { $listener.Start(); $started = $true } catch {
    if (-not $NoOpen) { Open-Window; exit }  # already running: just open the window
    Start-Sleep -Milliseconds 500            # restarting after an update: wait for the old one to let go
    $listener = New-Object System.Net.HttpListener; $listener.Prefixes.Add($base)
  }
}
if (-not $started) { exit }

# Windows marks downloaded files and asks "are you sure?" every time Start Seed Chat.bat runs.
# Seed Chat clears that mark on its own files only, once they're running.
try {
  Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -notlike "$dataDir\*" -and $_.FullName -notlike "$modelsDir\*" } |
    Unblock-File -ErrorAction SilentlyContinue
} catch {}

# A random secret, made once and kept in data\token.txt. Only the Seed Chat page gets it, so other
# websites open in your browser can't use this server.
$tokenFile = Join-Path $dataDir 'token.txt'
if (-not (Test-Path $tokenFile)) {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [IO.File]::WriteAllText($tokenFile, (($bytes | ForEach-Object { $_.ToString('x2') }) -join ''), $utf8)
}
$token = ([IO.File]::ReadAllText($tokenFile, $utf8)).Trim()

function Add-Headers($res) {
  $res.Headers['Cache-Control'] = 'no-store'
  $res.Headers['X-Content-Type-Options'] = 'nosniff'
  # Lets voice typing use several CPU threads.
  $res.Headers['Cross-Origin-Opener-Policy'] = 'same-origin'
  $res.Headers['Cross-Origin-Embedder-Policy'] = 'require-corp'
  $res.Headers['Cross-Origin-Resource-Policy'] = 'same-origin'
}

function Send($res, [int]$code, [string]$type, [string]$text) {
  $bytes = $utf8.GetBytes($text)
  $res.StatusCode = $code
  $res.ContentType = $type
  Add-Headers $res
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.Close()
}

function Send-Json($res, $obj) { Send $res 200 'application/json; charset=utf-8' ($obj | ConvertTo-Json -Compress -Depth 5) }

function Send-File($res, [string]$baseDir, [string]$rel, [bool]$headOnly) {
  $baseFull = [IO.Path]::GetFullPath($baseDir).TrimEnd('\') + '\'
  $full = [IO.Path]::GetFullPath((Join-Path $baseDir ($rel -replace '/', '\')))
  if (-not $full.StartsWith($baseFull, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
    Send $res 404 'text/plain' 'Not found'; return
  }
  $types = @{ '.js' = 'text/javascript'; '.mjs' = 'text/javascript'; '.wasm' = 'application/wasm'; '.json' = 'application/json'; '.txt' = 'text/plain'; '.png' = 'image/png'; '.webmanifest' = 'application/manifest+json' }
  $ext = [IO.Path]::GetExtension($full).ToLower()
  $res.StatusCode = 200
  $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
  Add-Headers $res
  $fs = [IO.File]::OpenRead($full)
  try {
    $res.ContentLength64 = $fs.Length
    if (-not $headOnly) { $fs.CopyTo($res.OutputStream) }
  } finally { $fs.Close(); $res.Close() }
}

function Get-Hardware {
  $os = Get-CimInstance Win32_OperatingSystem
  $gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
  $vram = @(Get-ItemProperty 'HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' -ErrorAction SilentlyContinue |
    ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Where-Object { $_ })
  $drive = (Get-Item $env:USERPROFILE).PSDrive
  $nv = $null
  try { $nv = (& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1) } catch {}
  $ol = $null
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  if ($cmd) { $ol = $cmd.Source } else {
    $guess = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
    if (Test-Path $guess) { $ol = $guess }
  }
  $oh = [Environment]::GetEnvironmentVariable('OLLAMA_HOST', 'User')
  if (-not $oh) { $oh = [Environment]::GetEnvironmentVariable('OLLAMA_HOST', 'Machine') }
  [pscustomobject]@{
    totalGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
    freeGB = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
    gpus = $gpus; vram = $vram; nvidia = $nv
    drive = $drive.Name; diskFreeGB = [math]::Round($drive.Free / 1GB, 1)
    ollama = $ol; ollamaHost = $oh
  } | ConvertTo-Json -Compress
}

function Start-Ollama {
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  $exe = if ($cmd) { $cmd.Source } else { Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }
  if (-not (Test-Path $exe)) { return $false }
  $app = Join-Path (Split-Path $exe) 'ollama app.exe'
  if (Test-Path $app) { Start-Process $app } else { Start-Process $exe -ArgumentList 'serve' -WindowStyle Hidden }
  return $true
}

function Test-Voice {
  foreach ($v in $vendorFiles) { if (-not (Test-Path (Join-Path $vendorDir $v.name))) { return $false } }
  foreach ($f in $voiceFiles) { if (-not (Test-Path (Join-Path $voiceDir ($f -replace '/', '\')))) { return $false } }
  return $true
}

function Install-Voice {
  New-Item -ItemType Directory -Force -Path (Join-Path $voiceDir 'onnx') | Out-Null
  New-Item -ItemType Directory -Force -Path $vendorDir | Out-Null
  $wc = New-Object Net.WebClient
  foreach ($v in $vendorFiles) {
    $dest = Join-Path $vendorDir $v.name
    if ((Test-Path $dest) -and (Get-FileHash $dest -Algorithm SHA256).Hash -eq $v.sha) { continue }
    $tmp = "$dest.part"
    $wc.DownloadFile($v.url, $tmp)
    $got = (Get-FileHash $tmp -Algorithm SHA256).Hash
    if ($got -ne $v.sha) { Remove-Item -Force $tmp; throw "$($v.name) didn't match the version Seed Chat was tested with" }
    Move-Item -Force $tmp $dest
  }
  foreach ($f in $voiceFiles) {
    $dest = Join-Path $voiceDir ($f -replace '/', '\')
    if (Test-Path $dest) { continue }
    $tmp = "$dest.part"
    $wc.DownloadFile("https://huggingface.co/$voiceRepo/resolve/main/$f", $tmp)
    Move-Item -Force $tmp $dest
  }
}

function Get-LatestVersion {
  $wc = New-Object Net.WebClient
  $wc.Headers['Cache-Control'] = 'no-cache'
  ($wc.DownloadString("https://raw.githubusercontent.com/$repo/main/version.txt")).Trim()
}

function Test-Newer([string]$latest, [string]$current) {
  try { return ([version]$latest) -gt ([version]$current) } catch { return $latest -ne $current }
}

# Download the newest version, back up the current files, copy the new ones in.
# data\ (chats), models\ and backup\ are never touched. Returns $true if server.ps1 changed.
function Install-Update {
  $tmpZip = Join-Path $env:TEMP 'seedchat-update.zip'
  $tmpDir = Join-Path $env:TEMP 'seedchat-update'
  (New-Object Net.WebClient).DownloadFile("https://codeload.github.com/$repo/zip/refs/heads/main", $tmpZip)
  if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
  Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
  $src = Get-ChildItem $tmpDir -Directory | Select-Object -First 1
  if (-not $src -or -not (Test-Path (Join-Path $src.FullName 'SeedChat.html')) -or -not (Test-Path (Join-Path $src.FullName 'server.ps1'))) {
    throw 'the download from GitHub was missing app files'
  }
  $backup = Join-Path $root ('backup\' + (Get-AppVersion))
  & robocopy $root $backup /E /XD (Join-Path $root 'data') (Join-Path $root 'models') (Join-Path $root 'backup') /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "couldn't back up the current version (robocopy $LASTEXITCODE)" }
  $oldHash = (Get-FileHash (Join-Path $root 'server.ps1')).Hash
  & robocopy $src.FullName $root /E /XD data models backup /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "couldn't copy the new files (robocopy $LASTEXITCODE). Your previous version is in $backup" }
  Remove-Item -Recurse -Force $tmpDir, $tmpZip -ErrorAction SilentlyContinue
  return ((Get-FileHash (Join-Path $root 'server.ps1')).Hash -ne $oldHash)
}

Write-Host ''
Write-Host "  Seed Chat $(Get-AppVersion) is running on this PC only."
Write-Host '  To stop it, use Close Seed Chat in the app.'
Write-Host ''
if (-not $NoOpen) { Open-Window }

$restart = $false
while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $req = $ctx.Request; $res = $ctx.Response
  try {
    # Only answer requests addressed to this app, from this app.
    $hostHdr = $req.Headers['Host']
    if ($hostHdr -ne "localhost:$port" -and $hostHdr -ne "127.0.0.1:$port") { Send $res 403 'text/plain' 'Forbidden'; continue }
    $origin = $req.Headers['Origin']
    if ($origin -and $origin -ne "http://localhost:$port" -and $origin -ne "http://127.0.0.1:$port") { Send $res 403 'text/plain' 'Forbidden'; continue }
    $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
    $method = $req.HttpMethod
    if ($path.StartsWith('/api/') -and $path -ne '/api/ping' -and $req.Headers['X-Seed'] -ne $token) { Send $res 403 'text/plain' 'Forbidden'; continue }

    if (($method -eq 'GET' -or $method -eq 'HEAD') -and $path.StartsWith('/vendor/')) { Send-File $res $vendorDir $path.Substring(8) ($method -eq 'HEAD'); continue }
    if (($method -eq 'GET' -or $method -eq 'HEAD') -and $path.StartsWith('/models/')) { Send-File $res $modelsDir $path.Substring(8) ($method -eq 'HEAD'); continue }
    if (($method -eq 'GET' -or $method -eq 'HEAD') -and $path.StartsWith('/icons/')) { Send-File $res (Join-Path $root 'icons') $path.Substring(7) ($method -eq 'HEAD'); continue }
    if (($method -eq 'GET' -or $method -eq 'HEAD') -and ($path -eq '/manifest.webmanifest' -or $path -eq '/sw.js')) { Send-File $res $root $path.Substring(1) ($method -eq 'HEAD'); continue }

    switch ("$method $path") {
      'GET /' { Send $res 200 'text/html; charset=utf-8' (([IO.File]::ReadAllText($page, $utf8)).Replace('__SEED_TOKEN__', $token)) }
      'GET /api/ping' { Send $res 200 'application/json' '{"ok":true}' }
      'GET /api/version' { Send-Json $res @{ version = (Get-AppVersion) } }
      'GET /api/chats' {
        $t = if (Test-Path $chatsFile) { [IO.File]::ReadAllText($chatsFile, $utf8) } else { '[]' }
        Send $res 200 'application/json; charset=utf-8' $t
      }
      'PUT /api/chats' {
        $sr = New-Object IO.StreamReader($req.InputStream, $utf8)
        $body = $sr.ReadToEnd(); $sr.Close()
        if (-not $body.TrimStart().StartsWith('[')) { Send $res 400 'text/plain' 'Expected a list of chats'; break }
        $tmp = "$chatsFile.tmp"
        [IO.File]::WriteAllText($tmp, $body, $utf8)
        Move-Item -Force $tmp $chatsFile
        Send $res 200 'application/json' '{"ok":true}'
      }
      'GET /api/hw' { Send $res 200 'application/json; charset=utf-8' (Get-Hardware) }
      'POST /api/start-ollama' { Send-Json $res @{ ok = (Start-Ollama) } }
      'GET /api/voice' { Send-Json $res @{ ready = (Test-Voice) } }
      'POST /api/voice/setup' {
        try { Install-Voice; Send-Json $res @{ ok = $true } } catch { Send-Json $res @{ ok = $false; error = $_.Exception.Message } }
      }
      'POST /api/update/check' {
        try {
          $cur = Get-AppVersion; $latest = Get-LatestVersion
          Send-Json $res @{ current = $cur; latest = $latest; newer = (Test-Newer $latest $cur) }
        } catch { Send-Json $res @{ error = "couldn't reach GitHub ($($_.Exception.Message))" } }
      }
      'POST /api/update/apply' {
        try {
          $changed = Install-Update
          Send-Json $res @{ ok = $true; version = (Get-AppVersion); restart = $changed }
          if ($changed) { $restart = $true; $listener.Stop() }
        } catch { Send-Json $res @{ ok = $false; error = $_.Exception.Message } }
      }
      'GET /api/app' { Send-Json $res @{ installed = [bool](Find-AppShortcut); autostart = (Test-Path $autoStartLink) } }
      'POST /api/app/open-in-edge' {
        $edge = Get-Edge
        if ($edge) { Start-Process $edge "$($base)#install"; Send-Json $res @{ ok = $true } } else { Send-Json $res @{ ok = $false; error = 'Microsoft Edge was not found' } }
      }
      'POST /api/app/autostart-on' { try { Set-AutoStart $true; Send-Json $res @{ ok = $true } } catch { Send-Json $res @{ ok = $false; error = $_.Exception.Message } } }
      'POST /api/app/autostart-off' { try { Set-AutoStart $false; Send-Json $res @{ ok = $true } } catch { Send-Json $res @{ ok = $false; error = $_.Exception.Message } } }
      'POST /api/app/tidy' { try { if (Find-AppShortcut) { Remove-OldShortcuts }; Send-Json $res @{ ok = $true } } catch { Send-Json $res @{ ok = $false } } }
      'POST /api/quit' { Send $res 200 'application/json' '{"ok":true}'; $listener.Stop() }
      default { Send $res 404 'text/plain' 'Not found' }
    }
  } catch {
    try { Send $res 500 'text/plain' $_.Exception.Message } catch {}
  }
}

$listener.Close()
if ($restart) {
  # server.ps1 itself was updated: start the new one. The app window stays open and reconnects.
  Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$(Join-Path $root 'server.ps1')`"", '-NoOpen') -WindowStyle Hidden
}
