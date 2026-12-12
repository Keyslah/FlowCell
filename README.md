[![Donate](https://img.shields.io/badge/Donate-Stripe-635BFF?style=for-the-badge)](https://buy.stripe.com/aFa3cw2rF5fR7xyauo8AE01)

# FlowCell

FlowCell is a desktop app to fire scripts with buttons, macros, and hotkeys without digging through menus or using tiny buttons.

Its a small control deck that only stays on top of its respective program.

## Download Here

```text
https://github.com/Keyslah/FlowCell/releases/latest
```

Download `flowcellwindowsinstaller.zip`, run setup, then launch FlowCell from the
Start Menu. Optional program ZIPs extract into `%APPDATA%\FlowCell\local`.
Follow [SETUP.md](SETUP.md) for Add Program and the optional Update Git Scripts Button.


## What It Is

FlowCell has a React, TypeScript, and Vite frontend in [FlowCellFrontend](FlowCellFrontend/) running inside Tauri. 

The backend lives mainly in [flowcellbackend](flowcellbackend/): the PowerShell command host, AutoHotkey hotkey, launch helpers, logs, layouts, and local runtime state. Shared program payloads live under [Programs](Programs/). Private local script backups and installed panel records are mutable local state and are excluded from release packages.

Requires [AutoHotkey V2](https://www.autohotkey.com/download/ahk-v2.exe). AutoHotkey is inside the generated release.

[Toggle AutoHotkey for anti-cheat games](docs/toggle-autohotkey-for-anticheat.md): use this to disable AutoHotkey to play anti-cheat video games.


## Organization
To use the files panel, you have to set up the file organizer with your filing system. 

[File organizer setup](docs/File%20organizer.md)

## Build or develop FlowCell

Developers should use the existing source launcher and build path.

See [BUILD_FROM_SOURCE.md](BUILD_FROM_SOURCE.md) for developer setup and [installer releases](docs/installer-release.md) for the Windows build and publication process.


## Codex Skills

Use [AI skills](docs/ai-skills.md) as the FlowCell prompt reference. It embeds the FlowCell skills for maintenance, layouts, toolsets, fanouts, and the button-skin contract.
