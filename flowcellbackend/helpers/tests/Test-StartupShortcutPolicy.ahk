#Requires AutoHotkey v2.0
#SingleInstance Off
#Include ..\JsonStringValues.ahk
#Include ..\BackendIdentity.ahk
#Include ..\TempShotsSettings.ahk
#Include ..\StartupShortcutPolicy.ahk

Assert(value, message) {
    if !value
        throw Error(message)
    global assertions
    assertions += 1
}

assertions := 0
root := A_Args[1] "\Programs"
program := root "\Windows"
owner := "button-test-startup"
package := program "\Local Scripts\" owner
source := package "\source\Screenshots.vbs"
active := program "\Panels\Startup\" owner ".flowcell-source.json"
try {
    DirCreate package "\source"
    DirCreate program "\Panels\Startup"
    FileAppend "fixture", source
    FileAppend '{"programId":"windows","localScriptsFolder":"Local Scripts","panelsFolder":"Panels"}', program "\flowcell.program.json", "UTF-8"
    FileAppend '{"ownerButtonId":"' owner '","installId":"' owner '","programName":"Windows","panelName":"Startup","sourceRelativePath":"source\\Screenshots.vbs"}', package "\flowcell.install.json", "UTF-8"
    FileAppend '{"ownerButtonId":"' owner '","installId":"' owner '","programName":"Windows","panelName":"Startup","sourcePath":"Local Scripts\\' owner '\\source\\Screenshots.vbs","inputSetup":{"arguments":["{\"firstRun\":true}"],"firstRun":true,"source":"Configure-Inputs.ps1"}}', active, "UTF-8"
    Assert(FlowCellStartupShortcutPolicy.IsStartupSource(source, root), "Verified Startup source must work while frontend is closed.")
    localRoot := A_Args[1] "\local"
    DirCreate localRoot "\button-inputs"
    cache := localRoot "\button-inputs\" owner ".json"
    Assert(FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(source, root, localRoot), "Missing inputs did not request setup.")
    original := FileRead(active, "UTF-8")
    FileDelete active
    FileAppend StrReplace(original, '"firstRun":true', '"firstRun":false'), active, "UTF-8-RAW"
    Assert(!FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(source, root, localRoot), "Argument text must not enable first-run setup.")
    FileDelete active
    FileAppend original, active, "UTF-8-RAW"
    FileAppend '{"configured":false}', cache, "UTF-8"
    Assert(FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(source, root, localRoot), "Disabled inputs did not request setup.")
    FileDelete cache
    FileAppend '{"configured":true,"values":{"folder":"' StrReplace(A_Args[1], "\", "\\") '"}}', cache, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(source, root, localRoot), "Configured destination should not request setup.")
    FileDelete cache
    FileAppend '{"configured":true,"values":{"folder":"C:\\missing-flowcell-test-folder"}}', cache, "UTF-8"
    Assert(FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(source, root, localRoot), "Missing destination did not request setup.")
    Assert(FlowCellStartupShortcutPolicy.IsStartupSource(StrUpper(source), root), "Windows path matching must ignore case.")
    blender := root "\Blender"
    otherPackage := blender "\Local Scripts\" owner
    otherSource := otherPackage "\source\Screenshots.vbs"
    DirCreate otherPackage "\source"
    DirCreate blender "\Panels\Startup"
    FileAppend "fixture", otherSource
    FileAppend '{"programId":"blender","localScriptsFolder":"Local Scripts","panelsFolder":"Panels"}', blender "\flowcell.program.json", "UTF-8"
    FileAppend '{"ownerButtonId":"' owner '","installId":"' owner '","programName":"Blender","panelName":"Startup","sourceRelativePath":"source\\Screenshots.vbs"}', otherPackage "\flowcell.install.json", "UTF-8"
    FileAppend '{"ownerButtonId":"' owner '","installId":"' owner '","programName":"Blender","panelName":"Startup","sourcePath":"Local Scripts\\' owner '\\source\\Screenshots.vbs","inputSetup":{"firstRun":true}}', blender "\Panels\Startup\" owner ".flowcell-source.json", "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.IsStartupSource(otherSource, root), "A non-Windows Startup source must not run while frontend is closed.")
    Assert(!FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(otherSource, root, localRoot), "A non-Windows Startup source must not trigger background setup.")
    Assert(!FlowCellStartupShortcutPolicy.IsStartupSource(source, root "-wrong"), "A source outside the trusted program root was accepted.")
    other := package "\source\other.vbs"
    FileAppend "fixture", other
    Assert(!FlowCellStartupShortcutPolicy.IsStartupSource(other, root), "A different package entry point was accepted.")
    FileDelete active
    Assert(!FlowCellStartupShortcutPolicy.IsStartupSource(source, root), "A missing active source record was accepted.")
    FileAppend '{"ownerButtonId":"' owner '","installId":"' owner '","programName":"Windows","panelName":"Utility","sourcePath":"Local Scripts\\' owner '\\source\\Screenshots.vbs"}', active, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.IsStartupSource(source, root), "A non-Startup record was accepted.")

    utility := program "\Panels\Utility\" owner ".flowcell-source.json"
    DirCreate program "\Panels\Utility"
    FileAppend StrReplace(original, '"Startup"', '"Utility"'), utility, "UTF-8"
    installPath := package "\flowcell.install.json"
    utilityInstall := StrReplace(FileRead(installPath, "UTF-8"), '"Startup"', '"Utility"')
    FileDelete installPath
    FileAppend utilityInstall, installPath, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.BackgroundSource(source, root), "A Utility script qualified by filename alone.")
    descriptor := package "\source\flowcell.script.json"
    FileAppend '{"id":"windows.unrelated","source":"Screenshots.vbs"}', descriptor, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.BackgroundSource(source, root), "An unrelated Utility package qualified as Screenshots.")
    FileDelete descriptor
    FileAppend '{"id":"windows.temp-shots","source":"Screenshots.vbs"}', descriptor, "UTF-8"
    legacy := package "\source\Temp_Shots.vbs"
    Assert(FlowCellStartupShortcutPolicy.BackgroundSource(source, root).path = source, "Utility Screenshots lost its active launcher.")
    Assert(FlowCellStartupShortcutPolicy.BackgroundSource(legacy, root).path = source, "Removed legacy launcher did not resolve to this owner's current launcher.")
    oldAppData := A_Args[1] "\old\FlowCell\local\Programs\Windows\Local Scripts\" owner "\source\Temp_Shots.vbs"
    Assert(FlowCellStartupShortcutPolicy.BackgroundSource(oldAppData, root).path = source, "The missing launcher under the former AppData path did not rebind to its owner.")
    FileAppend "obsolete", legacy
    Assert(FlowCellStartupShortcutPolicy.BackgroundSource(legacy, root).path = source, "Existing legacy launcher displaced the current launcher.")
    Assert(!FlowCellStartupShortcutPolicy.BackgroundSource(other, root), "An arbitrary sibling qualified for the legacy alias.")
    Assert(FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(legacy, root, localRoot), "A missing Utility Screenshots destination did not request setup.")
    FileDelete cache
    FileAppend '{"configured":true,"values":{"folder":"' StrReplace(A_Args[1], "\", "\\") '"}}', cache, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(legacy, root, localRoot), "The legacy shortcut ignored its owner's configured folder.")
    Assert(!FlowCellStartupShortcutPolicy.NeedsFirstRunSetup(source, root, localRoot), "The current shortcut ignored its owner's configured folder.")
    FileDelete utility
    FileAppend StrReplace(StrReplace(original, '"Startup"', '"Utility"'), "Screenshots.vbs", "other.vbs"), utility, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.BackgroundSource(legacy, root), "A mismatched active source record granted the legacy alias.")

    macros := A_Args[1] "\recorded_actions"
    DirCreate macros
    macro := macros "\test.ini"
    FileAppend "[Action]`nId=test-id`nOwner=flowcell_frontend`nProgramName=Windows`nPanelName=Startup`n", macro, "UTF-8"
    Assert(FlowCellStartupShortcutPolicy.IsStartupMacro(macro, macros, root, "test-id"), "A Startup-owned macro was rejected.")
    Assert(!FlowCellStartupShortcutPolicy.IsStartupMacro(macro, macros, root, "another-id"), "A different macro ID was accepted.")
    FileDelete macro
    FileAppend "[Action]`nId=test-id`nOwner=flowcell_frontend`nProgramName=Blender`nPanelName=Startup`n", macro, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.IsStartupMacro(macro, macros, root, "test-id"), "A non-Windows Startup macro must not run while frontend is closed.")
    FileDelete macro
    FileAppend "[Action]`nId=test-id`nOwner=flowcell_frontend`nProgramName=Windows`nPanelName=Utility`n", macro, "UTF-8"
    Assert(!FlowCellStartupShortcutPolicy.IsStartupMacro(macro, macros, root, "test-id"), "A Utility macro was accepted while frontend is closed.")
    FileAppend "Startup shortcut policy checks passed: " assertions " assertions`n", "*"
    ExitApp(0)
} catch as err {
    FileAppend err.Message " | " err.What " | " err.Line "`n", "*"
    ExitApp(1)
}
