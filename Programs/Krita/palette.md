# Krita color palette

The **Palette** owner in Krita / Tools opens a FlowCell palette. With one Krita
process and one Krita window open, choose a foreground color and select **Add
current color**. Select a saved swatch to recall it while retaining eraser mode.
**Manage colors** lets you select and confirm the removal of a swatch.

Colors are stored independently of drawings in
`%LOCALAPPDATA%\FlowCell\KritaLayers\palette-swatches.json`. Their Krita color
model, depth, profile and channels are saved, together with a display preview.
The original color profile must remain available in Krita. This desktop library
is separate from the tablet palette. The updated FlowCell Layers Python plugin
must be installed and reloaded in the chosen Krita build.
