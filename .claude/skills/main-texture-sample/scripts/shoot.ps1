# main-texture-sample: screenshots <work>\<sample folder>\sample.html in headless Edge at 2x (the labels are live CSS text,
# as in FlowCell) and writes sample.png beside it. A throwaway Edge profile is used and removed afterwards.
param(
    [Parameter(Mandatory = $true)][string]$Work,
    [string]$Sample = "sample",
    [string]$Name = "sample",
    [int]$Width = 700,
    [int]$Height = 330
)
$edge = Join-Path ${env:ProgramFiles(x86)} "Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { throw "Microsoft Edge not found at $edge" }
$htmlPath = (Resolve-Path (Join-Path (Join-Path $Work $Sample) "$Name.html")).Path
$outPath = [System.IO.Path]::GetFullPath((Join-Path (Join-Path $Work $Sample) "$Name.png"))
$url = ([System.Uri]$htmlPath).AbsoluteUri
$profileDir = Join-Path $env:TEMP ("edge-shot-" + [guid]::NewGuid())
$edgeArgs = @("--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=2",
              "--window-size=$Width,$Height", "--user-data-dir=`"$profileDir`"", "--screenshot=`"$outPath`"", $url)
$p = Start-Process -FilePath $edge -ArgumentList $edgeArgs -Wait -PassThru -WindowStyle Hidden
Remove-Item -Recurse -Force $profileDir -ErrorAction SilentlyContinue
if (-not (Test-Path $outPath)) { throw "Edge wrote no screenshot (exit $($p.ExitCode))" }
"edge exit $($p.ExitCode) -> $outPath"
