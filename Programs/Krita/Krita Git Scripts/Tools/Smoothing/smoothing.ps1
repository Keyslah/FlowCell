# Purpose: Connect the FlowCell Smoothing page to patched Krita.
# Requires: One matching Krita process with its smoothing bridge loaded.
# Capturing/recalling needs an open drawing; removing alters only FlowCell presets.
[CmdletBinding()]
param([string]$FlowCellCapability = '', [string]$ArgsJson = '{}')
# FLOWCELL_GENERATED_DEFAULTS
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if ($FlowCellCapability -ne 'krita.smoothing') { throw 'Unsupported Smoothing capability.' }
$arguments = $ArgsJson | ConvertFrom-Json
if ($arguments.operation -notin @('list', 'capture', 'inspect', 'fallback', 'apply', 'details', 'remove', 'stage')) { throw 'Unsupported Smoothing action.' }
$processes = @(Get-Process -Name 'krita', 'KritaStencilPreview' -ErrorAction SilentlyContinue)
if ($processes.Count -ne 1) { throw 'Smoothing needs exactly one running Krita process.' }
$root = Join-Path $env:LOCALAPPDATA 'FlowCell\KritaSmoothing'
$readyPath = Join-Path $root ('ready-' + $processes[0].Id + '.json')
if (-not (Test-Path -LiteralPath $readyPath)) { throw 'Open the custom Krita build with the FlowCell smoothing bridge.' }
$ready = Get-Content -LiteralPath $readyPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([int]$ready.version -ne 1 -or [int]$ready.pid -ne $processes[0].Id -or [string]$ready.session -notmatch '^[0-9a-fA-F-]{36}$') { throw 'The Krita smoothing session is invalid.' }
$request = @{ session = [string]$ready.session; action = [string]$arguments.operation;
              expires = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 10 }
if ($arguments.operation -in @('apply', 'details', 'remove', 'stage')) {
    if ([string]$arguments.id -notmatch '^[0-9a-f-]{36}$') { throw 'Invalid smoothing preset identity.' }
    $request.id = [string]$arguments.id
}
if ($arguments.operation -eq 'stage') {
    if ([string]::IsNullOrWhiteSpace([string]$arguments.label) -or ([string]$arguments.label).Length -gt 256) { throw 'Invalid smoothing preset label.' }
    $request.action = 'details'
}
if ($arguments.operation -eq 'fallback') {
    if ($arguments.value -notin @(0, 1)) { throw 'Invalid alternate smoothing mode.' }
    $request.value = [int]$arguments.value
}
$requestId = [Guid]::NewGuid().ToString('N')
$stem = [string]$ready.pid + '-' + $requestId
$requestPath = Join-Path $root ($stem + '.request.json')
$responsePath = Join-Path $root ($stem + '.response.json')
$pendingPath = Join-Path $root ($stem + '.pending')
try {
    [IO.File]::WriteAllText($pendingPath, ($request | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::Move($pendingPath, $requestPath)
    while (-not (Test-Path -LiteralPath $responsePath)) {
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $request.expires) { throw 'Krita did not respond to the smoothing request.' }
        if (-not (Get-Process -Id ([int]$ready.pid) -ErrorAction SilentlyContinue)) { throw 'Krita closed before the smoothing request completed.' }
        Start-Sleep -Milliseconds 50
    }
    $response = Get-Content -LiteralPath $responsePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $response.ok) { throw [string]$response.error }
    if ($arguments.operation -eq 'stage') {
        # Stage a self-contained, fixed-identity script. Only a validated UUID
        # enters executable text; labels remain JSON data.
        $localRoot = $env:FLOWCELL_LOCAL_ROOT
        if (-not $localRoot) {
            $repo = if ($env:FLOWCELL_PROGRAMS_ROOT) { Split-Path -Parent $env:FLOWCELL_PROGRAMS_ROOT } else { $PSScriptRoot }
            while ($repo -and -not (Test-Path -LiteralPath (Join-Path $repo 'flowcellbackend') -PathType Container)) {
                $parent = Split-Path -Parent $repo
                if ($parent -eq $repo) { $repo = ''; break }
                $repo = $parent
            }
            if (-not $repo) { throw 'FlowCell local data root is unavailable.' }
            $localRoot = Join-Path $repo 'flowcellbackend\local'
        }
        $stageToken = [Guid]::NewGuid().ToString('D').ToLowerInvariant()
        $stageRoot = Join-Path (Join-Path $localRoot 'program-data\plain-krita\smoothing\staging') $stageToken
        $sourceRoot = Join-Path $stageRoot 'source'
        New-Item -ItemType Directory -Path $sourceRoot -Force | Out-Null
        $scriptPath = Join-Path $sourceRoot 'smoothing-button.ps1'
        $script = [IO.File]::ReadAllText($PSCommandPath)
        $marker = '# FLOWCELL_GENERATED_' + 'DEFAULTS'
        if (-not $script.Contains($marker)) { throw 'The smoothing button template is invalid.' }
        $defaults = '$FlowCellCapability = ''krita.smoothing''' + "`n" + '$ArgsJson = ''{"operation":"apply","id":"' + [string]$arguments.id + '"}'''
        [IO.File]::WriteAllText($scriptPath, $script.Replace($marker, $defaults), (New-Object System.Text.UTF8Encoding($false)))
        $packageId = 'plain-krita.smoothing-preset.' + [string]$arguments.id
        $manifestPath = Join-Path $sourceRoot 'flowcell.script.json'
        $manifest = @{ schemaVersion = 1; id = $packageId; label = [string]$arguments.label;
                       tooltip = 'Toggle saved brush smoothing settings.'; program = 'Krita'; source = 'smoothing-button.ps1' }
        [IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 8 -Compress), (New-Object System.Text.UTF8Encoding($false)))
        $stage = @{ schemaVersion = 1; format = 'flowcell.krita.smoothing.stage.v1'; namespace = 'krita.smoothing';
                    stageToken = $stageToken; createdAt = [DateTimeOffset]::UtcNow.ToString('o'); programName = 'Krita'; importKind = 'script';
                    packageId = $packageId; sourceManifestRelativePath = 'source/flowcell.script.json';
                    sourceManifestSha256 = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant();
                    scriptSha256 = (Get-FileHash -LiteralPath $scriptPath -Algorithm SHA256).Hash.ToLowerInvariant();
                    metadata = @{ presetId = [string]$arguments.id } }
        [IO.File]::WriteAllText((Join-Path $stageRoot 'stage.json'), ($stage | ConvertTo-Json -Depth 8 -Compress), (New-Object System.Text.UTF8Encoding($false)))
        [Console]::Out.WriteLine((@{ stageToken = $stageToken; stagedSourcePath = $manifestPath } | ConvertTo-Json -Compress))
    } else {
        [Console]::Out.WriteLine(($response.result | ConvertTo-Json -Depth 12 -Compress))
    }
} finally {
    foreach ($path in @($pendingPath, $requestPath, $responsePath)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    }
}
