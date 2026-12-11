import type { ButtonPlacement, ButtonRecord, ButtonSkin } from "../types.js";
import {
  DEFAULT_BUTTON_SKIN,
  DEFAULT_BUTTON_SKIN_ID,
  LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE,
  upgradeDefaultGrayLabelMotion
} from "../skins/defaultButtonSkin.js";
import { parseCssDeclarations } from "../skins/cssSyntax.js";
import { extractButtonSymbolBar, type ButtonSymbolBar } from "../skins/buttonSymbolBar.js";
import { buttonSkinLabelCharacterCount } from "../skins/buttonSkinFamily.js";
import { BUTTON_SKIN_SECTION_ORDER } from "../skins/buttonSkinFormat.js";
import {
  MAIN_KEY_BUTTON_SKIN_ID,
  MAIN_KEY_FAMILY_NAME,
  getMainKeySkinForWidth
} from "../skins/mainKeyButtonSkin.js";
import { mainKeySkinName, mainKeyWidthName, withMainKeyPlaceholderSprite } from "../skins/renderedKeys.js";
import { renderedKeyGroup } from "../skins/renderedKeyTwin.js";
import { resolveButtonPlacementPresentation } from "./buttonPresentation.js";

/**
 * Saved skins stay exactly what the Buttons use, stored once. Every load and every save:
 * 1. turns keys saved before Main keys existed into the standard Main key of their width. A Main key stores
 *    only its shape; the active Main look paints it and every Button still gets its own render of that width.
 *    Old record ids and every reference to them are renamed;
 * 2. deletes skins no Button, placement, setting or theme uses;
 * 3. merges skins that look identical into one record (the most used one, then the shortest name) and points
 *    every reference at it.
 * Before those steps, every copy of Default Gray that only changed its colors or highlight lift is replaced by
 * plain Default Gray (foldGrayCopiesIntoDefaultGray); the copy's colors and lift are not kept.
 * The gray default and the Main key default always stay, because new Buttons are given them by id.
 */

type JsonRecord = Record<string, unknown>;

const LEGACY_KEY_FAMILY = "Chipped Concrete";
const LEGACY_KEY_ID = "chipped-concrete";
// Old key names: "Chipped Concrete Key 100b", tool-set package files ("skin-1-Chipped-Concrete-Key-100"),
// the old family, and packed theme imports ("skin-3"). Only the key shape itself (checked below) qualifies.
const LEGACY_KEY_NAME = /chipped[ -]?concrete|^skin-\d+(?:-main-key-\d{3}(?:-[a-z])?)?$/i;
const KEPT_SKIN_IDS = new Set([DEFAULT_BUTTON_SKIN_ID, MAIN_KEY_BUTTON_SKIN_ID]);

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSkinShape(value: JsonRecord): value is JsonRecord & Pick<ButtonSkin, "id" | "name" | "structure" | "base" | "keyframes"> {
  return typeof value.id === "string" && typeof value.name === "string" && typeof value.structure === "string" &&
    typeof value.base === "string" && typeof value.keyframes === "string";
}

/**
 * An old key as the standard Main key of its width, following its label length like every Main key.
 * `fixed` marks keys that had one fixed size: their Buttons are given a baseline so they keep that size until
 * their label changes. Returns null for every other skin, including keys that are already Main keys.
 */
export function upgradeLegacyMainKeySkin(skin: JsonRecord): { skin: JsonRecord; fixed: boolean } | null {
  if (!isSkinShape(skin)) return null;
  const metadata = isRecord(skin.metadata) ? skin.metadata : {};
  const legacy = LEGACY_KEY_NAME.test(skin.name.trim()) || skin.id.includes(LEGACY_KEY_ID) ||
    metadata.buttonSkinFamily === LEGACY_KEY_FAMILY;
  if (!legacy || !renderedKeyGroup(skin as unknown as ButtonSkin)) return null;
  if (skin.id.includes(`${LEGACY_KEY_ID}-family-default`)) {
    // The old Main default keeps exactly how it sizes and where it is drawn; only its picture goes.
    const next: JsonRecord = { ...metadata };
    if (metadata.buttonSkinFamily === LEGACY_KEY_FAMILY) next.buttonSkinFamily = MAIN_KEY_FAMILY_NAME;
    const variants = metadata.buttonSkinEmbeddedVariants;
    if (isRecord(variants)) {
      next.buttonSkinEmbeddedVariants = Object.fromEntries(Object.entries(variants).map(([count, source]) =>
        [count, typeof source === "string" ? withMainKeyPlaceholderSprite(source) : source]));
    }
    return {
      skin: { ...skin, name: "Main key", structure: withMainKeyPlaceholderSprite(skin.structure), metadata: next, compileCache: null },
      fixed: false
    };
  }
  const fixed = !isRecord(metadata.buttonSkinEmbeddedVariants) && typeof metadata.buttonSkinFamily !== "string";
  const width = Number(mainKeyWidthName(skin)?.slice(1));
  const standard = Number.isFinite(width) ? getMainKeySkinForWidth(width) : null;
  const kept = { ...metadata };
  delete kept.buttonSkinEmbeddedVariants;
  delete kept.buttonSkinFamily;
  const sections: JsonRecord = standard
    ? Object.fromEntries(BUTTON_SKIN_SECTION_ORDER.map((section) => [section, standard[section]]))
    : { structure: withMainKeyPlaceholderSprite(skin.structure) };
  return {
    skin: {
      ...skin,
      ...sections,
      name: standard?.name ?? mainKeySkinName(skin) ?? skin.name,
      metadata: { ...kept, buttonSkinFamily: MAIN_KEY_FAMILY_NAME },
      compileCache: null
    },
    fixed
  };
}

