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

$profile = Join-Path $env:APPDATA 'Levik VPN'
$null = New-Item -ItemType Directory -Path $profile -Force
$marker = Join-Path $profile 'levik-upgrade-qa.bin'
$bytes = [System.Text.Encoding]::UTF8.GetBytes('isolated-private-data-preserved')
$encrypted = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
[System.IO.File]::WriteAllBytes($marker, $encrypted)
$expectedMarker = (Get-FileHash $marker -Algorithm SHA256).Hash

$installer = (Resolve-Path -LiteralPath $Candidate).Path
$installed = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
if ($installed.ExitCode -ne 0) { throw 'Candidate installer failed' }
if ((Get-Service LevikVpnNetwork).Status -ne 'Running') { throw 'Network service did not start' }
if ((Get-FileHash $marker -Algorithm SHA256).Hash -ne $expectedMarker) { throw 'Upgrade changed stored user data' }
$restored = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($marker), $null, 'CurrentUser')
if ([System.Text.Encoding]::UTF8.GetString($restored) -ne [System.Text.Encoding]::UTF8.GetString($bytes)) {
    throw 'The same account could not decrypt its data after the update'
}

$machineRoot = Join-Path $env:ProgramFiles 'Levik VPN'
$application = Join-Path $machineRoot 'Levik VPN.exe'
$helper = Join-Path $machineRoot 'resources\kill-switch\levik-vpn-service.exe'
if (-not (Test-Path -LiteralPath $application)) { throw 'Candidate is absent from Program Files' }
& $helper check
if ($LASTEXITCODE -ne 5) { throw 'Service accepted a request from outside the installed GUI' }
Write-Host 'Windows installer preserved per-user data and started the service with restricted access.'
