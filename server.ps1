# Seed Chat local server.
# Serves SeedChat.html on http://localhost:8765 (this PC only), saves chats to data\chats.json,
# reads hardware for the setup screen and can start Ollama. It never sends anything online.
# Close this window to stop it.

$ErrorActionPreference = 'Stop'
$port = 8765
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$page = Join-Path $root 'SeedChat.html'
$dataDir = Join-Path $root 'data'
$chatsFile = Join-Path $dataDir 'chats.json'
$base = "http://localhost:$port/"
$utf8 = New-Object System.Text.UTF8Encoding($false)
$Host.UI.RawUI.WindowTitle = 'Seed Chat'

function Open-Window {
  # Edge's app mode gives a clean window with no tabs or address bar.
  $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($edge) { Start-Process $edge "--app=$base" } else { Start-Process $base }
}

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($base)
try { $listener.Start() } catch {
  # Already running: just open the window.
  Open-Window; exit
}

function Send($res, [int]$code, [string]$type, [string]$text) {
  $bytes = $utf8.GetBytes($text)
  $res.StatusCode = $code
  $res.ContentType = $type
  $res.Headers['Cache-Control'] = 'no-store'
  $res.Headers['X-Content-Type-Options'] = 'nosniff'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.Close()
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

Write-Host ''
Write-Host '  Seed Chat is running on this PC only.'
Write-Host '  Close this window to stop it.'
Write-Host ''
Open-Window

while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $req = $ctx.Request; $res = $ctx.Response
  try {
    # Only answer requests addressed to this app, from this app.
    $hostHdr = $req.Headers['Host']
    if ($hostHdr -ne "localhost:$port" -and $hostHdr -ne "127.0.0.1:$port") { Send $res 403 'text/plain' 'Forbidden'; continue }
    $origin = $req.Headers['Origin']
    if ($origin -and $origin -ne "http://localhost:$port" -and $origin -ne "http://127.0.0.1:$port") { Send $res 403 'text/plain' 'Forbidden'; continue }
    $path = $req.Url.AbsolutePath
    $isApi = $path.StartsWith('/api/')
    if ($isApi -and $req.Headers['X-Seed'] -ne '1') { Send $res 403 'text/plain' 'Forbidden'; continue }

    switch ("$($req.HttpMethod) $path") {
      'GET /' { Send $res 200 'text/html; charset=utf-8' ([IO.File]::ReadAllText($page, $utf8)) }
      'GET /api/ping' { Send $res 200 'application/json' '{"ok":true}' }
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
      'POST /api/start-ollama' {
        $ok = Start-Ollama
        Send $res 200 'application/json' ("{`"ok`":" + $ok.ToString().ToLower() + "}")
      }
      'POST /api/quit' { Send $res 200 'application/json' '{"ok":true}'; $listener.Stop() }
      default { Send $res 404 'text/plain' 'Not found' }
    }
  } catch {
    try { Send $res 500 'text/plain' $_.Exception.Message } catch {}
  }
}
