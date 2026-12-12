---
name: blender-render
description: Render textures, buttons, panels, backgrounds, and complete app or web pages in Blender from the user's materials, references, and actual UI geometry. Use for Blender-rendered interface artwork on desktop, web, or Android; route FlowCell Main texture samples to the existing main-texture-sample workflow.
---

# Blender Render

Create Blender-rendered interface artwork for the requested application and platform. Use the user's reference, texture, geometry, target sizes, and desired visual states; inspect the current project and existing artwork before choosing a pipeline. Preserve the user's design and do not invent missing geometry or interaction behavior.

## Choose the workflow

- For a FlowCell Main texture sample or its approved theme, read and follow `.claude/skills/main-texture-sample/SKILL.md` in the FlowCell repository. Its scripts and Main geometry are specific to that page, so do not treat them as a generic renderer for other interfaces.
- For other pages, desktop apps, websites, or Android apps, inspect the relevant UI layout, source, dimensions, states, and target platform. Build or adapt Blender geometry and compositing around that interface. Reuse suitable rendering utilities only after checking their inputs and assumptions; preserve live text and behavior in the app when appropriate.
- Identify the requested deliverable: a preview, individual reusable assets, or an implemented design. A preview alone does not authorize changing the app. Preserve editable source and keep intermediate work separate from existing user files.

## Materials and rendering

- When a reference texture is provided, use the actual source material and its maps rather than imitating it. For downloadable scan sets, use 8K when available, otherwise the largest offered resolution and say what was used. Keep source maps at full resolution; use final-output resizing when needed. Respect the asset's access and license terms.
- Fit texture scale, orientation, relief, color, and lighting to each piece's own reference; do not reuse the Australian or another material's fitted values by default. Start from a neutral lighting and color setup when matching a material, then adjust for the requested look.
- Derive button, panel, and background shapes and proportions from the actual interface or supplied dimensions. Preserve transparency, depth, shadows, clean edges, and tile behavior where the target needs them. Render only the required components and states, such as resting, hover, pressed, or disabled, as applicable.
- Offer useful scale or material comparisons when the desired result is not established; inspect the full-size render and compare it with supplied references before presenting it. Keep approved pieces and settings stable when revising another piece.
- Render in a separate background Blender process and job folder; do not alter an open Blender session or overwrite existing user assets. Preserve the scene or reproducible settings and source materials with the outputs when the task requires reuse.

## Desktop, web, and Android delivery

- Use the target application's actual layout and asset pipeline. Account for desktop window sizes and display scaling, web responsive widths and device pixel ratio, and Android screen dimensions, density, orientation, insets, and touch targets when relevant. Do not assume a desktop layout maps unchanged to Android.
- Choose output dimensions, alpha, formats, compression, slicing, and asset variants from the target project's actual needs. Keep text and controls accessible and functional; rendered artwork does not itself implement app behavior or hit testing.
- When implementation is requested, integrate with the existing platform conventions and verify the result at relevant sizes and states as authorized. Distinguish a rendered preview from verification in the real app or on a real device, and report what remains unverified.