/** Visit every string, replacing it when `map` returns a different string. */
function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === "string") return map(value);
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const mapped = mapStrings(item, map);
      if (mapped !== item) changed = true;
      return mapped;
    });
    return changed ? next : value;
  }
  if (!isRecord(value)) return value;
  let changed = false;
  const next: JsonRecord = {};
  for (const [key, item] of Object.entries(value)) {
    const mapped = mapStrings(item, map);
    if (mapped !== item) changed = true;
    next[key] = mapped;
  }
  return changed ? next : value;
}

function visitStrings(value: unknown, visit: (text: string) => void): void {
  if (typeof value === "string") visit(value);
  else if (Array.isArray(value)) for (const item of value) visitStrings(item, visit);
  else if (isRecord(value)) for (const item of Object.values(value)) visitStrings(item, visit);
}

/** Every skin a placement draws: its own look and any state looks. */
function placementDraws(placement: JsonRecord, buttons: JsonRecord, skins: JsonRecord): Set<string> {
  const drawn = new Set<string>();
  visitStrings(placement, (text) => { if (Object.hasOwn(skins, text)) drawn.add(text); });
  const button = typeof placement.buttonId === "string" ? buttons[placement.buttonId] : undefined;
  if (placement.skinOverrideId == null && isRecord(button) && typeof button.defaultSkinId === "string") {
    drawn.add(button.defaultSkinId);
  }
  return drawn;
}

/** placementDraws for every placement, by placement id. */
function placementSkinRefs(rest: JsonRecord, skins: JsonRecord): Map<string, Set<string>> {
  const refs = new Map<string, Set<string>>();
  const placements = isRecord(rest.placements) ? rest.placements : {};
  const buttons = isRecord(rest.buttons) ? rest.buttons : {};
  for (const [key, placement] of Object.entries(placements)) {
    if (isRecord(placement)) refs.set(typeof placement.id === "string" ? placement.id : key, placementDraws(placement, buttons, skins));
  }
  return refs;
}

function baselineOf(skin: unknown): JsonRecord {
  const metadata = isRecord(skin) ? skin.metadata : undefined;
  return isRecord(metadata) && isRecord(metadata.buttonSkinFamilyBaseline) ? metadata.buttonSkinFamilyBaseline : {};
}

/** Buttons drawing a key that used to have one fixed size keep that size until their label changes. */
function rememberFixedKeySizes(rest: JsonRecord, skins: JsonRecord, ids: ReadonlySet<string>): void {
  const placements = isRecord(rest.placements) ? rest.placements : {};
  const buttons = isRecord(rest.buttons) ? rest.buttons : {};
  for (const [key, placement] of Object.entries(placements)) {
    if (!isRecord(placement)) continue;
    const fixed = [...placementDraws(placement, buttons, skins)].filter((id) => ids.has(id));
    const button = typeof placement.buttonId === "string" ? buttons[placement.buttonId] : undefined;
    if (!fixed.length || !isRecord(button)) continue;
    const placementId = typeof placement.id === "string" ? placement.id : key;
    let label = typeof button.label === "string" ? button.label : "";
    try {
      label = resolveButtonPlacementPresentation(button as unknown as ButtonRecord, placement as unknown as ButtonPlacement).label;
    } catch {
      // A damaged override keeps the Button's own label.
    }
    for (const id of fixed) {
      const skin = skins[id] as JsonRecord;
      const metadata = isRecord(skin.metadata) ? skin.metadata : {};
      skins[id] = {
        ...skin,
        metadata: { ...metadata, buttonSkinFamilyBaseline: { ...baselineOf(skin), [placementId]: buttonSkinLabelCharacterCount(label) } }
      };
    }
  }
}

