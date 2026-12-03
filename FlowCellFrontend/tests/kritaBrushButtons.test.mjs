import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { createButtonStateDocument } from "./.compiled-button-system/button/state/buttonDefaults.js";
import { subscribeButtonCommits } from "./.compiled-button-system/button/state/ButtonDraftBus.js";
import { unpackButtonDocumentTransport } from "./.compiled-button-system/button/state/buttonDocumentTransport.js";
import { startKritaBrushButtonSync } from "./.compiled-button-system/button/state/kritaBrushButtons.js";
import { applySavedBrushLabels, createBrushSyncQueue } from "./.compiled-button-system/button/state/kritaBrushButtonOperations.js";

test("resaving a brush updates its copies without relocating panels or replacing custom labels", () => {
  const document = { buttons: {
    original: {label:"Ink · 20 px",metadata:{kritaBrushId:"ink",kritaBrushLabel:"Ink · 20 px"},sourceIdentity:{displayPanelName:"Brushes"}},
    copy: {label:"Ink · 20 px",metadata:{kritaBrushId:"ink",kritaBrushLabel:"Ink · 20 px"},sourceIdentity:{displayPanelName:"Portraits"}},
    custom: {label:"Eyebrows",metadata:{kritaBrushId:"ink",kritaBrushLabel:"Ink · 20 px"},sourceIdentity:{displayPanelName:"Details"}},
    other: {label:"Pencil",metadata:{kritaBrushId:"pencil"}}
  }, placements:{copy:{x:14,y:21}}, skins:{custom:"untouched"} };
  const other = structuredClone(document.buttons.other);
  applySavedBrushLabels(document,{id:"ink",revision:"new",label:"Ink · 37.25 px"});
  assert.equal(document.buttons.original.label,"Ink · 37.25 px");
  assert.equal(document.buttons.copy.label,"Ink · 37.25 px");
  assert.equal(document.buttons.copy.sourceIdentity.displayPanelName,"Portraits");
  assert.equal(document.buttons.custom.label,"Eyebrows");
  assert.equal(document.buttons.custom.metadata.kritaBrushRevision,"new");
  assert.deepEqual(document.buttons.other,other);
  assert.deepEqual(document.placements,{copy:{x:14,y:21}});
  assert.deepEqual(document.skins,{custom:"untouched"});
});

test("brush changes during a scan are coalesced into a follow-up scan", async () => {
  let releaseFirstScan;
  let firstScanStarted;
  const started = new Promise(resolve => { firstScanStarted = resolve; });
  const gate = new Promise(resolve => { releaseFirstScan = resolve; });
  const synced = [];
  let scans = 0;
  const queue = createBrushSyncQueue(async () => {
    scans += 1;
    if (scans === 1) {
      firstScanStarted();
      await gate;
      return { ids: ["first"], errors: [] };
    }
    return { ids: ["second"], errors: [] };
  }, async id => { synced.push(id); }, error => { throw new Error(error); });

  const startup = queue.request();
  await started;
  const change1 = queue.request();
  const change2 = queue.request();
  releaseFirstScan();
  await Promise.all([startup, change1, change2]);

  assert.equal(scans, 2);
  assert.deepEqual(synced, ["first", "second"]);
  await Promise.resolve();
  assert.equal(scans, 2, "completed work must not schedule another scan");
  queue.stop();
});

test("bad brush files and failed installs do not block other brushes and retry on a later event", async () => {
  const attempted = [];
  const errors = [];
  let scans = 0;
  const queue = createBrushSyncQueue(async () => {
    scans += 1;
    return scans === 1
      ? { ids: ["install-fails", "good"], errors: [{ id: "bad-file", error: "invalid file" }] }
      : { ids: ["install-fails", "bad-file"], errors: [] };
  }, async id => {
    attempted.push(id);
    if (id === "install-fails" && scans === 1) throw new Error("missing panel");
  }, error => { errors.push(String(error)); });

  await queue.request();
  assert.deepEqual(attempted, ["install-fails", "good"]);
  assert.ok(errors.some(error => error.includes("bad-file") && error.includes("invalid file")));
  assert.ok(errors.some(error => error.includes("install-fails") && error.includes("missing panel")));
  assert.equal(scans, 1, "failures wait for another request instead of a retry loop");

  await queue.request();
  assert.equal(scans, 2);
  assert.deepEqual(attempted, ["install-fails", "good", "install-fails", "bad-file"]);
  queue.stop();
});

test("stopping during a scan prevents further brush work and later requests", async () => {
  let releaseScan;
  let scanStarted;
  const started = new Promise(resolve => { scanStarted = resolve; });
  const gate = new Promise(resolve => { releaseScan = resolve; });
  let scans = 0;
  const synced = [];
  const queue = createBrushSyncQueue(async () => {
    scans += 1;
    scanStarted();
    await gate;
    return { ids: ["late"], errors: [] };
  }, async id => { synced.push(id); }, () => {});

  const pending = queue.request();
  await started;
  queue.stop();
  releaseScan();
  await pending;
  await queue.request();
  assert.equal(scans, 1);
  assert.deepEqual(synced, []);
});

