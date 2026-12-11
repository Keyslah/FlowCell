---
name: main-texture-sample
description: Make FlowCell Main page samples from ANY textures the user hands over (Fab / Quixel Megascans links, Poly Haven, ambientCG, BlenderKit, texture files), and after the user approves a sample, build it into a FlowCell Main theme and save it in the development FlowCell. Downloads the full-resolution (8K) sets, renders the buttons, rails and page background in background Blender from the real Main page geometry, fits every piece to its own reference (size, angle, relief, colour), composes the sample picture with live labels, checks it against the references and shows it big. Use whenever the user gives textures for the Main page, asks for a sample or a texture test, or says "make it" / "make the theme" about an approved sample.
---

# main-texture-sample

A sample is one picture of the Main page (700 x 330 CSS px at 2x): the page base, the Buttons rail and twelve Buttons with live labels, each rendered in its own texture. It must look like the textures' originals (the Fab preview spheres or the user's photos), and it is exactly what the theme will look like, because the theme step reuses the sample's settings, renders and grade.

**Always in several sizes.** The user: "the skill should include different sizes in the sample". Every sample is rendered as size sets: **A** = the sphere's size (texture 0.74, one scan across the ball), **B** = half (0.37) and **C** = quarter (0.18, Nordic Moss's buttons). They are shown stacked, plus each piece at every size next to its sphere. The user picks per piece ("buttons C, rails A, background B"), and `compose.py --pick` builds that mix from the existing renders with no new render. The pick is the approved sample the theme is made from.

**Universal.** The user's words: "this has to be a universal skill ... any skin i might use". Nothing in this skill is tuned to one material. Every piece starts from the neutral look (the scan as authored, white studio) and is fitted to its own reference: texture size, texture angle, relief and colour. Never carry one texture's settings into another. The moss look (bumps x3, AO^4, cavity, saturation 0.935) carved Desert Sand's ripples and greyed its colour (2026-11-30).

Scripts live in `.claude/skills/main-texture-sample/scripts/` (`$S` below). Run Python with `python -I` (it reads downloaded files). Every job has its own work folder `flowcellbackend/local/diagnostics/<slug>-<yyyymmdd>/` (gitignored) holding `job.json`, `reference/`, `specs/`, `render/`, `sample/` and, after approval, `package/` and `finished-assets/`.

## The rules (each one cost the user a round of rework; never break them)

1. **Full resolution only. "No 1k bullshit."** Download the 8K set, or the listing's largest when it has no 8K (say so in one line; Mossy Rock exists only at 4K). Never download 1K/2K/4K when 8K exists. Never pre-shrink or mipmap a map. Never use the old `*_mip1k`, `*_mip512` or `*_mip256` folders or "Mip" materials on E: (made before this rule). `build_materials.py` refuses anything under 8192 px or named like a shrunk copy. `--largest=<px>` is only for a listing whose own largest download is smaller. Fine detail stays crisp through supersampling: every still renders at 2x the pixels and only the finished picture is shrunk, with the same Lanczos filter that made the reference pictures. A texture map is never shrunk.
2. **Real scans only.** Never imitate a material procedurally.
3. **Look like the original.** The sample is judged against the references side by side, and every number below serves that. The user saw at once what brightness numbers missed: ripples turned the wrong way, carved too deep, grain gone.
   - **Size:** Fab spheres show one scan across the ball. At the user's screenshot size (sphere ~392 px), texture **0.74** matches any Fab sphere. This was checked on a 2 m scan (Mossy Ground, rail A approved), a 0.5 m scan (Icelandic Lava Sand, template match 372 px) and Red Desert Sand's ripple spacing (10.3 px sphere vs 9.4 px render). The fits run at 0.74; the sample is then rendered at every size in `sizes` (A 0.74, B 0.37, C 0.18), and the user picks. A size the user names for a piece goes in its `texture` with `"texture_locked": true` (then every set shows that piece at that size).
   - **Angle:** a directional texture (ripples, strata, grain lines: its height map's coherence >= 0.3) gets the angle whose lit render runs like the sphere *under the page's own light*. The page light is fixed because it sets every Button's shadow. A sphere's exact slant can run along that light and fade, and the slant is only how the scan was wrapped on the ball, so a mirror-image slant counts as a match.
   - **Relief:** picked from five candidates (normal strength x scan AO) by the detrended relief closest to the sphere. The final grade then fits shade depth and tips to the sphere (caps 2.5 / 1.6) and sets the median.
   - **Colour:** the scan's own colour under white light, saturation 1.0 (below 1, Blender's HSV node greys strong colours far more than the number suggests). Then `compose.py` matches each piece's colour to its original (`color_match`, on by default; the user: "same colors at least"). Buttons take the colour of the original's lit side, one shift for the whole piece (`reference_side` "lit", the default for keys). Copying the shadowed side turned their troughs "burnt red" instead of the sphere's "coral orange". Rails and the page match colour at every brightness, because a Fab sphere's colour shifts with light (Red Desert Sand: deep red where dim, light orange where lit).
