# Installs an older MSI, saves a student project, installs a newer MSI over it and uninstalls. The project must survive both, and only one LES may be installed.
# usage: tools/test-msi-upgrade.ps1 <old.msi> <new.msi>     For a throw-away Windows machine only. Created by AarushLohit.
param([Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$New)
$ErrorActionPreference = 'Stop'
function Msi($verb, $file) { $p = Start-Process msiexec -ArgumentList $verb, "`"$((Resolve-Path $file).Path)`"", '/qn', '/norestart', '/l*v', "msi-$($verb.Trim('/')).log" -Wait -PassThru; if ($p.ExitCode -ne 0) { Get-Content "msi-$($verb.Trim('/')).log" -Tail 60; throw "msiexec $verb $file failed ($($p.ExitCode))" } }
function Installed { @(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' -EA SilentlyContinue | Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Lohit Embedded Studio*' }) }
$exe = "$env:ProgramFiles\Lohit Embedded Studio\lohit-studio.exe"; $data = "$env:APPDATA\studio.lohit.embedded"; $project = "$data\projects\my-circuit\sketch.ino"
Msi '/i' $Old; $a = Installed; if ($a.Count -ne 1) { throw "expected one installed LES, found $($a.Count)" }; "old: $($a[0].DisplayVersion)"
$app = Start-Process $exe -PassThru; Start-Sleep 8; if ($app.HasExited) { throw 'the old version closed by itself' }; Stop-Process -Id $app.Id; Start-Sleep 2
New-Item (Split-Path $project) -ItemType Directory -Force | Out-Null; Set-Content $project '// my work'; $before = (Get-FileHash $project).Hash
Msi '/i' $New; $b = Installed; if ($b.Count -ne 1) { throw "after the update there are $($b.Count) copies of LES" }; "new: $($b[0].DisplayVersion)"
if ([version]$b[0].DisplayVersion -le [version]$a[0].DisplayVersion) { throw 'the update did not replace the old version' }
if ((Get-FileHash $project).Hash -ne $before) { throw 'the update changed a student project' }
$app = Start-Process $exe -PassThru; Start-Sleep 8; if ($app.HasExited) { throw 'the new version closed by itself' }; Stop-Process -Id $app.Id; Start-Sleep 2
Msi '/x' $New; if ((Test-Path $exe) -or (Installed).Count -ne 0) { throw 'something is left after uninstalling' }
if ((Get-FileHash $project).Hash -ne $before) { throw 'uninstalling removed a student project' }
'updated in place, uninstalled cleanly, and the project is still there'
