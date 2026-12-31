# Run in an isolated Windows PowerShell 5.1 or PowerShell 7 process.
# All fake tools and environment changes are confined to this test process.
$ErrorActionPreference = 'Stop'
$probe = Join-Path $PSScriptRoot '..\..\skills\daydayos-doctor\scripts\check-hermes.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("doctor isolated " + [guid]::NewGuid())
$bin = Join-Path $fixture 'hermes\bin'
$desktop = Join-Path $fixture 'win-unpacked'
$decoy = Join-Path $fixture 'hermes\bin-old'
$marker = Join-Path $fixture 'called.txt'
$cmd = Join-Path $bin 'hermes.cmd'
$exe = Join-Path $bin 'hermes.exe'
$old = @{}
foreach ($name in 'Path','PATHEXT','LOCALAPPDATA','HERMES_HOME','HERMES_DATA_DIR_SUFFIX') {
    $old[$name] = [Environment]::GetEnvironmentVariable($name)
}

function Assert-Report([string]$State, [bool]$InProcess, [bool]$Exe, [bool]$Cmd) {
    $before = $env:Path
    $raw = & $probe
    $report = $raw | ConvertFrom-Json
    # Persistent PATH entries may refer to %LOCALAPPDATA% or %HERMES_HOME%
    # and expand to the fixture. Do not assume anything about their contents.
    if ($report.resolution -ne $State -or $report.processPath -ne $InProcess -or
        $report.exeExists -ne $Exe -or $report.cmdExists -ne $Cmd -or
        $report.userPath -isnot [bool] -or $report.machinePath -isnot [bool] -or
        $report.hermesVerified -ne $false) {
        throw "Expected $State, got $raw"
    }
    if ($raw -match 'doctor isolated' -or $before -cne $env:Path -or [IO.File]::Exists($marker)) {
        throw 'Probe leaked a path, changed the session or ran a candidate.'
    }
}
try {
    foreach ($dir in $bin,$desktop,$decoy) { [void][IO.Directory]::CreateDirectory($dir) }
    $env:LOCALAPPDATA = $fixture
    $env:HERMES_HOME = $null
    $env:HERMES_DATA_DIR_SUFFIX = $null
    $env:PATHEXT = '.COM;.EXE;.BAT;.CMD'
    $env:Path = $decoy
    Assert-Report unresolved $false $false $false

    [IO.File]::WriteAllText($cmd, ('@echo called > "' + $marker + '"'))
    Assert-Report unresolved $false $false $true
    $env:Path = "$decoy;$bin\"
    Assert-Report matched_cmd $true $false $true
    [IO.File]::WriteAllText($exe, 'Detection only, not an executable')
    Assert-Report matched_exe $true $true $true

    [IO.File]::WriteAllText((Join-Path $desktop 'Hermes.exe'), 'Wrong program')
    $env:Path = "$desktop;$bin"
    Assert-Report other_target $true $true $true
    $env:Path = $bin
    & {
        function hermes { throw 'A function must not run.' }
        Assert-Report shadowed $true $true $true
    }
    & {
        Set-Alias -Name hermes -Value Get-Date -Scope Local
        Assert-Report shadowed $true $true $true
    }
    $env:HERMES_HOME = Join-Path $fixture 'custom agent'
    Assert-Report other_target $false $false $false
    $customBin = Join-Path $env:HERMES_HOME 'bin'
    [void][IO.Directory]::CreateDirectory($customBin)
    [IO.File]::Copy($cmd, (Join-Path $customBin 'hermes.cmd'))
    $env:Path = $customBin
    Assert-Report matched_cmd $true $false $true
    'Windows command resolution checks passed.'
} finally {
    foreach ($name in $old.Keys) { [Environment]::SetEnvironmentVariable($name, $old[$name], 'Process') }
    if ([IO.Directory]::Exists($fixture)) { [IO.Directory]::Delete($fixture, $true) }
}
