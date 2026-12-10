<#
.SYNOPSIS
Check that History refuses ambiguous or mismatched Krita processes.
.DESCRIPTION
Background-only test with fake process and readiness records. It starts no app,
uses no artwork, sends no history commands, and changes no persistent files.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$global:flowcellHistoryScenario = ''
$history = Join-Path $PSScriptRoot '..\Krita Git Scripts\Tools\History\history.ps1'

function Get-Process {
    [CmdletBinding()]
    param([string[]]$Name, [int]$Id)
    if ($Name) {
        if ($global:flowcellHistoryScenario -eq 'ambiguous') {
            return @([pscustomobject]@{Id=123; ProcessName='krita'},
                     [pscustomobject]@{Id=456; ProcessName='KritaStencilPreview'})
        }
        return [pscustomobject]@{Id=456; ProcessName='KritaStencilPreview'}
    }
    if ($Id -eq 123) { return [pscustomobject]@{Id=123; ProcessName='krita'} }
    return $null
}
function Test-Path {
    [CmdletBinding()]
    param([string]$LiteralPath, [string]$PathType)
    return $true
}
function Get-ChildItem {
    [CmdletBinding()]
    param([string]$LiteralPath, [string]$Filter, [switch]$File)
    return [pscustomobject]@{FullName=(Join-Path $LiteralPath 'ready-123.json')}
}
function Get-Content {
    [CmdletBinding()]
    param([string]$LiteralPath, [switch]$Raw, [string]$Encoding)
    return '{"version":1,"pid":123,"session":"01234567-89ab-cdef-0123-456789abcdef"}'
}

function Assert-Refusal([string]$Operation, [string]$Expected) {
    $request = if ($Operation -eq 'snapshot') { '{"operation":"snapshot"}' } else {
        '{"operation":"select","pid":123,"token":"01234567-89ab-cdef-0123-456789abcdef","index":0}'
    }
    try {
        & $history -FlowCellCapability 'krita.history' -ArgsJson $request
    } catch {
        if ($_.Exception.Message -like "*$Expected*") { return }
        throw "Unexpected History refusal in $global:flowcellHistoryScenario/$Operation`: $($_.Exception.Message)"
    }
    throw "History accepted the $Operation request unexpectedly."
}

$global:flowcellHistoryScenario = 'ambiguous'
Assert-Refusal 'snapshot' 'exactly one running Krita process'
Assert-Refusal 'select' 'exactly one running Krita process'
$global:flowcellHistoryScenario = 'mismatched'
Assert-Refusal 'snapshot' 'No running Krita process has the history bridge loaded'
Assert-Refusal 'select' 'Krita history session is no longer available'
Write-Output 'History targeting: 4 refusal checks passed.'
