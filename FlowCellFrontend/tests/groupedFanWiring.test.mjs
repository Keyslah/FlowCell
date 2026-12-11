import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function compile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
}

function groupedGeometry(entry) {
  const { Left: left, Top: top, Width: width, Height: height } = entry.bounds;
  return { style: { left, top, width, height }, surfaceEnvelope: { x: 0, y: 0, width, height }, surfaceScale: 1, themePlacements: [] };
}

function createHarness(options = {}) {
  const helper = { exports: {} };
  vm.runInNewContext(compile("../src/button/group/groupedFanState.ts"), helper);
  const slots = [];
  const effects = [];
  const keyHandlers = new Map();
  const timers = new Map();
  let hook = 0;
  let timerId = 0;
  let nativeSnapshot;
  let nativeHitboxes;
  let executions = 0;
  let styles = {};
  let draftRequests = [];
  const react = {
    useCallback(fn) { hook++; return fn; },
    useRef(value) { const index = hook++; return slots[index] ??= { current: value }; },
    useState(value) {
      const index = hook++;
      if (!(index in slots)) slots[index] = typeof value === "function" ? value() : value;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useMemo(factory) { hook++; return factory(); },
    useEffect(fn) { const index = hook++; if (!(index in slots)) { slots[index] = true; effects.push(fn); } }
  };
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const document = {
    fanSetups: {
      a: { id: "a", openRule: "hover", closeRule: "hover-out", pinnedDefault: false, animation: { spinEnabled: options.animated === true } },
      b: { id: "b", openRule: "click", closeRule: "hover-out", pinnedDefault: false },
      c: { id: "c", openRule: "hover", closeRule: "hover-out", pinnedDefault: true }
    },
    popoutUnits: { p: { id: "p", kind: "regular", surfaceId: "surface-p", ownerPlacementId: "placement-p", ownerButtonId: "owner-p", interactionMode: "fan", openRule: "hover", closeRule: "hover-out", pinnedDefault: false, fanAnimation: { spinEnabled: options.animated === true } } },
    placements: { "placement-p": { id: "placement-p", surfaceId: "surface-p", buttonId: "owner-p" } }
  };
  const context = { programName: "Blender", entries: [
    { kind: "button-fan", fanSetupId: "a", bounds: { Left: 0, Top: 0, Width: 100, Height: 50 } },
    { kind: "button-fan", fanSetupId: "b", bounds: { Left: 200, Top: 0, Width: 100, Height: 50 } },
    { kind: "button-popout", popoutUnitId: "p", displayMode: "collapsed", bounds: { Left: 400, Top: 0, Width: 100, Height: 50 } },
    { kind: "button-fan", fanSetupId: "c", hidden: true, bounds: { Left: 600, Top: 0, Width: 100, Height: 50 } },
    ...(options.entries ?? [])
  ] };
  const fakeWindow = {
    setTimeout(fn) { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(name, fn) { keyHandlers.set(name, fn); },
    removeEventListener(name) { keyHandlers.delete(name); }
  };
  const modules = {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "../runtime/ButtonRuntimeAdapter": { executeButtonRecord: async () => { executions++; } },
    "../windows/useButtonWindowDocument": { useButtonWindowDocument: () => ({ document, loading: false, error: null }) },
    "./useGroupedDraftDocuments": {
      useGroupedDraftDocuments: (sessionIds, canonical) => {
        assert.equal(canonical, document, "drafts merge over the canonical document");
        draftRequests = sessionIds;
        return options.drafts ?? {};
      }
    },
    "@tauri-apps/api/window": { getCurrentWindow: () => ({ label: "button-program-group-test", setFocus: async () => {} }) },
    "../windows/useFixedButtonCanvas": { useFixedButtonCanvasMetrics: () => ({ left: 0, top: 0, scaleFactor: 1, ready: true }) },
    "../windows/useNativeButtonHitboxes": { useNativeButtonHitboxes: (args) => { nativeHitboxes = args; } },
    "../../lib/nativeKeyState": { listenNativeInputSnapshots: (fn) => { nativeSnapshot = fn; return Promise.resolve(() => {}); } },
    "../runtime/toolSetOwnerHotkeyBridge": { resolveToolSetOwnerActivationTarget: () => ({}) },
    "../windows/buttonWindows": {
      openButtonPopoutWindow: async () => {},
      // Resolves synchronously so the harness's next render already has its canvas.
      applyCurrentButtonCanvasForContentBounds: () => ({
        then(resolve) { resolve({ bounds: null, scaleFactor: 1, monitorWorkArea: null }); return { catch() {} }; }
      }),
      buildButtonProgramGroupWindowLabel: () => "button-program-group-test",
      listenForButtonWindowContextUpdates: async () => () => {}
    },
    "../../lib/tauri": { setButtonFanExpanded: async () => {} },
    "../windows/useProgramPopoutThemeScreenRange": { useProgramPopoutThemeScreenRange: () => undefined },
    "../windows/programPopoutThemeScreenRange": {
      mergeProgramPopoutThemeWindowRanges: () => undefined,
      programPopoutThemeProgramKey: (name) => name.toLowerCase(),
      programPopoutThemeWindowRange: () => undefined
    },
    "../fan/buttonFanMotion": { enabledButtonFanMotionStyles: (animation) => animation?.spinEnabled ? ["spin"] : [] },
    "./groupedWindowGeometry": {
      resolveGroupedFanGeometry: ({ entry }) => groupedGeometry(entry),
      resolveGroupedPopoutGeometry: ({ entry }) => groupedGeometry(entry),
      groupedGeometryPhysicalBounds: ({ style }) => ({ Left: style.left, Top: style.top, Width: style.width, Height: style.height })
    },
    "../popout/ButtonPopoutRenderer": { default: "pop" },
    "../fan/ButtonFanRenderer": { default: "fan" },
    "./groupedFanState": helper.exports,
    "./buttonProgramGroupWindow.css": {}
  };
  const sandbox = { exports: {}, require: (name) => {
    if (!(name in modules)) throw new Error(`Unexpected import: ${name}`);
    return modules[name];
  }, window: fakeWindow, console, Map, Set };
  vm.runInNewContext(compile("../src/button/group/ButtonProgramGroupWindowPage.tsx"), sandbox);
  const component = sandbox.exports.default;
  function render() {
    hook = 0;
    let page = component({ context });
    if (effects.length) {
      // First mount: run its effects (canvas sizing), then draw with their state.
      while (effects.length) effects.shift()();
      hook = 0;
      page = component({ context });
    }
    for (const section of page.props.children) {
      const { left, top, width, height } = section.props.style;
      const id = section.props.children.props.setup?.id ?? section.props.children.props.unit.id;
      section.props.ref({
        contains: (target) => target?.groupedEntryId === id,
        getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height })
      });
    }
    const id = (section) => section.props.children.props.setup?.id ?? section.props.children.props.unit.id;
    styles = Object.fromEntries(page.props.children.map((section) => [id(section), section.props.style]));
    return Object.fromEntries(page.props.children.map((section) => [id(section), section.props.children.props]));
  }
  return {
    render,
    runTimers() { const pending = [...timers.values()]; timers.clear(); pending.forEach((fn) => fn()); },
    move(x, y) { nativeSnapshot({ x, y, spaceDown: false, primaryButtonDown: false }); },
    hoverNative(id) { nativeHitboxes.onButtonHoverChange(id ? { groupedEntryId: id } : null); },
    escape() { keyHandlers.get("keydown")?.({ key: "Escape" }); },
    styles: () => styles,
    executions: () => executions,
    canonical: document,
    draftRequests: () => draftRequests
  };
}

