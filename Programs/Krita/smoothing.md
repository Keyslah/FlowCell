# Krita smoothing buttons

The **Smoothing** owner in Krita / Tools opens FlowCell's smoothing page. In the
matching custom Krita build, open a drawing, choose the brush's smoothing
settings in Tool Options, and select **Create smoothing button**. FlowCell saves
the settings and installs a regular Button in Krita / Tools. That Button can be
placed into FlowCell Pop and Fan windows using the usual controls. If Button
installation fails after capture, the preset remains in the page; use its
**Add button** control to retry.

Each button alternates between its captured settings and an alternate mode.
**New buttons: Off/Basic** chooses the alternate for future captures. If the
captured mode matches that choice, the other mode is used as its alternate.
Existing buttons keep their own alternate. The page can inspect the current
brush and saved settings, and can remove a preset after confirmation. Removing a
preset does not automatically remove any previously installed FlowCell Buttons;
remove those separately in FlowCell.

The custom native Krita build must include the FlowCell smoothing bridge and
the smoothing state patches. The bridge refuses an ambiguous multi-window
session, an inactive canvas, a modal dialog, or a drawing still being processed.
The FlowCell helper refuses multiple Krita processes. Presets are stored in
`%LOCALAPPDATA%\FlowCell\KritaSmoothing\presets.json`, independently of artwork.
Keep that file when migrating or backing up this library.
