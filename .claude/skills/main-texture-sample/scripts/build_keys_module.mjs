// main-texture-sample, theme step: packaged keys -> FlowCellFrontend/src/button/skins/<camel>Keys.ts plus one picture
// file per key in FlowCellFrontend/src/assets/main-key-sprites/<slug>/ (the strip's exact bytes, like the Australian look).
// (Nordic Moss's build_nordic_keys.mjs, made general). The 47 keys must keep the shipped key geometry and 12-frame
// travel (key_geometry.json); every numbered cut (k100-5 ...) must keep its base key's geometry and show a
// different picture; no two keys may share a picture.
// Usage: node build_keys_module.mjs <work>/package/keys <out.ts> <EXPORT_NAME> "<source note for the header>"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const [keysDir, outPath, exportName, note] = process.argv.slice(2);
if (!keysDir || !outPath || !/^[A-Z][A-Z0-9_]*_KEYS$/.test(exportName ?? '')) {
  throw Error('usage: node build_keys_module.mjs <package/keys> <out.ts> <NAME_KEYS> "<source note>"');
}
const here = dirname(fileURLToPath(import.meta.url));
const slugName = exportName.slice(0, -'_KEYS'.length).toLowerCase().replace(/_/g, '-');
const camelName = slugName.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const spriteDir = join(dirname(outPath), '..', '..', 'assets', 'main-key-sprites', slugName);
if (existsSync(spriteDir) && readdirSync(spriteDir).length) throw Error(`${spriteDir} already holds pictures: recycle it first`);
const reference = JSON.parse(readFileSync(join(here, 'key_geometry.json'), 'utf8')).keys;
const layoutKeys = JSON.parse(readFileSync(join(here, 'layout.json'), 'utf8')).keys.map(k => k.name);
const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
const round = (n, p = 3) => Number(n.toFixed(p));
const names = readdirSync(keysDir);
if (!isDeepStrictEqual([...names].sort(), [...layoutKeys].sort())) throw Error(`Expected exactly the ${layoutKeys.length} layout keys`);
const close = (a, b) => typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6
  : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => close(v, b[i]))
  : a && b && typeof a === 'object' && typeof b === 'object' ? isDeepStrictEqual(Object.keys(a).sort(), Object.keys(b).sort()) && Object.keys(a).every(k => close(a[k], b[k]))
  : a === b;
const rank = n => { const m = /^k\d{3}(?:([a-z])|-(\d+))?$/.exec(n); return m[1] ? m[1].charCodeAt(0) : m[2] ? 1000 + Number(m[2]) : 0; };
const records = {};
for (const name of [...names].sort((a, b) => a.slice(0, 4).localeCompare(b.slice(0, 4)) || rank(a) - rank(b))) {
  const dir = join(keysDir, name);
  const shot = readJson(join(dir, 'shot.json')), motion = readJson(join(dir, 'motion.json'));
  const baseName = name.includes('-') ? name.split('-')[0] : name;
  const ref = reference[baseName];
  if (!ref) throw Error(`${name}: no reference geometry for ${baseName}`);
  for (const field of ['depths', 'faces', 'width', 'height', 'image', 'hover', 'flush', 'press']) {
    if (!close(ref.motion[field], motion[field])) throw Error(`${name}: ${field} differs from the shipped key geometry`);
  }
  if (shot.frames !== 12 || !close(shot.image, ref.shot.image) || !close(shot.height, ref.shot.height)) throw Error(`${name}: image or height changed`);
  const { depths, faces, hover, flush, press } = motion, rest = faces[0];
  const scaleX = shot.w / (rest.right - rest.left), scaleY = shot.h / (rest.bottom - rest.top);
  const picture = [round(-rest.left * scaleX), round(-rest.top * scaleY), round(shot.image.w * scaleX), round(shot.image.h * scaleY)];
  const labels = faces.map(({ top }) => round((top - rest.top) * shot.h / (rest.bottom - rest.top)));
  const profile = `${hover} ${flush} ${depths.map((depth, i) => `${round(depth / depths[press] * 100, 6)},${labels[i]}`).join(' ')}`;
  const strip = readFileSync(join(dir, 'strip.webp'));
  records[name] = { strip, sprite: strip.toString('base64'), picture, frames: 12, profile };
}
for (const [name, record] of Object.entries(records)) {
  if (name.includes('-') && record.sprite === records[name.split('-')[0]].sprite) throw Error(`${name}: same picture as its base key`);
}
if (new Set(Object.values(records).map(r => r.sprite)).size !== Object.keys(records).length) throw Error('Two keys share one picture');
const entries = Object.entries(records);
mkdirSync(spriteDir, { recursive: true });
for (const [name, r] of entries) writeFileSync(join(spriteDir, `${name}.webp`), r.strip);
const imports = entries.map(([name], i) => `import ${camelName}Sprite${i} from "../../assets/main-key-sprites/${slugName}/${name}.webp";`);
const lines = entries.map(([name, r], i) => `  ${JSON.stringify(name)}: { sprite: "", spriteUrl: ${camelName}Sprite${i}, picture: ${JSON.stringify(r.picture)}, frames: ${r.frames}, profile: ${JSON.stringify(r.profile)} }`);
writeFileSync(outPath, [`// Generated from Key Studio renders (${note}) by main-texture-sample; do not edit by hand.`,
  '// The Main key geometry, picture bounds and 12-frame travel; numbered keys (k100-5 ...) are their base key',
  '// with the texture cut from another place, so keys of one width can each draw their own picture.',
  '// Each key\'s frame strip is its own picture file, loaded only when a window draws that key.',
  'import type { RenderedKeySet } from "./renderedKeys";', 'import { registerBundledKeySprite } from "./trustedKeySprites";', '',
  ...imports, '', `export const ${exportName}: RenderedKeySet = {`, lines.join(',\n'), '};', '',
  `for (const key of Object.values(${exportName})) {`, '  if (key.spriteUrl) registerBundledKeySprite(key.spriteUrl);', '}', ''].join('\n'));
console.log('KEYS', Object.keys(records).length, '| cuts', Object.keys(records).filter(n => n.includes('-')).length,
  '| all pictures distinct; geometry matches; wrote', outPath, 'and', spriteDir);
