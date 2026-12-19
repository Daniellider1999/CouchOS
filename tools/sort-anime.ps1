# Couch OS - anime sorter. Runs before the Anime tile opens when setup.json anime.sort is on, or by hand:
#   powershell -NoProfile -ExecutionPolicy Bypass -File sort-anime.ps1 -Root D:\Anime [-DryRun]
#
# Takes loose video files in <Root> (and retries <Root>\_Nicht erkannt), works out series + episode from the
# file name, looks the series up on TVmaze (free, no key; same numbering as TMDB for most anime) and moves the file to
#   <Root>\<Series> (<year>)\Season NN\<Series> - SxxEyy.<ext>
# which Kodi's TMDB scraper recognises (cover, fanart, episode titles). Subtitle files with the same base name move along.
#
# Edge cases: files that cannot be identified go to <Root>\_Nicht erkannt\. Add a line to <Root>\_zuordnung.txt
#   <words from the file name> = <series name>          e.g.  tokyo revengers = Tokyo Revengers
#   <words from the file name> = tvmaze:<id>             exact show from tvmaze.com/shows/<id>
#   ... optionally "| season 2" to force the season of these files: e.g.  jjk s2 = Jujutsu Kaisen | season 2
# and open the Anime tile again. Log: <Root>\_sortierung.log

param([Parameter(Mandatory)][string]$Root, [switch]$DryRun)
$ErrorActionPreference = 'Continue'
$VideoExt = '.mkv', '.mp4', '.avi', '.m4v', '.webm', '.mov', '.ts'
$SubExt = '.srt', '.ass', '.ssa', '.vtt', '.sub', '.idx'
$Unknown = Join-Path $Root '_Nicht erkannt'
$MapFile = Join-Path $Root '_zuordnung.txt'
$LogFile = Join-Path $Root '_sortierung.log'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Log($m) {
  $line = "$(Get-Date -f 'yyyy-MM-dd HH:mm:ss') $m"
  Write-Output $line
  if (-not $DryRun) { Add-Content -Path $LogFile -Value $line -Encoding UTF8 }
}

if (-not (Test-Path $MapFile) -and -not $DryRun) {
  @(
    '# Couch OS anime sorter - manual assignments for files it cannot identify by itself.',
    '# One line per series:   <words from the file name> = <series name>',
    '#                        <words from the file name> = tvmaze:<id>      (id from tvmaze.com/shows/<id>/...)',
    '# Optional season:       ... | season 2',
    '# Examples:',
    '#   tokyo revengers = Tokyo Revengers',
    '#   jjk s2 = Jujutsu Kaisen | season 2',
    ''
  ) | Set-Content -Path $MapFile -Encoding UTF8
}

# ---- file name parsing ----
$NoiseWords = @(
  'animepahe','subsplease','erai raws','erairaws','horriblesubs','judas','ember','yameii','asw','toonshub','varyg','dkb','anime time',
  'disney plus','disney','dsnp','netflix','nf','amazon','amzn','crunchyroll','cr','hidive','adn','bilibili','b global',
  'web dl','webdl','web rip','webrip','web','bluray','blu ray','bdrip','bd','hdtv','dual audio','multi sub','multisub','multi subs',
  'x264','x265','h264','h 264','h265','h 265','hevc','avc','aac','aac2 0','ddp','ddp5 1','eac3','opus','flac','10bit','8bit','hdr','sdr',
  'uncensored','batch','end','final','sub','subbed','dub','dubbed','eng','english','jpn','japanese','ger','german'
)
function Parse-Name([string]$base) {
  $year = $null; if ($base -match '[\(\[ ._-]((?:19|20)\d\d)[\)\] ._-]') { $year = [int]$Matches[1] }
  $s = $base -replace '\[[^\]]*\]', ' ' -replace '\((?!(?:19|20)\d\d\))[^)]*\)', ' '      # drop [group] and (tags), keep (2021)
  $s = $s -replace '[._]', ' ' -replace '\b(2160|1080|720|576|480|360)[pi]\b', ' ' -replace '\b[0-9A-F]{8}\b', ' '
  $s = ($s -replace '\s+', ' ').Trim()
  $season = $null; $ep = $null; $title = $null
  if ($s -match '^(?<t>.*?)\bS(?<s>\d{1,2})\s?E(?<e>\d{1,4})\b') { $title = $Matches.t; $season = [int]$Matches.s; $ep = [int]$Matches.e }
  elseif ($s -match '^(?<t>.*?)\b(?:Episode|Ep|E)\s?(?<e>\d{1,4})\b') { $title = $Matches.t; $ep = [int]$Matches.e }
  elseif ($s -match '^(?<t>.*?)\s-\s(?<e>\d{1,4})(?:v\d)?\b') { $title = $Matches.t; $ep = [int]$Matches.e }
  elseif ($s -match '^(?<t>.*\D)\s(?<e>\d{1,4})(?:v\d)?(?:\s|$)') { $title = $Matches.t; $ep = [int]$Matches.e }
  if (-not $title) { return $null }
  if ($null -eq $season -and $title -match '^(?<t>.*?)\s*(?:\bSeason\s?(?<n>\d{1,2})\b|\b(?<n>\d{1,2})(?:st|nd|rd|th)\s+Season\b|\bS(?<n>\d{1,2})\b)\s*$') {
    $title = $Matches.t; $season = [int]$Matches.n
  }
  $t = ' ' + $title.ToLower() + ' '
  foreach ($w in $NoiseWords) { $t = $t -replace ("(?<= )" + [regex]::Escape($w) + "(?= )"), ' ' }
  $t = ($t -replace '\((?:19|20)\d\d\)', ' ' -replace '[-\u2013]+\s*$', ' ' -replace '\s+', ' ').Trim(' ', '-')
  if (-not $t) { return $null }
  return [pscustomobject]@{ Title = $t; Season = $season; Episode = $ep; Year = $year }
}

