import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import {
  currentMonitor,
  getCurrentWindow,
  monitorFromPoint,
  LogicalPosition,
  LogicalSize,
  PhysicalPosition,
  PhysicalSize,
  type Window as TauriWindow
} from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { webviewBrowserOptions } from "./webviewBrowserOptions";
import {
  BINDS_PREFILL_EVENT,
  BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
  THEME_EDITOR_CONTEXT_EVENT,
  buildWindowContextUrl,
  type BindsButtonPrefill,
  type FlowCellWindowContext,
  type InstalledPageWindowContext
} from "./windowContext";
import type { FlowCellBounds } from "../types";
import {
  registerLayoutWindow,
  unregisterLayoutWindow,
  writeRegisteredLayoutWindowSnapshotBounds
} from "./layoutSnapshots";
import {
  registerScopedWindowTopmost,
  refreshScopedWindowTopmost,
  unregisterScopedWindowTopmost
} from "./tauri";
import { waitForManagedWindowToDisappear } from "../button/windows/managedWindowLifecycle";
import { confineButtonWindowBoundsToWorkArea } from "../button/windows/buttonWindowGeometry";

const pendingOpens = new Map<string, Promise<void>>();
const INSTALLED_PAGE_WINDOW_CLOSE_TIMEOUT_MS = 5_000;
const INSTALLED_PAGE_WINDOW_CLOSE_POLL_MS = 25;

interface CoreWindowOptions {
  label: string;
  context: FlowCellWindowContext;
  title: string;
  width: number;
  height: number;
  minimumWidth?: number;
  minimumHeight?: number;
  decorations?: boolean;
  skipTaskbar?: boolean;
  recreate?: boolean;
  programName?: string;
  alwaysOnTop?: boolean;
  savedBounds?: FlowCellBounds;
  focusOnOpen?: boolean;
}

type CoreWindowPlacement = {
  x?: number;
  y?: number;
  width: number;
  height: number;
  unit: "logical" | "physical";
};

async function waitForCreated(windowHandle: WebviewWindow): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    void windowHandle.once("tauri://created", () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    void windowHandle.once("tauri://error", (event) => {
      if (!settled) {
        settled = true;
        reject(event.payload);
      }
    });
  });
}

async function centeredPlacement(width: number, height: number): Promise<CoreWindowPlacement> {
  const current = getCurrentWindow();
  const scale = await current.scaleFactor().catch(() => 1);
  const [position, size] = await Promise.all([
    current.outerPosition().catch(() => null),
    current.innerSize().catch(() => null)
  ]);
  if (!position || !size) return { width, height, unit: "logical" };
  const left = position.x / scale;
  const top = position.y / scale;
  return {
    width,
    height,
    unit: "logical",
    x: left + Math.max((size.width / scale - width) / 2, 24),
    y: top + Math.max((size.height / scale - height) / 2, 24)
  };
}

async function applyPlacement(
  target: TauriWindow,
  placement: CoreWindowPlacement
): Promise<void> {
  if (typeof placement.x === "number" && typeof placement.y === "number") {
    await target.setPosition(
      placement.unit === "physical"
        ? new PhysicalPosition(placement.x, placement.y)
        : new LogicalPosition(placement.x, placement.y)
    );
  }
  await target.setSize(
    placement.unit === "physical"
      ? new PhysicalSize(placement.width, placement.height)
      : new LogicalSize(placement.width, placement.height)
  );
}

async function showAndFocus(target: TauriWindow, options: CoreWindowOptions): Promise<void> {
  if (await target.isMinimized().catch(() => false)) await target.unminimize();
  const [position, outer, inner] = await Promise.all([
    target.outerPosition(), target.outerSize(), target.innerSize()
  ]);
  const monitor = await monitorFromPoint(
    position.x + outer.width / 2, position.y + outer.height / 2
  ).catch(() => null) ?? await currentMonitor().catch(() => null);
  if (monitor) {
    const fitted = confineButtonWindowBoundsToWorkArea({
      Left: position.x, Top: position.y, Width: outer.width, Height: outer.height
    }, {
      Left: monitor.workArea.position.x, Top: monitor.workArea.position.y,
      Width: monitor.workArea.size.width, Height: monitor.workArea.size.height
    });
    // setSize controls the client area; reserve the measured native title bar/borders.
    const width = Math.max(1, fitted.Width - (outer.width - inner.width));
    const height = Math.max(1, fitted.Height - (outer.height - inner.height));
    if (options.minimumWidth !== undefined || options.minimumHeight !== undefined) {
      await target.setMinSize(new PhysicalSize(
        Math.min((options.minimumWidth ?? 0) * monitor.scaleFactor, width),
        Math.min((options.minimumHeight ?? 0) * monitor.scaleFactor, height)
      ));
    }
    await target.setSize(new PhysicalSize(width, height));
    await target.setPosition(new PhysicalPosition(fitted.Left, fitted.Top));
  }
  if (options.focusOnOpen === false && options.label.startsWith("flowcell-installed-page-")) {
    await invoke("show_installed_page_without_focus", { label: options.label });
  } else {
    await target.show();
    if (options.focusOnOpen !== false) await target.setFocus();
  }
}