4. **White light, no warmth.** Every studio light is pure white and the sky neutral (`render_pieces.py` does this). Specular 0 on rough materials (any specular mirrors the sky into a grey veil), Standard view, not AgX.
5. **Check before showing.** Look at `sample.png`, `compare-1to1.png`, and `match_reference.py` for each piece yourself before anything goes to the user.
6. **Show the sample big.** Send the full `sample.png` with SendUserFile (display render). Contact sheets are only for choosing between options.
7. **Keep going, don't ask.** Links the user names are permission to download them, including Fab's free licence tick. Only a listing that costs money stops you (that would be a purchase: ask). No questions about names or spelling.
8. **Names are the user's.** Use the theme name exactly as they give it; until they give one, call it by the buttons' texture. Never rename it later.
9. **Change only what was named.** On a revision, change only that piece and re-render only its spec. Everything the user saw and did not mention stays pixel-identical.
10. **Do only the latest ask.** A new message that narrows or replaces the work stops the old renders (TaskStop) at once; say so in one line.
11. **Never touch the user's Blender.** Rendering is background Blender (`--background --factory-startup`, Keys.blend read-only, nothing saved).
12. **Big files go on E:.** Texture sets in `E:\Blender\Megascans\<name>_8k`, zips in `E:\Blender\Megascans\zips`, materials in `E:\Blender\Megascans\materials`. D:\Dev is Google Drive-synced and fills up: check `(Get-PSDrive D).Free` before blaming a failed write.
13. **A sample is pictures only.** Until the user approves and says to make it, never touch FlowCell's source, build, installed app or active theme.
14. **Labels.** Dark keys get the thin white lit label (Nordic Moss: Segoe UI Variable Display 300, optical size 36, glow from 4 px, plus-lighter). Light keys get the saved Chipped Concrete engraved label (dark bold text cut in), because white light would vanish on them. `labels.style` "auto" picks by the graded key brightness; the user's own words about label colour or weight override it, and a glow is always the literal text colour.

## Sample steps

1. **Get the textures.**
   - **Fab** (most common): open each listing with `preview_start {url}` in the built-in browser and read the title, `Free`, licence (Standard), the 8K file name and its size from the page text. Click **Download**, tick the licence checkbox (it expands the full agreement), click **Accept**, and a list of texture-set zips appears (8K first). Click the first `Download Texture Set asset` button by its `find`/`read_page` ref, never by screenshot coordinates. Files land in `%USERPROFILE%\Downloads` as a GUID `.tmp` and may keep that name when finished: wait until its size matches the listing. Then check, store and unpack it with Python: `zipfile.testzip()`, refuse members with `..` or absolute paths, extract into a new `E:\Blender\Megascans\<stem>_8k`, copy the zip to `E:\Blender\Megascans\zips\<stem>_8k.zip`. Then send the `.tmp` to the Recycle Bin. Git Bash `tar` cannot read `E:/` paths.
   - **The reference sphere**: the listing's first gallery image (`img` with alt `Media 1 for listing ...`, 2560 x 1440, sphere ~1095 px on grey 32). Save it to `reference/fab/<piece>-fab.jpg`, then run `python -I $S/sphere_reference.py reference/fab/<piece>-fab.jpg reference/<piece>-sphere.png`, which scales the sphere to 392 px, the size in the user's own screenshots. Pictures the user pastes are in this session's `images` folder next to the scratchpad (`<scratchpad>\..\images\N.png`); copy them into `reference/`.
   - **Poly Haven** (CC0): `https://api.polyhaven.com/files/<id>` lists the 8k maps (Diffuse, Rough, nor_gl, AO, Displacement). **ambientCG** (CC0): the `8K-JPG` zip (Color, Roughness, NormalGL, AmbientOcclusion, Displacement). Without a sphere, use the source's own preview render as the reference. **BlenderKit**: a free asset's .blend (search `https://www.blenderkit.com/api/v1/search/?query=asset_base_id:<id>`, then GET its `downloadUrl` with `?scene_uuid=<uuid>`); use that .blend as the material file directly, with no build step.
