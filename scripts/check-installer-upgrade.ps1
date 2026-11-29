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
$restored = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($marker), $null, 'CurrentUser')
if ([System.Text.Encoding]::UTF8.GetString($restored) -ne [System.Text.Encoding]::UTF8.GetString($bytes)) {
    throw 'The same account could not decrypt its data after the update'
}

if (-not (Test-Path -LiteralPath $application)) { throw 'Candidate is absent from Program Files' }
& $helper check
if ($LASTEXITCODE -ne 5) { throw "Expected an explicit rejection for a request from outside the installed GUI. Exit code: $LASTEXITCODE" }

$fixtureId = [Guid]::NewGuid().ToString('N')
$account = 'LevikQA-' + $fixtureId.Substring(0, 10)
$fixture = Join-Path $env:ProgramData "LevikUpgrade-$fixtureId"
$result = Join-Path $fixture 'result.txt'
$launcher = @'
$ErrorActionPreference = 'Stop'
$result = '__RESULT__'
$app = '__APPLICATION__'
$profile = Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)) 'levik-vpn-windows'
$process = $null
try {
    $principal = [System.Security.Principal.WindowsPrincipal]::new(
        [System.Security.Principal.WindowsIdentity]::GetCurrent())
    if ($principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator) -or
        (Get-Process -Id $PID).SessionId -eq 0) { throw 'The test process is not an interactive standard user' }
    $process = Start-Process -FilePath $app -PassThru
    $log = Join-Path $profile 'logs\levik-vpn.log'
    $identityFile = Join-Path $profile 'secure-v1\device_identity.json'
    $until = (Get-Date).AddSeconds(45)
    do {
        $process.Refresh()
        if ($process.HasExited) { throw "GUI exited before initializing the network service. Exit code: $($process.ExitCode)" }
        if ((Test-Path -LiteralPath $log) -and
            (Test-Path -LiteralPath $identityFile) -and
            (Select-String -LiteralPath $log -SimpleMatch 'Levik VPN network service ready' -Quiet)) {
            [IO.File]::WriteAllText($result, 'OK')
            exit 0
        }
        if (Test-Path -LiteralPath $log) {
            $failure = Select-String -LiteralPath $log -Pattern 'Levik VPN network service unavailable \(code [0-9]+\)' | Select-Object -First 1
            if ($failure) { throw $failure.Matches[0].Value }
        }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $until)
    throw 'The installed GUI did not authenticate to the network service'
} catch {
    [IO.File]::WriteAllText($result, $_.Exception.Message)
    exit 1
} finally {
    if ($null -ne $process -and -not $process.HasExited) { Stop-Process -Id $process.Id -ErrorAction SilentlyContinue }
}
'@
$launcher = $launcher.Replace('__RESULT__', $result.Replace("'", "''")).Replace('__APPLICATION__', $application.Replace("'", "''"))
$powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$password = ConvertTo-SecureString ([Guid]::NewGuid().ToString('N') + 'Aa9!') -AsPlainText -Force
$localUser = New-LocalUser -Name $account -Password $password
$launch = $null
try {
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $localUser
    $null = New-Item -ItemType Directory -Path $fixture
    $launchScript = Join-Path $fixture 'launch.ps1'
    Set-Content -LiteralPath $launchScript -Value $launcher -Encoding utf8BOM
    & icacls.exe $fixture /grant ("*{0}:(OI)(CI)(M)" -f $localUser.SID.Value) /Q
    if ($LASTEXITCODE -ne 0) { throw 'Could not give the fixture user access to its result directory' }
    $credential = [pscredential]::new("$env:COMPUTERNAME\$account", $password)
    # The host runs as an administrator. Start the script as the standard user
    # with a short command line for CreateProcessWithLogonW.
    $launchOptions = @{
        FilePath = $powerShell
        ArgumentList = ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}"' -f $launchScript)
        Credential = $credential
        LoadUserProfile = $true
        WorkingDirectory = $fixture
        PassThru = $true
    }
    $launch = Start-Process @launchOptions
    if (-not $launch.WaitForExit(65000) -or -not (Test-Path -LiteralPath $result)) {
        throw 'Interactive standard-user launch did not return a result'
    }
    $status = Get-Content -LiteralPath $result -Raw
    if ($launch.ExitCode -ne 0 -or $status -ne 'OK') { throw $status }
} finally {
    if ($null -ne $launch -and -not $launch.HasExited) { Stop-Process -Id $launch.Id -ErrorAction SilentlyContinue }
    Remove-LocalUser -SID $localUser.SID -ErrorAction SilentlyContinue
}
Write-Host 'Windows upgrade preserved per-user data and the unelevated installed GUI authenticated to the restricted network service.'
