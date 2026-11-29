$ErrorActionPreference = 'Stop'
$machine = [Microsoft.Win32.RegistryKey]::OpenBaseKey('LocalMachine', 'Registry64')
$settings = $machine.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion')
try {
    $InstallRoot = Join-Path $settings.GetValue('ProgramFilesDir') 'Levik VPN'
} finally {
    $settings.Dispose()
    $machine.Dispose()
}

$trusted = @(
    'S-1-5-18',
    'S-1-5-32-544',
    'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
)
$dangerousAccess = [int64]0x500D0156
function Assert-ProtectedFile($item) {
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw 'Unsafe reparse point in the installation directory'
    }
    $acl = Get-Acl -LiteralPath $item.FullName
    if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $trusted) {
        throw 'Untrusted installation owner'
    }
    $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
    foreach ($rule in $rules) {
        if ($rule.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow -and
            -not ($rule.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly) -and
            ($rule.FileSystemRights.value__ -band $dangerousAccess) -and
            $rule.IdentityReference.Value -notin $trusted) {
            throw 'Installation directory allows non-administrator writes'
        }
    }
}
Assert-ProtectedFile (Get-Item -LiteralPath (Split-Path -Parent $InstallRoot) -Force)
if (Test-Path -LiteralPath $InstallRoot) {
    Assert-ProtectedFile (Get-Item -LiteralPath $InstallRoot -Force)
    foreach ($item in Get-ChildItem -LiteralPath $InstallRoot -Force -Recurse) {
        Assert-ProtectedFile $item
    }
}
