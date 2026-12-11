import type { ButtonPlacement, ButtonStateDocument, ButtonSymbolBar, ToolSetButtonPopoutUnit } from "../types.js";
import { normalizeGridToolSetPaintOrder } from "./toolsetLayoutOrder.js";

const LEGACY_ALIGNMENT_OWNER_PREFIX = "button-migrated-";
const LEGACY_ALIGNMENT_SOURCE_SUFFIX = ".flowcell-source.json";

const AXIS_LABELS: Record<string, string> = {
  x_min: "X",
  x_max: "X",
  y_min: "Y",
  y_max: "Y",
  z_min: "Z",
  z_max: "Z"
};

// Each axis Button is plain Default Gray with its own bar beside or across the text (skins/buttonSymbolBar.ts).
const AXIS_SYMBOL_BARS: Record<string, ButtonSymbolBar> = {
  x_min: "left",
  x_max: "right",
  y_min: "under",
  y_max: "over",
  z_min: "under",
  z_max: "over"
};

function isLegacyAlignmentOwner(document: ButtonStateDocument, ownerButtonId: string): boolean {
  const owner = document.buttons[ownerButtonId];
  const identity = owner?.sourceIdentity;
  return Boolean(
    owner &&
    owner.role === "tool-set-owner" &&
    owner.label.trim().toLocaleLowerCase() === "align" &&
    ownerButtonId.startsWith(LEGACY_ALIGNMENT_OWNER_PREFIX) &&
    identity?.normalizedProgramName === "blender" &&
    identity.normalizedPanelName === "toolset" &&
    identity.normalizedFileName.endsWith(LEGACY_ALIGNMENT_SOURCE_SUFFIX)
  );
}

function childCommand(document: ButtonStateDocument, placement: ButtonPlacement): string | null {
  const button = document.buttons[placement.buttonId];
  return button?.executionTarget?.kind === "tool-set-action"
    ? button.executionTarget.command.trim().toLocaleLowerCase()
    : null;
}

/** Repairs the orphaned pre-catalog Blender Align owner left by older installs. */
export function repairLegacyAlignmentToolSet(document: ButtonStateDocument): boolean {
  const unit = Object.values(document.popoutUnits).find((candidate): candidate is ToolSetButtonPopoutUnit =>
    candidate.kind === "tool-set" && isLegacyAlignmentOwner(document, candidate.ownerButtonId)
  );
  if (!unit) return false;

  const placements = unit.childPlacementIds
    .map((placementId) => document.placements[placementId])
    .filter((placement): placement is ButtonPlacement => Boolean(placement));
  const commands = new Map(placements.map((placement) => [childCommand(document, placement), placement]));
  const requiredCommands = [...Object.keys(AXIS_LABELS), "group"];
  if (!requiredCommands.every((command) => commands.has(command))) return false;

  let changed = false;
  for (const [command, label] of Object.entries(AXIS_LABELS)) {
    const placement = commands.get(command);
    if (!placement) continue;
    const button = document.buttons[placement.buttonId];
    if (button.label !== label) {
      button.label = label;
      changed = true;
    }
  }

  const before = placements.map((placement) => placement.zIndex);
  normalizeGridToolSetPaintOrder(placements, "grid");
  changed ||= placements.some((placement, index) => placement.zIndex !== before[index]);

  for (const [command, side] of Object.entries(AXIS_SYMBOL_BARS)) {
    const placement = commands.get(command);
    if (!placement || placement.symbolBar === side) continue;
    placement.symbolBar = side;
    changed = true;
  }
  return changed;
}
