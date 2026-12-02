import type { ButtonSkin } from "../types.js";
import type { ConcreteMossKeySet } from "./concreteMossKeyTwin.js";
import { renderedKeyTwin, type RenderedKeyPick } from "./renderedKeyTwin.js";

export const NORDIC_MOSS_KEY_MATERIAL = "nordic-moss";

// Nordic Moss keys are Quixel's Nordic Moss se4rwei (the rails are Mossy Ground, the page Mossy Forest Floor). Their
// labels are lit from inside the cut in pure white light ("white light, no warmth"). The user asked for thinner text:
// Segoe UI's lightest weight is 300, so the strokes thin through Segoe UI Variable's display optical size, and the
// glow starts at 4 px instead of a tight 1 px halo that read as extra weight on 100% screens.
const LIGHT = "255,255,255";
const LIT_LABEL = [
  `color:rgb(${LIGHT})`,
  "font-family:'Segoe UI Variable Display','Segoe UI',sans-serif",
  "font-weight:300",
  "font-variation-settings:'opsz' 36",
  `text-shadow:0 0 4px rgba(${LIGHT},0.4),0 0 10px rgba(${LIGHT},0.3),0 0 18px rgba(${LIGHT},0.18)`,
  "mix-blend-mode:plus-lighter"
];

function litLabel(style: string): string {
  const kept = style.split(";").map((declaration) => declaration.trim())
    .filter((declaration) => declaration &&
      !/^(?:color|text-shadow|font-family|font-weight|font-variation-settings|mix-blend-mode)\s*:/i.test(declaration));
  return [...kept, ...LIT_LABEL].join(";");
}

const mossTwin = renderedKeyTwin({ material: NORDIC_MOSS_KEY_MATERIAL, name: "Nordic Moss", label: litLabel });

/**
 * Draw matching Main keys in moss with white lit labels, without changing their saved skin. Nordic Moss has
 * several renders of every key width, each cut from another part of the moss; `pick` chooses this key's one.
 */
export function nordicMossKeyTwin(skin: ButtonSkin, keys: ConcreteMossKeySet, pick?: RenderedKeyPick): ButtonSkin {
  return mossTwin(skin, keys, pick);
}
