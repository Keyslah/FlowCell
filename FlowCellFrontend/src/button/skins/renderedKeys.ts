import type { ButtonSkin } from "../types.js";

/**
 * Main keys. A saved Main key holds only the key's shape, size, label and press travel; its picture comes
 * from the active Main look (Icelandic lava sand, Nordic Moss or Shrubland Australian gravel). Every window
 * paints Main keys in that look, so the Button Editor, Pop-outs and Fans show what the Main page shows.
 */
export const MAIN_KEY_MATERIAL_ATTRIBUTE = "data-flowcell-main-key-material";

/** The saved picture of a Main key: one transparent pixel, replaced by the active look's render when drawn. */
export const MAIN_KEY_PLACEHOLDER_SPRITE = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";

/** One rendered key of a Main look, generated from its Key Studio renders. */
export interface RenderedKey {
  /** Base64 WebP strip of every press frame, side by side. */
  sprite: string;
  /** Bundled WebP asset for a generated, runtime-only Main skin. */
  spriteUrl?: string;
  /** Picture left, top, width and height around a core of the key's own size, in CSS px. */
  picture: readonly [number, number, number, number];
  frames: number;
  /** The --cc-travel-profile value: hover frame, flush frame, then depth %,label y for every frame. */
  profile: string;
}

export type RenderedKeySet = Readonly<Record<string, RenderedKey>>;

const MAIN_KEY_NAME = /^main key\b/i;
// Keys saved before Main keys existed; load-time cleanup renames them, and drawing still recognizes them.
const LEGACY_KEY_NAME = /^chipped concrete key (\d{3})(?: ?([a-z]))?$/i;
// Tool-set packages name their skins after the file ("skin-1-Chipped-Concrete-Key-100-b", "skin-1-Main-Key-100").
const PACKAGE_KEY_NAME = /^skin-\d+-(?:chipped-concrete|main)-key-(\d{3})(?:-([a-z]))?$/i;
const LEGACY_FAMILY_NAME = /^chipped concrete(?: ?\d+)?$/i;
const CORE_WIDTH = /<div data-core style="[^"]*?\bwidth:([0-9.]+)px/;
const SPRITE = /data:image\/webp;base64,[A-Za-z0-9+/=]+/;
const PICTURE_BOX = /(<span data-anim="cc" style="[^"]*?)left:-?[0-9.]+px;top:-?[0-9.]+px;width:[0-9.]+px;height:[0-9.]+px/;
const EMBEDDED_SKIN_ID = /^flowcell-theme-embedded-[0-9a-f]{8}(?:-\d+)?(?:-variant-\d+)?$/;
const PACKED_SKIN_NAME = /^skin-\d+$/;

/** The key width a Main key skin draws as ("k100"), from its core. */
export function mainKeyWidthName(skin: Pick<ButtonSkin, "structure">): string | null {
  const width = Number(CORE_WIDTH.exec(skin.structure)?.[1]);
  return Number.isFinite(width) && width > 0 ? `k${String(Math.round(width)).padStart(3, "0")}` : null;
}

/** Saved Main key names follow their key's width ("Main key 100"). */
export function mainKeySkinName(skin: Pick<ButtonSkin, "structure">): string | null {
  const key = mainKeyWidthName(skin);
  return key ? `Main key ${key.slice(1)}` : null;
}

export function withMainKeyPlaceholderSprite(source: string): string {
  return source.replace(SPRITE, `data:image/webp;base64,${MAIN_KEY_PLACEHOLDER_SPRITE}`);
}

/**
 * The rendered key a twelve-frame Main key skin draws ("k100", or a legacy lettered "k100b"), or null for
 * every other skin. Main keys are named "Main key ..."; legacy names and packed imports are recognized too.
 * Only the twelve-frame key format qualifies, so picture skins and custom skins are never repainted.
 */
export function renderedKeyName(skin: ButtonSkin): string | null {
  if (!skin.base.includes("--cc-travel-profile") || !skin.structure.includes('data-anim="cc"') ||
      !skin.structure.includes('data-anim="cl"')) return null;
  const name = skin.name.trim();
  const legacy = LEGACY_KEY_NAME.exec(name) ?? PACKAGE_KEY_NAME.exec(name);
  if (legacy) {
    // Family variants keep the family's name, so the drawn width always comes from the key itself.
    const own = mainKeyWidthName(skin);
    return own === `k${legacy[1]}` ? `${own}${legacy[2]?.toLowerCase() ?? ""}` : own;
  }
  // Program appearance imports can lose the original key name and retain only
  // a packed skin-N label. Match the generated embedded identity and the full
  // Key Studio structure so unrelated custom skins are never repainted.
  const embeddedKey = EMBEDDED_SKIN_ID.test(skin.id) && PACKED_SKIN_NAME.test(name) &&
    SPRITE.test(skin.structure) && PICTURE_BOX.test(skin.structure) &&
    skin.structure.includes("background-size:1200% 100%") &&
    skin.structure.includes("var(--cc-motion-frame,0%)") &&
    skin.structure.includes("var(--cc-motion-label-y,0px)");
  if (!MAIN_KEY_NAME.test(name) && !LEGACY_FAMILY_NAME.test(name) && !embeddedKey) return null;
  return mainKeyWidthName(skin);
}

/** A saved Main key name, including the eight-frame keys of the oldest saves. */
export function isMainKeySkinName(name: string): boolean {
  const trimmed = name.trim();
  return MAIN_KEY_NAME.test(trimmed) || LEGACY_KEY_NAME.test(trimmed) || PACKAGE_KEY_NAME.test(trimmed) ||
    LEGACY_FAMILY_NAME.test(trimmed);
}
