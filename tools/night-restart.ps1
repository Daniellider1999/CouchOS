# Couch OS quiet restart: restarts this PC about once a week in the night, and only when nobody notices.
# Task "Couch OS Night Restart" asks every 15 min between 04:30 and 06:30, task "Couch OS Night Restart Check" looks after
# the next sign-in whether everything is back. Log: <home>\logs\night-restart.log
#   (no switch)  restart if one is due and nobody uses the TV or this PC
#   -Check       only say what it sees and what it would do; never restarts
#   -Now         restart now without waiting for the night, the week or the 30 min. Still refuses while something is in use
#   -After       the check after a restart (does nothing when this script did not restart the PC)
#   -Install     register both tasks, switched off      -On / -Off   switch them on or off (all three: as administrator)
# Needs Home Assistant (it knows whether the TV is off) and Windows signing in by itself.
param([switch]$Check, [switch]$Now, [switch]$After, [switch]$Install, [switch]$On, [switch]$Off)
$ErrorActionPreference = 'Stop'
$From = [timespan]'04:30'; $To = [timespan]'06:30'; $Days = 6.5; $TvOffMin = 30
$Tasks = 'Couch OS Night Restart', 'Couch OS Night Restart Check'
. (Join-Path $PSScriptRoot '_setup.ps1')
$Logs = Join-Path $Setup.home 'logs'
$Log = Join-Path $Logs 'night-restart.log'; $State = Join-Path $Logs 'night-restart.json'
$Quiet = Join-Path $Logs 'quiet-start'; $Notice = Join-Path $Logs 'night-notice.json'
function Log($m) { $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m; if ($Check) { $l } else { Add-Content $Log $l -Encoding ascii } }
function Web($u) { try { Invoke-RestMethod $u -TimeoutSec 5 } catch { $null } }

if ($Install) {
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $p = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Highest
  $cmd = '--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '"'
  $t1 = New-ScheduledTaskTrigger -Daily -At ([datetime]::Today + $From)
  $t1.Repetition = (New-ScheduledTaskTrigger -Once -At ([datetime]::Today) -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration ($To - $From)).Repetition
  $t2 = New-ScheduledTaskTrigger -AtLogOn -User $me; $t2.Delay = 'PT1M'
  $s = @{ AllowStartIfOnBatteries = $true; DontStopIfGoingOnBatteries = $true; MultipleInstances = 'IgnoreNew'; Disable = $true }
  Register-ScheduledTask $Tasks[0] -Force -Principal $p -Trigger $t1 -Settings (New-ScheduledTaskSettingsSet @s -ExecutionTimeLimit (New-TimeSpan -Minutes 5)) `
    -Action (New-ScheduledTaskAction conhost.exe $cmd) -Description 'Couch OS: restart this PC about once a week at night when nobody uses the TV (tools\night-restart.ps1)' | Out-Null
  Register-ScheduledTask $Tasks[1] -Force -Principal $p -Trigger $t2 -Settings (New-ScheduledTaskSettingsSet @s -ExecutionTimeLimit (New-TimeSpan -Minutes 20)) `
    -Action (New-ScheduledTaskAction conhost.exe ($cmd + ' -After')) -Description 'Couch OS: is everything back after the night restart? (tools\night-restart.ps1 -After)' | Out-Null
}
if ($On) { $Tasks | ForEach-Object { Enable-ScheduledTask $_ | Out-Null } }
if ($Off) { $Tasks | ForEach-Object { Disable-ScheduledTask $_ | Out-Null } }
if ($Install -or $On -or $Off) { Get-ScheduledTask $Tasks | ForEach-Object { "$($_.TaskName): $($_.State)" }; exit }

$Boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
$st = $null; if (Test-Path $State) { try { $st = Get-Content $State -Raw | ConvertFrom-Json } catch {} }
function Save($pending, $at) { @{ pending = $pending; at = $at } | ConvertTo-Json | Set-Content $State -Encoding ascii }

