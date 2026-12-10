import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from "react";
import {
  cursorPosition,
  getCurrentWindow
} from "@tauri-apps/api/window";
import type { ButtonPopoutWindowContext } from "../../lib/windowContext";
import {
  listenForMonitorButtonGeometry,
  monitorGeometryBounds,
  publishMonitorButtonGeometry
} from "../../lib/monitorWindowLayouts";
import {
  writeRegisteredLayoutWindowButtonDisplayMode,
  writeRegisteredLayoutWindowSnapshotBounds
} from "../../lib/layoutSnapshots";
import {
  getNativeInputSnapshot,
  isNativePrimaryMouseButtonDown
} from "../../lib/nativeKeyState";
import {
  publishButtonRestingWindowBounds
} from "../state/ButtonDraftBus";
import { commitWindowBounds } from "../state/commitWindowBounds";
import { createButtonPopoutOwnerPlacement } from "../state/buttonPopoutInteractionOperations";
import { resolveToolSetOwnerActivationTarget } from "../runtime/toolSetOwnerHotkeyBridge";
import type {
  ButtonCoreMeasurement,
  ButtonDesktopBounds,
  ButtonPlacement,
  ButtonPopoutUnit,
  ButtonRect,
  ButtonRecord,
  ButtonStateDocument,
  ButtonVisualMeasurement,
  ButtonVisualState
} from "../types";
import {
  applyCurrentButtonCanvasForContentBounds,
  closeButtonPopoutWindow,
  openButtonPopoutWindow,
  listenForButtonWindowContextUpdates,
  type AppliedButtonCanvas
} from "../windows/buttonWindows";
import {
  buttonDesktopBoundsInsideCanvas,
  buttonDesktopBoundsToCanvasRect,
  buttonDesktopBoundsFromFlowCellBounds,
  buttonVisualStateNeedsWindowExpansion,
  buttonWindowRectsEqual,
  resolveAspectLockedWindowBounds,
  resolveButtonFrameForScaleFactor,
  resolveButtonWebviewPixelRatio,
  resolveButtonWindowSubframeBounds,
  resolveButtonWindowOwnerOriginFromExpandedFrame,
  resolveButtonWindowEnvelope,
  resolveExpandedButtonWindowFrameAtOwnerOrigin,
  resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin,
  resolvePopoutBoundsAfterDrag,
  resolveUniformSurfaceScale,
  shouldBypassButtonWindowGeometryTransition,
  translateButtonDesktopBounds,
  type ButtonWindowResizeCorner
} from "../windows/buttonWindowGeometry";
import { useButtonWindowDocument } from "../windows/useButtonWindowDocument";
import { useFixedButtonCanvasMetrics } from "../windows/useFixedButtonCanvas";
import { useProgramPopoutThemeScreenRange } from "../windows/useProgramPopoutThemeScreenRange";
import { useNativeButtonHitboxes } from "../windows/useNativeButtonHitboxes";
import {
  buttonWindowDragPointerFromClient,
  captureButtonWindowDragSetup,
  trackButtonWindowDrag,
  withButtonWindowDragTimeout
} from "../windows/buttonWindowDrag";
import { useButtonWindowCloseControl } from "../windows/useButtonWindowCloseControl";
import {
  setButtonWindowGeometryTransitionActive,
  waitForAppliedButtonWindowRender,
  waitForButtonWindowHitTestTurn
} from "../windows/buttonWindowGeometryTransition";
import {
  activateToolSetChildHotkey,
  listenForToolSetChildHotkeys,
  type ToolSetChildHotkeyHostState
} from "../runtime/toolSetChildHotkeyBridge";
import ButtonPopoutRenderer from "./ButtonPopoutRenderer";
import type { ButtonFanMotionDirection } from "../fan/buttonFanMotion";
import type { ButtonFanMotionPhase } from "../fan/useButtonFanMotion";

function isUsableDesktopBounds(bounds: ButtonDesktopBounds | null | undefined): bounds is ButtonDesktopBounds {
  return Boolean(
    bounds &&
      Number.isFinite(bounds.left) &&
      Number.isFinite(bounds.top) &&
      Number.isFinite(bounds.width) &&
      Number.isFinite(bounds.height) &&
      bounds.width > 0 &&
      bounds.height > 0
  );
}

function measurementsEqual(
  left: ButtonCoreMeasurement | undefined,
  right: ButtonCoreMeasurement,
  tolerance = 0.05
): boolean {
  return Boolean(
    left &&
      Math.abs(left.width - right.width) <= tolerance &&
      Math.abs(left.height - right.height) <= tolerance &&
      Math.abs(left.visualOverflow.top - right.visualOverflow.top) <= tolerance &&
      Math.abs(left.visualOverflow.right - right.visualOverflow.right) <= tolerance &&
      Math.abs(left.visualOverflow.bottom - right.visualOverflow.bottom) <= tolerance &&
      Math.abs(left.visualOverflow.left - right.visualOverflow.left) <= tolerance
  );
}

function visualStatesEqual(left: ButtonVisualState | undefined, right: ButtonVisualState): boolean {
  return Boolean(left && Object.keys(right).every(
    (key) => left[key as keyof ButtonVisualState] === right[key as keyof ButtonVisualState]
  ));
}

function resolveSavedOwnerPlacement(
  document: ButtonStateDocument,
  unit: ButtonPopoutUnit
): ButtonPlacement | null {
  const ownerPlacementId = unit.ownerPlacementId?.trim();
  const ownerButtonId = unit.ownerButtonId?.trim();
  if (!ownerPlacementId || !ownerButtonId) return null;
  const placement = document.placements[ownerPlacementId];
  return placement?.surfaceId === unit.surfaceId && placement.buttonId === ownerButtonId
    ? placement
    : null;
}

type ButtonPopoutResizeSession = {
  corner: ButtonWindowResizeCorner;
  pointerId: number;
  fallbackPointerScale: number;
  initialPointer: { x: number; y: number };
  initialBounds: ButtonDesktopBounds;
  initialHandleBounds: ButtonDesktopBounds;
};

const BUTTON_POPOUT_RESIZE_CORNERS: ReadonlyArray<{
  corner: ButtonWindowResizeCorner;
  modifier: string;
}> = [
  { corner: "NorthEast", modifier: "north-east" },
  { corner: "NorthWest", modifier: "north-west" },
  { corner: "SouthEast", modifier: "south-east" },
  { corner: "SouthWest", modifier: "south-west" }
];

export interface ButtonPopoutWindowPageProps {
  context: ButtonPopoutWindowContext;
}

