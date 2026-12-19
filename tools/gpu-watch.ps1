# Couch OS GPU watch (task "Couch OS GPU Watch", every 5 min, TV session).
# A graphics driver update or GPU reset kills the launcher's WebView2 GPU process. WebView2 starts
# a new one (flag --gpu-recent-crash-count >= 1), but the launcher's canvases (wallpapers, music
# visualizer, rain) stay blank. This script spots that and restarts the launcher as soon as nobody
# uses the TV (HA says TV off, no MPV, no Moonlight). At most one restart per 30 minutes.
#   -Check   only report what it sees and what it would do; never restarts.
#   -Force   restart now if broken, even when the TV is on (manual use only).
param([switch]$Check, [switch]$Force)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_setup.ps1')
$Exe   = Join-Path (Split-Path $PSScriptRoot) 'couchos-launcher.exe'
$Log   = Join-Path $Setup.home 'logs\gpu-watch.log'
$State = Join-Path $Setup.home 'logs\gpu-watch.json'
function Log($m) { $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m; if ($Check) { $line } else { Add-Content $Log $line -Encoding ascii } }
function Save($s) { $s | ConvertTo-Json | Set-Content $State -Encoding ascii }

$st = @{ pid = 0; detected = ''; lastRestart = ''; waitLogged = '' }
if (Test-Path $State) { try { $j = Get-Content $State -Raw | ConvertFrom-Json; foreach ($k in @('pid','detected','lastRestart','waitLogged')) { if ($j.$k) { $st[$k] = $j.$k } } } catch {} }

function Get-GpuState {
  $l = Get-Process couchos-launcher -EA SilentlyContinue | Select-Object -First 1
  if (-not $l) { return $null }
  $all = @(Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'")
  $b = $all | Where-Object { $_.ParentProcessId -eq $l.Id -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
  if (-not $b) { return [pscustomobject]@{ Launcher = $l; Browser = $null; Broken = $false; Why = 'no WebView2 yet' } }
  $g = @($all | Where-Object { $_.ParentProcessId -eq $b.ProcessId -and $_.CommandLine -match '--type=gpu-process' })
  $crash = 0; $late = $false
  foreach ($p in $g) {
    if ($p.CommandLine -match '--gpu-recent-crash-count=(\d+)') { $crash = [Math]::Max($crash, [int]$matches[1] - $(if ($p.CommandLine -match '--disable-direct-composition(\s|$)') { 1 } else { 0 })) }
    if ($p.CreationDate -gt $b.CreationDate.AddSeconds(90)) { $late = $true }
  }
  $age = ((Get-Date) - $b.CreationDate).TotalSeconds
  $why = @()
  if ($crash -ge 1) { $why += "gpu-recent-crash-count=$crash" }
  if ($late) { $why += 'GPU process restarted after launcher start' }
  if ($g.Count -eq 0 -and $age -gt 60) { $why += 'no GPU process' }
  [pscustomobject]@{ Launcher = $l; Browser = $b; Broken = ($why.Count -gt 0); Why = ($(if ($why) { $why -join ', ' } else { 'ok' })) }
}

function Get-Busy {
  $r = @()
  foreach ($n in @('mpv', 'Moonlight')) { if (Get-Process $n -EA SilentlyContinue) { $r += "$n running" } }
  if (-not $Setup.ha.enabled) { return ($r -join ', ') }
  try { $s = Invoke-RestMethod -Uri 'http://localhost:8099/ha/status' -TimeoutSec 5 } catch { return 'Now Playing service unreachable' }
  if (-not $s.ha) { $r += 'Home Assistant unknown' }
  if ($s.tv -ne 'off') { $r += "TV $($s.tv)" }
  $r -join ', '
}

$g = Get-GpuState
if (-not $g) { if ($Check) { 'launcher not running - nothing to do' }; exit }
if ($Check) { "launcher pid $($g.Launcher.Id) since $($g.Launcher.StartTime): $($g.Why)"; "busy: $(Get-Busy)" }
if (-not $g.Broken) { exit }

if ([int]$st.pid -ne $g.Launcher.Id) {
  $st.pid = $g.Launcher.Id; $st.detected = (Get-Date).ToString('s'); $st.waitLogged = ''
  Log "GPU reset detected in launcher pid $($g.Launcher.Id): $($g.Why)"
  if (-not $Check) { Save $st }
}
if ($st.lastRestart -and ((Get-Date) - [datetime]$st.lastRestart).TotalMinutes -lt 30 -and -not $Force) { Log 'restart skipped: last restart less than 30 min ago'; exit }

$busy = Get-Busy
if ($busy -and -not $Force) {
  if (-not $st.waitLogged) { Log "waiting, TV in use: $busy"; $st.waitLogged = (Get-Date).ToString('s'); if (-not $Check) { Save $st } }
  exit
}
if ($Check) { 'would restart the launcher now'; exit }

Log "restarting launcher pid $($g.Launcher.Id) ($(if ($busy) { "forced, $busy" } else { 'TV not in use' }))"
Stop-Process -Id $g.Launcher.Id -Force; Start-Sleep 3
& (Join-Path $PSScriptRoot 'run-interactive.ps1') -Exe $Exe
Start-Sleep 10
$n = Get-GpuState
$st.lastRestart = (Get-Date).ToString('s'); $st.pid = $(if ($n) { $n.Launcher.Id } else { 0 }); $st.waitLogged = ''
Save $st
if ($n) { Log "launcher back: pid $($n.Launcher.Id), $($n.Why)" } else { Log 'ERROR: launcher did not come back' }