test("late leave from one Fan button cannot close while another button is hovered", () => {
  const h = createHarness();
  let fans = h.render();
  h.hoverNative("a");
  fans.a.onHoverStart();
  fans = h.render();
  assert.equal(fans.a.expanded, true);
  // Native hit testing reports the next button, then the old button emits leave.
  h.hoverNative("a");
  fans.a.onHoverStart();
  fans.a.onHoverEnd();
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.expanded, true, "Fan stays open over another one of its buttons");
  h.hoverNative(null);
  fans.a.onHoverEnd();
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.expanded, false, "Fan closes after the pointer actually leaves");
});

test("hover-out waits for the opening animation before closing", () => {
  const h = createHarness({ animated: true });
  let fans = h.render();
  fans.a.onHoverStart();
  fans = h.render();
  assert.equal(fans.a.motionPhase, "opening");
  const openingSequence = fans.a.motionSequence;
  h.hoverNative(null);
  fans.a.onHoverEnd();
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.motionPhase, "opening", "the 140 ms close delay cannot interrupt opening");
  assert.equal(fans.a.expanded, true);
  fans.a.onMotionComplete("opening", openingSequence);
  fans = h.render();
  assert.equal(fans.a.motionPhase, "resting", "opening finishes before closing begins");
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.motionPhase, "closing", "a Fan left alone may close after opening");
  fans.a.onMotionComplete("closing", fans.a.motionSequence);
  fans = h.render();
  assert.equal(fans.a.expanded, false);
});

test("returning to a Fan during opening cancels the deferred close", () => {
  const h = createHarness({ animated: true });
  let fans = h.render();
  fans.a.onHoverStart();
  fans = h.render();
  const sequence = fans.a.motionSequence;
  h.hoverNative(null);
  fans.a.onHoverEnd();
  h.runTimers();
  fans = h.render();
  h.hoverNative("a");
  fans.a.onHoverStart();
  fans.a.onMotionComplete("opening", sequence);
  fans = h.render();
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.expanded, true);
  assert.equal(fans.a.motionPhase, "resting");
});

