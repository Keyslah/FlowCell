import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText;
}

function load(path, modules = {}, globals = {}) {
  const sandbox = {
    ...globals,
    exports: {},
    require: (name) => {
      if (!(name in modules)) throw new Error(`Unexpected import: ${name}`);
      return modules[name];
    },
    console, Map, Set, Promise, Symbol, Math, Error, JSON, String, Number, Object, Array,
    setTimeout, clearTimeout, globalThis: { setTimeout, clearTimeout }
  };
  vm.runInNewContext(compile(path), sandbox);
  return sandbox.exports;
}

/** buttonWindows.ts with in-memory windows and layout registry. */
function createHarness() {
  const windows = new Map();
  const groups = new Map();
  const layoutWindows = new Map();
  const emitted = [];
  const created = [];
  const reveals = [];
  const fakeWindow = (label) => ({
    label,
    close: async () => { windows.delete(label); },
    isVisible: async () => true
  });
  class FakeWebviewWindow {
    constructor(label) {
      created.push(label);
      throw new Error(`created ${label}`);
    }
    static async getByLabel(label) { return windows.get(label) ?? null; }
  }
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const modules = {
    "@tauri-apps/api/event": {
      emit: async (name, payload) => { emitted.push({ name, payload: clone(payload) }); },
      listen: async () => () => {}
    },
    "@tauri-apps/api/window": {
      availableMonitors: async () => [], currentMonitor: async () => null, cursorPosition: async () => ({ x: 0, y: 0 }),
      getCurrentWindow: () => ({ scaleFactor: async () => 1 }), monitorFromPoint: async () => null, primaryMonitor: async () => null,
      LogicalPosition: class {}, LogicalSize: class {}, PhysicalPosition: class {}, PhysicalSize: class {}, Window: class {}
    },
    "@tauri-apps/api/webviewWindow": { WebviewWindow: FakeWebviewWindow },
    "../../lib/webviewBrowserOptions": { webviewBrowserOptions: {} },
    "../../lib/layoutSnapshots": {
      readProgramGroupWindow: (label) => groups.has(label) ? clone(groups.get(label)) : null,
      readProgramGroupWindows: () => [...groups.values()].map(clone),
      registerProgramGroupWindow: (group) => { groups.set(group.windowLabel, clone(group)); },
      unregisterProgramGroupWindow: (label) => { groups.delete(label); },
      registerLayoutWindow: (entry) => { layoutWindows.set(entry.windowLabel, entry); },
      unregisterLayoutWindow: (label) => { layoutWindows.delete(label); },
      writeRegisteredLayoutWindowSnapshotBounds: () => {}
    },
    "../../lib/tauri": {
      registerScopedWindowTopmost: async () => [],
      refreshScopedWindowTopmost: async (label, reveal) => { reveals.push({ label, reveal }); },
      setHostWindowTopmost: async () => {},
      unregisterScopedWindowTopmost: async () => {}
    },
    "../../lib/safeTauriUnlisten.js": { makeSafeTauriUnlisten: (stop) => stop },
    "../../lib/windowContext": { buildWindowContextUrl: () => "index.html", BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION: 1 },
    "./buttonWindowGeometry": {
      confineButtonWindowBoundsToWorkArea: (bounds) => bounds,
      isUsableButtonWindowBounds: (bounds) => Boolean(bounds && bounds.Width > 0 && bounds.Height > 0),
      rehomeOffscreenButtonContentBounds: (bounds) => bounds,
      resolveButtonWebviewPixelRatio: () => 1,
      resolveFixedButtonCanvasBounds: (bounds) => bounds,
      resolveTargetButtonWebviewPixelRatio: () => 1
    },
    "./pendingWindowOpen": load("../src/button/windows/pendingWindowOpen.ts"),
    "./managedWindowLifecycle": load("../src/button/windows/managedWindowLifecycle.ts")
  };
  const api = load("../src/button/windows/buttonWindows.ts", modules, { window: { devicePixelRatio: 1 } });
  const bounds = { Left: 100, Top: 100, Width: 200, Height: 120 };
  const groupLabel = api.buildButtonProgramGroupWindowLabel("Blender", "0:0:1920:1040");
  const popoutLabel = api.buildButtonPopoutWindowLabel({ popoutUnitId: "unit-1" });
  const fanLabel = api.buildButtonFanWindowLabel("owner-f");
  groups.set(groupLabel, {
    windowLabel: groupLabel, programName: "Blender", monitorKey: "0:0:1920:1040",
    entries: [
      { kind: "button-popout", programName: "Blender", popoutUnitId: "unit-1", bounds },
      { kind: "button-fan", programName: "Blender", fanSetupId: "setup-f", panelOwnerButtonId: "owner-f", ownerButtonId: "owner-f", bounds }
    ]
  });
  windows.set(groupLabel, fakeWindow(groupLabel));
  return {
    api, windows, groups, emitted, created, reveals, bounds, groupLabel, popoutLabel, fanLabel,
    entry: (index) => groups.get(groupLabel).entries[index],
    openIndividual: (label) => windows.set(label, fakeWindow(label))
  };
}

