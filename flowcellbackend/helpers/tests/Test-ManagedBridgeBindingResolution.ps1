[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Load the real resolver functions without running the command host entry point.
$hostPath = Join-Path $PSScriptRoot '..\..\FlowCellCommandBackend.ps1'
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($hostPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw "Command host has parse errors: $parseErrors" }
foreach ($name in @('Get-FlowCellNormalizedPath', 'Get-FlowCellJsonStringProperty', 'Resolve-FlowCellManagedBridgeActionForScriptPath', 'Resolve-FlowCellBlenderBridgeActionForScriptPath', 'Resolve-FlowCellFusionBridgeActionForScriptPath')) {
    $definition = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
    if ($null -eq $definition) { throw "Function missing: $name" }
    . ([scriptblock]::Create($definition.Extent.Text))
}

$fixtureRoot = Join-Path ([IO.Path]::GetTempPath()) ('flowcell-bridge-bind-tests-' + [guid]::NewGuid().ToString('N'))
$originalLocation = Get-Location
$passed = 0
function Assert-Equal($Expected, $Actual, [string]$Message) {
    if ($Expected -cne $Actual) { throw "${Message}: expected '$Expected', got '$Actual'." }
    $script:passed++
}
function Write-Record([string]$Path, [string]$Source, [string]$Action, [int]$Version = 1) {
    @{ schemaVersion = $Version; sourcePath = $Source; bridgeAction = $Action } |
        ConvertTo-Json | Set-Content -LiteralPath $Path -Encoding UTF8
}
try {
    $script:FlowCellHomeRoot = $fixtureRoot
    $blenderRoot = Join-Path $fixtureRoot 'Programs\Blender'
    $blenderPanel = Join-Path $blenderRoot 'Panels\Shapes'
    $fusionPanel = Join-Path $fixtureRoot 'Programs\Fusion 360\Panels\Tools'
    New-Item -ItemType Directory -Path $blenderPanel, $fusionPanel -Force | Out-Null
    $record = Join-Path $blenderPanel 'cone.flowcell-source.json'
    $relativeSource = 'Owned\cone\source\Cone.py'
    $target = Join-Path $blenderRoot $relativeSource
    Set-Location -LiteralPath $fixtureRoot

    Write-Record $record $relativeSource 'add_cone'
    Assert-Equal 'add_cone' (Resolve-FlowCellBlenderBridgeActionForScriptPath $target) 'relative Blender source'
    Write-Record $record $target 'add_cone'
    Assert-Equal 'add_cone' (Resolve-FlowCellBlenderBridgeActionForScriptPath $target) 'legacy absolute source'
    Assert-Equal '' (Resolve-FlowCellBlenderBridgeActionForScriptPath (Join-Path $blenderRoot 'Other\Cone.py')) 'different path with same filename'
    Write-Record $record $relativeSource 'add_cone' 2
    Assert-Equal '' (Resolve-FlowCellBlenderBridgeActionForScriptPath $target) 'unsupported schema'
    Write-Record $record $relativeSource ''
    Assert-Equal '' (Resolve-FlowCellBlenderBridgeActionForScriptPath $target) 'missing action'
    Write-Record $record $relativeSource 'add_cone'
    $fusionRelative = 'Owned\fixture\source\run.py'
    Write-Record (Join-Path $fusionPanel 'fixture.flowcell-source.json') $fusionRelative 'fusion_action'
    Assert-Equal 'fusion_action' (Resolve-FlowCellFusionBridgeActionForScriptPath (Join-Path (Split-Path -Parent (Split-Path -Parent $fusionPanel)) $fusionRelative)) 'relative Fusion source'
    $conflict = Join-Path $blenderPanel 'duplicate.flowcell-source.json'
    Write-Record $conflict $relativeSource 'different_action'
    $rejected = $false
    try { Resolve-FlowCellBlenderBridgeActionForScriptPath $target | Out-Null } catch { $rejected = $_.Exception.Message -like '*disagree*' }
    Assert-Equal $true $rejected 'conflicting active records rejected'
    Write-Output "Managed bridge binding resolution tests: $passed passed."
} finally {
    Set-Location -LiteralPath $originalLocation.Path
    $resolved = [IO.Path]::GetFullPath($fixtureRoot)
    $temporary = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if (-not $resolved.StartsWith($temporary, [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($resolved) -notlike 'flowcell-bridge-bind-tests-*') { throw 'Unsafe fixture cleanup path.' }
    if (Test-Path -LiteralPath $resolved) { Remove-Item -LiteralPath $resolved -Recurse -Force }
}
