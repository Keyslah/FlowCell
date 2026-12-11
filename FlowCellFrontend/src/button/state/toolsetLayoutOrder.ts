import type { ButtonPlacement } from "../types.js";
import { orderButtonRectsByVisualRows } from "../geometry/buttonGeometry.js";

/** Keep authored grid Tool Set paint order aligned with its visible rows. */
export function normalizeGridToolSetPaintOrder(
  placements: readonly ButtonPlacement[],
  layoutMode: string | undefined
): void {
  if (layoutMode !== "grid" || placements.length < 2) return;

  const ordered = orderButtonRectsByVisualRows(placements);
  const zIndexByPlacementId = new Map(ordered.map((placement, index) => [placement.id, index]));
  for (const placement of placements) {
    const zIndex = zIndexByPlacementId.get(placement.id);
    if (zIndex !== undefined) placement.zIndex = zIndex;
  }
}
