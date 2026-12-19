# Runs a program in the signed-in desktop session (session 1) with normal user rights.
# Used for admin over SSH: processes started directly from SSH cannot show windows on the TV.
param([Parameter(Mandatory)][string]$Exe, [string]$Arguments = '')
$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$a = if ($Arguments) { New-ScheduledTaskAction -Execute $Exe -Argument $Arguments } else { New-ScheduledTaskAction -Execute $Exe }
$p = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0
Register-ScheduledTask -TaskName 'CouchOS-RunOnce' -Action $a -Principal $p -Settings $s -Force | Out-Null
Start-ScheduledTask -TaskName 'CouchOS-RunOnce'; Start-Sleep 2
Unregister-ScheduledTask -TaskName 'CouchOS-RunOnce' -Confirm:$false
