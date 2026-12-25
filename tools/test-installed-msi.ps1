# Installs the MSI in dist/ silently, then runs every packed tool as a new ordinary user whose programs are blocked by the firewall and who has a bare PATH.
# For a throw-away Windows machine only: it adds a user and firewall rules. Created by AarushLohit.
$ErrorActionPreference = 'Stop'
# The new user must get their own TEMP and profile, as a student who signs in does (-UseNewEnvironment); by default Start-Process hands over the administrator's.
$msi = (Get-ChildItem dist -Filter *.msi).FullName; $t = Get-Date
$p = Start-Process msiexec -ArgumentList '/i', "`"$msi`"", '/qn', '/norestart', '/l*v', 'install.log' -Wait -PassThru
if ($p.ExitCode -ne 0) { Get-Content install.log -Tail 60; throw "msiexec failed ($($p.ExitCode))" }
"installed in $([int]((Get-Date) - $t).TotalSeconds) s"
$dir = "$env:ProgramFiles\Lohit Embedded Studio"; $exe = "$dir\lohit-studio.exe"; if (-not (Test-Path $exe)) { throw 'not installed' }
"size on disk: $([int]((Get-ChildItem $dir -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)) MB"
Get-ChildItem $dir -Recurse -Filter *.exe | ForEach-Object { New-NetFirewallRule -DisplayName "LES test $($_.Name)" -Direction Outbound -Action Block -Program $_.FullName | Out-Null }
Set-NetFirewallProfile -All -Enabled True
$pw = ConvertTo-SecureString "Les-$([guid]::NewGuid())" -AsPlainText -Force; New-LocalUser student -Password $pw | Out-Null; Add-LocalGroupMember Users student
$out = 'C:\Users\Public\les-self-test'; New-Item $out -ItemType Directory -Force | Out-Null; icacls $out /grant 'Users:(OI)(CI)M' | Out-Null
# a bare environment: only what Windows itself provides
Set-Content "$out\run.cmd" "@echo off`r`nwhoami >`"$out\env.txt`"`r`nset >>`"$out\env.txt`"`r`nset PATH=%SystemRoot%\System32;%SystemRoot%`r`nfor /f `"tokens=1 delims==`" %%v in ('set LES_ 2^>nul') do set %%v=`r`n`"$exe`" --self-test `"$out\self-test.json`"`r`n>`"$out\code.txt`" echo %errorlevel%`r`n"
$cred = New-Object System.Management.Automation.PSCredential 'student', $pw
Start-Process "$env:SystemRoot\System32\cmd.exe" -ArgumentList '/d', '/c', "$out\run.cmd" -Credential $cred -LoadUserProfile -UseNewEnvironment -WorkingDirectory $out -Wait
"the student account:"; Get-Content "$out\env.txt" | Select-String "^(TEMP|TMP|LOCALAPPDATA|USERPROFILE|APPDATA|USERNAME)=|\\student$"
Get-Content "$out\self-test.json"; Copy-Item "$out\self-test.json" .
if ((Get-Content "$out\code.txt").Trim() -ne '0') { throw 'a packed tool failed' }
