import { useEffect, useMemo, useState } from "react";
import { createButtonSkinFromFile } from "../editor/buttonSkinFiles";
import { getButtonSkinDirectory, listButtonSkinFiles, loadButtonSkinFile } from "../state/ButtonStateRepository";
import type { ButtonSkin } from "../types";
import {
  buttonSkinFamilyVariantPath,
  buttonSkinLabelCharacterCount,
  nearestButtonSkinFamilyPath,
  resolveEmbeddedButtonSkinFamilySource
} from "./buttonSkinFamily";
import { BUTTON_SKIN_FILE_EXTENSION } from "./buttonSkinFormat";
import { validateButtonSkin } from "./skinValidator";
import {
  MAIN_KEY_FAMILY_NAME,
  getMainKeyButtonSkin,
  isBundledMainKeyDefaultSkin,
  mainKeyFamilySource
} from "./mainKeyButtonSkin";

const pendingVariants = new Map<string, Promise<ButtonSkin | null>>();

async function readVariant(path: string): Promise<ButtonSkin | null> {
  try {
    const source = await loadButtonSkinFile(path);
    const skin = createButtonSkinFromFile(source, path, `skin-family-${path}`);
    return validateButtonSkin(skin).valid ? skin : null;
  } catch {
    return null;
  }
}

function loadFamilyVariant(relativePath: string): Promise<ButtonSkin | null> {
  const pending = pendingVariants.get(relativePath);
  if (pending) return pending;
  const request = (async () => {
    const directory = await getButtonSkinDirectory();
    const path = `${directory}/${relativePath}`;
    const exact = await readVariant(path);
    if (exact) return exact;
    const nearest = nearestButtonSkinFamilyPath(await listButtonSkinFiles(), path, directory);
    return nearest ? readVariant(nearest) : null;
  })().catch(() => null).finally(() => pendingVariants.delete(relativePath));
  pendingVariants.set(relativePath, request);
  return request;
}

/** Saved Main keys name the bundled Main key family: same label-length rules as a library family, no files. */
function bundledButtonSkinFamilySource(
  skin: ButtonSkin,
  placementId: string,
  label: string
): { count: number; source: string } | null {
  if (skin.metadata.buttonSkinFamily !== MAIN_KEY_FAMILY_NAME) return null;
  // The same baseline rule keeps each assignment's exact key at its original label length.
  if (!buttonSkinFamilyVariantPath(skin, placementId, label)) return null;
  return mainKeyFamilySource(buttonSkinLabelCharacterCount(label));
}

function embeddedButtonSkinVariant(
  skin: ButtonSkin,
  placementId: string,
  label: string,
  preferredWidth?: number,
  textSizeOverride?: number
): ButtonSkin | null {
  if (isBundledMainKeyDefaultSkin(skin)) {
    return getMainKeyButtonSkin(label, preferredWidth, textSizeOverride);
  }
  const variant = resolveEmbeddedButtonSkinFamilySource(skin, placementId, label) ??
    bundledButtonSkinFamilySource(skin, placementId, label);
  if (!variant) return null;
  try {
    const rendered = createButtonSkinFromFile(
      variant.source,
      `${skin.name}${BUTTON_SKIN_FILE_EXTENSION}`,
      `${skin.id}-variant-${variant.count}`
    );
    return validateButtonSkin(rendered).valid ? rendered : null;
  } catch {
    return null;
  }
}

/** Resolve the same authored variant for an explicit text-size action without a saved width hint. */
export async function resolveButtonSkinFamilyForTextSize(
  skin: ButtonSkin,
  placementId: string,
  label: string,
  textSizeOverride?: number
): Promise<ButtonSkin> {
  const embedded = embeddedButtonSkinVariant(skin, placementId, label, undefined, textSizeOverride);
  if (embedded) return embedded;
  const path = skin.metadata.buttonSkinFamily === MAIN_KEY_FAMILY_NAME ? null : buttonSkinFamilyVariantPath(skin, placementId, label);
  return (path ? await loadFamilyVariant(path) : null) ?? skin;
}

export function useButtonSkinFamily(
  skin: ButtonSkin,
  placementId: string,
  label: string,
  preferredWidth?: number,
  textSizeOverride?: number
): ButtonSkin {
  const path = skin.metadata.buttonSkinFamily === MAIN_KEY_FAMILY_NAME ? null : buttonSkinFamilyVariantPath(skin, placementId, label);
  const embedded = useMemo(
    () => embeddedButtonSkinVariant(skin, placementId, label, preferredWidth, textSizeOverride),
    [skin, placementId, label, preferredWidth, textSizeOverride]
  );
  const [variant, setVariant] = useState<{ path: string; skin: ButtonSkin } | null>(null);
  useEffect(() => {
    setVariant(null);
    if (!path) return;
    let active = true;
    void loadFamilyVariant(path).then((loadedSkin) => {
      if (active && loadedSkin) setVariant({ path, skin: loadedSkin });
    });
    return () => { active = false; };
  }, [path]);
  return embedded ?? (variant && variant.path === path ? variant.skin : skin);
}