2. **Build the materials** (seconds each): `blender -b --factory-startup --python $S/build_materials.py -- E:\Blender\Megascans\materials "Desert Sand 8K=E:\Blender\Megascans\desert_sand_sfilcmh_8k" ...`. Each MATERIAL line lists the maps and their sizes: all 8192, or the job stops. A set without an AO map is fine. Reuse an existing material only if its MATERIAL line showed full-size maps.
3. **Write `job.json`** in the work folder (template below), one piece each for `keys` (the Buttons), `rail` and `ground` (the page background). One texture given means all three pieces use it. With two, the first is the buttons and the second the rails and page. With three, use the order the user gave, unless they said which is which.
4. **Pilot** (about 1.5 min): `python -I $S/make_specs.py <job> pilot`, `python -I $S/run_blender.py <job> pilot-keys pilot-rail pilot-ground`, `python -I $S/fit_pilot.py <job>`. This sets each piece's exposure (median on its sphere's x `lift`) and decides from the scan's height map whether the texture has a direction. Repeat while it prints `PILOT AGAIN`.
5. **Angle** (directional textures only, about 2 min): `make_specs.py <job> turn`, `run_blender.py <job> turn-<piece>` for each piece the pilot gave a `uv_angle`, then `fit_turn.py <job>`. Look at `sample/turn-<piece>.png`.
6. **Relief** (about 2.5 min): `make_specs.py <job> look`, `run_blender.py <job> look-keys look-rail look-ground`, `fit_look.py <job>`. Look at `sample/look-<piece>.png`: the chosen candidate should read like the sphere. Pattern spacing is printed as a check; it should be close to the sphere's.
7. **Render the size sets** (about 5 min per size, so 15 min for A, B and C; run it in the background and say so): `make_specs.py <job> sample` (it prints the spec names), then `run_blender.py <job> "sample-*"`.
8. **Compose and check each size**: for each label L, run `python -I $S/compose.py <job> --set L`, then `powershell -File $S/shoot.ps1 -Work <work> -Sample sample/L` (headless Edge at 2x, writes `sample/L/sample.png`; use a forward slash, since Git Bash eats a backslash before `$L`), then `python -I $S/compare.py <job> sample/L`. After all labels, run `python -I $S/sizes_sheet.py <job>`, which writes `sample/sizes.png` (the samples stacked with captions) and `sample/sizes-vs-spheres.png` (each piece at every size next to its sphere). `python -I $S/match_reference.py <job> <piece> sample-A` checks a piece at the sphere's size. Look yourself: like the spheres (direction, relief, colour), no visible repeats, no two keys alike, labels readable.
9. **Show it**: SendUserFile each `sample/L/sample.png` big (display render), then `sizes-vs-spheres.png`. Add one line per size with its px per scan. Ask which size they want for each piece.
10. **The pick**: when the user picks (for example "buttons C, rest A"), run `python -I $S/compose.py <job> --pick keys=C,rail=A,ground=A`, then `shoot.ps1 -Work <work>` (writes `sample/sample.png`). Send that picture big. It is the approved sample once they say so. Then ask whether to make it the FlowCell theme (wrap_up question, buttons "Make the theme" / "Change something").

**Revisions.** Change only the piece named. A size between or beyond the sets: add a label to `sizes` (for example `"D": 0.12`), render only that label's specs and compose it, or lock that piece's `texture`. "Lighter" or "darker" changes its `lift` (lift 4 = two stops), then `fit_pilot`. "Deeper" or "softer" means setting its `look` by hand. A different texture means a new material, then pilot, angle and relief for that piece only. Re-render only that piece's sample specs (one per size set), then compose and shoot again.

## Options (only when the user asks; then you know exactly what to do)