async function readCoreWindowBounds(target: TauriWindow): Promise<FlowCellBounds | null> {
  if (await target.isMinimized().catch(() => false)) {
    return null;
  }
  const [position, size] = await Promise.all([
    target.outerPosition().catch(() => null),
    target.innerSize().catch(() => null)
  ]);
  if (!position || !size) {
    return null;
  }
  return {
    Left: position.x,
    Top: position.y,
    Width: size.width,
    Height: size.height
  };
}

async function openCoreWindow(options: CoreWindowOptions): Promise<void> {
  const previous = pendingOpens.get(options.label);
  const open = (async () => {
    if (previous) {
      await previous.catch(() => {});
    }
    const placement: CoreWindowPlacement = options.savedBounds
      ? {
          x: options.savedBounds.Left,
          y: options.savedBounds.Top,
          width: options.savedBounds.Width,
          height: options.savedBounds.Height,
          unit: "physical"
        }
      : await centeredPlacement(options.width, options.height);
    let existing = await WebviewWindow.getByLabel(options.label);
    if (existing && options.recreate) {
      await existing.close();
      existing = null;
    }
    if (existing) {
      if (options.alwaysOnTop) {
        await unregisterScopedWindowTopmost(options.label);
        await existing.setAlwaysOnTop(true);
      } else {
        await existing.setAlwaysOnTop(false).catch(() => {});
        if (options.programName) {
          await registerScopedWindowTopmost(options.label, options.programName).catch(() => {});
          await refreshScopedWindowTopmost(options.label).catch(() => {});
        }
      }
      await existing.setDecorations(options.decorations ?? false).catch(() => {});
      await applyPlacement(existing, placement);
      await showAndFocus(existing, options);
      return;
    }
    const target = new WebviewWindow(options.label, {
      url: buildWindowContextUrl(options.context),
      title: options.title,
      width: placement.unit === "logical" ? placement.width : options.width,
      height: placement.unit === "logical" ? placement.height : options.height,
      x: placement.unit === "logical" ? placement.x : undefined,
      y: placement.unit === "logical" ? placement.y : undefined,
      minWidth: options.minimumWidth,
      minHeight: options.minimumHeight,
      resizable: true,
      decorations: options.decorations ?? false,
      transparent: false,
      shadow: true,
      visible: false,
      focus: options.focusOnOpen !== false,
      alwaysOnTop: options.alwaysOnTop ?? false,
      skipTaskbar: options.skipTaskbar ?? false,
      ...webviewBrowserOptions
    });
    await waitForCreated(target);
    await applyPlacement(target, placement);
    if (options.programName && !options.alwaysOnTop) {
      await registerScopedWindowTopmost(options.label, options.programName).catch(() => {});
      await refreshScopedWindowTopmost(options.label).catch(() => {});
    }
    await showAndFocus(target, options);
  })().finally(() => {
    if (pendingOpens.get(options.label) === open) pendingOpens.delete(options.label);
  });
  pendingOpens.set(options.label, open);
  return open;
}

export async function openBindsWindow(prefill?: BindsButtonPrefill): Promise<void> {
  const label = "flowcell-binds";
  await openCoreWindow({
    label,
    context: prefill ? { kind: "binds", prefill } : { kind: "binds" },
    title: "FlowCell - Binds",
    width: 1280,
    height: 860,
    decorations: true
  });
  if (prefill) await emit(BINDS_PREFILL_EVENT, prefill).catch(() => {});
}

export async function openThemeEditorWindow(args: {
  target?: string;
  page?: string;
} = {}): Promise<void> {
  const context = {
    kind: "theme-editor" as const,
    target: args.target?.trim() || undefined,
    page: args.page?.trim() || undefined
  };
  await openCoreWindow({
    label: "flowcell-theme-editor",
    context,
    title: "FlowCell - Theme Editor",
    width: 1240,
    height: 900,
    minimumWidth: 820,
    minimumHeight: 620,
    decorations: true,
    recreate: false
  });
  await emit(THEME_EDITOR_CONTEXT_EVENT, context).catch(() => {});
}

