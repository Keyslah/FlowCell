import type { ButtonSkin } from "../types.js";
import { BUTTON_SKIN_SECTION_ORDER, createEmptyButtonSkinSections } from "./buttonSkinFormat.js";
import { parseButtonSkinPaste } from "./skinPasteParser.js";
import { mainKeyFamilySources as authoredFamilySources } from "./mainKeyFamily.js";

const sizingPreset = "--flowcell-sizing-default: proportional;\n--flowcell-sizing-responsive: 0;";
const mainKeyFamilySources = Object.fromEntries(Object.entries(authoredFamilySources).map(([count, variant]) => [count, {
  ...variant,
  source: variant.source.replace("=== base ===\n", `=== base ===\n${sizingPreset}\n`)
}]));

/** Main page and panel Buttons default to the Main key: a key sized by its label and painted in the active Main look. */
export const MAIN_KEY_BUTTON_SKIN_ID = "skin-main-key-family-default";
/** The bundled label-length family a saved Main key names in metadata.buttonSkinFamily. */
export const MAIN_KEY_FAMILY_NAME = "Main key";
const counts = Object.keys(mainKeyFamilySources).map(Number).sort((a, b) => a - b);
const skins = new Map<number, ButtonSkin>();
const labelWidths = new Map<string, number>();

function measureLabelWidth(label: string, textSizeOverride?: number): number | null {
  const key = JSON.stringify([label, textSizeOverride]);
  const cached = labelWidths.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === "undefined" || !document.body) return null;

  // The Main key owns this width rule: measure its authored font and add its
  // authored side padding before selecting an existing key. Do not impose
  // these insets on other skins through the shared text fitter.
  const template = document.createElement("template");
  template.innerHTML = skinForCount(counts[0]).structure;
  const sourceCore = template.content.querySelector<HTMLElement>("[data-core]");
  const sourceLabel = template.content.querySelector<HTMLElement>('[data-anim="cl"]');
  if (!sourceCore || !sourceLabel) return null;
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none";
  const core = sourceCore.cloneNode(false) as HTMLElement;
  const carrier = sourceLabel.cloneNode(false) as HTMLElement;
  if (textSizeOverride !== undefined) carrier.style.fontSize = `${textSizeOverride}px`;
  carrier.textContent = label;
  core.append(carrier);
  probe.attachShadow({ mode: "open" }).append(core);
  document.body.append(probe);
  try {
    const range = document.createRange();
    range.selectNodeContents(carrier);
    const textWidth = range.getBoundingClientRect().width;
    if (!Number.isFinite(textWidth) || textWidth < 0 || (label.length > 0 && textWidth === 0)) return null;
    const style = getComputedStyle(carrier);
    const width = textWidth +
      (Number.parseFloat(style.paddingLeft) || 0) +
      (Number.parseFloat(style.paddingRight) || 0);
    if (!Number.isFinite(width) || width < 0 || (label.length > 0 && width === 0)) return null;
    labelWidths.set(key, width);
    return width;
  } catch {
    return null;
  } finally {
    probe.remove();
  }
}

function variantCount(label: string, preferredWidth?: number, textSizeOverride?: number): number {
  if (preferredWidth !== undefined && Number.isFinite(preferredWidth) && preferredWidth > 0) {
    return counts.reduce((best, count) =>
      Math.abs(mainKeyFamilySources[String(count)].width - preferredWidth) <=
      Math.abs(mainKeyFamilySources[String(best)].width - preferredWidth) ? count : best);
  }
  const requiredWidth = measureLabelWidth(label, textSizeOverride);
  // Non-DOM consumers cannot measure text. Use the widest authored source rather
  // than persisting an undersized character-count guess.
  return counts.find((count) => requiredWidth !== null &&
    mainKeyFamilySources[String(count)].width >= requiredWidth) ?? counts[counts.length - 1];
}

function skinForCount(count: number): ButtonSkin {
  const cached = skins.get(count);
  if (cached) return cached;
  const variant = mainKeyFamilySources[String(count)];
  const parsed = parseButtonSkinPaste(variant.source);
  if (!parsed.ok) throw new Error(`Bundled Main key ${count}: ${parsed.message}`);
  const skin: ButtonSkin = {
    id: `skin-main-key-bundled-${count}`,
    name: `Main key ${String(Math.round(variant.width)).padStart(3, "0")}`,
    ...createEmptyButtonSkinSections(),
    ...parsed.sections,
    metadata: { bundled: true },
    compileCache: null
  };
  skins.set(count, skin);
  return skin;
}

/** Main's minimize, maximize and close controls show a plain 24 px white symbol on their key, in every window. */
export function mainWindowSymbolSkin(skin: ButtonSkin): ButtonSkin {
  const structure = skin.structure
    .replace(/(<span data-anim="cl" style=")([^"]*)"/, (_match, start, style: string) => {
      const retained = style.split(";").filter((rule) =>
        !/^(?:font-size|line-height|padding|color|mix-blend-mode|text-shadow|-webkit-text-stroke):/.test(rule.trim()));
      return `${start}${retained.join(";")};font-size:24px;line-height:1;padding:0;color:#fff"`;
    });
  return { ...skin, structure, compileCache: null };
}

