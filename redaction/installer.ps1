$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$task = 'Le Brief - Editions 08h et 20h'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$cli = Join-Path $env:APPDATA 'npm\node_modules\@openai\codex\bin\codex.js'
if (!(Test-Path -LiteralPath $cli)) { throw 'Codex CLI npm introuvable.' }
if ((Get-TimeZone).Id -ne 'Romance Standard Time') { throw 'Windows doit utiliser le fuseau de Paris.' }
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$command = "& '$($node.Replace("'","''"))' 'redaction\automatique.mjs' --publier; exit `$LASTEXITCODE"
$action = New-ScheduledTaskAction -Execute $ps -WorkingDirectory $root -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $command + '"')
$triggers = @(
    New-ScheduledTaskTrigger -Daily -At '08:00'
    New-ScheduledTaskTrigger -Daily -At '20:00'
)
$who = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$user = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 65)
Register-ScheduledTask -TaskName $task -Action $action -Trigger $triggers -Principal $user -Settings $settings -Description 'Revue de presse automatique, rédaction et publication sur GitHub Pages.' | Select-Object TaskName,State
Get-ScheduledTaskInfo -TaskName $task | Select-Object NextRunTime,LastTaskResult
