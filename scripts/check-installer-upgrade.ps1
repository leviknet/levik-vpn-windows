param([Parameter(Mandatory)][string]$Candidate)
$ErrorActionPreference = 'Stop'

# This check must start on a fresh GitHub-hosted Windows runner. It installs
# only the pinned public predecessor and the installer from this exact run.
if ($env:GITHUB_ACTIONS -ne "true" -or $env:RUNNER_OS -ne "Windows") {
    throw 'Requires an isolated Windows Actions runner'
}
if (Get-Service LevikVpnNetwork -ErrorAction SilentlyContinue) {
    throw 'Runner already has a Levik VPN network service'
}
$legacy = Join-Path $env:RUNNER_TEMP 'levik-windows-1.3.201.exe'
$url = 'https://github.com/leviknet/levik-vpn-windows/releases/download/v1.3.201/LevikVPN-Windows-1.3.201-x64.exe'
curl.exe --fail --silent --show-error --location --max-time 240 --output $legacy $url
if ($LASTEXITCODE -ne 0 -or (Get-FileHash $legacy -Algorithm SHA256).Hash.ToLowerInvariant() -ne
    '289549e0eb4970c15668884bdf9b12068c53d7a19cb1fd74667a462b5caa1fe0') {
    throw 'Unexpected public predecessor'
}
$installed = Start-Process -FilePath $legacy -ArgumentList '/S', '/currentuser' -PassThru -Wait
if ($installed.ExitCode -ne 0) { throw 'Legacy installer failed' }

$profile = Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)) 'levik-vpn-windows'
$null = New-Item -ItemType Directory -Path $profile -Force
$marker = Join-Path $profile 'levik-upgrade-qa.bin'
$bytes = [System.Text.Encoding]::UTF8.GetBytes('isolated-private-data-preserved')
$encrypted = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
[System.IO.File]::WriteAllBytes($marker, $encrypted)
$expectedMarker = (Get-FileHash $marker -Algorithm SHA256).Hash

$installer = (Resolve-Path -LiteralPath $Candidate).Path
$machineRoot = Join-Path $env:ProgramFiles 'Levik VPN'
$application = Join-Path $machineRoot 'Levik VPN.exe'
$helper = Join-Path $machineRoot 'resources\kill-switch\levik-vpn-service.exe'
& (Join-Path $PSScriptRoot '..\build\check-installation.ps1')
$installed = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
if ($installed.ExitCode -ne 0) {
    $state = Get-Service LevikVpnNetwork -ErrorAction SilentlyContinue
    throw "Candidate installer failed with exit code $($installed.ExitCode). GUI present: $(Test-Path -LiteralPath $application). Helper present: $(Test-Path -LiteralPath $helper). Service: $($state.Status)"
}
if ((Get-Service LevikVpnNetwork).Status -ne 'Running') { throw 'Network service did not start' }
if ((Get-FileHash $marker -Algorithm SHA256).Hash -ne $expectedMarker) { throw 'Upgrade changed stored user data' }

# Reproduce an interrupted installation on this isolated runner. Leave the
# installed application, both helpers and the encrypted profile in place.
& $helper uninstall
if ($LASTEXITCODE -ne 0) { throw 'Could not prepare missing-service fixture' }
& "$env:SystemRoot\System32\sc.exe" query LevikVpnNetwork | Out-Null
if ($LASTEXITCODE -ne 1060) { throw 'Expected an absent Windows service before repair' }
$diagnosis = & $helper check 2>$null
if ($LASTEXITCODE -ne 1062 -or $diagnosis -ne 'missing') { throw 'Missing service was not diagnosed by the client helper' }
foreach ($file in @($application, $helper, (Join-Path $machineRoot 'resources\kill-switch\levik-kill-switch.exe'))) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Incomplete missing-service fixture' }
}
$repair = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
if ($repair.ExitCode -ne 0) { throw "Repair failed with installer code $($repair.ExitCode)" }
if ((Get-Service LevikVpnNetwork).Status -ne 'Running') { throw 'Repair did not restore the network service' }
if ((Get-FileHash $marker -Algorithm SHA256).Hash -ne $expectedMarker) { throw 'Repair changed stored user data' }
Write-Host 'Reinstall restored a missing network service without removing the user profile.'

$restored = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($marker), $null, 'CurrentUser')
if ([System.Text.Encoding]::UTF8.GetString($restored) -ne [System.Text.Encoding]::UTF8.GetString($bytes)) {
    throw 'The same account could not decrypt its data after the update'
}

if (-not (Test-Path -LiteralPath $application)) { throw 'Candidate is absent from Program Files' }
& $helper check
if ($LASTEXITCODE -ne 5) { throw "Expected an explicit rejection for a request from outside the installed GUI. Exit code: $LASTEXITCODE" }

& (Join-Path $PSScriptRoot 'check-standard-launch.ps1') -Application $application
Write-Host 'Windows upgrade preserved per-user data and the unelevated installed GUI authenticated to the restricted network service.'