export function ButtonPopoutWindowPage({ context }: ButtonPopoutWindowPageProps) {
  const requestInlineEditorFocus = useCallback(
    () => getCurrentWindow().setFocus(),
    []
  );
  const rootRef = useRef<HTMLElement | null>(null);
  const contentFrameRef = useRef<HTMLDivElement | null>(null);
  const collapsedOriginRef = useRef<{ x: number; y: number } | null>(null);
  const expandedBoundsRef = useRef<ButtonDesktopBounds | null>(null);
  const initializedUnitIdRef = useRef<string | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const resizeSessionRef = useRef<ButtonPopoutResizeSession | null>(null);
  const resizePollTimerRef = useRef<number | null>(null);
  const pendingResizeBoundsRef = useRef<ButtonDesktopBounds | null>(null);
  const resizeFlushPromiseRef = useRef<Promise<void> | null>(null);
  const resizeApplyErrorRef = useRef<unknown>(null);
  const contentScaleRef = useRef<number | null>(null);
  const expandedContentScaleRef = useRef(1);
  const surfaceOriginRef = useRef<{ x: number; y: number } | null>(null);
  const appliedEnvelopeRef = useRef<ButtonRect | null>(null);
  const appliedFrameBoundsRef = useRef<ButtonDesktopBounds | null>(null);
  const appliedFanModeRef = useRef<"collapsed" | "expanded">("collapsed");
  const renderedFanModeRef = useRef<"collapsed" | "expanded">("collapsed");
  const nativeHoveredRef = useRef(false);
  const pinnedRef = useRef(false);
  const motionMeasurementsFrozenRef = useRef(false);
  const fanMotionSequenceRef = useRef(0);
  const fanMotionPhaseRef = useRef<ButtonFanMotionPhase>("resting");
  const fanMotionWaiterRef = useRef<{
    phase: ButtonFanMotionDirection;
    sequence: number;
    resolve: () => void;
  } | null>(null);
  const appliedCanvasRef = useRef<AppliedButtonCanvas | null>(null);
  const restingEnvelopeFrameRef = useRef<{
    envelope: ButtonRect;
    bounds: ButtonDesktopBounds;
  } | null>(null);
  const pendingEnvelopeRef = useRef<ButtonRect | null>(null);
  const envelopeFlushPromiseRef = useRef<Promise<void> | null>(null);
  const nativeGeometryTransitionRef = useRef<Promise<void>>(Promise.resolve());
  const nativeGeometryTransitionPendingRef = useRef(0);
  const boundsPersistenceRevisionRef = useRef(0);
  const draftBoundsSaveRef = useRef<Promise<void>>(Promise.resolve());
  const toolSetChildHotkeyStateRef = useRef<ToolSetChildHotkeyHostState>({
    document: null,
    unit: null,
    renderedDisplayMode: "collapsed",
    root: null
  });
  const [activeContext, setActiveContext] = useState(context);
  const [openRevision, setOpenRevision] = useState(0);
  const [displayMode, setDisplayMode] = useState(context.initialDisplayMode);
  const [renderedFanMode, setRenderedFanMode] = useState<"collapsed" | "expanded">("collapsed");
  const [pinned, setPinned] = useState(false);
  const [fanMotion, setFanMotion] = useState<{
    phase: ButtonFanMotionPhase;
    sequence: number;
  }>({ phase: "resting", sequence: 0 });
  renderedFanModeRef.current = renderedFanMode;
  fanMotionPhaseRef.current = fanMotion.phase;
  pinnedRef.current = pinned;
  const [idleMeasurements, setIdleMeasurements] = useState<Record<string, ButtonCoreMeasurement>>({});
  const [currentMeasurements, setCurrentMeasurements] = useState<Record<string, ButtonCoreMeasurement>>({});
  const [visualStates, setVisualStates] = useState<Record<string, ButtonVisualState>>({});
  const [appliedEnvelope, setAppliedEnvelope] = useState<ButtonRect | null>(null);
  const [appliedFrameBounds, setAppliedFrameBounds] = useState<ButtonDesktopBounds | null>(null);
  const [geometryRefreshToken, setGeometryRefreshToken] = useState(0);
  const [geometryInitialized, setGeometryInitialized] = useState(false);
  const [spaceKeyActive, setSpaceKeyActive] = useState(false);
  const [nativeSpaceKeyActive, setNativeSpaceKeyActive] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const canvasMetrics = useFixedButtonCanvasMetrics();
  const spaceDragActive = spaceKeyActive || nativeSpaceKeyActive;
  const applyCanvasForFrame = useCallback(async (
    bounds: ButtonDesktopBounds,
    padding = 0
  ): Promise<AppliedButtonCanvas> => {
    const applied = await applyCurrentButtonCanvasForContentBounds({
      Left: bounds.left - padding,
      Top: bounds.top - padding,
      Width: bounds.width + padding * 2,
      Height: bounds.height + padding * 2
    });
    appliedCanvasRef.current = applied;
    return applied;
  }, []);
  const ensureCanvasContainsFrame = useCallback(async (
    bounds: ButtonDesktopBounds
  ): Promise<AppliedButtonCanvas> => {
    const current = appliedCanvasRef.current;
    if (current && buttonDesktopBoundsInsideCanvas(bounds, current.bounds)) {
      const synchronized = canvasMetrics.ready &&
        Math.abs(current.scaleFactor - canvasMetrics.scaleFactor) > 0.001
          ? { ...current, scaleFactor: canvasMetrics.scaleFactor }
          : current;
      appliedCanvasRef.current = synchronized;
      return synchronized;
    }
    return applyCanvasForFrame(bounds, 192);
  }, [applyCanvasForFrame, canvasMetrics.ready, canvasMetrics.scaleFactor]);
  useEffect(() => {
    const current = appliedCanvasRef.current;
    if (
      !current ||
      !canvasMetrics.ready ||
      Math.abs(current.scaleFactor - canvasMetrics.scaleFactor) <= 0.001
    ) return;
    appliedCanvasRef.current = {
      ...current,
      scaleFactor: canvasMetrics.scaleFactor
    };
  }, [canvasMetrics.ready, canvasMetrics.scaleFactor]);
  const { document, loading, error } = useButtonWindowDocument(
    activeContext.draftSessionId
  );
  const unit = document?.popoutUnits[activeContext.popoutUnitId] ?? null;
  const expandedSurface = unit && document ? document.surfaces[unit.surfaceId] : null;
  const savedOwnerPlacement = useMemo(
    () => document && unit ? resolveSavedOwnerPlacement(document, unit) : null,
    [document, unit]
  );
  const authoredFan = unit?.interactionMode === "fan" && Boolean(savedOwnerPlacement);
  const fanMotionEnabled = authoredFan && unit?.fanAnimation?.spinEnabled === true;
  const beginFanMotion = useCallback((phase: ButtonFanMotionDirection) => {
    fanMotionWaiterRef.current?.resolve();
    motionMeasurementsFrozenRef.current = true;
    const sequence = ++fanMotionSequenceRef.current;
    let resolve = () => {};
    const completion = new Promise<void>((nextResolve) => { resolve = nextResolve; });
    fanMotionWaiterRef.current = { phase, sequence, resolve };
    setFanMotion({ phase, sequence });
    return { sequence, completion };
  }, []);
  const cancelFanMotion = useCallback((resetPhase = true) => {
    fanMotionSequenceRef.current += 1;
    fanMotionWaiterRef.current?.resolve();
    fanMotionWaiterRef.current = null;
    motionMeasurementsFrozenRef.current = false;
    if (resetPhase) {
      setFanMotion({ phase: "resting", sequence: fanMotionSequenceRef.current });
    }
  }, []);
  const handleFanMotionStart = useCallback((phase: ButtonFanMotionDirection, sequence: number) => {
    const waiter = fanMotionWaiterRef.current;
    if (waiter?.phase === phase && waiter.sequence === sequence) {
      motionMeasurementsFrozenRef.current = true;
    }
  }, []);
  const handleFanMotionComplete = useCallback((phase: ButtonFanMotionDirection, sequence: number) => {
    const waiter = fanMotionWaiterRef.current;
    if (waiter?.phase !== phase || waiter.sequence !== sequence) return;
    fanMotionWaiterRef.current = null;
    if (phase === "opening") motionMeasurementsFrozenRef.current = false;
    waiter.resolve();
  }, []);
  useEffect(() => () => cancelFanMotion(false), [cancelFanMotion]);
  const legacyCollapsedToolSet = Boolean(
    unit?.kind === "tool-set" &&
    !authoredFan &&
    activeContext.initialDisplayMode === "collapsed"
  );
  const collapsiblePopout = authoredFan || legacyCollapsedToolSet;
  const renderedDisplayMode = collapsiblePopout ? renderedFanMode : "expanded";
  toolSetChildHotkeyStateRef.current = {
    document,
    unit,
    renderedDisplayMode,
    root: null
  };
  const expandedGeometryPlacements = useMemo<ButtonPlacement[]>(() => {
    if (!unit || !document) return [];
    return (expandedSurface?.placementIds ?? [])
      .map((placementId) => document.placements[placementId])
      .filter((placement): placement is ButtonPlacement => Boolean(
        placement && (authoredFan || placement.id !== savedOwnerPlacement?.id)
      ));
  }, [authoredFan, document, expandedSurface?.placementIds, savedOwnerPlacement?.id, unit]);
  const collapsedGeometryPlacements = useMemo<ButtonPlacement[]>(() => {
    if (!unit || !document || !collapsiblePopout) return [];
    const source = savedOwnerPlacement ?? (unit.kind === "tool-set"
      ? createButtonPopoutOwnerPlacement(
          document, unit, unit.ownerButtonId, `button-window-owner-placement:${unit.ownerButtonId}`
        ).placement
      : undefined);
    if (!source) return [];
    return [{
      ...source,
      id: `button-window-owner-placement:${unit.ownerButtonId}`,
      surfaceId: `button-window-owner-surface:${unit.ownerButtonId}`,
      x: 0,
      y: 0,
      zIndex: 0
    }];
  }, [collapsiblePopout, document, savedOwnerPlacement, unit]);
  const geometryPlacements = renderedDisplayMode === "expanded"
    ? expandedGeometryPlacements
    : collapsedGeometryPlacements;
  const expandedGeometrySurfaceBounds = useMemo<ButtonRect>(() => ({
    x: 0,
    y: 0,
    width: expandedSurface?.width ?? 1,
    height: expandedSurface?.height ?? 1
  }), [expandedSurface]);
  const collapsedGeometrySurfaceBounds = useMemo<ButtonRect>(() => {
    const owner = collapsedGeometryPlacements[0];
    return { x: 0, y: 0, width: owner?.width ?? 1, height: owner?.height ?? 1 };
  }, [collapsedGeometryPlacements]);
  const geometrySurfaceBounds = renderedDisplayMode === "expanded"
    ? expandedGeometrySurfaceBounds
    : collapsedGeometrySurfaceBounds;
  const expandedWindowEnvelope = useMemo(() => resolveButtonWindowEnvelope({
    mode: unit?.windowFitMode ?? "surface",
    surfaceBounds: expandedGeometrySurfaceBounds,
    placements: expandedGeometryPlacements,
    idleMeasurements,
    currentMeasurements,
    visualStates,
    visualOverflowAllowance: expandedSurface?.visualOverflowAllowance ?? 0,
    fixedRects: unit?.kind === "tool-set" ? unit.fields : []
  }), [
    currentMeasurements,
    expandedSurface?.visualOverflowAllowance,
    expandedGeometryPlacements,
    expandedGeometrySurfaceBounds,
    idleMeasurements,
    unit,
    visualStates
  ]);
  const collapsedWindowEnvelope = useMemo(() => resolveButtonWindowEnvelope({
    mode: unit?.windowFitMode ?? "surface",
    surfaceBounds: collapsedGeometrySurfaceBounds,
    placements: collapsedGeometryPlacements,
    idleMeasurements,
    currentMeasurements,
    visualStates,
    visualOverflowAllowance: expandedSurface?.visualOverflowAllowance ?? 0
  }), [
    collapsedGeometryPlacements,
    collapsedGeometrySurfaceBounds,
    currentMeasurements,
    expandedSurface?.visualOverflowAllowance,
    idleMeasurements,
    unit?.windowFitMode,
    visualStates
  ]);
  const windowEnvelope = renderedDisplayMode === "expanded"
    ? expandedWindowEnvelope
    : collapsedWindowEnvelope;
  const storedExpandedWindowEnvelope = useMemo(() => resolveButtonWindowEnvelope({
    mode: unit?.desktopBoundsFitMode ?? "surface",
    surfaceBounds: expandedGeometrySurfaceBounds,
    placements: expandedGeometryPlacements,
    idleMeasurements,
    visualOverflowAllowance: 0,
    fixedRects: unit?.kind === "tool-set" ? unit.fields : []
  }), [
    expandedGeometryPlacements,
    expandedGeometrySurfaceBounds,
    idleMeasurements,
    unit
  ]);
  const expandedResizeHandleEnvelope = useMemo(() => resolveButtonWindowEnvelope({
    mode: "hitbox",
    surfaceBounds: expandedGeometrySurfaceBounds,
    placements: expandedGeometryPlacements,
    idleMeasurements,
    visualOverflowAllowance: 0,
    fixedRects: unit?.kind === "tool-set"
      ? unit.fields.filter((field) => !field.hidden)
      : []
  }).resting, [
    expandedGeometryPlacements,
    expandedGeometrySurfaceBounds,
    idleMeasurements,
    unit
  ]);
  const storedCollapsedWindowEnvelope = useMemo(() => resolveButtonWindowEnvelope({
    mode: unit?.desktopBoundsFitMode ?? "surface",
    surfaceBounds: collapsedGeometrySurfaceBounds,
    placements: collapsedGeometryPlacements,
    idleMeasurements,
    visualOverflowAllowance: 0
  }), [
    collapsedGeometryPlacements,
    collapsedGeometrySurfaceBounds,
    idleMeasurements,
    unit?.desktopBoundsFitMode
  ]);
  const storedWindowEnvelope = renderedDisplayMode === "expanded"
    ? storedExpandedWindowEnvelope
    : storedCollapsedWindowEnvelope;
  const savedExpandedEnvelope = activeContext.draftSessionId
    ? storedExpandedWindowEnvelope.resting
    : unit?.desktopBoundsEnvelope ?? storedExpandedWindowEnvelope.resting;
  const storedWindowEnvelopeRef = useRef(storedWindowEnvelope);
  storedWindowEnvelopeRef.current = storedWindowEnvelope;
  const surfaceScale = contentScaleRef.current ?? 1;
  const resizeHandlesVisible = Boolean(unit && renderedDisplayMode === "expanded");
  const commitAppliedEnvelope = useCallback(async (
    envelope: ButtonRect,
    contentScaleOverride?: number,
    reanchorSurface = false,
    onRenderCommit?: () => void
  ) => {
    const currentWindow = getCurrentWindow();
    const rawScaleFactor = appliedCanvasRef.current?.scaleFactor ??
      await currentWindow.scaleFactor().catch(() => 1);
    const scaleFactor = resolveButtonWebviewPixelRatio(
      rawScaleFactor,
      window.devicePixelRatio
    );
    const anchorBounds =
      expandedBoundsRef.current ??
      restingEnvelopeFrameRef.current?.bounds ??
      appliedFrameBoundsRef.current;
    const nextContentScale =
      typeof contentScaleOverride === "number" &&
      Number.isFinite(contentScaleOverride) &&
      contentScaleOverride > 0
        ? contentScaleOverride
        : anchorBounds
          ? resolveUniformSurfaceScale({
              viewportWidth: anchorBounds.width / scaleFactor,
              viewportHeight: anchorBounds.height / scaleFactor,
              surfaceWidth: envelope.width,
              surfaceHeight: envelope.height
            })
          : contentScaleRef.current ?? 1;
    contentScaleRef.current = nextContentScale;
    if (reanchorSurface || !surfaceOriginRef.current) {
      const physicalPerDesignPixel = nextContentScale * scaleFactor;
      const anchor = anchorBounds ?? {
        left: activeContext.initialBounds?.Left ?? 0,
        top: activeContext.initialBounds?.Top ?? 0,
        width: Math.max(1, envelope.width * physicalPerDesignPixel),
        height: Math.max(1, envelope.height * physicalPerDesignPixel)
      };
      surfaceOriginRef.current = {
        x: anchor.left - envelope.x * physicalPerDesignPixel,
        y: anchor.top - envelope.y * physicalPerDesignPixel
      };
    }
    let frameBounds = resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin({
      surfaceOrigin: surfaceOriginRef.current,
      envelope,
      contentScale: nextContentScale,
      scaleFactor
    });
    const appliedCanvas = await ensureCanvasContainsFrame(frameBounds);
    if (Math.abs(appliedCanvas.scaleFactor - scaleFactor) > 0.001) {
      frameBounds = resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin({
        surfaceOrigin: surfaceOriginRef.current,
        envelope,
        contentScale: nextContentScale,
        scaleFactor: appliedCanvas.scaleFactor
      });
      await ensureCanvasContainsFrame(frameBounds);
    }
    appliedEnvelopeRef.current = envelope;
    appliedFrameBoundsRef.current = frameBounds;
    onRenderCommit?.();
    setAppliedEnvelope(envelope);
    setAppliedFrameBounds(frameBounds);
  }, [activeContext.initialBounds, ensureCanvasContainsFrame]);

  const scheduleNativeGeometryTransition = useCallback((work: () => Promise<void>) => {
    nativeGeometryTransitionPendingRef.current += 1;
    const transition = nativeGeometryTransitionRef.current
      .catch(() => {})
      .then(async () => {
        setButtonWindowGeometryTransitionActive(true);
        try {
          await work();
        } finally {
          await waitForAppliedButtonWindowRender();
          setButtonWindowGeometryTransitionActive(false);
          await waitForButtonWindowHitTestTurn();
        }
      });
    const trackedTransition = transition.finally(() => {
      nativeGeometryTransitionPendingRef.current = Math.max(
        0,
        nativeGeometryTransitionPendingRef.current - 1
      );
    });
    nativeGeometryTransitionRef.current = trackedTransition;
    return trackedTransition;
  }, []);

  const applyEnvelopeNow = useCallback(async (nextEnvelope: ButtonRect) => {
    const currentEnvelope = appliedEnvelopeRef.current;
    if (currentEnvelope && buttonWindowRectsEqual(currentEnvelope, nextEnvelope)) {
      appliedEnvelopeRef.current = nextEnvelope;
      setAppliedEnvelope((current) =>
        buttonWindowRectsEqual(current, nextEnvelope) ? current : nextEnvelope
      );
      return;
    }
    await commitAppliedEnvelope(nextEnvelope, contentScaleRef.current ?? 1);
  }, [commitAppliedEnvelope]);

  const applyEnvelope = useCallback((nextEnvelope: ButtonRect) => {
    if (shouldBypassButtonWindowGeometryTransition(
      appliedEnvelopeRef.current,
      nextEnvelope,
      nativeGeometryTransitionPendingRef.current
    )) {
      return applyEnvelopeNow(nextEnvelope);
    }
    return scheduleNativeGeometryTransition(() => applyEnvelopeNow(nextEnvelope));
  }, [
    applyEnvelopeNow,
    scheduleNativeGeometryTransition
  ]);

  const flushEnvelope = useCallback((): Promise<void> => {
    if (envelopeFlushPromiseRef.current) return envelopeFlushPromiseRef.current;
    let flush: Promise<void>;
    flush = (async () => {
      while (pendingEnvelopeRef.current) {
        const next = pendingEnvelopeRef.current;
        pendingEnvelopeRef.current = null;
        await applyEnvelope(next);
      }
    })().finally(() => {
      if (envelopeFlushPromiseRef.current === flush) envelopeFlushPromiseRef.current = null;
    });
    envelopeFlushPromiseRef.current = flush;
    return flush;
  }, [applyEnvelope]);

  const queueEnvelope = useCallback((envelope: ButtonRect): Promise<void> => {
    pendingEnvelopeRef.current = envelope;
    return flushEnvelope();
  }, [flushEnvelope]);

  useEffect(() => {
    if (!geometryInitialized || !expandedBoundsRef.current) return;
    publishMonitorButtonGeometry({
      kind: "button-popout",
      bounds: monitorGeometryBounds(expandedBoundsRef.current),
      ...(collapsedOriginRef.current ? { collapsedOrigin: { ...collapsedOriginRef.current } } : {})
    });
  }, [geometryInitialized, appliedFrameBounds, renderedDisplayMode, dragging, resizing]);

  useEffect(() => {
    if (!unit) return;
    const unlisten = listenForMonitorButtonGeometry(async (geometry, isCurrent) => {
      if (geometry.kind !== "button-popout") return;
      await scheduleNativeGeometryTransition(async () => {
        if (!await isCurrent()) return;
        const restored = buttonDesktopBoundsFromFlowCellBounds(geometry.bounds);
        if (!restored) return;
        const canvas = await applyCanvasForFrame(restored);
        const scale = resolveUniformSurfaceScale({
          viewportWidth: restored.width / canvas.scaleFactor,
          viewportHeight: restored.height / canvas.scaleFactor,
          surfaceWidth: savedExpandedEnvelope.width,
          surfaceHeight: savedExpandedEnvelope.height
        });
        expandedBoundsRef.current = restored;
        expandedContentScaleRef.current = scale;
        restingEnvelopeFrameRef.current = { envelope: savedExpandedEnvelope, bounds: restored };
        const expandedOrigin = {
          x: restored.left - savedExpandedEnvelope.x * scale * canvas.scaleFactor,
          y: restored.top - savedExpandedEnvelope.y * scale * canvas.scaleFactor
        };
        const ownerOffset = authoredFan && savedOwnerPlacement
          ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y } : { x: 0, y: 0 };
        collapsedOriginRef.current = geometry.collapsedOrigin ?? {
          x: expandedOrigin.x + ownerOffset.x * scale * canvas.scaleFactor,
          y: expandedOrigin.y + ownerOffset.y * scale * canvas.scaleFactor
        };
        const expanded = !collapsiblePopout || appliedFanModeRef.current === "expanded";
        surfaceOriginRef.current = expanded ? expandedOrigin : { ...collapsedOriginRef.current };
        await commitAppliedEnvelope(
          appliedEnvelopeRef.current ?? (expanded ? savedExpandedEnvelope : collapsedWindowEnvelope.resting),
          expanded ? scale : 1
        );
        const resting = expanded ? restored : resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin({
          surfaceOrigin: collapsedOriginRef.current,
          envelope: collapsedWindowEnvelope.resting,
          contentScale: 1,
          scaleFactor: appliedCanvasRef.current?.scaleFactor ?? canvas.scaleFactor
        });
        writeRegisteredLayoutWindowSnapshotBounds(getCurrentWindow().label, monitorGeometryBounds(resting));
        publishMonitorButtonGeometry({ ...geometry, collapsedOrigin: { ...collapsedOriginRef.current } });
      }).catch((error) => {
        setRuntimeError(error instanceof Error ? error.message : String(error));
        throw error;
      });
    });
    return () => { void unlisten.then((stop) => stop()).catch(() => {}); };
  }, [unit?.id, applyCanvasForFrame, scheduleNativeGeometryTransition, commitAppliedEnvelope,
    savedExpandedEnvelope, savedOwnerPlacement, authoredFan, collapsiblePopout, collapsedWindowEnvelope.resting]);

  const preparePlacementVisualStateChange = useCallback(async (
    placementId: string,
    state: ButtonVisualState
  ) => {
    if (!unit || dragging || resizing) return;
    const preparedEnvelope = resolveButtonWindowEnvelope({
      mode: unit.windowFitMode ?? "surface",
      surfaceBounds: geometrySurfaceBounds,
      placements: geometryPlacements,
      idleMeasurements,
      currentMeasurements,
      visualStates: { ...visualStates, [placementId]: state },
      visualOverflowAllowance: expandedSurface?.visualOverflowAllowance ?? 0,
      fixedRects: renderedDisplayMode === "expanded" && unit.kind === "tool-set"
        ? unit.fields
        : []
    });
    try {
      await queueEnvelope(preparedEnvelope.resting);
    } catch (geometryError) {
      setRuntimeError(
        geometryError instanceof Error ? geometryError.message : String(geometryError)
      );
      throw geometryError;
    }
  }, [
    currentMeasurements,
    dragging,
    expandedSurface?.visualOverflowAllowance,
    geometryPlacements,
    geometrySurfaceBounds,
    idleMeasurements,
    queueEnvelope,
    renderedDisplayMode,
    resizing,
    unit,
    visualStates
  ]);

  useEffect(() => {
    if (!unit) {
      return;
    }
    void getCurrentWindow().setResizable(false).catch((resizeModeError) => {
      setRuntimeError(
        resizeModeError instanceof Error ? resizeModeError.message : String(resizeModeError)
      );
    });
  }, [activeContext, unit?.id]);

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    const unlistenPromise = listenForButtonWindowContextUpdates(
      currentWindow.label,
      async (nextContext) => {
        if (nextContext.kind !== "button-popout") {
          return;
        }
        const currentOwner = activeContext.ownerButtonId ?? activeContext.popoutUnitId;
        const nextOwner = nextContext.ownerButtonId ?? nextContext.popoutUnitId;
        if (currentOwner === nextOwner) {
          initializedUnitIdRef.current = null;
          setGeometryInitialized(false);
          setOpenRevision((current) => current + 1);
          setActiveContext(nextContext);
          setDisplayMode(nextContext.initialDisplayMode);
        }
      }
    );
    return () => {
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [
    activeContext.ownerButtonId,
    activeContext.popoutUnitId,
    activeContext.popoutUnitId
  ]);

  useEffect(() => {
    let disposed = false;
    const unlistenPromise = listenForToolSetChildHotkeys((payload) => {
      if (disposed) return;
      const result = activateToolSetChildHotkey(payload, {
        ...toolSetChildHotkeyStateRef.current,
        root: rootRef.current
      });
      setRuntimeError(result.accepted ? null : result.message);
    }).catch((listenError) => {
      if (!disposed) {
        setRuntimeError(
          `Could not listen for tool-set child hotkeys: ${
            listenError instanceof Error ? listenError.message : String(listenError)
          }`
        );
      }
      return null;
    });
    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten?.()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setSpaceKeyActive(true);
      }
      if (event.key === "Escape" && unit && !resizing) {
        if (collapsiblePopout) {
          setPinned(false);
          setDisplayMode("collapsed");
        } else if (unit.closeRule === "escape") {
          void closeButtonPopoutWindow({
            popoutUnitId: activeContext.popoutUnitId,
            ownerButtonId: activeContext.ownerButtonId
          });
        }
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setSpaceKeyActive(false);
      }
    };
    const handleBlur = () => setSpaceKeyActive(false);
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("keyup", handleKeyUp, { capture: true });
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("keyup", handleKeyUp, { capture: true });
      window.removeEventListener("blur", handleBlur);
    };
  }, [
    activeContext.ownerButtonId,
    activeContext.popoutUnitId,
    collapsiblePopout,
    resizing,
    unit
  ]);

  useEffect(() => {
    if (!unit || !canvasMetrics.ready) {
      return;
    }
    const requestedDisplayMode = collapsiblePopout
      ? activeContext.initialDisplayMode
      : "expanded";
    const initializationKey = [
      unit.id,
      requestedDisplayMode,
      authoredFan,
      savedOwnerPlacement?.id,
      savedOwnerPlacement?.x,
      savedOwnerPlacement?.y,
      savedExpandedEnvelope.x,
      savedExpandedEnvelope.y,
      savedExpandedEnvelope.width,
      savedExpandedEnvelope.height,
      activeContext.restoreBounds?.Left,
      activeContext.restoreBounds?.Top,
      activeContext.restoreBounds?.Width,
      activeContext.restoreBounds?.Height,
      activeContext.initialBounds?.Left,
      activeContext.initialBounds?.Top
    ].join(":");
    if (initializedUnitIdRef.current === initializationKey) {
      return;
    }
    initializedUnitIdRef.current = initializationKey;
    cancelFanMotion();
    nativeHoveredRef.current = false;
    setGeometryInitialized(false);
    collapsedOriginRef.current = null;
    const explicitRestoreBounds = buttonDesktopBoundsFromFlowCellBounds(
      activeContext.restoreBounds
    );
    const initialBounds = buttonDesktopBoundsFromFlowCellBounds(
      activeContext.initialBounds
    );
    setRuntimeError(null);
    setIdleMeasurements({});
    setCurrentMeasurements({});
    setVisualStates({});
    surfaceOriginRef.current = null;
    appliedEnvelopeRef.current = null;
    appliedFrameBoundsRef.current = null;
    setAppliedEnvelope(null);
    setAppliedFrameBounds(null);
    setPinned(unit.pinnedDefault && requestedDisplayMode === "expanded");
    setDisplayMode(requestedDisplayMode);
    setRenderedFanMode(requestedDisplayMode);

    const initialization = scheduleNativeGeometryTransition(async () => {
      const currentWindow = getCurrentWindow();
      const expandedEnvelope = savedExpandedEnvelope;
      const savedExpandedBounds = isUsableDesktopBounds(unit.desktopBounds)
        ? unit.desktopBounds
        : null;
      const canvasSeed = explicitRestoreBounds ?? (
        authoredFan && requestedDisplayMode === "collapsed"
          ? savedExpandedBounds
          : null
      ) ?? initialBounds ?? {
        left: canvasMetrics.left,
        top: canvasMetrics.top,
        width: 1,
        height: 1
      };
      const initialCanvas = await applyCanvasForFrame(canvasSeed);
      const scaleFactor = initialCanvas.scaleFactor;
      const anchor = initialBounds ?? explicitRestoreBounds ?? {
        left: canvasMetrics.left,
        top: canvasMetrics.top,
        width: 1,
        height: 1
      };
      const ownerOffset = authoredFan && savedOwnerPlacement
        ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
        : { x: 0, y: 0 };
      const authoritativeExpandedBounds = requestedDisplayMode === "expanded"
        ? explicitRestoreBounds ?? savedExpandedBounds
        : savedExpandedBounds;
      const expandedScale = authoritativeExpandedBounds
        ? resolveUniformSurfaceScale({
            viewportWidth: authoritativeExpandedBounds.width / scaleFactor,
            viewportHeight: authoritativeExpandedBounds.height / scaleFactor,
            surfaceWidth: expandedEnvelope.width,
            surfaceHeight: expandedEnvelope.height
          })
        : 1;
      expandedContentScaleRef.current = expandedScale;
      let visibleBounds: ButtonDesktopBounds;

      if (requestedDisplayMode === "expanded") {
        contentScaleRef.current = expandedScale;
        visibleBounds = authoritativeExpandedBounds ??
          resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin({
            surfaceOrigin: {
              x: anchor.left - expandedEnvelope.x * expandedScale * scaleFactor,
              y: anchor.top - expandedEnvelope.y * expandedScale * scaleFactor
            },
            envelope: expandedEnvelope,
            contentScale: expandedScale,
            scaleFactor
          });
        expandedBoundsRef.current = visibleBounds;
        restingEnvelopeFrameRef.current = {
          envelope: expandedEnvelope,
          bounds: visibleBounds
        };
        const physicalPerDesignPixel = expandedScale * scaleFactor;
        surfaceOriginRef.current = {
          x: visibleBounds.left - expandedEnvelope.x * physicalPerDesignPixel,
          y: visibleBounds.top - expandedEnvelope.y * physicalPerDesignPixel
        };
        collapsedOriginRef.current = authoredFan
          ? resolveButtonWindowOwnerOriginFromExpandedFrame({
              bounds: visibleBounds,
              ownerOffset,
              envelope: expandedEnvelope,
              contentScale: expandedScale,
              scaleFactor
            })
          : { ...surfaceOriginRef.current };
      } else {
        const collapsedEnvelope = collapsedWindowEnvelope.resting;
        contentScaleRef.current = 1;
        const collapsedOwnerOrigin = explicitRestoreBounds
          ? {
              x: explicitRestoreBounds.left - collapsedEnvelope.x * scaleFactor,
              y: explicitRestoreBounds.top - collapsedEnvelope.y * scaleFactor
            }
          : authoredFan && savedExpandedBounds
            ? resolveButtonWindowOwnerOriginFromExpandedFrame({
                bounds: savedExpandedBounds,
                ownerOffset,
                envelope: expandedEnvelope,
                contentScale: expandedScale,
                scaleFactor
              })
            : {
                x: anchor.left - collapsedEnvelope.x * scaleFactor,
                y: anchor.top - collapsedEnvelope.y * scaleFactor
              };
        collapsedOriginRef.current = collapsedOwnerOrigin;
        surfaceOriginRef.current = collapsedOwnerOrigin;
        visibleBounds = explicitRestoreBounds ??
          resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin({
            surfaceOrigin: collapsedOwnerOrigin,
            envelope: collapsedEnvelope,
            contentScale: 1,
            scaleFactor
          });
        const expandedFrame = resolveExpandedButtonWindowFrameAtOwnerOrigin({
          ownerOrigin: collapsedOwnerOrigin,
          ownerOffset,
          envelope: expandedEnvelope,
          contentScale: expandedScale,
          scaleFactor
        });
        expandedBoundsRef.current = expandedFrame.bounds;
        restingEnvelopeFrameRef.current = authoritativeExpandedBounds
          ? { envelope: expandedEnvelope, bounds: expandedFrame.bounds }
          : null;
      }

      appliedEnvelopeRef.current = requestedDisplayMode === "expanded"
        ? expandedEnvelope
        : collapsedWindowEnvelope.resting;
      appliedFanModeRef.current = requestedDisplayMode;
      appliedFrameBoundsRef.current = visibleBounds;
      setAppliedEnvelope(appliedEnvelopeRef.current);
      setAppliedFrameBounds(visibleBounds);
      writeRegisteredLayoutWindowSnapshotBounds(currentWindow.label, {
        Left: visibleBounds.left,
        Top: visibleBounds.top,
        Width: visibleBounds.width,
        Height: visibleBounds.height
      });
      await ensureCanvasContainsFrame(visibleBounds);
      setGeometryInitialized(true);
    });
    void initialization.catch((initializationError) => {
      setRuntimeError(
        initializationError instanceof Error
          ? initializationError.message
          : String(initializationError)
      );
    });
  }, [
    activeContext.initialBounds,
    activeContext.initialDisplayMode,
    activeContext.restoreBounds,
    applyCanvasForFrame,
    authoredFan,
    cancelFanMotion,
    canvasMetrics.left,
    canvasMetrics.ready,
    canvasMetrics.scaleFactor,
    canvasMetrics.top,
    collapsedWindowEnvelope.resting,
    collapsiblePopout,
    ensureCanvasContainsFrame,
    scheduleNativeGeometryTransition,
    savedExpandedEnvelope,
    savedOwnerPlacement,
    unit
  ]);

  const ensureCollapsedOrigin = useCallback(
    async (currentMode: "collapsed" | "expanded") => {
      if (collapsedOriginRef.current) {
        return collapsedOriginRef.current;
      }
      const currentWindow = getCurrentWindow();
      const scaleFactor = resolveButtonWebviewPixelRatio(
        await currentWindow.scaleFactor().catch(() => 1),
        window.devicePixelRatio
      );
      const ownerOffset = authoredFan && savedOwnerPlacement
        ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
        : { x: 0, y: 0 };
      if (surfaceOriginRef.current) {
        const physicalPerDesignPixel = expandedContentScaleRef.current * scaleFactor;
        collapsedOriginRef.current = authoredFan && currentMode === "expanded"
          ? {
              x: surfaceOriginRef.current.x + ownerOffset.x * physicalPerDesignPixel,
              y: surfaceOriginRef.current.y + ownerOffset.y * physicalPerDesignPixel
            }
          : { ...surfaceOriginRef.current };
        return collapsedOriginRef.current;
      }
      const frame = appliedFrameBoundsRef.current ?? expandedBoundsRef.current;
      const envelope = appliedEnvelopeRef.current ?? windowEnvelope.resting;
      const origin = frame
        ? authoredFan && currentMode === "expanded"
          ? resolveButtonWindowOwnerOriginFromExpandedFrame({
              bounds: frame,
              ownerOffset,
              envelope,
              contentScale: contentScaleRef.current ?? 1,
              scaleFactor
            })
          : {
              x: frame.left - envelope.x * (contentScaleRef.current ?? 1) * scaleFactor,
              y: frame.top - envelope.y * (contentScaleRef.current ?? 1) * scaleFactor
            }
        : {
            x: activeContext.initialBounds?.Left ?? canvasMetrics.left,
            y: activeContext.initialBounds?.Top ?? canvasMetrics.top
          };
      collapsedOriginRef.current = origin;
      surfaceOriginRef.current = origin;
      return origin;
    },
    [
      activeContext.initialBounds,
      authoredFan,
      canvasMetrics.left,
      canvasMetrics.top,
      savedOwnerPlacement,
      windowEnvelope.resting
    ]
  );

  const applyCollapsedGeometry = useCallback(async (
    collapsedEnvelope = collapsedWindowEnvelope.resting,
    onRenderCommit?: () => void
  ) => {
    const origin = await ensureCollapsedOrigin("collapsed");
    surfaceOriginRef.current = origin;
    await commitAppliedEnvelope(collapsedEnvelope, 1, false, () => {
      appliedFanModeRef.current = "collapsed";
      onRenderCommit?.();
    });
    const collapsedBounds = appliedFrameBoundsRef.current;
    if (collapsedBounds) {
      writeRegisteredLayoutWindowSnapshotBounds(getCurrentWindow().label, {
        Left: collapsedBounds.left,
        Top: collapsedBounds.top,
        Width: collapsedBounds.width,
        Height: collapsedBounds.height
      });
    }
  }, [collapsedWindowEnvelope.resting, commitAppliedEnvelope, ensureCollapsedOrigin]);

  const applyExpandedGeometry = useCallback(async (onRenderCommit?: () => void) => {
    if (!unit) {
      return;
    }
    const origin = await ensureCollapsedOrigin("expanded");
    const expandedEnvelope =
      restingEnvelopeFrameRef.current?.envelope ??
      savedExpandedEnvelope;
    const scaleFactor = appliedCanvasRef.current?.scaleFactor ?? resolveButtonWebviewPixelRatio(
      await getCurrentWindow().scaleFactor().catch(() => 1),
      window.devicePixelRatio
    );
    const ownerOffset = authoredFan && savedOwnerPlacement
      ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
      : { x: 0, y: 0 };
    surfaceOriginRef.current = resolveExpandedButtonWindowFrameAtOwnerOrigin({
      ownerOrigin: origin,
      ownerOffset,
      envelope: expandedEnvelope,
      contentScale: expandedContentScaleRef.current,
      scaleFactor
    }).surfaceOrigin;
    contentScaleRef.current = expandedContentScaleRef.current;
    await commitAppliedEnvelope(
      expandedEnvelope,
      expandedContentScaleRef.current,
      false,
      () => {
        appliedFanModeRef.current = "expanded";
        onRenderCommit?.();
      }
    );
    if (appliedFrameBoundsRef.current) {
      expandedBoundsRef.current = appliedFrameBoundsRef.current;
      restingEnvelopeFrameRef.current = {
        envelope: expandedEnvelope,
        bounds: appliedFrameBoundsRef.current
      };
    }
  }, [
    authoredFan,
    commitAppliedEnvelope,
    ensureCollapsedOrigin,
    savedExpandedEnvelope,
    savedOwnerPlacement,
    unit
  ]);

  useEffect(() => {
    writeRegisteredLayoutWindowButtonDisplayMode(getCurrentWindow().label, displayMode);
    if (!geometryInitialized || !unit) return;
    // Keep the expanded semantic frame until the reverse motion finishes.
    if (!collapsiblePopout || dragging) {
      cancelFanMotion();
      return;
    }
    let cancelled = false;
    let ownedMotionSequence: number | null = null;
    pendingEnvelopeRef.current = null;
    void (async () => {
      if (displayMode === "expanded") {
        const motion = fanMotionEnabled ? beginFanMotion("opening") : null;
        if (!motion) cancelFanMotion();
        ownedMotionSequence = motion?.sequence ?? null;
        await scheduleNativeGeometryTransition(async () => {
          if (cancelled) return;
          await applyExpandedGeometry(() => {
            if (!cancelled) setRenderedFanMode("expanded");
          });
        });
        if (cancelled) return;
        if (motion) {
          await motion.completion;
          if (cancelled) return;
          setFanMotion((current) => current.sequence === motion.sequence
            ? { phase: "resting", sequence: current.sequence }
            : current);
        }
        if (!nativeHoveredRef.current && !pinnedRef.current && unit.closeRule === "hover-out") {
          if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
          closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            if (!nativeHoveredRef.current && !pinnedRef.current) setDisplayMode("collapsed");
          }, 140);
        }
        return;
      }
      const motion = fanMotionEnabled && renderedFanModeRef.current === "expanded"
        ? beginFanMotion("closing")
        : null;
      ownedMotionSequence = motion?.sequence ?? null;
      if (motion) {
        await motion.completion;
        if (cancelled) return;
      } else {
        cancelFanMotion();
      }
      await scheduleNativeGeometryTransition(async () => {
        if (cancelled) return;
        setRenderedFanMode("collapsed");
        await waitForAppliedButtonWindowRender();
        if (cancelled) return;
        await applyCollapsedGeometry(collapsedWindowEnvelope.resting);
      });
      if (cancelled) return;
      motionMeasurementsFrozenRef.current = false;
      if (!cancelled) {
        setFanMotion((current) => motion && current.sequence !== motion.sequence
          ? current
          : { phase: "resting", sequence: current.sequence });
      }
    })().catch((geometryError) => {
      if (cancelled) return;
      cancelFanMotion();
      setRuntimeError(geometryError instanceof Error ? geometryError.message : String(geometryError));
    });
    return () => {
      cancelled = true;
      const waiter = fanMotionWaiterRef.current;
      if (ownedMotionSequence !== null && waiter?.sequence === ownedMotionSequence) {
        fanMotionWaiterRef.current = null;
        waiter.resolve();
      }
    };
  }, [
    beginFanMotion,
    cancelFanMotion,
    displayMode,
    collapsiblePopout,
    dragging,
    fanMotionEnabled,
    geometryInitialized,
    geometryRefreshToken,
    scheduleNativeGeometryTransition,
    unit?.closeRule,
    unit?.id
  ]);

  useEffect(() => {
    if (
      !geometryInitialized ||
      !unit ||
      !collapsiblePopout ||
      displayMode !== "collapsed" ||
      renderedDisplayMode !== "collapsed" ||
      dragging ||
      resizing
    ) return;
    let cancelled = false;
    void queueEnvelope(collapsedWindowEnvelope.resting).catch((geometryError) => {
      if (cancelled) return;
      setRuntimeError(
        geometryError instanceof Error ? geometryError.message : String(geometryError)
      );
    });
    return () => {
      cancelled = true;
    };
  }, [
    collapsedWindowEnvelope.current,
    collapsiblePopout,
    displayMode,
    dragging,
    geometryInitialized,
    queueEnvelope,
    renderedDisplayMode,
    resizing,
    unit?.id
  ]);

  useEffect(() => {
    if (
      !geometryInitialized ||
      !unit ||
      renderedDisplayMode !== "expanded" ||
      (collapsiblePopout && displayMode !== renderedDisplayMode) ||
      dragging ||
      resizing
    ) return;
    let cancelled = false;
    const savedRestingFrame = restingEnvelopeFrameRef.current;
    const restoreSavedRestingFrame =
      !windowEnvelope.transient &&
      savedRestingFrame &&
      buttonWindowRectsEqual(savedRestingFrame.envelope, windowEnvelope.resting);
    const applyTarget = restoreSavedRestingFrame && savedRestingFrame
      ? (() => {
        pendingEnvelopeRef.current = null;
        return scheduleNativeGeometryTransition(async () => {
        if (cancelled) return;
        expandedBoundsRef.current = savedRestingFrame.bounds;
        surfaceOriginRef.current = null;
        await commitAppliedEnvelope(
          windowEnvelope.resting,
          contentScaleRef.current ?? undefined,
          true
        );
        const restoredSurfaceOrigin = surfaceOriginRef.current as {
          x: number;
          y: number;
        } | null;
        if (collapsiblePopout && restoredSurfaceOrigin) {
          const ownerOffset = authoredFan && savedOwnerPlacement
            ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
            : { x: 0, y: 0 };
          const physicalPerDesignPixel =
            (contentScaleRef.current ?? 1) *
            (appliedCanvasRef.current?.scaleFactor ?? canvasMetrics.scaleFactor);
          collapsedOriginRef.current = {
            x: restoredSurfaceOrigin.x + ownerOffset.x * physicalPerDesignPixel,
            y: restoredSurfaceOrigin.y + ownerOffset.y * physicalPerDesignPixel
          };
        }
        });
      })()
      : queueEnvelope(windowEnvelope.resting);
    void applyTarget
      .then(async () => {
        if (
          cancelled ||
          windowEnvelope.transient ||
          !buttonWindowRectsEqual(appliedEnvelopeRef.current, windowEnvelope.resting)
        ) return;
        const currentWindow = getCurrentWindow();
        const restingBounds = appliedFrameBoundsRef.current;
        if (
          cancelled ||
          !restingBounds ||
          !buttonWindowRectsEqual(appliedEnvelopeRef.current, windowEnvelope.resting)
        ) return;
        expandedBoundsRef.current = restingBounds;
        expandedContentScaleRef.current = contentScaleRef.current ?? 1;
        if (collapsiblePopout) {
          const ownerOffset = authoredFan && savedOwnerPlacement
            ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
            : { x: 0, y: 0 };
          const expandedSurfaceOrigin = surfaceOriginRef.current;
          const physicalPerDesignPixel = expandedContentScaleRef.current *
            (appliedCanvasRef.current?.scaleFactor ?? canvasMetrics.scaleFactor);
          collapsedOriginRef.current = expandedSurfaceOrigin
            ? {
                x: expandedSurfaceOrigin.x + ownerOffset.x * physicalPerDesignPixel,
                y: expandedSurfaceOrigin.y + ownerOffset.y * physicalPerDesignPixel
              }
            : resolveButtonWindowOwnerOriginFromExpandedFrame({
                bounds: restingBounds,
                ownerOffset,
                envelope: windowEnvelope.resting,
                contentScale: expandedContentScaleRef.current,
                scaleFactor: appliedCanvasRef.current?.scaleFactor ?? canvasMetrics.scaleFactor
              });
        }
        restingEnvelopeFrameRef.current = {
          envelope: windowEnvelope.resting,
          bounds: restingBounds
        };
        writeRegisteredLayoutWindowSnapshotBounds(currentWindow.label, {
          Left: restingBounds.left,
          Top: restingBounds.top,
          Width: restingBounds.width,
          Height: restingBounds.height
        });
        if (activeContext.draftSessionId) {
          await publishButtonRestingWindowBounds(activeContext.draftSessionId, {
            kind: "popout",
            popoutUnitId: unit.id,
            fitMode: unit.windowFitMode ?? "surface",
            bounds: restingBounds,
            envelope: windowEnvelope.resting
          });
        }
      })
      .catch((geometryError) => {
        if (cancelled) return;
        setRuntimeError(
          geometryError instanceof Error ? geometryError.message : String(geometryError)
        );
      });
    return () => {
      cancelled = true;
    };
  }, [
    dragging,
    authoredFan,
    canvasMetrics.scaleFactor,
    collapsiblePopout,
    displayMode,
    queueEnvelope,
    renderedDisplayMode,
    resizing,
    geometryInitialized,
    scheduleNativeGeometryTransition,
    savedOwnerPlacement,
    unit,
    windowEnvelope.current,
    windowEnvelope.resting,
    windowEnvelope.transient,
    activeContext.draftSessionId,
    commitAppliedEnvelope
  ]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
      if (resizePollTimerRef.current !== null) {
        window.clearInterval(resizePollTimerRef.current);
      }
      resizeSessionRef.current = null;
      pendingResizeBoundsRef.current = null;
    };
  }, []);

  const handleNativeHoverChange = useCallback(
    (hovered: boolean) => {
      nativeHoveredRef.current = hovered;
      if (!unit || dragging || resizing || spaceDragActive) {
        return;
      }
      if (!hovered) {
        setVisualStates((current) => Object.fromEntries(
          Object.entries(current).map(([placementId, state]) => [placementId, {
            ...state,
            hovered: false,
            pressed: false,
            held: false,
            play: false
          }])
        ));
      }
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (
        collapsiblePopout &&
        hovered &&
        unit.openRule === "hover" &&
        displayMode === "collapsed"
      ) {
        setDisplayMode("expanded");
        return;
      }
      if (
        !collapsiblePopout &&
        unit.kind === "regular" &&
        !hovered &&
        !pinned &&
        unit.closeRule === "hover-out"
      ) {
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          void closeButtonPopoutWindow({
            popoutUnitId: activeContext.popoutUnitId,
            ownerButtonId: activeContext.ownerButtonId
          });
        }, 140);
        return;
      }
      if (
        collapsiblePopout &&
        !hovered &&
        displayMode === "expanded" &&
        !pinned &&
        unit.closeRule === "hover-out"
      ) {
        if (fanMotionEnabled && fanMotionPhaseRef.current === "opening") return;
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          if (!nativeHoveredRef.current && !pinnedRef.current) setDisplayMode("collapsed");
        }, 140);
      }
    },
    [
      activeContext.ownerButtonId,
      activeContext.popoutUnitId,
      collapsiblePopout,
      displayMode,
      dragging,
      fanMotionEnabled,
      pinned,
      resizing,
      spaceDragActive,
      unit
    ]
  );


  const handleOwnerActivate = useCallback((button?: ButtonRecord) => {
    if (button?.role === "tool-set-owner" && button.id !== unit?.ownerButtonId && document) {
      try {
        const target = resolveToolSetOwnerActivationTarget(document, button.id);
        void openButtonPopoutWindow({ ...target, displayMode: "expanded" }).catch(error => setRuntimeError(String(error)));
      } catch (error) { setRuntimeError(String(error)); }
      return;
    }
    if (!unit || !collapsiblePopout) {
      return;
    }
    if (displayMode === "expanded") {
      if (pinned) {
        setPinned(false);
        setDisplayMode("collapsed");
      } else {
        setPinned(true);
      }
      return;
    }
    setPinned(true);
    setDisplayMode("expanded");
  }, [collapsiblePopout, displayMode, pinned, unit, document]);

  const persistPopoutBounds = useCallback(async (
    persistedMode: "collapsed" | "expanded" = displayMode
  ) => {
    if (!document || !unit) {
      return;
    }
    const currentWindow = getCurrentWindow();
    const scaleFactor = resolveButtonWebviewPixelRatio(
      appliedCanvasRef.current?.scaleFactor ?? canvasMetrics.scaleFactor,
      window.devicePixelRatio
    );
    const liveBounds = appliedFrameBoundsRef.current;
    if (!liveBounds) {
      return;
    }
    const persistenceRevision = ++boundsPersistenceRevisionRef.current;
    const fanCollapsed = collapsiblePopout && persistedMode === "collapsed";
    const appliedWindowEnvelope = appliedEnvelopeRef.current ?? windowEnvelope.resting;
    const physicalPerDesignPixel = (contentScaleRef.current ?? 1) * scaleFactor;
    const liveSurfaceOrigin = surfaceOriginRef.current ?? {
      x: liveBounds.left - appliedWindowEnvelope.x * physicalPerDesignPixel,
      y: liveBounds.top - appliedWindowEnvelope.y * physicalPerDesignPixel
    };
    surfaceOriginRef.current = liveSurfaceOrigin;
    const collapsedOrigin = fanCollapsed ? liveSurfaceOrigin : null;
    const persistedEnvelope = fanCollapsed
      ? restingEnvelopeFrameRef.current?.envelope ??
        savedExpandedEnvelope ?? {
          x: 0,
          y: 0,
          width: expandedSurface?.width ?? unit.canonicalBounds.width,
          height: expandedSurface?.height ?? unit.canonicalBounds.height
        }
      : windowEnvelope.resting;
    let nextBounds = liveBounds;
    const snapshotBounds = liveBounds;
    if (fanCollapsed && collapsedOrigin) {
      if (authoredFan && savedOwnerPlacement) {
        nextBounds = resolveExpandedButtonWindowFrameAtOwnerOrigin({
          ownerOrigin: collapsedOrigin,
          ownerOffset: {
            x: savedOwnerPlacement.x,
            y: savedOwnerPlacement.y
          },
          envelope: persistedEnvelope,
          contentScale: expandedContentScaleRef.current,
          scaleFactor
        }).bounds;
      } else {
        nextBounds = resolvePopoutBoundsAfterDrag({
          liveWindowBounds: liveBounds,
          toolSetCollapsed: true,
          canonicalBounds: unit.canonicalBounds,
          scaleFactor,
          authoritativeExpandedBounds:
            expandedBoundsRef.current ??
            (isUsableDesktopBounds(unit.desktopBounds) ? unit.desktopBounds : null),
          collapsedOrigin
        }).desktopBounds;
      }
      collapsedOriginRef.current = collapsedOrigin;
    } else {
      contentScaleRef.current = resolveUniformSurfaceScale({
        viewportWidth: liveBounds.width / scaleFactor,
        viewportHeight: liveBounds.height / scaleFactor,
        surfaceWidth: windowEnvelope.resting.width,
        surfaceHeight: windowEnvelope.resting.height
      });
      expandedContentScaleRef.current = contentScaleRef.current;
      if (collapsiblePopout) {
        const ownerOffset = authoredFan && savedOwnerPlacement
          ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
          : { x: 0, y: 0 };
        collapsedOriginRef.current = {
          x: liveSurfaceOrigin.x +
            ownerOffset.x * expandedContentScaleRef.current * scaleFactor,
          y: liveSurfaceOrigin.y +
            ownerOffset.y * expandedContentScaleRef.current * scaleFactor
        };
      }
    }
    expandedBoundsRef.current = nextBounds;
    restingEnvelopeFrameRef.current = {
      envelope: persistedEnvelope,
      bounds: nextBounds
    };

    writeRegisteredLayoutWindowSnapshotBounds(currentWindow.label, {
      Left: snapshotBounds.left,
      Top: snapshotBounds.top,
      Width: snapshotBounds.width,
      Height: snapshotBounds.height
    });
    if (activeContext.draftSessionId) {
      const draftSessionId = activeContext.draftSessionId;
      const save = draftBoundsSaveRef.current.catch(() => {}).then(async () => {
        if (persistenceRevision !== boundsPersistenceRevisionRef.current) return;
        await publishButtonRestingWindowBounds(draftSessionId, {
          kind: "popout",
          popoutUnitId: unit.id,
          fitMode: unit.windowFitMode ?? "surface",
          bounds: nextBounds,
          envelope: persistedEnvelope
        });
      });
      draftBoundsSaveRef.current = save;
      await save;
      return;
    }
    await commitWindowBounds(document, (current) => {
      if (persistenceRevision !== boundsPersistenceRevisionRef.current) return null;
      const target = current.popoutUnits[unit.id];
      if (!target) return null;
      return {
        ...current,
        popoutUnits: {
          ...current.popoutUnits,
          [unit.id]: { ...target, desktopBounds: nextBounds, desktopBoundsFitMode: unit.windowFitMode ?? "surface", desktopBoundsEnvelope: persistedEnvelope }
        }
      };
    });
  }, [
    activeContext.draftSessionId,
    authoredFan,
    canvasMetrics.scaleFactor,
    collapsiblePopout,
    displayMode,
    document,
    expandedSurface,
    savedExpandedEnvelope,
    savedOwnerPlacement,
    unit,
    windowEnvelope.resting
  ]);

  function flushQueuedResizeBounds(): Promise<void> {
    const currentFlush = resizeFlushPromiseRef.current;
    if (currentFlush) {
      return currentFlush;
    }

    let flushPromise: Promise<void>;
    flushPromise = (async () => {
      while (pendingResizeBoundsRef.current) {
        const nextBounds = pendingResizeBoundsRef.current;
        pendingResizeBoundsRef.current = null;
        const rawScaleFactor = await getCurrentWindow().scaleFactor().catch(() => 1);
        const scaleFactor = resolveButtonWebviewPixelRatio(
          rawScaleFactor,
          window.devicePixelRatio
        );
        const nextScale = resolveUniformSurfaceScale({
          viewportWidth: nextBounds.width / scaleFactor,
          viewportHeight: nextBounds.height / scaleFactor,
          surfaceWidth: windowEnvelope.resting.width,
          surfaceHeight: windowEnvelope.resting.height
        });
        contentScaleRef.current = nextScale;
        expandedContentScaleRef.current = nextScale;
        surfaceOriginRef.current = {
          x: nextBounds.left - windowEnvelope.resting.x * nextScale * scaleFactor,
          y: nextBounds.top - windowEnvelope.resting.y * nextScale * scaleFactor
        };
        const ownerOffset = authoredFan && savedOwnerPlacement
          ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
          : { x: 0, y: 0 };
        collapsedOriginRef.current = collapsiblePopout
          ? {
              x: surfaceOriginRef.current.x + ownerOffset.x * nextScale * scaleFactor,
              y: surfaceOriginRef.current.y + ownerOffset.y * nextScale * scaleFactor
            }
          : { ...surfaceOriginRef.current };
        expandedBoundsRef.current = nextBounds;
        restingEnvelopeFrameRef.current = {
          envelope: windowEnvelope.resting,
          bounds: nextBounds
        };
        appliedEnvelopeRef.current = windowEnvelope.resting;
        appliedFrameBoundsRef.current = nextBounds;
        setAppliedEnvelope(windowEnvelope.resting);
        setAppliedFrameBounds(nextBounds);
        await ensureCanvasContainsFrame(nextBounds);
      }
    })()
      .catch((resizeError) => {
        pendingResizeBoundsRef.current = null;
        resizeApplyErrorRef.current = resizeError;
        setRuntimeError(
          resizeError instanceof Error ? resizeError.message : String(resizeError)
        );
      })
      .finally(() => {
        if (resizeFlushPromiseRef.current === flushPromise) {
          resizeFlushPromiseRef.current = null;
        }
        if (pendingResizeBoundsRef.current && !resizeApplyErrorRef.current) {
          void flushQueuedResizeBounds();
        }
      });
    resizeFlushPromiseRef.current = flushPromise;
    return flushPromise;
  }

  const queueResizeBounds = (bounds: ButtonDesktopBounds) => {
    if (resizeApplyErrorRef.current) {
      return;
    }
    pendingResizeBoundsRef.current = bounds;
    void flushQueuedResizeBounds();
  };

  const waitForQueuedResizeBounds = async () => {
    while (pendingResizeBoundsRef.current || resizeFlushPromiseRef.current) {
      await (resizeFlushPromiseRef.current ?? flushQueuedResizeBounds());
    }
    if (resizeApplyErrorRef.current) {
      throw resizeApplyErrorRef.current;
    }
  };

  const updateResizeBoundsForPointer = (
    session: ButtonPopoutResizeSession,
    pointer: { x: number; y: number }
  ) => {
    if (resizeSessionRef.current !== session) {
      return;
    }
    queueResizeBounds(resolveAspectLockedWindowBounds({
      initialBounds: session.initialBounds,
      initialHandleBounds: session.initialHandleBounds,
      initialPointer: session.initialPointer,
      pointer,
      corner: session.corner
    }));
  };

  const startResizeDrag =
    (corner: ButtonWindowResizeCorner) =>
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (
          event.button !== 0 ||
          !geometryInitialized ||
          dragging ||
          resizing ||
          spaceDragActive ||
          !unit ||
          renderedDisplayMode !== "expanded"
        ) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        const pointerId = event.pointerId;
        const fallbackScreenX = event.screenX;
        const fallbackScreenY = event.screenY;
        resizeApplyErrorRef.current = null;
        pendingResizeBoundsRef.current = null;
        setRuntimeError(null);
        setResizing(true);

        void (async () => {
          const currentWindow = getCurrentWindow();
          await currentWindow.setIgnoreCursorEvents(true);
          await queueEnvelope(windowEnvelope.resting);
          const [rawScaleFactor, initialPointer] = await Promise.all([
            currentWindow.scaleFactor().catch(() => 1),
            cursorPosition().catch(() => null)
          ]);
          const initialBounds = appliedFrameBoundsRef.current ?? expandedBoundsRef.current;
          if (!initialBounds) {
            throw new Error("Could not read the Button Pop window bounds for resizing.");
          }
          const initialEnvelope = appliedEnvelopeRef.current ?? windowEnvelope.resting;
          const initialHandleBounds = resolveButtonWindowSubframeBounds({
            frameBounds: initialBounds,
            frameEnvelope: initialEnvelope,
            subframeEnvelope: expandedResizeHandleEnvelope
          });
          const scaleFactor = resolveButtonWebviewPixelRatio(
            rawScaleFactor,
            window.devicePixelRatio
          );
          resizeSessionRef.current = {
            corner,
            pointerId,
            fallbackPointerScale: scaleFactor,
            initialPointer: initialPointer ?? {
              x: fallbackScreenX * scaleFactor,
              y: fallbackScreenY * scaleFactor
            },
            initialBounds,
            initialHandleBounds
          };

          if (resizePollTimerRef.current !== null) {
            window.clearInterval(resizePollTimerRef.current);
          }
          resizePollTimerRef.current = window.setInterval(() => {
            const session = resizeSessionRef.current;
            if (!session) {
              return;
            }
            void cursorPosition()
              .then((pointer) => updateResizeBoundsForPointer(session, pointer))
              .catch(() => {});
          }, 16);

          while (await isNativePrimaryMouseButtonDown()) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
          }
          const session = resizeSessionRef.current;
          if (session) {
            const finalPointer = await cursorPosition().catch(() => session.initialPointer);
            updateResizeBoundsForPointer(session, finalPointer);
          }
          if (resizePollTimerRef.current !== null) {
            window.clearInterval(resizePollTimerRef.current);
            resizePollTimerRef.current = null;
          }
          resizeSessionRef.current = null;
          await waitForQueuedResizeBounds();
          let finalBounds = expandedBoundsRef.current;
          if (finalBounds) {
            const appliedCanvas = await applyCanvasForFrame(finalBounds);
            const logicalScale = expandedContentScaleRef.current;
            if (
              session &&
              Math.abs(appliedCanvas.scaleFactor - session.fallbackPointerScale) > 0.001
            ) {
              finalBounds = resolveButtonFrameForScaleFactor({
                bounds: finalBounds,
                envelope: windowEnvelope.resting,
                contentScale: logicalScale,
                scaleFactor: appliedCanvas.scaleFactor,
                anchorCorner: corner,
                anchorSubframeEnvelope: expandedResizeHandleEnvelope
              });
              queueResizeBounds(finalBounds);
              await waitForQueuedResizeBounds();
              await applyCanvasForFrame(finalBounds);
            }
          }
          await persistPopoutBounds("expanded");
        })()
          .catch((resizeError) => {
            setRuntimeError(
              resizeError instanceof Error ? resizeError.message : String(resizeError)
            );
          })
          .finally(() => {
            if (resizePollTimerRef.current !== null) {
              window.clearInterval(resizePollTimerRef.current);
              resizePollTimerRef.current = null;
            }
            resizeSessionRef.current = null;
            resizeApplyErrorRef.current = null;
            setResizing(false);
          });
      };

  const handlePointerDownCapture = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as Element).closest("[data-button-window-close-control]")) return;
    if (
      !geometryInitialized ||
      !canvasMetrics.ready ||
      !spaceDragActive ||
      dragging ||
      resizing ||
      event.button !== 0 ||
      !unit
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const initialPointer = buttonWindowDragPointerFromClient({
      clientX: event.clientX,
      clientY: event.clientY,
      canvasLeft: canvasMetrics.left,
      canvasTop: canvasMetrics.top,
      scaleFactor: canvasMetrics.scaleFactor
    });
    setDragging(true);
    void (async () => {
      try {
        let setupRelease = await captureButtonWindowDragSetup({
          readSnapshot: getNativeInputSnapshot,
          prepare: async () => {
            if (unit.kind === "regular" || displayMode === "collapsed") {
              await queueEnvelope(windowEnvelope.resting);
            }
          }
        });
        const initialVisibleBounds = appliedFrameBoundsRef.current;
        const initialExpandedBounds = expandedBoundsRef.current;
        const initialSurfaceOrigin = surfaceOriginRef.current;
        const initialCollapsedOrigin = collapsedOriginRef.current;
        if (!initialVisibleBounds || !initialExpandedBounds || !initialSurfaceOrigin) {
          throw new Error("Could not read the Button Pop content frame for dragging.");
        }

        let finalVisibleBounds = initialVisibleBounds;
        await trackButtonWindowDrag({
          initialPointer,
          readSnapshot: () => {
            if (!setupRelease) return getNativeInputSnapshot();
            const snapshot = setupRelease;
            setupRelease = null;
            return Promise.resolve(snapshot);
          },
          onPosition: async (pointer) => {
            const delta = {
              x: pointer.x - initialPointer.x,
              y: pointer.y - initialPointer.y
            };
            finalVisibleBounds = translateButtonDesktopBounds(initialVisibleBounds, delta);
            const nextExpandedBounds = translateButtonDesktopBounds(initialExpandedBounds, delta);
            surfaceOriginRef.current = {
              x: initialSurfaceOrigin.x + delta.x,
              y: initialSurfaceOrigin.y + delta.y
            };
            collapsedOriginRef.current = initialCollapsedOrigin
              ? {
                  x: initialCollapsedOrigin.x + delta.x,
                  y: initialCollapsedOrigin.y + delta.y
                }
              : { ...surfaceOriginRef.current };
            expandedBoundsRef.current = nextExpandedBounds;
            if (restingEnvelopeFrameRef.current) {
              restingEnvelopeFrameRef.current = {
                ...restingEnvelopeFrameRef.current,
                bounds: nextExpandedBounds
              };
            }
            appliedFrameBoundsRef.current = finalVisibleBounds;
            setAppliedFrameBounds(finalVisibleBounds);
            await ensureCanvasContainsFrame(finalVisibleBounds);
          }
        });

        const appliedCanvas = await withButtonWindowDragTimeout(applyCanvasForFrame(finalVisibleBounds));
        const envelope = appliedEnvelopeRef.current ?? windowEnvelope.resting;
        const logicalScale = contentScaleRef.current ?? 1;
        const finalSurfaceOrigin = {
          x: finalVisibleBounds.left - envelope.x * logicalScale * appliedCanvas.scaleFactor,
          y: finalVisibleBounds.top - envelope.y * logicalScale * appliedCanvas.scaleFactor
        };
        surfaceOriginRef.current = finalSurfaceOrigin;
        const ownerOffset = authoredFan && savedOwnerPlacement
          ? { x: savedOwnerPlacement.x, y: savedOwnerPlacement.y }
          : { x: 0, y: 0 };
        const collapsedOwnerOrigin = collapsiblePopout && displayMode === "expanded"
          ? {
              x: finalSurfaceOrigin.x +
                ownerOffset.x * logicalScale * appliedCanvas.scaleFactor,
              y: finalSurfaceOrigin.y +
                ownerOffset.y * logicalScale * appliedCanvas.scaleFactor
            }
          : { ...finalSurfaceOrigin };
        collapsedOriginRef.current = collapsedOwnerOrigin;
        finalVisibleBounds = resolvePhysicalButtonWindowEnvelopeAtSurfaceOrigin({
          surfaceOrigin: finalSurfaceOrigin,
          envelope,
          contentScale: logicalScale,
          scaleFactor: appliedCanvas.scaleFactor
        });
        appliedFrameBoundsRef.current = finalVisibleBounds;
        setAppliedFrameBounds(finalVisibleBounds);
        if (!collapsiblePopout || displayMode === "expanded") {
          expandedBoundsRef.current = finalVisibleBounds;
          expandedContentScaleRef.current = logicalScale;
        } else {
          const expandedEnvelope =
            restingEnvelopeFrameRef.current?.envelope ??
            savedExpandedEnvelope;
          expandedBoundsRef.current = resolveExpandedButtonWindowFrameAtOwnerOrigin({
            ownerOrigin: collapsedOwnerOrigin,
            ownerOffset,
            envelope: expandedEnvelope,
            contentScale: expandedContentScaleRef.current,
            scaleFactor: appliedCanvas.scaleFactor
          }).bounds;
        }
        void persistPopoutBounds(displayMode).catch((error) => {
          setRuntimeError(error instanceof Error ? error.message : String(error));
        });
      } catch (dragError) {
        setRuntimeError(dragError instanceof Error ? dragError.message : String(dragError));
      } finally {
        setDragging(false);
      }
    })();
  };

  const handlePlacementVisualMeasurement = useCallback((
    placementId: string,
    measurement: ButtonVisualMeasurement
  ) => {
    if (motionMeasurementsFrozenRef.current && placementId !== savedOwnerPlacement?.id) return;
    const { state, ...geometry } = measurement;
    setCurrentMeasurements((current) => measurementsEqual(current[placementId], geometry)
      ? current
      : { ...current, [placementId]: geometry });
    if (!buttonVisualStateNeedsWindowExpansion(state)) {
      setIdleMeasurements((current) => {
        const previous = current[placementId];
        if (previous && measurementsEqual(previous, geometry)) return current;
        if (
          previous &&
          Math.abs(previous.width - geometry.width) <= 0.05 &&
          Math.abs(previous.height - geometry.height) <= 0.05
        ) {
          return current;
        }
        return { ...current, [placementId]: geometry };
      });
    }
  }, [savedOwnerPlacement?.id]);

  const handlePlacementVisualStateChange = useCallback((
    placementId: string,
    state: ButtonVisualState
  ) => {
    setVisualStates((current) => visualStatesEqual(current[placementId], state)
      ? current
      : { ...current, [placementId]: state });
  }, []);

  const renderedEnvelope =
    collapsiblePopout &&
    renderedDisplayMode === "collapsed" &&
    appliedFanModeRef.current === "expanded" &&
    appliedEnvelope
      ? {
          ...appliedEnvelope,
          x: appliedEnvelope.x - (authoredFan ? savedOwnerPlacement?.x ?? 0 : 0),
          y: appliedEnvelope.y - (authoredFan ? savedOwnerPlacement?.y ?? 0 : 0)
        }
      : appliedEnvelope ?? windowEnvelope.current;
  const contentFrameRect = canvasMetrics.ready
    ? buttonDesktopBoundsToCanvasRect(appliedFrameBounds, canvasMetrics)
    : null;
  const monitorWorkArea = appliedCanvasRef.current?.monitorWorkArea;
  const physicalThemeGeometry = appliedFrameBounds && monitorWorkArea
    ? {
        visibleBounds: {
          Left: appliedFrameBounds.left,
          Top: appliedFrameBounds.top,
          Width: appliedFrameBounds.width,
          Height: appliedFrameBounds.height
        },
        envelope: renderedEnvelope,
        monitorWorkArea
      }
    : undefined;
  const programPopoutThemeSettings = document?.programPopoutThemes?.[
    activeContext.programName.normalize("NFC").trim().toLocaleLowerCase("en")
  ];
  const programPopoutThemeScreenRange = useProgramPopoutThemeScreenRange({
    enabled: Boolean(programPopoutThemeSettings?.screenTopToBottom || programPopoutThemeSettings?.textScreenTopToBottom ||
      programPopoutThemeSettings?.highlightScreenTopToBottom || programPopoutThemeSettings?.glowScreenTopToBottom),
    programName: activeContext.programName,
    placements: geometryPlacements,
    geometry: physicalThemeGeometry
  });
  const programPopoutThemeScreenGeometry = physicalThemeGeometry
    ? { ...physicalThemeGeometry, screenRange: programPopoutThemeScreenRange }
    : undefined;
  const resizeHandleFrame = resizeHandlesVisible && renderedEnvelope
    ? {
        left: (expandedResizeHandleEnvelope.x - renderedEnvelope.x) * surfaceScale,
        top: (expandedResizeHandleEnvelope.y - renderedEnvelope.y) * surfaceScale,
        width: expandedResizeHandleEnvelope.width * surfaceScale,
        height: expandedResizeHandleEnvelope.height * surfaceScale
      }
    : null;

  const closeControlEnvelope = resolveButtonWindowEnvelope({
    mode: "hitbox",
    surfaceBounds: geometrySurfaceBounds,
    placements: geometryPlacements,
    idleMeasurements,
    visualOverflowAllowance: 0,
    fixedRects: renderedDisplayMode === "expanded" && unit?.kind === "tool-set"
      ? unit.fields.filter((field) => !field.hidden) : []
  }).resting;
  const closeControlFrame = contentFrameRect && renderedEnvelope ? {
    left: contentFrameRect.left + (closeControlEnvelope.x - renderedEnvelope.x) * surfaceScale,
    top: contentFrameRect.top + (closeControlEnvelope.y - renderedEnvelope.y) * surfaceScale,
    width: closeControlEnvelope.width * surfaceScale,
    height: closeControlEnvelope.height * surfaceScale
  } : null;
  const closeControl = useButtonWindowCloseControl({
    enabled: geometryInitialized && !dragging && !resizing,
    spaceDown: spaceDragActive,
    defaultOffset: unit?.closeControlOffset,
    frame: closeControlFrame,
    onHoverChange: handleNativeHoverChange,
    onError: setRuntimeError
  });

  useNativeButtonHitboxes({
    rootRef,
    broadPhaseRef: contentFrameRef,
    broadPhasePadding: 16,
    enabled: geometryInitialized && !dragging && !resizing,
    onHoverChange: closeControl.onHoverChange,
    onButtonHoverChange: closeControl.onButtonHoverChange,
    onNativeSpaceChange: setNativeSpaceKeyActive
  });

  return (
    <main
      ref={rootRef}
      className={[
        "button-popout-window",
        spaceDragActive ? "button-popout-window--space-drag" : "",
        resizing ? "button-popout-window--resizing" : ""
      ]
        .filter(Boolean)
        .join(" ")}
      onPointerDownCapture={handlePointerDownCapture}
      aria-label={`${unit?.name ?? "Button popout"} — ${unit?.windowFitMode ?? "surface"} fit — ${activeContext.draftSessionId ? "live draft" : "saved state"}`}
    >
      {loading ? <div className="button-window-error">Loading Button popout...</div> : null}
      {error ? <div className="button-window-error">{error}</div> : null}
      {!loading && !error && !unit ? (
        <div className="button-window-error">Saved popout unit was not found.</div>
      ) : null}
      {runtimeError ? <div className="button-window-error">{runtimeError}</div> : null}
      {document && unit && contentFrameRect ? (
        <div
          ref={contentFrameRef}
          className="button-popout-window__content-frame"
          style={{
            left: contentFrameRect.left,
            top: contentFrameRect.top,
            width: contentFrameRect.width,
            height: contentFrameRect.height
          }}
        >
          {resizeHandleFrame
            ? (
                <div
                  className="button-popout-window__resize-frame"
                  style={resizeHandleFrame}
                  aria-hidden="true"
                >
                  {BUTTON_POPOUT_RESIZE_CORNERS.map(({ corner, modifier }) => (
                    <div
                      key={corner}
                      className={`button-popout-window__resize-handle button-popout-window__resize-handle--${modifier}`}
                      data-button-window-resize-handle={corner}
                      onPointerDown={startResizeDrag(corner)}
                    />
                  ))}
                </div>
              )
            : null}
          <ButtonPopoutRenderer
            key={`${unit.id}:${openRevision}`}
            document={document}
            programPopoutThemeScreenGeometry={programPopoutThemeScreenGeometry}
            unit={unit}
            displayMode={renderedDisplayMode}
            motionPhase={fanMotion.phase}
            motionSequence={fanMotion.sequence}
            onMotionStart={handleFanMotionStart}
            onMotionComplete={handleFanMotionComplete}
            surfaceScale={surfaceScale}
            surfaceEnvelope={renderedEnvelope}
            onOwnerActivate={handleOwnerActivate}
            onRequestInlineEditorFocus={requestInlineEditorFocus}
            onPlacementVisualMeasurement={handlePlacementVisualMeasurement}
            onPreparePlacementVisualStateChange={preparePlacementVisualStateChange}
            onPlacementVisualStateChange={handlePlacementVisualStateChange}
          />
        </div>
      ) : null}
      {closeControl.control}
    </main>
  );
}

export default ButtonPopoutWindowPage;
