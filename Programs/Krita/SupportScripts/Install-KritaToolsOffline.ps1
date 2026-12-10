<#
.SYNOPSIS
Activate the 35 FlowCell Krita Tools contributions in one installed profile.
.DESCRIPTION
Requires the development Krita catalog next to this script and an installed
FlowCell resource root with its installed marker and runtime configuration.
Refuses while the exact installed frontend or owned headless backend is running.
Copies only missing new catalog packages, backs up the existing manifest and
registration, and appends missing declarations without changing Button layouts.
Conflicting existing files/entries are never overwritten. It does not launch,
stop, or control programs, change artwork, or remove files. A failed partial
install is retained with its backup for inspection. Run FlowCell afterward to
perform its normal source synchronization. FixtureMode is restricted to a
non-reparse directory under the OS temporary directory and uses fixture mutexes.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$ResourceRoot,
    [switch]$FixtureMode
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ids = @(
  'plain-krita.tools.brush-size',
  'plain-krita.tools.guide-ellipse','plain-krita.tools.guide-ruler','plain-krita.tools.guide-perspective',
  'plain-krita.tools.guide-show-assistants','plain-krita.tools.guide-snap-assistants',
  'plain-krita.tools.guide-show-grid','plain-krita.tools.guide-snap-grid',
  'plain-krita.tools.photo-paint','plain-krita.tools.photo-file','plain-krita.tools.photo-document',
  'plain-krita.tools.smoothing','plain-krita.tools.palette',
  'plain-krita.tools.fit-ellipse','plain-krita.tools.fit-circle','plain-krita.tools.fit-line',
  'plain-krita.tools.transform-stroke','plain-krita.tools.warp-stroke','plain-krita.tools.history',
  'plain-krita.tools.stencil-set-reference','plain-krita.tools.stencil-reference-guide',
  'plain-krita.tools.stencil-reference-layer','plain-krita.tools.stencil-group-together',
  'plain-krita.tools.stencil-group-separately','plain-krita.tools.stencil-align-left',
  'plain-krita.tools.stencil-align-hcenter','plain-krita.tools.stencil-align-right',
  'plain-krita.tools.stencil-align-outside-left','plain-krita.tools.stencil-align-outside-right',
  'plain-krita.tools.stencil-align-top','plain-krita.tools.stencil-align-vcenter',
  'plain-krita.tools.stencil-align-bottom','plain-krita.tools.stencil-align-outside-top',
  'plain-krita.tools.stencil-align-outside-bottom','plain-krita.tools.stencil-align-centers'
)
$sourceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd('\')
$resource = [IO.Path]::GetFullPath($ResourceRoot).TrimEnd('\')
function Read-Json([string]$Path) {
    $raw = [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8)
    return ($raw.TrimStart([char]0xFEFF) | ConvertFrom-Json)
}
function Assert-PlainTreePath([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "A package path is a reparse point: $Path" }
}
function Get-Sha256([string]$Path) {
    $stream = [IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','') }
    finally { $sha.Dispose(); $stream.Dispose() }
}
function Get-TreeInventory([string]$Root) {
    Assert-PlainTreePath $Root
    $base = [IO.Path]::GetFullPath($Root).TrimEnd('\')
    $pending = New-Object 'System.Collections.Generic.Stack[string]'
    $pending.Push($base)
    $files = @{}
    while ($pending.Count -gt 0) {
        $directory = $pending.Pop()
        foreach ($entry in Get-ChildItem -LiteralPath $directory -Force) {
            Assert-PlainTreePath $entry.FullName
            $relative = $entry.FullName.Substring($base.Length + 1).Replace('\','/').ToLowerInvariant()
            $key = $(if ($entry.PSIsContainer) { 'directory:' } else { 'file:' }) + $relative
            if ($files.ContainsKey($key)) { throw "Ambiguous package path: $relative" }
            if ($entry.PSIsContainer) { $files[$key] = ''; $pending.Push($entry.FullName); continue }
            $files[$key] = Get-Sha256 $entry.FullName
        }
    }
    return ,$files
}
function Test-InventoryEqual($Left, $Right) {
    if ($Left.Count -ne $Right.Count) { return $false }
    foreach ($key in $Left.Keys) {
        if (-not $Right.ContainsKey($key) -or $Left[$key] -cne $Right[$key]) { return $false }
    }
    return $true
}
function Assert-NoOwnedProcess([string]$Root) {
    $frontend = Join-Path $Root 'flowcell_frontend.exe'
    $backend = Join-Path $Root 'flowcellbackend\FlowCellBackend.ahk'
    $runtimes = @((Join-Path $Root 'flowcellbackend\runtime\AutoHotkey64.exe'),
                  (Join-Path $Root 'flowcellbackend\runtime\AutoHotkey.exe'))
    $processes = Get-CimInstance Win32_Process -ErrorAction Stop
    foreach ($process in $processes) {
        if ($process.Name -ieq 'flowcell_frontend.exe') {
            if (-not $process.ExecutablePath) { throw 'Cannot inspect a FlowCell frontend process path; no changes were made.' }
            if ($process.ExecutablePath -ieq $frontend) { throw 'Close the installed FlowCell frontend before activating these Tools.' }
        }
        if ($process.Name -iin @('AutoHotkey64.exe','AutoHotkey.exe')) {
            if (-not $process.ExecutablePath) { throw 'Cannot inspect an AutoHotkey process path; no changes were made.' }
            foreach ($runtime in $runtimes) {
                if ($process.ExecutablePath -ine $runtime) { continue }
                if (-not $process.CommandLine) { throw 'Cannot inspect the installed AutoHotkey command line; no changes were made.' }
                $pattern = '(?i)^\s*"?' + [regex]::Escape($runtime) + '"?\s+"?' + [regex]::Escape($backend) + '"?\s+--headless(?=\s|$)'
                if ($process.CommandLine -match $pattern) { throw 'Close the installed FlowCell background backend before activating these Tools.' }
            }
        }
    }
}
function Insert-JsonArrayEntries([string]$Raw, [string]$Field, [object[]]$Entries) {
    if ($Entries.Count -eq 0) { return $Raw }
    $pattern = '"' + [regex]::Escape($Field) + '"\s*:\s*\['
    $matches = [regex]::Matches($Raw, $pattern)
    if ($matches.Count -ne 1) { throw "Could not uniquely locate $Field in JSON." }
    $match = $matches[0]
    $at = $match.Index + $match.Length
    $encoded = @($Entries | ForEach-Object { $_ | ConvertTo-Json -Depth 50 -Compress }) -join ",`r`n    "
    $empty = $Raw.Substring($at) -match '^\s*\]'
    $separator = if ($empty) { '' } else { ',' }
    return $Raw.Substring(0,$at) + "`r`n    " + $encoded + $separator + $Raw.Substring($at)
}
function Same-Json($Left,$Right) {
    return (($Left | ConvertTo-Json -Depth 50 -Compress) -ceq ($Right | ConvertTo-Json -Depth 50 -Compress))
}
function Write-AtomicReplacement([string]$Path,[string]$Content,[string]$BackupPath) {
    $temporary = $Path + '.krita-tools-' + [Guid]::NewGuid().ToString('N') + '.tmp'
    $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes($Content)
    $stream = [IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
    [IO.File]::Replace($temporary,$Path,$BackupPath)
}
if (!(Test-Path -LiteralPath (Join-Path $resource 'flowcell-installed.json') -PathType Leaf)) { throw 'ResourceRoot is not an installed FlowCell resource root.' }
$configPath = Join-Path $resource 'flowcell.runtime.json'
if (!(Test-Path -LiteralPath $configPath -PathType Leaf)) { throw 'Installed FlowCell runtime configuration is missing; refusing to guess its local data root.' }
$config = Read-Json $configPath
if (-not $config.localRoot -or -not [IO.Path]::IsPathRooted([string]$config.localRoot)) { throw 'Installed runtime configuration has no absolute localRoot.' }
$local = [IO.Path]::GetFullPath([string]$config.localRoot).TrimEnd('\')
if ($FixtureMode) {
    $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if (-not ($resource + '\').StartsWith($temp,[StringComparison]::OrdinalIgnoreCase) -or
        -not ($local + '\').StartsWith($temp,[StringComparison]::OrdinalIgnoreCase)) { throw 'FixtureMode requires both roots beneath the OS temporary directory.' }
    foreach ($start in @($resource,$local)) {
        $cursor = Get-Item -LiteralPath $start -Force
        while ($cursor -and $cursor.FullName.Length -ge $temp.TrimEnd('\').Length) {
            if (($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'FixtureMode refuses reparse points.' }
            $cursor = $cursor.Parent
        }
    }
}
$manifestPath = Join-Path $local 'Programs\Krita\flowcell.program.json'
$registrationPath = Join-Path $local 'program-registration\plain-krita.json'
$tools = Join-Path $local 'Programs\Krita\Krita Git Scripts\Tools'
foreach ($path in @($local, (Split-Path -Parent $manifestPath), (Split-Path -Parent $registrationPath), $tools, $manifestPath, $registrationPath)) { Assert-PlainTreePath $path }
$source = Read-Json (Join-Path $sourceRoot 'flowcell.program.json')
$installed = Read-Json $manifestPath
$registration = Read-Json $registrationPath
if ($source.programId -cne 'plain-krita' -or $installed.programId -cne 'plain-krita' -or
    $registration.programId -cne 'plain-krita' -or $registration.programName -cne 'Krita') { throw 'Krita catalog or registration identity does not match.' }
$manifestRaw = [IO.File]::ReadAllText($manifestPath,[Text.Encoding]::UTF8)
$registrationRaw = [IO.File]::ReadAllText($registrationPath,[Text.Encoding]::UTF8)
$manifestHash = Get-Sha256 $manifestPath
$registrationHash = Get-Sha256 $registrationPath
$newManifest = @(); $newRegistration = @(); $copies = @()
foreach ($id in $ids) {
    $matches = @($source.bundledSources | Where-Object { $_.id -ceq $id })
    if ($matches.Count -ne 1) { throw "Source catalog does not contain exactly one '$id'." }
    $entry = $matches[0]
    if ($entry.panelName -cne 'Tools' -or $entry.importKind -cne 'script' -or
        $entry.sourcePath -notmatch '^Krita Git Scripts/Tools/[^/\\]+$') { throw "Unexpected source declaration for '$id'." }
    $folder = Split-Path -Leaf ($entry.sourcePath.Replace('/','\'))
    if ($folder -in @('.','..')) { throw "Unsafe package folder for '$id'." }
    $package = Join-Path $sourceRoot ($entry.sourcePath.Replace('/','\'))
    $destination = Join-Path $tools $folder
    $packageManifest = Read-Json (Join-Path $package 'flowcell.script.json')
    if ($packageManifest.id -cne $id -or $packageManifest.program -cne 'Krita') { throw "Package identity mismatch for '$id'." }
    $inventory = Get-TreeInventory $package
    $current = @($installed.bundledSources | Where-Object { $_.id -ceq $id })
    if ($current.Count -gt 1 -or ($current.Count -eq 1 -and -not (Same-Json $current[0] $entry))) { throw "Conflicting installed catalog entry: $id" }
    $other = @($installed.bundledSources | Where-Object { $_.id -cne $id -and $_.sourcePath -ieq $entry.sourcePath })
    if ($other.Count -gt 0) { throw "Another installed catalog entry owns package path '$($entry.sourcePath)'." }
    if ($current.Count -eq 0) { $newManifest += $entry }
    $active = @($registration.enabledSources | Where-Object { $_.sourceId -ceq $id })
    if ($active.Count -gt 1 -or ($active.Count -eq 1 -and ($active[0].panelName -cne 'Tools' -or $active[0].version -cne $entry.version))) { throw "Conflicting enabled contribution: $id" }
    if ($active.Count -eq 0) { $newRegistration += [ordered]@{sourceId=$id; panelName='Tools'; version=$entry.version} }
    if (Test-Path -LiteralPath $destination) {
        if (-not (Test-InventoryEqual $inventory (Get-TreeInventory $destination))) { throw "Existing package differs and will not be overwritten: $destination" }
    } else { $copies += [pscustomobject]@{ Source=$package; Destination=$destination; Inventory=$inventory } }
}
$newManifestRaw = Insert-JsonArrayEntries $manifestRaw 'bundledSources' $newManifest
$newRegistrationRaw = Insert-JsonArrayEntries $registrationRaw 'enabledSources' $newRegistration
$null = $newManifestRaw.TrimStart([char]0xFEFF) | ConvertFrom-Json
$null = $newRegistrationRaw.TrimStart([char]0xFEFF) | ConvertFrom-Json
Assert-NoOwnedProcess $resource
$frontendMutex = $null; $backendMutex = $null; $frontendOwned = $false; $backendOwned = $false
try {
    $fixtureId = [Guid]::NewGuid().ToString('N')
    $frontendName = if ($FixtureMode) { 'Local\FlowCell.KritaFixture.Frontend.' + $fixtureId } else { 'Local\com.flowcell.frontend.single-instance-v2-installed' }
    $created = $false
    $frontendMutex = New-Object Threading.Mutex($true,$frontendName,[ref]$created)
    if (-not $created) { throw 'The installed FlowCell frontend is running or starting; no changes were made.' }
    $frontendOwned = $true
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $backendName = if ($FixtureMode) { 'Local\FlowCell.KritaFixture.Backend.' + $fixtureId } else { 'Local\FlowCell.AutoHotkey.' + $sid }
    $backendMutex = New-Object Threading.Mutex($false,$backendName)
    try { $backendOwned = $backendMutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $backendOwned = $true }
    if (-not $backendOwned) { throw 'The FlowCell backend is starting; no changes were made.' }
    Assert-NoOwnedProcess $resource
    if ((Get-Sha256 $manifestPath) -cne $manifestHash -or
        (Get-Sha256 $registrationPath) -cne $registrationHash) { throw 'Installed state changed during preflight; no changes were made.' }
    if ($newManifest.Count -eq 0 -and $newRegistration.Count -eq 0 -and $copies.Count -eq 0) { Write-Output 'All 35 contributions are already present and match.'; return }
    $backup = Join-Path (Join-Path $local 'backups') ('krita-tools-activation-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
    Copy-Item -LiteralPath $manifestPath -Destination (Join-Path $backup 'flowcell.program.json') -ErrorAction Stop
    Copy-Item -LiteralPath $registrationPath -Destination (Join-Path $backup 'plain-krita.json') -ErrorAction Stop
    foreach ($copy in $copies) {
        if (Test-Path -LiteralPath $copy.Destination) { throw "Package appeared during activation; inspect backup at $backup" }
        Copy-Item -LiteralPath $copy.Source -Destination $copy.Destination -Recurse -ErrorAction Stop
        if (-not (Test-InventoryEqual $copy.Inventory (Get-TreeInventory $copy.Destination))) { throw "Copied package did not match source; inspect backup at $backup" }
    }
    Assert-NoOwnedProcess $resource
    if ((Get-Sha256 $manifestPath) -cne $manifestHash -or
        (Get-Sha256 $registrationPath) -cne $registrationHash) { throw "Installed state changed during copying; inspect backup at $backup" }
    if ($newManifest.Count -gt 0) { Write-AtomicReplacement $manifestPath $newManifestRaw (Join-Path $backup 'manifest-atomic-original.json') }
    if ($newRegistration.Count -gt 0) { Write-AtomicReplacement $registrationPath $newRegistrationRaw (Join-Path $backup 'registration-atomic-original.json') }
    Write-Output "Activated $($ids.Count) catalog contributions; copied $($copies.Count) packages. Backup: $backup"
    Write-Output 'Start FlowCell normally to synchronize the new Tools Buttons. Existing layouts were not changed by this helper.'
} finally {
    if ($backendOwned) { $backendMutex.ReleaseMutex() }
    if ($backendMutex) { $backendMutex.Dispose() }
    if ($frontendOwned) { $frontendMutex.ReleaseMutex() }
    if ($frontendMutex) { $frontendMutex.Dispose() }
}
