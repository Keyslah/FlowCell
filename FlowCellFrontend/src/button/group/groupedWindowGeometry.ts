import type { ButtonProgramGroupWindowEntry } from "../../lib/windowContext";
import type { FlowCellBounds } from "../../types";
import type { ButtonFanSetup, ButtonPlacement, ButtonPopoutUnit, ButtonRect, ButtonStateDocument } from "../types";
import { createButtonPopoutOwnerPlacement } from "../state/buttonPopoutInteractionOperations";
import { resolveButtonWindowEnvelope, resolveUniformSurfaceScale, unionButtonWindowRects } from "../windows/buttonWindowGeometry";

export interface GroupedCanvasMetrics {
  left: number;
  top: number;
  scaleFactor: number;
}

export interface GroupedWindowGeometry {
  style: { left: number; top: number; width: number; height: number };
  surfaceEnvelope: ButtonRect;
  surfaceScale: number;
  /** The placements drawn in this state, in surfaceEnvelope coordinates (theme screen ranges). */
  themePlacements: ButtonPlacement[];
}

/**
 * A grouped entry's frame in physical desktop pixels; independent of where the canvas sits.
 * Whole pixels like an individual window's frame (near edge floored, far edge ceiled), so
 * program theme gradients land on exactly the same screen positions in both modes.
 */
export function groupedGeometryPhysicalBounds(
  geometry: GroupedWindowGeometry,
  metrics: GroupedCanvasMetrics
): FlowCellBounds {
  const ratio = Number.isFinite(metrics.scaleFactor) && metrics.scaleFactor > 0 ? metrics.scaleFactor : 1;
  // Saved bounds round-trip through CSS pixels; drop float noise before snapping.
  const exact = (value: number) => Math.abs(value - Math.round(value)) < 1e-6 ? Math.round(value) : value;
  const left = Math.floor(exact(metrics.left + geometry.style.left * ratio));
  const top = Math.floor(exact(metrics.top + geometry.style.top * ratio));
  return {
    Left: left,
    Top: top,
    Width: Math.ceil(exact(metrics.left + (geometry.style.left + geometry.style.width) * ratio)) - left,
    Height: Math.ceil(exact(metrics.top + (geometry.style.top + geometry.style.height) * ratio)) - top
  };
}

function placementsForSurface(document: ButtonStateDocument, surfaceId: string): ButtonPlacement[] {
  return (document.surfaces[surfaceId]?.placementIds ?? [])
    .map((id) => document.placements[id])
    .filter((placement): placement is ButtonPlacement => Boolean(placement));
}

function offsetRect(rect: ButtonPlacement): ButtonPlacement {
  return { ...rect, x: 0, y: 0 };
}

function canvasPosition(entry: ButtonProgramGroupWindowEntry, metrics: GroupedCanvasMetrics) {
  const ratio = Number.isFinite(metrics.scaleFactor) && metrics.scaleFactor > 0 ? metrics.scaleFactor : 1;
  return {
    ratio,
    left: (entry.bounds.Left - metrics.left) / ratio,
    top: (entry.bounds.Top - metrics.top) / ratio
  };
}

export function resolveGroupedFanGeometry(args: {
  entry: ButtonProgramGroupWindowEntry;
  setup: ButtonFanSetup;
  document: ButtonStateDocument;
  metrics: GroupedCanvasMetrics;
  expanded: boolean;
}): GroupedWindowGeometry | null {
  const { entry, setup, document, metrics, expanded } = args;
  const surface = document.surfaces[setup.fanSurfaceId];
  if (!surface) return null;
  const placements = placementsForSurface(document, surface.id);
  const owner = placements.find((placement) => placement.buttonId === setup.panelOwnerButtonId);
  if (!owner) return null;
  const collapsedSurface = { x: 0, y: 0, width: owner.width, height: owner.height };
  const collapsedEnvelope = setup.collapsedBoundsEnvelope ?? resolveButtonWindowEnvelope({
    mode: setup.collapsedBoundsFitMode ?? "surface",
    surfaceBounds: collapsedSurface,
    placements: [offsetRect(owner)]
  }).resting;
  const surfaceBounds = unionButtonWindowRects([
    { x: 0, y: 0, width: surface.width, height: surface.height }, ...placements
  ], { x: 0, y: 0, width: surface.width, height: surface.height });
  const expandedEnvelope = resolveButtonWindowEnvelope({
    mode: setup.windowFitMode ?? "surface", surfaceBounds, placements
  }).resting;
  const anchor = canvasPosition(entry, metrics);
  const surfaceEnvelope = expanded ? expandedEnvelope : collapsedEnvelope;
  // Saved Fan bounds describe the collapsed owner's envelope, not the expanded surface.
  const ownerX = anchor.left - collapsedEnvelope.x;
  const ownerY = anchor.top - collapsedEnvelope.y;
  return {
    style: {
      left: expanded ? ownerX - owner.x + expandedEnvelope.x : anchor.left,
      top: expanded ? ownerY - owner.y + expandedEnvelope.y : anchor.top,
      width: surfaceEnvelope.width,
      height: surfaceEnvelope.height
    },
    surfaceEnvelope,
    surfaceScale: 1,
    themePlacements: expanded ? placements : [offsetRect(owner)]
  };
}