export async function openMacroLabWindow(args: {
  programName: string;
  panelName: string;
  macroId?: string | null;
  attachToPanel?: boolean;
}): Promise<void> {
  await openCoreWindow({
    label: "flowcell-macro-lab",
    context: {
      kind: "macro-lab",
      programName: args.programName,
      panelName: args.panelName,
      macroId: args.macroId?.trim() || undefined,
      attachToPanel: args.attachToPanel === true
    },
    title: "FlowCell - Macro Lab",
    width: 1320,
    height: 900,
    decorations: true,
    recreate: true
  });
}

export const openUpdateBlenderWindow = () => openCoreWindow({
  label: "flowcell-update-blender",
  context: { kind: "update-blender" },
  title: "FlowCell - Update Blender",
  width: 740,
  height: 530,
  minimumWidth: 500,
  minimumHeight: 420,
  decorations: true
});

export const openAddProgramWindow = () => openCoreWindow({
  label: "flowcell-add-program",
  context: { kind: "add-program" },
  title: "FlowCell - Installation",
  width: 1120,
  height: 820,
  minimumWidth: 820,
  minimumHeight: 620,
  decorations: true
});

export const openAddPanelWindow = (programName: string) => openCoreWindow({
  label: "flowcell-add-panel",
  context: { kind: "add-panel", programName },
  title: `FlowCell - Add Panel to ${programName}`,
  width: 760,
  height: 620,
  minimumWidth: 620,
  minimumHeight: 480,
  decorations: true,
  recreate: true
});

function hashInstalledPageOwnerId(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function installedPageWindowLabel(ownerButtonId: string): string {
  const normalizedOwner = ownerButtonId.trim();
  const safeOwner = normalizedOwner
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96) || "page";
  return `flowcell-installed-page-${safeOwner}-${hashInstalledPageOwnerId(normalizedOwner)}`;
}

export function anchoredInstalledPageBounds(
  anchor: FlowCellBounds,
  width: number,
  height: number,
  scale: number,
  workArea: FlowCellBounds
): FlowCellBounds {
  const physicalWidth = width * scale;
  const physicalHeight = height * scale;
  const gap = 8 * scale;
  const right = anchor.Left + anchor.Width + gap;
  const left = right + physicalWidth <= workArea.Left + workArea.Width
    ? right : anchor.Left - gap - physicalWidth;
  return confineButtonWindowBoundsToWorkArea({
    Left: left, Top: anchor.Top, Width: physicalWidth, Height: physicalHeight
  }, workArea);
}

export async function openInstalledPageWindow(args: {
  ownerButtonId: string;
  programName: string;
  panelName: string;
  fileName: string;
  pageId: string;
  title: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  alwaysOnTop: boolean;
  openOnHold?: boolean;
  frameless?: boolean;
  anchorToButton?: boolean;
  anchor?: FlowCellBounds;
  bounds?: FlowCellBounds;
}): Promise<void> {
  const windowLabel = installedPageWindowLabel(args.ownerButtonId);
  const context: InstalledPageWindowContext = {
    kind: "installed-page",
    schemaVersion: BUTTON_WINDOW_CONTEXT_SCHEMA_VERSION,
    ownerButtonId: args.ownerButtonId,
    programName: args.programName,
    panelName: args.panelName,
    fileName: args.fileName,
    pageId: args.pageId,
    alwaysOnTop: args.alwaysOnTop
  };
  registerLayoutWindow({
    windowLabel,
    kind: "installed-page",
    programName: args.programName,
    panelName: args.panelName,
    buttonOwnerId: args.ownerButtonId,
    installedPageFileName: args.fileName,
    installedPageId: args.pageId,
    snapshotBounds: args.bounds
  });
  try {
    let savedBounds = args.bounds;
    if (!savedBounds && args.anchorToButton && args.anchor) {
      const anchor = args.anchor;
      const monitor = await monitorFromPoint(anchor.Left + anchor.Width / 2, anchor.Top + anchor.Height / 2).catch(() => null);
      if (monitor) {
        const work = monitor.workArea;
        savedBounds = anchoredInstalledPageBounds(anchor, args.width, args.height, monitor.scaleFactor, {
          Left: work.position.x, Top: work.position.y, Width: work.size.width, Height: work.size.height
        });
      }
    }
    await openCoreWindow({
      label: windowLabel,
      context,
      title: `FlowCell - ${args.title}`,
      width: args.width,
      height: args.height,
      minimumWidth: args.minWidth,
      minimumHeight: args.minHeight,
      decorations: !args.frameless,
      skipTaskbar: Boolean(args.frameless),
      focusOnOpen: !args.openOnHold,
      programName: args.programName,
      alwaysOnTop: args.alwaysOnTop,
      savedBounds: args.bounds ?? savedBounds
    });
    const target = await WebviewWindow.getByLabel(windowLabel);
    if (target) {
      writeRegisteredLayoutWindowSnapshotBounds(
        windowLabel,
        await readCoreWindowBounds(target)
      );
      await target.once("tauri://destroyed", () => {
        unregisterLayoutWindow(windowLabel);
      });
    }
  } catch (error) {
    unregisterLayoutWindow(windowLabel);
    throw error;
  }
}