test("pinning while a Fan opens cancels the deferred hover-out close", () => {
  const h = createHarness({ animated: true });
  let fans = h.render();
  fans.a.onHoverStart();
  fans = h.render();
  const sequence = fans.a.motionSequence;
  h.hoverNative(null);
  fans.a.onHoverEnd();
  h.runTimers();
  fans = h.render();
  fans.a.onOwnerActivate();
  fans = h.render();
  fans.a.onMotionComplete("opening", sequence);
  fans = h.render();
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.expanded, true);
  assert.equal(fans.a.motionPhase, "resting");
});

test("a Pop-out Fan also finishes opening before hover-out can close it", () => {
  const h = createHarness({ animated: true });
  let pop = h.render().p;
  pop.onHoverStart();
  pop = h.render().p;
  assert.equal(pop.motionPhase, "opening");
  const sequence = pop.motionSequence;
  pop.onHoverEnd();
  h.runTimers();
  pop = h.render().p;
  assert.equal(pop.motionPhase, "opening");
  pop.onMotionComplete("opening", sequence);
  pop = h.render().p;
  h.runTimers();
  pop = h.render().p;
  assert.equal(pop.motionPhase, "closing");
});

test("grouped Fan handlers pin independently, respect hover rules, and prevent instant reopening", () => {
  const h = createHarness();
  let fans = h.render();
  assert.equal(fans.c, undefined, "a grouped unit closed by its toggle is not drawn");
  assert.equal(fans.a.expanded, false);
  fans.a.onHoverStart();
  fans = h.render();
  assert.equal(fans.a.expanded, true);
  fans.a.onOwnerActivate();
  fans = h.render();
  fans.a.onHoverEnd();
  h.runTimers();
  fans = h.render();
  assert.equal(fans.a.expanded, true, "pinned Fan remains open after hover-out");
  fans.b.onHoverStart();
  fans = h.render();
  assert.equal(fans.b.expanded, false, "click-only Fan does not open on hover");
  fans.b.onOwnerActivate();
  fans = h.render();
  assert.equal(fans.b.expanded, true);
  assert.ok(h.styles().b.zIndex > h.styles().a.zIndex, "the latest opened Fan draws above the others");
  fans.a.onOwnerActivate();
  fans = h.render();
  assert.equal(fans.a.expanded, false);
  assert.equal(fans.b.expanded, true, "other Fan remains pinned");
  fans.a.onHoverStart();
  fans = h.render();
  assert.equal(fans.a.expanded, false, "remount hover does not reopen a just-unpinned Fan");
  h.move(150, 100);
  fans.a.onHoverStart();
  fans = h.render();
  assert.equal(fans.a.expanded, true, "a real departure allows hover-open again");
  h.escape();
  fans = h.render();
  assert.equal(fans.a.expanded, false);
  assert.equal(fans.b.expanded, false);
  assert.equal(h.executions(), 0, "Fan-owner clicks must not execute scripts");
});

test("grouped authored Pop-out Fan pins on click and closes on second click", () => {
  const h = createHarness();
  let entries = h.render();
  assert.equal(entries.p.displayMode, "collapsed");
  entries.p.onHoverStart();
  entries = h.render();
  assert.equal(entries.p.displayMode, "expanded");
  entries.p.onOwnerActivate({ id: "owner-p", role: "single-script" });
  entries = h.render();
  entries.p.onHoverEnd();
  h.runTimers();
  entries = h.render();
  assert.equal(entries.p.displayMode, "expanded");
  entries.p.onOwnerActivate({ id: "owner-p", role: "single-script" });
  entries = h.render();
  assert.equal(entries.p.displayMode, "collapsed");
  assert.equal(h.executions(), 0);
});

test("a grouped settings-backed Pop-out draws from its own draft session, not canonical state", () => {
  const files = { id: "files", kind: "regular", surfaceId: "surface-files", interactionMode: "pop", openRule: "toggle", closeRule: "escape", pinnedDefault: false };
  const draft = { fanSetups: {}, popoutUnits: { files }, placements: {} };
  const settingsBacked = (choiceId) => ({
    draftSessionId: `main-open-pop:owner-files:${choiceId}`, panelOwnerButtonId: "owner-files", settingsPath: "C:/Pop/Files.json", choiceId
  });
  const h = createHarness({
    entries: [
      { kind: "button-popout", popoutUnitId: "files", displayMode: "expanded", settingsBacked: settingsBacked("files"), bounds: { Left: 800, Top: 0, Width: 100, Height: 50 } },
      { kind: "button-popout", popoutUnitId: "layers", displayMode: "expanded", settingsBacked: settingsBacked("layers"), bounds: { Left: 900, Top: 0, Width: 100, Height: 50 } }
    ],
    drafts: { "main-open-pop:owner-files:files": draft }
  });
  const entries = h.render();
  assert.deepEqual([...h.draftRequests()], ["main-open-pop:owner-files:files", "main-open-pop:owner-files:layers"]);
  assert.equal(entries.files.document, draft, "the Pop renders Main's draft for its settings file");
  assert.equal(entries.files.unit, files);
  assert.equal(entries.p.document, h.canonical, "canonical Pops still render canonical state");
  assert.equal(entries.layers, undefined, "a Pop whose draft has not arrived is not drawn from canonical state");
});
