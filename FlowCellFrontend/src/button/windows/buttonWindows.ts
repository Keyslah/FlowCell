import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  availableMonitors,
  currentMonitor,
  cursorPosition,
  getCurrentWindow,
  LogicalPosition,
  LogicalSize,
  monitorFromPoint,
  PhysicalPosition,
  PhysicalSize,
  primaryMonitor,
  Window as TauriWindow
} from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { webviewBrowserOptions } from "../../lib/webviewBrowserOptions";
import type { FlowCellBounds } from "../../types";
import {
  readProgramGroupWindow,
  readProgramGroupWindows,
  registerLayoutWindow,
  registerProgramGroupWindow,
  unregisterLayoutWindow,
  unregisterProgramGroupWindow,
  writeRegisteredLayoutWindowSnapshotBounds,
  type RegisteredProgramGroupWindow
} from "../../lib/layoutSnapshots";
import {
  registerScopedWindowTopmost,
  refreshScopedWindowTopmost,
  setHostWindowTopmost,
  unregisterScopedWindowTopmost
} from "../../lib/tauri";
import { makeSafeTauriUnlisten } from "../../lib/safeTauriUnlisten.js";
import {
  buildWindowContextUrl,
  BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
  type ButtonEditorWindowContext,
  type ButtonFanWindowContext,
  type ButtonPopoutWindowContext,
  type ButtonProgramGroupWindowContext,
  type ButtonProgramGroupWindowEntry
} from "../../lib/windowContext";
import {
  confineButtonWindowBoundsToWorkArea,
  isUsableButtonWindowBounds,
  rehomeOffscreenButtonContentBounds,
  resolveButtonWebviewPixelRatio,
  resolveFixedButtonCanvasBounds,
  resolveTargetButtonWebviewPixelRatio
} from "./buttonWindowGeometry";
import { afterPendingWindowOpens } from "./pendingWindowOpen";
import {
  ManagedWindowGenerationRegistry,
  type ManagedWindowGeneration,
  waitForManagedWindowToDisappear
} from "./managedWindowLifecycle";

export const BUTTON_EDITOR_WINDOW_LABEL = "flowcell-button-editor";
export const BUTTON_WINDOW_CONTEXT_UPDATE_EVENT = "flowcell:button-window-context";

const DEFAULT_EDITOR_WIDTH = 2093;
const DEFAULT_EDITOR_HEIGHT = 1322;
const DEFAULT_POPOUT_WIDTH = 560;
const DEFAULT_POPOUT_HEIGHT = 360;
const DEFAULT_FAN_WIDTH = 132;
const DEFAULT_FAN_HEIGHT = 56;

export type ManagedButtonWindowContext =
  | ButtonEditorWindowContext
  | ButtonPopoutWindowContext
  | ButtonFanWindowContext
  | ButtonProgramGroupWindowContext;

type ButtonWindowContextUpdate = {
  windowLabel: string;
  context: ManagedButtonWindowContext;
};

type WindowPlacement = {
  width: number;
  height: number;
  x?: number;
  y?: number;
  unit: "logical" | "physical";
};

export interface AppliedButtonCanvas {
  bounds: FlowCellBounds;
  scaleFactor: number;
  monitorWorkArea: FlowCellBounds | null;
}

const pendingButtonWindowOpens = new Map<string, Promise<void>>();
const pendingButtonWindowCloses = new Map<string, Promise<void>>();
const pendingButtonWindowCleanups = new Map<string, Promise<void>>();
const pendingButtonWindowToggles = new Map<string, Promise<void>>();
const managedButtonWindowGenerations = new ManagedWindowGenerationRegistry();
const MANAGED_BUTTON_WINDOW_CLOSE_TIMEOUT_MS = 5_000;
const MANAGED_BUTTON_WINDOW_CLOSE_POLL_MS = 25;

function isUsableBounds(bounds: FlowCellBounds | null | undefined): bounds is FlowCellBounds {
  return isUsableButtonWindowBounds(bounds);
}

async function readWindowBounds(target: TauriWindow): Promise<FlowCellBounds | null> {
  const [position, size] = await Promise.all([
    target.outerPosition().catch(() => null),
    target.innerSize().catch(() => null)
  ]);
  if (!position || !size) return null;
  return {
    Left: position.x,
    Top: position.y,
    Width: size.width,
    Height: size.height
  };
}

