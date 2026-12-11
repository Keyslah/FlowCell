import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { executeButtonRecord } from "../runtime/ButtonRuntimeAdapter";
import type { ButtonFanSetup, ButtonPopoutUnit, ButtonStateDocument } from "../types";
import type { FlowCellBounds } from "../../types";
import type { ButtonProgramGroupWindowContext, ButtonProgramGroupWindowEntry } from "../../lib/windowContext";
import { setButtonFanExpanded } from "../../lib/tauri";
import { useButtonWindowDocument } from "../windows/useButtonWindowDocument";
import { useGroupedDraftDocuments } from "./useGroupedDraftDocuments";
import { useFixedButtonCanvasMetrics } from "../windows/useFixedButtonCanvas";
import { useNativeButtonHitboxes } from "../windows/useNativeButtonHitboxes";
import { useProgramPopoutThemeScreenRange } from "../windows/useProgramPopoutThemeScreenRange";
import {
  mergeProgramPopoutThemeWindowRanges,
  programPopoutThemeProgramKey,
  programPopoutThemeWindowRange
} from "../windows/programPopoutThemeScreenRange";
import { listenNativeInputSnapshots } from "../../lib/nativeKeyState";
import { resolveToolSetOwnerActivationTarget } from "../runtime/toolSetOwnerHotkeyBridge";
import {
  applyCurrentButtonCanvasForContentBounds,
  buildButtonProgramGroupWindowLabel,
  listenForButtonWindowContextUpdates,
  openButtonPopoutWindow
} from "../windows/buttonWindows";
import ButtonPopoutRenderer from "../popout/ButtonPopoutRenderer";
import ButtonFanRenderer from "../fan/ButtonFanRenderer";
import { enabledButtonFanMotionStyles } from "../fan/buttonFanMotion";
import {
  advanceFanMotion,
  closeFan,
  completeFanMotion,
  hoverFan,
  initialFanState,
  restingFanMotion,
  toggleFanPin,
  type GroupedFanMotion,
  type GroupedFanState
} from "./groupedFanState";
import {
  groupedGeometryPhysicalBounds,
  resolveGroupedFanGeometry,
  resolveGroupedPopoutGeometry,
  type GroupedCanvasMetrics,
  type GroupedWindowGeometry
} from "./groupedWindowGeometry";
import "./buttonProgramGroupWindow.css";

export interface ButtonProgramGroupWindowPageProps {
  context: ButtonProgramGroupWindowContext;
}

interface GroupedEntryState {
  fan: GroupedFanState;
  motion: GroupedFanMotion;
  /** Expand order: the latest opened or pinned entry draws above the others. */
  raise: number;
}

type GroupedEntryView =
  | {
      kind: "button-popout";
      key: string;
      entry: ButtonProgramGroupWindowEntry;
      /** Canonical state, or the entry's own settings-backed draft. */
      document: ButtonStateDocument;
      unit: ButtonPopoutUnit;
      collapsible: boolean;
      animated: boolean;
      initial: GroupedFanState;
      state: GroupedEntryState;
      geometry: GroupedWindowGeometry;
      frames: FlowCellBounds[];
    }
  | {
      kind: "button-fan";
      key: string;
      entry: ButtonProgramGroupWindowEntry;
      document: ButtonStateDocument;
      setup: ButtonFanSetup;
      animated: boolean;
      initial: GroupedFanState;
      state: GroupedEntryState;
      geometry: GroupedWindowGeometry;
      frames: FlowCellBounds[];
    };

function groupedEntryKey(entry: ButtonProgramGroupWindowEntry): string | null {
  if (entry.kind === "button-popout") return entry.popoutUnitId ? `popout:${entry.popoutUnitId}` : null;
  return entry.fanSetupId ? `fan:${entry.fanSetupId}` : null;
}

function initialEntryState(initial: GroupedFanState): GroupedEntryState {
  return { fan: initial, motion: restingFanMotion(initial.expanded), raise: 0 };
}

function unionBounds(bounds: readonly FlowCellBounds[]): FlowCellBounds | null {
  if (bounds.length === 0) return null;
  const left = Math.floor(Math.min(...bounds.map((entry) => entry.Left)));
  const top = Math.floor(Math.min(...bounds.map((entry) => entry.Top)));
  const right = Math.ceil(Math.max(...bounds.map((entry) => entry.Left + entry.Width)));
  const bottom = Math.ceil(Math.max(...bounds.map((entry) => entry.Top + entry.Height)));
  return { Left: left, Top: top, Width: Math.max(1, right - left), Height: Math.max(1, bottom - top) };
}