/**
 * Whether merging record `copy` into the records `members` keeps every placement's size: the merged baseline
 * (the members' value first) must equal what each placement's own record had.
 */
function baselinesAgree(
  members: ReadonlySet<string>,
  memberBaseline: JsonRecord,
  copy: string,
  copyBaseline: JsonRecord,
  refs: ReadonlyMap<string, ReadonlySet<string>>
): boolean {
  for (const placementId of new Set([...Object.keys(memberBaseline), ...Object.keys(copyBaseline)])) {
    const drawn = refs.get(placementId);
    if (!drawn) continue;
    const merged = memberBaseline[placementId] !== undefined ? memberBaseline[placementId] : copyBaseline[placementId];
    if ([...members].some((id) => drawn.has(id)) && merged !== memberBaseline[placementId]) return false;
    if (drawn.has(copy) && merged !== copyBaseline[placementId]) return false;
  }
  return true;
}

function lookKey(skin: JsonRecord): string {
  const { id: _id, name: _name, compileCache: _cache, metadata, ...rest } = skin;
  const meta = isRecord(metadata) ? { ...metadata } : metadata;
  if (isRecord(meta)) delete meta.buttonSkinFamilyBaseline;
  return JSON.stringify([Object.keys(rest).sort().map((key) => [key, rest[key]]), meta]);
}

// What a gray copy may change and still be Default Gray: its colors (and the shades made from them), its
// highlight lift, and the sizing the editor preselects. None of it is kept: the Button draws plain Default
// Gray, and colors come only from the theme drawn over it.
const GRAY_COPY_PROPERTIES = new Set([
  "--flowcell-button-color-surface", "--flowcell-button-color-text",
  "--flowcell-button-highlight-on-hover", "--flowcell-button-highlight-on-active",
  "--flowcell-button-shade-surface-face-light", "--flowcell-button-shade-surface-face-dark",
  "--flowcell-button-shade-text-dark", "--flowcell-button-shade-text-light",
  "--flowcell-sizing-default", "--flowcell-sizing-responsive"
]);
const GRAY_STATE_SECTIONS = ["keyframes", "hover", "play", "pressed", "held", "release", "disabled", "error"];

const squash = (value: unknown) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

function baseDeclarations(base: unknown): Map<string, string> | null {
  if (typeof base !== "string") return null;
  const parsed = parseCssDeclarations(base);
  return parsed.ok ? new Map(parsed.declarations.map(({ property, value }) => [property, squash(value)])) : null;
}

/**
 * Whether a skin is Default Gray apart from its colors, highlight lift or sizing preselection, and the axis
 * bar it drew beside its text, if any (the earlier Align axis skins were Default Gray plus one bar).
 */
function grayCopyBar(
  candidate: JsonRecord, gray: JsonRecord, grayBase: ReadonlyMap<string, string>
): { bar: ButtonSymbolBar | null } | null {
  if (isRecord(candidate.metadata) && Object.keys(candidate.metadata).some((key) => key !== "bundled")) return null;
  const extracted = typeof candidate.structure === "string" ? extractButtonSymbolBar(candidate.structure) : null;
  const source = extracted ? { ...candidate, structure: extracted.structure } : candidate;
  let skin = (upgradeDefaultGrayLabelMotion(source) ?? source) as JsonRecord;
  const base = baseDeclarations(skin.base);
  if (!base) return null;
  // The gradient face made from the Surface color is drawn flat, exactly as saved Buttons are on load.
  if (skin.structure === LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE &&
      base.get("--flowcell-button-shade-surface-face-light") === "var(--flowcell-button-color-surface,#E6E6E6)") {
    skin = { ...skin, structure: DEFAULT_BUTTON_SKIN.structure };
  }
  if (skin.structure !== gray.structure ||
      GRAY_STATE_SECTIONS.some((section) => squash(skin[section]) !== squash(gray[section]))) return null;
  for (const property of new Set([...base.keys(), ...grayBase.keys()])) {
    if (!GRAY_COPY_PROPERTIES.has(property) && base.get(property) !== grayBase.get(property)) return null;
  }
  return { bar: extracted?.side ?? null };
}