function hashStableId(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function stableWindowToken(stableId: string): string {
  const normalized = stableId.trim();
  if (!normalized) {
    throw new Error("A stable Button ID is required to own a managed window.");
  }

  const readable = normalized
    .replace(/[^a-zA-Z0-9\-/:_]/g, "_")
    .slice(0, 72) || "button";
  return `${readable}-${hashStableId(normalized)}`;
}

export function buildButtonPopoutWindowLabel(args: {
  popoutUnitId: string;
  ownerButtonId?: string;
}): string {
  return `button-popout-${stableWindowToken(args.ownerButtonId ?? args.popoutUnitId)}`;
}

export function buildButtonFanWindowLabel(panelOwnerButtonId: string): string {
  return `button-fan-${stableWindowToken(panelOwnerButtonId)}`;
}

export function buildButtonProgramGroupWindowLabel(programName: string, monitorKey: string): string {
  return `button-program-group-${stableWindowToken(`${programName}\u0000${monitorKey}`)}`;
}

export function isButtonProgramGroupWindowLabel(label: string): boolean {
  return label.startsWith("button-program-group-");
}

function placementPosition(
  placement: WindowPlacement
): LogicalPosition | PhysicalPosition {
  const x = placement.x ?? 0;
  const y = placement.y ?? 0;
  return placement.unit === "physical"
    ? new PhysicalPosition(Math.round(x), Math.round(y))
    : new LogicalPosition(x, y);
}

function placementSize(placement: WindowPlacement): LogicalSize | PhysicalSize {
  return placement.unit === "physical"
    ? new PhysicalSize(
        Math.max(1, Math.round(placement.width)),
        Math.max(1, Math.round(placement.height))
      )
    : new LogicalSize(placement.width, placement.height);
}

// Windows may rescale a window while it crosses to a monitor with another DPI.
// Put it on its final monitor first, then apply the authoritative size.
async function applyWindowPlacement(
  target: TauriWindow,
  placement: WindowPlacement
): Promise<void> {
  if (typeof placement.x === "number" && typeof placement.y === "number") {
    await target.setPosition(placementPosition(placement));
  }
  await target.setSize(placementSize(placement));
}

async function resolveDefaultPlacement(
  width: number,
  height: number
): Promise<WindowPlacement> {
  const currentWindow = getCurrentWindow();
  const scaleFactor = await currentWindow.scaleFactor().catch(() => 1);
  const [position, size, monitor] = await Promise.all([
    currentWindow.outerPosition().catch(() => null),
    currentWindow.innerSize().catch(() => null),
    currentMonitor().catch(() => null)
  ]);

  if (monitor) {
    const normalizedScale = Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0
      ? monitor.scaleFactor
      : Number.isFinite(scaleFactor) && scaleFactor > 0
        ? scaleFactor
        : 1;
    const workArea = {
      Left: monitor.workArea.position.x,
      Top: monitor.workArea.position.y,
      Width: monitor.workArea.size.width,
      Height: monitor.workArea.size.height
    };
    const requestedWidth = width * normalizedScale;
    const requestedHeight = height * normalizedScale;
    const confined = confineButtonWindowBoundsToWorkArea(
      {
        Left: workArea.Left + (workArea.Width - requestedWidth) / 2,
        Top: workArea.Top + (workArea.Height - requestedHeight) / 2,
        Width: requestedWidth,
        Height: requestedHeight
      },
      workArea
    );
    return {
      width: confined.Width,
      height: confined.Height,
      x: confined.Left,
      y: confined.Top,
      unit: "physical"
    };
  }

  if (!position || !size) {
    return { width, height, unit: "logical" };
  }

  const left = position.x / scaleFactor;
  const top = position.y / scaleFactor;
  const hostWidth = size.width / scaleFactor;
  const hostHeight = size.height / scaleFactor;
  return {
    width,
    height,
    x: left + Math.max((hostWidth - width) / 2, 24),
    y: top + Math.max((hostHeight - height) / 2, 24),
    unit: "logical"
  };
}

async function resolveCursorMonitorCenteredBounds(
  width: number,
  height: number
): Promise<FlowCellBounds | null> {
  const cursor = await cursorPosition().catch(() => null);
  const monitor = (cursor ? await monitorFromPoint(cursor.x, cursor.y).catch(() => null) : null) ??
    await primaryMonitor().catch(() => null);
  if (!monitor) return null;
  const scale = Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0 ? monitor.scaleFactor : 1;
  const physicalWidth = Math.max(1, Math.round(width * scale));
  const physicalHeight = Math.max(1, Math.round(height * scale));
  const area = monitor.workArea;
  return {
    Left: area.position.x + Math.max((area.size.width - physicalWidth) / 2, 0),
    Top: area.position.y + Math.max((area.size.height - physicalHeight) / 2, 0),
    Width: physicalWidth,
    Height: physicalHeight
  };
}

async function resolveDefaultContentBounds(
  width: number,
  height: number
): Promise<FlowCellBounds> {
  const currentWindow = getCurrentWindow();
  const scaleFactor = await currentWindow.scaleFactor().catch(() => 1);
  const [position, size, minimized] = await Promise.all([
    currentWindow.outerPosition().catch(() => null),
    currentWindow.innerSize().catch(() => null),
    currentWindow.isMinimized().catch(() => false)
  ]);
  const normalizedScale = Number.isFinite(scaleFactor) && scaleFactor > 0
    ? scaleFactor
    : 1;
  const physicalWidth = Math.max(1, Math.round(width * normalizedScale));
  const physicalHeight = Math.max(1, Math.round(height * normalizedScale));

  // A minimized opener (e.g. Main while a tool-set hotkey fires) reports its
  // off-screen parking position; center on the monitor under the cursor instead.
  if (minimized || (position && (position.x <= -30000 || position.y <= -30000))) {
    const centered = await resolveCursorMonitorCenteredBounds(width, height);
    if (centered) return centered;
  }

  if (!position || !size) {
    return {
      Left: 0,
      Top: 0,
      Width: physicalWidth,
      Height: physicalHeight
    };
  }

  return {
    Left: position.x + Math.max((size.width - physicalWidth) / 2, 24 * normalizedScale),
    Top: position.y + Math.max((size.height - physicalHeight) / 2, 24 * normalizedScale),
    Width: physicalWidth,
    Height: physicalHeight
  };
}

async function resolveButtonContentBounds(
  width: number,
  height: number,
  bounds?: FlowCellBounds | null,
  rehomeOffscreen = false
): Promise<FlowCellBounds> {
  if (!isUsableBounds(bounds)) return resolveDefaultContentBounds(width, height);
  if (!rehomeOffscreen) return { ...bounds };

  const [monitors, openerMonitor] = await Promise.all([
    availableMonitors().catch(() => []),
    currentMonitor().catch(() => null)
  ]);
  const workAreaBounds = monitors.map((monitor) => ({
    Left: monitor.workArea.position.x,
    Top: monitor.workArea.position.y,
    Width: monitor.workArea.size.width,
    Height: monitor.workArea.size.height
  }));
  const openerWorkArea = openerMonitor
    ? {
        Left: openerMonitor.workArea.position.x,
        Top: openerMonitor.workArea.position.y,
        Width: openerMonitor.workArea.size.width,
        Height: openerMonitor.workArea.size.height
      }
    : null;
  return rehomeOffscreenButtonContentBounds(bounds, workAreaBounds, openerWorkArea);
}

async function resolveButtonCanvasPlacement(
  contentBounds: FlowCellBounds,
  monitorAnchorBounds: FlowCellBounds = contentBounds
): Promise<{ placement: WindowPlacement; scaleFactor: number; monitorWorkArea: FlowCellBounds | null }> {
  const centerX = monitorAnchorBounds.Left + monitorAnchorBounds.Width / 2;
  const centerY = monitorAnchorBounds.Top + monitorAnchorBounds.Height / 2;
  const [monitor, currentNativeScaleFactor] = await Promise.all([
    monitorFromPoint(centerX, centerY)
      .catch(() => null)
      .then((resolved) => resolved ?? currentMonitor().catch(() => null)),
    getCurrentWindow().scaleFactor().catch(() => 1)
  ]);

  if (!monitor) {
    return {
      placement: {
        width: contentBounds.Width,
        height: contentBounds.Height,
        x: contentBounds.Left,
        y: contentBounds.Top,
        unit: "physical"
      },
      scaleFactor: resolveButtonWebviewPixelRatio(
        currentNativeScaleFactor,
        window.devicePixelRatio
      ),
      monitorWorkArea: null
    };
  }

  const monitorWorkArea = {
    Left: monitor.workArea.position.x,
    Top: monitor.workArea.position.y,
    Width: monitor.workArea.size.width,
    Height: monitor.workArea.size.height
  };
  const canvasBounds = resolveFixedButtonCanvasBounds(contentBounds, monitorWorkArea);
  return {
    placement: {
      width: canvasBounds.Width,
      height: canvasBounds.Height,
      x: canvasBounds.Left,
      y: canvasBounds.Top,
      unit: "physical"
    },
    scaleFactor: resolveTargetButtonWebviewPixelRatio(
      currentNativeScaleFactor,
      window.devicePixelRatio,
      monitor.scaleFactor
    ),
    monitorWorkArea
  };
}

async function resolvePlacement(
  width: number,
  height: number,
  bounds?: FlowCellBounds | null
): Promise<WindowPlacement> {
  if (isUsableBounds(bounds)) {
    const centerX = bounds.Left + bounds.Width / 2;
    const centerY = bounds.Top + bounds.Height / 2;
    const monitor = await monitorFromPoint(centerX, centerY)
      .catch(() => null)
      .then((resolved) => resolved ?? currentMonitor().catch(() => null));
    const confined = monitor
      ? confineButtonWindowBoundsToWorkArea(bounds, {
          Left: monitor.workArea.position.x,
          Top: monitor.workArea.position.y,
          Width: monitor.workArea.size.width,
          Height: monitor.workArea.size.height
        })
      : bounds;
    return {
      width: confined.Width,
      height: confined.Height,
      x: confined.Left,
      y: confined.Top,
      unit: "physical"
    };
  }
  return resolveDefaultPlacement(width, height);
}

async function waitForWindowCreated(target: WebviewWindow): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    void target.once("tauri://created", () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    void target.once("tauri://error", (event) => {
      if (!settled) {
        settled = true;
        reject(event.payload);
      }
    });
  });
}

