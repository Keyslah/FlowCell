import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function loadModule(path, imports, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: (name) => {
    if (!(name in imports)) throw new Error(`Unexpected import ${name}`);
    return imports[name];
  }, ...globals });
  return exports;
}

function createStoreHarness() {
  const slots = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (update) => { slots[index] = typeof update === "function" ? update(slots[index]) : update; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback(fn) { cursor++; return fn; },
    useMemo(fn) { cursor++; return fn(); }
  };
  const { useButtonEditorStore } = loadModule("../src/button/state/ButtonEditorStore.ts", {
    react,
    "./buttonDefaults": { cloneButtonDocument: structuredClone },
    "../windows/buttonConfiguredInputs": { withCanonicalButtonInputs: (draft) => draft }
  });
  let navigation = null;
  const render = () => { cursor = 0; return useButtonEditorStore({ value: "initial", revision: 1 }, () => navigation); };
  render.navigate = (next) => { navigation = next; };
  return render;
}

test("Undo and Redo restore both the draft and the selected settings file", () => {
  const render = createStoreHarness();
  let store = render();
  store.rememberSettingsFile("panel", "saved.json");
  store = render();
  store.transact((draft) => { draft.value = "loaded"; }, {
    label: "Load settings", settingsFilePath: { surfaceId: "panel", path: "loaded.json" }
  });
  store = render();
  assert.equal(store.draft.value, "loaded");
  assert.equal(store.settingsFilePaths.panel, "loaded.json");
  assert.equal(store.canUndo, true);
  store.undo();
  store = render();
  assert.equal(store.draft.value, "initial");
  assert.equal(store.settingsFilePaths.panel, "saved.json");
  assert.equal(store.canRedo, true);
  store.redo();
  store = render();
  assert.equal(store.draft.value, "loaded");
  assert.equal(store.settingsFilePaths.panel, "loaded.json");
  store.undo();
  store = render();
  store.transact((draft) => { draft.value = "new change"; }, { label: "Change" });
  assert.equal(render().canRedo, false);
});

test("a scoped save keeps the saved contents and file association through older history", () => {
  const render = createStoreHarness();
  let store = render();
  store.transact((draft) => { draft.value = "first"; }, { label: "First" });
  store = render();
  store.transact((draft) => { draft.value = "second"; }, { label: "Second" });
  store = render();
  store.acceptScopedSaved({ value: "saved", revision: 2 }, (draft, saved) => { draft.savedPart = saved.value; });
  store.rememberSettingsFile("panel", "newly-saved.json");
  store = render();
  store.undo();
  store = render();
  assert.equal(store.draft.value, "first");
  assert.equal(store.draft.savedPart, "saved");
  assert.equal(store.draft.revision, 2);
  assert.equal(store.settingsFilePaths.panel, "newly-saved.json");
});

test("editing after Undo starts a new history entry even for the same coalescing key", () => {
  const render = createStoreHarness();
  let store = render();
  store.transact((draft) => { draft.value = "one"; }, { label: "Move", coalesceKey: "move" });
  store = render();
  store.transact((draft) => { draft.value = "two"; }, { label: "Other" });
  store = render();
  store.undo();
  store = render();
  store.transact((draft) => { draft.value = "three"; }, { label: "Move", coalesceKey: "move" });
  store = render();
  store.undo();
  assert.equal(render().draft.value, "one");
});

test("Undo and Redo restore the surface and button selection across a loaded setup", () => {
  const render = createStoreHarness();
  const before = { programName: "Windows", panelName: "Test", surfaceId: "old-pop", focusedPlacementId: "old-button", selectedPlacementIds: ["old-button"] };
  const after = { programName: "Windows", panelName: "Test", surfaceId: "new-pop", focusedPlacementId: "new-button", selectedPlacementIds: ["new-button"] };
  render.navigate(before);
  let store = render();
  store.transact((draft) => { draft.value = "loaded"; }, { label: "Load settings" });
  render.navigate(after);
  store = render();
  store.undo();
  store = render();
  assert.equal(store.historyNavigation.selection.surfaceId, "old-pop");
  assert.equal(store.historyNavigation.selection.focusedPlacementId, "old-button");
  render.navigate(before);
  store.redo();
  store = render();
  assert.equal(store.historyNavigation.selection.surfaceId, "new-pop");
  assert.equal(store.historyNavigation.selection.focusedPlacementId, "new-button");
});

test("history shortcuts leave text editing and unrelated key combinations alone", () => {
  class FakeElement { constructor(editable) { this.editable = editable; } closest() { return this.editable ? this : null; } }
  const { buttonEditorHistoryShortcut } = loadModule("../src/button/editor/buttonEditorHistoryKeys.ts", {}, { Element: FakeElement });
  const event = (overrides = {}) => ({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false,
    defaultPrevented: false, isComposing: false, target: new FakeElement(false), ...overrides });
  assert.equal(buttonEditorHistoryShortcut(event()), "undo");
  assert.equal(buttonEditorHistoryShortcut(event({ shiftKey: true })), "redo");
  assert.equal(buttonEditorHistoryShortcut(event({ key: "y" })), "redo");
  assert.equal(buttonEditorHistoryShortcut(event({ target: new FakeElement(true) })), null);
  assert.equal(buttonEditorHistoryShortcut(event({ isComposing: true })), null);
  assert.equal(buttonEditorHistoryShortcut(event({ altKey: true })), null);
  assert.equal(buttonEditorHistoryShortcut(event({ key: "x" })), null);
});
