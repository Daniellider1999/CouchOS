# Dot-source this: $Setup = setup.json with every default filled in (the same defaults as src-tauri/src/setup.rs).
function Get-CouchSetup {
  $file = @($env:COUCHOS_SETUP, (Join-Path $PSScriptRoot '..\setup.json'), (Join-Path $env:LOCALAPPDATA 'CouchOS\setup.json')) |
    Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  $j = $null
  if ($file) { $j = [IO.File]::ReadAllText($file) | ConvertFrom-Json }
  $d = @{
    done = $false; home = ''; device = ''
    ha = @{ enabled = $false; url = ''; tv = ''; input = ''; spotify = ''; prefix = 'couchos_'; soundbar_script = ''; soundbar_automation = ''
      scenes = @{ couch = 'couchos_couch'; off = 'couchos_off'; music = 'couchos_music'; gaming = 'couchos_gaming'; anime = 'couchos_anime'; youtube = 'couchos_youtube' } }
    gaming = @{ enabled = $false; name = 'Gaming PC'; host = ''; ip = ''; mac = ''; app = 'Steam Big Picture'; moonlight = 'C:\Program Files\Moonlight Game Streaming\Moonlight.exe' }
    anime = @{ enabled = $false; dir = ''; seanime = 'http://127.0.0.1:43211'; seanime_exe = ''; seanime_data = ''; sort = $false; downloads = $false }
  }
  function Merge($d, $j) {
    $o = @{}
    foreach ($k in $d.Keys) {
      $v = $(if ($j) { $j.$k } else { $null })
      if ($d[$k] -is [hashtable]) { $o[$k] = Merge $d[$k] $v } elseif ($null -ne $v) { $o[$k] = $v } else { $o[$k] = $d[$k] }
    }
    $o
  }
  $s = Merge $d $j
  if (-not $s.home) { $s.home = Join-Path $env:LOCALAPPDATA 'CouchOS' }
  if (-not $s.device) { $s.device = $env:COMPUTERNAME }
  $s.ha.url = ([string]$s.ha.url).TrimEnd('/'); $s.anime.seanime = ([string]$s.anime.seanime).TrimEnd('/')
  New-Item -ItemType Directory -Force (Join-Path $s.home 'logs') | Out-Null
  $s
}
$Setup = Get-CouchSetup