async function applyButtonWindowChrome(
  target: TauriWindow,
  transparent: boolean,
  initializeCursorIgnore = transparent
): Promise<void> {
  await target.setDecorations(false);
  await target.setShadow(false);
  await target.setResizable(!transparent);
  await target.setMinSize(null);
  await target.setMaxSize(null);
  await target.setAlwaysOnTop(false);

  if (transparent && initializeCursorIgnore) {
    await target.setIgnoreCursorEvents(true);
  }
}

async function showWindow(target: TauriWindow, focus: boolean): Promise<void> {
  if (await target.isMinimized().catch(() => false)) {
    await target.unminimize();
  }
  await target.show();
  if (focus) {
    await target.setFocus();
  }
}

async function applyProgramScopedTopmost(
  windowLabel: string,
  programName: string
): Promise<void> {
  await registerScopedWindowTopmost(
    windowLabel,
    programName,
    true
  );
  await refreshScopedWindowTopmost(windowLabel).catch(async () => {
    await setHostWindowTopmost(windowLabel, false).catch(() => {});
  });
}

async function emitContextUpdate(
  windowLabel: string,
  context: ManagedButtonWindowContext
): Promise<void> {
  await emit(BUTTON_WINDOW_CONTEXT_UPDATE_EVENT, {
    windowLabel,
    context
  } satisfies ButtonWindowContextUpdate);
}

/** The individual window label a grouped entry stands in for. */
export function programGroupEntryWindowLabel(entry: ButtonProgramGroupWindowEntry): string | null {
  if (entry.kind === "button-fan") {
    return entry.panelOwnerButtonId ? buildButtonFanWindowLabel(entry.panelOwnerButtonId) : null;
  }
  return entry.popoutUnitId
    ? buildButtonPopoutWindowLabel({ popoutUnitId: entry.popoutUnitId, ownerButtonId: entry.ownerButtonId })
    : null;
}

type ProgramGroupEntryFilter = (entry: ButtonProgramGroupWindowEntry) => boolean;

