# Couch OS - re-read the AniList list into Seanime (progress watched on another device, e.g. Seanime on another PC).
# Seanime caches the AniList collection and only refreshes it at start or after its own updates; POST bypasses the cache.
# Started when the Anime tile opens; a scheduled task may run it every few minutes as well.
. (Join-Path $PSScriptRoot '_setup.ps1')
$u = $Setup.anime.seanime; $at = [uri]$u
try {
  $c = New-Object Net.Sockets.TcpClient; $c.Connect($at.Host, $at.Port); $c.Close()
} catch { exit 0 }   # Seanime not running: nothing to do
try {
  Invoke-RestMethod -Method Post -Uri "$u/api/v1/anilist/collection" -Headers @{ Origin = $u } -ContentType 'application/json' -Body '{}' -TimeoutSec 20 | Out-Null
} catch {
  $log = Join-Path $Setup.home 'logs\seanime-sync.log'
  Add-Content -Path $log -Value ("{0} refresh failed: {1}" -f (Get-Date -Format s), $_.Exception.Message)
}