export interface InstalledPageOpenDescriptor {
  themeContribution?: { version: number } | null;
  window: {
    title: string;
    width: number;
    height: number;
    minWidth: number;
    minHeight: number;
    alwaysOnTop: boolean;
    openOnHold?: boolean;
    frameless?: boolean;
    anchorToButton?: boolean;
  };
}

export async function resolveInstalledPageOpenDescriptor(args: {
  ownerButtonId: string;
  programName: string;
  panelName: string;
  fileName: string;
  pageId: string;
}): Promise<InstalledPageOpenDescriptor> {
  return invoke<InstalledPageOpenDescriptor>("resolve_installed_page", args);
}

export async function resolveAndOpenInstalledPageWindow(args: {
  ownerButtonId: string;
  programName: string;
  panelName: string;
  fileName: string;
  pageId: string;
  bounds?: FlowCellBounds;
  anchor?: FlowCellBounds;
}): Promise<void> {
  const descriptor = await resolveInstalledPageOpenDescriptor({
    ownerButtonId: args.ownerButtonId,
    programName: args.programName,
    panelName: args.panelName,
    fileName: args.fileName,
    pageId: args.pageId
  });
  if (descriptor.themeContribution?.version === 1) {
    await openThemeEditorWindow({ target: args.programName });
    return;
  }
  await openInstalledPageWindow({
    ...args,
    title: descriptor.window.title,
    width: descriptor.window.width,
    height: descriptor.window.height,
    minWidth: descriptor.window.minWidth,
    minHeight: descriptor.window.minHeight,
    alwaysOnTop: descriptor.window.alwaysOnTop,
    openOnHold: descriptor.window.openOnHold,
    frameless: descriptor.window.frameless,
    anchorToButton: descriptor.window.anchorToButton
  });
}

export async function closeInstalledPageWindow(ownerButtonId: string): Promise<void> {
  const label = installedPageWindowLabel(ownerButtonId);
  await pendingOpens.get(label)?.catch(() => {});
  const existing = await WebviewWindow.getByLabel(label);
  if (!existing) {
    unregisterLayoutWindow(label);
    return;
  }
  let closeError: unknown = null;
  try {
    await existing.close().catch((error) => {
      closeError = error;
    });
    try {
      await waitForManagedWindowToDisappear({
        windowLabel: label,
        lookup: () => WebviewWindow.getByLabel(label),
        timeoutMs: INSTALLED_PAGE_WINDOW_CLOSE_TIMEOUT_MS,
        pollMs: INSTALLED_PAGE_WINDOW_CLOSE_POLL_MS
      });
    } catch (error) {
      throw closeError ?? error;
    }
  } finally {
    unregisterLayoutWindow(label);
  }
}

export const openWindowGridWindow = () => openCoreWindow({
  label: "flowcell-window-grid",
  context: { kind: "window-grid" },
  title: "FlowCell - Windows",
  width: 760,
  height: 540,
  minimumWidth: 360,
  minimumHeight: 280,
  skipTaskbar: true
});

export const openMotionSettingsWindow = () => openCoreWindow({
  label: "flowcell-motion-settings",
  context: { kind: "motion-settings" },
  title: "FlowCell - Motion Settings",
  width: 560,
  height: 640,
  minimumWidth: 420,
  minimumHeight: 420
});

export async function reloadCurrentHostWindow(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await invoke("refresh_frontend_host");
  } catch (error) {
    console.error("Failed to refresh the FlowCell frontend host.", error);
    window.location.reload();
  }
}
