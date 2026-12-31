# Run in the user's actual PowerShell window. Inspect resolution only.
# Never launch a discovered command, emit paths or change the environment.
[CmdletBinding()]
param([string]$BinDirectory)

$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
    throw 'Windows PowerShell or PowerShell on Windows is required.'
}
if (-not $BinDirectory) {
    $root = $env:HERMES_HOME
    if (-not $root) {
        if (-not $env:LOCALAPPDATA) { throw 'Confirm the Hermes Agent bin directory.' }
        $root = [IO.Path]::Combine($env:LOCALAPPDATA, 'hermes' + $env:HERMES_DATA_DIR_SUFFIX)
    }
    if ($root.TrimEnd('\/'.ToCharArray()) -match '[\\/]profiles[\\/][^\\/]+$') {
        throw 'Confirm the installation root, then pass -BinDirectory for the Agent.'
    }
    $BinDirectory = [IO.Path]::Combine($root, 'bin')
}
if ($BinDirectory -notmatch '^[A-Za-z]:[\\/]' -or $BinDirectory.Contains(';')) {
    throw 'Confirm a local absolute Hermes Agent bin directory.'
}
$bin = [IO.Path]::GetFullPath($BinDirectory).TrimEnd('\')
if ([IO.Path]::GetFileName($bin) -ine 'bin') {
    throw 'Use the Agent bin directory, never the Desktop application folder.'
}
$exe = [IO.Path]::Combine($bin, 'hermes.exe')
$cmd = [IO.Path]::Combine($bin, 'hermes.cmd')

function Test-PathEntry([string]$PathValue) {
    foreach ($part in ($PathValue -split ';')) {
        $item = $part.Trim().Trim('"').Replace('/', '\').TrimEnd('\')
        if ($item -ieq $bin) { return $true }
    }
    return $false
}

# Do not filter by Application: a function or alias may shadow a valid launcher.
$commands = @(Microsoft.PowerShell.Core\Get-Command -Name hermes -All -ErrorAction SilentlyContinue)
$first = if ($commands.Count) { $commands[0] }
$state = 'unresolved'
if ($first) {
    if ($first.CommandType -ne 'Application') { $state = 'shadowed' }
    elseif ($first.Path -ieq $exe -and [IO.File]::Exists($exe)) { $state = 'matched_exe' }
    elseif ($first.Path -ieq $cmd -and [IO.File]::Exists($cmd)) { $state = 'matched_cmd' }
    else { $state = 'other_target' }
}
[pscustomobject]@{
    resolution = $state
    candidateCount = $commands.Count
    exeExists = [IO.File]::Exists($exe)
    cmdExists = [IO.File]::Exists($cmd)
    processPath = Test-PathEntry $env:Path
    userPath = Test-PathEntry ([Environment]::GetEnvironmentVariable('Path', 'User'))
    machinePath = Test-PathEntry ([Environment]::GetEnvironmentVariable('Path', 'Machine'))
    hermesVerified = $false
} | ConvertTo-Json -Compress