/** Literal authored variants; the shared host retains all sizing and input behavior. */
export function getMainKeyButtonSkin(label: string, preferredWidth?: number, textSizeOverride?: number): ButtonSkin {
  return skinForCount(variantCount(label, preferredWidth, textSizeOverride));
}

export function getMainKeyButtonSize(label: string, preferredWidth?: number, textSizeOverride?: number, rowHeight?: number): { width: number; height: number } {
  const { width, height } = mainKeyFamilySources[String(variantCount(label, preferredWidth, textSizeOverride))];
  // Pick the key using authored typography and padding, then scale both axes
  // together to the row height. Label length must never change the text scale.
  const targetHeight = rowHeight ?? height;
  return { width: width * targetHeight / height, height: targetHeight };
}

/** The bundled Main key of one core width (48 to 164 px in steps of 4), or null for any other width. */
export function getMainKeySkinForWidth(width: number): ButtonSkin | null {
  const rounded = Math.round(width);
  const count = [...counts].reverse().find((candidate) =>
    Math.round(mainKeyFamilySources[String(candidate)].width) === rounded);
  return count === undefined ? null : skinForCount(count);
}

/** The Main key family source closest to a label-length count, for saved keys that name the family. */
export function mainKeyFamilySource(count: number): { count: number; source: string } {
  const nearest = [...counts].sort((left, right) => Math.abs(left - count) - Math.abs(right - count) || right - left)[0];
  return { count: nearest, source: mainKeyFamilySources[String(nearest)].source };
}

export const MAIN_KEY_BUTTON_SKIN: ButtonSkin = {
  ...skinForCount(6),
  id: MAIN_KEY_BUTTON_SKIN_ID,
  name: "Main key",
  metadata: {
    bundled: true,
    buttonSkinEmbeddedVariants: Object.fromEntries(Object.entries(mainKeyFamilySources)
      .map(([count, variant]) => [count, variant.source]))
  }
};

export function isBundledMainKeyDefaultSkin(skin: ButtonSkin): boolean {
  if (skin.id !== MAIN_KEY_BUTTON_SKIN_ID) return false;
  const sources = skin.metadata.buttonSkinEmbeddedVariants;
  // Older saved defaults name the family and can hold any literal authored
  // variant. Keep their sizing policy here: they need measured text plus this
  // skin's padding, not the generic family's character-count lookup. Exact
  // section matching protects user edits even when the default ID remains.
  if (sources === undefined && skin.metadata.buttonSkinFamily === MAIN_KEY_FAMILY_NAME) {
    return counts.some((count) => matchesAuthoredVariant(skin, skinForCount(count)));
  }
  if (!matchesAuthoredVariant(skin, MAIN_KEY_BUTTON_SKIN)) return false;
  return Boolean(sources && typeof sources === "object" && !Array.isArray(sources) &&
    Object.keys(sources).length === counts.length &&
    counts.every((count) => sources[String(count)] === mainKeyFamilySources[String(count)].source ||
      sources[String(count)] === authoredFamilySources[String(count)].source));
}

function matchesAuthoredVariant(skin: ButtonSkin, authored: ButtonSkin): boolean {
  return BUTTON_SKIN_SECTION_ORDER.every((section) => section === "base"
    ? skin.base.replace(sizingPreset, "").trim() === authored.base.replace(sizingPreset, "").trim()
    : skin[section] === authored[section]);
}

/** Upgrade unchanged saved keys with this skin's non-visual sizing instructions. */
export function applyMainKeySizingPreset(skin: ButtonSkin): boolean {
  if (skin.base.includes("--flowcell-sizing-default") || skin.base.includes("--flowcell-sizing-responsive")) return false;
  if (!counts.some((count) => matchesAuthoredVariant(skin, skinForCount(count)))) return false;
  skin.base = `${sizingPreset}\n${skin.base}`;
  skin.compileCache = null;
  return true;
}

/** Recognize Main's unchanged default after settings imports rename a conflicting ID. */
export function isBundledMainPageKeySkin(value: unknown): value is ButtonSkin {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const skin = value as ButtonSkin;
  if (typeof skin.id !== "string" || !/^(?:settings-skin-)*skin-main-key-family-default(?:-\d+)*$/.test(skin.id) ||
    !skin.metadata || typeof skin.metadata !== "object" || Array.isArray(skin.metadata)) return false;
  // Family-named saves qualify for measured sizing, not the Main-theme
  // cleanup that removes accidentally inherited embedded skins.
  if (!skin.metadata.buttonSkinEmbeddedVariants) return false;
  return isBundledMainKeyDefaultSkin({ ...skin, id: MAIN_KEY_BUTTON_SKIN_ID });
}
