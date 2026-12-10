# Purpose: Connect FlowCell's History page to one running, patched Krita process.
# Requires: A document in the matching native Krita build with the FlowCell
# history plugin loaded. Selecting a position changes its undo/redo history.
# Active transforms and documents being processed are refused by the plugin.
[CmdletBinding()]
param([string]$FlowCellCapability = '', [string]$ArgsJson = '{}')

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if ($FlowCellCapability -ne 'krita.history') { throw 'Unsupported History capability.' }
$arguments = $ArgsJson | ConvertFrom-Json
if ($arguments.operation -notin @('snapshot', 'select')) { throw 'Unsupported History action.' }
$processes = @(Get-Process -Name 'krita', 'KritaStencilPreview' -ErrorAction SilentlyContinue)
if ($processes.Count -ne 1) { throw 'History needs exactly one running Krita process.' }
$root = Join-Path $env:LOCALAPPDATA 'FlowCell\KritaHistory'
if (-not (Test-Path -LiteralPath $root -PathType Container)) { throw 'The Krita history bridge is not loaded. Open the custom Krita build with its history plugin.' }

function Read-ActiveBridge([string]$ReadyPath) {
    try {
        $ready = Get-Content -LiteralPath $ReadyPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ([int]$ready.version -ne 1 -or [string]$ready.session -notmatch '^[0-9a-fA-F-]{36}$') { return $null }
        $pidNumber = [int]$ready.pid
        if ($pidNumber -le 0 -or [IO.Path]::GetFileName($ReadyPath) -ne "ready-$pidNumber.json") { return $null }
        $process = Get-Process -Id $pidNumber -ErrorAction SilentlyContinue
        if (-not $process -or $process.ProcessName -notin @('krita', 'KritaStencilPreview') -or
            $process.Id -ne $processes[0].Id) { return $null }
        return $ready
    } catch { return $null }
}

if ($arguments.operation -eq 'snapshot') {
    $bridges = @(Get-ChildItem -LiteralPath $root -Filter 'ready-*.json' -File |
        ForEach-Object { Read-ActiveBridge $_.FullName } | Where-Object { $null -ne $_ })
    if ($bridges.Count -eq 0) { throw 'No running Krita process has the history bridge loaded.' }
    if ($bridges.Count -ne 1) { throw 'More than one Krita history bridge is active. Close the extra Krita instance before opening History.' }
    $ready = $bridges[0]
} else {
    $pidNumber = [int]$arguments.pid
    if ($pidNumber -le 0 -or [string]$arguments.token -notmatch '^[0-9a-fA-F-]{36}$' -or
        $arguments.index -isnot [int] -and $arguments.index -isnot [long]) { throw 'Invalid history selection.' }
    $ready = Read-ActiveBridge (Join-Path $root "ready-$pidNumber.json")
    if (-not $ready) { throw 'The Krita history session is no longer available.' }
}

$requestId = [Guid]::NewGuid().ToString('N')
$stem = [string]$ready.pid + '-' + $requestId
$requestPath = Join-Path $root ($stem + '.request.json')
$responsePath = Join-Path $root ($stem + '.response.json')
$pendingPath = Join-Path $root ($stem + '.pending')
$request = @{ session = [string]$ready.session; expires = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 10; action = [string]$arguments.operation }
if ($arguments.operation -eq 'select') { $request.token = [string]$arguments.token; $request.index = $arguments.index }
try {
    [IO.File]::WriteAllText($pendingPath, ($request | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::Move($pendingPath, $requestPath)
    while (-not (Test-Path -LiteralPath $responsePath)) {
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $request.expires) { throw 'Krita did not respond to the history request.' }
        if (-not (Get-Process -Id ([int]$ready.pid) -ErrorAction SilentlyContinue)) { throw 'Krita closed before the history request completed.' }
        Start-Sleep -Milliseconds 50
    }
    $response = Get-Content -LiteralPath $responsePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $response.ok) { throw [string]$response.error }
    if ($arguments.operation -eq 'snapshot') {
        $output = @{ pid = [int]$ready.pid; token = [string]$response.result.token; index = [int]$response.result.index;
                     count = [int]$response.result.count; labels = @($response.result.labels) }
    } else { $output = @{ index = [int]$response.result.index } }
    [Console]::Out.WriteLine(($output | ConvertTo-Json -Depth 8 -Compress))
} finally {
    # Only these short-lived files were created by this invocation.
    foreach ($path in @($pendingPath, $requestPath, $responsePath)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    }
}
