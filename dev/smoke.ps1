# First start on a clean Windows (GitHub Actions, or a test PC WITHOUT Couch OS: it installs and uninstalls it).
# Installs silently, checks that the setup opens, writes a minimal setup, checks that the home screen and the API work.
param([string]$Out = 'smoke')
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:LOCALAPPDATA 'CouchOS'
if (Test-Path (Join-Path $data 'setup.json')) { throw 'Couch OS is set up on this PC; this test would replace it' }
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

function Shot($name) {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $i = New-Object Drawing.Bitmap $b.Width, $b.Height
  $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0, 0, 0, 0, $i.Size)
  $i.Save((Join-Path (Resolve-Path $Out) "$name.png")); $g.Dispose(); $i.Dispose()
}
function Wait-Log($text, $seconds = 60) {
  for ($n = 0; $n -lt $seconds * 2; $n++) {
    $log = Join-Path $data 'launcher.log'
    if ((Test-Path $log) -and (Select-String -Path $log -SimpleMatch $text -Quiet)) { "ok: $text"; return }
    Start-Sleep -Milliseconds 500
  }
  if (Test-Path $log) { Get-Content $log }
  throw "not in the log after $seconds s: $text"
}
function Need($ok, $what) { if ($ok) { "ok: $what" } else { throw "failed: $what" } }

$setup = Get-ChildItem src-tauri\target\release\bundle\nsis\*.exe | Select-Object -First 1
Start-Process $setup.FullName -ArgumentList '/S' -Wait
$reg = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object { $_.DisplayName -eq 'Couch OS' }
$dir = $reg.InstallLocation.Trim('"')
$exe = Join-Path $dir 'couchos-launcher.exe'
Need (Test-Path $exe) "installed to $dir"
foreach ($f in 'tools\_setup.ps1', 'tools\jam.ps1', 'nowplaying\server.ps1', 'webnav\manifest.json') { Need (Test-Path (Join-Path $dir $f)) $f }

try {
  # 1. nothing set up: the wizard
  $p = Start-Process $exe -PassThru
  Wait-Log 'setup wizard'
  Start-Sleep 8; Shot 'setup'
  Need (-not $p.HasExited) 'setup stays open'
  Stop-Process -Id $p.Id -Force; Start-Sleep 2

  # 2. a minimal setup (no Home Assistant, no gaming PC): the home screen
  [IO.File]::WriteAllText((Join-Path $data 'setup.json'), '{"done":true}')
  [IO.File]::WriteAllText((Join-Path $data 'tiles.json'), '{"tiles":[{"id":"livetv","name":"Live TV","icon":"tv","type":"web_app","url":"https://pluto.tv"},{"id":"calc","name":"Calculator","icon":"app","type":"local_app","path":"C:\\Windows\\System32\\notepad.exe","watch":{"process":"notepad.exe"}}]}')
  $p = Start-Process $exe -PassThru
  Wait-Log 'api: listening on 127.0.0.1:8765'
  Start-Sleep 8; Shot 'home'
  Need (-not $p.HasExited) 'home screen stays open'
  $h = @{ Authorization = 'Bearer ' + (Get-Content (Join-Path $data 'launcher_api_token.txt') -Raw).Trim() }
  $s = Invoke-RestMethod http://127.0.0.1:8765/v1/status -Headers $h
  $s | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $Out 'status.json')
  Need ($s -ne $null) 'API answers'
  $denied = $false; try { Invoke-RestMethod http://127.0.0.1:8765/v1/status | Out-Null } catch { $denied = $true }
  Need $denied 'API refuses requests without the token'
  Invoke-RestMethod http://127.0.0.1:8765/v1/launch -Method Post -Body '{"tile":"calc"}' -Headers $h | Out-Null
  for ($n = 0; $n -lt 20 -and -not (Get-Process notepad -EA SilentlyContinue); $n++) { Start-Sleep -Milliseconds 500 }
  Need ([bool](Get-Process notepad -EA SilentlyContinue)) 'a tile opens its program'
  Start-Sleep 2; Stop-Process -Name notepad -Force; Start-Sleep 4; Shot 'back-home'

  # 3. the service starts without Home Assistant settings and answers
  $env:COUCHOS_SETUP = Join-Path $data 'setup.json'
  $np = Start-Process powershell.exe -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $dir 'nowplaying\server.ps1')`""
  $r = $null; for ($n = 0; $n -lt 30 -and -not $r; $n++) { Start-Sleep -Milliseconds 500; try { $r = Invoke-WebRequest http://localhost:8099/state -UseBasicParsing } catch { } }
  Need ($r -and $r.StatusCode -eq 200) 'Now Playing service answers'
  Stop-Process -Id $np.Id -Force

  # 4. an update: download, check, install over the running version, start again; the autostart stays
  $run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }          # a fresh account may not have the key yet
  Set-ItemProperty $run 'CouchOS Launcher' "`"$exe`""
  Stop-Process -Id $p.Id -Force; Start-Sleep 2
  $feed = Start-Process node -PassThru -WindowStyle Hidden -ArgumentList 'dev\update-feed.mjs', "`"$($setup.FullName)`""
  Start-Sleep 2
  $env:COUCHOS_UPDATE_FEED = 'http://127.0.0.1:8791/'
  $p = Start-Process $exe -PassThru
  Wait-Log 'update: installing 9.9.9'
  $new = $null; for ($n = 0; $n -lt 120 -and -not $new; $n++) { Start-Sleep 1; $new = Get-Process couchos-launcher -EA SilentlyContinue | Where-Object { $_.Id -ne $p.Id } }
  Need $new 'Couch OS starts again after the update'
  Start-Sleep 8; Shot 'updated'
  Need ([bool](Get-Process -Id $new.Id -EA SilentlyContinue)) 'the updated home screen stays open'
  Need ([bool](Get-ItemProperty $run).'CouchOS Launcher') 'the autostart survives the update'
  Need ((Get-Content (Join-Path $data 'setup.json') -Raw) -match 'done') 'the setup survives the update'
}
finally {
  $env:COUCHOS_UPDATE_FEED = $null
  Copy-Item (Join-Path $data 'launcher.log') $Out -EA SilentlyContinue
  Get-Process couchos-launcher -EA SilentlyContinue | Stop-Process -Force
}
Start-Process (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait
for ($n = 0; $n -lt 20 -and (Test-Path $exe); $n++) { Start-Sleep -Milliseconds 500 }
Need (-not (Test-Path $exe)) 'uninstalled'
