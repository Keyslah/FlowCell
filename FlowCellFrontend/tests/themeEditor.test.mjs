import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { fileURLToPath } from "node:url";
import { normalizeButtonSkinColor } from "./.compiled-button-system/button/skins/buttonSkinColors.js";
import { rails } from "./.compiled-button-system/pages/main/mainLayout.js";
import { FLOWCELL_THEME_PAGE_REGISTRY, defaultThemePageAppearance, renderedMainTheme } from "./.compiled-button-system/theme/themePageRegistry.js";
import { rememberedThemePlacements, themeSelectionWithPlacements } from "./.compiled-button-system/theme/themeEditorState.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(root, "..");
const read = (...parts) => readFileSync(path.join(root, ...parts), "utf8");
const readRepository = (...parts) => readFileSync(path.join(repositoryRoot, ...parts), "utf8");

test("switching Main looks during key loading uses the current material", async () => {
  const source = read("src", "button", "skins", "useMainKeyMaterial.ts");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
  } }).outputText;
  const nordicKeys = { material: "nordic-moss" };
  const lavaKeys = { material: "icelandic-lava-sand" };
  const gravelKeys = { material: "shrubland-australian-gravel" };
  let material = null;
  let failGravel = true;
  let changed;
  let subscribed = false;
  const document = { documentElement: { getAttribute: () => material } };
  class Observer { constructor(callback) { changed = callback; } observe() {} disconnect() {} }
  const modules = {
    react: {
      useSyncExternalStore: (subscribe, snapshot) => {
        if (!subscribed) { subscribe(() => {}); subscribed = true; }
        return snapshot();
      },
      useLayoutEffect: () => {},
      useMemo: (factory) => factory(),
      useRef: (current) => ({ current })
    },
    "./mainKeyVariants": {
      claimMainKeySlot: () => {}, releaseMainKeySlot: () => {}, mainKeySlot: () => undefined,
      mainKeyPreferredSlot: () => undefined, mainKeySlotsVersion: () => 0, subscribeMainKeySlots: () => () => {}
    },
    "./mainKeyPicks": {
      mainKeyPicksVersion: () => 0, publishMainKeyPick: () => {}, readMainKeyPick: () => undefined,
      subscribeMainKeyPicks: () => () => {}
    },
    "./renderedKeys": { MAIN_KEY_MATERIAL_ATTRIBUTE: "data-flowcell-main-key-material" },
    "./renderedKeyTwin": { chooseRenderedKey: () => undefined, renderedKeyGroup: () => "k100" },
    "./nordicMossKeyTwin": {
      NORDIC_MOSS_KEY_MATERIAL: "nordic-moss", nordicMossKeyTwin: () => "nordic-moss"
    },
    "./icelandicLavaSandKeyTwin": {
      ICELANDIC_LAVA_SAND_KEY_MATERIAL: "icelandic-lava-sand", icelandicLavaSandKeyTwin: () => "icelandic-lava-sand"
    },
    "./shrublandAustralianGravelKeyTwin": {
      SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL: "shrubland-australian-gravel", shrublandAustralianGravelKeyTwin: () => "shrubland-australian-gravel"
    },
    "./nordicMossKeys": { NORDIC_MOSS_KEYS: nordicKeys },
    "./icelandicLavaSandKeys": { ICELANDIC_LAVA_SAND_KEYS: lavaKeys },
    "./shrublandAustralianGravelKeys": { SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS: gravelKeys }
  };
  const exports = {};
  const warnings = [];
  new Function("exports", "require", "document", "MutationObserver", "console", compiled)(exports, (name) => {
    assert.ok(name in modules, `unexpected import: ${name}`);
    if (failGravel && name === "./shrublandAustralianGravelKeys") throw new Error("unavailable");
    return modules[name];
  }, document, Observer, { warn: (...args) => warnings.push(args) });
  assert.equal(exports.useMainKeyMaterialReady(), false, "Main is still waiting for its saved appearance");
  material = "concrete-moss";
  changed();
  assert.equal(exports.useMainKeyMaterial(), undefined, "a retired look draws the saved skins");
  material = "nordic-moss";
  changed();
  assert.equal(exports.useMainKeyMaterialReady(), false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(exports.useMainKeyMaterialReady(), true);
  assert.equal(exports.useMainKeyMaterial({ id: "button-1" })({}), "nordic-moss");
  material = "icelandic-lava-sand";
  changed();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(exports.useMainKeyMaterial({ id: "button-1" })({}), "icelandic-lava-sand");
  material = "shrubland-australian-gravel";
  changed();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(exports.useMainKeyMaterialReady(), true, "a failed material reveals the canonical skins");
  assert.equal(exports.useMainKeyMaterial(), undefined);
  assert.equal(warnings.length, 1);
  material = "";
  changed();
  assert.equal(exports.useMainKeyMaterialReady(), true, "Main's saved appearance uses the canonical skins");
  failGravel = false;
  material = "shrubland-australian-gravel";
  changed();
  assert.equal(exports.useMainKeyMaterialReady(), false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(exports.useMainKeyMaterial({ id: "button-1" })({}), "shrubland-australian-gravel");
  material = "chipped-concrete";
  changed();
  assert.equal(exports.useMainKeyMaterial(), undefined);
});

test("a window whose Buttons draw no Main key never loads the Main look's pictures", async () => {
  const source = read("src", "button", "skins", "useMainKeyMaterial.ts");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
  } }).outputText;
  const imported = [];
  const modules = {
    react: {
      useSyncExternalStore: (subscribe, snapshot) => { subscribe(() => {}); return snapshot(); },
      useLayoutEffect: () => {}, useMemo: (factory) => factory(), useRef: (current) => ({ current })
    },
    "./mainKeyVariants": {
      claimMainKeySlot: () => {}, releaseMainKeySlot: () => {}, mainKeySlot: () => undefined,
      mainKeyPreferredSlot: () => undefined, mainKeySlotsVersion: () => 0, subscribeMainKeySlots: () => () => {}
    },
    "./mainKeyPicks": {
      mainKeyPicksVersion: () => 0, publishMainKeyPick: () => {}, readMainKeyPick: () => undefined,
      subscribeMainKeyPicks: () => () => {}
    },
    "./renderedKeys": { MAIN_KEY_MATERIAL_ATTRIBUTE: "data-flowcell-main-key-material" },
    "./renderedKeyTwin": { chooseRenderedKey: () => undefined, renderedKeyGroup: () => "k100" },
    "./nordicMossKeyTwin": { NORDIC_MOSS_KEY_MATERIAL: "nordic-moss", nordicMossKeyTwin: () => "nordic-moss" },
    "./icelandicLavaSandKeyTwin": {
      ICELANDIC_LAVA_SAND_KEY_MATERIAL: "icelandic-lava-sand", icelandicLavaSandKeyTwin: () => "icelandic-lava-sand"
    },
    "./shrublandAustralianGravelKeyTwin": {
      SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL: "shrubland-australian-gravel",
      shrublandAustralianGravelKeyTwin: () => "shrubland-australian-gravel"
    },
    "./nordicMossKeys": { NORDIC_MOSS_KEYS: {} },
    "./icelandicLavaSandKeys": { ICELANDIC_LAVA_SAND_KEYS: {} },
    "./shrublandAustralianGravelKeys": { SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS: {} }
  };
  const exports = {};
  const document = { documentElement: { getAttribute: () => "nordic-moss" } };
  class Observer { observe() {} disconnect() {} }
  new Function("exports", "require", "document", "MutationObserver", "console", compiled)(exports, (name) => {
    if (/^\.\/(?:nordicMoss|icelandicLavaSand|shrublandAustralianGravel)Keys$/.test(name)) imported.push(name);
    return modules[name];
  }, document, Observer, console);
  assert.equal(exports.useMainKeyMaterial(), undefined);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(imported, [], "Fans, Pop-outs and program windows without a Main key load no key pictures");
  exports.useMainKeyMaterial({ id: "button-1", follow: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(imported, ["./nordicMossKeys"], "the first Button that draws a Main key loads the look");
  assert.equal(exports.useMainKeyMaterial({ id: "button-1", follow: true })({}), "nordic-moss");
});

