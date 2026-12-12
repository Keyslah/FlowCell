import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { deriveBindsPanelButtonScope } from "./.compiled-button-system/lib/bindsButtonScope.js";
import { deriveBindsPanelMacroScope } from "./.compiled-button-system/lib/bindsMacroScope.js";
import { formatShortcutForDisplay, parseShortcutInput, shortcutFromKeyboardEvent } from "./.compiled-button-system/lib/bindings.js";
import {
  buildShortcutPickerOptions, computeAvailableShortcutChoices, formatBoundShortcut,
  UNBOUND_SHORTCUT_LABEL, validateShortcutInput
} from "./.compiled-button-system/lib/shortcutProfiles.js";

const button = (id, label) => ({ id, label, kind: "script", target: `${id}.py` });
const workspace = {
  programs: [
    { name: "Blender", programTabId: 3, panels: [
      { name: "Tools", buttons: [button("tool", "Tool Button")] },
      { name: "Collections", buttons: [button("collection", "Collection Button")] }
    ] },
    { name: "Windows", programTabId: 2, panels: [
      { name: "Startup", buttons: [button("startup", "Startup Button")] }
    ] }
  ],
  macros: [
    { id: "tool-macro", label: "Tool Macro", programName: "Blender", panelName: "Tools" },
    { id: "collection-macro", label: "Collection Macro", programName: "Blender", panelName: "Collections" },
    { id: "startup-macro", label: "Startup Macro", programName: "Windows", panelName: "Startup" }
  ],
  bindings: { scriptBindings: [], actionHotkeys: {} }, shortcutProfiles: [], warnings: []
};

function renderHarness() {
  const source = readFileSync(new URL("../src/pages/binds/BindsWindowPage.tsx", import.meta.url), "utf8");
  const parsed = ts.createSourceFile("BindsWindowPage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "BindsWindowPage");
  const helpers = parsed.statements.filter(node => ts.isFunctionDeclaration(node) &&
    ["formatErrorMessage", "findProgram", "findPanel", "findButton", "reconcileSelection"].includes(node.name?.text))
    .map(node => node.getText(parsed)).join("\n");
  const states = [workspace, { programName: "Blender", panelName: "Tools", buttonId: "tool" }, "button", "", "Control + Shift + Alt + 1"];
  const refs = [];
  const saves = [];
  let stateIndex = 0, refIndex = 0;
  const env = {
    React: { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }) },
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = initial;
      return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
    },
    useRef(initial) {
      const index = refIndex++;
      if (!refs[index]) refs[index] = { current: index === 4 ? true : initial };
      return refs[index];
    },
    useMemo: callback => callback(), useCallback: callback => callback, useEffect: () => {},
    deriveBindsPanelButtonScope, deriveBindsPanelMacroScope,
    formatShortcutForDisplay, parseShortcutInput, shortcutFromKeyboardEvent,
    buildShortcutPickerOptions, computeAvailableShortcutChoices, formatBoundShortcut,
    UNBOUND_SHORTCUT_LABEL, validateShortcutInput,
    saveBindShortcut: async args => { saves.push({ kind: "button", ...args }); return { message: "Bind saved" }; },
    saveMacroShortcut: async args => { saves.push({ kind: "macro", ...args }); return { message: "Bind saved" }; },
    saveProgramActionShortcut: async () => { throw new Error("unexpected action"); },
    loadBindsWorkspace: async () => workspace,
    window: { setTimeout: callback => callback() }
  };
  const componentText = component.getText(parsed).replace(/^export default\s+/, "");
  const compiled = ts.transpileModule(`${helpers}\nreturn (${componentText});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }
  }).outputText;
  const renderComponent = new Function(...Object.keys(env), compiled)(...Object.values(env));
  return {
    saves,
    render() { stateIndex = 0; refIndex = 0; return renderComponent({ context: {} }); }
  };
}

function nodes(node) {
  if (!node || typeof node !== "object") return [];
  return [node, ...node.children.flatMap(nodes)];
}
function text(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node !== "object") return String(node);
  return node.children.map(text).join("");
}
function control(tree, label) {
  const field = nodes(tree).find(node => node.type === "label" && text(node.children[0]) === label);
  return nodes(field).find(node => node.type === "select");
}
function targetNames(tree) {
  const table = nodes(tree).find(node => node.props["aria-label"] === "Current panel binds");
  return nodes(table).filter(node => node.type === "button" && node.props.role === "row")
    .map(node => text(node.children[0]));
}
function bind(tree) {
  nodes(tree).find(node => node.type === "button" && text(node) === "Bind").props.onClick();
  return new Promise(resolve => setImmediate(resolve));
}

test("Binds lists and binds only the selected panel in Button and Macro modes", async () => {
  const h = renderHarness();
  let tree = h.render();
  assert.deepEqual(targetNames(tree), ["Tool Button"]);
  assert.equal(nodes(tree).some(node => node.type === "h2" && /^Global /.test(text(node))), false);
  control(tree, "Panel").props.onChange({ target: { value: "Collections" } });
  tree = h.render();
  assert.deepEqual(targetNames(tree), ["Collection Button"]);
  await bind(tree);
  assert.equal(h.saves[0].target, "collection.py");
  assert.equal(h.saves[0].shortcut, "^+!1");

  tree = h.render();
  control(tree, "Target").props.onChange({ target: { value: "macro" } });
  tree = h.render();
  assert.deepEqual(targetNames(tree), ["Collection Macro"]);
  await bind(tree);
  assert.equal(h.saves[1].actionId, "collection-macro");
  assert.equal(h.saves[1].shortcut, "^+!1");
  control(h.render(), "Program").props.onChange({ target: { value: "Windows" } });
  tree = h.render();
  assert.deepEqual(targetNames(tree), ["Startup Macro"]);
  assert.equal(text(tree).includes("Global Macros"), false);
});