/** Canonical opens match canonical entries; a Main settings-backed Pop matches by its draft session. */
function programGroupEntryForSession(draftSessionId: string | undefined): ProgramGroupEntryFilter {
  return (entry) => entry.settingsBacked?.draftSessionId === draftSessionId;
}

async function findOpenProgramGroupForWindowLabel(
  windowLabel: string,
  accepts: ProgramGroupEntryFilter = () => true
): Promise<RegisteredProgramGroupWindow | null> {
  for (const group of readProgramGroupWindows()) {
    if (!group.entries.some((entry) => programGroupEntryWindowLabel(entry) === windowLabel && accepts(entry))) continue;
    const pendingOpen = pendingButtonWindowOpens.get(group.windowLabel);
    if (pendingOpen) await pendingOpen.catch(() => {});
    if (await WebviewWindow.getByLabel(group.windowLabel).catch(() => null)) return group;
  }
  return null;
}

/**
 * A grouped Pop-out or Fan has no window of its own. Its hotkey, owner Button and the
 * Main page show or hide it inside the open program window, so it keeps its place and
 * never gains a duplicate individual window.
 */
async function updateProgramGroupEntryVisibility(
  windowLabel: string,
  hide: (entry: ButtonProgramGroupWindowEntry) => boolean,
  reveal: boolean,
  accepts: ProgramGroupEntryFilter = () => true
): Promise<boolean> {
  const openGroup = await findOpenProgramGroupForWindowLabel(windowLabel, accepts);
  if (!openGroup) return false;
  const group = readProgramGroupWindow(openGroup.windowLabel) ?? openGroup;
  let shown = false;
  const entries = group.entries.map((entry) => {
    if (programGroupEntryWindowLabel(entry) !== windowLabel || !accepts(entry)) return entry;
    const hidden = hide(entry);
    if (!hidden) shown = true;
    const { hidden: _previous, ...visibleEntry } = entry;
    return hidden ? { ...visibleEntry, hidden: true } : visibleEntry;
  });
  registerProgramGroupWindow({ ...group, entries });
  await emitContextUpdate(group.windowLabel, {
    kind: "button-program-group",
    schemaVersion: BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
    programName: group.programName,
    monitorKey: group.monitorKey,
    entries
  });
  if (pendingButtonWindowOpens.has(windowLabel) || await WebviewWindow.getByLabel(windowLabel).catch(() => null)) {
    await closeManagedButtonWindow(windowLabel);
  }
  if (shown && reveal) {
    await refreshScopedWindowTopmost(group.windowLabel, true, true).catch(() => {});
  }
  return true;
}

function routeButtonWindowOpenToProgramGroup(
  windowLabel: string,
  draftSessionId: string | undefined,
  reveal: boolean | undefined
): Promise<boolean> {
  // Editor and quick-Fan draft previews keep their own window; only the grouped entry's
  // own session (a Main settings-backed Pop) draws in the group.
  return updateProgramGroupEntryVisibility(
    windowLabel, () => false, reveal !== false, programGroupEntryForSession(draftSessionId)
  );
}

/** Hides a grouped entry that is on screen; false when it is not drawn in an open group. */
export async function hideShownProgramGroupEntry(windowLabel: string, draftSessionId?: string): Promise<boolean> {
  const accepts = programGroupEntryForSession(draftSessionId);
  const group = await findOpenProgramGroupForWindowLabel(windowLabel, accepts);
  const shown = group?.entries.some((entry) =>
    programGroupEntryWindowLabel(entry) === windowLabel && accepts(entry) && !entry.hidden);
  return shown ? updateProgramGroupEntryVisibility(windowLabel, () => true, false, accepts) : false;
}

/** The open program window that draws this Pop or Fan (for this draft session), if it is grouped. */
export async function findProgramGroupWindowLabelFor(windowLabel: string, draftSessionId?: string): Promise<string | null> {
  return (await findOpenProgramGroupForWindowLabel(windowLabel, programGroupEntryForSession(draftSessionId)))
    ?.windowLabel ?? null;
}

function cleanupManagedButtonWindowState(
  windowLabel: string,
  generation: ManagedWindowGeneration
): Promise<void> {
  const pendingCleanup = pendingButtonWindowCleanups.get(windowLabel);
  if (pendingCleanup) return pendingCleanup;

  const cleanupPromise = (async () => {
    if (managedButtonWindowGenerations.current(windowLabel) !== generation) return;
    unregisterLayoutWindow(windowLabel);
    if (isButtonProgramGroupWindowLabel(windowLabel)) unregisterProgramGroupWindow(windowLabel);
    await Promise.all([
      unregisterScopedWindowTopmost(windowLabel).catch(() => {}),
      setHostWindowTopmost(windowLabel, false).catch(() => {})
    ]);
    managedButtonWindowGenerations.clearIfCurrent(windowLabel, generation);
  })().finally(() => {
    if (pendingButtonWindowCleanups.get(windowLabel) === cleanupPromise) {
      pendingButtonWindowCleanups.delete(windowLabel);
    }
  });

  pendingButtonWindowCleanups.set(windowLabel, cleanupPromise);
  return cleanupPromise;
}

