import type { ButtonSkin } from "../types.js";
import type { ConcreteMossKeySet } from "./concreteMossKeyTwin.js";
import { renderedKeyTwin, type RenderedKeyPick } from "./renderedKeyTwin.js";

export const ICELANDIC_LAVA_SAND_KEY_MATERIAL = "icelandic-lava-sand";

// Match the approved sample's white lit labels without changing any saved skin or another theme's labels.
const LIGHT = "255,255,255";
const LIT_LABEL = [
  `color:rgb(${LIGHT})`,
  "font-family:'Segoe UI Variable Display','Segoe UI',sans-serif",
  "font-weight:400",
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

const lavaTwin = renderedKeyTwin({ material: ICELANDIC_LAVA_SAND_KEY_MATERIAL, name: "Icelandic lava sand", label: litLabel });

/** Draw a Main key in Icelandic Lava Sand, preserving its saved skin and per-key selection. */
export function icelandicLavaSandKeyTwin(skin: ButtonSkin, keys: ConcreteMossKeySet, pick?: RenderedKeyPick): ButtonSkin {
  return lavaTwin(skin, keys, pick);
}
