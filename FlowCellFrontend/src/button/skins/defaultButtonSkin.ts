import type { ButtonSkin } from "../types.js";

export const DEFAULT_BUTTON_SKIN_ID = "skin-default-neutral";
const sizingPreset = "--flowcell-sizing-default: proportional;";

// DefaultGray geometry and edge effects with an exact Surface color face.
export const DEFAULT_BUTTON_SKIN: ButtonSkin = {
  "id": "skin-default-neutral",
  "name": "Default Gray",
  "structure": "<div data-core style=\"display:inline-flex;position:relative;box-sizing:content-box;font-family:'Inter 18pt','Inter','Segoe UI',sans-serif;font-size:16px;line-height:20px;border-radius:100em;background-color:rgba(0,0,0,0.75);box-shadow:-0.15em -0.15em 0.15em -0.075em rgba(5,5,5,0.25),0.0375em 0.0375em 0.0675em 0 rgba(5,5,5,0.1);cursor:pointer;-webkit-tap-highlight-color:rgba(0,0,0,0);\">\r\n  <div style=\"position:absolute;z-index:0;box-sizing:content-box;width:calc(100% + 0.3em);height:calc(100% + 0.3em);top:-0.15em;left:-0.15em;border-radius:inherit;background:linear-gradient(-135deg,rgba(5,5,5,0.5),transparent 20%,transparent 100%);filter:blur(0.0125em);opacity:0.25;mix-blend-mode:multiply;pointer-events:none;\"></div>\r\n  <div style=\"display:flex;flex:1 1 auto;min-width:0;min-height:0;position:relative;z-index:1;box-sizing:border-box;border-radius:inherit;transition:box-shadow 300ms ease;will-change:box-shadow;box-shadow:var(--fc-skeuo-outer-shadow,0 0.05em 0.05em -0.01em rgba(5,5,5,1),0 0.01em 0.01em -0.01em rgba(5,5,5,0.5),0.15em 0.3em 0.1em -0.01em rgba(5,5,5,0.25));pointer-events:none;\">\r\n    <div style=\"--inset:0.035em;display:flex;flex:1 1 auto;min-width:0;min-height:0;align-items:center;justify-content:center;position:relative;z-index:1;box-sizing:border-box;border-radius:inherit;padding:1em 1.5em;background-color:var(--flowcell-button-color-surface,#E6E6E6);transition:box-shadow 300ms ease,clip-path 250ms ease,background-image 250ms ease,transform 250ms ease;will-change:box-shadow,clip-path,background-image,transform;overflow:clip;clip-path:var(--fc-skeuo-inner-clip,inset(0 0 0 0 round 100em));box-shadow:var(--fc-skeuo-inner-shadow,0 0 0 0 inset rgba(5,5,5,0.1),-0.05em -0.05em 0.05em 0 inset rgba(5,5,5,0.25),0 0 0 0 inset rgba(5,5,5,0.1),0 0 0 0 inset rgba(255,255,255,0),0 0 0 0 inset rgba(255,255,255,0),0 0 0 0 inset rgba(255,255,255,0),-0.075em -0.25em 0.25em 0.1em inset rgba(5,5,5,0.25));transform:var(--fc-skeuo-inner-transform,scale(1));pointer-events:none;\">\r\n      <span style=\"position:relative;z-index:4;box-sizing:border-box;font-family:'Inter',sans-serif;font-size:16px;line-height:20px;letter-spacing:-0.05em;font-weight:500;color:rgba(0,0,0,0);background-image:linear-gradient(135deg,var(--flowcell-button-shade-text-dark,rgba(25,25,25,1)),var(--flowcell-button-shade-text-light,rgba(75,75,75,1)));-webkit-background-clip:text;background-clip:text;transition:transform var(--fc-skeuo-label-duration,250ms) ease;display:block;will-change:transform;text-shadow:rgba(0,0,0,0.1) 0 0 0.1em;-webkit-user-select:none;-moz-user-select:none;-ms-user-select:none;user-select:none;transform:var(--fc-skeuo-label-transform,scale(1));pointer-events:none;\">{{label}}</span>\r\n    </div>\r\n  </div>\r\n</div>",
  "keyframes": "",
  "base": "--flowcell-button-highlight-on-hover:1;--flowcell-button-highlight-on-active:1;--flowcell-button-color-surface:#E6E6E6;\r\n--flowcell-button-shade-surface-face-light:var(--flowcell-button-color-surface,#E6E6E6);\r\n--flowcell-button-shade-surface-face-dark:color-mix(in oklch,var(--flowcell-button-color-surface,#E6E6E6) 83.2412698031%,black);\r\n--flowcell-button-color-text:#191919;\r\n--flowcell-button-shade-text-dark:var(--flowcell-button-color-text,#191919);\r\n--flowcell-button-shade-text-light:color-mix(in oklch,var(--flowcell-button-color-text,#191919) 74.6482056525%,white);\r\n--fc-skeuo-outer-shadow: 0 0.05em 0.05em -0.01em rgba(5,5,5,1), 0 0.01em 0.01em -0.01em rgba(5,5,5,0.5), 0.15em 0.3em 0.1em -0.01em rgba(5,5,5,0.25);\r\n--fc-skeuo-inner-clip: inset(0 0 0 0 round 100em);\r\n--fc-skeuo-inner-shadow: 0 0 0 0 inset rgba(5,5,5,0.1), -0.05em -0.05em 0.05em 0 inset rgba(5,5,5,0.25), 0 0 0 0 inset rgba(5,5,5,0.1), 0 0 0 0 inset rgba(255,255,255,0), 0 0 0 0 inset rgba(255,255,255,0), 0 0 0 0 inset rgba(255,255,255,0), -0.075em -0.25em 0.25em 0.1em inset rgba(5,5,5,0.25);\r\n--fc-skeuo-inner-transform: scale(1);\r\n--fc-skeuo-label-transform: scale(1);",
  "hover": "--fc-skeuo-outer-shadow: 0 0 0 0 rgba(5,5,5,1), 0 0 0 0 rgba(5,5,5,0.5), 0 0 0 0 rgba(5,5,5,0.25);\r\n--fc-skeuo-inner-clip: inset(clamp(1px,0.0625em,2px) clamp(1px,0.0625em,2px) clamp(1px,0.0625em,2px) clamp(1px,0.0625em,2px) round 100em);\r\n--fc-skeuo-inner-shadow: 0.1em 0.15em 0.05em 0 inset rgba(5,5,5,0.75), -0.025em -0.03em 0.05em 0.025em inset rgba(5,5,5,0.5), 0.25em 0.25em 0.2em 0 inset rgba(5,5,5,0.5), 0 0 0 0 inset rgba(255,255,255,0), 0 0 0 0 inset rgba(255,255,255,0), 0 0 0 0 inset rgba(255,255,255,0), -0.075em -0.12em 0.2em 0.1em inset rgba(5,5,5,0.25);\r\n--fc-skeuo-label-transform: translateY(0.125em) scale(0.975);",
  "play": "",
  "pressed": "--fc-skeuo-inner-transform: scale(0.975);\r\n--fc-skeuo-label-duration: 0ms;\r\n--fc-skeuo-label-transform: translateY(0.25em);",
  "held": "--fc-skeuo-inner-transform: scale(0.975);\r\n--fc-skeuo-label-duration: 0ms;\r\n--fc-skeuo-label-transform: translateY(0.25em);",
  "release": "",
  "disabled": "",
  "error": "",
  "metadata": {
    "bundled": true,
    "defaultGrayHoverHighlightV1": true
  },
  "compileCache": null
};

