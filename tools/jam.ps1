# Couch OS - Spotify Jam through the Spotify desktop app's own buttons (2026-11-23, reworked 2026-11-26).
# Spotify has no API for Jam, so this drives the desktop app with Windows UI Automation. Everything happens inside
# Spotify's window, parked off-screen by the launcher (main.rs "jam"; NOT minimized: a minimized Chromium window
# stops updating its UI Automation tree), which also takes the front back if Spotify jumps forward.
# While a Jam runs, Spotify's right panel shows the Jam in its Queue tab: title "<host>'s Jam", "In this Jam" (opens
# the member list: name + role), Invite, End, "Copy link", and the queue rows; a row someone added carries a link to
# that person's profile (.../user/<id>). Found with a live Jam on 2026-11-26 (Spotify 1.3.9).
#   -Action start   start a Jam (or reuse the running one) -> {"ok":true,"link":"https://..."}
#   -Action end     end the running Jam (also confirms "End Jam" in Spotify's dialog)
#   -Action state   {"ok":true,"active":true,"host":"..","members":[{"name":"..","role":"Host"}],"now":{"title":"..","by":"<user id>"},"from":".."}
#                   -Members also opens the member list (else members = the avatars on the "In this Jam" button)
#   -Action probe   open the device picker, log every named element, close it again (presses nothing inside)
# Output: one JSON line on stdout. Log: <home>\logs\jam.log (state is not logged). ASCII only (PowerShell 5.1
# reads this file as ANSI). Do not use $A, $S, $T, $C as local names (PowerShell names ignore case).
param([ValidateSet('start', 'end', 'state', 'probe')][string]$Action = 'probe', [switch]$Members)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]; $S = [System.Windows.Automation.TreeScope]
$T = [System.Windows.Automation.Condition]::TrueCondition
$C = [System.Windows.Automation.PropertyCondition]
. (Join-Path $PSScriptRoot '_setup.ps1')
$LOG = Join-Path $Setup.home 'logs\jam.log'

# names Spotify uses (English and German UI); widen these if Spotify renames a button (jam.log lists what it saw)
$RX_START = '^(Listen with friends anywhere|Start a Jam|Jam starten|Mit Freunden .*h.ren.*)$'
$RX_INVITE = '^(Invite|Invite friends|Einladen|Freunde einladen|Share|Teilen|Share Jam|Jam teilen)$'
$RX_COPY = '^(Copy link|Copy Jam link|Link kopieren|Jam-Link kopieren)$'
$RX_END = '^(End|End Jam|Beenden|Jam beenden)$'
$RX_MEMBERS = '^(In this Jam|In diesem Jam|Im Jam)$'
$RX_BACK = '^(Back to queue|Zur.ck zur Warteschlange)$'
$RX_TITLE = '^(.+?)[\u2019'']s? Jam$|^Jam von (.+)$'
$RX_NOW = '^(Now playing|L.uft gerade|Wird gerade gespielt)$'
$RX_QUEUE = '^(Queue|Warteschlange)$'
$RX_FROM = '^(Next from|Playing from|Als N.chstes aus|Wiedergabe aus|Als N.chstes von):\s*(.+)$'   # the queue's context line
$RX_HERE = "^(This computer|Dieser Computer|$env:COMPUTERNAME)$"
$RX_LINK = 'https://(spotify\.link/[A-Za-z0-9]+|open\.spotify\.com/socialsession/[A-Za-z0-9?=&_.-]+)'
$RX_USER = '/user/([A-Za-z0-9._-]+)'