export function resolveGroupedPopoutGeometry(args: {
  entry: ButtonProgramGroupWindowEntry;
  unit: ButtonPopoutUnit;
  document: ButtonStateDocument;
  metrics: GroupedCanvasMetrics;
  expanded: boolean;
  collapsible: boolean;
}): GroupedWindowGeometry | null {
  const { entry, unit, document, metrics, expanded, collapsible } = args;
  const surface = document.surfaces[unit.surfaceId];
  if (!surface) return null;
  const savedOwner = unit.ownerPlacementId ? document.placements[unit.ownerPlacementId] : undefined;
  const authoredOwner = savedOwner?.surfaceId === unit.surfaceId && savedOwner.buttonId === unit.ownerButtonId
    ? savedOwner : undefined;
  const owner = authoredOwner ?? (unit.kind === "tool-set" && collapsible
    ? createButtonPopoutOwnerPlacement(document, unit, unit.ownerButtonId, `group-owner:${unit.ownerButtonId}`).placement
    : undefined);
  const placements = placementsForSurface(document, surface.id)
    .filter((placement) => Boolean(authoredOwner) || placement.id !== owner?.id);
  const surfaceBounds = { x: 0, y: 0, width: surface.width, height: surface.height };
  // A settings-backed Pop's own window (a draft window) ignores the saved envelope and fits its live layout.
  const expandedEnvelope = (entry.settingsBacked ? undefined : unit.desktopBoundsEnvelope) ?? resolveButtonWindowEnvelope({
    mode: unit.desktopBoundsFitMode ?? "surface",
    surfaceBounds,
    placements,
    fixedRects: unit.kind === "tool-set" ? unit.fields : []
  }).resting;
  const collapsedSurface = { x: 0, y: 0, width: owner?.width ?? 1, height: owner?.height ?? 1 };
  const collapsedEnvelope = resolveButtonWindowEnvelope({
    mode: unit.windowFitMode ?? "surface",
    surfaceBounds: collapsedSurface,
    placements: owner ? [offsetRect(owner)] : []
  }).resting;
  const anchor = canvasPosition(entry, metrics);
  const savedExpanded = entry.displayMode !== "collapsed" ? entry.bounds : unit.desktopBounds
    ? { Width: unit.desktopBounds.width, Height: unit.desktopBounds.height } : null;
  const expandedScale = savedExpanded ? resolveUniformSurfaceScale({
    viewportWidth: savedExpanded.Width / anchor.ratio,
    viewportHeight: savedExpanded.Height / anchor.ratio,
    surfaceWidth: expandedEnvelope.width,
    surfaceHeight: expandedEnvelope.height
  }) : 1;
  const ownerOffsetX = authoredOwner?.x ?? 0;
  const ownerOffsetY = authoredOwner?.y ?? 0;
  const ownerX = entry.displayMode === "collapsed"
    ? anchor.left - collapsedEnvelope.x
    : anchor.left + (ownerOffsetX - expandedEnvelope.x) * expandedScale;
  const ownerY = entry.displayMode === "collapsed"
    ? anchor.top - collapsedEnvelope.y
    : anchor.top + (ownerOffsetY - expandedEnvelope.y) * expandedScale;
  const surfaceEnvelope = expanded ? expandedEnvelope : collapsedEnvelope;
  const surfaceScale = expanded ? expandedScale : 1;
  return {
    style: {
      left: expanded ? ownerX + (expandedEnvelope.x - ownerOffsetX) * expandedScale : ownerX + collapsedEnvelope.x,
      top: expanded ? ownerY + (expandedEnvelope.y - ownerOffsetY) * expandedScale : ownerY + collapsedEnvelope.y,
      width: surfaceEnvelope.width * surfaceScale,
      height: surfaceEnvelope.height * surfaceScale
    },
    surfaceEnvelope,
    surfaceScale,
    themePlacements: expanded ? placements : owner ? [offsetRect(owner)] : []
  };
}
