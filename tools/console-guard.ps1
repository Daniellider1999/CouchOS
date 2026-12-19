# Couch OS console guard, only for people who use Remote Desktop on the TV PC. Runs as SYSTEM from a scheduled task.
# This PC is the TV: its user session must always be on the console, never at the
# Windows sign-in screen. When a Remote Desktop session ends, Windows leaves the user session
# "disconnected" and the console shows the sign-in screen. This hands every disconnected
# session of the user straight back to the console (no password needed as SYSTEM).
$log = Join-Path $env:ProgramData 'couchos-console-guard.log'
function Log($m) { "$(Get-Date -f 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log }
Start-Sleep -Seconds 2   # a console -> RDP takeover disconnects and reconnects within ~1 s; let it settle
$lines = @(quser 2>$null)
foreach ($l in $lines | Select-Object -Skip 1) {
  $t = ($l.Trim() -replace '^>', '') -split '\s+'
  $i = [Array]::IndexOf($t, 'Disc')
  if ($i -lt 1) { continue }
  $id = $t[$i - 1]
  if ($id -notmatch '^\d+$') { continue }
  $out = & tscon.exe $id /dest:console 2>&1
  Log "session $id ($($t[0])) was disconnected -> tscon to console: exit $LASTEXITCODE $out"
}
