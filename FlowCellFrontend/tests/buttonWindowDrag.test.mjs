import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Exercise the real, platform-independent drag code without a live desktop.
const source = readFileSync(new URL("../src/button/windows/buttonWindowDrag.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText;
const {
  buttonWindowDragPointerFromClient,
  captureButtonWindowDragSetup,
  trackButtonWindowDrag,
  withButtonWindowDragTimeout
} = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

function snapshot(x, y, primaryButtonDown) {
  return { x, y, primaryButtonDown };
}

async function track(snapshots, initialPointer = { x: 100, y: 100 }) {
  const remaining = [...snapshots];
  const positions = [];
  await trackButtonWindowDrag({
    initialPointer,
    readSnapshot: async () => {
      assert.ok(remaining.length, "drag consumed more snapshots than expected");
      return remaining.shift();
    },
    onPosition: async (point) => positions.push(point),
    pollMs: 0
  });
  assert.equal(remaining.length, 0);
  return positions;
}

test("press coordinates stay anchored before setup, including scaled multi-monitor coordinates", async () => {
  const press = buttonWindowDragPointerFromClient({
    clientX: 20, clientY: 40, canvasLeft: -1200, canvasTop: 200, scaleFactor: 1.5
  });
  assert.deepEqual(press, { x: -1170, y: 260 });
  // Setup completed after release: the very first snapshot is already mouse-up.
  assert.deepEqual(await track([snapshot(-1100, 300, false)], press), [{ x: -1100, y: 300 }]);
});

test("release position is applied even when it differs from the last held position", async () => {
  assert.deepEqual(await track([
    snapshot(140, 120, true),
    snapshot(160, 130, false)
  ]), [{ x: 140, y: 120 }, { x: 160, y: 130 }]);
});

test("release during delayed setup is retained when the mouse moves afterward", async () => {
  let finishSetup, released;
  const setup = new Promise((resolve) => { finishSetup = resolve; });
  const sawRelease = new Promise((resolve) => { released = resolve; });
  const snapshots = [snapshot(120, 100, true), snapshot(150, 100, false), snapshot(250, 100, false)];
  const release = captureButtonWindowDragSetup({
    prepare: () => setup,
    readSnapshot: async () => {
      const value = snapshots.shift();
      if (value?.primaryButtonDown === false) released();
      return value;
    },
    pollMs: 0,
    operationTimeoutMs: 1000
  });
  await sawRelease;
  finishSetup();
  assert.deepEqual(await release, snapshot(150, 100, false));
  assert.deepEqual(snapshots, [snapshot(250, 100, false)]);
});

test("missing and invalid cursor samples retain the last valid position", async () => {
  assert.deepEqual(await track([
    snapshot(140, 120, true), null, snapshot(NaN, 0, true),
    snapshot(145, 122, true), null, snapshot(160, 130, false)
  ]), [{ x: 140, y: 120 }, { x: 145, y: 122 }, { x: 160, y: 130 }]);
});

test("repeated missing input fails rather than leaving a drag running indefinitely", async () => {
  let reads = 0;
  await assert.rejects(trackButtonWindowDrag({
    initialPointer: { x: 0, y: 0 },
    readSnapshot: async () => { reads++; return null; },
    onPosition: async () => assert.fail("missing input must not move the window"),
    maxMissingSnapshots: 3,
    pollMs: 0
  }), /Could not read the pointer/);
  assert.equal(reads, 3);
});

test("a stuck input read or position update times out so caller cleanup can run", async () => {
  for (const stuckOperation of ["read", "update"]) {
    let cleanedUp = false;
    const run = async () => {
      try {
        await trackButtonWindowDrag({
          initialPointer: { x: 0, y: 0 },
          readSnapshot: () => stuckOperation === "read"
            ? new Promise(() => {}) : Promise.resolve(snapshot(10, 10, true)),
          onPosition: () => new Promise(() => {}),
          operationTimeoutMs: 10,
          pollMs: 0
        });
      } finally {
        cleanedUp = true;
      }
    };
    await assert.rejects(run(), /timed out/);
    assert.equal(cleanedUp, true, `${stuckOperation} must not prevent drag cleanup`);
  }
});

test("a stuck setup or final operation is bounded, and settled operations preserve their values", async () => {
  await assert.rejects(withButtonWindowDragTimeout(new Promise(() => {}), 10), /timed out/);
  assert.equal(await withButtonWindowDragTimeout(Promise.resolve("done"), 10), "done");
  await assert.rejects(withButtonWindowDragTimeout(Promise.reject(new Error("failed")), 10), /failed/);
});

test("hit testing resumes after a stalled geometry transition without changing its marker", () => {
  const source = readFileSync(new URL("../src/button/windows/useNativeButtonHitboxes.ts", import.meta.url), "utf8");
  const start = source.indexOf("    const geometryTransitionBlocksHitTest = ");
  const end = source.indexOf("    const refreshInventory", start);
  assert.ok(start >= 0 && end > start, "hit-test transition guard must be available");
  const code = ts.transpileModule(source.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  let now = 0, active = true, transitionBlockedSince = null;
  const check = new Function("Date", "isButtonWindowGeometryTransitionActive", "state", `
    let transitionBlockedSince = state.value;
    ${code}
    return () => { const result = geometryTransitionBlocksHitTest(); state.value = transitionBlockedSince; return result; };
  `)({ now: () => now }, () => active, { value: transitionBlockedSince });
  assert.equal(check(), true);
  now = 2999;
  assert.equal(check(), true);
  now = 3000;
  assert.equal(check(), false);
  assert.equal(active, true, "the guard must not clear another operation's marker");
  active = false;
  assert.equal(check(), false);
  active = true;
  assert.equal(check(), true, "a later transition gets a fresh grace period");
});

function popoutHandlerFixture({ stuckSetup = false, stuckSave = false } = {}) {
  const page = readFileSync(new URL("../src/button/popout/ButtonPopoutWindowPage.tsx", import.meta.url), "utf8");
  const start = page.indexOf("  const handlePointerDownCapture = ");
  const end = page.indexOf("  const handlePlacementVisualMeasurement", start);
  assert.ok(start >= 0 && end > start, "popout drag handler must be available");
  const code = ts.transpileModule(page.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  const ref = (current) => ({ current });
  const dragging = [], errors = [], frames = [], cursorIgnore = [], savedModes = [];
  const env = {
    geometryInitialized: true, spaceDragActive: true, dragging: false, resizing: false,
    unit: { kind: "regular" }, displayMode: "expanded",
    canvasMetrics: { left: 0, top: 0, scaleFactor: 1, ready: true },
    buttonWindowDragPointerFromClient, trackButtonWindowDrag,
    captureButtonWindowDragSetup: (args) => captureButtonWindowDragSetup({ ...args, pollMs: 0, operationTimeoutMs: 15 }),
    withButtonWindowDragTimeout: (operation) => withButtonWindowDragTimeout(operation, 15),
    getCurrentWindow: () => ({ setIgnoreCursorEvents: async (ignore) => cursorIgnore.push(ignore) }),
    setDragging: (value) => { dragging.push(value); if (!value) finish(); },
    queueEnvelope: () => stuckSetup ? new Promise(() => {}) : Promise.resolve(),
    windowEnvelope: { resting: { x: 0, y: 0 } },
    appliedFrameBoundsRef: ref({ left: 100, top: 100, width: 10, height: 10 }),
    expandedBoundsRef: ref({ left: 100, top: 100, width: 10, height: 10 }),
    surfaceOriginRef: ref({ x: 100, y: 100 }), collapsedOriginRef: ref({ x: 100, y: 100 }),
    restingEnvelopeFrameRef: ref(null), appliedEnvelopeRef: ref(null), contentScaleRef: ref(1),
    expandedContentScaleRef: ref(1), boundsPersistenceRevisionRef: ref(0),
    getNativeInputSnapshot: async () => snapshot(50, 0, false),
    translateButtonDesktopBounds: (bounds, delta) => ({
      ...bounds, left: bounds.left + delta.x, top: bounds.top + delta.y
    }),
    setAppliedFrameBounds: (bounds) => frames.push(bounds),
    ensureCanvasContainsFrame: async () => {}, applyCanvasForFrame: async () => ({ scaleFactor: 1 }),
    authoredFan: false, savedOwnerPlacement: null, collapsiblePopout: false,
    resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin: ({ surfaceOrigin }) => ({
      left: surfaceOrigin.x, top: surfaceOrigin.y, width: 10, height: 10
    }),
    persistPopoutBounds: (mode) => { savedModes.push(mode); return stuckSave ? new Promise(() => {}) : Promise.resolve(); },
    setRuntimeError: (error) => errors.push(error)
  };
  const handler = new Function("env", `with (env) { ${code}; return handlePointerDownCapture; }`)(env);
  handler({
    target: { closest: () => false }, button: 0, clientX: 0, clientY: 0,
    preventDefault() {}, stopPropagation() {}
  });
  return { done, dragging, errors, frames, cursorIgnore, savedModes };
}

test("the real popout handler restores drag state without waiting for a stuck position save", async () => {
  const fixture = popoutHandlerFixture({ stuckSave: true });
  await Promise.race([fixture.done, new Promise((_, reject) => setTimeout(() => reject(Error("drag never ended")), 1500))]);
  assert.deepEqual(fixture.dragging, [true, false]);
  assert.equal(fixture.frames.at(-1).left, 150);
  assert.deepEqual(fixture.savedModes, ["expanded"]);
  assert.deepEqual(fixture.errors, []);
});

test("the real popout handler exits dragging state when setup stalls", async () => {
  const fixture = popoutHandlerFixture({ stuckSetup: true });
  await Promise.race([fixture.done, new Promise((_, reject) => setTimeout(() => reject(Error("drag never ended")), 1500))]);
  assert.deepEqual(fixture.dragging, [true, false]);
  assert.match(fixture.errors[0], /timed out/);
});

function fanHandlerFixture({ stuckSetup = false, stuckSave = false } = {}) {
  const page = readFileSync(new URL("../src/button/fan/ButtonFanWindowPage.tsx", import.meta.url), "utf8");
  const start = page.indexOf("  const handlePointerDownCapture = ");
  const end = page.indexOf("  const handlePlacementVisualMeasurement", start);
  assert.ok(start >= 0 && end > start, "fan drag handler must be available");
  const code = ts.transpileModule(page.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  const ref = (current) => ({ current });
  const dragging = [], errors = [], frames = [];
  const env = {
    geometryInitialized: true, spaceDragActive: true, dragging: false,
    canvasMetrics: { left: 0, top: 0, scaleFactor: 1, ready: true },
    buttonWindowDragPointerFromClient, trackButtonWindowDrag,
    captureButtonWindowDragSetup: (args) => captureButtonWindowDragSetup({ ...args, pollMs: 0, operationTimeoutMs: 15 }),
    withButtonWindowDragTimeout: (operation) => withButtonWindowDragTimeout(operation, 15),
    cancelFanMotion() {}, setPinned() {}, setExpanded() {}, setRenderedExpanded() {},
    setDragging: (value) => { dragging.push(value); if (!value) finish(); },
    pendingEnvelopeRef: ref(null), appliedExpandedRef: ref(true), boundsPersistenceRevisionRef: ref(0),
    scheduleNativeGeometryTransition: (callback) => stuckSetup ? new Promise(() => {}) : callback(),
    waitForAppliedButtonWindowRender: async () => {},
    applyCollapsedGeometry: async (callback) => callback(), queueEnvelope: async () => {},
    collapsedEnvelope: { resting: { x: 0, y: 0 } },
    collapsedBoundsRef: ref({ left: 100, top: 100, width: 10, height: 10 }),
    appliedFrameBoundsRef: ref({ left: 100, top: 100, width: 10, height: 10 }),
    surfaceOriginRef: ref({ x: 100, y: 100 }), restingEnvelopeFrameRef: ref(null),
    getNativeInputSnapshot: async () => snapshot(50, 0, false),
    translateButtonDesktopBounds: (bounds, delta) => ({
      ...bounds, left: bounds.left + delta.x, top: bounds.top + delta.y
    }),
    setAppliedFrameBounds: (bounds) => frames.push(bounds),
    ensureCanvasContainsFrame: async () => {}, applyCanvasForFrame: async () => ({ scaleFactor: 1 }),
    resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin: ({ surfaceOrigin }) => ({
      left: surfaceOrigin.x, top: surfaceOrigin.y, width: 10, height: 10
    }),
    persistCollapsedAnchor: () => stuckSave ? new Promise(() => {}) : Promise.resolve(),
    setRuntimeError: (error) => errors.push(error)
  };
  const handler = new Function("env", `with (env) { ${code}; return handlePointerDownCapture; }`)(env);
  handler({
    target: { closest: () => false }, button: 0, clientX: 0, clientY: 0,
    preventDefault() {}, stopPropagation() {}
  });
  return { done, dragging, errors, frames };
}

test("the real fan handler applies a quick release and does not wait for a stuck save", async () => {
  const fixture = fanHandlerFixture({ stuckSave: true });
  await Promise.race([fixture.done, new Promise((_, reject) => setTimeout(() => reject(Error("drag never ended")), 1500))]);
  assert.deepEqual(fixture.dragging, [true, false]);
  assert.equal(fixture.frames.at(-1).left, 150);
  assert.deepEqual(fixture.errors, []);
});

test("the real fan handler exits dragging state when collapse setup stalls", async () => {
  const fixture = fanHandlerFixture({ stuckSetup: true });
  await Promise.race([fixture.done, new Promise((_, reject) => setTimeout(() => reject(Error("drag never ended")), 1500))]);
  assert.deepEqual(fixture.dragging, [true, false]);
  assert.match(fixture.errors[0], /timed out/);
});

function draftSaveFixture(kind, publish) {
  const isFan = kind === "fan";
  const source = readFileSync(new URL(isFan
    ? "../src/button/fan/ButtonFanWindowPage.tsx"
    : "../src/button/popout/ButtonPopoutWindowPage.tsx", import.meta.url), "utf8");
  const name = isFan ? "persistCollapsedAnchor" : "persistPopoutBounds";
  const start = source.indexOf(`  const ${name} = useCallback`);
  const end = source.indexOf(isFan ? "  const handlePointerDownCapture" : "  function flushQueuedResizeBounds", start);
  assert.ok(start >= 0 && end > start, `${kind} persistence handler must be available`);
  const code = ts.transpileModule(source.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const ref = (current) => ({ current });
  const boundsRef = ref({ left: 10, top: 20, width: 100, height: 50 });
  const envelope = { x: 0, y: 0, width: 100, height: 50 };
  const env = {
    useCallback: (callback) => callback,
    document: {}, setup: { id: "fan-1" }, unit: { id: "pop-1", canonicalBounds: envelope },
    activeContext: { draftSessionId: "draft-1" }, displayMode: "expanded",
    boundsPersistenceRevisionRef: ref(0), draftBoundsSaveRef: ref(Promise.resolve()),
    getCurrentWindow: () => ({ label: "test" }),
    collapsedBoundsRef: boundsRef, appliedFrameBoundsRef: boundsRef,
    restingEnvelopeFrameRef: ref(null), appliedCanvasRef: ref({ scaleFactor: 1 }),
    canvasMetrics: { scaleFactor: 1 }, window: { devicePixelRatio: 1 },
    resolveButtonWebviewPixelRatio: (value) => value,
    collapsiblePopout: false, authoredFan: false, savedOwnerPlacement: null,
    expandedSurface: null, savedExpandedEnvelope: null,
    appliedEnvelopeRef: ref(envelope), windowEnvelope: { resting: envelope },
    collapsedEnvelope: { resting: envelope }, contentScaleRef: ref(1),
    surfaceOriginRef: ref({ x: 0, y: 0 }), collapsedOriginRef: ref(null),
    expandedContentScaleRef: ref(1), expandedBoundsRef: ref(null),
    resolveUniformSurfaceScale: () => 1,
    writeRegisteredLayoutWindowSnapshotBounds() {},
    publishButtonRestingWindowBounds: publish,
    publishButtonDraft: () => assert.fail("a stale full draft must not be broadcast"),
    commitWindowBounds: () => assert.fail("draft saves must not commit the live document")
  };
  const save = new Function("env", `with (env) { ${code}; return ${name}; }`)(env);
  return { save, boundsRef };
}

for (const kind of ["popout", "fan"]) {
  test(`${kind} draft saves stay ordered and skip obsolete queued bounds`, async () => {
    let releaseFirst, firstPublished;
    const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
    const firstStarted = new Promise((resolve) => { firstPublished = resolve; });
    const published = [];
    const fixture = draftSaveFixture(kind, async (session, event) => {
      published.push({ session, event });
      if (published.length === 1) { firstPublished(); await firstGate; }
    });
    const first = fixture.save();
    await firstStarted;
    fixture.boundsRef.current = { left: 30, top: 20, width: 100, height: 50 };
    const obsolete = fixture.save();
    fixture.boundsRef.current = { left: 50, top: 20, width: 100, height: 50 };
    const latest = fixture.save();
    assert.deepEqual(published.map(({ event }) => event.bounds.left), [10]);
    releaseFirst();
    await Promise.all([first, obsolete, latest]);
    assert.deepEqual(published.map(({ event }) => event.bounds.left), [10, 50]);
    assert.ok(published.every(({ session, event }) => session === "draft-1" && event.kind === kind));
  });

  test(`${kind} draft save failure does not block a later save`, async () => {
    const published = [];
    const fixture = draftSaveFixture(kind, async (_session, event) => {
      published.push(event.bounds.left);
      if (published.length === 1) throw new Error("emit failed");
    });
    await assert.rejects(fixture.save(), /emit failed/);
    fixture.boundsRef.current = { left: 50, top: 20, width: 100, height: 50 };
    await fixture.save();
    assert.deepEqual(published, [10, 50]);
  });
}
