# Purpose: Connect the FlowCell brush-size Page to the native Krita bridge.
# Requires: One custom Krita process with a drawing and brush. Preview draws an
# overlay only; commit changes the active brush size, not the artwork.
[CmdletBinding()]
param([string]$FlowCellCapability = '', [string]$ArgsJson = '{}')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if ($FlowCellCapability -ne 'krita.brush-size') { throw 'Unsupported Brush Size capability.' }
$arguments = $ArgsJson | ConvertFrom-Json
if ($arguments.operation -notin @('status', 'preview', 'commit', 'clear')) { throw 'Unsupported Brush Size action.' }
$processes = @(Get-Process -Name 'krita', 'KritaStencilPreview' -ErrorAction SilentlyContinue)
if ($processes.Count -ne 1) { throw 'Brush Size needs exactly one running Krita process.' }
$root = Join-Path $env:LOCALAPPDATA 'FlowCell\KritaBrushSize'
$readyPath = Join-Path $root ('ready-' + $processes[0].Id + '.json')
if (-not (Test-Path -LiteralPath $readyPath)) { throw 'Open the custom Krita build with the FlowCell brush-size bridge.' }
$ready = Get-Content -LiteralPath $readyPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([int]$ready.version -ne 1 -or [int]$ready.pid -ne $processes[0].Id -or [string]$ready.session -notmatch '^[0-9a-fA-F-]{36}$') { throw 'The Krita brush-size session is invalid.' }
$request = @{ session = [string]$ready.session; action = [string]$arguments.operation;
              expires = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 10 }
if ($arguments.operation -in @('preview', 'commit')) {
    if ($arguments.size -isnot [double] -and $arguments.size -isnot [int] -and $arguments.size -isnot [long]) { throw 'Invalid brush size.' }
    $size = [double]$arguments.size
    if ([double]::IsNaN($size) -or [double]::IsInfinity($size) -or $size -lt 0.01) { throw 'Invalid brush size.' }
    $request.size = $size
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
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $request.expires) { throw 'Krita did not respond to the brush-size request.' }
        if (-not (Get-Process -Id ([int]$ready.pid) -ErrorAction SilentlyContinue)) { throw 'Krita closed before the brush-size request completed.' }
        Start-Sleep -Milliseconds 50
    }
    $response = Get-Content -LiteralPath $responsePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $response.ok) { throw [string]$response.error }
    [Console]::Out.WriteLine(($response.result | ConvertTo-Json -Depth 8 -Compress))
} finally {
    foreach ($path in @($pendingPath, $requestPath, $responsePath)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    }
}
