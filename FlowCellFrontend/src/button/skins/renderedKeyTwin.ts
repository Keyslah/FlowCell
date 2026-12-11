import type { ButtonSkin } from "../types.js";
import { renderedKeyName, type RenderedKey, type RenderedKeySet } from "./renderedKeys.js";
import { readRenderedKeyTravel } from "./renderedKeyTravel.js";
import { parseCssDeclarations } from "./cssSyntax.js";

/** A rendered Main look that paints every Main key in its own material. */
export interface RenderedKeyLook {
  /** The look's Main key material; also the drawn twin's id suffix. */
  material: string;
  /** Replaces "Main key" at the start of the drawn twin's name. */
  name: string;
  /** Restyles the label's inline style for a key ("k072"); without it the saved label is kept as it is. */
  label?: (style: string, key: string) => string;
  /** Match static state frames to this look's travel profile when its frame count differs from the saved key. */
  followFrameProfile?: boolean;
}

const SPRITE = /data:image\/webp;base64,[A-Za-z0-9+/=]+/;
const PICTURE_BOX = /(<span data-anim="cc" style="[^"]*?)left:-?[0-9.]+px;top:-?[0-9.]+px;width:[0-9.]+px;height:[0-9.]+px/;
const FRAME_SIZE = /background-size:\d+% 100%/;
const PROFILE = /--cc-travel-profile:[^;]*;/;
const LABEL_STYLE = /(<span data-anim="cl" style=")([^"]*)(")/;
const LEGACY_KEY_NAME = /^chipped concrete key (\d{3})(?: ?([a-z]))?$/i;
const LEGACY_FAMILY_NAME = /^chipped concrete(?: ?\d+)?$/i;
const MAIN_KEY_NAME = /^main key\b/i;
const KEY_NAME_PREFIX = /^(?:main key|chipped concrete)/i;
const CORE_WIDTH = /<div data-core style="[^"]*?\bwidth:([0-9.]+)px/;
const LEGACY_PROPERTIES = new Set(["--cc-frame", "--cc-label-y", "--cc-ease", "--anim-cc", "--anim-cl"]);
const MODERN_MOTION_PROPERTIES = new Set(["--cc-motion-frame", "--cc-motion-label-y"]);

/** Recognize only the original eight-frame Key Studio format, not arbitrary custom skins. */
function legacyKeyName(skin: ButtonSkin): string | null {
  if (skin.base.includes("--cc-travel-profile") || !skin.base.includes("--cc-frame:") ||
      !skin.structure.includes('data-anim="cc"') || !skin.structure.includes('data-anim="cl"') ||
      !skin.structure.includes("background-size:800% 100%") ||
      !skin.structure.includes("var(--cc-frame,0%)") || !skin.structure.includes("var(--cc-label-y,0px)") ||
      !skin.keyframes.includes("@keyframes cc-press") || !skin.keyframes.includes("@keyframes cl-press")) return null;
  const name = skin.name.trim();
  const named = LEGACY_KEY_NAME.exec(name);
  if (named) return `k${named[1]}${named[2]?.toLowerCase() ?? ""}`;
  if (!MAIN_KEY_NAME.test(name) && !LEGACY_FAMILY_NAME.test(name)) return null;
  const width = Number(CORE_WIDTH.exec(skin.structure)?.[1]);
  return Number.isFinite(width) && width > 0 ? `k${String(Math.round(width)).padStart(3, "0")}` : null;
}

function withoutLegacyMotion(source: string): string | null {
  const parsed = parseCssDeclarations(source);
  if (!parsed.ok) return null;
  // Custom-property names are case-sensitive, while the CSS parser normalizes
  // `property` to lowercase. Compare the authored spelling before removing one.
  return parsed.declarations.filter(({ source: declaration }) => !LEGACY_PROPERTIES.has(declaration.slice(0, declaration.indexOf(":")).trim()))
    .map(({ source: declaration }) => `${declaration};`).join("\n");
}

function withoutModernMotion(source: string): string | null {
  const parsed = parseCssDeclarations(source);
  if (!parsed.ok) return null;
  // Custom-property names are case-sensitive; preserve every other authored declaration.
  return parsed.declarations.filter(({ source: declaration }) => !MODERN_MOTION_PROPERTIES.has(declaration.slice(0, declaration.indexOf(":")).trim()))
    .map(({ source: declaration }) => `${declaration};`).join("\n");
}

