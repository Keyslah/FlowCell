import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ButtonSkin } from "../types";
import { MAIN_KEY_MATERIAL_ATTRIBUTE, type RenderedKeySet } from "./renderedKeys";
import {
  claimMainKeySlot,
  mainKeyPreferredSlot,
  mainKeySlot,
  mainKeySlotsVersion,
  releaseMainKeySlot,
  subscribeMainKeySlots
} from "./mainKeyVariants";
import { mainKeyPicksVersion, publishMainKeyPick, readMainKeyPick, subscribeMainKeyPicks } from "./mainKeyPicks";
import { ICELANDIC_LAVA_SAND_KEY_MATERIAL, icelandicLavaSandKeyTwin } from "./icelandicLavaSandKeyTwin";
import { NORDIC_MOSS_KEY_MATERIAL, nordicMossKeyTwin } from "./nordicMossKeyTwin";
import { SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL, shrublandAustralianGravelKeyTwin } from "./shrublandAustralianGravelKeyTwin";
import { chooseRenderedKey, renderedKeyGroup, type RenderedKeyPick } from "./renderedKeyTwin";

type KeyTwin = (skin: ButtonSkin, keys: RenderedKeySet, pick?: RenderedKeyPick) => ButtonSkin;

// Only import the material selected for Main. All hosts share the same request.
const keyLoaders = new Map<string, () => Promise<RenderedKeySet>>([
  [NORDIC_MOSS_KEY_MATERIAL, async () => (await import("./nordicMossKeys")).NORDIC_MOSS_KEYS],
  [ICELANDIC_LAVA_SAND_KEY_MATERIAL, async () => (await import("./icelandicLavaSandKeys")).ICELANDIC_LAVA_SAND_KEYS],
  [SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL, async () => (await import("./shrublandAustralianGravelKeys")).SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS]
]);
const keyTwins = new Map<string, KeyTwin>([
  [NORDIC_MOSS_KEY_MATERIAL, nordicMossKeyTwin],
  [ICELANDIC_LAVA_SAND_KEY_MATERIAL, icelandicLavaSandKeyTwin],
  [SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL, shrublandAustralianGravelKeyTwin]
]);
// A null entry means the import failed and the hosts can display their saved skins.
const keySets = new Map<string, RenderedKeySet | null>();
const loading = new Set<string>();
let previousMaterial: string | null = null;
// Hosts that draw a Main key. A window loads the look's pictures only while one of them is mounted.
let drawing = 0;
let observer: MutationObserver | null = null;
const listeners = new Set<() => void>();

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
  if (!drawing || !material || keySets.has(material) || loading.has(material)) return;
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
  return () => {
    listeners.delete(listener);
    if (!listeners.size && observer) {
      observer.disconnect();
      observer = null;
    }
  };
}

/** Subscribe as a host that draws a Main key: the active look's pictures load for this window. */
function subscribeDrawing(listener: () => void): () => void {
  drawing += 1;
  const unsubscribe = subscribe(listener);
  ensureKeys();
  return () => {
    drawing -= 1;
    unsubscribe();
  };
}

function currentKeys(): RenderedKeySet | null {
  const material = rootMaterial();
  return material ? keySets.get(material) ?? null : null;
}

function materialReady(): boolean {
  const material = rootMaterial();
  return material !== null && (!keyLoaders.has(material) || keySets.has(material));
}

/** The saved Main appearance has been applied and its key renderer has settled. */
export function useMainKeyMaterialReady(): boolean {
  // Only the Main page asks, and it always draws Main keys.
  return useSyncExternalStore(subscribeDrawing, materialReady, () => false);
}

/** The Main key a host draws, so a look with several renders per key width gives it a picture of its own. */
export interface MainKeyIdentity {
  /** The Main Button or control id. */
  id: string;
  /** Panel content; keys that always show keep their pictures when another panel opens. */
  panel?: boolean;
  /** Every window but Main: draw the render the Main page picked for this Button instead of claiming one. */
  follow?: boolean;
}

/**
 * Paint Main keys in the active Main look; every other skin draws as saved. On the Main page each
 * identified key claims a picture of its own among its width's renders and shares that pick; other
 * windows follow the shared pick, so every window shows the same key.
 */
export function useMainKeyMaterial(identity?: MainKeyIdentity): ((skin: ButtonSkin) => ButtonSkin) | undefined {
  // Only a host that draws a Main key passes its identity; the others never load the look's pictures.
  const loaded = useSyncExternalStore(identity ? subscribeDrawing : subscribe, currentKeys, () => null);
  const slots = useSyncExternalStore(subscribeMainKeySlots, mainKeySlotsVersion, () => 0);
  const picks = useSyncExternalStore(subscribeMainKeyPicks, mainKeyPicksVersion, () => 0);
  const material = loaded ? rootMaterial() : null;
  const twin = material ? keyTwins.get(material) : undefined;
  const id = identity?.id ?? null;
  const follow = identity?.follow === true;
  const priority = identity?.panel ? 1 : 0;
  // The key's width is known only once ButtonHost draws its final skin, so the claim follows every draw.
  const group = useRef<string | null>(null);
  const claimed = useRef<string | null>(null);
  useLayoutEffect(() => {
    const next = twin && !follow && id && group.current ? id : null;
    if (next && group.current) claimMainKeySlot({ id: next, group: group.current, priority });
    if (claimed.current && claimed.current !== next) releaseMainKeySlot(claimed.current);
    claimed.current = next;
  });
  useLayoutEffect(() => () => {
    if (claimed.current) releaseMainKeySlot(claimed.current);
    claimed.current = null;
  }, []);
  return useMemo(() => {
    void slots; // any claim can move this key's slot, so a new claim makes a new draw function
    void picks; // a new shared pick redraws the windows that follow Main
    if (!loaded || !material || !twin) return undefined;
    const pick: RenderedKeyPick | undefined = !id ? undefined : follow
      ? (poolSize, pool) => {
        // The render the Main page drew for this Button; a Button Main never drew keeps its own varied choice.
        const name = readMainKeyPick(material, id);
        const index = name ? pool.indexOf(name) : -1;
        return index >= 0 ? index : mainKeyPreferredSlot(id, poolSize);
      }
      : (poolSize) => mainKeySlot(id, poolSize);
    return (skin: ButtonSkin) => {
      if (!follow) group.current = renderedKeyGroup(skin);
      const drawn = twin(skin, loaded, pick);
      if (!follow && id && drawn !== skin) {
        const chosen = chooseRenderedKey(skin, loaded, pick);
        if (chosen) publishMainKeyPick(material, id, chosen);
      }
      return drawn;
    };
  }, [loaded, material, twin, id, follow, slots, picks]);
}
