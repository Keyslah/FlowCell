// Write every Main look's rendered keys into the Button Editor skin library as ready-to-use skins:
//   <skins>/<Look>/<Look> key 100.flowcell-button-skin.txt, <Look> key 100-2..., one file per render.
// Each file is the standard Main key of that width painted with that one render, so it draws exactly what the
// Main page draws. File names are not label-length family names, so the library never treats them as a family.
// Usage (from the repo root, after `npx tsc -p FlowCellFrontend/tsconfig.button-tests.json`):
//   node .claude/skills/main-texture-sample/scripts/export_theme_skins.mjs <repo root> <skins folder> [look label...]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [, , repo, skinsDir, ...only] = process.argv;
if (!repo || !skinsDir) throw Error("usage: export_theme_skins.mjs <repo root> <skins folder> [look label...]");
const compiled = path.join(repo, "FlowCellFrontend/tests/.compiled-button-system/button");
const sources = path.join(repo, "FlowCellFrontend/src/button/skins");
const load = (file) => import(pathToFileURL(path.join(compiled, file)).href);
const mainKey = await load("skins/mainKeyButtonSkin.js");
const format = await load("skins/buttonSkinFormat.js");
const files = await load("editor/buttonSkinFiles.js");
const validator = await load("skins/skinValidator.js");

const LOOKS = [
  { label: "Icelandic lava sand", twin: ["skins/icelandicLavaSandKeyTwin.js", "icelandicLavaSandKeyTwin"], keys: ["icelandicLavaSandKeys.ts"] },
  { label: "Nordic Moss", twin: ["skins/nordicMossKeyTwin.js", "nordicMossKeyTwin"], keys: ["nordicMossKeys.ts"] },
  {
    label: "Shrubland Australian Ground Fine Gravel Dry 02",
    twin: ["skins/shrublandAustralianGravelKeyTwin.js", "shrublandAustralianGravelKeyTwin"],
    keys: [1, 2, 3, 4].map((part) => `shrublandAustralianGravelKeysPart${part}.ts`)
  }
];

/** The key records of a generated key module, with bundled sprite files read in as base64. */
function readKeys(file) {
  const text = fs.readFileSync(path.join(sources, file), "utf8");
  const assets = new Map();
  for (const [, name, asset] of text.matchAll(/^import (\w+) from "(.+?\.webp)";$/gm)) {
    assets.set(name, fs.readFileSync(path.resolve(sources, asset)).toString("base64"));
  }
  const start = text.indexOf("{", text.search(/^export const \w+: RenderedKeySet = \{/m));
  const literal = text.slice(start, text.lastIndexOf("};") + 1)
    .replace(/sprite: "", spriteUrl: (\w+)/g, (_, name) => `sprite: ${JSON.stringify(assets.get(name))}`);
  return new Function(`return (${literal});`)();
}

const wanted = only.length ? LOOKS.filter((look) => only.includes(look.label)) : LOOKS;
for (const look of wanted) {
  const twin = (await load(look.twin[0]))[look.twin[1]];
  const keys = Object.assign({}, ...look.keys.map(readKeys));
  const folder = path.join(skinsDir, look.label);
  fs.mkdirSync(folder, { recursive: true });
  let written = 0;
  for (const name of Object.keys(keys)) {
    const [, width, render] = /^k(\d{3})([a-z]|-\d+)?$/.exec(name) ?? [];
    const base = width && mainKey.getMainKeySkinForWidth(Number(width));
    if (!base) throw Error(`${look.label}: no Main key for ${name}`);
    const drawn = twin(base, keys, (_size, pool) => pool.indexOf(name));
    if (drawn === base || !drawn.structure.includes("base64,")) throw Error(`${look.label} ${name}: the render was not applied`);
    const fileName = `${look.label} key ${width}${render ?? ""}${format.BUTTON_SKIN_FILE_EXTENSION}`;
    const source = format.serializeButtonSkinSections(drawn).replace(/\r?\n/g, "\r\n");
    const check = validator.validateButtonSkin(files.createButtonSkinFromFile(source, fileName, "check"));
    if (!check.valid) throw Error(`${fileName}: ${JSON.stringify(check.diagnostics[0])}`);
    fs.writeFileSync(path.join(folder, fileName), source, "utf8");
    written += 1;
  }
  console.log(`${look.label}: ${written} skins -> ${folder}`);
}
