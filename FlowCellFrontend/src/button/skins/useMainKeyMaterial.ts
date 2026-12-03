import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ButtonSkin } from "../types";
import {
  CONCRETE_MOSS_KEY_MATERIAL,
  MAIN_KEY_MATERIAL_ATTRIBUTE,
  concreteMossKeyTwin,
  type ConcreteMossKeySet
} from "./concreteMossKeyTwin";
import {
  claimMainKeySlot,
  mainKeySlot,
  mainKeySlotsVersion,
  releaseMainKeySlot,
  subscribeMainKeySlots
} from "./mainKeyVariants";
import { ICELANDIC_LAVA_SAND_KEY_MATERIAL, icelandicLavaSandKeyTwin } from "./icelandicLavaSandKeyTwin";
import { NORDIC_MOSS_KEY_MATERIAL, nordicMossKeyTwin } from "./nordicMossKeyTwin";
import { SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL, shrublandAustralianGravelKeyTwin } from "./shrublandAustralianGravelKeyTwin";
import { PLASTERED_WALL_03_KEY_MATERIAL, plasteredWall03KeyTwin } from "./plasteredWall03KeyTwin";
import { renderedKeyGroup } from "./renderedKeyTwin";

// Only import the material selected for Main. All hosts share the same request.
const keyLoaders = new Map<string, () => Promise<ConcreteMossKeySet>>([
  [CONCRETE_MOSS_KEY_MATERIAL, async () => (await import("./concreteMossKeys")).CONCRETE_MOSS_KEYS],
  [PLASTERED_WALL_03_KEY_MATERIAL, async () => (await import("./plasteredWall03Keys")).PLASTERED_WALL_03_KEYS],
  [NORDIC_MOSS_KEY_MATERIAL, async () => (await import("./nordicMossKeys")).NORDIC_MOSS_KEYS],
  [ICELANDIC_LAVA_SAND_KEY_MATERIAL, async () => (await import("./icelandicLavaSandKeys")).ICELANDIC_LAVA_SAND_KEYS],
  [SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL, async () => (await import("./shrublandAustralianGravelKeys")).SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS]
]);
// A null entry means the import failed and the hosts can display their saved skins.
const keySets = new Map<string, ConcreteMossKeySet | null>();
const loading = new Set<string>();
let previousMaterial: string | null = null;
let observer: MutationObserver | null = null;
const listeners = new Set<() => void>();
const renderers = new WeakMap<ConcreteMossKeySet, (skin: ButtonSkin) => ButtonSkin>();

function rootMaterial(): string | null {
  return typeof document === "undefined" ? null : document.documentElement.getAttribute(MAIN_KEY_MATERIAL_ATTRIBUTE);
}

function notify(): void {
  for (const listener of listeners) listener();
}

function ensureKeys(): void {
  const material = rootMaterial();
  if (material !== previousMaterial) {
    if (previousMaterial && keySets.get(previousMaterial) === null) keySets.delete(previousMaterial);
    previousMaterial = material;
  }
  if (!material || keySets.has(material) || loading.has(material)) return;
  const load = keyLoaders.get(material);
  if (!load) return;
  loading.add(material);
  void load().then((keys) => { keySets.set(material, keys); }).catch((error) => {
    console.warn(`Could not load Main key material '${material}'.`, error);
    if (material === rootMaterial()) keySets.set(material, null);
  }).finally(() => {
    loading.delete(material);
    notify();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!observer && typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    observer = new MutationObserver(() => {
      ensureKeys();
      notify();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: [MAIN_KEY_MATERIAL_ATTRIBUTE] });
  }
  ensureKeys();
  return () => {
    listeners.delete(listener);
    if (!listeners.size && observer) {
      observer.disconnect();
      observer = null;
    }
  };
}

function currentKeys(): ConcreteMossKeySet | null {
  const material = rootMaterial();
  return material ? keySets.get(material) ?? null : null;
}

function materialReady(): boolean {
  const material = rootMaterial();
  return material !== null && (!keyLoaders.has(material) || keySets.has(material));
}

/** The saved Main appearance has been applied and its key renderer has settled. */
export function useMainKeyMaterialReady(): boolean {
  return useSyncExternalStore(subscribe, materialReady, () => false);
}

/** The Main key a host draws, so a look with several renders per key width gives it a picture of its own. */
export interface MainKeyIdentity {
  /** The Main Button or control id. */
  id: string;
  /** Panel content; keys that always show keep their pictures when another panel opens. */
  panel?: boolean;
}

/**
 * Main page only: draw Chipped Concrete keys in the selected rendered material, or as saved.
 * Looks with several renders per key width give each identified key its own picture.
 */
export function useMainKeyMaterial(identity?: MainKeyIdentity): ((skin: ButtonSkin) => ButtonSkin) | undefined {
  const loaded = useSyncExternalStore(subscribe, currentKeys, () => null);
  const slots = useSyncExternalStore(subscribeMainKeySlots, mainKeySlotsVersion, () => 0);
  const id = identity?.id ?? null;
  const priority = identity?.panel ? 1 : 0;
  const nordicKeys = keySets.get(NORDIC_MOSS_KEY_MATERIAL);
  const lavaKeys = keySets.get(ICELANDIC_LAVA_SAND_KEY_MATERIAL);
  const gravelKeys = keySets.get(SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL);
  const perKey = loaded !== null && (loaded === nordicKeys || loaded === lavaKeys || loaded === gravelKeys);
  // The key's width is known only once ButtonHost draws its final skin, so the claim follows every draw.
  const group = useRef<string | null>(null);
  const claimed = useRef<string | null>(null);
  useLayoutEffect(() => {
    const next = perKey && id && group.current ? id : null;
    if (next && group.current) claimMainKeySlot({ id: next, group: group.current, priority });
    if (claimed.current && claimed.current !== next) releaseMainKeySlot(claimed.current);
    claimed.current = next;
  });
  useLayoutEffect(() => () => {
    if (claimed.current) releaseMainKeySlot(claimed.current);
    claimed.current = null;
  }, []);
  const drawPerKey = useMemo(() => {
    void slots; // any claim can move this key's slot, so a new claim makes a new draw function
    if (!perKey || !loaded) return undefined;
    const pick = id ? (poolSize: number) => mainKeySlot(id, poolSize) : undefined;
    return (skin: ButtonSkin) => {
      group.current = renderedKeyGroup(skin);
      return loaded === gravelKeys ? shrublandAustralianGravelKeyTwin(skin, loaded, pick)
        : loaded === lavaKeys ? icelandicLavaSandKeyTwin(skin, loaded, pick) : nordicMossKeyTwin(skin, loaded, pick);
    };
  }, [perKey, loaded, gravelKeys, lavaKeys, id, slots]);
  if (!loaded) return undefined;
  if (drawPerKey) return drawPerKey;
  let render = renderers.get(loaded);
  if (!render) {
    render = loaded === keySets.get(PLASTERED_WALL_03_KEY_MATERIAL)
      ? (skin: ButtonSkin) => plasteredWall03KeyTwin(skin, loaded)
      : (skin: ButtonSkin) => concreteMossKeyTwin(skin, loaded);
    renderers.set(loaded, render);
  }
  return render;
}
