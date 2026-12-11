/**
 * A Button's symbol bar: a straight line beside or across its text, such as the Blender Align axis marks
 * (a bar left or right of X, a line under or over Y and Z). It belongs to the Button, not to a skin, so a
 * Default Gray Button shows it without a copy of the skin. The line is drawn exactly as the earlier axis
 * skins drew it: 2 px thick in the text color, inside the label's wrapper so it moves with the text.
 */
import type { ButtonSymbolBar } from "../types.js";

export type { ButtonSymbolBar };

export const BUTTON_SYMBOL_BAR_SIDES: readonly ButtonSymbolBar[] = ["left", "right", "under", "over"];

const SYMBOL_BAR_GEOMETRY: Record<ButtonSymbolBar, string> = {
  left: "left:calc(50% - 12px);top:50%;width:2px;height:26px",
  right: "left:calc(50% + 12px);top:50%;width:2px;height:26px",
  under: "left:50%;top:calc(50% + 13px);width:28px;height:2px",
  over: "left:50%;top:calc(50% - 13px);width:28px;height:2px"
};

/** The exact inline style the earlier axis skins used for each side. */
export function buttonSymbolBarStyle(side: ButtonSymbolBar): string {
  return `position:absolute;${SYMBOL_BAR_GEOMETRY[side]};background-color:var(--flowcell-button-color-text,#050505);` +
    "transform:translate(-50%,-50%);pointer-events:none;";
}

/** The markup an earlier axis skin inserted after its {{label}} token. */
export function buttonSymbolBarMarkup(side: ButtonSymbolBar): string {
  return `<span data-axis-line style="${buttonSymbolBarStyle(side)}"></span>`;
}

/** Absent or null is no bar. */
export function isButtonSymbolBarSetting(value: unknown): value is ButtonSymbolBar | null | undefined {
  return value === undefined || value === null || (BUTTON_SYMBOL_BAR_SIDES as readonly unknown[]).includes(value);
}

/**
 * Splits a skin structure that carries exactly one earlier axis bar into the structure without it and the
 * bar's side. Returns null when the structure has no bar, more than one, or a bar drawn any other way.
 */
export function extractButtonSymbolBar(structure: string): { structure: string; side: ButtonSymbolBar } | null {
  let found: { structure: string; side: ButtonSymbolBar } | null = null;
  for (const side of BUTTON_SYMBOL_BAR_SIDES) {
    const markup = buttonSymbolBarMarkup(side);
    const at = structure.indexOf(markup);
    if (at < 0) continue;
    if (found || structure.indexOf(markup, at + 1) >= 0) return null;
    found = { structure: structure.slice(0, at) + structure.slice(at + markup.length), side };
  }
  return found && !found.structure.includes("data-axis-line") ? found : null;
}

/** Draws, moves or removes the bar next to a mounted label, in the same place the earlier axis skins drew it. */
export function applyButtonSymbolBar(labelNode: Element | null, side: ButtonSymbolBar | null | undefined): void {
  const parent = labelNode?.parentElement;
  if (!labelNode || !parent) return;
  const existing = Array.from(parent.children).find((child) => child.hasAttribute("data-button-symbol-bar"));
  // A skin that still draws its own axis bar keeps it; the Button never gets a second one.
  if (!side || parent.querySelector(":scope > [data-axis-line]")) {
    existing?.remove();
    return;
  }
  const bar = existing ?? labelNode.ownerDocument.createElement("span");
  bar.setAttribute("data-button-symbol-bar", side);
  bar.setAttribute("style", buttonSymbolBarStyle(side));
  if (!existing) labelNode.after(bar);
}