test("a grouped Pop-out's hotkey toggles it inside its program window instead of opening a duplicate", async () => {
  const h = createHarness();
  await h.api.toggleButtonPopoutWindow({ programName: "Blender", popoutUnitId: "unit-1" });
  assert.equal(h.entry(0).hidden, true);
  assert.deepEqual(h.created, []);
  const update = h.emitted.at(-1);
  assert.equal(update.payload.windowLabel, h.groupLabel);
  assert.equal(update.payload.context.kind, "button-program-group");
  assert.equal(update.payload.context.entries[0].hidden, true);
  assert.equal(update.payload.context.entries[1].hidden, undefined, "other grouped units stay on screen");

  await h.api.toggleButtonPopoutWindow({ programName: "Blender", popoutUnitId: "unit-1" });
  assert.equal(h.entry(0).hidden, undefined, "reopening keeps its saved place");
  assert.deepEqual(h.entry(0).bounds, h.bounds);
  assert.deepEqual(h.created, []);
  assert.deepEqual(h.reveals.at(-1), { label: h.groupLabel, reveal: true });
});

test("grouped Fans open and close inside their program window", async () => {
  const h = createHarness();
  await h.api.closeButtonFanWindow("owner-f");
  assert.equal(h.entry(1).hidden, true);
  await h.api.openButtonFanWindow({
    programName: "Blender", panelName: "Tools", fanSetupId: "setup-f", panelOwnerButtonId: "owner-f", collapsedBounds: h.bounds
  });
  assert.equal(h.entry(1).hidden, undefined);
  assert.deepEqual(h.created, []);
});

test("an individual copy of a grouped unit is closed when the unit is shown in its group", async () => {
  const h = createHarness();
  h.openIndividual(h.popoutLabel);
  await h.api.openButtonPopoutWindow({ programName: "Blender", popoutUnitId: "unit-1", bounds: h.bounds });
  assert.equal(h.windows.has(h.popoutLabel), false);
  assert.equal(h.windows.has(h.groupLabel), true);
  assert.deepEqual(h.created, []);
});

test("drafts, ungrouped units and closed group windows still use individual windows", async () => {
  const h = createHarness();
  await assert.rejects(
    h.api.openButtonPopoutWindow({ programName: "Blender", popoutUnitId: "unit-1", draftSessionId: "draft-1", bounds: h.bounds, reveal: false }),
    /created button-popout-/
  );
  await assert.rejects(
    h.api.openButtonPopoutWindow({ programName: "Blender", popoutUnitId: "unit-2", bounds: h.bounds, reveal: false }),
    /created button-popout-/
  );
  h.windows.delete(h.groupLabel);
  await assert.rejects(
    h.api.openButtonPopoutWindow({ programName: "Blender", popoutUnitId: "unit-1", bounds: h.bounds, reveal: false }),
    /created button-popout-/
  );
  assert.equal(h.created.length, 3);
  assert.equal(h.entry(0).hidden, undefined);
});

test("a grouped settings-backed Pop-out opens, toggles and hides inside its program window by its draft session", async () => {
  const h = createHarness();
  const sessionId = "main-open-pop:owner-files:files";
  h.groups.get(h.groupLabel).entries.push({
    kind: "button-popout", programName: "Blender", popoutUnitId: "pop-unit-files", ownerButtonId: "owner-files", bounds: h.bounds,
    settingsBacked: { draftSessionId: sessionId, panelOwnerButtonId: "owner-files", settingsPath: "C:/Pop/Files.json", choiceId: "files" }
  });
  const label = h.api.buildButtonPopoutWindowLabel({ popoutUnitId: "pop-unit-files", ownerButtonId: "owner-files" });
  const open = (draftSessionId) => h.api.openButtonPopoutWindow({
    programName: "Blender", popoutUnitId: "pop-unit-files", ownerButtonId: "owner-files", draftSessionId, bounds: h.bounds, reveal: false,
    settingsBackedLayout: { panelOwnerButtonId: "owner-files", settingsPath: "C:/Pop/Files.json", choiceId: "files" }
  });

  assert.equal(await h.api.findProgramGroupWindowLabelFor(label, sessionId), h.groupLabel);
  assert.equal(await h.api.findProgramGroupWindowLabelFor(label, "editor-draft"), null, "another session is not this entry");
  assert.equal(await h.api.findProgramGroupWindowLabelFor(label), null, "a canonical open is not this entry");

  assert.equal(await h.api.hideShownProgramGroupEntry(label, sessionId), true);
  assert.equal(h.entry(2).hidden, true);
  assert.equal(await h.api.hideShownProgramGroupEntry(label, sessionId), false, "a hidden entry is not toggled twice");
  await open(sessionId);
  assert.equal(h.entry(2).hidden, undefined, "Main's open shows it in the group");
  assert.deepEqual(h.created, [], "no individual window for a grouped settings-backed Pop");

  await h.api.toggleButtonPopoutWindow({ programName: "Blender", popoutUnitId: "pop-unit-files", ownerButtonId: "owner-files", draftSessionId: sessionId });
  assert.equal(h.entry(2).hidden, true);
  assert.equal(h.entry(0).hidden, undefined, "other grouped units stay on screen");
  await assert.rejects(open("editor-draft"), /created button-popout-/, "an Editor draft keeps its own window");
});
