param([Parameter(Mandatory = $true)][string]$AutoHotkeyPath)

$ErrorActionPreference = 'Stop'
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\..\FlowCellBackend.ahk'))
$start = $source.IndexOf('class RecordedMacroStore {')
$end = $source.IndexOf('class RecordedMacroAction {', $start)
if ($start -lt 0 -or $end -le $start) { throw 'Recorded macro store not found.' }
$store = $source.Substring($start, $end - $start)
$recorderSource = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\RecordMacro.ahk'))
$recorderStart = $recorderSource.IndexOf('class MacroRecorder {')
$recorderEnd = $recorderSource.IndexOf("`nMain()", $recorderStart)
if ($recorderStart -lt 0 -or $recorderEnd -le $recorderStart) { throw 'Macro recorder not found.' }
$recorderClass = $recorderSource.Substring($recorderStart, $recorderEnd - $recorderStart)
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('flowcell-macro-text-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
try {
    $script = @'
#Requires AutoHotkey v2.0
#NoTrayIcon
root := A_ScriptDir
path := root "\macro.ini"
contents := "[Action]`nId=qa`nLabel=QA`n"
    . "[Step_001]`nType=Text`nTextUtf8Hex=20206669727374206c696e650a7365636f6e64206c696e652020`nText=legacy`n"
    . "[Step_002]`nType=Text`nTextUtf8Hex=20636166c3a920f09f909920`n"
    . "[Step_003]`nType=Text`nText=legacy text`n"
    . "[Step_004]`nType=Text`nTextUtf8Hex=invalid`nText=fallback`n"
    . "[Step_005]`nType=Text`nTextUtf8Hex=`n"
FileAppend contents, path, "UTF-8"
store := RecordedMacroStore(root, "")
definition := store.ReadMacroDefinition(path)
if definition.steps.Length != 5
    throw Error("Incorrect step count")
if definition.steps[1].text != "  first line`nsecond line  "
    throw Error("Whitespace was not preserved")
if definition.steps[2].text != " café 🐙 "
    throw Error("Unicode was not preserved")
if definition.steps[3].text != "legacy text" || definition.steps[4].text != "fallback" || definition.steps[5].text != ""
    throw Error("Legacy, malformed, or empty text was not handled")
recorder := MacroRecorder(root "\recorded.ini", "recorded", "Recorded", "", "", "")
recorder.steps := [{type: "Text", text: "  café 🐙`r`n  "}]
recorder.WriteMacroFile()
recorded := store.ReadMacroDefinition(root "\recorded.ini")
if recorded.steps[1].text != "  café 🐙`r`n  "
    throw Error("Recorded text did not round-trip")
FileAppend "PASS: edited and recorded UTF-8 text, whitespace, legacy and malformed fallback`n", "*"
ExitApp 0
class RecordedMacroAction {
}
'@
    $scriptPath = Join-Path $scratch 'test.ahk'
    [IO.File]::WriteAllText($scriptPath, $script + "`n" + $store + "`n" + $recorderClass, [Text.UTF8Encoding]::new($true))
    $stdout = Join-Path $scratch 'stdout.txt'
    $stderr = Join-Path $scratch 'stderr.txt'
    $process = Start-Process -FilePath $AutoHotkeyPath -ArgumentList @('/ErrorStdOut', ('"' + $scriptPath + '"')) -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    if (-not $process.WaitForExit(30000)) {
        $process.Kill()
        $process.WaitForExit()
        throw 'AutoHotkey text test timed out.'
    }
    if (Test-Path -LiteralPath $stdout) { Get-Content -LiteralPath $stdout }
    if ($process.ExitCode -ne 0) {
        $detail = Get-Content -LiteralPath $stderr -Raw
        throw "AutoHotkey test failed: $($process.ExitCode) $detail"
    }
}
finally {
    foreach ($name in @('test.ahk', 'macro.ini', 'recorded.ini', 'stdout.txt', 'stderr.txt')) {
        $file = Join-Path $scratch $name
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    }
    Remove-Item -LiteralPath $scratch -Force
}
