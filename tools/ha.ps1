# Couch OS admin helper: talk to Home Assistant with the Now Playing service's stored sign-in (no token printed).
# ha.ps1 get <entity_id>                -> state + attributes as JSON
# ha.ps1 call <domain> <service> <json> -> call a service, e.g. ha.ps1 call media_player volume_up '{"entity_id":"media_player.tv"}'
# ha.ps1 raw GET|POST <api path> [json]  -> e.g. ha.ps1 raw GET /api/config/script/config/couchos_music
param([string]$Mode, [string]$A, [string]$B, [string]$C)
. (Join-Path $PSScriptRoot '_setup.ps1')
$HA = $Setup.ha.url; $Base = 'http://localhost:8099/'
$tok = Join-Path $env:LOCALAPPDATA 'CouchOS\ha_refresh.bin'
$s = Get-Content $tok | ConvertTo-SecureString
$r = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
$wc = New-Object Net.WebClient; $wc.Encoding = [Text.Encoding]::UTF8
$wc.Headers['Content-Type'] = 'application/x-www-form-urlencoded'
$t = $wc.UploadString("$HA/auth/token", "grant_type=refresh_token&client_id=" + [uri]::EscapeDataString($Base) + "&refresh_token=" + [uri]::EscapeDataString($r)) | ConvertFrom-Json
$wc = New-Object Net.WebClient; $wc.Encoding = [Text.Encoding]::UTF8
$wc.Headers['Authorization'] = "Bearer $($t.access_token)"; $wc.Headers['Content-Type'] = 'application/json'
switch ($Mode) {
  'get'  { $wc.DownloadString("$HA/api/states/$A") }
  'call' { $wc.UploadString("$HA/api/services/$A/$B", $(if ($C) { $C } else { '{}' })) }
  'raw'  { if ($A -eq 'GET') { $wc.DownloadString("$HA$B") } else { $wc.UploadString("$HA$B", $(if ($C) { $C } else { '{}' })) } }
}
