import { useCallback, useState } from "react";
import { ButtonHost } from "../../button/ButtonHost";
import { getMainKeyButtonSkin, mainWindowSymbolSkin } from "../../button/skins/mainKeyButtonSkin";
import { useMainKeyMaterial } from "../../button/skins/useMainKeyMaterial";
import type {
  ButtonPlacement,
  ButtonCoreMeasurement,
  ButtonRecord as CanonicalButtonRecord,
  ButtonSkin
} from "../../button/types";
import { rails, type ButtonRecord as MainLayoutButtonRecord } from "./mainLayout";

function useMainRailPosition(button: MainLayoutButtonRecord, absolute: boolean, fallbackWidth: number, measureGrid = false) {
  const [measuredSize, setMeasuredSize] = useState<{ width: number; height: number } | null>(null);
  const rail = absolute && (button.railId === "program-rail" || button.railId === "panel-rail")
    ? rails.find((candidate) => candidate.id === button.railId)
    : undefined;
  const onMeasurement = useCallback((measurement: ButtonCoreMeasurement) => {
    if (!Number.isFinite(measurement.width) || measurement.width <= 0 ||
        !Number.isFinite(measurement.height) || measurement.height <= 0) return;
    setMeasuredSize((previous) => previous !== null && Math.abs(previous.width - measurement.width) < 0.01 &&
      Math.abs(previous.height - measurement.height) < 0.01
      ? previous : { width: measurement.width, height: measurement.height });
  }, []);
  return {
    left: absolute
      ? rail ? rail.x + (rail.width - (measuredSize?.width ?? fallbackWidth)) / 2 : button.x
      : undefined,
    gridSize: measureGrid ? measuredSize : null,
    onMeasurement: rail || measureGrid ? onMeasurement : undefined
  };
}

export interface MainButtonHostProps {
  button: MainLayoutButtonRecord;
  canonicalPresentation: {
    button: CanonicalButtonRecord;
    placement: ButtonPlacement;
    skin: ButtonSkin;
  };
  absolute?: boolean;
  targetHeightOverride?: number;
  onActivate?: (
    button: MainLayoutButtonRecord,
    event: PointerEvent | KeyboardEvent
  ) => void | Promise<void>;
  onDoubleActivate?: (
    button: MainLayoutButtonRecord,
    event: MouseEvent
  ) => void | Promise<void>;
  onRequestContextMenu?: (button: MainLayoutButtonRecord, event: MouseEvent) => void;
  onHoverStart?: (button: MainLayoutButtonRecord) => void;
  onHoverEnd?: (button: MainLayoutButtonRecord) => void;
  onHoverCancel?: (button: MainLayoutButtonRecord) => void;
}

export function MainButtonHost({
  button,
  canonicalPresentation,
  absolute = true,
  targetHeightOverride,
  onActivate,
  onDoubleActivate,
  onRequestContextMenu,
  onHoverStart,
  onHoverEnd,
  onHoverCancel
}: MainButtonHostProps) {
  const { button: canonical, placement, skin } = canonicalPresentation;
  const mainPageDefaultLabel = typeof canonical.metadata.mainPageDefaultLabel === "string"
    ? canonical.metadata.mainPageDefaultLabel
    : null;
  const mainPageDefaultTooltip = typeof canonical.metadata.mainPageDefaultTooltip === "string"
    ? canonical.metadata.mainPageDefaultTooltip
    : null;
  const canonicalPresentationButton = mainPageDefaultLabel !== null
    ? {
        ...canonical,
        label: canonical.label === mainPageDefaultLabel ? button.label : canonical.label,
        tooltip:
          mainPageDefaultTooltip !== null &&
          canonical.tooltip === mainPageDefaultTooltip
            ? button.tooltip ?? canonical.tooltip
            : canonical.tooltip,
        disabled: canonical.disabled || Boolean(button.disabled)
      }
    : canonical;
  // Older saved Buttons can have an empty tooltip even when their source now
  // declares one. Keep authored text, then use the current source description.
  const tooltip = canonicalPresentationButton.tooltip?.trim() || button.tooltip?.trim() ||
    (button.scriptFileName
      ? `Run ${placement.presentationOverride?.label || canonicalPresentationButton.label}.`
      : canonicalPresentationButton.label);
  const effectiveCanonical = { ...canonicalPresentationButton, tooltip, disabled: canonicalPresentationButton.disabled || Boolean(button.disabled) };
  const isWindowControl = button.groupId === "top-right-actions";
  const sizedPlacement = isWindowControl
    ? { ...placement, width: button.width, height: button.height, textSizeOverride: 24 }
    : targetHeightOverride === undefined
    ? placement
    : { ...placement, height: targetHeightOverride };
  const renderedPlacement = placement.presentationOverride && !placement.presentationOverride.tooltip?.trim()
    ? { ...sizedPlacement, presentationOverride: { ...placement.presentationOverride, tooltip } }
    : sizedPlacement;
  const gridUsesCore = !absolute;
  const railPosition = useMainRailPosition(button, absolute, renderedPlacement.width, gridUsesCore);
  // Panel content draws inside the panel viewport (not absolute); header and rail keys always show.
  // Picks are shared under the saved Button's id, the id every other window draws this key by.
  const materialRenderer = useMainKeyMaterial({ id: canonical.id, panel: !absolute });
  const renderSkin = isWindowControl
    ? (source: ButtonSkin) => mainWindowSymbolSkin(materialRenderer?.(source) ?? source)
    : materialRenderer;

  return (
    <span
      data-main-button-host={button.id}
      style={{
        position: absolute ? "absolute" : "relative",
        left: railPosition.left,
        top: absolute ? button.y : undefined,
        display: "inline-block",
        width: railPosition.gridSize?.width ?? renderedPlacement.width,
        height: railPosition.gridSize?.height ?? renderedPlacement.height,
        overflow: "visible",
        pointerEvents: "none",
        // Match .rail-surface's z-index so DOM order keeps buttons above the rails.
        zIndex: 1
      }}
    >
      <ButtonHost
        button={isWindowControl ? { ...effectiveCanonical, label: button.label } : effectiveCanonical}
        placement={renderedPlacement}
        skin={skin}
        renderSkin={renderSkin}
        familySkinCentering={railPosition.onMeasurement ? "vertical" : undefined}
        onMeasurement={railPosition.onMeasurement}
        selected={Boolean(button.isSelected)}
        selectionOnly={Boolean(button.scriptFileName)}
        onActivate={onActivate ? (_canonical, event) => onActivate(button, event) : undefined}
        onDoubleActivate={onDoubleActivate ? (_canonical, event) => onDoubleActivate(button, event) : undefined}
        onRequestContextMenu={onRequestContextMenu ? (_canonical, event) => onRequestContextMenu(button, event) : undefined}
        onHoverStart={onHoverStart ? () => onHoverStart(button) : undefined}
        onHoverEnd={onHoverEnd ? () => onHoverEnd(button) : undefined}
        onHoverCancel={onHoverCancel ? () => onHoverCancel(button) : undefined}
      />
    </span>
  );
}