# ---------- after the restart: is everything back? ----------
if ($After) {
  if (-not $st -or -not $st.pending -or $Boot -lt [datetime]$st.at) { exit }
  Save $false $st.at
  $run = Join-Path $PSScriptRoot 'run-interactive.ps1'
  $np = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -EA SilentlyContinue).'CouchOS NowPlaying'
  $parts = @(
    @{ n = 'Couch OS'; ok = { [bool](Get-Process couchos-launcher -EA SilentlyContinue) }; fix = { & $run -Exe (Join-Path (Split-Path $PSScriptRoot) 'couchos-launcher.exe') } }
    @{ n = 'Now Playing'; ok = { [bool](Web 'http://localhost:8099/ha/status') }; fix = { if ($np -match '^(\S+)\s+(.+)$') { & $run -Exe $matches[1] -Arguments $matches[2] } } }
    @{ n = 'Home Assistant'; ok = { [bool](Web 'http://localhost:8099/ha/status').ha }; fix = {} })
  if ($Setup.anime.enabled) { $parts += @{ n = 'Seanime'; ok = { [bool](Web ($Setup.anime.seanime + '/api/v1/status')) }; fix = {
    $l = Get-ChildItem ([Environment]::GetFolderPath('Startup')) -Filter 'Seanime*.lnk' | Select-Object -First 1; if ($l) { & $run -Exe explorer.exe -Arguments ('"' + $l.FullName + '"') } } } }
  $t0 = Get-Date; $fixed = $false; $bad = @($parts)
  while ($bad.Count -and ((Get-Date) - $t0).TotalMinutes -lt 12) {
    Start-Sleep 10; $bad = @($bad | Where-Object { -not (& $_.ok) })
    if ($bad.Count -and -not $fixed -and ((Get-Date) - $t0).TotalMinutes -ge 5) {
      $fixed = $true; foreach ($b in $bad) { Log "$($b.n) is not back after 5 min, starting it"; try { & $b.fix } catch { Log "  $_" } }
    }
  }
  $s = Web 'http://localhost:8099/ha/status'; $sec = [int]((Get-Date) - $Boot).TotalSeconds
  if ($bad.Count) {
    $names = @($bad | ForEach-Object { $_.n }); Log ('PROBLEM: not back: ' + ($names -join ', '))
    [IO.File]::WriteAllText($Notice, (ConvertTo-Json -Compress @{ missing = $names }))   # the launcher shows it when the TV is on the next time
  } else { Log "all back $sec s after Windows started, TV $($s.tv)" }
  exit
}

