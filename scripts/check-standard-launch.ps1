param([string]$Application = '')
$ErrorActionPreference = 'Stop'

if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Requires an isolated Windows Actions runner'
}

$fixtureId = [Guid]::NewGuid().ToString('N')
$account = 'LevikQA-' + $fixtureId.Substring(0, 10)
$fixture = Join-Path $env:ProgramData "LevikUpgrade-$fixtureId"
$result = Join-Path $fixture 'result.txt'
$launcher = @'
$ErrorActionPreference = 'Stop'
$result = '__RESULT__'
$app = '__APPLICATION__'
$process = $null
try {
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [System.Security.Principal.WindowsPrincipal]::new($identity)
    if ($principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator) -or
        (Get-Process -Id $PID).SessionId -eq 0) { throw 'The test process is not an interactive standard user' }
    $profileKey = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$($identity.User.Value)"
    $profileHome = [Environment]::ExpandEnvironmentVariables(
        (Get-ItemPropertyValue -LiteralPath $profileKey -Name ProfileImagePath))
    if ((Split-Path $profileHome -Leaf) -ne '__ACCOUNT__') { throw 'Windows did not load the fixture user profile' }
    $roaming = Join-Path $profileHome 'AppData\Roaming'
    $local = Join-Path $profileHome 'AppData\Local'
    $null = [IO.Directory]::CreateDirectory($roaming)
    $null = [IO.Directory]::CreateDirectory($local)
    $env:USERPROFILE = $profileHome
    $env:APPDATA = $roaming
    $env:LOCALAPPDATA = $local
    # This account has never signed into Explorer. Initialize its normal
    # AppData known folders before starting Electron.
    $shellFolders = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
    if (-not (Test-Path -LiteralPath $shellFolders)) { $null = New-Item -Path $shellFolders -Force }
    $null = New-ItemProperty -LiteralPath $shellFolders -Name 'AppData' -PropertyType ExpandString -Value $roaming -Force
    $null = New-ItemProperty -LiteralPath $shellFolders -Name 'Local AppData' -PropertyType ExpandString -Value $local -Force
    if (-not $app) {
        [IO.File]::WriteAllText($result, 'OK')
        exit 0
    }
    $profile = Join-Path $roaming 'levik-vpn-windows'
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
$launcher = $launcher.Replace('__RESULT__', $result.Replace("'", "''")).Replace('__APPLICATION__', $Application.Replace("'", "''"))
$launcher = $launcher.Replace('__ACCOUNT__', $account)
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
    if (-not $launch.WaitForExit(65000)) { throw 'Interactive standard-user launch timed out' }
    if (-not (Test-Path -LiteralPath $result)) {
        throw "Standard-user launcher did not write a result. Exit code: $($launch.ExitCode). Runner session: $((Get-Process -Id $PID).SessionId)"
    }
    $status = Get-Content -LiteralPath $result -Raw
    if ($launch.ExitCode -ne 0 -or $status -ne 'OK') { throw $status }
} finally {
    if ($null -ne $launch -and -not $launch.HasExited) { Stop-Process -Id $launch.Id -ErrorAction SilentlyContinue }
    Remove-LocalUser -SID $localUser.SID -ErrorAction SilentlyContinue
}
