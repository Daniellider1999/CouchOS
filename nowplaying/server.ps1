# Couch OS - Now Playing server (first Couch OS building block; Phase 3: shown inside the launcher)
# Runs hidden in the signed-in user's session on the Couch OS PC.
# - Serves the Now Playing page on http://localhost:8099/
# - Signs in to Home Assistant once via HA's own login page (OAuth), keeps the refresh token DPAPI-protected
# - Polls the Spotify entity in HA; when Spotify starts playing on this PC it opens the page full screen (Edge kiosk)
# - Closes the kiosk again after 10 minutes without playback

$ErrorActionPreference = 'Continue'
$Port    = 8099
$Base    = "http://localhost:$Port/"
$Root    = $PSScriptRoot
# $Setup = setup.json with its defaults; the service sits beside tools\ or beside the launcher's folder
. ('..\tools', '..\launcher\tools' | ForEach-Object { Join-Path $Root "$_\_setup.ps1" } | Where-Object { Test-Path $_ } | Select-Object -First 1)
$HA      = $Setup.ha.url
$Tv      = $Setup.ha.tv
$TvInput = $Setup.ha.input
$Entity  = $Setup.ha.spotify
$Device  = $Setup.device
$Scenes  = $Setup.ha.scenes
$Dir     = Join-Path $env:LOCALAPPDATA 'CouchOS'
$TokFile = Join-Path $Dir 'ha_refresh.bin'
$LogFile = Join-Path $Dir 'nowplaying.log'
New-Item -ItemType Directory -Force $Dir | Out-Null

$script:access = $null
$script:accessExp = [datetime]::MinValue
$script:stateJson = $null
$script:skewMs = 0
$script:lastPlaying = $false
$script:lastPlayAt = Get-Date
$script:tvState = $null; $script:tvSource = $null; $script:haAt = $null   # for the launcher's status dots

# Keep the display on while music plays (normal Windows display timeout applies otherwise)
Add-Type -Namespace CouchOS -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
$ES_CONTINUOUS = [uint32]'0x80000000'; $ES_DISPLAY = [uint32]'0x00000002'; $ES_SYSTEM = [uint32]'0x00000001'
$script:awake = $false

# Chromium only applies the page's "cursor: none" after the mouse moves once,
# so after opening the kiosk we park the pointer in the corner and nudge it by 1 px.
Add-Type -Namespace CouchOS -Name Mouse -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
'@
function Hide-Cursor {
  $w = [CouchOS.Mouse]::GetSystemMetrics(0); $h = [CouchOS.Mouse]::GetSystemMetrics(1)
  [void][CouchOS.Mouse]::SetCursorPos($w - 2, $h - 2)
  Start-Sleep -Milliseconds 150
  [void][CouchOS.Mouse]::SetCursorPos($w - 1, $h - 1)
}
$script:cursorAt = $null