/**
 * Every gray Button draws the one Default Gray skin, exactly as it is. A saved copy of it that only changed
 * its colors, its highlight lift or its sizing preselection ("greenhighlight", "Basic", "Light green, black
 * text, basic — Z", copies inside saved Pop, Fan and placement files) is replaced by Default Gray and deleted.
 * Nothing of the copy moves onto the Button: no colors, no lift. A Button keeps only the appearance it already
 * had of its own, and themes still color it on top. The one exception is an axis bar: an earlier Align axis
 * skin (Default Gray plus one bar beside or across the text) becomes Default Gray, and each Button that drew it
 * keeps the same bar as its own symbol bar (placement.symbolBar), drawn exactly as before. A copy with any other
 * change (other markup or motion) stays its own skin, and so does a copy something other than a placement or a
 * Button's default names.
 */
export function foldGrayCopiesIntoDefaultGray<T>(document: T): T {
  if (!isRecord(document) || !isRecord(document.skins) || !isRecord(document.placements) ||
      !isRecord(document.buttons)) return document;
  const skins = document.skins;
  const gray = (isRecord(skins[DEFAULT_BUTTON_SKIN_ID]) ? skins[DEFAULT_BUTTON_SKIN_ID] : DEFAULT_BUTTON_SKIN) as JsonRecord;
  const grayBase = baseDeclarations(gray.base);
  if (!grayBase || gray.structure !== DEFAULT_BUTTON_SKIN.structure) return document;

  const copies = new Map<string, ButtonSymbolBar | null>();
  for (const [id, candidate] of Object.entries(skins)) {
    const copy = id !== DEFAULT_BUTTON_SKIN_ID && isRecord(candidate) ? grayCopyBar(candidate, gray, grayBase) : null;
    if (copy) copies.set(id, copy.bar);
  }
  if (!copies.size) return document;
  const named = new Map<string, number>();
  const direct = new Map<string, number>();
  const count = (map: Map<string, number>, id: string) => map.set(id, (map.get(id) ?? 0) + 1);
  for (const [key, value] of Object.entries(document)) {
    if (key !== "skins") visitStrings(value, (text) => { if (copies.has(text)) count(named, text); });
  }
  for (const placement of Object.values(document.placements)) {
    if (isRecord(placement) && typeof placement.skinOverrideId === "string" && copies.has(placement.skinOverrideId)) {
      count(direct, placement.skinOverrideId);
    }
  }
  for (const button of Object.values(document.buttons)) {
    if (isRecord(button) && typeof button.defaultSkinId === "string" && copies.has(button.defaultSkinId)) {
      count(direct, button.defaultSkinId);
    }
  }
  for (const id of [...copies.keys()]) if ((named.get(id) ?? 0) !== (direct.get(id) ?? 0)) copies.delete(id);
  if (!copies.size) return document;

  const placements: JsonRecord = { ...document.placements };
  for (const [key, placement] of Object.entries(placements)) {
    if (!isRecord(placement)) continue;
    const override = typeof placement.skinOverrideId === "string" ? placement.skinOverrideId : null;
    const button = typeof placement.buttonId === "string" ? document.buttons[placement.buttonId] : undefined;
    const drawn = override ?? (isRecord(button) && typeof button.defaultSkinId === "string" ? button.defaultSkinId : null);
    if (!drawn || !copies.has(drawn)) continue;
    const bar = copies.get(drawn);
    placements[key] = {
      ...placement,
      ...(override ? { skinOverrideId: DEFAULT_BUTTON_SKIN_ID } : {}),
      ...(bar && !placement.symbolBar ? { symbolBar: bar } : {})
    };
  }
  const buttons: JsonRecord = { ...document.buttons };
  for (const [key, button] of Object.entries(buttons)) {
    if (isRecord(button) && typeof button.defaultSkinId === "string" && copies.has(button.defaultSkinId)) {
      buttons[key] = { ...button, defaultSkinId: DEFAULT_BUTTON_SKIN_ID };
    }
  }
  const nextSkins: JsonRecord = { ...skins };
  for (const id of copies.keys()) delete nextSkins[id];
  if (!isRecord(skins[DEFAULT_BUTTON_SKIN_ID])) nextSkins[DEFAULT_BUTTON_SKIN_ID] = structuredClone(DEFAULT_BUTTON_SKIN);
  const replaced: JsonRecord = { skins: nextSkins, placements, buttons };
  return Object.fromEntries(Object.keys(document).map((key) =>
    [key, Object.hasOwn(replaced, key) ? replaced[key] : document[key]])) as T;
}

