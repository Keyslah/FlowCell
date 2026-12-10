import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const page = resolve(root, "Programs/Krita/Krita Git Scripts/Tools/Brush Size/page/page.js");

class Element {
  constructor() { this.listeners = {}; this.style = {}; this.dataset = {}; this.value = ""; this.clientWidth = 116; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  setAttribute() {}
  getBoundingClientRect() { return {left: 0, width: 116}; }
  send(name, event = {}) { this.listeners[name]?.(event); }
}

async function setup() {
  const elements = Object.fromEntries(["track", "current", "preview", "status", "size", "set", "close"].map(id => [id, new Element()]));
  const calls = [];
  const waiting = [];
  const bridge = {
    request(action, payload) {
      calls.push({action, payload});
      if (action === "status") return Promise.resolve({size: 10, max: 100});
      return new Promise((resolveRequest, rejectRequest) => waiting.push({resolveRequest, rejectRequest}));
    },
    close() {}
  };
  const document = {getElementById: id => elements[id], addEventListener() {}};
  const window = {flowcellPage: bridge, addEventListener() {}};
  vm.runInNewContext(await readFile(page, "utf8"), {document, window, Number, Math, String});
  await new Promise(resolveTurn => setImmediate(resolveTurn));
  return {elements, calls, waiting};
}

test("hover coalesces to the latest size and click commits after the current preview", async () => {
  const {elements, calls, waiting} = await setup();
  elements.track.send("pointermove", {clientX: 28});
  elements.track.send("pointermove", {clientX: 48});
  elements.track.send("pointermove", {clientX: 88});
  assert.equal(calls.filter(call => call.action === "preview").length, 1);
  waiting.shift().resolveRequest({size: 1});
  await new Promise(resolveTurn => setImmediate(resolveTurn));
  const previews = calls.filter(call => call.action === "preview");
  assert.equal(previews.length, 2);
  assert.ok(Math.abs(previews[1].payload.size - (0.01 + 99.99 * 0.8 ** 3)) < 1e-10);
  elements.track.send("click", {clientX: 58});
  assert.equal(calls.filter(call => call.action === "commit").length, 0);
  waiting.shift().resolveRequest({size: previews[1].payload.size});
  await new Promise(resolveTurn => setImmediate(resolveTurn));
  const commits = calls.filter(call => call.action === "commit");
  assert.equal(commits.length, 1);
  assert.ok(Math.abs(commits[0].payload.size - (0.01 + 99.99 * 0.5 ** 3)) < 1e-10);
  waiting.shift().resolveRequest({size: commits[0].payload.size});
});

test("leaving during a preview queues a clear without changing the brush size", async () => {
  const {elements, calls, waiting} = await setup();
  elements.track.send("pointermove", {clientX: 48});
  elements.track.send("pointerleave");
  assert.equal(calls.filter(call => call.action === "clear").length, 0);
  waiting.shift().resolveRequest({size: 1});
  await new Promise(resolveTurn => setImmediate(resolveTurn));
  assert.equal(calls.filter(call => call.action === "clear").length, 1);
  assert.equal(calls.filter(call => call.action === "commit").length, 0);
  waiting.shift().resolveRequest({cleared: true});
});