DEFAULT_BUTTON_SKIN.base = `${sizingPreset}\n${DEFAULT_BUTTON_SKIN.base}`;

/** Upgrade the built-in saved skin once, without overriding later user edits. */
export function enableDefaultGrayHoverHighlightOnce(skin: ButtonSkin | undefined): boolean {
  if (!skin || skin.metadata.defaultGrayHoverHighlightV1 === true) return false;
  const declaration = /--flowcell-button-highlight-on-hover\s*:\s*[^;]+;?/;
  skin.base = declaration.test(skin.base)
    ? skin.base.replace(declaration, "--flowcell-button-highlight-on-hover:1;")
    : `--flowcell-button-highlight-on-hover:1;\n${skin.base}`;
  skin.metadata = { ...skin.metadata, defaultGrayHoverHighlightV1: true };
  skin.compileCache = null;
  return true;
}

// Exact legacy geometry identifies saved color variants without rewriting other skins.
export const LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE = DEFAULT_BUTTON_SKIN.structure.replace(
  "background-color:var(--flowcell-button-color-surface,#E6E6E6);",
  "background-image:linear-gradient(135deg,var(--flowcell-button-shade-surface-face-light,rgba(230,230,230,1)),var(--flowcell-button-shade-surface-face-dark,rgba(180,180,180,1)));"
);

