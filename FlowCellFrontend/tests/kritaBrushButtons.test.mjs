import test from "node:test";
import assert from "node:assert/strict";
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