function Write-Log($m) { if ($Action -eq 'state') { return }; try { Add-Content $LOG ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + " $Action $m") -Encoding UTF8 } catch {} }
function Exit-Json($o) { $j = $o | ConvertTo-Json -Compress -Depth 5; Write-Log $j; Write-Output $j; exit 0 }
function Get-All($el) { $el.FindAll($S::Descendants, $T) }
function Get-Kids($el) { $el.FindAll($S::Children, $T) }
function Get-Type($e) { $e.Current.ControlType.ProgrammaticName.Replace('ControlType.', '') }
function Find-Named($el, $rx, $type) {
  foreach ($e in (Get-All $el)) { $c = $e.Current
    if ($c.Name -match $rx -and (-not $type -or $c.ControlType.ProgrammaticName -eq $type)) { return $e } }
  $null
}
# fast lookup in the big main window: exact names, one control type (UI Automation filters inside Spotify)
function Find-Exact($el, [string[]]$names, $ctype) {
  $tc = New-Object $C ($A::ControlTypeProperty, $ctype)
  foreach ($n in $names) {
    $and = New-Object System.Windows.Automation.AndCondition((New-Object $C ($A::NameProperty, $n)), $tc)
    $e = $el.FindFirst($S::Descendants, $and); if ($e) { return $e }
  }
  $null
}
function Find-Id($el, $id) { $el.FindFirst($S::Descendants, (New-Object $C ($A::AutomationIdProperty, $id))) }
function Invoke-Element($e) {
  foreach ($pat in [System.Windows.Automation.InvokePattern]::Pattern, [System.Windows.Automation.TogglePattern]::Pattern,
                   [System.Windows.Automation.SelectionItemPattern]::Pattern) {
    $o = $null
    if ($e.TryGetCurrentPattern($pat, [ref]$o)) {
      if ($o -is [System.Windows.Automation.InvokePattern]) { $o.Invoke() }
      elseif ($o -is [System.Windows.Automation.TogglePattern]) { $o.Toggle() }
      else { $o.Select() }
      return $true
    }
  }
  $false
}
function Get-Value($e) { $o = $null; if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$o)) { return $o.Current.Value }; '' }
function Find-Link($el) {
  foreach ($e in (Get-All $el)) {
    $txt = $e.Current.Name + ' ' + (Get-Value $e)
    if ($txt -match $RX_LINK) { return $Matches[0] }
  }
  $null
}
function Wait-For($sb, $ms) { $sw = [Diagnostics.Stopwatch]::StartNew(); while ($sw.ElapsedMilliseconds -lt $ms) { $r = & $sb; if ($r) { return $r }; Start-Sleep -Milliseconds 250 }; $null }
function Get-Names($el) { (Get-All $el | ForEach-Object { $c = $_.Current; if ($c.Name) { (Get-Type $_) + ':' + $c.Name } }) -join ' ; ' }

$p = Get-Process Spotify -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { Exit-Json @{ ok = $false; error = 'nospotify' } }
$root = $A::FromHandle($p.MainWindowHandle)
$BTN = [System.Windows.Automation.ControlType]::Button

# Spotify's right panel (Queue / Now playing view / member list); $null when it is closed
function Get-Panel { Find-Id $root 'Desktop_PanelContainer_Id' }
# make the right panel show the Queue tab (where the Jam lives); returns the queue tab's content or $null
function Show-Queue {
  for ($i = 0; $i -lt 4; $i++) {
    $pn = Get-Panel
    if ($pn -and $pn.Current.Name -match $RX_QUEUE) {
      $back = Find-Named $pn $RX_BACK 'ControlType.Button'      # member list open -> back to the queue
      if ($back) { Invoke-Element $back | Out-Null; Start-Sleep -Milliseconds 500; continue }
      $qp = Find-Id $pn 'queue-panel'
      if ($qp) { return $qp }
      $tab = Find-Id $pn 'queue-tab'                             # "Recently played" tab open
      if ($tab) { Invoke-Element $tab | Out-Null; Start-Sleep -Milliseconds 500; continue }
    }
    # closed or another panel (Now playing view): the Queue button in the player bar switches to the queue
    $qb = Find-Exact $root @('Queue', 'Warteschlange') $BTN
    if (-not $qb) { return $null }
    Invoke-Element $qb | Out-Null; Start-Sleep -Milliseconds 800
  }
  $null
}
function Get-JamTitle($qp) {
  foreach ($e in (Get-Kids $qp)) { if ((Get-Type $e) -eq 'Text' -and $e.Current.Name -match $RX_TITLE) { return $e } }
  $null
}
function Get-JamHost($t) { if ($t -and $t.Current.Name -match $RX_TITLE) { if ($Matches[1]) { return $Matches[1] }; return $Matches[2] }; '' }
# the rows of one of the queue's lists ("Now playing", "Next in queue"): title + who added it (a profile link)
function Get-Rows($grid) {
  $rows = @()
  if (-not $grid) { return $rows }
  foreach ($it in (Get-Kids $grid)) {
    # a row Spotify re-renders while we read it throws ElementNotAvailable: skip that row, not the whole state
    try {
      $by = ''; $artists = @()
      foreach ($e in (Get-All $it)) {
        if ((Get-Type $e) -ne 'Hyperlink') { continue }
        $v = Get-Value $e
        if ($v -match $RX_USER) { $by = $Matches[1] } elseif ($v -match '/artist/' -and $e.Current.Name) { $artists += $e.Current.Name }
      }
      $rows += @{ title = $it.Current.Name; artist = ($artists -join ', '); by = $by }
    } catch {}
  }
  $rows
}
# the member list ("In this Jam" panel): one group per person with a row button "<name> <role>"
function Read-Members($qp) {
  $mb = Find-Named $qp $RX_MEMBERS 'ControlType.Button'
  if (-not $mb) { return $null }
  Invoke-Element $mb | Out-Null
  $pn = Wait-For { $x = Get-Panel; if ($x -and (Find-Named $x $RX_BACK 'ControlType.Button')) { $x } } 3000
  $list = @()
  if ($pn) {
    foreach ($g in (Get-All $pn)) {
      if ((Get-Type $g) -ne 'Group' -or -not $g.Current.Name) { continue }
      $row = Get-Kids $g | Where-Object { (Get-Type $_) -eq 'Button' -and $_.Current.ClassName -match 'list-row__on-click' } | Select-Object -First 1
      if (-not $row) { continue }
      $name = $g.Current.Name; $role = $row.Current.Name
      $role = if ($role.StartsWith($name)) { $role.Substring($name.Length).Trim() } else { '' }
      $list += @{ name = $name; role = $role }
    }
  }
  , $list
}
# avatars on the "In this Jam" button (quick, no panel switch)
function Read-Avatars($qp) {
  $mb = Find-Named $qp $RX_MEMBERS 'ControlType.Button'
  if (-not $mb) { return , @() }
  , @(Get-Kids $mb | Where-Object { $_.Current.Name } | ForEach-Object { @{ name = $_.Current.Name; role = '' } })
}