# ---- manual assignments ----
function Read-Map {
  $list = @()
  if (Test-Path $MapFile) {
    foreach ($l in Get-Content $MapFile -Encoding UTF8) {
      if ($l -match '^\s*#' -or $l -notmatch '=') { continue }
      $k, $v = $l -split '=', 2
      $forced = $null
      if ($v -match '\|\s*season\s*(\d+)') { $forced = [int]$Matches[1]; $v = $v -replace '\|.*$', '' }
      $list += [pscustomobject]@{ Key = ($k.Trim().ToLower() -replace '[._]', ' '); Value = $v.Trim(); Season = $forced }
    }
  }
  return $list
}

# ---- TVmaze lookup (cached per run) ----
$ShowCache = @{}
function Find-Show([string]$query, [Nullable[int]]$year) {
  $key = "$query|$year"; if ($ShowCache.ContainsKey($key)) { return $ShowCache[$key] }
  $show = $null
  try {
    if ($query -match '^tvmaze:(\d+)$') { $show = Invoke-RestMethod "https://api.tvmaze.com/shows/$($Matches[1])" -TimeoutSec 20 }
    else {
      $res = @(Invoke-RestMethod ("https://api.tvmaze.com/search/shows?q=" + [uri]::EscapeDataString($query)) -TimeoutSec 20)
      $cand = $res | ForEach-Object { $_.show }
      if ($year) { $y = $cand | Where-Object { $_.premiered -and ([int]$_.premiered.Substring(0, 4)) -eq $year }; if ($y) { $cand = $y } }
      $anime = $cand | Where-Object { $_.type -eq 'Animation' -and ($_.language -eq 'Japanese' -or $_.genres -contains 'Anime') }
      $show = @($(if ($anime) { $anime } else { $cand }))[0]
      # only accept a confident match: the found name must contain the searched words (or vice versa)
      if ($show) {
        $n = ($show.name.ToLower() -replace '[^a-z0-9 ]', ' ' -replace '\s+', ' ').Trim()
        $q = ($query.ToLower() -replace '[^a-z0-9 ]', ' ' -replace '\s+', ' ').Trim()
        $words = $q.Split(' ') | Where-Object { $_.Length -gt 1 }
        $hit = @($words | Where-Object { $n -match "\b$([regex]::Escape($_))\b" }).Count
        if ($words.Count -eq 0 -or $hit -lt [math]::Ceiling($words.Count * 0.6)) { Log "  TVmaze: '$query' -> '$($show.name)' too different, not used"; $show = $null }
      }
    }
    if ($show) {
      $eps = @(Invoke-RestMethod "https://api.tvmaze.com/shows/$($show.id)/episodes" -TimeoutSec 20) | Where-Object { $_.number }
      $show | Add-Member -NotePropertyName Eps -NotePropertyValue $eps -Force
    }
  } catch { Log "  TVmaze lookup failed for '$query': $($_.Exception.Message)" }
  $ShowCache[$key] = $show
  return $show
}

