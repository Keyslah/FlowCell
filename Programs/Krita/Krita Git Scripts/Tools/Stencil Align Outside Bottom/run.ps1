<#
FlowCell Krita stencil control: Stencil Align Outside Bottom.
Setup: open the isolated Krita Stencil Assistants preview, enable its FlowCell
receiver, and select the guides or reference described in the Stencil docker.
Side effects: sends the fixed align_outside_bottom token to that preview. Alignment commands
modify guide geometry with Krita Undo; settings commands adjust docker settings.
No document is saved, no application is launched, and no request is auto-retried.
Only this call's transient control files are removed; user artwork is untouched.
#>
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$command = 'align_outside_bottom'
$bridgeRoot = Join-Path $env:LOCALAPPDATA 'Krita-addons\StencilAssistantsPreview\flowcell-bridge'
$readyPath = Join-Path $bridgeRoot 'ready.json'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Read-Control([string]$Path) {
    $item = Get-Item -LiteralPath $Path -ErrorAction Stop
    if ($item.Length -gt 1048576) { throw 'The Krita preview bridge returned an oversized control file.' }
    return ([IO.File]::ReadAllText($item.FullName, [Text.Encoding]::UTF8) | ConvertFrom-Json)
}
function Preview-Identity {
    if (-not (Test-Path -LiteralPath $readyPath -PathType Leaf)) {
        throw 'Open the separate Krita Stencil Assistants preview with its FlowCell receiver enabled.'
    }
    $ready = Read-Control $readyPath
    if (-not $ready.session -or 'stencil_command' -notin @($ready.actions)) {
        throw 'This Krita preview does not advertise the FlowCell stencil alignment commands; update the preview and receiver.'
    }
    $previewId = 0
    if (-not [int]::TryParse([string]$ready.pid, [ref]$previewId) -or $previewId -le 0) {
        throw 'The Krita preview bridge has an invalid process identity.'
    }
    $process = Get-Process -Id $previewId -ErrorAction SilentlyContinue
    if (-not $process -or $process.ProcessName -cne 'KritaStencilPreview' -or
        [IO.Path]::GetFileName($process.Path) -ine 'KritaStencilPreview.exe' -or
        $process.SessionId -ne (Get-Process -Id ([Diagnostics.Process]::GetCurrentProcess().Id)).SessionId) {
        throw 'The stencil bridge does not belong to a live preview in this Windows session.'
    }
    $kritaProcesses = @(Get-Process -Name 'krita', 'KritaStencilPreview' -ErrorAction SilentlyContinue)
    if ($kritaProcesses.Count -ne 1 -or $kritaProcesses[0].Id -ne $previewId) {
        throw 'Use exactly one Krita process, the Stencil Assistants preview, for this control.'
    }
    return @{ session = [string]$ready.session; pid = $previewId; started = $process.StartTime.ToUniversalTime().Ticks }
}
function Assert-SamePreview($identity) {
    $current = Preview-Identity
    if ($current.pid -ne $identity.pid -or $current.session -cne $identity.session -or $current.started -ne $identity.started) {
        throw 'The Krita preview changed before the stencil command completed.'
    }
}
$pending = $null
$requestPath = $null
$responsePath = $null
try {
    $identity = Preview-Identity
    $id = [Guid]::NewGuid().ToString('N')
    $pending = Join-Path $bridgeRoot ($id + '.pending')
    $requestPath = Join-Path $bridgeRoot ($id + '.request.json')
    $responsePath = Join-Path $bridgeRoot ($id + '.response.json')
    $expires = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 30
    $request = @{ session = $identity.session; action = 'stencil_command'; command = $command; expires = $expires }
    $bytes = $utf8.GetBytes(($request | ConvertTo-Json -Compress))
    $stream = [IO.File]::Open($pending, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
    Assert-SamePreview $identity
    [IO.File]::Move($pending, $requestPath)
    while (-not (Test-Path -LiteralPath $responsePath -PathType Leaf)) {
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $expires) {
            throw 'The preview did not finish the stencil command. Check Krita before retrying; it was not repeated.'
        }
        Assert-SamePreview $identity
        Start-Sleep -Milliseconds 100
    }
    $response = Read-Control $responsePath
    if ($response.ok -ne $true) { throw ('Krita stencil command: ' + [string]$response.error) }
    $response.result | ConvertTo-Json -Depth 8 -Compress
} catch {
    $message = $_.Exception.Message
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [void][System.Windows.Forms.MessageBox]::Show($message, 'Krita stencil', 'OK', 'Error')
    } catch { Write-Warning $message }
    throw $message
} finally {
    foreach ($temporaryPath in @($pending, $requestPath, $responsePath)) {
        if ($temporaryPath) { try { [IO.File]::Delete($temporaryPath) } catch { Write-Warning 'A temporary stencil control file could not be cleaned up.' } }
    }
}