if ($Action -eq 'state') {
  try {
    $qp = Show-Queue
    if (-not $qp) { Exit-Json @{ ok = $true; active = $false } }
    $title = Get-JamTitle $qp
    if (-not $title) { Exit-Json @{ ok = $true; active = $false } }
    $jamHost = Get-JamHost $title
    $ms = $null
    if ($Members) { $ms = Read-Members $qp; $qp = Show-Queue }
    if (-not $ms -or -not $qp) { if (-not $qp) { $qp = Show-Queue }; $ms = Read-Avatars $qp }
    $now = $null; $from = ''
    foreach ($g in (Get-Kids $qp)) {
      $ty = Get-Type $g
      if ($ty -eq 'DataGrid' -and $g.Current.Name -match $RX_NOW) { $now = (Get-Rows $g) | Select-Object -First 1 }
      elseif ($ty -eq 'Text' -and $g.Current.Name -match $RX_FROM) { $from = $Matches[2].Trim() }
    }
    # from = the playlist/album the host plays ("Next from: Shoegaze Mix"); songs from it have no "added by" link
    Exit-Json @{ ok = $true; active = $true; host = $jamHost; members = @($ms); full = [bool]$Members; now = $now; from = $from }
  } catch { Exit-Json @{ ok = $false; error = 'exception'; detail = "$_" } }
}

if ($Action -eq 'end') {
  try {
    $qp = Show-Queue
    $e = if ($qp) { Find-Named $qp $RX_END 'ControlType.Button' } else { $null }
    if (-not $e) { $n = if ($qp) { Get-Names $qp } else { 'no queue panel' }; Exit-Json @{ ok = $false; error = 'nojam'; names = $n } }
    Invoke-Element $e | Out-Null
    # Spotify asks "Are you sure you want to end the Jam for everyone?" in a dialog of the main window
    $ok = Wait-For { Find-Exact $root @('End Jam', 'Jam beenden') $BTN } 3000
    if ($ok) { Invoke-Element $ok | Out-Null }
    $gone = Wait-For { $x = Show-Queue; if (-not $x -or -not (Get-JamTitle $x)) { 'gone' } } 4000
    if ($gone) { Exit-Json @{ ok = $true } }
    Exit-Json @{ ok = $false; error = 'stillrunning' }
  } catch { Exit-Json @{ ok = $false; error = 'exception'; detail = "$_" } }
}

# Clipboard with retries (2026-11-29): another program (often Spotify itself, right after "Copy link") can hold the
# clipboard open for a moment, and Get-/Set-Clipboard then throw "Requested Clipboard operation did not succeed".
# That exception used to fail the whole start although the Jam was running (jam.log 2026-11-28 20:40 / 22:49).
function Get-Clip { for ($i = 0; $i -lt 15; $i++) { try { return (Get-Clipboard -Raw) } catch { Start-Sleep -Milliseconds 120 } }; $null }
function Set-Clip($v) { for ($i = 0; $i -lt 15; $i++) { try { Set-Clipboard -Value $v; return $true } catch { Start-Sleep -Milliseconds 120 } }; $false }
# the invite link: "Copy link" in the Jam banner of the queue (else Invite -> Copy link), read from the clipboard
function Get-InviteLink {
  $link = $null
  $old = Get-Clip
  try {
    Set-Clip ' ' | Out-Null
    $qp = Show-Queue
    $cp = if ($qp) { Find-Named $qp $RX_COPY 'ControlType.Button' } else { $null }
    if (-not $cp) {
      $inv = if ($qp) { Find-Named $qp $RX_INVITE 'ControlType.Button' } else { Find-Named $root $RX_INVITE 'ControlType.Button' }
      if ($inv) { Invoke-Element $inv | Out-Null; $cp = Wait-For { Find-Named $root $RX_COPY $null } 2000 }
    }
    if ($cp) { Invoke-Element $cp | Out-Null }
    $link = Wait-For { $c = Get-Clip; if ($c -match $RX_LINK) { $Matches[0] } } 4000
    if (-not $link) { $link = Find-Link $root }
  } catch { Write-Log "link: $_" }
  finally { if ($null -ne $old -and $old -ne '') { Set-Clip $old | Out-Null } }
  $link
}
# "Auto-invite people nearby to a Jam" (device picker, under the current device; AutomationId jam.broadcasting):
# Spotify only offers the Jam to phones on the same Wi-Fi when it is on. Found off on 2026-11-29 ("friends on the
# Wi-Fi get no invite"). Returns on | was-on | missing | failed.
function Enable-AutoInvite($pn) {
  $cb = Find-Id $pn 'jam.broadcasting'
  if (-not $cb) { $cb = Find-Named $pn '^(Auto-invite people nearby to a Jam|.*in der N.he.*Jam.*)$' 'ControlType.CheckBox' }
  if (-not $cb) { return 'missing' }
  $o = $null
  if (-not $cb.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$o)) { return 'failed' }
  if ($o.Current.ToggleState -eq 'On') { return 'was-on' }
  $o.Toggle(); Start-Sleep -Milliseconds 400
  if ($o.Current.ToggleState -eq 'On') { 'on' } else { 'failed' }
}

