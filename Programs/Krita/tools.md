# Krita Tools

The preview-specific Photos, Guides, stencil-alignment and last-stroke Buttons
require exactly one running Krita process, and it must be the separate Stencil
Assistants preview. The preview receiver also requires exactly one Krita window
for commands that change state. This prevents a Button from editing a different
drawing when more than one instance or window is open.

The preview's Guides Buttons select the Ellipse, Ruler, or Perspective assistant
for placement, toggle assistant and grid visibility, and toggle assistant and grid
snapping. Assistant snapping requires the Freehand Brush to be active. Each action
reports when its native Krita control is unavailable. These controls require the
updated preview receiver and have not been verified interactively.

**Photo as Layer**, **Photo as File Layer**, and **Open Photo** choose an
existing image using the Krita preview's file picker. The first two center the
photo in the drawing and place it above the named Background; if the background
is missing or ambiguous, Krita asks where to insert it. The File Layer remains
linked to the selected image, so keep that image available. Undo removes an
inserted layer. Windows Krita saves File Layer paths relative to the drawing;
placing both the drawing and photo in Krita Handoff supports sharing those paths.
The desktop Photos controls do not capture images from a camera. They require
the updated native preview and receiver and have not been verified interactively.

**Fit Ellipse**, **Fit Circle**, and **Fit Line** replace the last freehand
stroke with a fitted shape; Undo restores the rough stroke. Fit Ellipse can be
pressed again to mirror its tilt. Fit Line replays the captured pressure and
timing; the ellipse and circle do not reproduce the original pressure variation.
Conversion refuses strokes it cannot identify safely and does not support masked
or airbrush presets, symmetry, wraparound, animation, or asynchronous engines
other than Krita's standard brush engine. Fit Line can leave the stroke unchanged
when it cannot paint adequately near both ends.

**Transform Last Stroke** and **Warp Last Stroke** isolate the original painted
stroke onto a **Last Stroke** layer and open the corresponding Transform mode.
They refuse unsupported cases, including active document selections, erasing,
non-normal brush composites, direct-paint or masking brushes, airbrushes,
symmetry, wraparound, animation, and certain layer effects. Isolation refuses
affected strokes or images over 100,000,000 pixels and verifies appearance by
rendering an image copy. Finish or cancel any existing Transform and switch to
the brush before using either Button. These source additions require the updated
separate Krita preview and FlowCell receiver; they have not yet been exercised
in a live Windows session.

The source catalog also provides 16 Stencil Assistants alignment Buttons. Use
**Set Stencil Reference** after highlighting a guide or set, or choose **Stencil
Reference Layer** to use the active paint layer's painted bounds. The **Stencil
Move Together** and **Stencil Move Separately** Buttons choose how multi-guide
selections move. The remaining Buttons align horizontal or vertical edges and
centers, outside edges, or both centers. Alignment uses the guide selection in
the Stencil Assistants docker and is undoable in Krita.

These Buttons require the updated separate native Krita preview and its enabled
FlowCell receiver. They report missing support or invalid selections instead of
sending keyboard shortcuts to another application. The added source packages and
bridge have not yet been built, deployed, or exercised in a live Krita session.

The Tools panel contains **Ellipse Assistant** and **SVG Stencil**. Ellipse Assistant selects Krita's
Assistant Tool and sets the assistant type to Ellipse, ready for the user to
place it on the canvas. It does not draw an ellipse or add assistant geometry.
An open document is required.

The ordinary script package calls the existing FlowCell Layers bridge action
`ellipse_assistant`. The bridge selects `KisAssistantTool`, locates the native
`availableAssistantsComboBox` in the active window, and selects the `ellipse`
item data. It verifies both selections and rejects missing or ambiguous controls.
This follows [Krita's assistant tool source](https://github.com/KDE/krita/blob/master/plugins/assistants/Assistants/kis_assistant_tool.cc).

Restart Krita after installing the updated plugin, and restart FlowCell after
installing the panel manifest/registration. Existing Toolbox buttons are retained.
`tests/test_ellipse_assistant.py` runs without launching either application;
these checks do not replace a live button click in Krita.

SVG Stencil opens an SVG file picker, imports its shapes with Krita's vector
layer API, and creates a group named for the file. The vector **SVG Stencil**
layer is above a **Paint Here** paint layer, receives color label index 1, and
Paint Here becomes active. Canceling or finding no importable shapes adds no
group. The SVG text goes to Krita unchanged apart from removing a UTF-8 BOM,
so the imported shapes retain the styling Krita supports. Set the Contiguous
Selection Tool to **Color Labeled Layers** manually and select label 1 there;
the Python API does not expose that tool option. Krita must load the updated
FlowCell Layers extension before this button can run.

The importer passed three focused headless checks and the installed bridge's
18/18 disposable-document self-tests, including real vector shapes and exported
stroke/fill styling.
The installed FlowCell state contains the new Tools Button. The interactive
file picker and Button click have not been exercised in a visible Krita session.