async function bindDestroyedCleanup(
  target: WebviewWindow,
  windowLabel: string
): Promise<void> {
  const generation = managedButtonWindowGenerations.begin(windowLabel);
  let safeUnlisten: UnlistenFn | null = null;
  let destroyedBeforeUnlistenReady = false;
  try {
    const unlisten = await target.listen("tauri://destroyed", () => {
      if (safeUnlisten) safeUnlisten();
      else destroyedBeforeUnlistenReady = true;
      void waitForManagedWindowToDisappear({
        windowLabel,
        lookup: () => WebviewWindow.getByLabel(windowLabel),
        timeoutMs: MANAGED_BUTTON_WINDOW_CLOSE_TIMEOUT_MS,
        pollMs: MANAGED_BUTTON_WINDOW_CLOSE_POLL_MS
      })
        .then(() => cleanupManagedButtonWindowState(windowLabel, generation))
        .catch(() => {});
    });
    safeUnlisten = makeSafeTauriUnlisten(unlisten);
    if (destroyedBeforeUnlistenReady) safeUnlisten();
  } catch (error) {
    if (managedButtonWindowGenerations.clearIfCurrent(windowLabel, generation)) {
      unregisterLayoutWindow(windowLabel);
    }
    throw error;
  }
}

export async function closeManagedButtonWindow(windowLabel: string): Promise<void> {
  const pendingClose = pendingButtonWindowCloses.get(windowLabel);
  if (pendingClose) {
    await pendingClose;
    return;
  }

  const closePromise = (async () => {
    const target = await afterPendingWindowOpens(
      pendingButtonWindowOpens,
      windowLabel,
      () => WebviewWindow.getByLabel(windowLabel)
    );
    const generation = managedButtonWindowGenerations.current(windowLabel);
    if (target) {
      await target.close().catch((error) => {
        if (!String(error).toLocaleLowerCase("en").includes("window not found")) throw error;
      });
      await waitForManagedWindowToDisappear({
        windowLabel,
        lookup: () => WebviewWindow.getByLabel(windowLabel),
        timeoutMs: MANAGED_BUTTON_WINDOW_CLOSE_TIMEOUT_MS,
        pollMs: MANAGED_BUTTON_WINDOW_CLOSE_POLL_MS
      });
    }
    await cleanupManagedButtonWindowState(windowLabel, generation);
  })().finally(() => {
    if (pendingButtonWindowCloses.get(windowLabel) === closePromise) {
      pendingButtonWindowCloses.delete(windowLabel);
    }
  });

  pendingButtonWindowCloses.set(windowLabel, closePromise);
  return closePromise;
}

async function cleanupFailedNewButtonWindow(
  target: WebviewWindow,
  windowLabel: string
): Promise<void> {
  unregisterLayoutWindow(windowLabel);
  await unregisterScopedWindowTopmost(windowLabel).catch(() => {});
  await setHostWindowTopmost(windowLabel, false).catch(() => {});
  await target.close().catch(() => {});
}

export function listenForButtonWindowContextUpdates(
  windowLabel: string,
  handler: (context: ManagedButtonWindowContext) => void | Promise<void>
): Promise<UnlistenFn> {
  return listen<ButtonWindowContextUpdate>(
    BUTTON_WINDOW_CONTEXT_UPDATE_EVENT,
    (event) => {
      if (event.payload?.windowLabel !== windowLabel) {
        return;
      }
      const context = event.payload.context;
      if (
        context?.kind !== "button-editor" &&
        context?.kind !== "button-popout" &&
        context?.kind !== "button-fan" &&
        context?.kind !== "button-program-group"
      ) {
        return;
      }
      return handler(context);
    }
  );
}

export async function applyCurrentButtonWindowPhysicalBounds(
  bounds: FlowCellBounds
): Promise<void> {
  if (!isUsableBounds(bounds)) {
    throw new Error("Button window bounds must be finite positive physical pixels.");
  }
  await applyWindowPlacement(getCurrentWindow(), {
    width: bounds.Width,
    height: bounds.Height,
    x: bounds.Left,
    y: bounds.Top,
    unit: "physical"
  });
}

export async function applyCurrentButtonCanvasForContentBounds(
  bounds: FlowCellBounds,
  monitorAnchorBounds?: FlowCellBounds
): Promise<AppliedButtonCanvas> {
  if (!isUsableBounds(bounds)) {
    throw new Error("Button content bounds must be finite positive physical pixels.");
  }
  const resolved = await resolveButtonCanvasPlacement(
    bounds,
    isUsableBounds(monitorAnchorBounds) ? monitorAnchorBounds : bounds
  );
  const placement = resolved.placement;
  await applyWindowPlacement(getCurrentWindow(), placement);
  return {
    bounds: {
      Left: placement.x ?? 0,
      Top: placement.y ?? 0,
      Width: placement.width,
      Height: placement.height
    },
    scaleFactor: resolved.scaleFactor,
    monitorWorkArea: resolved.monitorWorkArea
  };
}

export async function setCurrentButtonWindowLogicalSize(
  width: number,
  height: number
): Promise<void> {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Button window size must be finite and positive.");
  }
  await getCurrentWindow().setSize(new LogicalSize(width, height));
}

