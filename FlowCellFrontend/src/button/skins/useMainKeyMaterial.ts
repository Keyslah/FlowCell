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

// Rendered keys load only while their Main page theme is active.
let keys: ConcreteMossKeySet | null = null;
let loading = false;
let plasterKeys: ConcreteMossKeySet | null = null;
let plasterLoading = false;
let nordicKeys: ConcreteMossKeySet | null = null;
let nordicLoading = false;
let lavaKeys: ConcreteMossKeySet | null = null;
let lavaLoading = false;
let gravelKeys: ConcreteMossKeySet | null = null;
let gravelLoading = false;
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
  if (material === CONCRETE_MOSS_KEY_MATERIAL && !keys && !loading) {
    loading = true;
    void import("./concreteMossKeys")
      .then((module) => { keys = module.CONCRETE_MOSS_KEYS; notify(); })
      .catch(() => {})
      .finally(() => { loading = false; });
  } else if (material === PLASTERED_WALL_03_KEY_MATERIAL && !plasterKeys && !plasterLoading) {
    plasterLoading = true;
    void import("./plasteredWall03Keys")
      .then((module) => { plasterKeys = module.PLASTERED_WALL_03_KEYS; notify(); })
      .catch(() => {})
      .finally(() => { plasterLoading = false; });
  } else if (material === NORDIC_MOSS_KEY_MATERIAL && !nordicKeys && !nordicLoading) {
    nordicLoading = true;
    void import("./nordicMossKeys")
      .then((module) => { nordicKeys = module.NORDIC_MOSS_KEYS; notify(); })
      .catch(() => {})
      .finally(() => { nordicLoading = false; });
  } else if (material === ICELANDIC_LAVA_SAND_KEY_MATERIAL && !lavaKeys && !lavaLoading) {
    lavaLoading = true;
    void import("./icelandicLavaSandKeys")
      .then((module) => { lavaKeys = module.ICELANDIC_LAVA_SAND_KEYS; notify(); })
      .catch(() => {})
      .finally(() => { lavaLoading = false; });
  } else if (material === SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL && !gravelKeys && !gravelLoading) {
    gravelLoading = true;
    void import("./shrublandAustralianGravelKeys")
      .then((module) => { gravelKeys = module.SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS; notify(); })
      .catch(() => {})
      .finally(() => { gravelLoading = false; });
  }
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
  return material === CONCRETE_MOSS_KEY_MATERIAL ? keys
    : material === PLASTERED_WALL_03_KEY_MATERIAL ? plasterKeys
      : material === NORDIC_MOSS_KEY_MATERIAL ? nordicKeys
        : material === ICELANDIC_LAVA_SAND_KEY_MATERIAL ? lavaKeys
          : material === SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL ? gravelKeys : null;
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
  }, [perKey, loaded, id, slots]);
  if (!loaded) return undefined;
  if (drawPerKey) return drawPerKey;
  let render = renderers.get(loaded);
  if (!render) {
    render = loaded === plasterKeys
      ? (skin: ButtonSkin) => plasteredWall03KeyTwin(skin, loaded)
      : (skin: ButtonSkin) => concreteMossKeyTwin(skin, loaded);
    renderers.set(loaded, render);
  }
  return render;
}
