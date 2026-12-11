import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../src/button/group/groupedFanState.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;
const sandbox = { exports: {} };
vm.runInNewContext(compiled, sandbox);
const {
  initialFanState, hoverFan, toggleFanPin, closeFan,
  restingFanMotion, advanceFanMotion, completeFanMotion
} = sandbox.exports;

function expectState(state, expanded, pinned) {
  assert.equal(state.expanded, expanded);
  assert.equal(state.pinned, pinned);
}

test("hover opens an unpinned grouped Fan and leaving closes it", () => {
  let state = initialFanState(false);
  expectState(state, false, false);
  state = hoverFan(state, true);
  expectState(state, true, false);
  state = hoverFan(state, false);
  expectState(state, false, false);
});

test("click pins a hovered Fan, leaving retains it, and another click closes it", () => {
  let state = hoverFan(initialFanState(false), true);
  state = toggleFanPin(state);
  expectState(state, true, true);
  state = hoverFan(state, false);
  expectState(state, true, true);
  state = toggleFanPin(state);
  expectState(state, false, false);
});

test("clicking a closed Fan opens and pins it", () => {
  const state = toggleFanPin(initialFanState(false));
  expectState(state, true, true);
});

test("a Fan with pinned-by-default starts open and remains open after hover ends", () => {
  let state = initialFanState(true);
  expectState(state, true, true);
  state = hoverFan(state, true);
  state = hoverFan(state, false);
  expectState(state, true, true);
  expectState(toggleFanPin(state), false, false);
});

test("closing a pinned or hovered Fan clears both open and pinned state", () => {
  expectState(closeFan(initialFanState(true)), false, false);
  expectState(closeFan(hoverFan(initialFanState(false), true)), false, false);
});

test("independent Fans retain their own pin states", () => {
  let first = toggleFanPin(initialFanState(false));
  let second = hoverFan(initialFanState(false), true);
  second = hoverFan(second, false);
  expectState(first, true, true);
  expectState(second, false, false);
  first = closeFan(first);
  expectState(first, false, false);
});

test("an animated grouped Fan stays drawn open through its closing motion, like an individual Fan", () => {
  let motion = restingFanMotion(false);
  motion = advanceFanMotion(motion, true, true);
  assert.deepEqual({ ...motion }, { rendered: true, phase: "opening", sequence: 1 });
  assert.equal(advanceFanMotion(motion, true, true), motion, "a repeated open does not restart the motion");
  motion = completeFanMotion(motion, "opening", 1);
  assert.deepEqual({ ...motion }, { rendered: true, phase: "resting", sequence: 1 });
  motion = advanceFanMotion(motion, false, true);
  assert.deepEqual({ ...motion }, { rendered: true, phase: "closing", sequence: 2 });
  assert.equal(completeFanMotion(motion, "closing", 1), motion, "a stale completion is ignored");
  motion = completeFanMotion(motion, "closing", 2);
  assert.deepEqual({ ...motion }, { rendered: false, phase: "resting", sequence: 2 });
});

test("reopening during the closing motion reverses it, and unanimated Fans switch at once", () => {
  let motion = advanceFanMotion(completeFanMotion(advanceFanMotion(restingFanMotion(false), true, true), "opening", 1), false, true);
  motion = advanceFanMotion(motion, true, true);
  assert.deepEqual({ ...motion }, { rendered: true, phase: "opening", sequence: 3 });
  let still = advanceFanMotion(restingFanMotion(false), true, false);
  assert.deepEqual({ ...still }, { rendered: true, phase: "resting", sequence: 1 });
  still = advanceFanMotion(still, false, false);
  assert.deepEqual({ ...still }, { rendered: false, phase: "resting", sequence: 2 });
});

test("grouped frames snap to whole physical pixels like an individual window frame", () => {
  const geometrySource = readFileSync(new URL("../src/button/group/groupedWindowGeometry.ts", import.meta.url), "utf8");
  const geometryCompiled = ts.transpileModule(geometrySource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText;
  const geometrySandbox = { exports: {}, require: () => ({}) };
  vm.runInNewContext(geometryCompiled, geometrySandbox);
  const { groupedGeometryPhysicalBounds } = geometrySandbox.exports;
  const metrics = { left: 0, top: 0, scaleFactor: 1.05 };
  // A saved frame at 1800 round-trips through CSS pixels (1714.2857...) without losing a pixel.
  const style = { left: 1800 / 1.05, top: 1198 / 1.05, width: 70, height: 44 };
  const frame = groupedGeometryPhysicalBounds({ style }, metrics);
  assert.deepEqual({ ...frame }, { Left: 1800, Top: 1198, Width: 74, Height: 47 });
  const offset = groupedGeometryPhysicalBounds({ style: { left: 10.2, top: 20.7, width: 30, height: 10 } }, { left: -2560, top: 0, scaleFactor: 1 });
  assert.deepEqual({ ...offset }, { Left: -2550, Top: 20, Width: 31, Height: 11 });
});