export async function openButtonEditorWindow(args: {
  programName?: string;
  panelName?: string;
  lockImportDestination?: boolean;
  buttonId?: string;
  textField?: ButtonEditorWindowContext["textField"];
  surfaceId?: string;
  draftSessionId?: string;
  bounds?: FlowCellBounds | null;
} = {}): Promise<void> {
  const windowLabel = BUTTON_EDITOR_WINDOW_LABEL;
  const pendingRetirement =
    pendingButtonWindowCloses.get(windowLabel) ?? pendingButtonWindowCleanups.get(windowLabel);
  if (pendingRetirement) {
    await pendingRetirement;
    return openButtonEditorWindow(args);
  }
  const pendingOpen = pendingButtonWindowOpens.get(windowLabel);
  if (pendingOpen) {
    await pendingOpen;
    return openButtonEditorWindow(args);
  }

  const openPromise = (async () => {
    const context: ButtonEditorWindowContext = {
      kind: "button-editor",
      schemaVersion: BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
      programName: args.programName,
      panelName: args.panelName,
      lockImportDestination: args.lockImportDestination,
      buttonId: args.buttonId,
      textField: args.textField,
      surfaceId: args.surfaceId,
      draftSessionId: args.draftSessionId
    };
    const placement = await resolvePlacement(
      DEFAULT_EDITOR_WIDTH,
      DEFAULT_EDITOR_HEIGHT,
      args.bounds
    );
    let target = await WebviewWindow.getByLabel(windowLabel);
    const existed = Boolean(target);
    if (!target) {
      target = new WebviewWindow(windowLabel, {
        url: buildWindowContextUrl(context),
        title: "FlowCell - Buttons Editor",
        width: DEFAULT_EDITOR_WIDTH,
        height: DEFAULT_EDITOR_HEIGHT,
        resizable: true,
        decorations: false,
        transparent: false,
        shadow: false,
        visible: false,
        focus: true,
        alwaysOnTop: false,
        ...webviewBrowserOptions
      });
      await waitForWindowCreated(target);
      await bindDestroyedCleanup(target, windowLabel);
    }

    await applyButtonWindowChrome(target, false);
    const [visible, currentBounds] = await Promise.all([
      target.isVisible().catch(() => false),
      existed ? readWindowBounds(target) : Promise.resolve(null)
    ]);
    if (args.bounds || !visible || (existed && !isUsableBounds(currentBounds))) {
      await applyWindowPlacement(target, placement);
    }
    const maximized = await target.isMaximized().catch(() => false);
    if (!maximized) {
      await target.maximize();
    }
    registerLayoutWindow({
      windowLabel,
      kind: "button-editor",
      programName: args.programName,
      panelName: args.panelName,
      snapshotBounds: args.bounds ?? undefined
    });
    await showWindow(target, true);
    writeRegisteredLayoutWindowSnapshotBounds(windowLabel, await readWindowBounds(target));
    if (existed) {
      await emitContextUpdate(windowLabel, context);
    }
  })().finally(() => {
    if (pendingButtonWindowOpens.get(windowLabel) === openPromise) {
      pendingButtonWindowOpens.delete(windowLabel);
    }
  });

  pendingButtonWindowOpens.set(windowLabel, openPromise);
  return openPromise;
}

export async function closeButtonEditorWindow(): Promise<void> {
  await closeManagedButtonWindow(BUTTON_EDITOR_WINDOW_LABEL);
}

export async function openButtonPopoutWindow(args: {
  closeControlOffset?: { x: number; y: number };
  programName: string;
  panelName?: string;
  popoutUnitId: string;
  ownerButtonId?: string;
  displayMode?: "collapsed" | "expanded";
  draftSessionId?: string;
  bounds?: FlowCellBounds | null;
  reveal?: boolean;
  registerInLayout?: boolean;
  settingsBackedLayout?: {
    panelOwnerButtonId: string;
    settingsPath: string;
    choiceId: string;
  };
}): Promise<void> {
  const windowLabel = buildButtonPopoutWindowLabel(args);
  if (await routeButtonWindowOpenToProgramGroup(windowLabel, args.draftSessionId, args.reveal)) {
    return;
  }
  const pendingRetirement =
    pendingButtonWindowCloses.get(windowLabel) ?? pendingButtonWindowCleanups.get(windowLabel);
  if (pendingRetirement) {
    await pendingRetirement;
    return openButtonPopoutWindow(args);
  }
  const pendingOpen = pendingButtonWindowOpens.get(windowLabel);
  if (pendingOpen) {
    await pendingOpen;
    return openButtonPopoutWindow(args);
  }

  const openPromise = (async () => {
    const contentBounds = await resolveButtonContentBounds(
      DEFAULT_POPOUT_WIDTH,
      DEFAULT_POPOUT_HEIGHT,
      args.bounds,
      args.reveal !== false
    );
    const context: ButtonPopoutWindowContext = {
      kind: "button-popout",
      schemaVersion: BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
      programName: args.programName,
      panelName: args.panelName,
      popoutUnitId: args.popoutUnitId,
      ownerButtonId: args.ownerButtonId,
      initialDisplayMode: args.displayMode ?? "expanded",
      draftSessionId: args.draftSessionId,
      initialBounds: contentBounds,
      restoreBounds: isUsableBounds(args.bounds) ? contentBounds : undefined
    };
    const placement = (await resolveButtonCanvasPlacement(contentBounds)).placement;
    if (args.registerInLayout !== false) {
      const settingsBackedLayout = args.settingsBackedLayout;
      registerLayoutWindow({
        windowLabel,
        kind: "button-popout",
        buttonCloseControlOffset: args.closeControlOffset,
        programName: args.programName,
        panelName: args.panelName,
        buttonPopoutUnitId: args.popoutUnitId,
        buttonOwnerId: args.ownerButtonId,
        panelOwnerButtonId: settingsBackedLayout?.panelOwnerButtonId,
        buttonDisplayMode: context.initialDisplayMode,
        buttonDraftSessionId: args.draftSessionId,
        buttonPopoutSettingsPath: settingsBackedLayout?.settingsPath,
        buttonPopoutChoiceId: settingsBackedLayout?.choiceId,
        snapshotBounds: contentBounds
      });
    } else {
      unregisterLayoutWindow(windowLabel);
    }
    let target = await WebviewWindow.getByLabel(windowLabel);
    const existed = Boolean(target);
    let shown = false;
    try {
      if (!target) {
        target = new WebviewWindow(windowLabel, {
          url: buildWindowContextUrl(context),
          title: "FlowCell - Button Popout",
          width: DEFAULT_POPOUT_WIDTH,
          height: DEFAULT_POPOUT_HEIGHT,
          resizable: true,
          decorations: false,
          transparent: true,
          shadow: false,
          visible: false,
          focus: false,
          alwaysOnTop: false,
          ...webviewBrowserOptions
        });
        await waitForWindowCreated(target);
        await bindDestroyedCleanup(target, windowLabel);
      }

      await applyButtonWindowChrome(target, true, !existed);
      await applyProgramScopedTopmost(windowLabel, args.programName);
      await applyWindowPlacement(target, placement);
      await showWindow(target, false);
      shown = true;
      await refreshScopedWindowTopmost(windowLabel, args.reveal !== false, true);
      if (existed) {
        await emitContextUpdate(windowLabel, context);
      }
    } catch (error) {
      if (!existed && !shown && target) {
        await cleanupFailedNewButtonWindow(target, windowLabel);
      }
      throw error;
    }
  })().finally(() => {
    if (pendingButtonWindowOpens.get(windowLabel) === openPromise) {
      pendingButtonWindowOpens.delete(windowLabel);
    }
  });

  pendingButtonWindowOpens.set(windowLabel, openPromise);
  return openPromise;
}

