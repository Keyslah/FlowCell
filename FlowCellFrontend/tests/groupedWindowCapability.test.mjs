import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

test("grouped Button windows have event and native window permissions", () => {
  const capability = JSON.parse(readFileSync(new URL("../src-tauri/capabilities/default.json", import.meta.url), "utf8"));
  const windows = readFileSync(new URL("../src/button/windows/buttonWindows.ts", import.meta.url), "utf8");
  assert.match(windows, /return `button-program-group-\$\{/);
  assert.ok(capability.windows.includes("button-program-group-*"));
  assert.ok(capability.permissions.includes("core:event:default"));
  assert.ok(capability.permissions.includes("core:window:allow-set-ignore-cursor-events"));
});