# Wake the display: when Windows has turned the screen off, the TV shows "No signal" and the
# HDMI audio output disappears (Spotify cannot play). A tiny relative mouse move wakes it.
Add-Type -Namespace CouchOS -Name Input -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, System.UIntPtr dwExtraInfo);'
function Wake-Display([string]$why) {
  [CouchOS.Input]::mouse_event(0x0001, 1, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [CouchOS.Input]::mouse_event(0x0001, -1, 0, 0, [UIntPtr]::Zero)
  [void][CouchOS.Power]::SetThreadExecutionState($ES_DISPLAY)    # one-off: reset the display idle timer
  if (-not $script:awake) { [void][CouchOS.Power]::SetThreadExecutionState($ES_CONTINUOUS) }
  Log "display woken ($why)"
}
$script:prevWake = @{ hdmi4 = $false; spotify = 'off'; couch = 'off'; gaming = 'off'; feierabend = 'off'; anime = 'off'; youtube = 'off' }

# Gaming-Modus (Phase 1): HA runs the scene script gaming -> this service starts Moonlight with
# the chosen app from the gaming PC as soon as Apollo answers. Feierabend -> quit the app there
# and end the stream. The gaming PC itself is never slept or locked.
$Moonlight = $Setup.gaming.moonlight
$GameHost  = $Setup.gaming.host
$GameIp    = $(if ($Setup.gaming.ip) { $Setup.gaming.ip } else { $Setup.gaming.host })
$GameApp   = $Setup.gaming.app
if ($GameHost -match '\s') { $GameHost = "`"$GameHost`"" }
$script:gameUntil = $null
function Stream-Procs {
  @(Get-CimInstance Win32_Process -Filter "Name='Moonlight.exe'" | Where-Object { $_.CommandLine -like '* stream *' })
}
function Host-Up {
  if (-not $Setup.gaming.enabled) { return $false }
  $c = New-Object Net.Sockets.TcpClient
  try { return ($c.ConnectAsync($GameIp, 47989).Wait(400) -and $c.Connected) } catch { return $false } finally { $c.Dispose() }
}
function Gaming-Tick {
  if (-not $script:gameUntil) { return }
  if ((Get-Date) -gt $script:gameUntil) { Log 'gaming: the gaming PC did not answer in time'; $script:gameUntil = $null; return }
  if (@(Stream-Procs).Count) { Log 'gaming: stream already running'; $script:gameUntil = $null; return }
  if (-not (Host-Up)) { return }
  Start-Process $Moonlight -ArgumentList "stream $GameHost `"$GameApp`" --display-mode borderless --quit-after --keep-awake --no-audio-on-host"
  Log 'gaming: Moonlight stream started'
  $script:gameUntil = $null
}
function Start-Gaming {
  Wake-Display 'Gaming scene started'
  if (Kiosk-Running) { Hide-Kiosk }
  $script:gameUntil = (Get-Date).AddSeconds(120)
  Gaming-Tick
}
function Stop-Gaming {
  $script:gameUntil = $null
  $p = @(Stream-Procs)
  if (-not $p.Count) { return }
  Log 'feierabend: quitting the app on the gaming PC and ending the stream'
  $q = Start-Process $Moonlight -ArgumentList "quit $GameHost" -PassThru -WindowStyle Hidden
  # the stream window closes by itself once Apollo ends the app; the "quit" helper may stay open
  for ($i = 0; $i -lt 20 -and @(Stream-Procs).Count; $i++) { Start-Sleep -Milliseconds 500 }
  Start-Sleep 2
  Stream-Procs | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process -Filter "Name='Moonlight.exe'" | Where-Object { $_.CommandLine -like '* quit *' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  if (-not $q.HasExited) { Stop-Process -Id $q.Id -Force -ErrorAction SilentlyContinue }
}
# Anime-Modus (2026-11-16): HA runs the scene script anime (pause Spotify, TV on, this PC, hold 6 s) ->
# this service opens the launcher's Anime tile (Seanime) through the launcher API on :8765.
# The call runs async because the tile's preparation step can take up to 20 s.
$script:animeTask = $null
# YouTube (2026-11-21): the scene script youtube does the same (TV on, this PC) and this service opens the
# launcher's YouTube tile (VacuumTube, TV version of YouTube) the same way.
function Start-Tile([string]$tile, [string]$why) {
  Wake-Display $why
  if (Kiosk-Running) { Hide-Kiosk }
  if (-not (Launcher-Running)) { Log "${tile}: launcher not running"; return }
  try {
    $tok = (Get-Content (Join-Path $Dir 'launcher_api_token.txt') -Raw).Trim()
    $wa = New-Object Net.WebClient; $wa.Encoding = [Text.Encoding]::UTF8
    $wa.Headers['Authorization'] = "Bearer $tok"; $wa.Headers['Content-Type'] = 'application/json'
    $script:animeTask = $wa.UploadStringTaskAsync('http://127.0.0.1:8765/v1/launch', '{"tile":"' + $tile + '"}')
    $script:taskTile = $tile
    Log "${tile}: asked the launcher to open the $tile tile"
  } catch { Log "${tile}: launcher call failed: $_" }
}
$script:taskTile = 'anime'
function Start-Anime { Start-Tile 'anime' 'Anime scene started' }
function Start-YouTube { Start-Tile 'youtube' 'YouTube scene started' }
function Anime-Tick {
  if (-not $script:animeTask -or -not $script:animeTask.IsCompleted) { return }
  if ($script:animeTask.IsFaulted) { Log "$($script:taskTile): launcher answered with an error: $($script:animeTask.Exception.InnerException.Message)" }
  else { Log "$($script:taskTile): launcher -> $($script:animeTask.Result)" }
  $script:animeTask = $null
}
function Set-Awake([bool]$on) {
  if ($on -eq $script:awake) { return }
  if ($on) { [void][CouchOS.Power]::SetThreadExecutionState($ES_CONTINUOUS -bor $ES_DISPLAY -bor $ES_SYSTEM) }
  else     { [void][CouchOS.Power]::SetThreadExecutionState($ES_CONTINUOUS) }
  $script:awake = $on
  Log "display keep-awake: $on"
}

function Log($m) { "$(Get-Date -f 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $LogFile }

function Save-Refresh([string]$t) {
  ConvertTo-SecureString $t -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $TokFile
}
function Load-Refresh {
  if (-not (Test-Path $TokFile)) { return $null }
  try {
    $s = Get-Content $TokFile | ConvertTo-SecureString
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
  } catch { return $null }
}
function New-Client {
  $wc = New-Object Net.WebClient
  $wc.Encoding = [Text.Encoding]::UTF8
  return $wc
}
function Post-Token([string]$body) {
  $wc = New-Client
  $wc.Headers['Content-Type'] = 'application/x-www-form-urlencoded'
  return ($wc.UploadString("$HA/auth/token", $body) | ConvertFrom-Json)
}
function Get-Access {
  if ($script:access -and (Get-Date) -lt $script:accessExp) { return $script:access }
  $r = Load-Refresh
  if (-not $r) { return $null }
  try {
    $t = Post-Token ("grant_type=refresh_token&client_id=" + [uri]::EscapeDataString($Base) + "&refresh_token=" + [uri]::EscapeDataString($r))
    $script:access = $t.access_token
    $script:accessExp = (Get-Date).AddSeconds([int]$t.expires_in - 60)
    return $script:access
  } catch { Log "refresh failed: $_"; return $null }
}

function Edge-Path {
  foreach ($p in "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") {
    if (Test-Path $p) { return $p }
  }
  return 'msedge.exe'
}
function Kiosk-Running {
  return [bool](Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*CouchOS\edge*' })
}
function Show-Kiosk {
  if (Kiosk-Running) { return }
  $ud = Join-Path $Dir 'edge'
  Start-Process (Edge-Path) -ArgumentList "--kiosk $Base --edge-kiosk-type=fullscreen --no-first-run --no-default-browser-check --disable-translate --disable-features=Translate,msTranslate --user-data-dir=`"$ud`""
  $script:cursorAt = @((Get-Date).AddSeconds(3), (Get-Date).AddSeconds(7))
  Log 'kiosk opened'
}
# Phase 3: when the Couch OS launcher runs, Now Playing is a view inside the launcher. The service only
# counts requests (open_seq in /ha/status); the launcher sees the new count and shows the view.
# Without the launcher (or before the first HA sign-in) the Edge kiosk is used as before.
$script:openSeq = 0
function Launcher-Running { return [bool](Get-Process couchos-launcher -ErrorAction SilentlyContinue) }
function Show-NowPlaying([string]$why) {
  if ((Launcher-Running) -and (Load-Refresh)) {
    $script:openSeq++
    Log "now playing -> launcher view ($why, #$($script:openSeq))"
  } else { Show-Kiosk }
}
function Hide-Kiosk {
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*CouchOS\edge*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Log 'kiosk closed'
}

function Call-Service([string]$domain, [string]$service, [string]$entity) {
  $a = Get-Access
  if (-not $a) { return $false }
  try {
    $wc = New-Client
    $wc.Headers['Authorization'] = "Bearer $a"
    $wc.Headers['Content-Type'] = 'application/json'
    [void]$wc.UploadString("$HA/api/services/$domain/$service", "{`"entity_id`":`"$entity`"}")
    return $true
  } catch { Log "service $domain.$service failed: $_"; return $false }
}
# Player commands from the page (controller / keyboard)
$Commands = @{
  playpause = @('media_player', 'media_play_pause',     $Entity)
  next      = @('media_player', 'media_next_track',     $Entity)
  prev      = @('media_player', 'media_previous_track', $Entity)
  volup     = @('media_player', 'volume_up',            $Tv)
  voldown   = @('media_player', 'volume_down',          $Tv)
}
# TV volume 0-100 (webOS volume_level 0..1); -1 = unknown (TV off)
function Get-TvVolume {
  $a = Get-Access
  if (-not $a) { return -1 }
  try {
    $wc = New-Client; $wc.Headers['Authorization'] = "Bearer $a"
    $s = $wc.DownloadString("$HA/api/states/$Tv") | ConvertFrom-Json
    if ($null -eq $s.attributes.volume_level) { return -1 }
    return [int][math]::Round([double]$s.attributes.volume_level * 100)
  } catch { return -1 }
}
# HA polls Spotify only every 30 s; ask for fresh data more often while music plays
$script:lastRefresh = [datetime]::MinValue
function Refresh-Spotify { [void](Call-Service 'homeassistant' 'update_entity' $Entity); $script:lastRefresh = Get-Date }

# Is a soundbar restart coming or running (own script that switches the TV off and on, setup.json ha.soundbar_*)? True from
# the moment the automation waits for the starting TV until the TV is back on, so the launcher can announce it in time.
$SoundbarTpl = 'false'
if ($Setup.ha.soundbar_script) {
  $ss = $Setup.ha.soundbar_script; $sa = $Setup.ha.soundbar_automation
  $SoundbarTpl = "(is_state('$ss','on') and not (states('$Tv') not in ['off','unavailable','unknown'] and as_timestamp(states['$Tv'].last_changed,0) > as_timestamp(state_attr('$ss','last_triggered'),0)))"
  if ($sa) { $SoundbarTpl += " or ((state_attr('$sa','current') or 0) > 0 and as_timestamp(state_attr('$sa','last_triggered'),0) > as_timestamp(state_attr('$ss','last_triggered'),0))" }
}
$script:soundbar = $false

function Poll {
  $a = Get-Access
  if (-not $a -or -not $Setup.done) { $script:stateJson = $null; Set-Awake $false; return }
  try {
    $wc = New-Client
    $wc.Headers['Authorization'] = "Bearer $a"
    $script:stateJson = $(if ($Entity) { $wc.DownloadString("$HA/api/states/$Entity") } else { $null })
    if (-not $Entity) { [void]$wc.DownloadString("$HA/api/") }
    # clock difference HA -> this PC (ms), so the page can place HA timestamps on its own clock
    try { $script:skewMs = [int]([DateTime]::Parse($wc.ResponseHeaders['Date']).ToUniversalTime() - [DateTime]::UtcNow).TotalMilliseconds } catch { }
    # TV on this PC, or the Spotify / Couch scene just started -> make sure the screen is awake
    try {
      $wt = New-Client
      $wt.Headers['Authorization'] = "Bearer $a"
      $wt.Headers['Content-Type'] = 'application/json'
      $q = { param($t) "{{ " + $t + " }}" }
      $txt = @("is_state('$Tv','on') and state_attr('$Tv','source') == $(ConvertTo-Json $TvInput)", "states('script.$($Scenes.music)')", "states('script.$($Scenes.couch)')",
        "states('script.$($Scenes.gaming)')", "states('script.$($Scenes.off)')", "states('$Tv')", "state_attr('$Tv','source')",
        "(states.weather | map(attribute='state') | list + [''])[0]", "states('script.$($Scenes.anime)')", "states('script.$($Scenes.youtube)')", $SoundbarTpl | ForEach-Object { & $q $_ }) -join '|'
      $tpl = @{ template = $txt } | ConvertTo-Json -Compress
      $parts = $wt.UploadString("$HA/api/template", $tpl).Split('|')
      $script:tvState = $parts[5]; $script:tvSource = $parts[6]; $script:weather = $parts[7]; $script:soundbar = ($parts[10] -eq 'True'); $script:haAt = Get-Date
      $now = @{ hdmi4 = ($parts[0] -eq 'True'); spotify = $parts[1]; couch = $parts[2]; gaming = $parts[3]; feierabend = $parts[4]; anime = $parts[8]; youtube = $parts[9] }
      if ($now.gaming -eq 'on' -and $script:prevWake.gaming -ne 'on') { Start-Gaming }
      if ($now.feierabend -eq 'on' -and $script:prevWake.feierabend -ne 'on') { Stop-Gaming }
      if ($now.anime -eq 'on' -and $script:prevWake.anime -ne 'on') { Start-Anime }
      if ($now.youtube -eq 'on' -and $script:prevWake.youtube -ne 'on') { Start-YouTube }
      if ($now.hdmi4 -and -not $script:prevWake.hdmi4) { Wake-Display 'TV switched to this PC' }
      elseif ($now.spotify -eq 'on' -and $script:prevWake.spotify -ne 'on') { Wake-Display 'Spotify scene started' }
      elseif ($now.couch -eq 'on' -and $script:prevWake.couch -ne 'on') { Wake-Display 'Couch scene started' }
      # Spotify scene (Alexa or tile): show the Now Playing view at once, not only when playback starts ~40 s later
      if ($now.spotify -eq 'on' -and $script:prevWake.spotify -ne 'on') { Show-NowPlaying 'Spotify scene started' }
      $script:prevWake = $now
    } catch { Log "wake check failed: $_" }

    if (-not $script:stateJson) { return }
    $s = $script:stateJson | ConvertFrom-Json
    $playing = ($s.state -eq 'playing') -and ($s.attributes.source -eq $Device)
    Set-Awake $playing
    if ($playing) {
      $script:lastPlayAt = Get-Date
      if (((Get-Date) - $script:lastRefresh).TotalSeconds -ge 10) { Refresh-Spotify }
      if (-not $script:lastPlaying) { Show-NowPlaying 'playback started' }
    } elseif (((Get-Date) - $script:lastPlayAt).TotalMinutes -ge 10 -and (Kiosk-Running)) {
      Hide-Kiosk
    }
    $script:lastPlaying = $playing
  } catch { $script:access = $null; Set-Awake $false; Log "poll failed: $_" }
}

# the gaming PC reachable? Checked every 2 s next to the poll instead of inside every /ha/status request (2026-11-17), so a
# status request never waits for the TCP probe (up to 400 ms) and the single-threaded loop stays quick.
$script:gamepc = $false
function Update-GamePc { $script:gamepc = [bool](Host-Up) }

function Send($ctx, [int]$code, [string]$type, [byte[]]$bytes) {
  $res = $ctx.Response
  $res.StatusCode = $code
  $res.ContentType = $type
  $res.Headers['Cache-Control'] = 'no-store'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.Close()
}
function Send-Text($ctx, [int]$code, [string]$type, [string]$text) {
  Send $ctx $code $type ([Text.Encoding]::UTF8.GetBytes($text))
}
function Redirect($ctx, [string]$url) {
  $ctx.Response.StatusCode = 302
  $ctx.Response.RedirectLocation = $url
  $ctx.Response.Close()
}

function Handle($ctx) {
  $path = $ctx.Request.Url.AbsolutePath
  switch ($path) {
    '/' {
      Send $ctx 200 'text/html; charset=utf-8' ([IO.File]::ReadAllBytes((Join-Path $Root 'index.html')))
    }
    '/auth/start' {
      $u = "$HA/auth/authorize?response_type=code&client_id=" + [uri]::EscapeDataString($Base) +
           "&redirect_uri=" + [uri]::EscapeDataString($Base + 'auth/callback') + "&state=couchos"
      Redirect $ctx $u
    }
    '/auth/callback' {
      $code = $ctx.Request.QueryString['code']
      try {
        $t = Post-Token ("grant_type=authorization_code&client_id=" + [uri]::EscapeDataString($Base) + "&code=" + [uri]::EscapeDataString($code))
        Save-Refresh $t.refresh_token
        $script:access = $t.access_token
        $script:accessExp = (Get-Date).AddSeconds([int]$t.expires_in - 60)
        Log 'signed in to Home Assistant'
        if ($Setup.done) { Redirect $ctx $Base }
        else { Send-Text $ctx 200 'text/html; charset=utf-8' '<!doctype html><title>Couch OS</title><body style="margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:#0b0a09;color:#eee6da;font:400 22px Segoe UI"><h1 style="font-weight:600">Signed in</h1><p>You can close this window and go back to the Couch OS setup.</p>' }
      } catch {
        Log "code exchange failed: $_"
        Send-Text $ctx 500 'text/plain; charset=utf-8' 'Sign-in failed. Reload the page and try again.'
      }
    }
    '/state' {
      $authed = [bool](Load-Refresh)
      $st = if ($script:stateJson) { $script:stateJson } else { 'null' }
      Send-Text $ctx 200 'application/json; charset=utf-8' ("{`"authed`":" + $authed.ToString().ToLower() + ",`"device`":`"$Device`",`"skew`":" + [int]$script:skewMs + ",`"state`":" + $st + "}")
    }
    # ---- Couch OS launcher (Phase 2): run a scene script, status for the dots, open Now Playing ----
    '/ha/run' {
      $n = [string]$ctx.Request.QueryString['script']
      if ($n -notmatch ('^' + [regex]::Escape($Setup.ha.prefix) + '[a-z0-9_]+$')) { Send-Text $ctx 400 'text/plain' 'bad script'; break }
      $ok = Call-Service 'script' 'turn_on' "script.$n"
      Log "launcher: script.$n -> $ok"
      Send-Text $ctx ($(if ($ok) { 200 } else { 502 })) 'text/plain' ($(if ($ok) { 'ok' } else { 'failed' }))
    }
    '/ha/status' {
      $haOk = ($script:haAt -and ((Get-Date) - $script:haAt).TotalSeconds -lt 15)
      $o = [ordered]@{ ha = [bool]$haOk; tv = $script:tvState; source = $script:tvSource; weather = $script:weather; gamepc = $script:gamepc; open_seq = $script:openSeq; soundbar = [bool]($haOk -and $script:soundbar); spotify = $null }
      if ($script:stateJson) {
        try {
          $s = $script:stateJson | ConvertFrom-Json
          $o.spotify = [ordered]@{ state = $s.state; title = $s.attributes.media_title; artist = $s.attributes.media_artist; source = $s.attributes.source }
        } catch { }
      }
      Send-Text $ctx 200 'application/json; charset=utf-8' ($o | ConvertTo-Json -Compress)
    }
    '/open' {
      # launcher "Musik" tile: show the Now Playing screen now (and do not idle-close it right away)
      $script:lastPlayAt = Get-Date
      Send-Text $ctx 200 'text/plain' 'ok'
      Show-NowPlaying '/open'
    }
    '/close' {
      # leave the screen (Esc / controller B); music keeps playing, screen reopens on the next playback start
      Send-Text $ctx 200 'text/plain' 'closing'
      Hide-Kiosk
    }
    '/cmd' {
      $c = $Commands[[string]$ctx.Request.QueryString['a']]
      if (-not $c) { Send-Text $ctx 400 'text/plain' 'unknown command'; break }
      $ok = Call-Service $c[0] $c[1] $c[2]
      if ($c[2] -eq $Entity) { Start-Sleep -Milliseconds 700; Refresh-Spotify; Poll }
      # volume (2026-11-17): answer "ok <level>" with the TV's new volume, so the launcher can show it (MPV on-screen)
      $txt = if ($ok) { 'ok' } else { 'failed' }
      if ($ok -and $c[2] -eq $Tv) { $v = Get-TvVolume; if ($v -ge 0) { $txt = "ok $v" } }
      Send-Text $ctx ($(if ($ok) { 200 } else { 502 })) 'text/plain' $txt
    }
    '/cover' {
      try {
        $s = $script:stateJson | ConvertFrom-Json
        $pic = $s.attributes.entity_picture
        if (-not $pic) { throw 'no picture' }
        $wc = New-Client
        $bytes = $wc.DownloadData("$HA$pic")
        $type = $wc.ResponseHeaders['Content-Type']
        if (-not $type) { $type = 'image/jpeg' }
        Send $ctx 200 $type $bytes
      } catch { Send-Text $ctx 404 'text/plain' 'no cover' }
    }
    default { Send-Text $ctx 404 'text/plain' 'not found' }
  }
}

# Only one instance
$mutex = New-Object Threading.Mutex($false, 'Global\CouchOS-NowPlaying')
if (-not $mutex.WaitOne(0)) { exit }

$listener = New-Object Net.HttpListener
$listener.Prefixes.Add($Base)
$listener.Start()
Log 'server started'

# First run: open the page so the user can sign in to Home Assistant at the TV
if ($Setup.done -and -not (Load-Refresh)) { Show-Kiosk }

$pending = $listener.GetContextAsync()
$nextPoll = Get-Date
while ($true) {
  if ($pending.Wait(250)) {
    try { Handle $pending.Result } catch { Log "request failed: $_" }
    $pending = $listener.GetContextAsync()
  }
  if ($script:cursorAt -and (Get-Date) -ge $script:cursorAt[0]) {
    Hide-Cursor
    $script:cursorAt = if ($script:cursorAt.Count -gt 1) { @($script:cursorAt[1..($script:cursorAt.Count - 1)]) } else { $null }
  }
  if ((Get-Date) -ge $nextPoll) {
    $nextPoll = (Get-Date).AddSeconds(2)
    Poll
    try { Update-GamePc } catch { }
    try { Gaming-Tick } catch { Log "gaming tick failed: $_" }
    try { Anime-Tick } catch { Log "anime tick failed: $_" }
  }
}
