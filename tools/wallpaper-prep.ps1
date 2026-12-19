# Prepares live wallpapers for smooth playback (style Lichtspiel, 2026-12-18). Started by the launcher (walls.rs), one
# run at a time, only while no app, film or stream is open. The originals in <home>\wallpapers are never changed.
#   play\<file>.play.mp4  no sound track, quick start. A video whose end already meets its start is copied without
#                         re-encoding; otherwise the last second melts into the first one, so the loop has no jump.
#   play\<file>.pic.jpg   the first picture of the copy.
#   play\<file>.lite.mp4  only for videos above 1440p: a 1440p version, used when the full one drops frames.
# -Check only reports. Log: <home>\logs\wallpaper-prep.log
param([switch]$Check)
$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot '_setup.ps1')
$dir = Join-Path $Setup.home 'wallpapers'; $out = "$dir\play"
# ffmpeg: <home>\bin, or any one that Windows finds (winget install Gyan.FFmpeg)
function Find-Tool($n) { $p = Join-Path $Setup.home "bin\$n.exe"; if (Test-Path $p) { $p } else { (Get-Command $n -EA SilentlyContinue).Source } }
$ff = Find-Tool 'ffmpeg'; $fp = Find-Tool 'ffprobe'
$tmp = Join-Path $env:TEMP 'couchos-wp'
New-Item -ItemType Directory -Force $out, $tmp | Out-Null
(Get-Process -Id $PID).PriorityClass = 'Idle'      # child processes inherit it
function Log($m) { $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m; $l; Add-Content (Join-Path $Setup.home 'logs\wallpaper-prep.log') $l -Encoding utf8 }
function Run($a) { $p = Start-Process $ff -ArgumentList $a -NoNewWindow -Wait -PassThru -RedirectStandardError "$tmp\err.txt"; $p.ExitCode }
function Ssim($a, $b) { [void](Run "-hide_banner -i `"$a`" -i `"$b`" -lavfi ssim -f null -"); $t = Get-Content "$tmp\err.txt" -Raw; if ($t -match 'All:([0-9.]+)') { [double]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture) } else { 0 } }
if (-not $ff -or -not $fp) { Log 'ffmpeg not found: live wallpapers need it (winget install Gyan.FFmpeg)'; exit 1 }
$mutex = New-Object Threading.Mutex($false, 'CouchOS-WallpaperPrep'); if (-not $mutex.WaitOne(0)) { 'already running'; exit }
function Still($n) {   # the first picture of the copy, shown at once when the focus moves (colours converted so the film takes over unseen)
  $src = "$out\$n.play.mp4"; $pic = "$out\$n.pic.jpg"
  if ($Check -or -not (Test-Path $src) -or ((Test-Path $pic) -and (Get-Item $pic).LastWriteTime -ge (Get-Item $src).LastWriteTime)) { return }
  $i = (& $fp -v error -select_streams v:0 -show_entries 'stream=height,color_space' -of json $src | Out-String | ConvertFrom-Json).streams[0]
  $m = if ($i.color_space -eq 'bt709' -or (-not $i.color_space -and [int]$i.height -ge 720)) { 'bt709' } else { 'bt601' }
  $x = Run "-y -i `"$src`" -frames:v 1 -vf `"scale='min(2560,iw)':-2:flags=lanczos:in_color_matrix=${m}:out_color_matrix=bt601:out_range=full,format=yuvj444p`" -q:v 2 `"$tmp\still.jpg`""
  if ($x -eq 0) { Move-Item "$tmp\still.jpg" $pic -Force; (Get-Item $pic).LastWriteTime = Get-Date } else { Log "${n}: still failed ($x)" }
}
foreach ($f in Get-ChildItem $dir -File | Where-Object { $_.Extension -in '.mp4', '.webm' }) {
  $play = "$out\$($f.Name).play.mp4"; $lite = "$out\$($f.Name).lite.mp4"
  if ((Test-Path $play) -and (Get-Item $play).LastWriteTime -ge $f.LastWriteTime) { Still $f.Name; continue }
  if (((Get-Date) - $f.LastWriteTime).TotalSeconds -lt 20) { continue }       # still being copied
  $j = & $fp -v error -select_streams v:0 -show_entries 'stream=codec_name,width,height,pix_fmt:format=duration' -of json $f.FullName | Out-String | ConvertFrom-Json
  $v = $j.streams[0]; $d = [double]::Parse($j.format.duration, [Globalization.CultureInfo]::InvariantCulture)
  if (-not $v) { Log "$($f.Name): not a readable video"; continue }
  # does the end meet the start? compare last/first picture with two neighbouring pictures
  [void](Run "-y -i `"$($f.FullName)`" -frames:v 1 -vf scale=960:-2 `"$tmp\a.png`"")
  [void](Run "-y -i `"$($f.FullName)`" -vf `"select=eq(n\,3),scale=960:-2`" -frames:v 1 `"$tmp\b.png`"")
  [void](Run "-y -sseof -0.5 -i `"$($f.FullName)`" -an -vf scale=960:-2 -update 1 `"$tmp\c.png`"")
  $near = Ssim "$tmp\a.png" "$tmp\b.png"; $seam = Ssim "$tmp\a.png" "$tmp\c.png"
  $smooth = $seam -ge ($near - 0.04); $plain = $v.codec_name -eq 'h264' -and $v.pix_fmt -eq 'yuv420p'
  Log ("{0}: {1}x{2}, {3:n1} s, seam {4:n3} / neighbours {5:n3} -> {6}" -f $f.Name, $v.width, $v.height, $d, $seam, $near, $(if ($smooth) { if ($plain) { 'copy' } else { 'encode' } } else { 'blend' }))
  if ($Check) { continue }
  $c = [Globalization.CultureInfo]::InvariantCulture; $t = "$tmp\out.mp4"; Remove-Item $t -EA SilentlyContinue
  $enc = '-c:v libx264 -preset medium -crf 17 -maxrate 45M -bufsize 45M -pix_fmt yuv420p -g 60 -threads 8 -movflags +faststart -an'
  if ($smooth -and $plain) { $x = Run "-y -i `"$($f.FullName)`" -map 0:v:0 -c copy -an -movflags +faststart `"$t`"" }
  elseif ($smooth -or $d -lt 3) { $x = Run "-y -i `"$($f.FullName)`" -map 0:v:0 $enc `"$t`"" }
  else {
    $e = $d.ToString('0.###', $c); $o = ($d - 2.05).ToString('0.###', $c)
    $g = "[0:v]split[a][b];[a]trim=start=1:end=$e,setpts=PTS-STARTPTS[m];[b]trim=start=0:end=1,setpts=PTS-STARTPTS[h];[m][h]xfade=transition=fade:duration=1:offset=$o,format=yuv420p[v]"
    $x = Run "-y -i `"$($f.FullName)`" -filter_complex `"$g`" -map `"[v]`" $enc `"$t`""
  }
  if ($x -ne 0 -or -not (Test-Path $t)) { Log "$($f.Name): failed ($x) $((Get-Content "$tmp\err.txt" -Tail 2) -join ' ')"; continue }
  if ([int]$v.height -gt 1440) {
    $y = Run "-y -i `"$t`" -vf scale=-2:1440:flags=lanczos -c:v libx264 -preset fast -crf 19 -g 60 -threads 8 -movflags +faststart -an `"$tmp\lite.mp4`""
    if ($y -eq 0) { Move-Item "$tmp\lite.mp4" $lite -Force }
  }
  Move-Item $t $play -Force; (Get-Item $play).LastWriteTime = Get-Date
  Still $f.Name
  Log ("{0}: ready, {1:n0} MB" -f $f.Name, ((Get-Item $play).Length / 1MB))
}
# copies whose original is gone
Get-ChildItem $out -File | Where-Object { -not (Test-Path ("$dir\" + ($_.Name -replace '\.(play\.mp4|lite\.mp4|pic\.jpg)$', ''))) } | ForEach-Object { if (-not $Check) { Remove-Item $_.FullName }; Log "$($_.Name): original gone, copy removed" }
$mutex.ReleaseMutex()
