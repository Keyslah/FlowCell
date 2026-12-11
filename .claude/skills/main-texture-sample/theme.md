# Make the FlowCell theme from an approved sample

Only after the user picks sizes, approves that sample (`compose.py <job> --pick ...` wrote `sample/pick.json` and
`sample/grade.json`) and asks for the theme. Names below, with Desert Sand as the example:
`<Name>` = the theme name exactly as the user gave it ("Desert Sand"), `<slug>` = `desert-sand`, `<camel>` = `desertSand`,
`<CONST>` = `DESERT_SAND`. `$S` = `.claude/skills/main-texture-sample/scripts`, `<work>` = the sample's work folder.
Nordic Moss is the template: `rg -n "nordic-moss|NORDIC_MOSS|nordicMoss|Nordic Moss" FlowCellFrontend --glob '!**/nordicMossKeys.ts'`
lists every place a rendered Main theme is registered. Add the new theme beside it in each place; never change Nordic
Moss or any other theme.

## 1. Render (hours, in the background)

```
python -I $S/make_specs.py <work>/job.json theme
python -I $S/run_blender.py <work>/job.json theme-keys1 theme-keys2 theme-rails
```

This renders all 133 keys with 12 press frames each, plus the program, panel and info rails, at the sample's exact
material, picked texture size (`sample/pick.json`), texture angle, samples, supersampling, exposure and fitted look.
The Buttons rail and page base are the picked size set's own renders. The Buttons rail and page base are the approved sample's own renders.
After the first few keys, read their `KEY ... in N s` lines in `render/theme-keys1.log`, work out the total, and tell the user.
Keep the user posted. If the user changes anything about the look meanwhile, stop the renders (TaskStop) and go back to the sample.

## 2. Package (minutes)

```
python -I $S/package_theme.py <work>/job.json all
node $S/build_keys_module.mjs <work>/package/keys FlowCellFrontend/src/button/skins/<camel>Keys.ts <CONST>_KEYS "<Name>: <textures, listing ids>"
```