function parsedColorFallbacks(source) {
  const fallbacks = new Map();
  const pattern = /var\(\s*(--flowcell-[a-z0-9-]+)\s*,\s*(rgba?\([^)]*\)|#[0-9a-f]{3,8}|[a-z]+)\s*\)/gi;
  for (const match of source.matchAll(pattern)) {
    const normalized = normalizeButtonSkinColor(match[2]);
    if (!normalized) continue;
    const values = fallbacks.get(match[1]) ?? new Set();
    values.add(normalized.toLowerCase());
    fallbacks.set(match[1], values);
  }
  return fallbacks;
}

function themeCallback(fileName, name, context) {
  const source = ts.createSourceFile(fileName, read("src", "pages", "theme", fileName), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) callback = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(callback, `${name} must exist`);
  const compiled = ts.transpileModule(`return (${callback.getText(source)});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
  }).outputText;
  return new Function(...Object.keys(context), compiled)(...Object.values(context));
}

function deferredThemeOperation() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function saveThemeHarness(overrides = {}) {
  const calls = [];
  const context = {
    pending: false, draftDocument: { revision: 1 }, saveInFlight: { current: false }, renderedThemeSelected: false,
    preparingSaveRef: { current: false },
    mounted: { current: true }, saveContext: { current: { revision: 1 } },
    target: { kind: "program", programName: "Blender", panelName: null },
    themeName: "Green", activeTheme: null,
    setSaving: (value) => calls.push(["saving", value]),
    setPreparingSave: (value) => calls.push(["preparing", value]),
    setSaveStatus: (value) => calls.push(["status", value]),
    setPending: () => assert.fail("Background saving must not lock the editor"),
    choosePortableThemeSavePath: async () => { calls.push(["dialog"]); return { path: "Green.json", replaceExisting: true }; },
    saveCapture: { current: async () => { calls.push(["capture"]); return { id: "green", name: "Green" }; } },
    savePortableThemeAtPath: async (theme, path, replaceExisting) => { calls.push(["write", theme, path, replaceExisting]); return path; },
    updateContributionSelection: async () => calls.push(["selection"]),
    rememberTheme: (theme) => calls.push(["remember", theme]),
    warningSuffix: (warnings) => warnings.join("; "), errorMessage: String,
    ...overrides
  };
  return { calls, context, save: themeCallback("ThemeEditorPage.tsx", "handleSaveTheme", context) };
}

test("Save Theme opens its dialog before capture, does no work on cancel, and prevents duplicate clicks", async () => {
  const dialog = deferredThemeOperation();
  let dialogs = 0;
  const harness = saveThemeHarness({ choosePortableThemeSavePath: () => { dialogs++; return dialog.promise; } });
  const saving = harness.save();
  assert.equal(dialogs, 1);
  assert.equal(harness.calls.some(([call]) => call === "capture" || call === "write"), false);
  await harness.save();
  assert.equal(dialogs, 1);
  dialog.resolve(null);
  await saving;
  assert.equal(harness.calls.some(([call]) => call === "capture" || call === "write"), false);
  assert.equal(harness.context.saveInFlight.current, false);
  assert.deepEqual(harness.calls.filter(([call]) => call === "saving"), [["saving", true], ["saving", false]]);
});

test("Save Theme writes the captured snapshot while allowing edits and ignores stale selection completion", async () => {
  const write = deferredThemeOperation();
  const snapshot = { id: "green", name: "Green", color: "#123456" };
  let payload;
  const harness = saveThemeHarness({
    saveCapture: { current: async () => structuredClone(snapshot) },
    savePortableThemeAtPath: (theme) => { payload = theme; return write.promise; }
  });
  const saving = harness.save();
  await new Promise(setImmediate);
  snapshot.color = "#ABCDEF";
  harness.context.saveContext.current.revision++;
  assert.equal(payload.color, "#123456");
  assert.ok(harness.calls.some(([call, value]) => call === "status" && value.includes("You can keep working")));
  write.resolve("Green.json");
  await saving;
  assert.equal(harness.calls.some(([call]) => call === "remember" || call === "selection"), false);
  assert.ok(harness.calls.some(([call, value]) => call === "status" && value === "Saved theme: Green.json"));
});

test("Save Theme uses the latest snapshot after the dialog and stops if its scope changed", async () => {
  const dialog = deferredThemeOperation();
  const harness = saveThemeHarness({ choosePortableThemeSavePath: () => dialog.promise });
  const saving = harness.save();
  harness.context.saveCapture.current = async () => ({ id: "updated", name: "Green" });
  dialog.resolve({ path: "Green.json", replaceExisting: true });
  await saving;
  assert.equal(harness.calls.find(([call]) => call === "write")[1].id, "updated");
  assert.equal(harness.calls.find(([call]) => call === "remember")[1].id, "updated");

  const changedDialog = deferredThemeOperation();
  const changed = saveThemeHarness({ choosePortableThemeSavePath: () => changedDialog.promise });
  const cancelled = changed.save();
  changed.context.saveContext.current.revision++;
  changedDialog.resolve({ path: "Green.json", replaceExisting: true });
  await cancelled;
  assert.equal(changed.calls.some(([call]) => call === "capture" || call === "write"), false);
});

test("new Blender themes use the chosen filename as their library name", async () => {
  const fresh = saveThemeHarness({
    themeName: "Blender Theme",
    choosePortableThemeSavePath: async () => ({ path: "C:\\Themes\\My Light.flowtheme.json", replaceExisting: true }),
    saveCapture: { current: async () => ({ id: "one", name: "Blender Theme" }) }
  });
  await fresh.save();
  assert.equal(fresh.calls.find(([call]) => call === "write")[1].name, "My Light");
  assert.equal(fresh.calls.find(([call]) => call === "remember")[1].name, "My Light");

  const existing = saveThemeHarness({
    themeName: "My Light", activeTheme: { id: "one", name: "My Light", path: "C:\\Themes\\old.json" },
    choosePortableThemeSavePath: async () => ({ path: "C:/Themes/old.json", replaceExisting: false }),
    saveCapture: { current: async () => ({ id: "one", name: "My Light" }) }
  });
  await existing.save();
  assert.equal(existing.calls.find(([call]) => call === "write")[1].name, "My Light");

  const renamed = saveThemeHarness({
    themeName: "Green", activeTheme: { id: "old", name: "Green", path: "C:/Themes/Green.json" },
    choosePortableThemeSavePath: async () => ({ path: "C:/Themes/New Green.json", replaceExisting: true }),
    saveCapture: { current: async () => ({ id: "old", name: "Green" }) }
  });
  await renamed.save();
  const written = renamed.calls.find(([call]) => call === "write")[1];
  assert.equal(written.name, "New Green");
  assert.notEqual(written.id, "old", "a different filename creates a distinct theme identity");
});

test("background save errors release its single-flight guard and never report success", async () => {
  const harness = saveThemeHarness({ savePortableThemeAtPath: async () => { throw new Error("disk full"); } });
  await harness.save();
  assert.equal(harness.context.saveInFlight.current, false);
  assert.equal(harness.calls.some(([call]) => call === "remember"), false);
  assert.ok(harness.calls.some(([call, value]) => call === "status" && value.includes("disk full")));
  assert.equal(harness.calls.some(([call, value]) => call === "status" && value.startsWith("Saved theme:")), false);
  await harness.save();
  assert.equal(harness.calls.filter(([call]) => call === "dialog").length, 2);
});

test("a save already submitted completes after editor unmount without updating its UI", async () => {
  const write = deferredThemeOperation();
  const harness = saveThemeHarness({ savePortableThemeAtPath: () => write.promise });
  const saving = harness.save();
  await new Promise(setImmediate);
  assert.deepEqual(harness.calls.filter(([call]) => call === "preparing"), [["preparing", true], ["preparing", false]]);
  harness.context.mounted.current = false;
  const count = harness.calls.length;
  write.resolve("Green.json");
  await saving;
  assert.equal(harness.calls.length, count);
  assert.equal(harness.context.saveInFlight.current, false);
});

test("native close waits for snapshot preparation and releases after submission or capture failure", async () => {
  const capture = deferredThemeOperation();
  const write = deferredThemeOperation();
  const harness = saveThemeHarness({
    saveCapture: { current: () => capture.promise },
    savePortableThemeAtPath: () => write.promise
  });
  const canClose = themeCallback("ThemeEditorPage.tsx", "canCloseEditor", harness.context);
  assert.equal(canClose(), true);
  const saving = harness.save();
  await new Promise(setImmediate);
  assert.equal(canClose(), false, "Alt+F4 must not destroy the editor before the native job exists");
  capture.resolve({ id: "green", name: "Green" });
  await new Promise(setImmediate);
  assert.equal(canClose(), true, "The editor can close while the submitted native job writes");
  write.resolve("Green.json");
  await saving;
  assert.equal(canClose(), true);

  const rejectedCapture = deferredThemeOperation();
  const failed = saveThemeHarness({ saveCapture: { current: () => rejectedCapture.promise } });
  const canCloseFailed = themeCallback("ThemeEditorPage.tsx", "canCloseEditor", failed.context);
  const failure = failed.save();
  await new Promise(setImmediate);
  assert.equal(canCloseFailed(), false);
  rejectedCapture.reject(new Error("Snapshot could not be prepared"));
  await failure;
  assert.equal(canCloseFailed(), true, "A failed preparation must not strand the editor");
  assert.equal(failed.calls.some(([call]) => call === "write"), false);

  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  assert.match(editor, /onCloseRequested\(\(event\) => \{\s*if \(!canCloseEditor\(\)\) event\.preventDefault\(\)/);
  assert.equal((editor.match(/canClose=\{canCloseEditor\}/g) ?? []).length, 2);
  for (const file of ["ThemeContribution.tsx", "PoppedButtonColorsPage.tsx"]) {
    assert.match(read("src", "pages", "theme", file), /<InstalledPageWindowPage[^>]*canClose=\{canClose\}/,
      `${file} must forward the close guard to the child owner`);
  }
  const installedPage = read("src", "pages", "installed-page", "InstalledPageWindowPage.tsx");
  assert.match(installedPage, /onCloseRequested\(\(event\) => \{\s*event\.preventDefault\(\);\s*if \(callbacksRef\.current\.canClose\?\.\(\) === false\) return;/);
});

test("filename selection is lightweight and portable saving sends one native worker request", async () => {
  const source = ts.createSourceFile("themeFile.ts", read("src", "theme", "themeFile.ts"), ts.ScriptTarget.Latest, true);
  const names = ["suggestedThemeName", "importedThemeFileName", "choosePortableThemeSavePath", "savePortableThemeAtPath", "savePortableTheme", "exportPortableTheme", "themeProgramName"];
  const helpers = source.statements.filter((node) => ts.isFunctionDeclaration(node) && names.includes(node.name?.text))
    .map((node) => node.getText(source).replace(/^export /, "")).join("\n");
  const compiled = ts.transpileModule(helpers, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = [];
  let chosen = null;
  const { savePortableTheme, exportPortableTheme, importedThemeFileName } = new Function("flowCellThemeDirectory", "showSaveFileDialog", "invoke", "THEME_FILE_FILTER", "packButtonDocumentTransport",
    `${compiled}\nreturn { savePortableTheme, exportPortableTheme, importedThemeFileName };`)(
    async () => "C:/Themes/Blender", async (options) => { calls.push(options); return chosen; },
    async (command, payload) => { calls.push({ command, payload }); return payload.path; }, "filter", (value) => value);
  const snapshot = { name: "Green", target: { kind: "program", programName: "Blender" } };
  assert.equal(await savePortableTheme(snapshot), null);
  assert.equal(calls[0].defaultFileName, "Green.json");
  assert.equal(importedThemeFileName({ name: "Green", id: "identity" }), "Green.json");
  calls.length = 0;
  chosen = "C:/Themes/Blender/Green.json";
  assert.equal(await savePortableTheme(snapshot), chosen);
  assert.equal(calls[0].defaultFileName, "Green.json");
  assert.deepEqual(calls[1], { command: "save_portable_theme", payload: { path: chosen, theme: snapshot, programName: "Blender", replaceExisting: true } });
  calls.length = 0;
  assert.equal(await savePortableTheme(snapshot, chosen), chosen);
  assert.equal(calls.length, 2, "Remembered library paths still open the save dialog");
  assert.equal(calls[0].defaultFileName, "Green.json");
  assert.equal(calls[0].initialDirectory, "C:/Themes/Blender");
  assert.equal(calls[1].payload.replaceExisting, true, "The native dialog authorizes a confirmed replacement");
  calls.length = 0;
  await exportPortableTheme(snapshot);
  assert.equal(calls[0].defaultFileName, "Green.json");
});

test("complete theme capture freezes document, gradient and selection sets before asynchronous work", async () => {
  const host = deferredThemeOperation();
  const document = { revision: 1, color: "#123456" };
  const gradient = { role: "surface", colors: ["#111111"] };
  const assignments = { current: new Set(["one"]) };
  const resets = { current: { hover: new Set(["one"]), active: new Set() } };
  const contribution = { current: { capture: () => host.promise } };
  const capture = themeCallback("ThemeEditorPage.tsx", "captureCompleteTheme", {
    draftDocument: document, target: { kind: "program", programName: "Blender" },
    themeName: "Green", activeTheme: null, gradient, contribution, contributionAvailable: true,
    selectedPageAppearance: null, skinAssignmentPlacementIds: assignments, highlightColorResetPlacementIds: resets,
    authoredPlacementIds: { current: null }, dirtyPlacementIds: { current: new Set() },
    cloneButtonDocument: structuredClone, listThemePlacements: () => [{ id: "one" }],
    embedLocalButtonSkinFamilies: async (snapshot) => snapshot,
    getThemeToolDescriptors: async () => [], captureThemeFile: (snapshot) => snapshot,
    capturePortableTheme: (snapshot) => snapshot
  });
  const saving = capture();
  document.color = "#FFFFFF";
  gradient.colors[0] = "#222222";
  assignments.current.clear(); resets.current.hover.clear();
  contribution.current = { capture: () => assert.fail("Must retain the captured controller") };
  host.resolve({ sourceId: "blender.theme", state: { fields: { text_hex: "#123456" } } });
  const snapshot = await saving;
  assert.equal(snapshot.document.color, "#123456");
  assert.deepEqual(snapshot.theme.gradient.colors, ["#111111"]);
  assert.deepEqual([...snapshot.theme.skinAssignmentPlacementIds], ["one"]);
  assert.deepEqual([...snapshot.theme.highlightColorResetPlacementIds.hover], ["one"]);
});

test("page-only Apply captures no Button placements, even on an existing theme", async () => {
  const document = { revision: 1 };
  const captured = [];
  const capture = themeCallback("ThemeEditorPage.tsx", "captureCompleteTheme", {
    draftDocument: document, target: { kind: "flowcell", page: "main" },
    themeName: "Page", activeTheme: null, gradient: {}, contribution: { current: null },
    contributionAvailable: false, selectedPageAppearance: defaultThemePageAppearance("main"),
    authoredPlacementIds: { current: null }, dirtyPlacementIds: { current: new Set() },
    skinAssignmentPlacementIds: { current: new Set() },
    highlightColorResetPlacementIds: { current: { hover: new Set(), active: new Set() } },
    cloneButtonDocument: structuredClone, getThemeToolDescriptors: async () => [],
    captureThemeFile: (options) => options,
    capturePortableTheme: (options) => { captured.push(options); return options; }
  });
  await capture({ localApply: true });
  assert.deepEqual([...captured[0].includedPlacementIds], []);
  assert.equal(captured[0].document, document);
});

test("legacy theme apply keeps omitted host fields out and reuses its captured transaction snapshot", async () => {
  const previous = { version: 1, sourceId: "example.theme", sourceVersion: "1", assetFields: [],
    state: { fields: { tabs_hex: "#111111", hdri_path: "C:/current.hdr", static_background_path: "C:/current.png", world_strength: 2 },
      tone: { level: 0.5 } } };
  const legacy = { state: { fields: { tabs_hex: "#123456" } } };
  const latest = { revision: 7 };
  const saved = { revision: 8 };
  const descriptors = [{ sourceId: "example.theme" }];
  const counts = { capture: 0, document: 0, descriptors: 0 };
  let committedTheme;
  let selectedSnapshot;
  const apply = themeCallback("ThemeEditorPage.tsx", "applyLoadedTheme", {
    contribution: { current: { loadLegacy: async () => legacy, validate: async () => {}, capture: async () => { counts.capture++; return previous; } } },
    target: { kind: "program", programName: "Example" }, authoredPlacementIds: { current: null },
    loadButtonStateDocument: async () => { counts.document++; return latest; },
    getThemeToolDescriptors: async () => { counts.descriptors++; return descriptors; },
    applyLegacyProgramAppearance: (document, _target, _settings, _appearance, actualDescriptors) => {
      assert.equal(document, latest); assert.equal(actualDescriptors, descriptors);
      return { document, skippedMissingPlacementCount: 0 };
    },
    legacyThemeIdentity: async () => "legacy-id",
    capturePortableTheme: (options) => options,
    commitCompleteTheme: async (theme, snapshot) => {
      committedTheme = theme;
      assert.equal(snapshot.previousContribution, previous);
      assert.equal(snapshot.document, latest);
      assert.equal(snapshot.descriptors, descriptors);
      return { saved, warnings: [] };
    },
    updateContributionSelection: async (_theme, _path, snapshot) => { selectedSnapshot = snapshot; },
    rememberTheme: () => {}, setCreatingTheme: () => {}, setStatus: () => {}, warningSuffix: () => "", errorMessage: String
  });
  await apply({ path: "Green.json", legacy: {} }, false);
  assert.deepEqual(committedTheme.contributions[previous.sourceId].state, {
    fields: { tabs_hex: "#123456" }, tone: previous.state.tone
  });
  assert.equal(previous.state.fields.hdri_path, "C:/current.hdr", "rollback must retain the full captured baseline");
  assert.deepEqual(counts, { capture: 1, document: 1, descriptors: 1 });
  assert.equal(selectedSnapshot.document, saved);
  assert.equal(selectedSnapshot.descriptors, descriptors);
});

test("a rendered look hides editor controls only after the page change is committed", () => {
  const custom = defaultThemePageAppearance("main");
  custom.assets["background-image"] = { mode: "none", path: null };
  let draft = { main: custom };
  let committed = { main: structuredClone(custom) };
  const update = themeCallback("ThemeEditorPage.tsx", "updatePageAppearance", {
    markEditorDirty: () => {}, pageValue: "main", defaultThemePageAppearance,
    setPageAppearances: (change) => { draft = change(draft); }
  });
  update((page) => { page.assets["background-image"] = { mode: "nordic-moss", path: null }; });
  assert.equal(renderedMainTheme(committed.main), null);
  assert.equal(renderedMainTheme(draft.main)?.label, "Nordic Moss");

  const accept = themeCallback("ThemeEditorPage.tsx", "acceptCommittedTheme", {
    dirtyPlacementIds: { current: new Set() }, editorDirty: { current: true },
    skinAssignmentPlacementIds: { current: new Set() },
    canonicalBaseline: { current: null }, setCanonicalDocument: () => {},
    setDraftDocument: () => {}, cloneButtonDocument: (value) => value,
    setPageAppearances: (change) => { draft = change(draft); },
    setCommittedPageAppearances: (change) => { committed = change(committed); }
  });
  accept({}, draft.main);
  assert.equal(renderedMainTheme(committed.main)?.label, "Nordic Moss");
});

test("a successful Apply clears one-shot skin assignment intents", () => {
  const dirty = { current: new Set(["key"]) };
  const assignments = { current: new Set(["key"]) };
  const accept = themeCallback("ThemeEditorPage.tsx", "acceptCommittedTheme", {
    dirtyPlacementIds: dirty, skinAssignmentPlacementIds: assignments, editorDirty: { current: true },
    canonicalBaseline: { current: null }, setCanonicalDocument: () => {},
    setDraftDocument: () => {}, cloneButtonDocument: structuredClone,
    setPageAppearances: () => {}, setCommittedPageAppearances: () => {}
  });
  accept({}, null);
  assert.equal(dirty.current.size, 0);
  assert.equal(assignments.current.size, 0);
});

test("rendered themes keep management controls and can start an editable draft", () => {
  const source = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const header = source.slice(source.indexOf('<div className="theme-editor__header-actions">'), source.indexOf("</header>"));
  for (const label of ["Open Theme", "New Theme", "Save Theme", "Import Theme", "Export Theme", "Apply", "Discard", "Close"]) {
    assert.ok(header.includes(`>${label}</button>`), `${label} must be available`);
  }
  assert.doesNotMatch(header, /!renderedThemeSelected/);
  let draft = defaultThemePageAppearance("main");
  draft.tokens["background-color"] = "#FA1234";
  const previousTheme = { current: null };
  let selection = { id: "default", path: "default.json", name: "default" };
  let name = "default";
  let creating = false;
  const start = themeCallback("ThemeEditorPage.tsx", "startNewTheme", {
    previousTheme, activeTheme: selection, themeName: name,
    authoredPlacementIds: { current: null }, dirtyPlacementIds: { current: new Set(["old"]) },
    skinAssignmentPlacementIds: { current: new Set(["old"]) },
    highlightColorResetPlacementIds: { current: { hover: new Set(), active: new Set() } },
    canonicalDocument: null, setDraftDocument: () => {}, cloneButtonDocument: structuredClone,
    setGradient: () => {}, DEFAULT_GRADIENT: {}, pageValue: "main", defaultThemePageAppearance,
    setPageAppearances: (change) => { draft = change({ main: draft }).main; }, markEditorDirty: () => {},
    setActiveTheme: (value) => { selection = value; },
    setThemeName: (value) => { name = value; },
    setCreatingTheme: (value) => { creating = value; }, setNamingTheme: () => {},
    setSaveStatus: () => {}, setStatus: () => {}
  });
  start("   ");
  assert.equal(creating, false);
  assert.equal(selection.name, "default");
  start(" My Theme ");
  assert.equal(selection, null);
  assert.equal(name, "My Theme");
  assert.equal(creating, true);
  assert.equal(renderedMainTheme(draft), null);
  assert.equal(draft.tokens["background-color"], "#202124");
  assert.deepEqual(draft.assets["background-image"], { mode: "none", path: null });
  assert.equal(previousTheme.current.selection.name, "default");
  assert.match(source, /aria-labelledby="new-theme-title"/);
  assert.match(source, /startNewTheme\(newThemeName\)/);
});

test("the built-in rendered look cannot be saved over or applied as an edit", async () => {
  const builtin = defaultThemePageAppearance("main");
  const context = {
    pending: false, draftDocument: {}, saveInFlight: { current: false },
    target: { kind: "flowcell", page: "main" }, creatingTheme: false,
    committedPageAppearances: { main: builtin }, pageValue: "main", renderedMainTheme, renderedThemeSelected: true,
    setPending: () => assert.fail("built-in apply must not start"),
    setSaving: () => assert.fail("built-in save must not start")
  };
  await themeCallback("ThemeEditorPage.tsx", "handleApply", context)();
  await themeCallback("ThemeEditorPage.tsx", "handleSaveTheme", context)();
  const source = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  assert.match(source, /disabled=\{pending \|\| saving \|\| !draftDocument \|\| renderedThemeSelected\}/);
  assert.match(source, /disabled=\{pending \|\| !draftDocument \|\| renderedThemeSelected\}/);
});

test("rendered Australian look hides editing controls despite a stale personal theme selection", () => {
  const renderedLook = renderedMainTheme(defaultThemePageAppearance("main"));
  assert.equal(renderedLook?.id, "shrubland-australian-gravel");
  const stale = { id: "qa-theme", path: "QA.json", name: "QA" };
  const selected = themeCallback("ThemeEditorPage.tsx", "renderedThemeSelected", {
    renderedLook, creatingTheme: false, activeTheme: stale, authoredPlacementIds: { current: new Set(["old-button"]) }
  });
  assert.equal(selected, true);
  const newDraft = themeCallback("ThemeEditorPage.tsx", "renderedThemeSelected", { renderedLook, creatingTheme: true });
  assert.equal(newDraft, false);
  const source = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  assert.match(source, /className="theme-editor__content" style=\{renderedThemeSelected \? \{ display: "none" \}/);
});

test("empty and partial authored scopes survive remembered theme serialization", () => {
  const selection = { id: "new", path: "new.json", name: "New" };
  for (const ids of [new Set(), new Set(["one", "two"])]) {
    const restored = JSON.parse(JSON.stringify(themeSelectionWithPlacements(selection, ids)));
    assert.deepEqual(rememberedThemePlacements(restored), ids);
  }
  assert.equal(rememberedThemePlacements(selection), null);
  assert.equal(rememberedThemePlacements({ authoredPlacementIds: [123] }), null);
});

test("applying an unsaved new theme remembers its user-owned identity", async () => {
  const remembered = [];
  const apply = themeCallback("ThemeEditorPage.tsx", "handleApply", {
    pending: false, renderedThemeSelected: false, creatingTheme: true, activeTheme: null, themeName: "New",
    captureCompleteTheme: async () => ({ theme: { gradient: null, buttons: [] } }),
    commitCompleteTheme: async () => ({ warnings: [] }),
    rememberTheme: (value) => remembered.push(value), setCreatingTheme: () => {},
    previousTheme: { current: null }, DEFAULT_GRADIENT: {}, target: { kind: "flowcell", page: "main" },
    writeThemeEditorScopeState: () => {}, setGradient: () => {}, setStatus: () => {}, setPending: () => {},
    warningSuffix: () => "", errorMessage: String
  });
  await apply();
  assert.deepEqual(remembered, [{ id: "", path: "", name: "New" }]);
  const saved = themeSelectionWithPlacements(remembered[0], new Set());
  assert.deepEqual(rememberedThemePlacements(saved), new Set());
});

test("later Button edits update the remembered partial scope after Apply", async () => {
  const authored = { current: new Set() };
  const selection = { id: "", path: "", name: "New" };
  let stored;
  const apply = themeCallback("ThemeEditorPage.tsx", "handleApply", {
    pending: false, renderedThemeSelected: false, creatingTheme: false, activeTheme: selection,
    authoredPlacementIds: authored, themeName: "New",
    captureCompleteTheme: async () => ({ theme: { gradient: null, buttons: [] } }),
    commitCompleteTheme: async () => ({ warnings: [] }),
    rememberTheme: (value) => { stored = JSON.stringify(themeSelectionWithPlacements(value, authored.current)); },
    setCreatingTheme: () => {}, previousTheme: { current: null }, DEFAULT_GRADIENT: {},
    target: { kind: "flowcell", page: "main" }, writeThemeEditorScopeState: () => {},
    setGradient: () => {}, setStatus: () => {}, setPending: () => {}, warningSuffix: () => "", errorMessage: String
  });
  await apply();
  assert.deepEqual(rememberedThemePlacements(JSON.parse(stored)), new Set());
  authored.current.add("edited-button");
  await apply();
  assert.deepEqual(rememberedThemePlacements(JSON.parse(stored)), new Set(["edited-button"]));
});

test("Import Theme opens a file picker and offers a retry", () => {
  const source = read("src", "pages", "theme", "ThemeLibraryDialog.tsx");
  assert.match(source, /mode !== "import"[\s\S]*?inspect\(\(\) => chooseThemeFile\(target\)\)/);
  assert.match(source, /Choose Theme File…/);
});

test("Open Theme defaults to Local and keeps supplied themes in their own tab", () => {
  const source = read("src", "pages", "theme", "ThemeLibraryDialog.tsx");
  assert.match(source, /useState<ThemeLibrarySource>\("local"\)/);
  assert.match(source, /setLibrary\("local"\)/);
  assert.match(source, /\["local", "supplied"\] as const/);
  assert.match(source, /entry\.supplied === \(library === "supplied"\)/);
});

test("unknown and unsent host outcomes roll back local preparation without another host apply", async () => {
  const source = ts.createSourceFile("ThemeContribution.tsx", read("src", "pages", "theme", "ThemeContribution.tsx"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const helpers = source.statements.filter((node) => ts.isFunctionDeclaration(node) && ["isThemeHostOutcomeUnknown", "isThemeHostNotStarted"].includes(node.name?.text))
    .map((node) => node.getText(source).replace(/^export /, "")).join("\n");
  const compiled = ts.transpileModule(helpers, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const classifiers = new Function(`${compiled}\nreturn { isThemeHostOutcomeUnknown, isThemeHostNotStarted };`)();
  assert.equal(classifiers.isThemeHostOutcomeUnknown(new Error("reported host rejection")), false);
  assert.equal(classifiers.isThemeHostOutcomeUnknown("FLOWCELL_THEME_OUTCOME_UNKNOWN: response timed out"), true);
  assert.equal(classifiers.isThemeHostNotStarted(new Error("FLOWCELL_THEME_NOT_STARTED: no request was sent")), true);
  for (const outcome of ["reported", "unknown", "unsent"]) {
    const previous = { sourceId: "example.theme", assetFields: [], state: { fields: { tabs_hex: "#111111" } } };
    let applyCount = 0;
    let rollbackCount = 0;
    const failure = new Error(outcome === "unknown" ? "FLOWCELL_THEME_OUTCOME_UNKNOWN: response timed out"
      : outcome === "unsent" ? "FLOWCELL_THEME_NOT_STARTED: no request was sent" : "reported host rejection");
    const commit = themeCallback("ThemeEditorPage.tsx", "commitCompleteTheme", {
      contribution: { current: { sourceId: previous.sourceId, capture: async () => previous, validate: async () => {},
        preservePoppedAppearance: async () => false, apply: async () => { if (++applyCount === 1) throw failure; } } },
      poppedColors: { current: null }, stableJson: JSON.stringify,
      target: { kind: "program", programName: "Example" },
      packButtonDocumentTransport: (value) => value,
      invoke: async () => ({ token: null, descriptors: [] }),
      preparePortableThemeImport: async () => ({ rollback: async () => { rollbackCount++; } }),
      errorMessage: (error) => error.message ?? String(error), ...classifiers
    });
    await assert.rejects(commit({ contributions: { theme: { ...previous, state: { fields: { tabs_hex: "#123456" } } } }, theme: {} }),
      outcome === "unknown" ? /may already have changed.*automatic host restore was skipped/
        : outcome === "unsent" ? /FLOWCELL_THEME_NOT_STARTED: no request was sent/ : /reported host rejection/);
    assert.equal(rollbackCount, 1);
    assert.equal(applyCount, outcome === "reported" ? 2 : 1);
  }
});

test("preserving popped appearance omits only that field without cloning large theme data", async () => {
  const appearance = { settings: { marker: "original" } };
  const buttons = [{ skin: "large saved skin" }];
  const theme = { contributions: {}, theme: { page: null, buttons }, programAppearance: appearance };
  let forwarded;
  const commit = themeCallback("ThemeEditorPage.tsx", "commitCompleteTheme", {
    contribution: { current: null }, poppedColors: { current: { preservePoppedAppearance: async () => true } },
    target: { kind: "program", programName: "Blender" }, packButtonDocumentTransport: (value) => value,
    invoke: async () => ({ token: null, descriptors: [] }),
    preparePortableThemeImport: async ({ theme: value }) => { forwarded = value; throw new Error("stop after preparation"); },
  });
  await assert.rejects(commit(theme), /stop after preparation/);
  assert.equal(forwarded.programAppearance, undefined);
  assert.strictEqual(forwarded.theme.buttons, buttons);
  assert.strictEqual(theme.programAppearance, appearance);
});

test("theme inspection ignores closed previews and uses a separate Applying status", async () => {
  const inspection = { current: 0 };
  const operations = [];
  let finishRead;
  let reviewCount = 0;
  let selected;
  const inspect = themeCallback("ThemeLibraryDialog.tsx", "inspect", {
    inspection, setOperation: (value) => operations.push(value), setError: () => {}, setSelected: (value) => { selected = value; },
    setIssues: () => {}, setRequirements: () => {}, onReview: async () => { reviewCount++; return []; }
  });
  const pending = inspect(() => new Promise((resolve) => { finishRead = resolve; }));
  assert.deepEqual(operations, ["inspecting"]);
  inspection.current++;
  finishRead({ path: "closed.json" });
  await pending;
  assert.equal(reviewCount, 0, "closing before file read completes must not start contribution review");
  assert.equal(selected, null);
  const dialog = read("src", "pages", "theme", "ThemeLibraryDialog.tsx");
  assert.match(dialog, /disabled=\{operation === "applying"\}>Close/);
  assert.match(dialog, /inspection\.current \+= 1;\s*onClose\(\)/);
  assert.match(dialog, /operation === "applying" \? "Applying…" : operation === "inspecting" \? "Checking…" : "Apply Theme"/);
  assert.match(dialog, /setOperation\("applying"\);[\s\S]{0,200}onApply\(selected\)/);
});

test("Main and installed program contributions use the unified Theme Editor", () => {
  const main = read("src", "pages", "main", "MainPage.tsx");
  const layout = read("src", "pages", "main", "mainLayout.ts");
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const blenderScript = readRepository(
    "Programs",
    "Blender",
    "Blender Git Scripts",
    "Toolsets",
    "theme",
    "flowcell.script.json"
  );
  const blenderPage = readRepository(
    "Programs",
    "Blender",
    "Blender Git Scripts",
    "Toolsets",
    "theme",
    "page",
    "page.js"
  );
  const blenderManifest = readRepository("Programs", "Blender", "flowcell.program.json");

  assert.match(layout, /label: "Theme"[\s\S]{0,180}actionId: "open-theme-editor"/);
  assert.match(main, /openThemeEditorWindow\(\{ target: "FlowCell", page: "main" \}\)/);
  assert.match(editor, /const programs = await listProgramFolders\(\)/);
  assert.match(editor, /<option value=\{FLOWCELL_TARGET_VALUE\}>Main<\/option>/);
  assert.match(editor, /panelValue === POPOUTS_ONLY_VALUE/);
  assert.match(editor, /popoutsOnly \? \{ area: "popouts" as const \} : \{\}/);
  assert.match(editor, /current === POPOUTS_ONLY_VALUE/);
  assert.doesNotMatch(editor, /setTargetValue\(loadedTarget/);
  assert.match(editor, /target\.area === "popouts"[\s\S]{0,100}Pop-outs Theme/);
  assert.match(editor, /programNames\.map\(\(programName\)/);
  assert.match(editor, /FLOWCELL_THEME_PAGE_REGISTRY/);
  assert.equal(
    editor.match(/loadMainPageButtonBootstrap\(\{ removeStaleOwners: false \}\)/g)?.length,
    2,
    "initial and reused-window Theme Editor discovery must preserve stale owners"
  );
  assert.match(editor, /subscribeButtonCommits/);
  assert.match(editor, /THEME_EDITOR_CONTEXT_EVENT/);
  assert.doesNotMatch(editor, /["'`]Blender["'`]/);
  assert.ok(JSON.parse(blenderScript).page.themeContribution);
  assert.match(blenderPage, /descriptor\.themeContribution/);
  assert.equal(JSON.parse(blenderManifest).themeLibrary, "themes/Blender");
});

test("Theme targets refresh immediately after setup and ignore stale program reads without changing selection", async () => {
  const source = ts.createSourceFile("ThemeEditorPage.tsx", read("src", "pages", "theme", "ThemeEditorPage.tsx"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect;
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "useEffect" && node.arguments[0]?.getText(source).includes("const refreshPrograms = async")) effect = node.arguments[0].getText(source);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(effect);
  const handlers = new Map();
  const reads = [];
  let names = [];
  let selected = "__flowcell__";
  const cleanup = new Function("context", "listProgramFolders", "listen", "makeSafeTauriUnlisten", "PROGRAM_SETUP_COMMITTED_EVENT", "THEME_EDITOR_CONTEXT_EVENT", "setProgramNames", "setTargetValue", "setPageValue", "setPanelValue", "setStatus", "resolvedEditorContext", "errorMessage", ts.transpileModule(`return (${effect})();`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(
    {}, () => new Promise((resolve) => reads.push(resolve)),
    async (name, handler) => { handlers.set(name, handler); return () => handlers.delete(name); }, (dispose) => dispose,
    "setup", "context", (value) => { names = value; }, (value) => { selected = value; }, () => {}, () => {}, () => {},
    (value) => ({ targetValue: value.target ?? "__flowcell__", pageValue: "main", panelValue: "__all_panels__" }), String
  );
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  await flush();
  assert.equal(handlers.has("setup"), true, "setup subscription must exist before the first program read");
  assert.equal(reads.length, 1);
  reads[0](["Windows"]);
  await flush();
  selected = "Windows";
  handlers.get("setup")({ payload: { programName: "Blender" } });
  handlers.get("setup")({ payload: { programName: "Krita" } });
  reads[2](["Windows", "Blender", "Krita"]);
  await flush();
  reads[1](["Windows"]);
  await flush();
  assert.deepEqual(names, ["Windows", "Blender", "Krita"]);
  assert.equal(selected, "Windows", "completed setup must preserve the current Target selection");
  handlers.get("context")({ payload: { target: "Blender" } });
  handlers.get("setup")({ payload: { programName: "Fusion" } });
  reads[4](["Windows", "Blender", "Krita", "Fusion"]);
  await flush();
  assert.equal(selected, "Blender");
  reads[3](["Windows"]);
  await flush();
  handlers.get("setup")({ payload: { programName: "Closed" } });
  cleanup();
  reads[5](["Closed"]);
  await flush();
  assert.deepEqual(names, ["Windows", "Blender", "Krita", "Fusion"]);
  assert.equal(handlers.size, 0);
});

test("Theme Target retains one shared header and fixed column geometry for Main and program targets", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const css = read("src", "pages", "theme", "themeEditorPage.css");
  assert.doesNotMatch(editor, /!showingProgramPage && <header/);
  assert.doesNotMatch(css, /theme-editor--program-page[^}]*\b(?:padding|gap|grid-template-rows)\s*:/);
  assert.match(css, /\.theme-editor__scope \{ grid-template-columns: minmax\(160px, 1fr\) minmax\(160px, 1fr\); \}/);
});

test("Theme Editor is a bulk override and saved-skin assignment workflow", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const css = read("src", "pages", "theme", "themeEditorPage.css");
  const main = read("src", "pages", "main", "MainPage.tsx");
  const model = read("src", "theme", "themeModel.ts");
  const renderer = read("src", "button", "skins", "ButtonSkinRenderer.tsx");
  const compiler = read("src", "button", "skins", "skinCompiler.ts");
  const file = read("src", "theme", "themeFile.ts");
  const nativeLayouts = read("src-tauri", "src", "commands", "layouts.rs");
  assert.match(model, /validateButtonStateDocument/);
  assert.doesNotMatch(
    main,
    /topLeftActionHeight|topLeftBaselineHeight|targetHeightOverride=/,
    "Main must render each top-left control at its independent canonical height"
  );
  assert.match(editor, /listButtonSkinFiles\(\)/);
  assert.match(editor, /loadButtonSkinFile\(path\)/);
  assert.match(editor, /createButtonSkinFromFile/);
  assert.match(
    editor,
    /resolveThemeSkinAssignmentPlacementIds\(\s*scopedPlacements,\s*selectedPlacement\.id,\s*assignEveryButtonInScope\s*\)/
  );
  assert.doesNotMatch(editor, /sourceIdentity\.key/);
  assert.match(model, /LEGACY_THEME_SKIN_ID_PREFIX/);
  assert.match(editor, /Apply this saved skin to all \{scopedPlacements\.length\} Buttons in the current scope/);
  assert.match(editor, /Checkbox off: only the selected Button occurrence uses the saved skin/);
  assert.match(editor, /Checkbox on: every Button in this scope uses it/);
  assert.match(
    editor,
    /clearButtonThemeOverrideColors\(\s*document\.themeOverrides\?\.\[placementId\]\s*\)/
  );
  assert.match(editor, /Assignment starts with the saved skin's authored colors/);
  assert.match(editor, /No saved skin file was edited/);
  assert.doesNotMatch(editor, /saveButtonSkinFile/);
  assert.doesNotMatch(editor, /Hover and Active|Preserve current values|Use Default Highlight/);
  assert.doesNotMatch(editor, /THEME_HOVER_HIGHLIGHT_ROLE|THEME_ACTIVE_HIGHLIGHT_ROLE/);
  assert.match(editor, /<h2>Highlight<\/h2>/);
  assert.match(editor, /<h2>Glow<\/h2>/);
  assert.match(editor, /ariaLabel: "Highlight on hover"/);
  assert.match(editor, /ariaLabel: "Highlight when active"/);
  assert.match(editor, /ariaLabel: "Glow on hover"/);
  assert.match(editor, /ariaLabel: "Glow when active"/);
  assert.match(editor, /max: BUTTON_HIGHLIGHT_AMOUNT_MAX/);
  assert.match(editor, /max: BUTTON_GLOW_AMOUNT_MAX/);
  assert.match(editor, /The range reaches \{BUTTON_HIGHLIGHT_AMOUNT_MAX\}%/);
  assert.match(editor, /Defaults are \{DEFAULT_BUTTON_HIGHLIGHT_AMOUNT\}%/);
  assert.match(editor, /applyCommonProgramThemeEdit\(document, target, placementIds, \{ kind: "effect", field, amount \}\)/);
  assert.match(editor, /Set \$\{label\.toLocaleLowerCase\("en"\)\} to \$\{amount\}% across all \$\{placementIds\.length\} in-scope Buttons/);
  assert.doesNotMatch(editor, /Highlight color|Enable hover|Enable active/);
  assert.match(
    editor,
    /const value = Number\(event\.currentTarget\.value\);\s*applyEffectAmount\(control\.field, control\.ariaLabel, value\);/
  );
  assert.match(editor, /buttonSkinColorOpacityPercent/);
  assert.match(editor, /const role = event\.currentTarget\.value;\s*updateGradient\(\(current\) => \(\{ \.\.\.current, role \}\)\);/);
  assert.match(editor, /const spread = Number\(event\.currentTarget\.value\);\s*updateGradient\(\(current\) => \(\{ \.\.\.current, spread \}\)\);/);
  assert.match(editor, /const scatter = Number\(event\.currentTarget\.value\);\s*updateGradient\(\(current\) => \(\{ \.\.\.current, scatter \}\)\);/);
  assert.doesNotMatch(
    editor,
    /updateGradient\(\(current\) => \(\{ \.\.\.current, (?:role|spread|scatter): [^}]*event\.currentTarget/
  );
  assert.doesNotMatch(editor, /setButtonSkinHighlightOnHover|setButtonSkinHighlightOnActive/);
  assert.doesNotMatch(editor, /ensurePlacementPrivateSkin|THEME_DRAFT_SKIN_PREFIX/);
  assert.doesNotMatch(editor, /compatible saved skin|do not expose the|extractSkinColorRoots/i);
  assert.match(editor, /THEME_EDITOR_GRADIENT_ROLES[\s\S]{0,180}"surface"[\s\S]{0,180}"text"/);
  assert.match(editor, /THEME_EDITOR_GRADIENT_ROLES\.map\(\(role\) =>/);
  assert.match(editor, /initialScopeGradient[\s\S]{0,180}role: "surface"/);
  assert.equal(
    (editor.match(/setGradient\(initialScopeGradient\(stored\?\.gradient\)\)/g) ?? []).length,
    2,
    "scope changes and Discard must both restore Surface as the visible channel"
  );
  assert.match(renderer, /buttonSkinSurfaceThemeMode\(skin\)/);
  assert.match(renderer, /applyButtonSkinSurfaceThemeFallback\(skin, themeSurfaceColor\)/);
  assert.match(renderer, /buttonSkinThemeColorVariables\(skin, themeOverride\?\.colors\)/);
  assert.doesNotMatch(renderer, /applyButtonThemeSurfaceTint|data-button-theme-surface-filter/);
  assert.match(renderer, /data-button-theme-surface-fallback/);
  assert.match(renderer, /data-button-theme-text/);
  assert.match(compiler, /:host\(\[data-button-theme-text=/);
  assert.match(css, /height: 100vh;[\s\S]*overflow-y: auto;/);
  assert.match(css, /select option \{[\s\S]*background: #1d2522;/);
  const gradientStart = editor.indexOf("const applyGradient =");
  const gradientEnd = editor.indexOf("const captureCompleteTheme", gradientStart);
  assert.notEqual(gradientStart, -1);
  assert.notEqual(gradientEnd, -1);
  const applyGradient = editor.slice(gradientStart, gradientEnd);
  assert.doesNotMatch(applyGradient, /extractSkinColorRoots|unsupported|compatible/i);
  assert.match(applyGradient, /resolvedPlacementIds/);
  assert.match(applyGradient, /did not resolve the exact/);
  const bakeIndex = applyGradient.indexOf("bakeThemeGradientForDeployedLayout(");
  const gradientDraftIndex = applyGradient.indexOf("updateDraft(", bakeIndex);
  const gradientColorIndex = applyGradient.indexOf("applyCommonProgramThemeEdit(", gradientDraftIndex);
  assert.equal(
    0 <= bakeIndex && bakeIndex < gradientDraftIndex && gradientDraftIndex < gradientColorIndex,
    true,
    "Theme Editor must bake final deployed positions before updating gradient colors"
  );
  const commitStart = editor.indexOf("const commitTheme = async");
  const commitEnd = editor.indexOf("const acceptCommittedTheme", commitStart);
  assert.notEqual(commitStart, -1);
  assert.notEqual(commitEnd, -1);
  const commitTheme = editor.slice(commitStart, commitEnd);
  const applyIndex = commitTheme.indexOf("applyThemeFile(");
  const authorizeIndex = commitTheme.indexOf("authorizeThemePageAssets(");
  const saveIndex = commitTheme.indexOf("saveButtonStateDocument(");
  const publishIndex = commitTheme.indexOf("publishButtonCommit(");
  const pageIndex = commitTheme.indexOf("writeAuthorizedThemePageAppearance(");
  assert.equal(
    0 <= applyIndex &&
      applyIndex < authorizeIndex &&
      authorizeIndex < pageIndex &&
      pageIndex < saveIndex &&
      saveIndex < publishIndex,
    true
  );
  assert.equal(commitTheme.match(/saveButtonStateDocument\(/g)?.length, 1);
  assert.equal(commitTheme.match(/publishButtonCommit\(/g)?.length, 1);
  const expectedSavedIndex = commitTheme.indexOf("const expectedSaved = cloneButtonDocument(");
  const expectedRevisionIndex = commitTheme.indexOf(
    "expectedSaved.revision = latest.revision + 1",
    expectedSavedIndex
  );
  const saveCatchIndex = commitTheme.indexOf("catch (saveError)", saveIndex);
  const recoveryIndex = commitTheme.indexOf("await loadButtonStateDocument().catch(() => null)", saveCatchIndex);
  const recoveryCompareIndex = commitTheme.indexOf(
    "stableJson(recovered) !== stableJson(expectedSaved)",
    recoveryIndex
  );
  const recoveredAcceptIndex = commitTheme.indexOf("saved = recovered", recoveryCompareIndex);
  assert.equal(
    0 <= expectedSavedIndex &&
      expectedSavedIndex < expectedRevisionIndex &&
      expectedRevisionIndex < saveIndex &&
      saveIndex < saveCatchIndex &&
      saveCatchIndex < recoveryIndex &&
      recoveryIndex < recoveryCompareIndex &&
      recoveryCompareIndex < recoveredAcceptIndex,
    true,
    "a post-persistence save error must accept only an exact fresh canonical recovery"
  );
  const publishCatchIndex = commitTheme.indexOf("catch (publishError)", publishIndex);
  const publishWarningIndex = commitTheme.indexOf(
    "live Button updates could not be published",
    publishCatchIndex
  );
  assert.equal(
    publishIndex < publishCatchIndex && publishCatchIndex < publishWarningIndex,
    true,
    "publish failure must be caught and returned as a warning after persistence"
  );
  const handleApplyStart = editor.indexOf("const handleApply = async");
  const handleApplyEnd = editor.indexOf("const handleSaveTheme", handleApplyStart);
  const handleApply = editor.slice(handleApplyStart, handleApplyEnd);
  assert.match(
    handleApply,
    /const committed = await commitCompleteTheme\(theme, undefined, \{ localApply: true \}\)/
  );
  assert.match(file, /isFlowCellThemeFile\(theme\)/);
  assert.match(file, /initialDirectory: await flowCellThemeDirectory\(target\)/);
  assert.match(file, /initialDirectory: await flowCellThemeDirectory\(theme.target\)/);
  assert.match(nativeLayouts, /fn get_flowcell_theme_directory\(program_name: Option<String>\)[\s\S]{0,200}resolve_theme_directory/);
  assert.match(nativeLayouts, /save_flowcell_theme_file/);
  assert.match(nativeLayouts, /load_flowcell_theme_file/);
  assert.match(nativeLayouts, /\.flowtheme\.json/);
  assert.doesNotMatch(nativeLayouts, /FlowCellTheme[\s\S]{0,120}LayoutSnapshotFile/);
});

test("Theme Editor preserves loaded default-highlight resets without exposing legacy enablement or color controls", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  assert.match(editor, /const highlightColorResetPlacementIds = useRef/);
  assert.match(editor, /hover: new Set\(highlightColorResetPlacementIds\.current\.hover\)/);
  assert.match(editor, /active: new Set\(highlightColorResetPlacementIds\.current\.active\)/);
  assert.match(editor, /const handleApply[\s\S]*?commitCompleteTheme\(theme, undefined, \{ localApply: true \}\)/);
  assert.match(editor, /adoptHighlightColorResetIntents\(scoped, committed\.applied\)/);
  assert.doesNotMatch(editor, /applyHighlightChange|useDefaultHighlightColor|highlightSummary/);
});

test("Theme runtime publishes cross-window updates with a storage fallback", () => {
  const runtime = read("src", "theme", "themeRuntime.ts");
  const railSurface = read("src", "components", "RailSurface.tsx");
  const mainPage = read("src", "pages", "main", "MainPage.tsx");
  const macroLabCss = read("src", "pages", "macro-lab", "macroLabWindowPage.css");
  const bindsCss = read("src", "pages", "binds", "bindsWindowPage.css");
  const capability = JSON.parse(read("src-tauri", "capabilities", "default.json"));
  assert.match(runtime, /ACTIVE_PAGE_THEMES_STORAGE_KEY/);
  assert.match(runtime, /readActiveThemePageAppearance/);
  assert.match(runtime, /writeActiveThemePageAppearance/);
  assert.match(runtime, /listen[<(]/);
  assert.match(runtime, /emit\(/);
  assert.match(runtime, /addEventListener\(["']storage["']/);
  assert.match(runtime, /themePageTokenCssEntries/);
  assert.match(runtime, /style\.setProperty/);
  assert.match(runtime, /authorize_flowcell_theme_asset/);
  assert.match(runtime, /convertFileSrc/);
  assert.match(railSurface, /--flowcell-main-rail-\$\{cssRailId\}-background/);
  assert.match(railSurface, /--flowcell-main-rail-\$\{cssRailId\}-border/);
  assert.match(mainPage, /--flowcell-main-background-image/);
  assert.match(macroLabCss, /--flowcell-macro-lab-background/);
  assert.match(bindsCss, /--flowcell-binds-background/);
  assert.equal(capability.windows.includes("flowcell-theme-editor"), true);
});

test("every registered color variable has one fallback matching its registry default", () => {
  const staticFallbacks = parsedColorFallbacks([
    read("src", "pages", "main", "mainPage.css"),
    read("src", "pages", "macro-lab", "macroLabWindowPage.css"),
    read("src", "pages", "binds", "bindsWindowPage.css")
  ].join("\n"));
  const railSurface = read("src", "components", "RailSurface.tsx");
  assert.equal(
    railSurface.match(/var\(--flowcell-main-rail-\$\{cssRailId\}-background, \$\{rail\.background\}\)/g)?.length,
    1
  );
  assert.equal(
    railSurface.match(/var\(--flowcell-main-rail-\$\{cssRailId\}-border, \$\{rail\.border\}\)/g)?.length,
    1
  );

  for (const page of FLOWCELL_THEME_PAGE_REGISTRY) {
    for (const token of page.tokens) {
      const expected = normalizeButtonSkinColor(token.defaultValue)?.toLowerCase();
      assert.ok(expected, `${token.cssProperty} must declare a color default`);
      const railMatch = token.cssProperty.match(/^--flowcell-main-rail-(.+)-(background|border)$/);
      if (railMatch) {
        const rail = rails.find((candidate) => candidate.id === railMatch[1]);
        assert.ok(rail, `${token.cssProperty} must resolve to a registered Main rail`);
        const actual = normalizeButtonSkinColor(rail[railMatch[2]])?.toLowerCase();
        assert.equal(actual, expected, `${token.cssProperty} fallback must match its registry default`);
        continue;
      }
      const values = staticFallbacks.get(token.cssProperty);
      assert.ok(values, `${token.cssProperty} must have a CSS var fallback`);
      assert.equal(values.size, 1, `${token.cssProperty} must use one normalized fallback`);
      assert.equal([...values][0], expected, `${token.cssProperty} fallback must match its registry default`);
    }
  }
});

test("Theme and managed-window Layout schemas remain independent in both load orders", () => {
  const model = read("src", "theme", "themeModel.ts");
  const runtime = read("src", "theme", "themeRuntime.ts");
  const layoutRegistry = read("src", "lib", "layoutSnapshots.ts");
  const nativeLayouts = read("src-tauri", "src", "commands", "layouts.rs");
  const layoutStruct = nativeLayouts.match(/struct LayoutSnapshotFile\s*\{([\s\S]*?)\n\}/);
  assert.ok(layoutStruct, "strict native LayoutSnapshotFile schema must exist");
  assert.match(nativeLayouts, /struct LayoutSnapshotFile[\s\S]{0,160}deny_unknown_fields|deny_unknown_fields[\s\S]{0,160}struct LayoutSnapshotFile/);
  assert.doesNotMatch(layoutStruct[1], /theme/i);
  assert.doesNotMatch(
    `${model}\n${runtime}`,
    /layoutSnapshots|LayoutSnapshotFile|FlowCellWindowLayout|loadLayoutSnapshot|saveLayoutSnapshot/
  );
  assert.doesNotMatch(runtime, /WebviewWindow|getAll\(|setPosition\(|setSize\(|\.close\(/);
  assert.doesNotMatch(
    layoutRegistry,
    /FlowCellTheme|ThemePageAppearance|ACTIVE_PAGE_THEMES_STORAGE_KEY|\.flowtheme\.json/
  );
  assert.doesNotMatch(layoutRegistry, /document\.documentElement|style\.setProperty/);

  const packageJson = JSON.parse(read("package.json"));
  for (const existingTest of [
    "tests/buttonSystem.test.mjs",
    "tests/buttonEditorUiContract.test.mjs",
    "tests/mainLayoutFolder.test.mjs"
  ]) {
    assert.match(packageJson.scripts["test:button"], new RegExp(existingTest.replaceAll(".", "\\.")));
  }
  assert.match(packageJson.scripts["test:button"], /tests\/themeModelBehavior\.test\.mjs/);
});

test("retired Main backgrounds draw as the default look and are gone from the editor", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const runtime = read("src", "theme", "themeRuntime.ts");
  assert.doesNotMatch(editor, /<option value="(?:concrete|concrete-moss|chipped-concrete|plastered-wall-03)">/);
  assert.doesNotMatch(editor, /Choose a preset|handleMainThemePreset/);
  assert.doesNotMatch(runtime, /concrete/i);
  for (const mode of ["concrete", "concrete-moss", "chipped-concrete", "plastered-wall-03"]) {
    const appearance = defaultThemePageAppearance("main");
    appearance.assets["background-image"] = { mode, path: null };
    assert.equal(renderedMainTheme(appearance)?.backgroundImageMode, "shrubland-australian-gravel", mode);
  }
  const retired = ["concrete.jpg", "chipped-concrete.jpg", "concrete-moss-base.webp",
    ...["program", "panel", "buttons", "info"].map((railId) => `concrete-moss-rail-${railId}.webp`)];
  for (const file of retired) assert.equal(existsSync(path.join(root, "src", "assets", "backgrounds", file)), false, file);
});

test("Main looks stack a page-sized base slab, rendered rail slabs and the Buttons", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const runtime = read("src", "theme", "themeRuntime.ts");
  const railSurface = read("src", "components", "RailSurface.tsx");
  const css = read("src", "pages", "main", "mainPage.css");
  assert.doesNotMatch(editor, /<option value="(?:chipped-concrete|plastered-wall-03)">/);
  // The page itself is the base level: one page-sized slab picture, see-through past its edges.
  assert.match(runtime, /import nordicMossBase from "\.\.\/assets\/backgrounds\/nordic-moss-base\.webp";/);
  assert.match(runtime, /\bmode === "nordic-moss"\s*\?\s*`url\("\$\{nordicMossBase\}"\)`/);
  assert.match(runtime, /\["--flowcell-main-background-fill", "transparent"\]/);
  assert.match(runtime, /\["--flowcell-main-base-mask", `url\("\$\{base\}"\)`\]/);
  assert.match(runtime, /"nordic-moss": railSlabEntries\(nordicMossBase, NORDIC_MOSS_RAIL_SLABS\)/);
  assert.match(css, /background-color: var\(--flowcell-main-background-fill, var\(--flowcell-main-background-color, #8F4C33\)\);/);
  // Shrubland is the default Main look: "Default" resolves to it, and the Main page gets it with nothing saved.
  assert.match(runtime, /const mode = renderedMainTheme\(appearance\)\?\.backgroundImageMode/);
  assert.match(runtime, /stored\.pages\[pageId\] \?\? \(pageId === "main" \? defaultThemePageAppearance\("main"\) : null\)/);
  assert.match(read("src", "pages", "main", "MainPage.tsx"), /import mainBackground from "\.\.\/\.\.\/assets\/backgrounds\/shrubland-australian-gravel-base-faint-shadow\.webp";/);
  // Rail and header Button shadows stop at the base's edge, and the main window drops its frame shadow.
  assert.match(css, /\.main-page__button-group--placement-layer \{[^}]*mask-image: var\(--flowcell-main-base-mask, none\);/);
  assert.match(railSurface, /maskImage: "var\(--flowcell-main-base-mask, none\)"/);
  assert.match(railSurface, /maskSize: `\$\{pageFrame\.width\}px \$\{pageFrame\.height\}px`/);
  assert.match(railSurface, /maskPosition: `\$\{-\(MAIN_PAGE_BASE_OFFSET\.left \+ slabLeft\)\}px \$\{-\(MAIN_PAGE_BASE_OFFSET\.top \+ slabTop\)\}px`/);
  assert.match(runtime, /mainWindowShadow: appearance\.pageId === "main" \? mainSlabLook\(appearance\) === null : undefined/);
  assert.match(runtime, /if \(current\.label !== "main"\) return;/);
  const base = readFileSync(path.join(root, "src", "assets", "backgrounds", "nordic-moss-base.webp"));
  assert.equal(base.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(base.subarray(8, 12).toString("latin1"), "WEBP");
  assert.equal(existsSync(path.join(root, "src", "assets", "backgrounds", "chipped-concrete.jpg")), false);
  // The window's frame is the page plus a little room, so the base reaches just past the rails' shadows.
  // Rails and Buttons keep page coordinates: centered in the frame, or at the base offset under the slab.
  const layout = read("src", "pages", "main", "mainLayout.ts");
  const mainPage = read("src", "pages", "main", "MainPage.tsx");
  const config = JSON.parse(read("src-tauri", "tauri.conf.json"));
  const mainWindow = config.app.windows.find((window) => window.label === "main");
  const frame = layout.match(/export const pageFrame: PageRecord = \{\s*id: "main-page-frame",\s*width: (\d+),\s*height: (\d+),/);
  assert.ok(frame, "mainLayout.ts defines the main window frame");
  assert.deepEqual([mainWindow.width, mainWindow.height], [Number(frame[1]), Number(frame[2])]);
  assert.match(layout, /export const MAIN_PAGE_BASE_OFFSET = \{ left: 10, top: 0 \} as const;/);
  assert.match(runtime, /\["--flowcell-main-page-left", `\$\{MAIN_PAGE_BASE_OFFSET\.left\}px`\]/);
  assert.match(runtime, /\["--flowcell-main-page-top", `\$\{MAIN_PAGE_BASE_OFFSET\.top\}px`\]/);
  assert.match(mainPage, /<ExactPageFrame page=\{pageFrame\}>/);
  assert.match(mainPage, /<div className="main-page__content" style=\{MAIN_PAGE_CONTENT_STYLE\}>/);
  assert.match(mainPage, /left: `var\(--flowcell-main-page-left, \$\{\(pageFrame\.width - page\.width\) \/ 2\}px\)`/);
  assert.match(mainPage, /className="main-page__button-group main-page__button-group--placement-layer"\s*style=\{MAIN_PAGE_BASE_MASK_STYLE\}/);
  // The slab picture sits in its own layer: the rail itself clips, and the slab's chunks and shadow reach past it.
  assert.match(railSurface, /className="rail-surface__slab"/);
  assert.match(railSurface, /var\(--flowcell-main-rail-\$\{cssRailId\}-slab, none\)/);
  assert.match(railSurface, /var\(--flowcell-main-rail-backdrop-filter, blur\(/);
  assert.match(css, /\.rail-surface__slab \{[^}]*pointer-events: none;/);
  assert.match(runtime, /\["--flowcell-main-rail-backdrop-filter", "none"\]/);
  assert.match(runtime, /`--flowcell-main-rail-\$\{cssRailId\}-slab`/);
  for (const railId of ["program", "panel", "buttons", "info"]) {
    assert.match(runtime, new RegExp(`"${railId}-rail": \\{ url: nordicMossRail`));
    const slab = readFileSync(path.join(root, "src", "assets", "backgrounds", `nordic-moss-rail-${railId}.webp`));
    assert.equal(slab.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(slab.subarray(8, 12).toString("latin1"), "WEBP");
  }
});

test("Main picks the key material and every window paints saved Main keys in it", () => {
  const runtime = read("src", "theme", "themeRuntime.ts");
  const host = read("src", "button", "ButtonHost.tsx");
  const mainHost = read("src", "pages", "main", "MainButtonHost.tsx");
  // Only the Main page sets the key material; a Main page without a rendered look paints saved keys in the default look.
  assert.match(runtime, /mainKeyMaterial: appearance\.pageId === "main"\s*\? mainSlabLook\(appearance\) === "nordic-moss" \? NORDIC_MOSS_KEY_MATERIAL/);
  assert.match(runtime, /mainSlabLook\(appearance\) === "icelandic-lava-sand" \? ICELANDIC_LAVA_SAND_KEY_MATERIAL\s*:\s*SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL\s*: undefined/);
  assert.match(runtime, /if \(update\.mainKeyMaterial !== undefined\) root\.setAttribute\(MAIN_KEY_MATERIAL_ATTRIBUTE, update\.mainKeyMaterial \?\? ""\);/);
  // The swap is draw-only: sizing and family centering still come from the saved key.
  assert.match(host, /const drawsMainKey = useMemo\(\(\) => !renderSkin && renderedKeyGroup\(skin\) !== null, \[renderSkin, skin\]\);/);
  assert.match(host, /const followMainLook = useMainKeyMaterial\(drawsMainKey \? \{ id: canonicalButton\.id, follow: true \} : undefined\);/);
  assert.match(host, /const drawnSkin = useMemo\(\(\) => \{\s*const painted = paintSkin \? paintSkin\(skin\) : skin;\s*return finishSkin \? finishSkin\(painted\) : painted;\s*\}, \[finishSkin, paintSkin, skin\]\);/);
  assert.match(host, /<ButtonSkinRenderer\s+skin=\{drawnSkin\}/);
  assert.match(host, /centerSkinInRect=\{skin !== assignedSkin \? familySkinCentering : undefined\}/);
  // Main's own hosts claim the pictures; Pop-outs, Fans and the Buttons Editor follow Main's picks inside ButtonHost.
  assert.equal((mainHost.match(/renderSkin=\{renderSkin\}/g) ?? []).length, 2);
  for (const file of [["src", "button", "ButtonSurface.tsx"], ["src", "button", "editor", "ButtonWorkspace.tsx"]]) {
    assert.doesNotMatch(read(...file), /renderSkin|useMainKeyMaterial/);
  }
});

test("Main's minimize, maximize and close look the same on Main and in the Buttons Editor", () => {
  const operations = read("src", "button", "state", "mainPageButtonOperations.ts");
  const mainPage = read("src", "pages", "main", "MainPage.tsx");
  const mainHost = read("src", "pages", "main", "MainButtonHost.tsx");
  const surfaceRenderer = read("src", "button", "ButtonRenderer.tsx");
  // One rule: the Pop control's saved skin and size, the control's symbol, 24 px white text.
  assert.match(operations, /const button = document\?\.buttons\[buttonId\("buttons-pop-selection"\)\];/);
  assert.match(operations, /entry\.groupId === "top-right-actions" && buttonId\(entry\.id\) === button\.id\);/);
  assert.match(operations, /button: \{ \.\.\.button, label: control\.label \},\s*placement: \{ \.\.\.placement, width, height, textSizeOverride: 24 \},\s*skin: pop\?\.skin \?\? getMainKeyButtonSkin\("Pop", width\)/);
  // Main reads the same Pop look and paints the symbol after its key picture.
  assert.match(mainPage, /const popLook = resolveFlowCellMainPagePopLook\(buttonDocument\);/);
  assert.match(mainPage, /skin: popLook\?\.skin \?\? getMainKeyButtonSkin\("Pop", button\.width\)/);
  assert.doesNotMatch(mainPage, /popPresentation/);
  assert.equal((mainHost.match(/mainWindowSymbolSkin\(materialRenderer\?\.\((?:source|sourceSkin)\) \?\? (?:source|sourceSkin)\)/g) ?? []).length, 2);
  assert.doesNotMatch(mainHost, /function windowSymbolSkin/);
  // Every other window (the Buttons Editor's canvas) draws them through the shared surface renderer.
  assert.match(surfaceRenderer, /resolveFlowCellMainPageWindowControl\(document, owner, saved\)/);
  assert.match(surfaceRenderer, /button=\{mainWindowControl\?\.button \?\? button\}\s*placement=\{drawnPlacement\}\s*skin=\{mainWindowControl\?\.skin \?\? skin\}\s*finishSkin=\{mainWindowControl \? mainWindowSymbolSkin : undefined\}/);
  assert.match(surfaceRenderer, /width: drawnPlacement\.width,\s*height: drawnPlacement\.height,/);
});

// Each key's frame strip is its own WebP file, loaded only where a window draws that key (like the Australian look).
function assertKeyPictureFiles(keys, folder) {
  const pattern = new RegExp(`^import \\w+ from "\\.\\./\\.\\./assets/main-key-sprites/${folder}/(k\\d{3}(?:[a-z]|-\\d+)?)\\.webp";`, "gm");
  const names = [...keys.matchAll(pattern)].map((match) => match[1]);
  assert.equal(names.length, 133);
  assert.equal(new Set(names).size, 133);
  for (const name of names) {
    const strip = readFileSync(path.join(root, "src", "assets", "main-key-sprites", folder, `${name}.webp`));
    assert.equal(strip.subarray(8, 12).toString("latin1"), "WEBP", name);
  }
  assert.match(keys, /registerBundledKeySprite\(key\.spriteUrl\)/);
  assert.doesNotMatch(keys, /data:image|UklGR/, "no key picture is written into the code");
}

test("Nordic Moss is its own Main look: forest floor base, Mossy Ground rails and its own key pictures", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const runtime = read("src", "theme", "themeRuntime.ts");
  assert.match(editor, /<option value="nordic-moss">Nordic Moss<\/option>/);
  assert.match(runtime, /import nordicMossBase from "\.\.\/assets\/backgrounds\/nordic-moss-base\.webp";/);
  assert.match(runtime, /\bmode === "nordic-moss"\s*\?\s*`url\("\$\{nordicMossBase\}"\)`/);
  assert.match(runtime, /"nordic-moss": railSlabEntries\(nordicMossBase, NORDIC_MOSS_RAIL_SLABS\)/);
  for (const railId of ["program", "panel", "buttons", "info"]) {
    assert.match(runtime, new RegExp(`"${railId}-rail": \\{ url: nordicMossRail`));
    const slab = readFileSync(path.join(root, "src", "assets", "backgrounds", `nordic-moss-rail-${railId}.webp`));
    assert.equal(slab.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(slab.subarray(8, 12).toString("latin1"), "WEBP");
  }
  const base = readFileSync(path.join(root, "src", "assets", "backgrounds", "nordic-moss-base.webp"));
  assert.equal(base.subarray(8, 12).toString("latin1"), "WEBP");
  const keys = read("src", "button", "skins", "nordicMossKeys.ts");
  assert.match(keys, /export const NORDIC_MOSS_KEYS: RenderedKeySet = \{/);
  assert.equal((keys.match(/^ {2}"k\d{3}[a-z]?": \{ sprite: "", spriteUrl: \w+,/gm) ?? []).length, 47);
  // Extra renders so keys of one width each draw their own picture (15 width-100 keys show at once).
  assert.equal((keys.match(/^ {2}"k\d{3}-\d+": \{ sprite: "", spriteUrl: \w+,/gm) ?? []).length, 86);
  assert.equal((keys.match(/^ {2}"k100(?:[a-z]|-\d+)?": /gm) ?? []).length, 20);
  assertKeyPictureFiles(keys, "nordic-moss");
  const main = read("src", "pages", "main", "MainButtonHost.tsx");
  assert.match(main, /useMainKeyMaterial\(\{ id: canonical\.id, panel: !absolute \}\)/);
  assert.match(main, /useMainKeyMaterial\(\{ id: control\.id, panel: !absolute \}\)/);
});

test("Icelandic lava sand is its own Main look with matching base, rails and keys", () => {
  const editor = read("src", "pages", "theme", "ThemeEditorPage.tsx");
  const runtime = read("src", "theme", "themeRuntime.ts");
  assert.match(editor, /<option value="icelandic-lava-sand">Icelandic lava sand<\/option>/);
  assert.match(runtime, /import icelandicLavaSandBase from "\.\.\/assets\/backgrounds\/icelandic-lava-sand-base\.webp";/);
  assert.match(runtime, /\bmode === "icelandic-lava-sand"\s*\?\s*`url\("\$\{icelandicLavaSandBase\}"\)`/);
  assert.match(runtime, /"icelandic-lava-sand": railSlabEntries\(icelandicLavaSandBase, ICELANDIC_LAVA_SAND_RAIL_SLABS\)/);
  for (const railId of ["program", "panel", "buttons", "info"]) {
    assert.match(runtime, new RegExp(`"${railId}-rail": \\{ url: icelandicLavaSandRail`));
    const slab = readFileSync(path.join(root, "src", "assets", "backgrounds", `icelandic-lava-sand-rail-${railId}.webp`));
    assert.equal(slab.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(slab.subarray(8, 12).toString("latin1"), "WEBP");
  }
  const base = readFileSync(path.join(root, "src", "assets", "backgrounds", "icelandic-lava-sand-base.webp"));
  assert.equal(base.subarray(8, 12).toString("latin1"), "WEBP");
  const keys = read("src", "button", "skins", "icelandicLavaSandKeys.ts");
  assert.match(keys, /export const ICELANDIC_LAVA_SAND_KEYS: RenderedKeySet = \{/);
  assert.equal((keys.match(/^ {2}"k\d{3}[a-z]?": \{ sprite: "", spriteUrl: \w+,/gm) ?? []).length, 47);
  // Extra renders so keys of one width each draw their own picture (15 width-100 keys show at once).
  assert.equal((keys.match(/^ {2}"k\d{3}-\d+": \{ sprite: "", spriteUrl: \w+,/gm) ?? []).length, 86);
  assert.equal((keys.match(/^ {2}"k100(?:[a-z]|-\d+)?": /gm) ?? []).length, 20);
  assertKeyPictureFiles(keys, "icelandic-lava-sand");
  const main = read("src", "pages", "main", "MainButtonHost.tsx");
  assert.match(main, /useMainKeyMaterial\(\{ id: canonical\.id, panel: !absolute \}\)/);
  assert.match(main, /useMainKeyMaterial\(\{ id: control\.id, panel: !absolute \}\)/);
});