**The original's light gradient across the rails.** Triggers: "a gradient like the original", "red to light orange
gradient", "light it like the original", "change the lighting to make it work", "the gradient should go across all the
rails". The rails get ONE light falloff across all four rails together, never one per rail (the user: "the gradient
should go across all the rails so one, not each one by itself"). It is brightest toward the page light (upper left,
where every shadow comes from) and dimmest at the info rail's lower right. It is as strong as on the original's sphere
(`common.measure_falloff`: Red Desert Sand 3.2 stops corner to corner), and the colour match turns the dim end red and
the lit end light orange like the original. Steps:
1. In job.json set the rail piece's `"falloff": true` (or a number of stops if the user says stronger or softer) and
   keep its `color_match` on.
2. Run `make_specs.py <job> page` (the program, panel and info rails at every size; add labels to limit it), then
   `run_blender.py <job> "page-*"` (about 3 min per size).
3. Run `compose.py <job> --set L` again for each size. It writes `sample/L/page-nolabels.png` and `page.html` (the
   page base, all four rails at their real places and the Buttons) and `sample/L/rail-full.png` (the whole Buttons
   rail). Then `shoot.ps1 -Work <work> -Sample sample/L -Name page -Width 1276 -Height 762` writes `page.png` at 2x.
4. Send `page.png` big: the gradient can only be judged across the whole page. The sample frame shows just the top of
   the Buttons rail.
The theme step needs nothing extra: `package_theme.py` gives every rail its slice of the same gradient from its place
on the Main page (`layout.json` `page.rails`). For a falloff on another piece, set that piece's `falloff` only when the
user names it. The page base is one picture, so its falloff spans the page.