`package_theme.py` applies `sample/grade.json` (the approved sample's grade) to every picture and refuses rails or a
base that miss the shared frames. `build_keys_module.mjs` refuses any key whose travel, faces or bounds differ from
the shipped keys, a cut that repeats its base key's picture, and any two keys sharing a picture. It writes each key's
`strip.webp` unchanged to `FlowCellFrontend/src/assets/main-key-sprites/<slug>/<key>.webp` (the module only imports
them, like the Australian look; pictures never go into code) and refuses a sprite folder that already holds pictures:
recycle the old one first.
Copy `<work>/finished-assets/<slug>-base.webp` and `<slug>-rail-{program,panel,buttons,info}.webp` into
`FlowCellFrontend/src/assets/backgrounds/`. These names must be new: a theme never overwrites another theme's pictures.

## 3. Register (copy Nordic Moss's entry in each file)

1. **`src/button/skins/<camel>KeyTwin.ts`**: copy `nordicMossKeyTwin.ts` and rename `NORDIC_MOSS_KEY_MATERIAL` to
   `<CONST>_KEY_MATERIAL = "<slug>"`, `name: "Nordic Moss"` to `"<Name>"` and `nordicMossKeyTwin` to `<camel>KeyTwin`. Fix the comments.
   Labels follow the sample (`sample/tone-report.json` "labels"):
   - `lit`: keep `LIT_LABEL` / `litLabel` (`LIGHT` = the job's `labels.color`, default 255,255,255).
   - `cut`: drop `LIGHT`, `LIT_LABEL` and `litLabel`, and call `renderedKeyTwin({ material: <CONST>_KEY_MATERIAL, name: "<Name>" })`
     without `label`. The saved Main key's engraved label then stays as it is.
2. **`src/button/skins/useMainKeyMaterial.ts`**: import the twin, then add `let <camel>Keys` / `let <camel>Loading`.
   Add an `ensureKeys()` branch that loads `import("./<camel>Keys")` exactly like the Nordic Moss branch, and add
   `: material === <CONST>_KEY_MATERIAL ? <camel>Keys` to `currentKeys()`. These looks have a render per key, so
   they claim key slots like Nordic Moss. The first time a second such theme is added, rename `nordic` to `perKey` and
   `drawNordic` to `drawPerKey` (no test names them). `perKey` is true when `loaded` is any of those key sets, and the
   draw picks the twin by set: `loaded === <camel>Keys ? <camel>KeyTwin(skin, loaded, pick) : nordicMossKeyTwin(skin, loaded, pick)`.
3. **`src/theme/themePageRegistry.ts`**: add `| "<slug>"` to `ThemePageAssetValue["mode"]`. Add a `MAIN_THEME_PRESETS`
   entry after Nordic Moss with `id`/`backgroundImageMode` `"<slug>"`, `label "<Name>"`, `renderKind "rendered"`,
   `backgroundColor` = `page_color` from `sample/tone-report.json`, and rails `"transparent"`, with a one-line comment
   naming the textures. Add `asset.mode !== "<slug>" &&` in `isThemePageAppearance`.
4. **`src/theme/themeRuntime.ts`**: import the five webp pictures and `<CONST>_KEY_MATERIAL`. Add `<CONST>_RAIL_SLABS`
   (a copy of `NORDIC_MOSS_RAIL_SLABS` with the new urls; sizes and faces are shared) and
   `"<slug>": railSlabEntries(<camel>Base, <CONST>_RAIL_SLABS)` in `MAIN_SLAB_LOOKS`. Add the background branch
   ``: mode === "<slug>" ? `url("${<camel>Base}")` `` and the key-material branch
   `: mainSlabLook(appearance) === "<slug>" ? <CONST>_KEY_MATERIAL : null` (the final `: null` moves to the new branch).
5. **`src/pages/theme/ThemeEditorPage.tsx`**: add `<option value="<slug>"><Name></option>` after Nordic Moss.
6. **`src-tauri/src/commands/themes.rs`**: add `"<slug>"` to the mode list in `bundled_main_looks_keep_their_mode_when_the_theme_is_stored`.
7. **`public/themes/main/<Name>.flowtheme.json`**: copy `Nordic Moss.flowtheme.json`. Set `savedAt` to now,
   `page.assets["background-image"].mode` to `"<slug>"` and `page.tokens["background-color"]` to `page_color`.
   Keep every other token and `"buttons": []`, because themes never move or resize Buttons.
8. **`tsconfig.button-tests.json`**: add `"src/button/skins/<camel>KeyTwin.ts"` after `nordicMossKeyTwin.ts`.
9. **Tests**, following the Nordic Moss ones:
   - `tests/themeEditor.test.mjs`, "switching Main looks during key loading...": add module mocks
     `"./<camel>KeyTwin": { <CONST>_KEY_MATERIAL: "<slug>", <camel>KeyTwin: () => "<slug>" }` and
     `"./<camel>Keys": { <CONST>_KEYS: { material: "<slug>" } }`, plus a switch to `"<slug>"` asserting its twin draws.
   - `tests/themeEditor.test.mjs`: the regex ending `NORDIC_MOSS_KEY_MATERIAL : null` becomes `NORDIC_MOSS_KEY_MATERIAL\s*:`.
     Add `<CONST>_KEY_MATERIAL : null`. Copy the test "Nordic Moss is its own Main look..." for the new files (47 / 86 / 20 key counts).
   - `tests/themeModelBehavior.test.mjs`: add `"<Name>"` to the `MAIN_THEME_PRESETS` labels list. Copy "the supplied
     Nordic Moss theme is valid..." and "Nordic Moss draws matching keys...". For a `cut` label, assert the saved label
     is untouched (no plus-lighter, no white).

## 4. Validate, record, rebuild

- In `FlowCellFrontend`, run `npx tsc --noEmit` and `npm run test:button` (all must pass).
- In `FlowCellFrontend/src-tauri`, run `cargo test bundled_main_looks`.
- Put the theme's keys in the skin library, one skin per render, in a folder named after the theme:
  `node .claude/skills/main-texture-sample/scripts/export_theme_skins.mjs <repo> "flowcellbackend/local/Button editor/Skins" "<Name>"`
  (after `npx tsc -p FlowCellFrontend/tsconfig.button-tests.json`; add the theme to the script's `LOOKS` list first).
  The library holds only the shipped themes' folders, `DefaultGray button` and `Final Skull`.
- Add a new top entry to `PROGRAM_SUMMARY.txt` (CRLF file, keep CRLF). Cover what the theme is, the textures with their
  Fab listing ids, sizes and grade, the work folder and the validation run.
- Rebuild and restart the development FlowCell once, in the background:
  `powershell -ExecutionPolicy Bypass -File flowcellbackend/helpers/Start-FlowCellFrontend.ps1 -ForceRestart`.
  Check that its log ends healthy. If D: is nearly full, the build fails, so check `(Get-PSDrive D).Free` first.
- The theme is now saved: it is a bundled Main theme in the repo and in the rebuilt development FlowCell's theme list.
  Do not activate it unasked: dev and the installed app share one WebView2 profile, and the installed app falls back
  to defaults on every page while the active theme is one it doesn't know. When the user asks to see it applied, apply it
  (CDP + `flowcell:page-theme-changed`, see memory) and say that in one line. Never touch the installed app or
  build an installer unless asked. Commit only when asked.
- Save a project memory for the theme: its textures, sizes, labels and work folder.
