# Removes the MSI installed by test-installed-msi.ps1, installs setup.exe silently and runs every packed tool from it. Throw-away Windows machine only. Created by AarushLohit.
$ErrorActionPreference = 'Stop'
$msi = (Get-ChildItem dist -Filter *.msi).FullName; $p = Start-Process msiexec -ArgumentList '/x', "`"$msi`"", '/qn', '/norestart' -Wait -PassThru; if ($p.ExitCode -ne 0) { throw "MSI uninstall failed ($($p.ExitCode))" }
$setup = (Get-ChildItem dist -Filter *setup.exe).FullName; if (-not $setup) { throw 'setup.exe missing from dist' }
$p = Start-Process $setup -ArgumentList '/S' -Wait -PassThru; if ($p.ExitCode -ne 0) { throw "setup.exe failed ($($p.ExitCode))" }
$exe = "$env:ProgramFiles\Lohit Embedded Studio\lohit-studio.exe"; if (-not (Test-Path $exe)) { throw 'not installed' }
$p = Start-Process $exe -ArgumentList '--self-test', "$PWD\self-test-setup.json" -Wait -PassThru; Get-Content self-test-setup.json; if ($p.ExitCode -ne 0) { throw 'a packed tool failed' }
