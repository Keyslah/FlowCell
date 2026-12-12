# FlowCell AI Skills

Use this document as the repository-local routing guide for FlowCell work. Inspect live files before editing and keep `PROGRAM_SUMMARY.txt` current.

## Skill Links

- [flowcell](#flowcell)
- [layout](#layout)
- [toolsets](#toolsets)
- [blender-theme](#blender-theme)
- [react-tauri-button-skin-contract](#react-tauri-button-skin-contract)
- [skin-author](#skin-author)
- [flowcell-theme](#flowcell-theme)
- [main-texture-sample](#main-texture-sample)
- [blender-render](../.agents/skills/blender-render/SKILL.md)

## flowcell

**Use when:** changing the FlowCell Tauri/React app, program packages, script installation, Button state, hotkeys, layouts, or runtime bridges.

### Ownership map

- `FlowCellFrontend/src/button/` owns all Button state, rendering, editing, skins, regular popouts, tool-set popouts, fans, and Button managed windows.
- `flowcellbackend/local/button-system/button-state.json` is the canonical, versioned Button document.
- `FlowCellFrontend/src-tauri/src/button_state.rs` owns atomic Button-state commits.
- `FlowCellFrontend/src-tauri/src/program_sources/` owns program manifests and the install, update, execute, uninstall, record, and one-time migration lifecycle.
- `Programs/<Program>/<Program> Git Scripts/` is a source catalog. It is never the installed runtime source.
- `Programs/<Program>/<Program> Local Scripts/<ownerButtonId>/` is the Button-owned installed package and runtime source of truth.
- Package code/assets live under `source/`; mutable per-Button settings live under
  `runtime/`, which Update preserves and Delete recycles with the owner.
- `Programs/<Program>/Panels/<Panel>/<ownerButtonId>.flowcell-source.json` is the active routing record.
- `Programs/<Program>/flowcell.program.json` declares program folders, allowed source types, and runner behavior.
- `flowcellbackend/FlowCellBackend.ahk` owns existing path-based script hotkeys and direct backend automation; those `ScriptPath` bindings remain available with the frontend closed.
- The bind-only Illustrator `Actions / Set Anchor` entry is the explicit Core-action exception: it stores its shortcut under `ActionHotkeys`, is active only for foreground Illustrator, registers pass-through so the native Illustrator command still receives the keystroke, and runs the shipped Illustrator helper through immediate foreground automation so the keypress selection is captured before the action returns.
- The running Tauri process owns `tool-set-owner` and `tool-set-child` hotkeys. Their numbered binding records carry canonical Button/owner IDs without `ScriptPath`; an owner hotkey invokes the canonical managed-popout toggle directly while Main's ordinary owner click remains selection-only (Main double-click invokes the same primary toggle), and the active expanded owner popout activates a mounted child host so live tool fields and the normal Button lifecycle remain authoritative. Binds lists only the selected Program and Panel in Button and Macro modes, and scopes a selected Tool Set to its owner and children.
- `flowcellbackend/FlowCellCommandBackend.ps1` executes hotkey script/macro requests; Blender script bindings resolve only through active `.flowcell-source.json` records.

### Non-negotiable contracts

- State owns identity, execution targets, labels, skins, placements, surfaces, popout units, fan setups, and settings.
- The polished Button Editor has exactly three panes: left navigation and placement controls, center Button workspace, and right Skin Editor. It exposes no source/action library pane.
- Program, Panel, Button, and Placement navigation exposes existing `Main Page` placements and at most one semantic `Pop-out` choice for the selected Button while retaining exact concrete surface identity. A source-backed single-script Button with no Pop placement still offers `Pop-out`; selecting it creates the regular starter Pop as an undoable draft, while merely viewing the selector does not mutate state. Repeated concrete Pop-out occurrences collapse to one option, preferring the surface already being edited. Tool Set children are omitted from the Button selector and only their owner is listed. Every canonical regular or Tool Set Pop-out uses the same `Fan` checkbox: Pop mode hides the retained owner and shows the content; Fan mode creates or reveals that exact owner with the content, focuses it for Button Label and Button Tooltip editing, and selects the existing hover-open/click-pin behavior. The Editor never creates or changes legacy Fan membership. Main's selected/generic Fan commands and the complete saved legacy Fan runtime remain supported, but legacy standalone Fan surfaces are omitted from Placement navigation.
- A legacy Fan owner placement and a Pop-out Fan owner placement are exempt from the exact surface-bounds, nonnegative-origin, and overlap rules, in both `validateButtonStateDocument` and the settings-file validator. Each anchors the expanded surface rather than sitting inside its content, so Editor dragging skips `keepInsideSurface` and collision resolution, the working area pads by the escaped distance, and runtime unions the surface box with every placement to build its expanded frame. The owner may move anywhere in any direction, outside or across the child layout, and its relative position determines the expansion direction. Every other placement keeps all three rules.
- The Placement selector retains exact concrete surface identities but renders only the semantic labels `Main Page` and `Pop-out`. A Tool Set owner's sole Pop-out choice uses its exact package-owned surface, remains classified as Pop-out, and uses `Save Pop-out Settings`; the same Fan checkbox is available for regular and Tool Set Pop-outs. `Save {type} Settings` opens `flowcellbackend/local/Button editor/<Program>/<Panel>/<Main|Pop>` for the selected scope; the legacy standalone Fan path uses `Fan`. Program and Panel names are validated as safe folder components. A one-time local migration moves validated flat saves into this hierarchy, while remembered legacy Pop paths resolve to the migrated file without changing choice identity. Save preserves the exact ordinary `.json` filename chosen by the user and writes strict `flowcell-button-settings/v1` content containing the surface's exact ordered Button membership, complete placement presentation, effective literal skins, shared labels and activation behavior/animations, and applicable Pop/Fan container behavior. Save and Load display only the filename rather than its absolute path. It excludes execution targets, action/source packages, live activation state, and managed desktop window layout. The same action performs a revision-safe scoped canonical commit and is not Save Layout. Every scoped skin, assignment, Button Text, animation, and settings-default write freezes its requested draft/scope and rebuilds it against freshly loaded canonical state for up to three exact revision-conflict retries.
- `Load {type} Settings` is directly below Save and starts in the same selected Program/Panel `Main`, `Pop`, or legacy `Fan` folder. It requires the same settings category and concrete surface subtype, cross-surface reuse must also match Program and Panel, and it fails atomically unless every saved Button still exists in canonical state; a file tied to the same stable surface ID survives Program/Panel renames. It replaces only the selected surface's membership and saved presentation as one undoable draft while retaining action/source identity; tool-set settings may reorder and restyle only the exact current package-owned children. `Save {type} Settings` is still required to commit that draft. `Load {type} Default` and `Update {type} Default` follow Load. The lazily initialized internal default remains scoped to the concrete surface in the legacy flat internal type folder and captures its current committed state the first time; Update replaces that snapshot from the current draft after a revision check.
- Main places `Open Pop` immediately left of `Pop`. Open Pop starts in the selected `<Program>/<Panel>/Pop` folder, selects one Pop-out settings file, and opens its installed regular or Tool Set Buttons through a temporary draft-session document and unique transient Pop unit. It never applies the file to an Editor/canonical surface or saves or publishes Button state; its managed window remains eligible for Save Layout using the selected file identity and bounds. Only `{ path, choiceId }` is remembered locally under the stable panel-owner Button ID. `Pop` reloads that panel's last-used file independently of Main selection; without a remembered choice it creates or reuses a canonical starter Pop containing the panel's installed single-script Buttons and opens it.
- `Animation` opens a dedicated page with its own top-right X. Preserve its complete contract: `No animation` plus every registered preset, Apply-to-clear or Apply-to-assign, position-and-size setup, saved physical bounds, explicit setup close, and runtime playback through the retained Edit/Run workspace switch. Animation Apply and bounds saves remain independently scoped; a full Button Settings file also carries the current assignment.
- Each real program panel owns one source-free `panel-owner` Button on the program's main panel-rail surface. The actual main rail renders that Button, and saved fans reuse it with exact Fan placements; never fabricate an empty fan setup for editor navigation.
- The functional host owns execution, pointer/keyboard routing, hit testing, text fit, drag/resize, collision prevention, native windows, and persistence participation.
- Host text fit measures only the injected label glyphs against the constrained core. `Shrink` is one unbroken row; only `Stack whole words` and `Shrink and stack` create explicit whole-word line spans. Non-finite painted visual rectangles are discarded and normalized to core-edge fallbacks so overflow reporting remains finite. Never rewrite imported skin source or change `[data-core]` geometry/hit testing to solve these host measurements.
- Button size is a placement-owned host policy. Loading, pasting, or editing a working skin renders and measures its natural core without applying the selected placement box. Selecting Responsive, Proportional, or Stretch changes only the pending policy and never changes dimensions. Responsive constrains the core only after an explicit independent size request, translation-normalizes its authored resting offset, and does not scale the root, so fixed nested artwork may overflow instead of reflowing; it never falls back automatically. Proportional uniformly scales from each measured natural core ratio and aspect-locks explicit resizing from that ratio even when the old placement is distorted; a ratio-locked skin is proportional-only. Stretch explicitly permits independent X/Y root scaling. `Assign Size`, `Assign Size to Panel`, and releasing the blue canvas resize handle are the geometry commit boundaries; an ordinary move changes position only. Render measurements may initialize a fresh placement and cache geometry, but never rewrite an existing placement; legacy `allowLabelResize` remains file-compatible without authorizing implicit growth. Those actions never enable the separate legacy uniform-size format or rewrite skin source. The left rail's Button Sizing field is a separate host-layout setting: one unrestricted nonnegative millimeter decimal for horizontal and vertical automatic spacing, exactly zero by default. It changes no geometry until Reorder, Snap, Same size, panel sizing, or automatic Button placement runs, and its CSS-pixel conversion is independent of the movement grid. Editor preview viewports scroll-contain authored overflow without changing runtime Button overflow.
- A skin owns render-only markup, SVG, declarations, typography, effects, states, transitions, and keyframes.
- A skin has exactly one measurable `[data-core]`, zero or one `{{label}}` token, and optionally one inner `data-hit-shape`. The core rectangle supplies placement/accessibility geometry; the live bounds of the core or inner hit shape are only broad phase. Exact pointer input follows that target's live border/clip/SVG geometry, including painted descendants of an SVG hit-shape group. Textless skins receive no host overlay, label, or fallback chrome.
- An outer `<svg data-core>` requires one painted descendant marked `data-hit-shape`; never use the empty viewport as the input shape.
- When `data-hit-shape` is present, keep `{{label}}` inside it so editable label input remains within the same exact shape.
- Transparent rounded corners, clipped-out regions, unused core-wrapper space, and decorative overflow are pointer-inert. CSS masks, opacity, alpha gradients, shadows, and glow do not implicitly redefine the semantic shape.
- Pointer ownership is host-reserved: state sections cannot declare `pointer-events`, and inline markup may use only `pointer-events:none` on decorative layers.
- Do not add filename classifiers, program-name switches, one-off Button runtimes, or alternate Button state. Installed Pages and their capability services must be selected by validated installed manifest data.
- Do not special-case program scripts in the main page. Program-specific meaning belongs in manifests, source packages, or the relevant runner/bridge.
- Deleting a Button must atomically remove its state graph, active record, owned Local Scripts package, owned bridge artifacts, and owned bindings. All filesystem deletion goes through the Recycle Bin.
- Main's Program context-menu rename changes only that canonical Program Button's visible label. It must not rename the real Program folder, manifest, registration, source identities, Panels, bindings, windows, or runner data. Panel folder rename retains the native/canonical migration transaction and stable presentation IDs.

### Workflow

1. Read `PROGRAM_SUMMARY.txt`, `docs/buttons.md`, and the relevant program manifest.
2. Inspect narrow references with `rg` before opening broad files.
3. Preserve unrelated working-tree changes.
4. Update `PROGRAM_SUMMARY.txt` with behavior or ownership changes.
5. Validate in proportion to the changed runtime surface.

### Validation

- Button/frontend: `npx tsc --noEmit`, `npm run test:button`.
- Rust: `cargo check` from `FlowCellFrontend/src-tauri`.
- Full release: `npm run tauri build` from `FlowCellFrontend`.
- PowerShell: parse every changed `.ps1` with the PowerShell AST parser.
- AutoHotkey: validate `flowcellbackend/FlowCellBackend.ahk` with the bundled AutoHotkey v2 runtime.
- Runtime: update the frontend build stamp, restart through `Start-FlowCellFrontend.ps1 -ForceRestart`, then inspect fresh launcher/backend logs.
- Blender package/bridge changes: reload the FlowCell add-on or restart Blender as documented by `flowcell.program.json`.

## layout

**Use when:** diagnosing or changing save/load, native bounds, managed Button windows, DPI placement, transparency, topmost, or fan/popout restoration.

### Current managed windows

- `button-editor`: one stable editor window.
- `button-popout`: regular and tool-set popout units. A tool-set owner reuses one stable window for collapsed and expanded states.
- `button-fan`: one regular fan window per stable panel-owner Button.
- `button-program-group`: a layout saved as "One window per program per monitor" restores one transparent canvas per program per monitor (`button-program-group-<token>`) that draws that program's grouped Pops and Fans. A grouped unit has no window of its own: every open/close/toggle call for it (hotkeys, owner Buttons, Main page) shows or hides it inside its open group through the entry's `hidden` flag and a context update, and closes any individual copy. Main settings-backed Pops (Files, Collections, Layers) group too: their entry carries `settingsBacked` (draft session, panel owner, settings path, choice), the group draws them from Main's `main-open-pop:<panelOwner>:<choice>` draft session (`useGroupedDraftDocuments`, merged like a draft window), and only an open with that same session routes into the group. Editor/quick-Fan draft previews always stay individual. Known gap: the group has no Escape close or hover close control for regular (non-collapsible) Pops.

Core utility windows such as Binds, Macro Lab, Window Grid, and Motion Settings remain managed core windows. Setup Organization is an ordinary Windows-owned installed page whose complete profile/tree/organization engine ships in its Button-owned package; other program tool pages likewise open through installed owner Buttons and reusable manifest-selected renderers.

### Layout contracts

- Placement geometry uses canonical surface design units.
- Saved Button Editor bounds and Pop/Fan semantic content frames use physical desktop pixels; the oversized Pop/Fan host canvas is runtime-only.
- Restore physical semantic bounds verbatim. Pop/Fan must derive local CSS coordinates from the fixed canvas origin and effective WebView pixel ratio rather than reading the host HWND as saved content geometry.
- Stable native labels derive from stable IDs, never editable labels.
- A panel Fan and the Main-page panel rail share one stable `panel-owner` Button identity, but each occurrence is resolved through its own placement ID and may have its own geometry and skin override.
- Exact saved geometry wins; do not rerun starter layout during restoration.
- Reorder and `Snap to top left corner` are explicit undoable Editor actions that rewrite exact placement geometry and z-order. Rows are first-class during these actions: Snap left-packs each exact existing row and stacks the same rows upward without changing membership; Reorder exposes every slot in every row plus explicit new-row boundaries and never rebalances untouched Buttons between rows. Save Settings writes and commits that arrangement; restore continues to use it without reflowing, and Save Layout remains a separate application-wide operation.
- Stored Pop/Fan `windowFitMode` values remain runtime-owned semantic frame choices for the saved surface, the union of Button interaction-shape bounds, or current Button visuals. The streamlined Editor does not expose separate fit or native-preview actions; Button Settings capture and restore the selected surface's existing value.
- Native Pop/Fan windows are fixed, non-resizable transparent canvases covering the active monitor work area and any outlying semantic content. Set cursor-ignore before show. Hover and click-through are decided natively (`src-tauri/src/commands/native_hover.rs`): each page publishes its exact hit shapes (`useNativeButtonHitboxes.ts` + `nativeHoverShapes.ts`: every Button core or its `data-hit-shape`, tool field, Pop resize handle and close X, as rects with CSS corner radii or polygons with holes and fill rule, in CSS px with `devicePixelRatio`) whenever its layout, skin geometry or running finite animation changes, never per cursor move. A `WH_MOUSE_LL` hook queues every move and press; the native input worker sweeps the whole path (so fast swipes still enter and leave), converts it into each window's client pixels at that window's current DPI, lets only the highest overlapping Button window own a point, toggles `WS_EX_TRANSPARENT` directly, and emits ordered enter/leave transitions (`flowcell-native-button-hover`) that the page replays on the core; ButtonHost then ignores the browser's own trusted enter/leave. A press that starts on a shape keeps that window taking input until every mouse button is released. Each visible window keeps input entitlement even when its owning program is closed or inactive; taskbar previews (scope inactive), disabled/dragging/resizing pages, hidden windows and page cleanup return it to click-through. Owning-program scope controls `TOPMOST`, not whether visible controls can receive clicks. While `data-button-window-geometry-transition` is set the page publishes `suspended` (Rust freezes that window's hover and input) for at most 3 s. Never reintroduce page-side cursor polling, per-poll `outerPosition()`, or `elementFromPoint` hit testing for these windows.
- Render the visible frame absolutely inside that canvas. Fit changes, hover overflow, Fan expansion, and tool-set collapse/expansion change only semantic frame/envelope state. Pop resize handles track the visible Button/tool-field envelope, including when controls are inset inside a larger surface, while the aspect-locked resize path continues to resize and persist the complete semantic surface and keeps the opposite visible grip fixed across mixed-DPI canvas changes. Grow or rehome the native canvas only when content escapes it, and use a capacity margin while dragging/resizing so monitor-edge motion stays visible. New unsized Pops start at one design pixel per WebView CSS pixel; restored physical bounds use the destination WebView's effective pixel ratio. A user-triggered open preserves saved semantic bounds that intersect any connected work area, but rehomes a completely disconnected frame into the opening FlowCell window's monitor; `reveal: false` layout restore remains coordinate-verbatim. Preserve one invariant physical surface origin, normalize ancestor content scale to design units, and retain skin-root/animated overflow scale. Persist Pop/Fan semantic physical bounds and layout snapshots, never the monitor-sized host or transient envelope.
- The live layout-window registry keeps one localStorage key per window (`flowcell.button-layout-window.v3:<label>`, `flowcell.button-program-group-window.v2:<label>`). Every FlowCell WebView shares localStorage and rewrites its own record while a layout restores; the old single shared map lost records to concurrent read-modify-write, so Save skipped windows and Load left unregistered windows open as duplicates. Never return to one shared map.
- A grouped canvas is the monitor work area plus every entry's resting and expanded frame, anchored to the first saved entry's monitor so an overhanging entry never moves it to another DPI. Grouped entries get the same program theme screen geometry (whole-pixel frames like `resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin`; the window publishes its entries as one merged range), Fan open/close motion (stable completion callbacks), expand-order stacking and `setButtonFanExpanded` raises (allowed for `button-program-group-` labels) as individual windows. Load closes any individual copy of a grouped unit; Save skips hidden entries and defaults the arrangement to grouped while grouped windows are open.
- Layout snapshots are strict current version 11 `FlowCellWindowLayout` documents (Pop/Fan entries carry `WindowMode` `individual` or `program-monitor`) and persist only the managed secondary-window kinds `button-editor`, `button-popout`, `button-fan`, and `installed-page`; version 9 remains readable for its established records. Main-window/navigation/Button placement state, transient previews, incomplete, duplicate, or cross-kind identities, minimized-sentinel bounds, unknown fields, and other versions or window kinds are rejected. Pop/Fan save semantic physical bounds, while Editor/Page save their current or last usable native physical bounds. A Main settings-backed Pop also stores its settings file, choice, and panel owner so Load can validate and rebuild that noncanonical draft before it closes the current managed set.
- Only stable placement-owned authored interaction shapes are native Button hit-test regions. The measured `[data-core]` still owns placement/window framing; Pop/Fan pages publish the core or inner hit shape and Rust tests its rounded or clipped geometry, rejecting gaps and transparent regions.
- Program-scoped topmost is an exact native process rule: only the owning manifest's actual foreground executable may select `TOPMOST`. Transparent Pop/Fan controls remain geometry-selectively interactive in the normal band when the owner is closed or inactive; this input entitlement does not authorize topmost promotion or native owner binding. An installed Page may explicitly opt out of this scoped worker with manifest `window.alwaysOnTop: true`; absent that flag, it remains program-scoped. Taskbar previews still suppress input and demote scoped windows behind the actual foreground HWND, not merely call `HWND_NOTOPMOST`.

### Primary files

- `FlowCellFrontend/src/button/windows/buttonWindows.ts`
- `FlowCellFrontend/src/button/windows/useFixedButtonCanvas.ts`
- `FlowCellFrontend/src/button/windows/useNativeButtonHitboxes.ts`
- `FlowCellFrontend/src/button/windows/nativeHoverShapes.ts`
- `FlowCellFrontend/src-tauri/src/commands/native_hover.rs`
- `FlowCellFrontend/src/button/popout/ButtonPopoutWindowPage.tsx`
- `FlowCellFrontend/src/button/fan/ButtonFanWindowPage.tsx`
- `FlowCellFrontend/src/lib/layoutSnapshots.ts`
- `FlowCellFrontend/src/pages/main/MainPage.tsx`
- `FlowCellFrontend/src-tauri/src/main.rs`

## toolsets

**Use when:** importing, creating, executing, or laying out one tool-set owner and its child buttons.

### Package contract

A catalog package is a folder containing `flowcell.toolset.json`, its declared source file, and optional assets. The manifest declares:

- stable package ID and version
- program, label, tooltip, and source
- child `slot`, label, tooltip, and optional payload
- optional bridge data, fields, layout, events, and a strict package-owned read-only `stateQuery`
- generic runner metadata where required

Core treats each child slot as command identity and merges payload in this order:

1. manifest/record bridge data
2. child payload
3. runtime field payload

Runtime values win. Core does not interpret Blender axes, angles, solvers, colors, or other program data.

### Runtime contract

- The owner has role `tool-set-owner` and no execution target.
- Each child has role `tool-set-child`, its own label, skin, text policy, placement, and `tool-set-action` target.
- Tool-set children render only on their tool-set popout surface. In the Button Editor they remain directly selectable on that surface but never appear as separate Button-selector entries; navigation stays on their owner.
- The shared Button popout renderer is the only tool-set visual renderer.
- Tool Set `layout` accepts only the shared popout's declared grid, placement, field, behavior, and append-only update data. Unknown keys, including `layout.presentation`, fail closed; page presentation belongs in a validated `flowcell.script.json` Page package instead.
- In Run mode, Tool Set children with `fieldPatch` and/or `toggleFields` derive their authored pressed visual from live field values: all patched values must match and all toggled fields must be true. Different fixed values for one field create ordinary radio choices. For an optional radio where every choice may be released, give each choice a Boolean toggle and patch its peers to `false`; do not add a program-specific selection store or renderer.
- Live Tool Set field values are host-owned session state keyed by the exact unit and field schema. Preserve them across cloned-but-equivalent canonical documents; reset them only when that unit or schema actually changes.
- Tool Set children inherit the shared Button presentation latch. An authoritative response updates the latest desired persistent state, but cannot replace a requested Pressed, Play, or Release presentation until asynchronous native preparation commits it and its finite Web Animations reach their completion signal. Pointer truth and dispatch stay immediate.
- A Tool Set may declare `stateQuery` only against one of its own child slots, with exactly `{ "action": "status", "command": "status" }`, but normal opening/expansion does not execute it. An expanded surface resets placement cycles with `resultMatches` to State 1, then successful child responses set exact placement indices. Query execution stays package-owned, response matching stays placement-owned, and skins own neither.
- A child with `inlineEditField` edits one hidden number/text field inside that real Button's existing HTML `{{label}}` node. Primary pointer-down anywhere in its `[data-core]` explicitly focuses the native popout, then focuses/selects that editor, not just clicks directly on the label glyphs. Keep it `execute: false` with no field service; its placement, literal skin, `[data-core]` hitbox, movement, resizing, and authored states remain canonical. Use `activationPatch` on mode Buttons when activation should reset the editable value without making that default part of selected-state matching.
- A child with `selectField` is one canonical skinned selector for one hidden `select` field. Its visible label is only the current option; hover opens a compact transient same-skin option fanout, owner click pins/toggles it, Enter/Space opens or selects, Arrow keys and Home/End move, and Escape closes. Keep it `execute: false`, give the field no service, and do not combine it with `inlineEditField`. Require a nonempty selector ID, at least one option, nonempty stable option IDs/labels, unique IDs and primitive values, and exactly one default match; malformed declarations fail closed. Options remain package-owned data and never become canonical child records, placements, bindings, or separately skinnable Buttons. Dynamic selector and inline-editor text requires an HTML `{{label}}` node in the assigned skin.
- A visible `range` field is a native slider (required `minimum`/`maximum`, optional `step` and `{value}` `format`). `linkToggleField` names a toggle field that, while on, moves every range field sharing it by the same clamped amount. `serviceTrigger: "input"` also calls the service while dragging: one call in flight per field, drag steps coalesce, the release follows as `change`, the payload carries `fieldEvent: { fieldId, trigger }`, and program patches for the dragged link group apply only to the release response. A `tool-set-action` serviceTarget with only `command` (plus optional `payload`) targets its own tool set; install/update fill the routing from the owner's children. Fusion Scale uses three linked percentage sliders this way.
- Blender Rotate uses one such number-only child: Transform resets it to 15 degrees, Distribute resets it to 3 total positions, and its presets plus Positive/Negative map that shared value to the existing Blender action payload instead of showing separate Angle and Copies fields.
- Blender Tri Poly uses two number-only children without changing its immediate-action model: `50` edits the hidden apex-angle field consumed by `Angle`, and `15` edits the hidden side-count field consumed by `Create`. Keep those state-only inputs adjacent to their action Buttons; do not collapse the one-click triangle commands into a selector.
- One stable native window per owner toggles between the exact owner footprint and exact saved expanded bounds. The Button Editor's one Pop-out choice and Fan checkbox edit that same surface: Fan mode reveals and focuses the exact freely positioned owner anchor with every child, while Pop mode hides the retained owner and shows every child.
- Regular popouts and regular fan windows never contain tool-set children.
- A fan setup stores tool-set owners as separate collapsed windows at exact physical anchors.

### Primary files

- `Programs/<Program>/flowcell.program.json`
- `Programs/<Program>/<Program> Git Scripts/Toolsets/<Package>/flowcell.toolset.json`
- `FlowCellFrontend/src-tauri/src/program_sources/install.rs`
- `FlowCellFrontend/src-tauri/src/program_sources/execute.rs`
- `FlowCellFrontend/src/button/runtime/ButtonRuntimeAdapter.ts`
- `FlowCellFrontend/src/button/popout/`
- `FlowCellFrontend/src/button/editor/`

## blender-theme

**Use when:** changing the Blender Theme tool-set source, payload fields, or Blender-side theme application.

- The catalog package is `Programs/Blender/Blender Git Scripts/Toolsets/theme/`.
- Import creates a Button-owned package under `Blender Local Scripts/<ownerButtonId>/`; later catalog edits do not silently change that installed Button.
- Theme is an installed `flowcell.script.json` Page package. Its controls, state format, assets, and Core-capability requests remain package-owned and open through the generic installed-Page host; there is no Tool Set `layout.presentation` or `ThemeWorkbench` renderer contract.
- Blender-side meaning remains in the installed Python source and Blender bridge.
- Validate Python syntax and manifest JSON, then reload the live FlowCell Blender add-on after deployment changes.

## react-tauri-button-skin-contract

**Use when:** implementing or debugging a Button skin, measured geometry, label fit, fan/popout hit testing, or transparent native regions.

### Pipeline

1. The host provides the current label and state.
2. `ButtonSkinRenderer` compiles and mounts the authored skin in its isolated render root.
3. The skin must contain exactly one measurable `[data-core]`, may contain one `{{label}}` token at the intended text location, and may contain one inner `data-hit-shape` when the core is a larger layout wrapper.
4. The host measures that exact core after optional label insertion and text-fit resolution.
5. The core supplies measured/accessibility geometry and owns activation, context, double-click, hover, press, and keyboard listeners. Its live rectangle is broad phase only; exact pointer input uses the authored border/clip/SVG geometry or optional inner hit shape. The placement host is pointer-inert.
6. Native transparent windows discover each core through its placement host and publish the live geometry of the core or its inner hit shape (border radius, computed `clip-path` inset/circle/ellipse/polygon/path, or SVG outlines with holes and fill rule) to native hover, which tests every cursor move against it; non-Button controls publish their own DOM geometry.

The host never imposes another shape over the skin. Rounded transparent corners and clipped-out regions are inactive; shadows, glows, wrappers, and decorative SVG may overflow but never become clickable. Arbitrary CSS mask/alpha sampling is unsupported, so complex skins must author a matching border/clip/SVG shape or one stable `data-hit-shape`.
For an unchanged compiled skin, `ButtonSkinRenderer` probes each applied visual through Web Animations. Pressed, Play, and Release are commit barriers: once requested, their exact authored presentation must commit through asynchronous native Pop/Fan preparation before pointer-up or an action result may replace it. Later interaction, label, highlight, and activation-result requests collapse to one latest desired presentation. Any finite CSS animation or transition then latches that complete presentation until every finite Web Animation reaches its `Animation.finished` completion signal; after a final-frame confirmation, the renderer applies the newest desired persistent/result appearance. Never use interval polling for this boundary. Infinite-only motion never blocks, a compiled skin identity change resets the latch, raw pointer state and backend dispatch remain immediate, and another activation does not restart or queue an active Play visual. The deployed reference is [buttonVisualLatch.ts](../FlowCellFrontend/src/button/runtime/buttonVisualLatch.ts), [ButtonSkinRenderer.tsx](../FlowCellFrontend/src/button/skins/ButtonSkinRenderer.tsx), and its [Button regression coverage](../FlowCellFrontend/tests/buttonSystem.test.mjs).
Main-page script, macro, and Tool Set owner hosts separate gestures: an ordinary click toggles the exact multi-selection, dispatches no authored runtime event or activation effect, and latches the selected Button into the skin's authored pressed state until deselection; a double-click dispatches that Button's primary action directly on Main. `Fan (N)` may use the current selection. Main `Open Pop` opens one chosen Pop-out file transiently. `Pop` reopens that panel's last-used file or creates/reuses the canonical starter Pop when none is remembered; neither control depends on Main selection. Their mounted runtime hosts retain ordinary single-click execution.

## skin-author

**Use when:** authoring, converting, or debugging a skin pasted into FlowCell Buttons Editor.

### FlowCell Button Editor Skin Author

The Skin Editor toolbar is ordered `Assign Skin`, `Assign Skin to Selection`,
`Assign Skin to Panel`, `Load skin`, `Save skin`, `Save as new skin`, `Update skin
file`, and `Open skins folder`. Source and paste edits remain in an isolated
working copy. Selecting a Button copies its private effective appearance into the
editor without associating it with a file. Load opens the native picker directly
and shows only actual `.flowcell-button-skin.txt` files; it never assigns. Assign Skin writes the
focused placement override plus the pending sizing policy while preserving x,
y, width, height, and text settings. It forks edited shared source, including the
document-wide default skin, before assignment. Assign Skin to Selection applies that
same isolated working skin only to the currently selected placements on the focused
surface. Assign Skin to
Panel is the explicit surface-wide action and applies only to every Button on the
focused placement's current Main, regular Pop, Fan, or tool-set Pop surface.
Occurrences of those Buttons on other surfaces remain unchanged.
Recognized paste source updates an always-visible working preview through both
native paste and normal WebView input paths, distributes into the canonical
section editors, and clears the transient paste field; unparseable input remains for
correction. Load, Save skin, and Save as new skin use
`flowcellbackend/local/Button editor/Skins` as their picker default. Both save
actions immediately open a native filename prompt and write canonical paste-ready
`.flowcell-button-skin.txt` source without creating an unassigned runtime-library
entry or changing a Button. Save skin retains the working identity; Save as new
skin creates a fresh working identity. Update skin file is the explicit no-prompt
overwrite for a file loaded or saved during the current editor session. Open skins
folder reveals the reusable-file folder for cleanup. Absolute paths never enter
canonical Button state. There are no Apply Named Sections or Replace
Entire Skin buttons. Static explanations belong in concise hover tooltips instead
of permanent paragraphs. Selecting a placement or loading, pasting, or editing
working source starts the pending policy at Responsive and first renders its
natural core. The Button Size section keeps width, height, and Responsive,
Proportional, or Stretch behavior in a working preview; choosing a behavior
changes no geometry. Assign Size applies that
preview only to the focused placement. The blue canvas resize handle previews the
selected working behavior, using the measured skin ratio for Proportional even
when the old box is distorted, then atomically assigns that behavior with the committed
rectangle; ordinary canvas moves remain position-only. Assign Size to Panel applies
the target once to every Button on the edited placement's current surface, preserving each natural aspect in
Proportional mode, and does not write the legacy linked-size format. The Button
States & Behavior section contains one placement-owned cycle model. `Number of
states` is 2 through 64, and a count of two is simply the On/Off toggle. State 1
is Initial. Every generated state row owns one `Advance on` dropdown with only
Press, Hover, and Release; below those rows, one State dropdown and one
skin-dependent Visual state dropdown select the persistent authored appearance.
The actual renderer preview updates immediately. The final state wraps to State 1,
one press/release gesture advances at most once, cancellation is not Release, and
Hover advances once per real entry. The current index is runtime-only, keyed by
placement ID, and resets when FlowCell restarts. Button Text uses those exact states
and the configured visual remains authoritative even when that host is selected.
Button Text edits one placement-owned label per state, with no interaction-condition label
matrix, and exposes the shared Button Tooltip beside the active label field. The tooltip
uses a wrapping multiline editor that grows to show every selectable character without
internal clipping or scrolling. Fit mode, horizontal `Use skin`, `Left`,
`Center`, or `Right` alignment, starting text size, minimum shrink size, and manual
pixel X/Y movement are independent focused-placement settings. They update the Button
Text preview immediately. The Glow Light section is the same kind of placement-owned
setting: its checkbox and `On hover`, `When active`, or `Always` choice write the optional
`placement.textGlow`, never skin source. Glow Light is a trail and nothing else: there is no
halo, and it uses the exact painted color of the text or symbol, with no lightening for dark
colors. The light covers the object and everything above it, in a host layer outside the
skin's clip so it can rise above the Button, and above the object's outer top contour its
strength is measured along its own height, so the fade follows that outline: an arrow fades on
an angle and a skull on a curve, never along a level line. The section's curve editor is a port
of the Theme Editor's (X runs from the object's top edge to the trail's end, Y is strength,
default full to nothing) and writes the optional `placement.textGlowCurve`; the light over the
object holds the Start strength, and a curve at zero removes the layer. Keep the SVG filter a
plain chain, because a result used twice per stage doubles paint cost and froze 175% displays.
`When active` also covers pressed, held, and play. The fade runs on the skin host, never in the
skin subtree the visual latch inspects, and an unlit glow adds no measured overflow. The Button
Text preview always shows an enabled glow lit and renders with the placement's resolved theme override, so it matches the real Button's colors. See [buttonTextGlow.ts](../FlowCellFrontend/src/button/skins/buttonTextGlow.ts). Host-owned X/Y movement uses flow-preserving relative
positioning for static HTML labels, composes with the authored positioning model for
already-positioned HTML labels, and converts screen-pixel vectors for SVG label lines, so it remains
effective if authored states switch the core among inline, block, flex, or grid layout.
The host refreshes that composition during visual transitions. It never rewrites the
skin's source, authored transforms, `[data-core]`, or hit testing. Its single bottom `Apply All` commits every pending Button Text draft across the editor: shared Button tooltips, labels, and each placement's text settings, never cycle IDs, triggers, visuals, skin source,
Button Size, or placement geometry. Save Settings retains the complete placement-owned
cycle and text policy. When cycle IDs are pending, Button Text requires Save Settings
before its text-only Apply All can persist the corresponding labels. With a configured
cycle Apply All preserves the shared base Button label while saving its shared tooltip; without one it keeps legacy
activation-state labels coherent with the edited base label. Alignment
overrides the rendered text only for that placement and never rewrites skin source;
`Use skin` removes the override and restores the authored alignment.
The raw Base, Hover, Play, Pressed, Held, Release, Disabled, and Error source
sections remain directly editable; the visual dropdown selects Base plus nonempty
states authored by the working skin and never replaces their code editors. A saved
now-unavailable visual remains explicit until changed rather than silently becoming
Base. Because edited shared skin source can affect every
inheriting placement and tool-set child, default to a forked focused-placement
override and expose the blast radius before any explicit panel-wide or global change.
Use Save Settings to persist cycle state. `Save skin` persists the portable visual
source and its reserved skin-owned hover-highlight Base setting to the named file
only; it creates no runtime-library entry and is never a substitute for
placement-cycle persistence.

Directly below Button Text, Button Color begins with a required semantic `Color
Profile Preview` for every newly authored, converted, or complete-replacement skin.
Each genuinely independent material gets one lowercase role and one authoritative
Base seed named `--flowcell-button-color-<role>`. Related face, bevel, edge, and
state colors use stable `--flowcell-button-shade-<role>-<name>` variables generated
from that seed. Every shade declaration references the seed through a deterministic
perceptual formula such as `color-mix(in oklch,...)`, with literal fallbacks; a
standalone literal shade is not a profile member because it would not follow the
picker. The preview lists every role, selected seed, and shade it drives.
A labeled skin always exposes independent Text through
`--flowcell-button-color-text`, which the authored label color/fill or Text shade
formula consumes; a textless skin reports `Text: none`.

Color grouping follows declaration and custom-property use, not equality of RGBA
tokens. Colors used only by box/text/drop shadows, SVG shadow/filter/flood effects,
or traced glow variables are listed under `Effects excluded`, preserved literally,
and receive no picker. Exclusion is occurrence-specific, so a black Text occurrence
can remain editable while a same-valued shadow stays excluded. If any occurrence
could reasonably belong to Surface, Accent/Text, or Effect, the preview lists its
section/property under `Needs confirmation` and Skin Author stops before returning
the final skin. The preview is outside the separately fenced canonical paste block;
only the `=== ... ===` source enters the Button Editor. Profile edits update the
isolated raw editors and live preview without changing non-color source, Button Size,
`[data-core]` geometry, hit testing, or Assign/Save scope. Each editable material
root and the independent Text root use the Blender Theme native swatch plus editable
hex field and Pick action; Pick uses `EyeDropper` when available and otherwise opens
the native picker. Material roots preserve authored alpha, while Text commits an
opaque color so transparent clipping techniques cannot make the selector ineffective.
The `Highlight on hover` checkbox follows those rows and writes the explicit Base
declaration `--flowcell-button-highlight-on-hover: 1|0`. It is part of the working
skin and therefore travels through Assign Skin, Assign Skin to Selection, Assign Skin to Panel, Save skin,
and Save as new skin. The host interprets it as the host-owned brightness-and-glow
highlight without changing `[data-core]` measurement or hit testing. Older placement
values are only a fallback for skins that do not declare the setting. An explicit
Universal Theme Editor enablement override takes precedence. The sibling `Highlight when
active` checkbox writes `--flowcell-button-highlight-on-active: 1|0` the same way
and applies the stronger active form to the latched selected state — a Tool Set child matching
its authored field choice, or a selected Main Page Button — rather than to hover.
It has no placement fallback, hover stacks on top of it, and edit-mode selection
never triggers it. Theme overrides may add independent hover and active highlight
colors as host drop-shadows without changing skin source.

Universal Theme Editor changes are placement-owned bulk appearance overrides. FlowCell
Main scope is its fixed rails/owners plus every program-panel Button surface rendered
in Main, excluding Pop/Fan surfaces. Program scope is every occurrence in All Panels
and Pop-outs or one selected panel, including Main panel owners, regular Pop-outs,
Fans, and Tool Set Pop-outs. A program's Pop-outs Only area spans every panel in that
program and includes regular and Tool Set Pop-outs only; it excludes Main panel owners,
panel surfaces, legacy standalone Fans, and other programs. Semantic color operations
use the fixed universal Surface and Text channels and must cover every matched
occurrence in the complete scope. Profiled and recognized
legacy variables take the exact host override; an unprofiled Surface uses a transient
render-only paint map that preserves geometry, relative shading, source alpha, shadows,
and animation, while unprofiled Text colors only the injected label. Selected alpha
multiplies fallback paint opacity, and no fallback changes saved skin source or assignment.
Surface is the initial channel. Separate Highlight and Glow sections expose four
percentage sliders: brightness `On hover`, brightness `When active`, glow `On hover`,
and glow `When active`. Each shows its current number, immediately previews across every
Button in the exact scope, and defaults to 75%. Highlight spans 0-1000%, with 100% as the
full-strength reference and 1000% applying ten times that lift; Glow remains 0-100%.
These host-owned controls change neither
hover/active enablement nor highlight color and leave saved skin source untouched. Their
optional placement values persist through Apply, Save Theme, and Open Theme; older state
and theme files use the 75% defaults, and the original combined amount remains a
compatibility fallback. The Theme Editor exposes no Hover/Active enablement or
highlight-color controls; existing theme files containing those fields remain readable
and applicable for compatibility. Saved-skin selection
enumerates saved `.flowcell-button-skin.txt` files only. The assignment checkbox means:
reassign every Button in the exact current scope to the selected saved skin, regardless
of its current skin; unchecked means reassign only the selected occurrence. FlowCell
Main covers every Main-page Button, while program All Panels or panel selection covers
every Button in that program scope. Pop-outs Only covers every regular and Tool Set
Pop-out in the selected program across all its panels. It never edits the saved skin
source, actions, text, geometry, activation behavior, out-of-scope Buttons, or
managed-window layout.
Assignment first clears stale placement-owned Surface, Text, hover-color, and
active-color overrides so the saved skin renders with its authored colors. Existing
Highlight/Glow amounts and hover/active On/Off truth are preserved.
Version 2 `.flowtheme.json` stores the explicit placement overrides, independent
default-highlight reset intent, and requested skin assignments, and version 1 themes
normalize during load.

The source of truth for section names, order, and serialization is [buttonSkinFormat.ts](../FlowCellFrontend/src/button/skins/buttonSkinFormat.ts); actual header parsing and partial-update behavior are owned by [skinPasteParser.ts](../FlowCellFrontend/src/button/skins/skinPasteParser.ts). Produce canonical lowercase headers only:

```text
=== structure ===
<render-only HTML with exactly one data-core and zero or one {{label}} token>
=== keyframes ===
<@keyframes blocks only>
=== base ===
<CSS declarations>
=== hover ===
<CSS declarations>
=== play ===
<CSS declarations>
=== pressed ===
<CSS declarations>
=== held ===
<CSS declarations>
=== release ===
<CSS declarations>
=== disabled ===
<CSS declarations>
=== error ===
<CSS declarations>
```

`structure` is required for a complete replacement. A named-section update may contain any subset. An explicitly present empty optional section clears only that section; omitted sections remain unchanged. Header lines tolerate surrounding whitespace and letter case, and blank lines before the first header are ignored; canonical lowercase remains the authored form.

New skins, conversions, and complete replacements must include every canonical header, including empty optional sections, so stale keyframes or state declarations cannot survive from the previous skin. Omit headers only for an explicitly requested partial named-section update.

### Structure rules

- Include `{{label}}` once inside `data-core` when visible Button text belongs there; omit it for a textless or animation-only skin.
- A Tool Set child with `inlineEditField` or `selectField` requires that token in HTML. Inline editing rejects an SVG label node, and selector options reuse the same assigned skin instead of owning separate option skins.
- Include exactly one `data-core`. Its measured post-label rectangle owns placement and accessibility geometry but is only the pointer broad phase. Put the intended border radius or `clip-path` on that core. If it is a larger layout wrapper, include at most one descendant `data-hit-shape` on the actual HTML/SVG face.
- Use a neutral render-only `div` or `span` core. Interactive, form, media, and navigation elements such as `button`, `a`, `input`, `select`, `textarea`, `form`, `img`, `video`, and `audio` are forbidden because the host owns Button semantics and behavior.
- A newly authored packed core is the intended resting clickable body footprint; do not invent demo margins or hidden layout gutters. A literal conversion preserves the source interactive control's complete box model, including its own transparent padding when that padding positions a face, base, depth layer, or press travel. Remove only spacing owned by an outer demo/page wrapper.
- Core font metrics must be deterministic across Editor/Main/Pop/Fan hosts. Do not inherit them on `data-core`; a labeled core, or a core with `em` geometry, requires an effective pixel font size and pixel line-height so host typography cannot change its measured aspect.
- For an animation-only skin, keep `data-core` nonzero and measurable. If the core is visually unpainted, mark the actual animated face with `data-hit-shape`; otherwise the unpainted core's authored box remains the semantic pointer shape. FlowCell adds no label or fallback Button face; the saved Button label remains the accessible name.
- Keep decorative wrappers and layers pointer-inert. They may be inside or outside `data-core` when literal source stacking requires it.
- A complete alternate visual for a logical Button state is a Skin Author-produced composite paste block inside the same stable `data-core`. Reveal faces through canonical state declarations and CSS custom properties. Never create another functional Button, another `data-core`, a per-state hit target, or a runtime skin swap for an alternate appearance; the optional single `data-hit-shape` stays stable across states.
- No scripts, event-handler attributes, network access, navigation, backend calls, or state mutation.
- CSS `url()` accepts only fragment references (`url(#id)`) and images embedded as base64 `data:image/png`, `jpeg`, `webp`, or `avif`. Never a file path, web address, or SVG data URL. A rendered skin carries its pictures inside itself, for example as one sprite strip stepped through `background-position`, and the whole skin file stays under 2 MiB. The bundled Main key looks are the one exception: their strips are app files registered as trusted (`trustedKeySprites.ts`) and are never saved into a skin.
- No React skin registry in version one.
- Put `data-anim="token"` on real animated elements; do not add unconditional animation in structure.

When converting React, JSX, or styled-components source, treat the imported visual as literal. Strip imports/components/JavaScript and replace only the control semantics with neutral markup; preserve the source control's display, box model, radii, gradients, shadows, transitions, stacking, and existing state behavior. Replace pseudo-elements with equivalent real decorative children, map only states present in the source, leave absent canonical states empty, and replace the literal caption with `{{label}}` when text must stay editable. A color-only request changes only the named color values. Freeze inherited typography to the source host's resolved pixel font size and line height instead of choosing new metrics.

### State and keyframe rules

- State sections contain declarations only: no selectors, braces, markup, or at-rules.
- Base, Hover, Play, Pressed, Held, Release, Disabled, and Error remain the canonical raw authored visual sections, including an empty or authored Hover section. A placement-cycle state selects its latched resting visual, while real Hover, Pressed, Held, Play, and Release input temporarily renders the matching nonempty authored state before settling back; an empty transient section falls through to the next authored input state or the configured resting visual. This keeps a completed Hover target continuously applied through an interaction whose Pressed, Held, Play, and Release sections are empty, so its entry transition cannot replay. Functional Error and Disabled remain the highest-priority desired visuals without interrupting already-latched finite motion. Once Pressed, Play, or Release is requested, asynchronous native Pop/Fan preparation must commit that authored presentation before pointer-up or an action result may replace it; later requests update only the latest desired appearance. Once applied, finite CSS motion finishes through the Web Animations `Animation.finished` completion signal, followed by final-frame confirmation, before the newest requested persistent/result appearance is applied. Never use interval polling for this boundary. Raw pointer truth and action dispatch remain immediate, infinite-only motion is nonblocking, and another activation does not restart or queue an active Play visual. Its separate Press/Hover/Release trigger decides only when to advance. Skin source never owns the activation index, label sequence, or execution rule.
- A placement-owned visual-state map may key configured cycle-state IDs to route a non-rest input trigger to another authored visual for that logical state. The mapping changes only the temporary presentation; it does not change the stable cycle visual, index, label, advance trigger, or authoritative result matching.
- Cycle count, stable state IDs, advance triggers, labels, and visual selections are placement-owned. The `Highlight on hover` brightness lift is skin-owned through the reserved Base declaration `--flowcell-button-highlight-on-hover: 1|0`; it defaults off for skins without a declaration, while built-in Default Gray defaults on. The built-in saved skin is updated once and later user choices are preserved. It travels with skin assignment/save and changes neither `[data-core]` measurement nor hit testing. The opt-in `Highlight when active` lift is the same kind of skin-owned declaration, `--flowcell-button-highlight-on-active: 1|0`, applied to the latched selected state instead of hover. Editing shared skin source changes no placement cycle.
- The core's inline `style` compiles into a lowest-priority `[data-core]` rule, so ordinary state declarations override inline defaults on that core. Nested visual elements remain literal and must consume state-controlled custom properties initialized explicitly in `base`.
- Use custom properties for decoration shared across the structure.
- `keyframes` contains only `@keyframes` or `@-webkit-keyframes` blocks.
- Trigger animations with `--anim-<token>` in a state section.
- `play` is a finite one-shot activation visual. Another activation while Play is active still executes but does not restart or queue the Play visual; never use an infinite animation there.
- Forbidden source includes scripts, `on*` handlers, `javascript:`, `expression(`, and fixed-position escape surfaces.

Before returning a replacement, run `.claude/skills/skin-author/scripts/validate-skin.mjs` against the exact block. It must contain every canonical header, parse successfully, reject inherited/unstable core font geometry, and return zero semantic diagnostics. For original authoring, verify the intended painted footprint. For a conversion, compare source and result at rest and in every authored state, including core/child boxes, padding, radii, colors, shadows, and transitions except for explicitly requested changes. Also verify the same natural aspect ratio in Editor and a real Pop/Fan; static validation cannot infer paint coverage.

### Scope

The same format applies to single-script Buttons, panel owners, tool-set owners, every tool-set child button, regular-popout members, and fan members. Assigned private appearances persist in `button-state.json`; explicitly saved reusable `.flowcell-button-skin.txt` files live outside canonical state in `flowcellbackend/local/Button editor/Skins`, and a working file path lasts only for the current editor selection/session rather than becoming Button metadata.

## flowcell-theme

**Use when:** the user invokes `$flowcell-theme` or asks to create, sample, or change a FlowCell theme.

- The discoverable project skill is `.agents/skills/flowcell-theme/SKILL.md`. It accepts the user's chosen look, textures, images, colors, or other references; it does not choose a material or reuse a previous sample by default.
- Main texture requests follow the existing `main-texture-sample` workflow. Unless overridden, one texture covers the background, rails, and buttons; samples show the full page in sizes A/B/C with thin white lit button text. Other theme requests follow their relevant workflow without imposing texture requirements.

## main-texture-sample

**Use when:** the user hands over textures for the Main page (Fab / Quixel Megascans links, Poly Haven, ambientCG, BlenderKit or files), asks for a sample or a texture test, or approves a sample and asks for the theme.

- The skill is `.claude/skills/main-texture-sample/`: `SKILL.md` holds the user's rules and the sample steps, `theme.md` the theme checklist, `scripts/` the tools.
- Universal: every piece is fitted to its own reference (texture size, angle under the page light, relief, the scan's own colour); no material's look is a default.
- Full-resolution maps only (8K, or the listing's largest): `build_materials.py` refuses smaller or pre-shrunk maps; fine detail comes from supersampled renders shrunk afterwards.
- A sample is pictures only (a work folder under `flowcellbackend/local/diagnostics/`) and touches no FlowCell source, build, installed app or active theme.
- After approval, the theme step renders every key and rail with the sample's settings and packages them with the sample's grade. The new theme is registered beside Nordic Moss in every place it is registered, then saved as a bundled Main theme and rebuilt into the development FlowCell.
