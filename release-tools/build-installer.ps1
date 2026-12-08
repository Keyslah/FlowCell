<#
Purpose: Build the installer-only release and program ZIPs, including the selected saved Blender themes.
Context: Windows developer/CI tools installed, locked npm dependencies restored.
Inputs: AutoHotkey executable/license, optional output directory, program names and Blender theme library. No credentials required to build.
Writes: Ignored dist and Tauri build output. Prior installer ZIP is recycled before replacement.
Constraints: No portable ZIP, user state, registration, publication, or source mutation.
#>
[CmdletBinding()]
param([string]$AutoHotkeyExe='C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe', [string]$AutoHotkeyLicenseFile='C:\Program Files\AutoHotkey\license.txt', [string]$OutputDirectory, [string]$BlenderThemeLibrary, [string[]]$ProgramNames, [string]$ProgramLocalRoot, [string]$ProgramOwnerMap, [string[]]$CatalogOnlyProgramNames)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent $PSScriptRoot
$output=if($OutputDirectory){[IO.Path]::GetFullPath($OutputDirectory)}else{Join-Path $repo 'dist/release'}
$RepoRoot=$repo
function Stop-Package([string]$Message) { throw "[FlowCell package] $Message" }
. (Join-Path $PSScriptRoot 'program-package-safety.ps1')
. (Join-Path $PSScriptRoot 'blender-theme-packages.ps1')
$programDirs=@(Get-ReleaseProgramDirectories -ProgramNames $ProgramNames)
foreach ($name in $CatalogOnlyProgramNames) {
    if (@($programDirs | Where-Object { $_.Name -eq $name }).Count -ne 1) { Stop-Package "Catalog-only program '$name' is not in the selected release." }
}
$ProgramLocalRoot=Resolve-ProgramProfileLocalRoot -RequestedRoot $ProgramLocalRoot
if (@($programDirs | Where-Object { (Get-ProgramPackageContract $_).Manifest.programId -eq 'blender' }).Count -gt 0) {
    $BlenderThemeLibrary=Resolve-BlenderThemePackageLibrary -LibraryPath $BlenderThemeLibrary
}
# Verify all selected saved profiles before building or replacing any release asset.
Push-Location (Join-Path $repo 'FlowCellFrontend')
try {
    & (Join-Path $repo 'FlowCellFrontend/node_modules/.bin/tsc.cmd') -p tsconfig.button-tests.json --pretty false
    if ($LASTEXITCODE -ne 0) { throw 'Program profile validation modules did not compile.' }
} finally { Pop-Location }
foreach ($programDir in $programDirs) {
    if ($CatalogOnlyProgramNames -contains $programDir.Name) { continue }
    $profileArgs=@((Join-Path $PSScriptRoot 'prepare-program-profile.mjs'),'--program-root',$programDir.FullName,'--local-root',$ProgramLocalRoot)
    if ($ProgramOwnerMap) { $profileArgs+=@('--owner-map',$ProgramOwnerMap) }
    & node @profileArgs
    if ($LASTEXITCODE -ne 0) { throw "Current saved profile preflight failed for '$($programDir.Name)'." }
}
& (Join-Path $PSScriptRoot 'prepare-installer.ps1') -AutoHotkeyExe $AutoHotkeyExe -AutoHotkeyLicenseFile $AutoHotkeyLicenseFile
Push-Location (Join-Path $repo 'FlowCellFrontend')
try { & npm.cmd run tauri build -- --config src-tauri/tauri.installer.conf.json; if($LASTEXITCODE -ne 0){throw "Tauri installer build failed: $LASTEXITCODE"} } finally {Pop-Location}
$version=(Get-Content -LiteralPath (Join-Path $repo 'FlowCellFrontend/src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$') { throw 'Invalid installer version in tauri.conf.json.' }
$installers=@(Get-ChildItem -LiteralPath (Join-Path $repo 'FlowCellFrontend/src-tauri/target/release/bundle/nsis') -Filter "FlowCell_${version}_*-setup.exe" -File)
if($installers.Count -ne 1){throw "Expected exactly one FlowCell $version installer; found $($installers.Count)"}
[IO.Directory]::CreateDirectory($output)|Out-Null
$zip=Join-Path $output 'Windows FlowCell installer.zip'
if(Test-Path -LiteralPath $zip){Add-Type -AssemblyName Microsoft.VisualBasic;[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($zip,'OnlyErrorDialogs','SendToRecycleBin')}
Compress-Archive -LiteralPath $installers[0].FullName -DestinationPath $zip
& (Join-Path $PSScriptRoot 'package-portable.ps1') -ProgramsOnly -OutputDirectory $output -BlenderThemeLibrary $BlenderThemeLibrary -ProgramNames $ProgramNames -ProgramLocalRoot $ProgramLocalRoot -ProgramOwnerMap $ProgramOwnerMap -CatalogOnlyProgramNames $CatalogOnlyProgramNames
& (Join-Path $PSScriptRoot 'verify-release.ps1') -Directory $output -ProgramNames $ProgramNames
Write-Output "Installer and program source revision: $((& git -C $repo rev-parse HEAD).Trim()); programs: $(($programDirs | ForEach-Object Name) -join ', '). Output: $output"