# ---------- is anybody using something? ----------
function Get-Busy {
  $r = @()
  $names = @{ mpv = 'an episode'; Moonlight = 'a game stream'; ffmpeg = 'a video conversion'; cargo = 'a build'; msiexec = 'an installation' }
  foreach ($n in $names.Keys) { if (Get-Process $n -EA SilentlyContinue | Where-Object { $n -ne 'msiexec' -or $_.SessionId -ne 0 }) { $r += $names[$n] } }
  $s = Web 'http://localhost:8099/ha/status'
  if (-not $s -or -not $s.ha) { return @($r + 'Home Assistant unknown, so the TV is too') }
  if ($s.tv -ne 'off') { $r += "TV $($s.tv)" }
  else {
    try {
      $tv = & (Join-Path $PSScriptRoot 'ha.ps1') get $Setup.ha.tv | ConvertFrom-Json
      $min = [int]([datetimeoffset]::UtcNow - [datetimeoffset]::Parse($tv.last_changed, [Globalization.CultureInfo]::InvariantCulture)).TotalMinutes
      if ($min -lt $TvOffMin -and -not $Now) { $r += "TV off for only $min min" }
    } catch { $r += 'unknown how long the TV is off' }
  }
  if ($s.spotify.state -eq 'playing' -and ($s.spotify.local -or $s.spotify.source -eq $Setup.device)) { $r += 'music' }
  try {
    $f = Get-ChildItem $env:LOCALAPPDATA, $Setup.home -Filter launcher_api_token.txt -Recurse -Depth 3 -EA SilentlyContinue | Select-Object -First 1
    $q = Invoke-RestMethod http://localhost:8765/v1/status -TimeoutSec 5 -Headers @{ Authorization = 'Bearer ' + (Get-Content $f.FullName).Trim() }
    if ($q.active) { $r += "$($q.active) is open" }; if ($q.stream) { $r += 'a game stream' }
    if ($q.spotify.state -eq 'playing' -and $q.spotify.local) { $r += 'music' }
  } catch { Log 'note: the launcher does not answer' }
  # Remote Desktop, and somebody working over SSH (a tunnel alone does not count, nor does the shell this script runs in)
  if (@(quser 2>$null) -match 'rdp-tcp\S*\s+\d+\s+Acti') { $r += 'Remote Desktop' }
  $all = @(Get-CimInstance Win32_Process); $by = @{}; foreach ($p in $all) { $by[[int]$p.ProcessId] = $p }
  $mine = @(); $i = $PID; while ($i -and $by[[int]$i] -and $mine -notcontains $i) { $mine += [int]$i; $i = [int]$by[[int]$i].ParentProcessId }
  $ssh = @($all | Where-Object { $_.Name -eq 'sshd.exe' } | ForEach-Object { [int]$_.ProcessId })
  if ($all | Where-Object { $ssh -contains [int]$_.ParentProcessId -and $_.Name -notmatch '^(sshd|conhost)\.exe$' -and $mine -notcontains [int]$_.ProcessId }) { $r += 'somebody works over SSH' }
  try { if (Get-SmbOpenFile | Where-Object { $_.Path -match '\.(mkv|mp4|avi|m4v)$' }) { $r += 'another PC plays a video from here' } } catch {}
  if ($Setup.anime.enabled -and $Setup.anime.downloads) {
    try {
      $t = (Invoke-RestMethod ($Setup.anime.seanime + '/api/v1/settings') -TimeoutSec 5 -Headers @{ Origin = $Setup.anime.seanime }).data.torrent
      $b = "http://127.0.0.1:$($t.qbittorrentPort)"
      Invoke-WebRequest "$b/api/v2/auth/login" -Method Post -UseBasicParsing -SessionVariable ws -Headers @{ Referer = $b } -TimeoutSec 5 -Body @{ username = $t.qbittorrentUsername; password = $t.qbittorrentPassword } | Out-Null
      $l = Invoke-RestMethod "$b/api/v2/torrents/info" -WebSession $ws -TimeoutSec 5
      if (@($l) | Where-Object { $_.state -match '^(downloading|forcedDL|moving|checking)' }) { $r += 'a download' }
    } catch { Log 'note: qBittorrent does not answer' }
  }
  if (-not (Get-Reboot) -and (Get-Process TiWorker -EA SilentlyContinue)) { $r += 'Windows is installing something' }
  @($r | Select-Object -Unique)
}
function Get-Reboot { (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') }

$up = ((Get-Date) - $Boot).TotalDays; $wait = Get-Reboot
$why = $(if ($Now) { 'asked for' } elseif ($wait) { 'a Windows update waits for a restart' } elseif ($up -ge $Days) { "running for $([Math]::Round($up, 1)) days" } else { '' })
$time = (Get-Date).TimeOfDay; $night = $time -ge $From -and $time -le ($To + [timespan]'00:05')
$tried = $st -and $st.at -and ((Get-Date) - [datetime]$st.at).TotalHours -lt 20   # one try a night, whatever happens
if (-not $Setup.ha.enabled) { if ($Check -or $Now) { 'needs Home Assistant' }; exit }
if ($Check) {
  "running for $([Math]::Round($up, 1)) days, update waiting: $wait, due: $(if ($why) { $why } else { 'no' }), night: $night, tried already: $([bool]$tried)"
  $b = @(Get-Busy); if ($b.Count) { 'in use: ' + ($b -join ', ') } else { 'nothing in use' }
  if ($why -and $night -and -not $tried -and -not $b.Count) { 'would restart now' } else { 'would not restart now' }
  exit
}
if (-not $why -or (-not $Now -and (-not $night -or $tried))) { exit }
$busy = @(Get-Busy)
if ($busy.Count) { Log "waiting ($why): $($busy -join ', ')"; if ($Now) { 'not restarting: ' + ($busy -join ', ') }; exit }
Log "restarting: $why"
Remove-Item $Notice -EA SilentlyContinue
Save $true (Get-Date).ToString('s'); Set-Content $Quiet 'the launcher starts without animation and sound' -Encoding ascii
shutdown.exe /r /t 5 /d p:0:0 /c 'Couch OS quiet restart'
if ($LASTEXITCODE) { Log "ERROR: shutdown said $LASTEXITCODE"; Save $false (Get-Date).ToString('s'); Remove-Item $Quiet -EA SilentlyContinue }