/** Fold gray copies, then apply the three cleanup steps; returns the same object when nothing changes. */
export function cleanUpButtonDocumentSkins<T>(input: T): T {
  const document = foldGrayCopiesIntoDefaultGray(input);
  if (!isRecord(document) || !isRecord(document.skins)) return document;
  let changed = document !== input;
  const original = document.skins;
  const skins: JsonRecord = { ...original };

  // 1. Keys saved before Main keys existed.
  const renamed = new Map<string, string>();
  const fixedKeys = new Set<string>();
  for (const [id, candidate] of Object.entries(original)) {
    if (!isRecord(candidate)) continue;
    const upgraded = upgradeLegacyMainKeySkin(candidate);
    let nextId = id;
    if (id.includes(LEGACY_KEY_ID)) {
      const base = id.replace(`${LEGACY_KEY_ID}-key-`, "main-key-").replaceAll(LEGACY_KEY_ID, "main-key");
      nextId = base;
      for (let suffix = 2; Object.hasOwn(skins, nextId) && nextId !== id; suffix += 1) nextId = `${base}-${suffix}`;
    }
    if (!upgraded && nextId === id) continue;
    delete skins[id];
    skins[nextId] = { ...(upgraded?.skin ?? candidate), id: nextId };
    if (nextId !== id) renamed.set(id, nextId);
    if (upgraded?.fixed) fixedKeys.add(nextId);
    changed = true;
  }
  let rest: JsonRecord = { ...document };
  delete rest.skins;
  if (renamed.size) rest = mapStrings(rest, (text) => renamed.get(text) ?? text) as JsonRecord;
  if (fixedKeys.size) rememberFixedKeySizes(rest, skins, fixedKeys);

  // 2. Skins nothing uses.
  const uses = new Map<string, number>();
  visitStrings(rest, (text) => { if (Object.hasOwn(skins, text)) uses.set(text, (uses.get(text) ?? 0) + 1); });
  for (const id of Object.keys(skins)) {
    if (uses.has(id) || KEPT_SKIN_IDS.has(id)) continue;
    delete skins[id];
    changed = true;
  }

  // 3. Identical skins stored once.
  const refs = placementSkinRefs(rest, skins);
  const buckets = new Map<string, string[]>();
  for (const [id, skin] of Object.entries(skins)) {
    if (!isRecord(skin)) continue;
    const quick = `${String(skin.structure ?? "").length}:${String(skin.base ?? "").length}:${String(skin.pressed ?? "").length}`;
    const bucket = buckets.get(quick);
    if (bucket) bucket.push(id);
    else buckets.set(quick, [id]);
  }
  const merged = new Map<string, string>();
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    const groups = new Map<string, string[]>();
    for (const id of bucket) {
      const key = lookKey(skins[id] as JsonRecord);
      const group = groups.get(key);
      if (group) group.push(id);
      else groups.set(key, [id]);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const name = (id: string) => String((skins[id] as JsonRecord).name ?? "");
      const [keeper, ...copies] = [...group].sort((left, right) =>
        Number(KEPT_SKIN_IDS.has(right)) - Number(KEPT_SKIN_IDS.has(left)) ||
        (uses.get(right) ?? 0) - (uses.get(left) ?? 0) ||
        name(left).length - name(right).length ||
        (left < right ? -1 : left > right ? 1 : 0));
      const keeperSkin = { ...(skins[keeper] as JsonRecord) };
      const members = new Set([keeper]);
      let baseline = baselineOf(keeperSkin);
      for (const copy of copies) {
        const copyBaseline = baselineOf(skins[copy]);
        // Two records that size the same Button differently stay apart.
        if (!baselinesAgree(members, baseline, copy, copyBaseline, refs)) continue;
        baseline = { ...copyBaseline, ...baseline };
        members.add(copy);
        merged.set(copy, keeper);
        delete skins[copy];
      }
      if (members.size < 2) continue;
      if (Object.keys(baseline).length) {
        const keeperMetadata = isRecord(keeperSkin.metadata) ? keeperSkin.metadata : {};
        skins[keeper] = { ...keeperSkin, metadata: { ...keeperMetadata, buttonSkinFamilyBaseline: baseline } };
      }
      changed = true;
    }
  }
  if (merged.size) rest = mapStrings(rest, (text) => merged.get(text) ?? text) as JsonRecord;

  if (!changed) return document;
  // Keep the document's key order so saved files only differ where skins changed.
  return Object.fromEntries(Object.keys(document).map((key) => [key, key === "skins" ? skins : rest[key]])) as T;
}