// Both gray markups as saved before the label dipped with the face (2026-12-10).
const PREVIOUS_DEFAULT_GRAY_STRUCTURES = new Map(
  [DEFAULT_BUTTON_SKIN.structure, LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE].map((structure) => [structure.replace(
    "transition:transform var(--fc-skeuo-label-duration,250ms) ease;", "transition:transform 250ms ease;"
  ), structure])
);
const PRESSED_LABEL_MOTION = "--fc-skeuo-label-duration: 0ms;\r\n--fc-skeuo-label-transform: translateY(0.25em);";

/**
 * Gives an older gray skin the Align axis text motion: hover lowers the label
 * 0.125em and a press that moves the face lowers it 0.25em at once. Sections
 * that already move the label keep their own motion; colors never change.
 */
export function upgradeDefaultGrayLabelMotion<T extends Record<string, unknown>>(skin: T): T | null {
  const structure = typeof skin.structure === "string"
    ? PREVIOUS_DEFAULT_GRAY_STRUCTURES.get(skin.structure) : undefined;
  const { hover, pressed, held } = skin;
  if (!structure || typeof hover !== "string" || typeof pressed !== "string" || typeof held !== "string") return null;
  const press = (section: string) => section.includes("--fc-skeuo-inner-transform") &&
    !section.includes("--fc-skeuo-label-transform") ? `${section}\r\n${PRESSED_LABEL_MOTION}` : section;
  return {
    ...skin,
    structure,
    hover: hover.replace("--fc-skeuo-label-transform: scale(0.975);",
      "--fc-skeuo-label-transform: translateY(0.125em) scale(0.975);"),
    pressed: press(pressed),
    held: press(held),
    compileCache: null
  };
}

/** This skin defaults to proportional scaling; Responsive remains available. */
export function applyDefaultGraySizingPreset(skin: ButtonSkin): boolean {
  if (skin.base.includes("--flowcell-sizing-default") ||
    (skin.structure !== DEFAULT_BUTTON_SKIN.structure && skin.structure !== LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE)) return false;
  skin.base = `${sizingPreset}\n${skin.base}`;
  skin.compileCache = null;
  return true;
}

/** Size the bundled neutral pill from its actual label and padding before packing a new layout. */
export function getDefaultButtonSize(
  label: string,
  height = 44,
  fallbackWidth = 160,
  textSizeOverride?: number
): { width: number; height: number } {
  const fallback = { width: fallbackWidth, height };
  if (typeof document === "undefined" || !document.body) return fallback;
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none";
  const shadow = probe.attachShadow({ mode: "open" });
  shadow.innerHTML = DEFAULT_BUTTON_SKIN.structure;
  const core = shadow.querySelector<HTMLElement>("[data-core]");
  const carrier = core?.querySelector<HTMLElement>("span");
  if (!core || !carrier) return fallback;
  carrier.textContent = label;
  carrier.style.whiteSpace = "nowrap";
  if (textSizeOverride !== undefined) carrier.style.fontSize = `${textSizeOverride}px`;
  document.body.append(probe);
  try {
    const natural = core.getBoundingClientRect();
    if (!Number.isFinite(natural.width) || !Number.isFinite(natural.height) ||
        natural.width <= 0 || natural.height <= 0) return fallback;
    return { width: natural.width * height / natural.height, height };
  } catch {
    return fallback;
  } finally {
    probe.remove();
  }
}
