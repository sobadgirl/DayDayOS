# Windows PowerShell 5.1 / PowerShell 7. Inventory only, never a readiness test.
# Do not launch tools from PATH: even a version flag can start a Store alias
# or make a version manager download a runtime on a fresh machine.
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    '{"platform":"unsupported","hermesVerified":false}'
    return
}

$cpu = $env:PROCESSOR_ARCHITEW6432
if (-not $cpu) { $cpu = $env:PROCESSOR_ARCHITECTURE }
$arch = switch ($cpu) {
    'AMD64' { 'x64' }
    'ARM64' { 'arm64' }
    'x86'   { 'x86' }
    default { 'unknown' }
}

# Check each parent before descending, avoiding network drives, junctions
# and cloud placeholders. A skipped directory may contain working tools.
function Test-LocalDirectory([string]$directory) {
    if ($directory -notmatch '^[A-Za-z]:[\\/]') { return $false }
    try {
        $path = [IO.Path]::GetFullPath($directory)
        $root = [IO.Path]::GetPathRoot($path)
        if ([IO.DriveInfo]::new($root).DriveType -ne [IO.DriveType]::Fixed) { return $false }
        $current = $root
        foreach ($part in $path.Substring($root.Length).Split('\')) {
            if (-not $part) { continue }
            $current = [IO.Path]::Combine($current, $part)
            if ([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) { return $false }
        }
        return [IO.Directory]::Exists($path)
    } catch { return $false }
}

# Report only product metadata that matches the tool. Leave ambiguous
# versions, shims and launchers for a separate runtime check.
$products = @{
    node    = '^Node\.js$'
    python  = '^Python$'
    python3 = '^Python$'
    git     = '^Git( for Windows)?$'
    curl    = '^curl$'
    uv      = '^uv$'
}
function Get-VersionHint([string]$tool, [string]$file) {
    try {
        if ($tool -eq 'npm') {
            $dir = [IO.Path]::Combine([IO.Path]::GetDirectoryName($file), 'node_modules\npm')
            if (-not (Test-LocalDirectory $dir)) { return }
            $manifest = [IO.FileInfo]::new([IO.Path]::Combine($dir, 'package.json'))
            if (-not $manifest.Exists -or $manifest.Length -gt 262144 -or
                ($manifest.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return }
            $pkg = [IO.File]::ReadAllText($manifest.FullName) | ConvertFrom-Json -ErrorAction Stop
            if ($pkg.name -ne 'npm' -or $pkg.version -isnot [string]) { return }
            $version = $pkg.version
        } elseif ($products.ContainsKey($tool) -and $file.EndsWith('.exe')) {
            $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($file)
            if ($info.ProductName -notmatch $products[$tool]) { return }
            $version = $info.ProductVersion
        } else { return }
        if ($version -match '\Av?([0-9]{1,5}(?:\.[0-9]{1,5}){2,3}(?:\.windows\.[0-9]{1,3})?)\z') {
            return $Matches[1]
        }
    } catch { return }
}

$tools = [ordered]@{}
foreach ($tool in 'winget','choco','scoop','git','curl','tar','uv','py','python','python3','node','npm','hermes','wsl') {
    $tools[$tool] = @{ state = 'not_seen'; version = $null }
}
$skipped = $false
foreach ($entry in ($env:PATH -split ';')) {
    $dir = $entry.Trim().Trim('"')
    if (-not $dir) { continue }
    if (-not (Test-LocalDirectory $dir)) { $skipped = $true; continue }
    foreach ($tool in $tools.Keys) {
        $item = $tools[$tool]
        if ($item.state -ne 'not_seen') { continue }
        $extensions = if ($tool -eq 'npm') { '.cmd' } else { '.exe','.cmd','.bat','.ps1' }
        foreach ($extension in $extensions) {
            $file = [IO.Path]::Combine($dir, $tool + $extension)
            if (-not [IO.File]::Exists($file)) { continue }
            if ($file -match '[\\/]WindowsApps[\\/]') {
                $item.state = 'windows_alias'
            } else {
                $item.state = 'visible'
                try {
                    if (-not ([IO.File]::GetAttributes($file) -band [IO.FileAttributes]::ReparsePoint)) {
                        $item.version = Get-VersionHint $tool $file
                    }
                } catch { $item.version = $null }
            }
            break
        }
    }
}
if (Get-Command Invoke-WebRequest -CommandType Cmdlet -ErrorAction SilentlyContinue) {
    $tools['Invoke-WebRequest'] = @{ state = 'visible'; version = $null }
} else {
    $tools['Invoke-WebRequest'] = @{ state = 'not_seen'; version = $null }
}
[ordered]@{
    platform = 'win32'
    arch = $arch
    osVersion = [Environment]::OSVersion.Version.ToString()
    powershell = $PSVersionTable.PSVersion.ToString()
    skippedPathEntries = $skipped
    tools = $tools
    hermesVerified = $false
} | ConvertTo-Json -Depth 4 -Compress
