<#
Purpose: Verify automatic Blender theme collection using disposable package libraries.
Writes: Only one unique temporary fixture tree; no ZIPs or live application state.
Deletion: Only that task-created temporary tree is removed after verifying its boundary.
#>
param([string]$ReparseWorkingDirectory)
$ErrorActionPreference = 'Stop'
$helperRoot = Split-Path -Parent $PSScriptRoot
$temporaryParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\', '/')
$fixtureRoot = Join-Path $temporaryParent ('FlowCell-theme-package-tests-' + [guid]::NewGuid().ToString('N'))
$RepoRoot = Join-Path $fixtureRoot 'repo'
$script:checks = 0

function Stop-Package([string]$Message) { throw "[FlowCell package] $Message" }
function Assert([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw "FAIL: $Message" }
    $script:checks++
}
function Assert-Rejected([scriptblock]$Action, [string]$Message, [string]$ExpectedError = '') {
    $rejected = $false
    try { & $Action | Out-Null } catch {
        if ($ExpectedError -and $_.Exception.Message -notlike "*$ExpectedError*") {
            throw "Unexpected error for '$Message': $($_.Exception.Message)"
        }
        $rejected = $true
    }
    Assert $rejected $Message
}
function Put([string]$Path, [string]$Text) {
    [IO.Directory]::CreateDirectory((Split-Path -Parent $Path)) | Out-Null
    [IO.File]::WriteAllText($Path, $Text, [Text.UTF8Encoding]::new($false))
}
function Put-Json([string]$Path, $Value) { Put $Path ($Value | ConvertTo-Json -Depth 30) }
function New-TestTheme([string]$Library, [string]$Name) {
    $package = Join-Path $Library $Name
    Put (Join-Path $package 'palette image.png') ('palette bytes for ' + $Name)
    Put (Join-Path $package 'images/background.png') ('background bytes for ' + $Name)
    $manifestPath = Join-Path $package ($Name + '.flowcell-theme-pack.json')
    Put-Json $manifestPath ([ordered]@{
        format = 'flowcell-tool-package/blender-theme/v1'
        name = $Name
        savedAt = '12345'
        assets = [ordered]@{
            theme_image_path = 'palette image.png'
            static_background_path = 'images/background.png'
        }
        values = [ordered]@{
            theme_image_path = (Join-Path $package 'palette image.png')
            static_background_path = (Join-Path $package 'images/background.png')
            grid_enabled = $false
            button_theme = @{ fill = '#123456'; amount = 1.25 }
        }
    })
    return $manifestPath
}

function New-TestAppearanceLibrary([string]$LocalRoot, [string]$OwnerId, [string]$ChildId) {
    $library = Join-Path $LocalRoot 'themes/Blender'
    $themePath = New-TestTheme $library 'Locked theme'
    $placementId = 'placement-' + $ChildId
    $surfaceId = 'surface-' + $OwnerId
    $file = $OwnerId + '.flowcell-source.json'
    $identity = @{ normalizedProgramName = 'blender'; displayProgramName = 'Blender'; displayPanelName = 'Tools'; displayFileName = $file }
    $buttons = @{}
    $buttons[$OwnerId] = @{ id = $OwnerId; role = 'tool-set-owner'; sourceIdentity = $identity }
    $buttons[$ChildId] = @{
        id = $ChildId; role = 'tool-set-child'; toolSetParentId = $OwnerId
        executionTarget = @{ kind = 'tool-set-action'; command = 'toggle_live'; ownerFileName = $file; panelName = 'Tools'; programName = 'Blender' }
    }
    $placements = @{}
    $placements[$placementId] = @{ id = $placementId; buttonId = $ChildId; surfaceId = $surfaceId }
    $surfaces = @{}
    $surfaces[$surfaceId] = @{ id = $surfaceId; kind = 'tool-set-popout'; placementIds = @($placementId) }
    $statePath = Join-Path $LocalRoot 'button-system/button-state.json'
    Put-Json $statePath @{ buttons = $buttons; placements = $placements; surfaces = $surfaces }
    $programRoot = Join-Path $LocalRoot 'Programs/Blender'
    Put-Json (Join-Path $programRoot 'flowcell.program.json') @{ programId = 'blender'; panelsFolder = 'Active Panels'; localScriptsFolder = 'Owned scripts' }
    $recordPath = Join-Path $programRoot "Active Panels/Tools/$file"
    Put-Json $recordPath @{
        programId = 'blender'; ownerButtonId = $OwnerId; installId = $OwnerId; panelName = 'Tools'
        localPackagePath = 'Z:\stale-computer\source'; sourcePath = 'Z:\stale-computer\source\axis.py'
        children = @(@{ slot = 'toggle_live' })
    }
    $toolsetPath = Join-Path $programRoot "Owned scripts/$OwnerId/source/flowcell.toolset.json"
    Put-Json $toolsetPath @{ id = 'blender.smart-axis'; source = 'axis.py'; children = @(@{ slot = 'toggle_live' }) }
    $theme = Get-Content -LiteralPath $themePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $theme.values | Add-Member -MemberType NoteProperty -Name popped_button_appearance -Value @{
        version = 1
        placements = @(@{
            placementId = $placementId; buttonId = $ChildId
            lockedAppearance = @{
                colors = @{ surface = '#000000'; text = '#000000' }
                idleColor = '#FFFFFFCC'; idleEnabled = $true; idleGlowAmount = 31.19206774574299; idleHighlightAmount = 38
                hoverColor = '#FFFFFFCC'; hoverEnabled = $true; hoverGlowAmount = 56.71285044680543; hoverHighlightAmount = 161
                activeColor = '#FFFFFFCC'; activeEnabled = $true; activeGlowAmount = 41.589423660990654; activeHighlightAmount = 252
            }
        })
    }
    Put-Json $themePath $theme
    return [pscustomobject]@{ Library = $library; ThemePath = $themePath; StatePath = $statePath; RecordPath = $recordPath; ToolsetPath = $toolsetPath }
}

