<#
.SYNOPSIS
Create a separate FlowCell Krita preview from an already-built Windows runtime.
.DESCRIPTION
Requires a completed isolated Krita build and its pinned LLVM MinGW toolchain,
and the existing Stencil Assistants preview launcher and host. Creates a unique
new directory beneath OutputDirectory, copies the full build runtime, the four
LLVM runtime DLLs, Qt plugins and QML files, and the isolated launcher. It never
modifies an existing preview, shortcut, profile, stock Krita, or user artwork;
it does not delete files, launch an app, or run tests. If copying fails, the new
partial directory is retained for inspection.
.EXAMPLE
./Prepare-NativePreview.ps1 -BuildRoot D:\ka-build -PreviousPreview D:\some-preview -OutputDirectory D:\ka-build\packages
.NOTES
This is an unverified development preview; static dependency checks do not prove
that the copied application, Python plugins, or GUI integrations run correctly.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$BuildRoot,
    [Parameter(Mandatory = $true)][string]$PreviousPreview,
    [Parameter(Mandatory = $true)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$runtime = [IO.Path]::GetFullPath((Join-Path $BuildRoot '_install')).TrimEnd('\')
$previous = [IO.Path]::GetFullPath($PreviousPreview).TrimEnd('\')
$output = [IO.Path]::GetFullPath($OutputDirectory).TrimEnd('\')
$toolchain = [IO.Path]::GetFullPath((Join-Path $BuildRoot 'tools\llvm-mingw-20251118-ucrt-x86_64\x86_64-w64-mingw32\bin'))
if (!(Test-Path -LiteralPath $output -PathType Container)) { throw 'OutputDirectory must already exist.' }
if (($output + '\').StartsWith(($runtime + '\'), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'OutputDirectory cannot be inside the source runtime.'
}
$requiredRuntime = @(
    'bin\krita.dll', 'bin\Qt5Core.dll', 'bin\Qt5Widgets.dll',
    'lib\kritaplugins\kritaflowcellhistory.dll', 'lib\kritaplugins\kritaflowcellsmoothing.dll',
    'lib\kritaplugins\kritaassistanttool.dll', 'lib\kritaplugins\kritaflowcellbrushsize.dll',
    'plugins\platforms\qwindows.dll', 'python\python313.zip',
    'python\python313.dll', 'lib\site-packages\PyQt5\QtCore.pyd',
    'lib\krita-python-libs\krita', 'share\krita', 'qml'
)
foreach ($relative in $requiredRuntime) {
    if (!(Test-Path -LiteralPath (Join-Path $runtime $relative))) { throw "Missing runtime component: $relative" }
}
$compilerDlls = @('libc++.dll', 'libomp.dll', 'libunwind.dll', 'libwinpthread-1.dll')
foreach ($name in $compilerDlls) {
    if (!(Test-Path -LiteralPath (Join-Path $toolchain $name) -PathType Leaf)) { throw "Missing toolchain DLL: $name" }
    if (Test-Path -LiteralPath (Join-Path $runtime "bin\$name")) { throw "Runtime already has $name; inspect the conflict." }
}
foreach ($relative in @('Start-Stencil-Assistants.ps1', 'tools\KritaPreviewHost.cs', 'bin\KritaStencilPreview.exe')) {
    if (!(Test-Path -LiteralPath (Join-Path $previous $relative) -PathType Leaf)) { throw "Missing preview launcher component: $relative" }
    if (Test-Path -LiteralPath (Join-Path $runtime $relative)) { throw "Runtime already has launcher component: $relative" }
}
if (Test-Path -LiteralPath (Join-Path $runtime 'bin\qt.conf')) { throw 'Runtime already has qt.conf; inspect its configuration.' }

# The known packaged Qt layout places the plugin and QML directories beside
# the executable. Refuse collisions rather than silently merging source files.
$binNames = @{}
foreach ($item in Get-ChildItem -LiteralPath (Join-Path $runtime 'bin') -Force) { $binNames[$item.Name.ToLowerInvariant()] = $true }
foreach ($folder in @('plugins', 'qml')) {
    foreach ($item in Get-ChildItem -LiteralPath (Join-Path $runtime $folder) -Force) {
        $key = $item.Name.ToLowerInvariant()
        if ($binNames.ContainsKey($key)) { throw "Qt deployment name collision: $($item.Name)" }
        $binNames[$key] = $true
    }
}
if ($binNames.ContainsKey('translations')) { throw 'Qt translation directory already exists under bin.' }

$name = 'FlowCell-Krita-Preview-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N')
$destination = Join-Path $output $name
if (Test-Path -LiteralPath $destination) { throw 'Generated destination unexpectedly exists.' }
New-Item -ItemType Directory -Path $destination -ErrorAction Stop | Out-Null
try {
    foreach ($item in Get-ChildItem -LiteralPath $runtime -Force) {
        Copy-Item -LiteralPath $item.FullName -Destination $destination -Recurse -ErrorAction Stop
    }
    $bin = Join-Path $destination 'bin'
    foreach ($name in $compilerDlls) {
        Copy-Item -LiteralPath (Join-Path $toolchain $name) -Destination (Join-Path $bin $name) -ErrorAction Stop
    }
    foreach ($folder in @('plugins', 'qml')) {
        foreach ($item in Get-ChildItem -LiteralPath (Join-Path $runtime $folder) -Force) {
            Copy-Item -LiteralPath $item.FullName -Destination $bin -Recurse -ErrorAction Stop
        }
    }
    Copy-Item -LiteralPath (Join-Path $runtime 'translations') -Destination (Join-Path $bin 'translations') -Recurse -ErrorAction Stop
    Copy-Item -LiteralPath (Join-Path $previous 'Start-Stencil-Assistants.ps1') -Destination $destination -ErrorAction Stop
    New-Item -ItemType Directory -Path (Join-Path $destination 'tools') -ErrorAction Stop | Out-Null
    Copy-Item -LiteralPath (Join-Path $previous 'tools\KritaPreviewHost.cs') -Destination (Join-Path $destination 'tools') -ErrorAction Stop
    Copy-Item -LiteralPath (Join-Path $previous 'bin\KritaStencilPreview.exe') -Destination $bin -ErrorAction Stop
    Copy-Item -LiteralPath (Join-Path $BuildRoot 'krita\packaging\windows\qt.conf') -Destination (Join-Path $bin 'qt.conf') -ErrorAction Stop
    $files = @('bin\krita.dll', 'bin\libkritaui.dll', 'bin\KritaStencilPreview.exe',
               'lib\kritaplugins\kritaflowcellhistory.dll', 'lib\kritaplugins\kritaflowcellsmoothing.dll',
               'lib\kritaplugins\kritaassistanttool.dll', 'lib\kritaplugins\kritaflowcellbrushsize.dll')
    $inventory = foreach ($relative in $files) {
        $file = Get-Item -LiteralPath (Join-Path $destination $relative)
        [ordered]@{ path = $relative; bytes = $file.Length; sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash }
    }
    [ordered]@{ sourceRuntime = $runtime; createdUtc = [DateTime]::UtcNow.ToString('o'); files = @($inventory); runtimeVerified = $false } |
        ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $destination 'flowcell-preview-inventory.json') -Encoding UTF8
    Write-Output "Created preview: $destination"
    Write-Output 'Runtime interaction was not checked. Use the included isolated launcher when ready.'
} catch {
    Write-Warning "The partial preview was retained at $destination"
    throw
}