function boundsInside(inner: FlowCellBounds, outer: FlowCellBounds, tolerance: number): boolean {
  return inner.Left >= outer.Left - tolerance &&
    inner.Top >= outer.Top - tolerance &&
    inner.Left + inner.Width <= outer.Left + outer.Width + tolerance &&
    inner.Top + inner.Height <= outer.Top + outer.Height + tolerance;
}

function describeGroupedEntry(
  entry: ButtonProgramGroupWindowEntry,
  document: ButtonStateDocument,
  metrics: GroupedCanvasMetrics,
  states: Record<string, GroupedEntryState>
): GroupedEntryView | null {
  const key = groupedEntryKey(entry);
  if (!key) return null;
  if (entry.kind === "button-popout" && entry.popoutUnitId) {
    const unit = document.popoutUnits[entry.popoutUnitId] as ButtonPopoutUnit | undefined;
    if (!unit) return null;
    const owner = unit.ownerPlacementId ? document.placements[unit.ownerPlacementId] : undefined;
    const authoredFan = unit.interactionMode === "fan" && owner?.surfaceId === unit.surfaceId &&
      owner.buttonId === unit.ownerButtonId;
    const collapsible = authoredFan || (unit.kind === "tool-set" && entry.displayMode === "collapsed");
    const initial = initialFanState(unit.pinnedDefault, entry.displayMode !== "collapsed");
    const state = states[key] ?? initialEntryState(initial);
    const resolve = (expanded: boolean) => resolveGroupedPopoutGeometry({
      entry, unit, document, metrics, expanded: collapsible ? expanded : entry.displayMode !== "collapsed", collapsible
    });
    const geometry = resolve(state.motion.rendered);
    if (!geometry) return null;
    const frames = (collapsible ? [resolve(false), resolve(true)] : [geometry])
      .filter((candidate): candidate is GroupedWindowGeometry => Boolean(candidate))
      .map((candidate) => groupedGeometryPhysicalBounds(candidate, metrics));
    return {
      kind: "button-popout", key, entry, document, unit, collapsible,
      animated: authoredFan && unit.fanAnimation?.spinEnabled === true,
      initial, state, geometry, frames
    };
  }
  if (entry.kind === "button-fan" && entry.fanSetupId) {
    const setup = document.fanSetups[entry.fanSetupId] as ButtonFanSetup | undefined;
    if (!setup) return null;
    const initial = initialFanState(setup.pinnedDefault);
    const state = states[key] ?? initialEntryState(initial);
    const resolve = (expanded: boolean) => resolveGroupedFanGeometry({ entry, setup, document, metrics, expanded });
    const geometry = resolve(state.motion.rendered);
    if (!geometry) return null;
    const frames = [resolve(false), resolve(true)]
      .filter((candidate): candidate is GroupedWindowGeometry => Boolean(candidate))
      .map((candidate) => groupedGeometryPhysicalBounds(candidate, metrics));
    return {
      kind: "button-fan", key, entry, document, setup,
      animated: enabledButtonFanMotionStyles(setup.animation).length > 0,
      initial, state, geometry, frames
    };
  }
  return null;
}

