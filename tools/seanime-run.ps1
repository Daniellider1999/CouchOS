# Couch OS: start the Seanime server hidden if it is not running yet (local only).
. (Join-Path $PSScriptRoot '_setup.ps1')
$exe = $Setup.anime.seanime_exe
if (-not $exe -or -not (Test-Path $exe) -or (Get-Process seanime -ErrorAction SilentlyContinue)) { return }
$a = @(); if ($Setup.anime.seanime_data) { $a += '--datadir', "`"$($Setup.anime.seanime_data)`"" }
$a += '--host', '127.0.0.1'
Start-Process $exe -ArgumentList $a -WorkingDirectory (Split-Path $exe) -WindowStyle Hidden
