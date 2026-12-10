# Krita brush size

The **Brush Size** owner in Krita / Tools opens a floating FlowCell slider. Hover
along the slider to preview the active brush outline over the drawing; click to
set the size. Enter a size in pixels and select **Set** for an exact value. The
slider uses the active Krita brush-size maximum and the same cubic position
mapping as the tablet control. Closing the page or moving away ends the preview.

The preview clones brush settings and draws a click-through overlay; hovering
does not change the brush or paint the drawing. The FlowCell page sends only the
latest hover position and allows one request in flight. The native bridge polls
every 100 ms and removes a preview after 1,500 ms if it is not refreshed or
explicitly cleared. Each request currently starts a PowerShell process, so live
preview latency and responsiveness need to be measured on the target computer.

The matching custom Krita build must include the FlowCell brush-size native
bridge. The helper refuses multiple Krita processes, and the bridge refuses
multiple Krita windows or a drawing still being processed. No physical-pointer
or live FlowCell/Krita interaction has been verified for this version.