test("Main subscribes before arming the watcher, scans at startup and reacts to brush events", async () => {
  globalThis.window = { crypto: globalThis.crypto };
  const commands = [];
  const errors = [];
  let scans = 0;
  mockIPC(async (command, args) => {
    commands.push(command);
    if (command === "start_krita_brush_watch") {
      await emit("krita-brush-watch-error", "watcher diagnostic");
      return;
    }
    if (command === "pending_krita_brush_buttons") {
      scans += 1;
      return scans === 1 ? { ids: [], errors: [] } : {
        ids: ["ink"], errors: [{ id: "broken", error: "invalid file" }]
      };
    }
    assert.equal(command, "prepare_krita_brush_button");
    assert.deepEqual(args, { id: "ink" });
    throw new Error("brush is unavailable");
  }, { shouldMockEvents: true });
  const stop = startKritaBrushButtonSync(error => errors.push(String(error)));
  try {
    await settle();
    assert.deepEqual(commands, ["start_krita_brush_watch", "pending_krita_brush_buttons"]);
    assert.deepEqual(errors, ["watcher diagnostic"]);
    await emit("krita-brush-handoffs-changed");
    await settle();
    assert.deepEqual(commands.slice(2), ["pending_krita_brush_buttons", "prepare_krita_brush_button"]);
    assert.equal(errors[1], "broken: invalid file\nink: brush is unavailable");
    stop();
    await settle();
    assert.equal(window.__TAURI_INTERNALS__.callbacks.size, 0);
    assert.equal(scans, 2);
  } finally {
    stop();
    await settle();
    clearMocks();
    delete globalThis.window;
  }
});

test("Main reports a watcher startup failure and still scans brushes saved while it was closed", async () => {
  globalThis.window = { crypto: globalThis.crypto };
  const commands = [];
  const errors = [];
  mockIPC(command => {
    commands.push(command);
    if (command === "start_krita_brush_watch") throw new Error("watch unavailable");
    assert.equal(command, "pending_krita_brush_buttons");
    return { ids: [], errors: [] };
  }, { shouldMockEvents: true });
  const stop = startKritaBrushButtonSync(error => errors.push(String(error)));
  try {
    await settle();
    assert.deepEqual(commands, ["start_krita_brush_watch", "pending_krita_brush_buttons"]);
    assert.deepEqual(errors, ["Error: watch unavailable"]);
  } finally {
    stop();
    await settle();
    clearMocks();
    delete globalThis.window;
  }
});

test("a saved brush is installed, then updated in place, with each revision published before acknowledgement", async () => {
  globalThis.window = { crypto: globalThis.crypto };
  const id = "a".repeat(64);
  const ownerButtonId = `krita-brush-${id}`;
  const sourcePath = `fixture/GeneratedBrushes/${id}`;
  const revision1 = "1".repeat(64), revision2 = "2".repeat(64);
  let brush = { id, sourcePath, revision: revision1, label: "Ink · 20 px" };
  let persisted = createButtonStateDocument();
  const events = [];
  const errors = [];
  mockIPC((command, args) => {
    switch (command) {
      case "start_krita_brush_watch": return;
      case "pending_krita_brush_buttons": return { ids: [id], errors: [] };
      case "prepare_krita_brush_button":
        assert.deepEqual(args, { id });
        return brush;
      case "load_button_state": return persisted;
      case "install_button_source": {
        assert.deepEqual(args.request, { ownerButtonId, programName: "Krita", panelName: "Brushes", sourcePath, importKind: "script" });
        const sourceIdentity = { programName: "Krita", panelName: "Brushes", fileName: "ink.flowcell-source.json" };
        events.push(["install", ownerButtonId]);
        return { ownerButtonId, sourceIdentity, owner: { label: brush.label, executionTarget: { kind: "panel-script", ...sourceIdentity } } };
      }
      case "commit_button_state":
        assert.equal(args.request.expectedRevision, persisted.revision);
        persisted = unpackButtonDocumentTransport(args.request.document);
        events.push(["commit", persisted.buttons[ownerButtonId].metadata.kritaBrushRevision]);
        return;
      case "acknowledge_krita_brush_button":
        assert.equal(args.id, id);
        events.push(["ack", args.revision]);
        return;
      default: assert.fail(`Unexpected command: ${command}`);
    }
  }, { shouldMockEvents: true });
  const unsubscribe = await subscribeButtonCommits(document => {
    assert.deepEqual(document, persisted);
    events.push(["publish", document.buttons[ownerButtonId].metadata.kritaBrushRevision]);
  });
  const stop = startKritaBrushButtonSync(error => errors.push(String(error)));
  try {
    await settle();
    assert.deepEqual(errors, []);
    assert.equal(persisted.buttons[ownerButtonId].label, "Ink · 20 px");
    const placements = structuredClone(persisted.placements);
    assert.equal(Object.keys(placements).length, 1);
    brush = { ...brush, revision: revision2, label: "Ink · 37.25 px" };
    await emit("krita-brush-handoffs-changed");
    await settle();
    assert.deepEqual(errors, []);
    assert.deepEqual(events, [
      ["install", ownerButtonId], ["commit", revision1], ["publish", revision1], ["ack", revision1],
      ["commit", revision2], ["publish", revision2], ["ack", revision2]
    ]);
    assert.equal(persisted.revision, 2);
    assert.deepEqual(Object.keys(persisted.buttons), [ownerButtonId]);
    assert.equal(persisted.buttons[ownerButtonId].label, "Ink · 37.25 px");
    assert.deepEqual(persisted.placements, placements);
  } finally {
    stop();
    await unsubscribe();
    await settle();
    clearMocks();
    delete globalThis.window;
  }
});
