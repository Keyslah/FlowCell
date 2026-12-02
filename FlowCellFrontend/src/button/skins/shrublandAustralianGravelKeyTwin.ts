import type { ButtonSkin } from "../types.js";
import type { ConcreteMossKeySet } from "./concreteMossKeyTwin.js";
import { renderedKeyTwin, type RenderedKeyPick } from "./renderedKeyTwin.js";

export const SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL = "shrubland-australian-gravel";

// The approved sample uses white light inside the cut with Segoe UI regular-weight text.
const LIT_LABEL = [
  "font-family:'Segoe UI',sans-serif",
  "font-size:15px",
  "font-weight:400",
  "line-height:1.2",
  "box-sizing:border-box",
  "padding:0 5px",
  "color:#ffffff",
  "-webkit-text-stroke:0.5px #351b12",
  "paint-order:stroke fill",
  "text-shadow:0 -1px 0 #29130b,0 0 2px rgba(255,255,255,.8),0 0 5px rgba(255,255,255,.35)"
];

function litLabel(style: string): string {
  const kept = style.split(";").map((declaration) => declaration.trim())
    .filter((declaration) => declaration &&
      !/^(?:color|text-shadow|font-family|font-size|font-weight|font-variation-settings|line-height|box-sizing|padding|-webkit-text-stroke(?:-width|-color)?|paint-order|mix-blend-mode)\s*:/i.test(declaration));
  return [...kept, ...LIT_LABEL].join(";");
}

const gravelTwin = renderedKeyTwin({
  material: SHRUBLAND_AUSTRALIAN_GRAVEL_KEY_MATERIAL,
  name: "Shrubland Australian Ground Fine Gravel Dry 02",
  label: litLabel,
  followFrameProfile: true
});

/** Draw a matching gravel Main key without changing the saved skin. */
export function shrublandAustralianGravelKeyTwin(skin: ButtonSkin, keys: ConcreteMossKeySet, pick?: RenderedKeyPick): ButtonSkin {
  return gravelTwin(skin, keys, pick);
}