export async function closeButtonPopoutWindow(args: {
  popoutUnitId: string;
  ownerButtonId?: string;
}): Promise<void> {
  const windowLabel = buildButtonPopoutWindowLabel(args);
  if (await updateProgramGroupEntryVisibility(windowLabel, () => true, false)) return;
  await closeManagedButtonWindow(windowLabel);
}

export async function toggleButtonPopoutWindow(args: {
  programName: string;
  panelName?: string;
  popoutUnitId: string;
  ownerButtonId?: string;
  displayMode?: "collapsed" | "expanded";
  draftSessionId?: string;
  bounds?: FlowCellBounds | null;
  reveal?: boolean;
}): Promise<void> {
  const windowLabel = buildButtonPopoutWindowLabel(args);
  if (await updateProgramGroupEntryVisibility(
    windowLabel, (entry) => !entry.hidden, args.reveal !== false, programGroupEntryForSession(args.draftSessionId)
  )) {
    return;
  }
  const pendingRetirement =
    pendingButtonWindowCloses.get(windowLabel) ?? pendingButtonWindowCleanups.get(windowLabel);
  if (pendingRetirement) {
    await pendingRetirement;
    return toggleButtonPopoutWindow(args);
  }
  const pendingToggle = pendingButtonWindowToggles.get(windowLabel);
  if (pendingToggle) {
    await pendingToggle;
    return toggleButtonPopoutWindow(args);
  }

  const togglePromise = (async () => {
    const pendingOpen = pendingButtonWindowOpens.get(windowLabel);
    if (pendingOpen) {
      await pendingOpen;
    }
    const target = await WebviewWindow.getByLabel(windowLabel);
    if (target && (await target.isVisible().catch(() => false))) {
      await closeManagedButtonWindow(windowLabel);
      return;
    }
    await openButtonPopoutWindow(args);
  })().finally(() => {
    if (pendingButtonWindowToggles.get(windowLabel) === togglePromise) {
      pendingButtonWindowToggles.delete(windowLabel);
    }
  });

  pendingButtonWindowToggles.set(windowLabel, togglePromise);
  return togglePromise;
}

export async function openButtonFanWindow(args: {
  closeControlOffset?: { x: number; y: number };
  programName: string;
  panelName: string;
  fanSetupId: string;
  panelOwnerButtonId: string;
  draftSessionId?: string;
  collapsedBounds?: FlowCellBounds | null;
  reveal?: boolean;
  registerInLayout?: boolean;
}): Promise<void> {
  const windowLabel = buildButtonFanWindowLabel(args.panelOwnerButtonId);
  if (await routeButtonWindowOpenToProgramGroup(windowLabel, args.draftSessionId, args.reveal)) {
    return;
  }
  const pendingRetirement =
    pendingButtonWindowCloses.get(windowLabel) ?? pendingButtonWindowCleanups.get(windowLabel);
  if (pendingRetirement) {
    await pendingRetirement;
    return openButtonFanWindow(args);
  }
  const pendingOpen = pendingButtonWindowOpens.get(windowLabel);
  if (pendingOpen) {
    await pendingOpen;
    return openButtonFanWindow(args);
  }

  const openPromise = (async () => {
    const contentBounds = await resolveButtonContentBounds(
      DEFAULT_FAN_WIDTH,
      DEFAULT_FAN_HEIGHT,
      args.collapsedBounds,
      args.reveal !== false
    );
    const context: ButtonFanWindowContext = {
      kind: "button-fan",
      schemaVersion: BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
      programName: args.programName,
      panelName: args.panelName,
      fanSetupId: args.fanSetupId,
      panelOwnerButtonId: args.panelOwnerButtonId,
      draftSessionId: args.draftSessionId,
      initialBounds: contentBounds,
      restoreBounds: isUsableBounds(args.collapsedBounds) ? contentBounds : undefined
    };
    const placement = (await resolveButtonCanvasPlacement(contentBounds)).placement;
    if (args.registerInLayout !== false) registerLayoutWindow({
      windowLabel,
      kind: "button-fan",
      buttonCloseControlOffset: args.closeControlOffset,
      programName: args.programName,
      panelName: args.panelName,
      buttonFanSetupId: args.fanSetupId,
      buttonOwnerId: args.panelOwnerButtonId,
      buttonDraftSessionId: args.draftSessionId,
      snapshotBounds: contentBounds
    });
    else unregisterLayoutWindow(windowLabel);
    let target = await WebviewWindow.getByLabel(windowLabel);
    const existed = Boolean(target);
    let shown = false;
    try {
      if (!target) {
        target = new WebviewWindow(windowLabel, {
          url: buildWindowContextUrl(context),
          title: "FlowCell - Button Fan",
          width: DEFAULT_FAN_WIDTH,
          height: DEFAULT_FAN_HEIGHT,
          resizable: true,
          decorations: false,
          transparent: true,
          shadow: false,
          visible: false,
          focus: false,
          alwaysOnTop: false,
          ...webviewBrowserOptions
        });
        await waitForWindowCreated(target);
        await bindDestroyedCleanup(target, windowLabel);
      }

      await applyButtonWindowChrome(target, true, !existed);
      await applyProgramScopedTopmost(windowLabel, args.programName);
      await applyWindowPlacement(target, placement);
      await showWindow(target, false);
      shown = true;
      await refreshScopedWindowTopmost(windowLabel, args.reveal !== false, true);
      if (existed) {
        await emitContextUpdate(windowLabel, context);
      }
    } catch (error) {
      if (!existed && !shown && target) {
        await cleanupFailedNewButtonWindow(target, windowLabel);
      }
      throw error;
    }
  })().finally(() => {
    if (pendingButtonWindowOpens.get(windowLabel) === openPromise) {
      pendingButtonWindowOpens.delete(windowLabel);
    }
  });

  pendingButtonWindowOpens.set(windowLabel, openPromise);
  return openPromise;
}