**A gradient across all the Buttons** (Desert Sand, 2026-11-30: "make the buttons also the same red sands with the
inverse gradients ... across all the buttons ... top left dark red ... toward the bottom right light orange"). Steps:
1. A different material for the Buttons means copying the rail piece's material, folder, photo and fitted `exposure`,
   `target_linear`, `uv_angle` and `look` into `keys`: same scan and same light, so no new fitting.
2. Set `keys` `"falloff": true` and `"falloff_direction": [0.7071, 0.7071]` for the inverse of the rails (dark at the
   top left, lit at the bottom right). The default `[-0.7071, -0.7071]` is the page light, the same way as the rails.
   Keep `color_match` on, so dim Buttons go to the original's dark red and lit ones to its light orange.
3. Render only the keys specs (`run_blender.py <job> "sample-*-keys"`) and compose every size again. `compose.py` grades
   each sample Button by its own place inside the area all the Buttons span (`BUTTONS_BOX`).
Engraved dark labels get dim on the darkest Buttons: say so, and offer lit labels there.
**Theme note:** FlowCell reuses one key picture for Buttons all over the page, so a gradient across the Buttons cannot be
baked into the key pictures (`package_theme.py` gives keys tone and colour only). Making this a theme needs a small
FlowCell change, done at theme time: each Main Button applies its slice by its page position. The plan is to render
or grade each key twice, at the dark and the lit end, and have the key twin cross-fade them by the Button's place.
Say this before starting a theme with a Buttons gradient.

**Where a gradient starts.** `"falloff_span": [0.0, 0.5]` runs a gradient from the middle tone up to the light end (the user: "start the gradients at the middle kind of orange ... to the light orange"). The default `[-0.5, 0.5]` runs dark to light; `[-0.5, 0.0]` would run dark to middle.

**Buttons like the ball** (Desert Sand, 2026-11-30: "why does the texture still look so much better on the ball? ...
you're making some burnt red color, not the same beautiful coral orange"). What fixed it:
- `"reference_side": "lit"` on the piece: tone and colour targets come from the lit half of the original, with one
  colour shift for the whole piece. The colour-by-brightness table copied the ball's shadowed side into every dark
  trough and turned them burnt red. The rails kept their table because the user had approved them.
- A gentle look for Buttons, `{"normal": 1.0, "ao": 0.0}`: the scan's shadow map darkened the troughs into brown lines.
- Full grain: every piece renders with `"denoise": false` (default in `common.LOOK`: with the denoiser on, the red
  sand rails "looked fuzzy" next to the crisp Buttons although every map loads at 8192 px). Buttons also skip
  de-tiling (`"detile": false`, the keys default in `make_specs.py`); rails and the page keep it against repeats.
  The maps were always the full 8K. The denoiser smoothed the grain, and blending two copies of the scan averaged it.
- Scale: the user's screenshot showed the ball about twice as big as the 392 px reference, so the ripples and grain on
  the ball looked twice as big as on size-A Buttons. When the user compares with a new screenshot, measure the sphere
  there and offer the matching size as an extra label in `sizes` (here `"D": 1.48`, twice A) next to their pick.
Test such changes on one Button first: copy `sample-A-keys` into a spec with a few `k100` items (each with its own
`look`) at one or two textures, render (about 40 s), and put the faces next to the ball's lit side, all scaled to the
ball's colour and brightness so only texture and shadows differ.

**The full page with buttons.** With the other rails rendered (`make_specs.py <job> page [L]`, then
`run_blender.py <job> "page-*"`), `compose.py` also writes `page-nolabels.png` and `page.html`: the page base, all four
rails at their real places and the sample's twelve Buttons, placed relative to the Buttons rail as in the sample.
`powershell -File $S/shoot.ps1 -Work <work> -Name page -Width 1276 -Height 762` then writes `page.png` with live
labels. Show it whenever the user wants to see "the whole page" or "with buttons on".

**Swap two pieces** ("switch the background and the rails"). Copy the job into its own work folder
(`<slug>-swap-<date>`) so the current pick stays untouched. Swap the two piece blocks: each material keeps its own look,
size, angle, falloff and colour settings, with `samples` following the piece (rails 640, page 512). Copy the Button
renders and their spec across, render only the swapped pieces (`sample-<L>-rail`, `page-<L>-rail`,
`sample-<L>-ground`), compose the same pick, then shoot the sample and the full page.

**Keep a piece exactly as shown.** `"color_match": false` on a piece keeps its colours as they were before the colour
match existed (used on Desert Sand's buttons and background when only the rails were named).

## Theme steps (only after the user approves a sample and says to make it)

Read `theme.md` in this folder and follow it in order. In short: the theme renders (`make_specs.py <job> theme`, then `run_blender.py <job> theme-keys1 theme-keys2 theme-rails`) are all 133 keys with 12 press frames plus 3 rails, with the sample's exact settings at the picked sizes (`sample/pick.json`). That takes hours: run it in the background, give the user the estimate from the first keys' timing, and keep them posted. Then come `package_theme.py` (the approved sample's exact grade on every picture, with rails and base checked against the shared frames), `build_keys_module.mjs`, the code registration checklist, tests, PROGRAM_SUMMARY and the dev rebuild. The theme is saved when its `.flowtheme.json` and assets are in the repo and the development FlowCell is rebuilt with it. Commit only when the user asks.

## job.json template

```json
{
 "name": "Desert Sand",
 "slug": "desert-sand",
 "supersample": 2,
 "sizes": {"A": 0.74, "B": 0.37, "C": 0.18},
 "pieces": {
  "keys":   {"listing": "<url>", "material": {"id": "megascans_<code>_8k", "name": "Desert Sand 8K", "author": "Quixel Megascans",
             "blend": "E:\\Blender\\Megascans\\materials\\desert_sand_8k.blend"},
             "folder": "E:\\Blender\\Megascans\\desert_sand_sfilcmh_8k",
             "texture": 0.74, "samples": 1024, "photo": "reference/keys-sphere.png", "lift": 1.0, "pilot_exposure": 0.0},
  "rail":   {"...": "same fields", "texture": 0.74, "samples": 640, "photo": "reference/rail-sphere.png"},
  "ground": {"...": "same fields", "texture": 0.74, "samples": 512, "photo": "reference/ground-sphere.png"}
 },
 "labels": {"style": "auto"}
}
```

The fits write `exposure`, `target_linear`, `uv_angle` (or null: random turns per key) and `look` into each piece. A piece's `look` (or a job-wide one) overrides `common.LOOK`, the neutral start: normal 1, no AO or cavity, specular 0, sky 0.1, fill 0.15, softbox 0, Standard view, saturation 1.0, pixel filter 1.0, finish 0.5, denoiser off (Buttons also skip de-tiling). Other optional fields:
- `texture_locked`: keep the user's size.
- `color_match` (true/false) and `reference_side` ("lit": the original's lit side, the keys default; otherwise colour at
  every brightness).
- `falloff` (true = as strong as the original, or a number of stops), `falloff_direction` ([dx, dy] toward the lit side,
  default the page light at the upper left) and `falloff_span` ([0, 0.5] = from the middle tone up to the light end).
  Each is used only on request (see Options).
- `labels.color` ("255,255,255") and `labels.style` ("lit", "cut" or "auto").
- `page_rgb`: what shows past the page's broken edge in the sample.
- `tools`: paths to blender, addons and keys_blend.

`samples` counts per final pixel; with supersampling each of the 4 sub-pixels gets a quarter, so the cost stays the same. `pilot_exposure` 0 suits light materials and 2 suits dark ones; the fit corrects it either way.

## Files

| Script | Does |
| --- | --- |
| `build_materials.py` | Blender: de-tiled material per texture set (AO/cavity/normal nodes), full-resolution guard |
| `layout.json` | The Main page geometry: 133 keys, 4 rails, page base, sample layout, rail frames (never edit) |
| `key_geometry.json` | Reference travel and bounds of the 47 base keys (theme check) |
| `make_specs.py` | pilot / turn / look / sample / page / theme render specs from job.json |
| `run_blender.py` | Runs specs in background Blender, two at a time, logs in `render/` |
| `render_pieces.py` | The renderer (Nordic Moss's), plus supersampling, per-item texture angle and per-item look |
| `fit_pilot.py` | Exposure from the pilot; is the texture directional (its height map) |
| `fit_turn.py` | The texture angle that runs like the sphere under the page light |
| `fit_look.py` | The relief candidate closest to the sphere |
| `match_reference.py` | Any rendered piece vs its sphere: size, direction, relief, side-by-side sheet |
| `compose.py` | One size set (`--set L`) or the user's pick (`--pick`): sample picture, grade (tone, falloff, colour), labels, page colour, and with `page` renders the full-page view |
| `sizes_sheet.py` | The size choice: samples stacked, and each piece at every size beside its sphere |
| `shoot.ps1` | Headless Edge screenshot at 2x: the sample, or the full page with `-Name page -Width 1276 -Height 762` |
| `compare.py` | Spheres next to sample crops at 1:1 |
| `sphere_scale.py` | Scan size on a sphere by template matching (distinctive textures only) |
| `sphere_reference.py` | A Fab preview turned into a reference sphere at the user's screenshot size |
| `package_theme.py` | Theme step: graded key strips, rails and base for FlowCell |
| `build_keys_module.mjs` | Theme step: the keys TypeScript module plus one picture file per key (`src/assets/main-key-sprites/<slug>/`), with geometry and distinct-picture checks |
| `common.py` | Shared job, tone, grade and matching code |

## Facts that cost time

- Key Studio texture units: Megascans 260.4 CSS px per scan per unit, BlenderKit 230.4 per image. Each render's json reports `tile_px`, the real CSS px per scan.
- **Light decides what relief shows.** Crests running across the studio key light look carved; along it they almost vanish. Never read a texture's direction or size from one lit render: read direction from the scan's height map and compare lit renders only side by side with the sphere (`fit_turn`).
- **Measure only the files a run asked for.** Every reader takes item names from the run's spec. A folder can still hold an earlier run's pictures, and reading "the first file there" fooled the first Desert Sand pilot twice.
- **Blur reads as size.** Variance-based size measures call a soft render "bigger"; they misread sand by 1.5x both ways. `wavelength()` (spectral peak) is the reliable check for patterned textures, and Fab spheres don't need a size fit at all (texture 0.74).
- Grade the renderer's lossless PNGs, never its WebP copies. The grade deepens shade up to 2.5x and turns WebP blocks into blotches on smooth materials. `compose.py` and `package_theme.py` both read the PNGs.
- The grade's targets come from the sphere with its own light falloff removed (detrended); the raw centre of a sphere includes curvature shading.
- `sphere_scale.py` sizes distinctive textures (Mossy Ground ball: one scan = 372 px, match 0.42; Icelandic Lava Sand 372 px, 0.37) but not self-similar ones (sand ripples score 0.29-0.31 at every size, and then it prints NO CLEAR MATCH).
- Render times (HIP GPU): with supersampling and samples split over the sub-pixels, the times match unsupersampled renders. A key at 1024 samples takes about 7 s, the Buttons rail about 2 min, the page base about 3 min, and a pilot or look patch about 20 s. The theme's 133 x 12 key frames take hours.
- Dev and installed FlowCell share one WebView2 profile. Activating a new theme in dev makes the installed app (which does not know the theme) fall back to defaults until it is installed there. Never activate it unasked, and say so when you do.
- No installers or installed-app deploys unless the user asks.
- The theme step was proven against Nordic Moss: `package_theme.py` and `build_keys_module.mjs` reproduce its shipped keys, rails and base byte for byte from its renders.