function Map-Episode($show, [Nullable[int]]$season, [int]$ep) {
  $bySeason = $show.Eps | Group-Object season | Sort-Object { [int]$_.Name }
  if ($null -ne $season) {
    $g = $bySeason | Where-Object { [int]$_.Name -eq $season }
    if (-not $g -or $ep -le $g.Count -or $g -eq $bySeason[-1]) { return @($season, $ep) }   # relative number (or newest season)
  }
  $n = $ep
  foreach ($g in $bySeason) {
    if ($n -le $g.Count -or $g -eq $bySeason[-1]) { return @([int]$g.Name, $n) }   # absolute -> season/episode
    $n -= $g.Count
  }
  return @(1, $ep)
}

function Safe([string]$s) { ($s -replace '[\\/:*?"<>|]', '' -replace '\s+', ' ').Trim(' ', '.') }
function In-Use([string]$path) {
  try { $f = [IO.File]::Open($path, 'Open', 'ReadWrite', 'None'); $f.Close(); return $false } catch { return $true }
}

# ---- main ----
$files = @(Get-ChildItem -LiteralPath $Root -File -EA SilentlyContinue | Where-Object { $VideoExt -contains $_.Extension.ToLower() })
if (Test-Path -LiteralPath $Unknown) { $files += @(Get-ChildItem -LiteralPath $Unknown -File | Where-Object { $VideoExt -contains $_.Extension.ToLower() }) }
if (-not $files.Count) { exit 0 }
$map = Read-Map
Log "--- sorting $($files.Count) file(s)$(if ($DryRun) { ' (dry run)' })"
foreach ($f in $files) {
  if (In-Use $f.FullName) { Log "skip (still being copied): $($f.Name)"; continue }
  $base = [IO.Path]::GetFileNameWithoutExtension($f.Name)
  $p = Parse-Name $base
  $norm = ' ' + ($base.ToLower() -replace '[._\-\[\]\(\)]', ' ' -replace '\s+', ' ') + ' '
  $m = $map | Where-Object { $norm.Contains(' ' + $_.Key + ' ') } | Select-Object -First 1
  if (-not $p -or $null -eq $p.Episode) { $show = $null; $why = 'no episode number found' }
  else {
    $query = if ($m) { $m.Value } else { $p.Title }
    if ($m -and $m.Season) { $p.Season = $m.Season }
    $show = Find-Show $query $(if ($m) { $null } else { $p.Year })
    $why = "no matching series for '$query'"
  }
  if (-not $show) {
    Log "NOT RECOGNISED: $($f.Name) ($why) -> _Nicht erkannt; add a line to _zuordnung.txt"
    if (-not $DryRun -and $f.DirectoryName -ne $Unknown) { New-Item -ItemType Directory -Force $Unknown | Out-Null; Move-Item -LiteralPath $f.FullName -Destination $Unknown }
    continue
  }
  $se = Map-Episode $show $p.Season $p.Episode
  $year = if ($show.premiered) { $show.premiered.Substring(0, 4) } else { '' }
  $name = Safe $show.name
  $folder = Join-Path $Root ("$name" + $(if ($year) { " ($year)" }))
  $sdir = Join-Path $folder ('Season {0:D2}' -f $se[0])
  $newBase = '{0} - S{1:D2}E{2:D2}' -f $name, $se[0], $se[1]
  $dest = Join-Path $sdir ($newBase + $f.Extension.ToLower())
  if (Test-Path -LiteralPath $dest) { Log "exists already, left in place: $($f.Name) -> $dest"; continue }
  Log "$($f.Name) -> $(Split-Path $folder -Leaf)\Season $('{0:D2}' -f $se[0])\$newBase$($f.Extension.ToLower())  (TVmaze $($show.id) '$($show.name)', parsed '$($p.Title)' ep $($p.Episode)$(if ($null -ne $p.Season) { " season $($p.Season)" })$(if ($m) { ', via _zuordnung.txt' }))"
  if ($DryRun) { continue }
  New-Item -ItemType Directory -Force $sdir | Out-Null
  Move-Item -LiteralPath $f.FullName -Destination $dest
  foreach ($sub in Get-ChildItem -LiteralPath $f.DirectoryName -File | Where-Object { $SubExt -contains $_.Extension.ToLower() -and $_.BaseName.StartsWith($base) }) {
    $tail = $sub.Name.Substring($base.Length)            # keeps e.g. ".en.ass"
    Move-Item -LiteralPath $sub.FullName -Destination (Join-Path $sdir ($newBase + $tail))
  }
}
