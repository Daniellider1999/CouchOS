# Couch OS - "Anime" tile, preparation step (the launcher runs this hidden): sort new episodes if that is switched on
# (setup.json anime.sort), make sure the Seanime server runs, wait until it answers (max ~15 s).
. (Join-Path $PSScriptRoot '_setup.ps1')
if ($Setup.anime.sort) { try { & (Join-Path $PSScriptRoot 'sort-anime.ps1') -Root $Setup.anime.dir | Out-Null } catch { } }
& (Join-Path $PSScriptRoot 'seanime-run.ps1')
$u = [uri]$Setup.anime.seanime
for ($i = 0; $i -lt 30; $i++) {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect($u.Host, $u.Port); $c.Close(); break } catch { Start-Sleep -Milliseconds 500 }
}
# pick up progress watched elsewhere; runs on its own so nothing waits for AniList
Start-Process powershell.exe -ArgumentList '-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',"`"$(Join-Path $PSScriptRoot 'seanime-sync.ps1')`"" -WindowStyle Hidden