. (Join-Path $helperRoot 'program-package-safety.ps1')
. (Join-Path $helperRoot 'blender-theme-packages.ps1')

try {
    $snapshot = Join-Path $RepoRoot 'Programs/Blender/blender themes/Packages'
    $snapshotManifest = New-TestTheme $snapshot 'Snapshot'
    Assert-Rejected { Resolve-BlenderThemePackageLibrary } 'missing configuration fails even when an old snapshot exists' 'FlowCell-Blender.zip requires the saved Blender theme library'
    $configPath = Join-Path $RepoRoot 'flowcellbackend/local/program-package-sources.json'
    Put-Json $configPath @{}
    Assert-Rejected { Resolve-BlenderThemePackageLibrary } 'configuration without the theme-library property requires the authoritative source' 'FlowCell-Blender.zip requires the saved Blender theme library'

    $active = Join-Path $fixtureRoot 'Active library with spaces'
    $activeManifest = New-TestTheme $active 'Current theme'
    Put (Join-Path $active 'Current theme/private-note.txt') 'not a declared asset'
    Put (Join-Path $active '.flowcell-package-backups/invalid.flowcell-theme-pack.json') 'not JSON'
    Put (Join-Path $active '.flowcell-package-staging/invalid.flowcell-theme-pack.json') 'not JSON'
    $hiddenFolder = Join-Path $active 'hidden backup'
    Put (Join-Path $hiddenFolder 'invalid.flowcell-theme-pack.json') 'not JSON'
    (Get-Item -LiteralPath $hiddenFolder).Attributes = [IO.FileAttributes]::Directory -bor [IO.FileAttributes]::Hidden
    Put-Json $configPath @{ blenderThemeLibrary = $active }
    Assert ((Resolve-BlenderThemePackageLibrary) -eq $active) 'configured active library takes precedence over snapshot'
    Assert ((Resolve-BlenderThemePackageLibrary -LibraryPath $snapshot) -eq $snapshot) 'explicit library overrides local configuration'
    $migratedLocal = Join-Path $fixtureRoot 'Migrated local'
    $legacyLibrary = Join-Path $migratedLocal 'blender_themes'
    $canonicalLibrary = Join-Path $migratedLocal 'themes/Blender'
    New-Item -ItemType Directory -Path $legacyLibrary, $canonicalLibrary -Force | Out-Null
    Put-Json (Join-Path $migratedLocal 'themes/.migration-v1.json') @{ version = 1; entries = @(); mappings = @() }
    Assert ((Resolve-BlenderThemePackageLibrary -LibraryPath $legacyLibrary) -eq $canonicalLibrary) 'legacy release-library references resolve to migrated canonical storage'
    $portableLibrary = Join-Path $fixtureRoot 'Portable themes'
    $portableBytes = [Text.Encoding]::UTF8.GetBytes('portable image')
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $portableHash = ([BitConverter]::ToString($sha.ComputeHash($portableBytes))).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
    $portableTheme = @{
      kind = 'FlowCellPortableTheme'; version = 1; name = 'Shared theme'; id = 'test-theme'
      target = @{ kind = 'program'; programName = 'Blender' }
      theme = @{ kind = 'FlowCellTheme'; version = 2; target = @{ kind = 'program'; programName = 'Blender' }; buttons = @() }
      contributions = @{ theme = @{ image = "theme-asset:assets/$portableHash.png" } }
      assets = @(@{ path = "assets/$portableHash.png"; sha256 = $portableHash; base64 = [Convert]::ToBase64String($portableBytes) })
    }
    Put-Json (Join-Path $portableLibrary 'Shared.flowcell-theme-pack.json') $portableTheme
    Put-Json (Join-Path $portableLibrary 'Classic.flowtheme.json') @{ kind = 'FlowCellTheme'; version = 2; target = @{ kind = 'program'; programName = 'Blender' }; buttons = @() }
    $portableStage = Join-Path $fixtureRoot 'portable-stage'
    $portableResult = Copy-BlenderThemePackages -SourceLibrary $portableLibrary -Destination $portableStage
    Assert ($portableResult.PackageCount -eq 2 -and $portableResult.AssetCount -eq 1) 'flat complete themes and classic program themes are delivered with embedded images'
    Assert ((Get-FileHash -LiteralPath (Join-Path $portableLibrary 'Shared.flowcell-theme-pack.json')).Hash -eq (Get-FileHash -LiteralPath (Join-Path $portableStage 'Shared.flowcell-theme-pack.json')).Hash) 'portable archive bytes remain unchanged'
    $pooledLibrary = Join-Path $fixtureRoot 'pooled-themes'
    $encodedPicture = [Convert]::ToBase64String($portableBytes)
    $pooledJson = @"
{"kind":"FlowCellPortableTheme","version":2,"name":"Local","id":"pooled",
 "target":{"kind":"program","programName":"Blender"},
 "theme":{"kind":"FlowCellTheme","version":2,"target":{"kind":"program","programName":"Blender"},"buttons":[{"skin":{"base":null}},{"skin":{"base":null}}]},
 "assets":[{"path":"assets/$portableHash.png","sha256":"$portableHash","base64":null}],
 "__flowcellThemeStringPool":{"version":1,"strings":["shared skin","$encodedPicture"],
 "references":[[["theme","buttons","0","skin","base"],0],[["theme","buttons","1","skin","base"],0],[["assets","0","base64"],1]]}}
"@
    $pooledSource = Join-Path $pooledLibrary 'Local.json'
    Put $pooledSource $pooledJson
    Put-Json (Join-Path $pooledLibrary 'Saved buckets.json') @{ format = 'blender-fields'; value = 'not a full theme' }
    Put (Join-Path $pooledLibrary 'unrelated.json') 'not JSON'
    $pooledHash = (Get-FileHash -LiteralPath $pooledSource).Hash
    $pooledStage = Join-Path $fixtureRoot 'pooled-stage'
    $pooledResult = Copy-BlenderThemePackages -SourceLibrary $pooledLibrary -Destination $pooledStage
    $stagedPooled = Get-Content -LiteralPath (Join-Path $pooledStage 'Local.json') -Raw | ConvertFrom-Json
    Assert ($pooledResult.PackageCount -eq 1 -and $pooledResult.AssetCount -eq 1) 'local compact theme is included while bucket files are ignored'
    Assert ($stagedPooled.version -eq 1 -and -not $stagedPooled.PSObject.Properties['__flowcellThemeStringPool']) 'release theme is expanded to compatible version 1'
    Assert ($stagedPooled.theme.buttons[0].skin.base -ceq 'shared skin' -and $stagedPooled.theme.buttons[1].skin.base -ceq 'shared skin') 'shared skin references are restored'
    Assert ($stagedPooled.assets[0].base64 -ceq $encodedPicture) 'pooled asset data is restored and verified'
    Assert ((Get-FileHash -LiteralPath $pooledSource).Hash -eq $pooledHash) 'local compact theme is not modified'
    # Green's repeated skin strings expand beyond the package's per-file cap;
    # validate the expanded content but retain its small, readable v2 source.
    $largeLibrary = Join-Path $fixtureRoot 'large-compact-library'
    $largeItems = New-Object System.Collections.Generic.List[object]
    $largeRefs = New-Object System.Collections.Generic.List[object]
    for ($i = 0; $i -lt 33; $i++) {
        $largeItems.Add(@{ skin = @{ base = $null } })
        $largeRefs.Add(@(@('theme', 'buttons', [string]$i, 'skin', 'base'), 0))
    }
    $largeTheme = @{ kind='FlowCellPortableTheme'; version=2; name='Large'; id='large'
      target=@{kind='program'; programName='Blender'}
      theme=@{kind='FlowCellTheme'; version=2; target=@{kind='program'; programName='Blender'}; buttons=$largeItems.ToArray()}
      assets=@(); __flowcellThemeStringPool=@{version=1; strings=@('x' * 4194304); references=$largeRefs.ToArray()} }
    $largeSource = Join-Path $largeLibrary 'Large.json'
    Put-Json $largeSource $largeTheme
    $largeStage = Join-Path $fixtureRoot 'large-compact-stage'
    $largeResult = Copy-BlenderThemePackages -SourceLibrary $largeLibrary -Destination $largeStage
    $largeOutput = Join-Path $largeStage 'Large.json'
    Assert ($largeResult.PackageCount -eq 1 -and (Get-Item -LiteralPath $largeOutput).Length -lt 128MB) 'large expanded archive uses a compact package file'
    Assert ((Get-FileHash -LiteralPath $largeSource).Hash -ceq (Get-FileHash -LiteralPath $largeOutput).Hash) 'large archive retains the original validated v2 bytes'
    # Simulate a concurrent save between validation and staging using only
    # task-created fixtures. Hash checks must reject both theme and image races.
    $raceLibrary = Join-Path $fixtureRoot 'concurrent-theme-library'
    $raceSource = Join-Path $raceLibrary 'Race.json'
    Put $raceSource $pooledJson
    $script:raceHashPath = $raceSource
    $script:raceHashCount = 0
    $script:raceHashTrigger = 4
    function Get-FileHash {
        param([string]$LiteralPath, [string]$Algorithm = 'SHA256')
        if ($LiteralPath -ieq $script:raceHashPath) {
            $script:raceHashCount++
            if ($script:raceHashCount -eq $script:raceHashTrigger) { [IO.File]::AppendAllText($LiteralPath, ' ') }
        }
        Microsoft.PowerShell.Utility\Get-FileHash -LiteralPath $LiteralPath -Algorithm $Algorithm
    }
    try {
        Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $raceLibrary -Destination (Join-Path $fixtureRoot 'race-theme-stage') } 'theme changed during staging is rejected' 'changed during staging'
        $raceAssetLibrary = Join-Path $fixtureRoot 'concurrent-image-library'
        [void](New-TestTheme $raceAssetLibrary 'Race image')
        $script:raceHashPath = Join-Path $raceAssetLibrary 'Race image/palette image.png'
        $script:raceHashCount = 0
        $script:raceHashTrigger = 3
        Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $raceAssetLibrary -Destination (Join-Path $fixtureRoot 'race-image-stage') } 'image changed during staging is rejected' 'image changed during staging'
    } finally { Remove-Item -LiteralPath Function:\Get-FileHash -Force }
    # Saving over a legacy package preserves its directory but writes a modern
    # portable archive, including embedded images, at the original manifest path.
    $nestedLibrary = Join-Path $fixtureRoot 'nested-portable-themes'
    $nestedSource = Join-Path $nestedLibrary 'Green/Green.flowcell-theme-pack.json'
    Put $nestedSource $pooledJson
    Put (Join-Path $nestedLibrary 'Green/old-image.png') 'obsolete legacy image'
    Put (Join-Path $nestedLibrary 'assets/materialized.png') 'locally materialized image'
    $nestedHash = (Get-FileHash -LiteralPath $nestedSource).Hash
    $nestedStage = Join-Path $fixtureRoot 'nested-portable-stage'
    $nestedResult = Copy-BlenderThemePackages -SourceLibrary $nestedLibrary -Destination $nestedStage
    $nestedOutput = Join-Path $nestedStage 'Green/Green.flowcell-theme-pack.json'
    $nestedTheme = Get-Content -LiteralPath $nestedOutput -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert ($nestedResult.PackageCount -eq 1 -and $nestedResult.AssetCount -eq 1) 'a portable archive inside a legacy theme folder is packaged'
    Assert ($nestedTheme.version -eq 1 -and $nestedTheme.theme.buttons[0].skin.base -ceq 'shared skin' -and
      $nestedTheme.assets[0].base64 -ceq $encodedPicture) 'nested compact archive retains appearance and embedded image after expansion'
    Assert ((Get-FileHash -LiteralPath $nestedSource).Hash -eq $nestedHash) 'nested source archive remains unchanged'
    Assert (-not (Test-Path -LiteralPath (Join-Path $nestedStage 'Green/old-image.png'))) 'unused legacy images are not substituted for embedded assets'
    Assert (-not (Test-Path -LiteralPath (Join-Path $nestedStage 'assets/materialized.png'))) 'shared materialized assets are not mistaken for a theme package'
    Put (Join-Path $nestedLibrary 'Collection/Subfolder/Other.json') $pooledJson
    $mixedLegacy = New-TestTheme $nestedLibrary 'Mixed'
    Put (Join-Path $nestedLibrary 'Mixed/Subfolder/Portable.flowtheme.json') $pooledJson
    $deepStage = Join-Path $fixtureRoot 'deep-portable-stage'
    $deepResult = Copy-BlenderThemePackages -SourceLibrary $nestedLibrary -Destination $deepStage
    Assert ($deepResult.PackageCount -eq 4 -and $deepResult.AssetCount -eq 5) 'deep portable archives and a legacy package in the same library are all included'
    Assert (Test-Path -LiteralPath (Join-Path $deepStage 'Collection/Subfolder/Other.json')) 'portable archive with an ordinary json name keeps its nested path'
    Assert (Test-Path -LiteralPath (Join-Path $deepStage 'Mixed/Mixed.flowcell-theme-pack.json')) 'legacy theme is not omitted when another portable theme is nested in its folder'
    Assert (Test-Path -LiteralPath (Join-Path $deepStage 'Mixed/Subfolder/Portable.flowtheme.json')) 'portable archive retains its nested flowtheme path'
    $mixedData = Get-Content -LiteralPath $mixedLegacy -Raw -Encoding UTF8 | ConvertFrom-Json
    $mixedData.assets.theme_image_path = 'Subfolder/Portable.flowtheme.json'
    Put-Json $mixedLegacy $mixedData
    $collisionStage = Join-Path $fixtureRoot 'collision-stage'
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $nestedLibrary -Destination $collisionStage } 'legacy asset cannot overwrite a nested portable archive' 'collide in staging'
    Assert (-not (Test-Path -LiteralPath $collisionStage)) 'a destination collision is rejected before staging'
    $classicLibrary = Join-Path $fixtureRoot 'classic-sidecar-themes'
    Put-Json (Join-Path $classicLibrary 'Group/Classic.flowtheme.json') @{ kind='FlowCellTheme'; version=2; target=@{kind='program'; programName='Blender'}; buttons=@() }
    Put (Join-Path $classicLibrary 'Group/Classic.flowtheme.assets/image.png') 'not portable'
    $classicStage = Join-Path $fixtureRoot 'classic-sidecar-stage'
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $classicLibrary -Destination $classicStage } 'classic theme with external images fails rather than shipping broken paths' 'save it as a portable theme'
    Assert (-not (Test-Path -LiteralPath $classicStage)) 'classic sidecar error occurs before staging'
    Put $nestedSource ($pooledJson.Replace($portableHash, ('0' * 64)))
    $badNestedStage = Join-Path $fixtureRoot 'invalid-nested-portable-stage'
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $nestedLibrary -Destination $badNestedStage } 'corrupt nested portable image fails validation' 'checksum differs'
    Assert (-not (Test-Path -LiteralPath $badNestedStage)) 'invalid nested archive is rejected before staging'
    Put $pooledSource ($pooledJson.Replace('["theme","buttons","1","skin","base"]', '["theme","buttons","0","skin","base"]'))
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $pooledLibrary -Destination (Join-Path $fixtureRoot 'pooled-invalid-stage') } 'duplicate pool references are rejected before staging'
    Put $pooledSource ($pooledJson.Replace('["theme","buttons","1","skin","base"]', '["theme","buttons","9","skin","base"]'))
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $pooledLibrary -Destination (Join-Path $fixtureRoot 'pooled-invalid-path-stage') } 'invalid pool paths are rejected before staging'
    Put $pooledSource ($pooledJson.Replace('[["assets","0","base64"],1]', '[["assets","0","base64"],99]'))
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $pooledLibrary -Destination (Join-Path $fixtureRoot 'pooled-invalid-index-stage') } 'out-of-range pool indices are rejected before staging'
    $manyRefs = [Collections.Generic.List[object]]::new()
    for ($i = 0; $i -lt 65; $i++) { $manyRefs.Add(@(@('items', [string]$i), 0)) }
    $largePool = [pscustomobject]@{ kind='FlowCellPortableTheme'; version=2; items=[object[]]::new(65)
      __flowcellThemeStringPool=[pscustomobject]@{ version=1; strings=@('x' * 4194304); references=$manyRefs.ToArray() } }
    Assert-Rejected { Expand-PortableThemeForRelease $largePool 'fixture' } 'oversized pool expansion is rejected'
    Put $pooledSource $pooledJson
    Put (Join-Path $pooledLibrary 'invalid.flowtheme.json') 'not JSON'
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $pooledLibrary -Destination (Join-Path $fixtureRoot 'explicit-invalid-stage') } 'invalid explicit theme files remain rejected' 'Invalid unified Blender theme'
    $portableTheme.assets[0].sha256 = 'bad-checksum'
    Put-Json (Join-Path $portableLibrary 'Shared.flowcell-theme-pack.json') $portableTheme
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $portableLibrary -Destination (Join-Path $fixtureRoot 'invalid-portable-stage') } 'corrupt embedded images are rejected before release'

    $manifestBefore = (Get-FileHash -LiteralPath $activeManifest -Algorithm SHA256).Hash
    $firstStage = Join-Path $fixtureRoot 'first-stage'
    $first = Copy-BlenderThemePackages -SourceLibrary (Resolve-BlenderThemePackageLibrary) -Destination $firstStage
    Assert ($first.PackageCount -eq 1 -and $first.AssetCount -eq 2) 'backup and staging folders are excluded'
    Assert (@(Get-ChildItem -LiteralPath $firstStage -Recurse -File).Count -eq 3) 'only manifest and referenced assets are staged'
    Assert (-not (Test-Path -LiteralPath (Join-Path $firstStage 'Snapshot'))) 'active library does not restore stale snapshot themes'
    $copiedManifest = Join-Path $firstStage 'Current theme/Current theme.flowcell-theme-pack.json'
    $copied = Get-Content -LiteralPath $copiedManifest -Raw | ConvertFrom-Json
    Assert ($copied.values.theme_image_path -eq 'palette image.png') 'palette path is portable'
    Assert ($copied.values.static_background_path -eq 'images/background.png') 'background path is portable'
    Assert ($copied.values.grid_enabled -eq $false -and $copied.values.button_theme.amount -eq 1.25) 'authored non-asset values survive unchanged'
    foreach ($relative in @('palette image.png', 'images/background.png')) {
        $sourceHash = (Get-FileHash -LiteralPath (Join-Path $active "Current theme/$relative") -Algorithm SHA256).Hash
        $copiedHash = (Get-FileHash -LiteralPath (Join-Path $firstStage "Current theme/$relative") -Algorithm SHA256).Hash
        Assert ($sourceHash -eq $copiedHash) "asset bytes preserved: $relative"
    }
    Assert ((Get-FileHash -LiteralPath $activeManifest -Algorithm SHA256).Hash -eq $manifestBefore) 'source manifest remains unchanged'
    Assert (Test-Path -LiteralPath (Join-Path $active 'Current theme/private-note.txt')) 'unreferenced source file remains untouched'

    $oldOwner = 'button-migrated-5f436401f59609f1'
    $oldChild = 'button-child-button-migrated-5f436401f59609f1-74-6f-67-67-6c-65-5f-6c-69-76-65-4'
    $appearanceFixture = New-TestAppearanceLibrary (Join-Path $fixtureRoot 'old-local') $oldOwner $oldChild
    $protectedPaths = @($appearanceFixture.ThemePath, $appearanceFixture.StatePath, $appearanceFixture.RecordPath, $appearanceFixture.ToolsetPath)
    $protectedHashes = @($protectedPaths | ForEach-Object { (Get-FileHash -LiteralPath $_).Hash })
    $appearanceStage = Join-Path $fixtureRoot 'appearance-stage'
    Copy-BlenderThemePackages $appearanceFixture.Library $appearanceStage | Out-Null
    $stagedTheme = Get-Content -LiteralPath (Join-Path $appearanceStage 'Locked theme/Locked theme.flowcell-theme-pack.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $stagedEntry = $stagedTheme.values.popped_button_appearance.placements[0]
    Assert ($stagedEntry.sourceReference.programId -ceq 'blender' -and $stagedEntry.sourceReference.sourceId -ceq 'blender.smart-axis' -and
        $stagedEntry.sourceReference.slot -ceq 'toggle_live' -and $stagedEntry.sourceReference.surfaceKind -ceq 'tool-set-popout') 'old migrated Live Button receives exact owned source/slot/surface provenance'
    $sourceTheme = Get-Content -LiteralPath $appearanceFixture.ThemePath -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert (($stagedEntry.lockedAppearance | ConvertTo-Json -Depth 20 -Compress) -ceq ($sourceTheme.values.popped_button_appearance.placements[0].lockedAppearance | ConvertTo-Json -Depth 20 -Compress)) 'all locked black colors, enabled flags, highlight amounts and exact glow values survive staging'
    Assert ($stagedEntry.buttonId -ceq $oldChild -and $stagedEntry.placementId -ceq ('placement-' + $oldChild)) 'staging adds provenance without replacing saved placement identities'
    for ($i = 0; $i -lt $protectedPaths.Count; $i++) {
        Assert ((Get-FileHash -LiteralPath $protectedPaths[$i]).Hash -ceq $protectedHashes[$i]) 'source theme, state and owned source provenance files remain byte-for-byte unchanged'
    }
    $freshFixture = New-TestAppearanceLibrary (Join-Path $fixtureRoot 'fresh-local') 'bundled-new-smart-axis' 'fresh-toggle-live'
    $freshStage = Join-Path $fixtureRoot 'fresh-appearance-stage'
    Copy-BlenderThemePackages $freshFixture.Library $freshStage | Out-Null
    $freshTheme = Get-Content -LiteralPath (Join-Path $freshStage 'Locked theme/Locked theme.flowcell-theme-pack.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert (($freshTheme.values.popped_button_appearance.placements[0].sourceReference | ConvertTo-Json -Compress) -ceq ($stagedEntry.sourceReference | ConvertTo-Json -Compress)) 'fresh owner/child/placement IDs produce the same portable source reference as the migrated IDs'

    $freshState = Get-Content -LiteralPath $freshFixture.StatePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $freshState.surfaces.'surface-bundled-new-smart-axis'.kind = 'fan'
    Put-Json $freshFixture.StatePath $freshState
    $fanStage = Join-Path $fixtureRoot 'fan-appearance-stage'
    Copy-BlenderThemePackages $freshFixture.Library $fanStage | Out-Null
    $fanTheme = Get-Content -LiteralPath (Join-Path $fanStage 'Locked theme/Locked theme.flowcell-theme-pack.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert ($fanTheme.values.popped_button_appearance.placements[0].sourceReference.surfaceKind -ceq 'fan') 'Fan appearance keeps its distinct surface kind'

    $scriptFixture = New-TestAppearanceLibrary (Join-Path $fixtureRoot 'script-local') 'unused-owner' 'script-button'
    $scriptState = Get-Content -LiteralPath $scriptFixture.StatePath -Raw -Encoding UTF8 | ConvertFrom-Json
    $scriptFile = 'script-button.flowcell-source.json'
    $scriptState.buttons.'script-button' = [pscustomobject]@{
        id = 'script-button'; role = 'single-script'
        sourceIdentity = @{ normalizedProgramName = 'blender'; displayPanelName = 'Tools'; displayFileName = $scriptFile }
    }
    $scriptState.surfaces.'surface-unused-owner'.kind = 'regular-popout'
    Put-Json $scriptFixture.StatePath $scriptState
    Put-Json (Join-Path (Split-Path -Parent $scriptFixture.RecordPath) $scriptFile) @{
        programId = 'blender'; ownerButtonId = 'script-button'; installId = 'script-button'; panelName = 'Tools'
        bundledSourceId = 'blender.cycle-versions-forward'; children = @()
    }
    $scriptStage = Join-Path $fixtureRoot 'script-appearance-stage'
    Copy-BlenderThemePackages $scriptFixture.Library $scriptStage | Out-Null
    $scriptTheme = Get-Content -LiteralPath (Join-Path $scriptStage 'Locked theme/Locked theme.flowcell-theme-pack.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $scriptReference = $scriptTheme.values.popped_button_appearance.placements[0].sourceReference
    Assert ($scriptReference.sourceId -ceq 'blender.cycle-versions-forward' -and $null -eq $scriptReference.slot -and
        $scriptReference.surfaceKind -ceq 'regular-popout') 'bundled single-script appearance uses its declared source ID and a null slot'

    $independentLibrary = Join-Path $fixtureRoot 'independent-portable-appearance-library'
    $independentManifest = New-TestTheme $independentLibrary 'Independent'
    $independentTheme = Get-Content -LiteralPath $independentManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $independentTheme.values | Add-Member -MemberType NoteProperty -Name popped_button_appearance -Value $stagedTheme.values.popped_button_appearance
    Put-Json $independentManifest $independentTheme
    $independentStage = Join-Path $fixtureRoot 'independent-appearance-stage'
    Copy-BlenderThemePackages $independentLibrary $independentStage | Out-Null
    Assert (Test-Path -LiteralPath (Join-Path $independentStage 'Independent/Independent.flowcell-theme-pack.json')) 'existing portable source references require no canonical state or installed program files'

    $missingProvenanceLibrary = Join-Path $fixtureRoot 'unresolved-appearance-library'
    $missingProvenanceManifest = New-TestTheme $missingProvenanceLibrary 'Unresolved'
    $missingProvenanceTheme = Get-Content -LiteralPath $missingProvenanceManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $missingProvenanceTheme.values | Add-Member -MemberType NoteProperty -Name popped_button_appearance -Value $sourceTheme.values.popped_button_appearance
    Put-Json $missingProvenanceManifest $missingProvenanceTheme
    $missingProvenanceStage = Join-Path $fixtureRoot 'unresolved-appearance-stage'
    Assert-Rejected { Copy-BlenderThemePackages $missingProvenanceLibrary $missingProvenanceStage } 'legacy appearance without its provenance fails' 'resave'
    Assert (-not (Test-Path -LiteralPath $missingProvenanceStage)) 'unresolved appearance fails before any staging write'

    $stateBefore = Get-Content -LiteralPath $appearanceFixture.StatePath -Raw -Encoding UTF8
    $ambiguousState = $stateBefore | ConvertFrom-Json
    $extraPlacement = @{ id = 'duplicate-live'; buttonId = $oldChild; surfaceId = ('surface-' + $oldOwner) }
    $ambiguousState.placements | Add-Member -MemberType NoteProperty -Name 'duplicate-live' -Value $extraPlacement
    $ambiguousState.surfaces.('surface-' + $oldOwner).placementIds += 'duplicate-live'
    Put-Json $appearanceFixture.StatePath $ambiguousState
    $ambiguousAppearanceStage = Join-Path $fixtureRoot 'ambiguous-appearance-stage'
    Assert-Rejected { Copy-BlenderThemePackages $appearanceFixture.Library $ambiguousAppearanceStage } 'multiple canonical occurrences cannot be exported as one portable target' 'Ambiguous'
    Assert (-not (Test-Path -LiteralPath $ambiguousAppearanceStage)) 'ambiguous appearance fails before destination writes'
    Put $appearanceFixture.StatePath $stateBefore

    $toolsetBefore = Get-Content -LiteralPath $appearanceFixture.ToolsetPath -Raw -Encoding UTF8
    $ambiguousToolset = $toolsetBefore | ConvertFrom-Json
    $ambiguousToolset.children += $ambiguousToolset.children[0]
    Put-Json $appearanceFixture.ToolsetPath $ambiguousToolset
    Assert-Rejected { Copy-BlenderThemePackages $appearanceFixture.Library (Join-Path $fixtureRoot 'ambiguous-slot-stage') } 'duplicate declared slots fail provenance validation' 'ambiguous'
    Put $appearanceFixture.ToolsetPath $toolsetBefore

    $wrongOwnerTheme = $sourceTheme | ConvertTo-Json -Depth 30 | ConvertFrom-Json
    $wrongOwnerTheme.values.popped_button_appearance.placements[0].buttonId = 'different-button'
    Put-Json $appearanceFixture.ThemePath $wrongOwnerTheme
    Assert-Rejected { Copy-BlenderThemePackages $appearanceFixture.Library (Join-Path $fixtureRoot 'wrong-owner-stage') } 'placement/button mismatch cannot be guessed from labels' 'Cannot prove'
    Put-Json $appearanceFixture.ThemePath $sourceTheme

    $newManifest = New-TestTheme $active 'Newly saved'
    Put (Join-Path $active 'Current theme/palette image.png') 'new saved image bytes'
    $secondStage = Join-Path $fixtureRoot 'second-stage'
    $second = Copy-BlenderThemePackages -SourceLibrary (Resolve-BlenderThemePackageLibrary) -Destination $secondStage
    Assert ($second.PackageCount -eq 2 -and $second.AssetCount -eq 4) 'next staging automatically includes newly saved themes'
    Assert (Test-Path -LiteralPath (Join-Path $secondStage 'Newly saved/Newly saved.flowcell-theme-pack.json')) 'new theme manifest is delivered'
    Assert ([IO.File]::ReadAllText((Join-Path $secondStage 'Current theme/palette image.png')) -eq 'new saved image bytes') 'next staging includes fresh image edits'
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $active -Destination $secondStage } 'nonempty destinations are not overwritten'

    $removedTheme = [IO.Path]::GetFullPath((Join-Path $active 'Newly saved'))
    $removedDestination = [IO.Path]::GetFullPath((Join-Path $fixtureRoot 'removed-theme'))
    $fixturePrefix = [IO.Path]::GetFullPath($fixtureRoot).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    if (-not $removedTheme.StartsWith($fixturePrefix, [StringComparison]::OrdinalIgnoreCase) -or
        -not $removedDestination.StartsWith($fixturePrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Refusing to move a removed-theme fixture outside the task temporary tree.'
    }
    [IO.Directory]::Move($removedTheme, $removedDestination)
    $thirdStage = Join-Path $fixtureRoot 'third-stage'
    $third = Copy-BlenderThemePackages -SourceLibrary (Resolve-BlenderThemePackageLibrary) -Destination $thirdStage
    Assert ($third.PackageCount -eq 1 -and $third.AssetCount -eq 2) 'next staging reflects themes removed from the authoritative folder'
    Assert (-not (Test-Path -LiteralPath (Join-Path $thirdStage 'Newly saved'))) 'removed themes are not restored from a previous staging'

    Put-Json $configPath @{ blenderThemeLibrary = 'Programs/Blender/blender themes/Packages' }
    Assert ((Resolve-BlenderThemePackageLibrary) -eq $snapshot) 'relative configuration is resolved against the checkout'

    # Build Unicode strings explicitly so this test script also runs in Windows PowerShell 5.1.
    $unicodeLibrary = Join-Path $fixtureRoot ('library-' + [char]0x661F)
    $unicodeManifest = New-TestTheme $unicodeLibrary 'Unicode'
    $unicodeData = Get-Content -LiteralPath $unicodeManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $unicodeImage = ([string][char]0x661F) + '.png'
    Put (Join-Path $unicodeLibrary "Unicode/$unicodeImage") 'Unicode-named image bytes'
    $unicodeData.assets.theme_image_path = $unicodeImage
    Put-Json $unicodeManifest $unicodeData
    Put-Json $configPath @{ blenderThemeLibrary = $unicodeLibrary }
    Assert ((Resolve-BlenderThemePackageLibrary) -eq $unicodeLibrary) 'BOM-free UTF8 configuration preserves Unicode library paths'
    $unicodeStage = Join-Path $fixtureRoot 'unicode-stage'
    $unicodeResult = Copy-BlenderThemePackages -SourceLibrary (Resolve-BlenderThemePackageLibrary) -Destination $unicodeStage
    Assert ($unicodeResult.PackageCount -eq 1 -and (Test-Path -LiteralPath (Join-Path $unicodeStage "Unicode/$unicodeImage"))) 'BOM-free UTF8 manifests preserve Unicode asset names'
    Assert ((Get-FileHash -LiteralPath (Join-Path $unicodeLibrary "Unicode/$unicodeImage")).Hash -eq (Get-FileHash -LiteralPath (Join-Path $unicodeStage "Unicode/$unicodeImage")).Hash) 'Unicode-named asset bytes are preserved'

    Put-Json $configPath @{ blenderThemeLibrary = (Join-Path $fixtureRoot 'missing-library') }
    Assert-Rejected { Resolve-BlenderThemePackageLibrary } 'missing configured library fails instead of silently using snapshot'
    Put-Json $configPath @{ blenderThemeLibrary = '' }
    Assert-Rejected { Resolve-BlenderThemePackageLibrary } 'blank configured source fails'
    Assert-Rejected { Resolve-BlenderThemePackageLibrary -LibraryPath (Join-Path $fixtureRoot 'missing-explicit') } 'missing explicit source fails'

    $missing = Join-Path $fixtureRoot 'missing-asset-library'
    $validBeforeMissing = New-TestTheme $missing 'A valid package'
    $missingManifest = New-TestTheme $missing 'Missing'
    $missingData = Get-Content -LiteralPath $missingManifest -Raw | ConvertFrom-Json
    $missingData.assets.theme_image_path = 'absent.png'
    Put-Json $missingManifest $missingData
    $missingStage = Join-Path $fixtureRoot 'missing-asset-stage'
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $missing -Destination $missingStage } 'missing images fail staging'
    Assert (-not (Test-Path -LiteralPath $missingStage)) 'invalid library is rejected before destination writes'

    $unsafeIndex = 0
    foreach ($unsafePath in @('../outside.png', 'images/../palette image.png', (Join-Path $fixtureRoot 'outside.png'), 'image.png:stream')) {
        $unsafeLibrary = Join-Path $fixtureRoot ("unsafe-library-$unsafeIndex")
        $unsafeManifest = New-TestTheme $unsafeLibrary 'Unsafe'
        $unsafeData = Get-Content -LiteralPath $unsafeManifest -Raw | ConvertFrom-Json
        $unsafeData.assets.theme_image_path = $unsafePath
        Put-Json $unsafeManifest $unsafeData
        $unsafeStage = Join-Path $fixtureRoot ("unsafe-stage-$unsafeIndex")
        Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $unsafeLibrary -Destination $unsafeStage } "unsafe asset path rejected: $unsafePath"
        $unsafeIndex++
    }

    $unsupported = Join-Path $fixtureRoot 'unsupported-library'
    $unsupportedManifest = New-TestTheme $unsupported 'Unsupported'
    $unsupportedData = Get-Content -LiteralPath $unsupportedManifest -Raw | ConvertFrom-Json
    $unsupportedData.format = 'unrecognized/v1'
    Put-Json $unsupportedManifest $unsupportedData
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $unsupported -Destination (Join-Path $fixtureRoot 'unsupported-stage') } 'unsupported manifest format fails explicitly'

    $unmapped = Join-Path $fixtureRoot 'unmapped-library'
    $unmappedManifest = New-TestTheme $unmapped 'Unmapped'
    $unmappedData = Get-Content -LiteralPath $unmappedManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $unmappedData.assets.PSObject.Properties.Remove('static_background_path')
    Put-Json $unmappedManifest $unmappedData
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $unmapped -Destination (Join-Path $fixtureRoot 'unmapped-stage') } 'nonempty image paths require their matching asset mapping'

    $ambiguous = Join-Path $fixtureRoot 'ambiguous-library'
    $ambiguousManifest = New-TestTheme $ambiguous 'Ambiguous'
    Copy-Item -LiteralPath $ambiguousManifest -Destination (Join-Path $ambiguous 'Ambiguous/second.flowcell-theme-pack.json')
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $ambiguous -Destination (Join-Path $fixtureRoot 'ambiguous-stage') } 'multiple manifests in one package are rejected'

    $junctionPath = Join-Path $fixtureRoot 'linked-library'
    New-Item -ItemType Junction -Path $junctionPath -Target $active | Out-Null
    Assert-Rejected { Copy-BlenderThemePackages -SourceLibrary $junctionPath -Destination (Join-Path $fixtureRoot 'linked-stage') } 'reparse library roots are rejected'

    # A cloud-directory or junction CWD must not become the C:\ ancestor of
    # an unrelated absolute library. With a trimmed C: root it did exactly that.
    $reparseCwd = if ($ReparseWorkingDirectory) { $ReparseWorkingDirectory } else { $junctionPath }
    Assert (((Get-Item -LiteralPath $reparseCwd -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) 'working-directory regression uses an actual reparse point'
    Push-Location -LiteralPath $reparseCwd
    try {
        $volumeRoot = [IO.Path]::GetPathRoot($active)
        Assert-NoReparsePathComponents $volumeRoot $volumeRoot 'Drive root'
        Assert ((Resolve-BlenderThemePackageLibrary $active) -eq $active) 'absolute theme library is independent of a reparse working directory'
        Assert-Rejected { Assert-NoReparsePathComponents $volumeRoot $junctionPath 'Linked candidate' } 'actual candidate junctions remain rejected with a reparse working directory' 'reparse'
    } finally { Pop-Location }

    Write-Output "PASS: $($script:checks) Blender theme packaging assertions; required source folder, added/removed themes, current images, portability, source preservation and invalid-library handling. No ZIP created."
} finally {
    $cleanupRoot = [IO.Path]::GetFullPath($fixtureRoot).TrimEnd('\', '/')
    if (-not $cleanupRoot.StartsWith(($temporaryParent + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase) -or
        [IO.Path]::GetFileName($cleanupRoot) -notmatch '^FlowCell-theme-package-tests-[0-9a-f]{32}$') {
        throw "Refusing cleanup outside the task fixture: $cleanupRoot"
    }
    # Remove the task-created junction itself before recursively cleaning the fixture.
    $cleanupLink = Join-Path $cleanupRoot 'linked-library'
    if (Test-Path -LiteralPath $cleanupLink) { [IO.Directory]::Delete($cleanupLink) }
    if (Test-Path -LiteralPath $cleanupRoot) { Remove-Item -LiteralPath $cleanupRoot -Recurse -Force }
}