function withLabel(structure: string, look: RenderedKeyLook, name: string): string {
  const restyle = look.label;
  return restyle
    ? structure.replace(LABEL_STYLE, (_match, open: string, style: string, close: string) => `${open}${restyle(style, name)}${close}`)
    : structure;
}

/** Upgrade only the drawn copy: its real saved skin and its old animation remain untouched. */
function buildLegacyTwin(skin: ButtonSkin, key: RenderedKey, look: RenderedKeyLook, name: string): ButtonSkin | null {
  const travel = readRenderedKeyTravel(`--cc-travel-profile: ${key.profile};`);
  if (!travel || travel.frames.length !== key.frames || !SPRITE.test(skin.structure) || !PICTURE_BOX.test(skin.structure)) return null;
  const sections = [skin.base, skin.hover, skin.pressed, skin.held, skin.release].map(withoutLegacyMotion);
  if (sections.some((section) => section === null)) return null;
  const [base, hover, pressed, held, release] = sections as string[];
  const motion = (frame: number) => `--cc-motion-frame: ${frame / (key.frames - 1) * 100}%;\n--cc-motion-label-y: ${travel.frames[frame].labelY}px;`;
  const [left, top, width, height] = key.picture.map((value) => Math.round(value * 1000) / 1000);
  const structure = skin.structure
    .replace(SPRITE, key.spriteUrl ?? `data:image/webp;base64,${key.sprite}`)
    .replace(PICTURE_BOX, `$1left:${left}px;top:${top}px;width:${width}px;height:${height}px`)
    .replace(FRAME_SIZE, `background-size:${key.frames * 100}% 100%`)
    .replace("var(--cc-frame,0%)", "var(--cc-motion-frame,0%)")
    .replace("var(--cc-label-y,0px)", "var(--cc-motion-label-y,0px)")
    .replace(/;transition:background-position[^;"]*/i, "")
    .replace(/;transition:transform[^;"]*/i, "");
  return {
    ...skin,
    id: `${skin.id}--${look.material}`,
    name: skin.name.replace(KEY_NAME_PREFIX, look.name),
    structure: withLabel(structure, look, name),
    base: `${base}\n--cc-travel-profile: ${key.profile};\n${motion(0)}`,
    hover: `${hover}\n${motion(travel.hover)}`,
    pressed: `${pressed}\n${motion(key.frames - 1)}`,
    held: `${held}\n${motion(key.frames - 1)}`,
    release: `${release}\n${motion(travel.flush)}`,
    compileCache: null
  };
}

function buildTwin(skin: ButtonSkin, key: RenderedKey, look: RenderedKeyLook, name: string): ButtonSkin | null {
  const [left, top, width, height] = key.picture.map((value) => Math.round(value * 1000) / 1000);
  if (![SPRITE, PICTURE_BOX, FRAME_SIZE].every((pattern) => pattern.test(skin.structure)) || !PROFILE.test(skin.base)) return null;
  const travel = look.followFrameProfile ? readRenderedKeyTravel(`--cc-travel-profile: ${key.profile};`) : null;
  if (look.followFrameProfile && (!travel || travel.frames.length !== key.frames)) return null;
  const sections = look.followFrameProfile
    ? [skin.base, skin.hover, skin.pressed, skin.held, skin.release].map(withoutModernMotion)
    : null;
  if (sections?.some((section) => section === null)) return null;
  const motion = (frame: number) => `--cc-motion-frame: ${frame / (key.frames - 1) * 100}%;\n--cc-motion-label-y: ${travel!.frames[frame].labelY}px;`;
  const structure = skin.structure
    .replace(SPRITE, key.spriteUrl ?? `data:image/webp;base64,${key.sprite}`)
    .replace(PICTURE_BOX, `$1left:${left}px;top:${top}px;width:${width}px;height:${height}px`)
    .replace(FRAME_SIZE, `background-size:${key.frames * 100}% 100%`);
  return {
    ...skin,
    id: `${skin.id}--${look.material}`,
    name: skin.name.replace(KEY_NAME_PREFIX, look.name),
    structure: withLabel(structure, look, name),
    base: sections ? `${sections[0]!.replace(PROFILE, `--cc-travel-profile: ${key.profile};`)}\n${motion(0)}`
      : skin.base.replace(PROFILE, `--cc-travel-profile: ${key.profile};`),
    ...(sections && travel ? {
      hover: `${sections[1]}\n${motion(travel.hover)}`,
      pressed: `${sections[2]}\n${motion(key.frames - 1)}`,
      held: `${sections[3]}\n${motion(key.frames - 1)}`,
      release: `${sections[4]}\n${motion(travel.flush)}`
    } : {}),
    compileCache: null
  };
}

/** The rendered key width a skin draws as ("k100"), or null for skins no rendered look replaces. */
export function renderedKeyGroup(skin: ButtonSkin): string | null {
  return (renderedKeyName(skin) ?? legacyKeyName(skin))?.slice(0, 4) ?? null;
}

/** Picks one of a width's renders (0 to poolSize - 1) for the drawing key, or undefined for its own render. */
export type RenderedKeyPick = (poolSize: number, pool: readonly string[]) => number | undefined;

const POOL_ORDER = /^k\d{3}(?:([a-z])|-(\d+))?$/;
const pools = new WeakMap<RenderedKeySet, Map<string, string[]>>();

/** Every render of one key width: the base key, its lettered keys, then its numbered variants. */
function keyPool(keys: RenderedKeySet, group: string): string[] {
  let byGroup = pools.get(keys);
  if (!byGroup) {
    byGroup = new Map();
    pools.set(keys, byGroup);
  }
  let pool = byGroup.get(group);
  if (!pool) {
    const rank = (name: string) => {
      const match = POOL_ORDER.exec(name);
      return match?.[1] ? match[1].charCodeAt(0) : match?.[2] ? 1000 + Number(match[2]) : 0;
    };
    pool = Object.keys(keys).filter((name) => name.slice(0, 4) === group && POOL_ORDER.test(name))
      .sort((a, b) => rank(a) - rank(b));
    byGroup.set(group, pool);
  }
  return pool;
}

/** The render a Main key skin draws among its width's renders, or null for skins no look repaints. */
export function chooseRenderedKey(skin: ButtonSkin, keys: RenderedKeySet, pick?: RenderedKeyPick): string | null {
  const name = renderedKeyName(skin) ?? legacyKeyName(skin);
  if (!name) return null;
  const pool = pick ? keyPool(keys, name.slice(0, 4)) : [];
  const slot = pool.length > 1 ? pick?.(pool.length, pool) : undefined;
  return slot !== undefined && pool[slot] ? pool[slot] : keys[name] ? name : name.slice(0, 4);
}

/**
 * The look's twin of a Main key skin (including saved eight-frame keys upgraded to
 * the look's travel): the same key with the look's picture, and its label restyled when
 * the look asks. With `pick`, the key draws the render its slot picks among every render of its
 * width; without it, its own render. Every other skin is returned as it is, and the same input and
 * chosen render always return the same object.
 */
export function renderedKeyTwin(look: RenderedKeyLook): (skin: ButtonSkin, keys: RenderedKeySet, pick?: RenderedKeyPick) => ButtonSkin {
  const twins = new WeakMap<RenderedKeySet, WeakMap<ButtonSkin, Map<string, ButtonSkin>>>();
  return (skin, keys, pick) => {
    const legacyName = legacyKeyName(skin);
    const chosen = chooseRenderedKey(skin, keys, pick);
    const key = chosen ? keys[chosen] : undefined;
    if (!chosen || !key) return skin;
    let bySkin = twins.get(keys);
    if (!bySkin) {
      bySkin = new WeakMap();
      twins.set(keys, bySkin);
    }
    let byKey = bySkin.get(skin);
    if (!byKey) {
      byKey = new Map();
      bySkin.set(skin, byKey);
    }
    const cached = byKey.get(chosen);
    if (cached) return cached;
    const twin = (legacyName ? buildLegacyTwin(skin, key, look, chosen) : buildTwin(skin, key, look, chosen)) || skin;
    byKey.set(chosen, twin);
    return twin;
  };
}