if ($Action -eq 'start') {
  # a Jam already runs (its title is in the queue): just fetch the link again
  $qp = $null; try { $qp = Show-Queue } catch {}
  if ($qp -and (Get-JamTitle $qp)) {
    $link = Get-InviteLink
    if ($link) { Exit-Json @{ ok = $true; link = $link; reused = $true } }
  }
}

# device picker: start the Jam from there (only when this PC plays) and the probe
$btn = Find-Exact $root @('Connect to a device') $BTN
if (-not $btn) { $btn = Find-Named $root '^Connect to a device$|^Mit einem Ger.t verbinden$' 'ControlType.Button' }
if (-not $btn) { Exit-Json @{ ok = $false; error = 'nopicker' } }
$tp = $btn.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
if ($tp.Current.ToggleState -ne 'On') { $tp.Toggle() }
$panel = Wait-For { Find-Named $root '^(Connect to a device|Mit einem Ger.t verbinden)$' 'ControlType.Group' } 4000
# always leave the picker closed
function Close-Picker { try { if ($tp.Current.ToggleState -eq 'On') { $tp.Toggle() } } catch {} }
if (-not $panel) { Close-Picker; Exit-Json @{ ok = $false; error = 'nopanel' } }

try {
  if ($Action -eq 'probe') { $n = Get-Names $panel; Close-Picker; Exit-Json @{ ok = $true; names = $n } }

  # the Jam belongs to the device that plays: only start it when this mini-PC is Spotify's current device
  $cur = Find-Named $panel '^(Current device|Aktuelles Ger.t)$' 'ControlType.Group'
  $curName = if ($cur) { (Get-All $cur | Where-Object { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' } | Select-Object -First 1).Current.Name } else { '' }
  if ($curName -and $curName -notmatch $RX_HERE) { Close-Picker; Exit-Json @{ ok = $false; error = 'elsewhere'; device = $curName } }
  $st = Find-Named $panel $RX_START 'ControlType.Button'
  if (-not $st) { $n = Get-Names $panel; Close-Picker; Exit-Json @{ ok = $false; error = 'nostart'; names = $n } }
  $near = try { Enable-AutoInvite $panel } catch { 'failed' }
  Write-Log "auto-invite nearby: $near"
  Invoke-Element $st | Out-Null
  Write-Log "pressed '$($st.Current.Name)'"
  if ($near -eq 'missing' -or $near -eq 'failed') {
    # the checkbox may only show once the Jam runs: look again in the picker, which is still open
    $again = Wait-For { $r = try { Enable-AutoInvite $panel } catch { 'failed' }; if ($r -ne 'missing') { $r } } 2500
    Write-Log "auto-invite nearby after start: $(if ($again) { $again } else { 'missing' })"
  }
  Close-Picker
  # Spotify opens the Jam in its queue panel; wait for its title, then take the link
  $ok = Wait-For { $x = $null; try { $x = Show-Queue } catch {}; if ($x -and (Get-JamTitle $x)) { $x } } 10000
  $link = if ($ok) { Get-InviteLink } else { $null }
  if (-not $link) { $n = if ($ok) { Get-Names $ok } else { 'no Jam in the queue panel' }
    Exit-Json @{ ok = $false; error = 'nolink'; started = [bool]$ok; names = $n } }
  Exit-Json @{ ok = $true; link = $link }
} catch {
  Close-Picker
  Exit-Json @{ ok = $false; error = 'exception'; detail = "$_" }
}