export async function closeButtonFanWindow(panelOwnerButtonId: string): Promise<void> {
  const windowLabel = buildButtonFanWindowLabel(panelOwnerButtonId);
  if (await updateProgramGroupEntryVisibility(windowLabel, () => true, false)) return;
  await closeManagedButtonWindow(windowLabel);
}

function unionButtonBounds(bounds: FlowCellBounds[]): FlowCellBounds {
  const left = Math.min(...bounds.map((entry) => entry.Left));
  const top = Math.min(...bounds.map((entry) => entry.Top));
  const right = Math.max(...bounds.map((entry) => entry.Left + entry.Width));
  const bottom = Math.max(...bounds.map((entry) => entry.Top + entry.Height));
  return { Left: left, Top: top, Width: right - left, Height: bottom - top };
}

export async function openButtonProgramGroupWindow(args: {
  context: ButtonProgramGroupWindowContext;
  reveal?: boolean;
}): Promise<void> {
  const firstEntry = args.context.entries[0];
  if (!firstEntry) throw new Error("A grouped Button window requires at least one entry.");
  const windowLabel = buildButtonProgramGroupWindowLabel(args.context.programName, args.context.monitorKey);
  const pendingRetirement =
    pendingButtonWindowCloses.get(windowLabel) ?? pendingButtonWindowCleanups.get(windowLabel);
  if (pendingRetirement) {
    await pendingRetirement;
    return openButtonProgramGroupWindow(args);
  }
  const pendingOpen = pendingButtonWindowOpens.get(windowLabel);
  if (pendingOpen) {
    await pendingOpen;
    return openButtonProgramGroupWindow(args);
  }

  const openPromise = (async () => {
    // The canvas covers every entry, anchored to the group's own monitor so its DPI never
    // follows an entry that overhangs onto a neighbouring screen.
    const placement = (await resolveButtonCanvasPlacement(
      unionButtonBounds(args.context.entries.map((entry) => entry.bounds)),
      firstEntry.bounds
    )).placement;
    registerProgramGroupWindow({
      windowLabel,
      programName: args.context.programName,
      monitorKey: args.context.monitorKey,
      entries: args.context.entries
    });
    let target = await WebviewWindow.getByLabel(windowLabel);
    const existed = Boolean(target);
    let shown = false;
    try {
      if (!target) {
        target = new WebviewWindow(windowLabel, {
          url: buildWindowContextUrl(args.context),
          title: `FlowCell - ${args.context.programName}`,
          width: placement.width,
          height: placement.height,
          resizable: false,
          decorations: false,
          transparent: true,
          shadow: false,
          visible: false,
          focus: false,
          alwaysOnTop: false,
          ...webviewBrowserOptions
        });
        await waitForWindowCreated(target);
        await bindDestroyedCleanup(target, windowLabel);
      }
      const transparent = true;
      await applyButtonWindowChrome(target, transparent, !existed);
      await applyProgramScopedTopmost(windowLabel, args.context.programName);
      await applyWindowPlacement(target, placement);
      await showWindow(target, args.reveal === true);
      shown = true;
      const explicitReveal = true;
      await refreshScopedWindowTopmost(windowLabel, args.reveal !== false, explicitReveal);
      if (existed) {
        await emitContextUpdate(windowLabel, args.context);
      }
    } catch (error) {
      if (!existed && !shown && target) {
        await cleanupFailedNewButtonWindow(target, windowLabel);
        unregisterProgramGroupWindow(windowLabel);
      }
      throw error;
    }
  })().finally(() => {
    if (pendingButtonWindowOpens.get(windowLabel) === openPromise) {
      pendingButtonWindowOpens.delete(windowLabel);
    }
  });

  pendingButtonWindowOpens.set(windowLabel, openPromise);
  return openPromise;
}

export async function closeButtonProgramGroupWindow(programName: string, monitorKey: string): Promise<void> {
  await closeManagedButtonWindow(buildButtonProgramGroupWindowLabel(programName, monitorKey));
}
