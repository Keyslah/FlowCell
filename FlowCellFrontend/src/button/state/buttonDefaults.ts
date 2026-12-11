import {
  BUTTON_STATE_SCHEMA_VERSION,
  type ButtonDocumentSettings,
  type ButtonStateDocument
} from "../types.js";
import {
  DEFAULT_BUTTON_SKIN,
  DEFAULT_BUTTON_SKIN_ID,
  applyDefaultGraySizingPreset
} from "../skins/defaultButtonSkin.js";
import {
  MAIN_KEY_BUTTON_SKIN,
  MAIN_KEY_BUTTON_SKIN_ID,
  applyMainKeySizingPreset
} from "../skins/mainKeyButtonSkin.js";
import { BUTTON_SKIN_SECTION_ORDER } from "../skins/buttonSkinFormat.js";

export const DEFAULT_BUTTON_SURFACE_ID = "surface-button-editor-main";

export const DEFAULT_BUTTON_DOCUMENT_SETTINGS: ButtonDocumentSettings = {
  gridSize: 8,
  snapTolerance: 8,
  buttonSpacingMm: 0,
  defaultGap: 0,
  defaultSurfacePadding: 8,
  defaultSkinId: DEFAULT_BUTTON_SKIN_ID,
  defaultMinimumFontSize: 8,
  allowSurfaceAutoExpansion: false
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Keep immutable skin source strings out of the deep clone. Different skins and
 * independent editable documents can safely share identical string values.
 */
function cloneDocumentWithSharedFamilyStrings<T>(value: T): T | undefined {
  if (!isRecord(value) || !isRecord(value.skins) || !isRecord(value.placements)) return;

  const skins = { ...value.skins };
  const families = new Map<string, Record<string, string>>();
  const sections = new Map<string, Record<string, string>>();
  const strings = new Map<string, string>();
  const shareString = (text: string): string => {
    const existing = strings.get(text);
    if (existing !== undefined) return existing;
    strings.set(text, text);
    return text;
  };
  for (const [id, skin] of Object.entries(skins)) {
    if (!isRecord(skin)) continue;
    const source: Record<string, string> = {};
    const skeleton = { ...skin };
    for (const section of BUTTON_SKIN_SECTION_ORDER) {
      if (typeof skin[section] !== "string") continue;
      source[section] = shareString(skin[section]);
      skeleton[section] = "";
    }
    if (Object.keys(source).length) sections.set(id, source);
    skins[id] = skeleton;
    if (!isRecord(skin.metadata)) continue;
    const family = skin.metadata.buttonSkinEmbeddedVariants;
    if (!isRecord(family)) continue;
    const entries = Object.entries(family);
    if (!entries.length || !entries.every(([count, source]) =>
      /^(0|[1-9][0-9]*)$/.test(count) && typeof source === "string")) continue;

    const pooled = Object.fromEntries(entries.map(([count, source]) => [count, shareString(source as string)]));
    families.set(id, pooled);
    skeleton.metadata = { ...skin.metadata, buttonSkinEmbeddedVariants: {} };
  }
  if (!families.size && !sections.size) return;

  const skeleton = { ...value, skins };
  const cloned = typeof structuredClone === "function"
    ? structuredClone(skeleton)
    : JSON.parse(JSON.stringify(skeleton)) as Record<string, unknown>;
  const clonedSkins = cloned.skins as Record<string, { metadata: Record<string, unknown> }>;
  for (const [id, source] of sections) {
    Object.assign(clonedSkins[id], source);
  }
  for (const [id, family] of families) {
    clonedSkins[id].metadata.buttonSkinEmbeddedVariants = family;
  }
  return cloned as T;
}

export function cloneButtonDocument<T>(value: T): T {
  const optimized = cloneDocumentWithSharedFamilyStrings(value);
  if (optimized !== undefined) return optimized;
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createButtonStateDocument(): ButtonStateDocument {
  return {
    schemaVersion: BUTTON_STATE_SCHEMA_VERSION,
    revision: 0,
    buttons: {},
    placements: {},
    surfaces: {
      [DEFAULT_BUTTON_SURFACE_ID]: {
        id: DEFAULT_BUTTON_SURFACE_ID,
        name: "Button Workspace",
        kind: "main",
        width: 960,
        height: 640,
        placementIds: [],
        visualOverflowAllowance: 24,
        uniformButtonSize: null
      }
    },
    skins: {
      [DEFAULT_BUTTON_SKIN_ID]: cloneButtonDocument(DEFAULT_BUTTON_SKIN),
      [MAIN_KEY_BUTTON_SKIN_ID]: cloneButtonDocument(MAIN_KEY_BUTTON_SKIN)
    },
    themeOverrides: {},
    popoutUnits: {},
    fanSetups: {},
    settings: cloneButtonDocument(DEFAULT_BUTTON_DOCUMENT_SETTINGS)
  };
}

export function ensureButtonSkinSizingPresets(document: ButtonStateDocument): boolean {
  let changed = false;
  for (const skin of Object.values(document.skins)) {
    if (applyMainKeySizingPreset(skin)) changed = true;
    if (applyDefaultGraySizingPreset(skin)) changed = true;
  }
  return changed;
}

/** Main owns its Main key appearance; shared Button defaults remain neutral. */
export function ensureMainPageSkinDefaults(document: ButtonStateDocument): boolean {
  let changed = ensureButtonSkinSizingPresets(document);
  const mainKey = document.skins[MAIN_KEY_BUTTON_SKIN_ID];
  if (!mainKey) {
    document.skins[MAIN_KEY_BUTTON_SKIN_ID] = cloneButtonDocument(MAIN_KEY_BUTTON_SKIN);
    changed = true;
  }
  // Preserve every explicit placement assignment, including custom Main keys.
  for (const placement of Object.values(document.placements)) {
    const kind = document.surfaces[placement.surfaceId]?.kind;
    const skinId = document.buttons[placement.buttonId]?.defaultSkinId;
    if ((kind !== "main" && kind !== "panel") || placement.skinOverrideId !== null ||
      (skinId !== DEFAULT_BUTTON_SKIN_ID && skinId !== MAIN_KEY_BUTTON_SKIN_ID)) continue;
    placement.skinOverrideId = MAIN_KEY_BUTTON_SKIN_ID;
    changed = true;
  }
  // This exact bundled record default was host-assigned by the former global migration.
  // User skin assignment writes placement overrides, never Button.defaultSkinId.
  if (!mainKey || BUTTON_SKIN_SECTION_ORDER.every((section) => mainKey[section] === MAIN_KEY_BUTTON_SKIN[section])) {
    if (document.settings.defaultSkinId === MAIN_KEY_BUTTON_SKIN_ID) {
      document.settings.defaultSkinId = DEFAULT_BUTTON_SKIN_ID;
      changed = true;
    }
    for (const button of Object.values(document.buttons)) {
      if (button.defaultSkinId !== MAIN_KEY_BUTTON_SKIN_ID) continue;
      button.defaultSkinId = DEFAULT_BUTTON_SKIN_ID;
      changed = true;
    }
  }
  return changed;
}

export function createStableButtonId(prefix: string): string {
  const normalizedPrefix = prefix.trim().replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "") || "id";
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) {
    return `${normalizedPrefix}-${uuid}`;
  }
  return `${normalizedPrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
