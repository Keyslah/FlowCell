# Purpose: Route FlowCell Palette requests to the loaded Krita Python bridge.
# Requires: Krita with the updated FlowCell Layers plugin. Adding/selecting a
# color requires an open drawing. Removing a swatch changes FlowCell's palette.
[CmdletBinding()]
param([string]$FlowCellCapability = '', [string]$ArgsJson = '{}')

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if ($FlowCellCapability -ne 'krita.palette') { throw 'Unsupported Palette capability.' }
$arguments = $ArgsJson | ConvertFrom-Json
if ($arguments.operation -notin @('list', 'add', 'select', 'remove')) { throw 'Unsupported Palette action.' }
$swatchId = ''
if ($arguments.operation -in @('select', 'remove')) {
    $swatchId = [string]$arguments.id
    if ($swatchId -notmatch '^[a-f0-9]{32}$') { throw 'Invalid palette color identity.' }
}
$root = Join-Path $env:LOCALAPPDATA 'FlowCell\KritaLayers'
$readyPath = Join-Path $root 'ready.json'
if (-not (Test-Path -LiteralPath $readyPath)) { throw 'FlowCell Layers is not loaded in Krita.' }
$kritaProcesses = @(Get-Process -Name 'krita', 'KritaStencilPreview' -ErrorAction SilentlyContinue)
if ($kritaProcesses.Count -ne 1) { throw 'Palette needs exactly one running Krita process to identify the current drawing.' }
$ready = Get-Content -LiteralPath $readyPath -Raw -Encoding UTF8 | ConvertFrom-Json
$process = Get-Process -Id ([int]$ready.pid) -ErrorAction SilentlyContinue
if (-not $process -or $process.ProcessName -notin @('krita', 'KritaStencilPreview') -or
    $process.Id -ne $kritaProcesses[0].Id) { throw 'Open Krita with the FlowCell Layers plugin enabled.' }
$action = 'palette_' + [string]$arguments.operation
if ($action -notin $ready.actions) { throw 'Krita needs the updated FlowCell Layers plugin for Palette.' }
$requestId = [Guid]::NewGuid().ToString('N')
$requestPath = Join-Path $root ($requestId + '.request.json')
$responsePath = Join-Path $root ($requestId + '.response.json')
$pendingPath = Join-Path $root ($requestId + '.pending')
$request = @{ session = [string]$ready.session; action = $action; swatchId = $swatchId;
              expires = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 10 }
try {
    [IO.File]::WriteAllText($pendingPath, ($request | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::Move($pendingPath, $requestPath)
    while (-not (Test-Path -LiteralPath $responsePath)) {
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $request.expires) { throw 'Krita did not respond to the Palette request.' }
        if (-not (Get-Process -Id ([int]$ready.pid) -ErrorAction SilentlyContinue)) { throw 'Krita closed before the Palette request completed.' }
        Start-Sleep -Milliseconds 50
    }
    $response = Get-Content -LiteralPath $responsePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $response.ok) { throw [string]$response.error }
    [Console]::Out.WriteLine(($response.result | ConvertTo-Json -Depth 8 -Compress))
} finally {
    # Only these short-lived request files were created by this invocation.
    foreach ($path in @($pendingPath, $requestPath, $responsePath)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    }
}