export default function ButtonProgramGroupWindowPage({ context }: ButtonProgramGroupWindowPageProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const metrics = useFixedButtonCanvasMetrics();
  const { document, loading, error } = useButtonWindowDocument();
  const requestInlineEditorFocus = useCallback(() => getCurrentWindow().setFocus(), []);
  const [activeContext, setActiveContext] = useState(context);
  // A Main settings-backed Pop draws its own draft document, as its own window would.
  const draftDocuments = useGroupedDraftDocuments(
    activeContext.entries.flatMap((entry) => entry.settingsBacked ? [entry.settingsBacked.draftSessionId] : []),
    document
  );
  const [entryStates, setEntryStates] = useState<Record<string, GroupedEntryState>>({});
  const entryStatesRef = useRef(entryStates);
  entryStatesRef.current = entryStates;
  const [monitorWorkArea, setMonitorWorkArea] = useState<FlowCellBounds | null>(null);
  // Entries draw once the canvas holds them and their monitor is known, so nothing shows
  // clipped or without its program theme for a frame.
  const [canvasReady, setCanvasReady] = useState(false);
  const [canvasCheckToken, setCanvasCheckToken] = useState(0);
  const closeTimers = useRef(new Map<string, number>());
  const deferredCloses = useRef(new Map<string, { initial: GroupedFanState; animated: boolean; sequence: number }>());
  const suppressReopen = useRef(new Set<string>());
  const entryElements = useRef(new Map<string, HTMLElement>());
  const hoveredEntry = useRef<string | null>(null);
  const raiseCounter = useRef(0);
  const canvasApplied = useRef(false);
  // The motion hook restarts its animation whenever this callback changes identity.
  const motionCompleteHandlers = useRef(new Map<string, (phase: "opening" | "closing", sequence: number) => void>());

  const cancelClose = (key: string) => {
    const timer = closeTimers.current.get(key);
    if (timer !== undefined) window.clearTimeout(timer);
    closeTimers.current.delete(key);
    deferredCloses.current.delete(key);
  };
  const updateFan = (
    key: string,
    initial: GroupedFanState,
    animated: boolean,
    update: (state: GroupedFanState) => GroupedFanState
  ) => {
    setEntryStates((current) => {
      const previous = current[key] ?? initialEntryState(initial);
      const fan = update(previous.fan);
      const raise = fan.expanded && (!previous.fan.expanded || fan.pinned !== previous.fan.pinned)
        ? ++raiseCounter.current
        : previous.raise;
      return { ...current, [key]: { fan, motion: advanceFanMotion(previous.motion, fan.expanded, animated), raise } };
    });
  };
  const finishMotion = (key: string, phase: "opening" | "closing", sequence: number) => {
    setEntryStates((current) => {
      const previous = current[key];
      if (!previous) return current;
      const motion = completeFanMotion(previous.motion, phase, sequence);
      return motion === previous.motion ? current : { ...current, [key]: { ...previous, motion } };
    });
    const pending = deferredCloses.current.get(key);
    if (phase === "opening" && pending?.sequence === sequence) {
      deferredCloses.current.delete(key);
      if (hoveredEntry.current !== key) leaveFan(key, pending.initial, pending.animated);
    }
  };
  const motionCompleteHandler = (key: string) => {
    let handler = motionCompleteHandlers.current.get(key);
    if (!handler) {
      handler = (phase, sequence) => finishMotion(key, phase, sequence);
      motionCompleteHandlers.current.set(key, handler);
    }
    return handler;
  };
  const leaveFan = (key: string, initial: GroupedFanState, animated: boolean) => {
    cancelClose(key);
    closeTimers.current.set(key, window.setTimeout(() => {
      closeTimers.current.delete(key);
      if (hoveredEntry.current === key) return;
      const motion = entryStatesRef.current[key]?.motion;
      if (motion?.phase === "opening") {
        deferredCloses.current.set(key, { initial, animated, sequence: motion.sequence });
        return;
      }
      updateFan(key, initial, animated, (state) => hoverFan(state, false));
    }, 140));
  };

  useEffect(() => () => {
    closeTimers.current.forEach((timer) => window.clearTimeout(timer));
    closeTimers.current.clear();
    deferredCloses.current.clear();
  }, []);

  // Hotkeys, owner Buttons and layout loads show or hide entries without reopening the window.
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    const windowLabel = buildButtonProgramGroupWindowLabel(context.programName, context.monitorKey);
    void listenForButtonWindowContextUpdates(windowLabel, (next) => {
      if (next.kind !== "button-program-group") return;
      setActiveContext(next);
      // A hidden entry starts fresh when shown again, like a reopened window.
      const hiddenKeys = next.entries.filter((entry) => entry.hidden).map(groupedEntryKey)
        .filter((key): key is string => Boolean(key));
      hiddenKeys.forEach(cancelClose);
      setEntryStates((current) => {
        if (!hiddenKeys.some((key) => key in current)) return current;
        const remaining = { ...current };
        hiddenKeys.forEach((key) => delete remaining[key]);
        return remaining;
      });
    }).then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, []);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    void listenNativeInputSnapshots((snapshot) => {
      const x = (snapshot.x - metrics.left) / Math.max(metrics.scaleFactor, 0.01);
      const y = (snapshot.y - metrics.top) / Math.max(metrics.scaleFactor, 0.01);
      for (const key of suppressReopen.current) {
        const rect = entryElements.current.get(key)?.getBoundingClientRect();
        if (!rect || x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) {
          suppressReopen.current.delete(key);
        }
      }
    }).then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [metrics.left, metrics.top, metrics.scaleFactor]);

  const entries = useMemo(
    () => activeContext.entries.filter((entry) => !entry.hidden),
    [activeContext.entries]
  );
  const views = document && metrics.ready
    ? entries.map((entry) => {
        const entryDocument = entry.settingsBacked ? draftDocuments[entry.settingsBacked.draftSessionId] : document;
        return entryDocument ? describeGroupedEntry(entry, entryDocument, metrics, entryStates) : null;
      }).filter((view): view is GroupedEntryView => Boolean(view))
    : [];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeTimers.current.forEach((timer) => window.clearTimeout(timer));
      closeTimers.current.clear();
      deferredCloses.current.clear();
      for (const view of views) {
        if (view.kind === "button-fan" || view.collapsible) updateFan(view.key, view.initial, view.animated, closeFan);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [views.map((view) => `${view.key}:${view.animated}:${view.kind === "button-fan" || view.collapsible}`).join("|")]);

  // One canvas holds every entry in both its resting and open frame, on the group's own
  // monitor (the first saved entry's), so an open Fan is never clipped at the work area.
  const anchorBounds = activeContext.entries[0]?.bounds;
  const neededCanvas = unionBounds(views.flatMap((view) => view.frames));
  const neededCanvasSignature = neededCanvas ? JSON.stringify(neededCanvas) : "";
  useEffect(() => {
    const onResize = () => setCanvasCheckToken((token) => token + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    if (!neededCanvas || !metrics.ready) return;
    const currentCanvas = {
      Left: metrics.left,
      Top: metrics.top,
      Width: window.innerWidth * metrics.scaleFactor,
      Height: window.innerHeight * metrics.scaleFactor
    };
    if (canvasApplied.current && boundsInside(neededCanvas, currentCanvas, 2)) return;
    let cancelled = false;
    void applyCurrentButtonCanvasForContentBounds(neededCanvas, anchorBounds).then((applied) => {
      canvasApplied.current = true;
      if (!cancelled) {
        setMonitorWorkArea(applied.monitorWorkArea);
        setCanvasReady(true);
      }
    }).catch((canvasError) => {
      console.error("Grouped Button window could not size its canvas.", canvasError);
      if (!cancelled) setCanvasReady(true);
    });
    return () => { cancelled = true; };
  }, [neededCanvasSignature, metrics.ready, metrics.left, metrics.top, metrics.scaleFactor, canvasCheckToken]);

  // Program theme gradients span every Pop-out and Fan of the program on this monitor,
  // exactly as they do across individual windows.
  const programKey = programPopoutThemeProgramKey(activeContext.programName);
  const themeSettings = document?.programPopoutThemes?.[programKey];
  const physicalThemeGeometry = (view: GroupedEntryView) => monitorWorkArea ? {
    visibleBounds: groupedGeometryPhysicalBounds(view.geometry, metrics),
    envelope: view.geometry.surfaceEnvelope,
    monitorWorkArea
  } : undefined;
  const ownThemeRange = mergeProgramPopoutThemeWindowRanges(views.map((view) =>
    programPopoutThemeWindowRange(programKey, view.geometry.themePlacements, physicalThemeGeometry(view))));
  const themeScreenRange = useProgramPopoutThemeScreenRange({
    enabled: Boolean(themeSettings?.screenTopToBottom || themeSettings?.textScreenTopToBottom ||
      themeSettings?.highlightScreenTopToBottom || themeSettings?.glowScreenTopToBottom),
    programName: activeContext.programName,
    placements: [],
    geometry: undefined,
    ownRange: ownThemeRange
  });

  // Opening a grouped Fan raises its window over the program's other Button windows,
  // like an individual Fan; it lowers again once every grouped Fan has closed.
  const fanViews = views.filter((view) => view.kind === "button-fan");
  const anyFanOpen = fanViews.some((view) => view.state.fan.expanded);
  const anyFanClosing = fanViews.some((view) => !view.state.fan.expanded && view.state.motion.rendered);
  const fanRaiseSignature = fanViews
    .map((view) => `${view.key}:${view.state.fan.expanded}:${view.state.fan.pinned}:${view.state.raise}`).join("|");
  useEffect(() => {
    if (!canvasReady || (!anyFanOpen && anyFanClosing)) return;
    void setButtonFanExpanded(anyFanOpen).catch(() => {});
  }, [fanRaiseSignature, anyFanClosing, canvasReady]);

  useNativeButtonHitboxes({
    rootRef,
    onButtonHoverChange: (target) => {
      const entry = target
        ? [...entryElements.current].find(([, element]) => element.contains(target))?.[0] ?? null
        : null;
      hoveredEntry.current = entry;
      if (entry) cancelClose(entry);
    }
  });

  if (loading || !metrics.ready) return <main ref={rootRef} className="button-program-group-window" />;
  if (error || !document) {
    return <main ref={rootRef} className="button-program-group-window button-window-error">{error ?? "Button state is unavailable."}</main>;
  }

  const activate = async (button: Parameters<typeof executeButtonRecord>[0]): Promise<void> => {
    await executeButtonRecord(button, "click").catch((activationError) => {
      console.error("Grouped Button activation failed.", activationError);
    });
  };
  const themeGeometry = (view: GroupedEntryView) => {
    const geometry = physicalThemeGeometry(view);
    return geometry ? { ...geometry, screenRange: themeScreenRange } : undefined;
  };
  const sectionProps = (view: GroupedEntryView) => ({
    ref: (node: HTMLElement | null) => {
      if (node) entryElements.current.set(view.key, node);
      else entryElements.current.delete(view.key);
    },
    className: "button-program-group-window__entry",
    style: view.state.motion.rendered && view.state.raise > 0
      ? { ...view.geometry.style, zIndex: 1 + view.state.raise }
      : view.geometry.style
  });

  return (
    <main ref={rootRef} className="button-program-group-window" data-program={activeContext.programName}>
      {(canvasReady ? views : []).map((view) => {
        const { key, initial, animated, state } = view;
        if (view.kind === "button-popout") {
          const { unit, collapsible } = view;
          return (
            <section key={key} {...sectionProps(view)}>
              <ButtonPopoutRenderer
                document={view.document}
                unit={unit}
                programPopoutThemeScreenGeometry={themeGeometry(view)}
                displayMode={collapsible ? (state.motion.rendered ? "expanded" : "collapsed") : (view.entry.displayMode ?? "expanded")}
                surfaceScale={view.geometry.surfaceScale}
                surfaceEnvelope={view.geometry.surfaceEnvelope}
                motionPhase={state.motion.phase}
                motionSequence={state.motion.sequence}
                onMotionComplete={motionCompleteHandler(key)}
                onOwnerActivate={(button) => {
                  if (collapsible && button.id === unit.ownerButtonId) {
                    cancelClose(key);
                    if (state.fan.pinned) suppressReopen.current.add(key);
                    updateFan(key, initial, animated, toggleFanPin);
                  } else if (button.role === "tool-set-owner" && button.id !== unit.ownerButtonId) {
                    try {
                      const target = resolveToolSetOwnerActivationTarget(view.document, button.id);
                      void openButtonPopoutWindow({ ...target, displayMode: "expanded" }).catch((openError) => console.error("Grouped Pop-out could not open its tool set.", openError));
                    } catch (resolveError) { console.error("Grouped Pop-out could not resolve its tool set.", resolveError); }
                  } else void activate(button);
                }}
                onHoverStart={() => { cancelClose(key); if (collapsible && unit.openRule === "hover" && !suppressReopen.current.has(key)) updateFan(key, initial, animated, (current) => hoverFan(current, true)); }}
                onHoverEnd={() => { if (collapsible && unit.closeRule === "hover-out") leaveFan(key, initial, animated); }}
                onHoverCancel={() => { if (collapsible && unit.closeRule === "hover-out") leaveFan(key, initial, animated); }}
                onRequestInlineEditorFocus={requestInlineEditorFocus}
              />
            </section>
          );
        }
        const { setup } = view;
        return (
          <section key={key} {...sectionProps(view)}>
            <ButtonFanRenderer
              document={view.document}
              setup={setup}
              programPopoutThemeScreenGeometry={themeGeometry(view)}
              expanded={state.motion.rendered}
              motionPhase={state.motion.phase}
              motionSequence={state.motion.sequence}
              motionStyles={enabledButtonFanMotionStyles(setup.animation)}
              onMotionComplete={motionCompleteHandler(key)}
              surfaceEnvelope={view.geometry.surfaceEnvelope}
              onOwnerActivate={() => { cancelClose(key); if (state.fan.pinned) suppressReopen.current.add(key); updateFan(key, initial, animated, toggleFanPin); }}
              onHoverStart={() => { cancelClose(key); if (setup.openRule === "hover" && !suppressReopen.current.has(key)) updateFan(key, initial, animated, (current) => hoverFan(current, true)); }}
              onHoverEnd={() => { if (setup.closeRule === "hover-out") leaveFan(key, initial, animated); }}
              onHoverCancel={() => { if (setup.closeRule === "hover-out") leaveFan(key, initial, animated); }}
            />
          </section>
        );
      })}
    </main>
  );
}