export interface MainControlHostProps {
  control: MainLayoutButtonRecord;
  absolute?: boolean;
  targetHeightOverride?: number;
  onActivate?: (
    control: MainLayoutButtonRecord,
    event: PointerEvent | KeyboardEvent
  ) => void | Promise<void>;
  onDoubleActivate?: (
    control: MainLayoutButtonRecord,
    event: MouseEvent
  ) => void | Promise<void>;
  onRequestContextMenu?: (control: MainLayoutButtonRecord, event: MouseEvent) => void;
}

export function MainControlHost({
  control,
  absolute = true,
  targetHeightOverride,
  onActivate,
  onDoubleActivate,
  onRequestContextMenu
}: MainControlHostProps) {
  const isHeader = control.groupId === "top-left-actions" || control.groupId === "top-right-actions";
  const isWindowControl = control.groupId === "top-right-actions";
  const skin = getMainKeyButtonSkin(control.label, isHeader ? control.width : undefined);
  const height = targetHeightOverride ?? control.height;
  const railPosition = useMainRailPosition(control, absolute, control.width);
  const materialRenderer = useMainKeyMaterial({ id: control.id, panel: !absolute });
  const renderSkin = isWindowControl
    ? (sourceSkin: ButtonSkin) => mainWindowSymbolSkin(materialRenderer?.(sourceSkin) ?? sourceSkin)
    : materialRenderer;
  const canonicalControl: CanonicalButtonRecord = {
    id: control.id,
    role: "panel-owner",
    sourceIdentity: null,
    label: control.label,
    tooltip: control.tooltip ?? "",
    executionTarget: null,
    defaultSkinId: skin.id,
    defaultTextFitMode: "shrink",
    disabled: Boolean(control.disabled),
    activationAnimation: null,
    activationBehavior: null,
    toolSetParentId: null,
    toolSetBehavior: null,
    metadata: {
      actionId: control.actionId,
      mainPageControl: true,
      ...(isHeader ? { mainPageSection: "Header Buttons" } : {})
    }
  };
  const placement: ButtonPlacement = {
    id: `main-control-placement:${control.id}`,
    buttonId: control.id,
    surfaceId: "main-control-surface",
    x: control.x,
    y: control.y,
    width: control.width,
    height,
    zIndex: 0,
    skinOverrideId: null,
    textFitMode: "shrink",
    textAlignment: "skin",
    textOffsetX: 0,
    textOffsetY: 0,
    minimumFontSize: 8,
    textSizeOverride: isWindowControl ? 24 : null,
    allowLabelResize: false,
    matchHitboxToSkin: !isHeader,
    allowStretching: false,
    highlightOnHover: false,
    activationCycle: null,
    visualStateMap: null,
    resizeAnchor: "top-left"
  };

  return (
    <span
      data-main-control-host={control.id}
      style={{
        position: absolute ? "absolute" : "relative",
        left: railPosition.left,
        top: absolute ? control.y : undefined,
        display: "inline-block",
        width: placement.width,
        height: placement.height,
        overflow: "visible",
        pointerEvents: "none",
        // Match .rail-surface's z-index so DOM order keeps controls above the rails.
        zIndex: 1
      }}
    >
      <ButtonHost
        button={canonicalControl}
        placement={placement}
        skin={skin}
        renderSkin={renderSkin}
        familySkinCentering={railPosition.onMeasurement ? "vertical" : undefined}
        onMeasurement={railPosition.onMeasurement}
        selected={Boolean(control.isSelected)}
        onActivate={onActivate ? (_canonical, event) => onActivate(control, event) : undefined}
        onDoubleActivate={onDoubleActivate ? (_canonical, event) => onDoubleActivate(control, event) : undefined}
        onRequestContextMenu={onRequestContextMenu ? (_canonical, event) => onRequestContextMenu(control, event) : undefined}
      />
    </span>
  );
}

export default MainButtonHost;
