import type { FlowCellBounds, LayoutSnapshotWindowKind } from "../types.js";
import type { ButtonProgramGroupWindowEntry } from "./windowContext.js";
import { isUsableButtonWindowBounds } from "../button/windows/buttonWindowGeometry.js";

import { isButtonWindowCloseOffset, type ButtonWindowCloseOffset } from "../button/windows/buttonWindowCloseControl.js";

// One storage key per window. Every FlowCell WebView shares this localStorage and
// rewrites its own record while a layout restores; a single shared map lost
// records to those concurrent read-modify-write cycles, so Save Layout skipped
// windows and Load Layout left unregistered windows open as duplicates.
const MANAGED_LAYOUT_WINDOW_STORAGE_KEY_PREFIX = "flowcell.button-layout-window.v3:";
const LAST_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY =
  "flowcell.main-page-layout-directory.v1";
const LAST_SAVED_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY =
  "flowcell.main-page-layout-saved-directory.v1";
const PROGRAM_GROUP_WINDOW_STORAGE_KEY_PREFIX = "flowcell.button-program-group-window.v2:";

export interface RegisteredProgramGroupWindow {
  windowLabel: string;
  programName: string;
  monitorKey: string;
  entries: ButtonProgramGroupWindowEntry[];
}

export interface RegisteredLayoutWindow {
  windowLabel: string;
  kind: LayoutSnapshotWindowKind;
  programName?: string;
  panelName?: string;
  buttonPopoutUnitId?: string;
  buttonFanSetupId?: string;
  buttonOwnerId?: string;
  panelOwnerButtonId?: string;
  buttonDisplayMode?: "collapsed" | "expanded";
  buttonDraftSessionId?: string;
  buttonPopoutSettingsPath?: string;
  buttonPopoutChoiceId?: string;
  installedPageFileName?: string;
  installedPageId?: string;
  snapshotBounds?: FlowCellBounds;
  buttonCloseControlOffset?: ButtonWindowCloseOffset;
}

function normalizeBounds(bounds: FlowCellBounds | null | undefined): FlowCellBounds | undefined {
  if (!isUsableButtonWindowBounds(bounds)) {
    return undefined;
  }

  return {
    Left: Number(bounds.Left.toFixed(3)),
    Top: Number(bounds.Top.toFixed(3)),
    Width: Number(bounds.Width.toFixed(3)),
    Height: Number(bounds.Height.toFixed(3))
  };
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function storageKeysWithPrefix(prefix: string): string[] {
  if (!canUseStorage()) return [];
  const storage = window.localStorage;
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

function parseRegisteredLayoutWindow(
  windowLabel: string,
  rawValue: string | null
): RegisteredLayoutWindow | null {
  if (!rawValue) return null;
  try {
    const entry = JSON.parse(rawValue) as RegisteredLayoutWindow | null;
    const knownKind =
      entry?.kind === "button-editor" ||
      entry?.kind === "button-popout" ||
      entry?.kind === "button-fan" ||
      entry?.kind === "installed-page";
    if (!entry || typeof entry !== "object" || !knownKind) {
      return null;
    }
    return {
      ...entry,
      windowLabel,
      buttonCloseControlOffset: isButtonWindowCloseOffset(entry.buttonCloseControlOffset) ? entry.buttonCloseControlOffset : undefined,
      snapshotBounds: normalizeBounds(entry.snapshotBounds)
    };
  } catch {
    return null;
  }
}

function readRegisteredLayoutWindowEntry(windowLabel: string): RegisteredLayoutWindow | null {
  if (!canUseStorage() || !windowLabel.trim()) return null;
  return parseRegisteredLayoutWindow(
    windowLabel,
    window.localStorage.getItem(MANAGED_LAYOUT_WINDOW_STORAGE_KEY_PREFIX + windowLabel)
  );
}

function writeRegisteredLayoutWindowEntry(entry: RegisteredLayoutWindow): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(
    MANAGED_LAYOUT_WINDOW_STORAGE_KEY_PREFIX + entry.windowLabel,
    JSON.stringify(entry)
  );
}

function readRegisteredLayoutWindowMap(): Record<string, RegisteredLayoutWindow> {
  return Object.fromEntries(
    storageKeysWithPrefix(MANAGED_LAYOUT_WINDOW_STORAGE_KEY_PREFIX).flatMap((key) => {
      const windowLabel = key.slice(MANAGED_LAYOUT_WINDOW_STORAGE_KEY_PREFIX.length);
      const entry = parseRegisteredLayoutWindow(windowLabel, window.localStorage.getItem(key));
      return entry ? [[windowLabel, entry] as const] : [];
    })
  );
}

function parseProgramGroupWindow(rawValue: string | null): RegisteredProgramGroupWindow | null {
  if (!rawValue) return null;
  try {
    const entry = JSON.parse(rawValue) as RegisteredProgramGroupWindow;
    return entry && typeof entry.windowLabel === "string" && typeof entry.programName === "string" &&
      typeof entry.monitorKey === "string" && Array.isArray(entry.entries) && entry.entries.length > 0
      ? entry
      : null;
  } catch {
    return null;
  }
}

export function registerProgramGroupWindow(entry: RegisteredProgramGroupWindow): void {
  if (!canUseStorage() || !entry.windowLabel.trim() || !entry.programName.trim() || !entry.monitorKey.trim() || entry.entries.length === 0) return;
  window.localStorage.setItem(PROGRAM_GROUP_WINDOW_STORAGE_KEY_PREFIX + entry.windowLabel, JSON.stringify({
    windowLabel: entry.windowLabel,
    programName: entry.programName.trim(),
    monitorKey: entry.monitorKey.trim(),
    entries: entry.entries
  } satisfies RegisteredProgramGroupWindow));
}

export function unregisterProgramGroupWindow(windowLabel: string): void {
  if (!canUseStorage() || !windowLabel.trim()) return;
  window.localStorage.removeItem(PROGRAM_GROUP_WINDOW_STORAGE_KEY_PREFIX + windowLabel);
}

export function readProgramGroupWindow(windowLabel: string): RegisteredProgramGroupWindow | null {
  if (!canUseStorage() || !windowLabel.trim()) return null;
  return parseProgramGroupWindow(
    window.localStorage.getItem(PROGRAM_GROUP_WINDOW_STORAGE_KEY_PREFIX + windowLabel)
  );
}

export function readProgramGroupWindows(): RegisteredProgramGroupWindow[] {
  return storageKeysWithPrefix(PROGRAM_GROUP_WINDOW_STORAGE_KEY_PREFIX).flatMap((key) => {
    const entry = parseProgramGroupWindow(window.localStorage.getItem(key));
    return entry ? [entry] : [];
  });
}

export function registerLayoutWindow(entry: RegisteredLayoutWindow): void {
  if (!entry.windowLabel.trim()) {
    return;
  }

  const previousEntry = readRegisteredLayoutWindowEntry(entry.windowLabel);
  writeRegisteredLayoutWindowEntry({
    windowLabel: entry.windowLabel,
    buttonCloseControlOffset: entry.buttonCloseControlOffset ?? previousEntry?.buttonCloseControlOffset,
    kind: entry.kind,
    programName: entry.programName?.trim() || undefined,
    panelName: entry.panelName?.trim() || undefined,
    buttonPopoutUnitId: entry.buttonPopoutUnitId?.trim() || undefined,
    buttonFanSetupId: entry.buttonFanSetupId?.trim() || undefined,
    buttonOwnerId: entry.buttonOwnerId?.trim() || undefined,
    panelOwnerButtonId: entry.panelOwnerButtonId?.trim() || undefined,
    buttonDisplayMode:
      entry.buttonDisplayMode === "collapsed" || entry.buttonDisplayMode === "expanded"
        ? entry.buttonDisplayMode
        : previousEntry?.buttonDisplayMode,
    buttonDraftSessionId: entry.buttonDraftSessionId?.trim() || undefined,
    buttonPopoutSettingsPath: entry.buttonPopoutSettingsPath?.trim() || undefined,
    buttonPopoutChoiceId: entry.buttonPopoutChoiceId?.trim() || undefined,
    installedPageFileName: entry.installedPageFileName?.trim() || undefined,
    installedPageId: entry.installedPageId?.trim() || undefined,
    snapshotBounds:
      normalizeBounds(entry.snapshotBounds) ?? normalizeBounds(previousEntry?.snapshotBounds)
  });
}

export function unregisterLayoutWindow(windowLabel: string): void {
  if (!windowLabel.trim() || !canUseStorage()) {
    return;
  }

  window.localStorage.removeItem(MANAGED_LAYOUT_WINDOW_STORAGE_KEY_PREFIX + windowLabel);
}

export function readRegisteredLayoutWindow(
  windowLabel: string
): RegisteredLayoutWindow | null {
  return readRegisteredLayoutWindowEntry(windowLabel);
}

export function findRegisteredLayoutWindow(args: {
  kind: LayoutSnapshotWindowKind;
  programName?: string;
  panelName?: string;
  buttonPopoutUnitId?: string;
  buttonFanSetupId?: string;
  buttonOwnerId?: string;
  panelOwnerButtonId?: string;
  buttonPopoutSettingsPath?: string;
  buttonPopoutChoiceId?: string;
  installedPageFileName?: string;
  installedPageId?: string;
}): RegisteredLayoutWindow | null {
  const entries = Object.values(readRegisteredLayoutWindowMap());
  return (
    entries.find((entry) => {
      return (
        entry.kind === args.kind &&
        (entry.programName ?? "") === (args.programName ?? "") &&
        (entry.panelName ?? "") === (args.panelName ?? "") &&
        (entry.buttonPopoutUnitId ?? "") === (args.buttonPopoutUnitId ?? "") &&
        (entry.buttonFanSetupId ?? "") === (args.buttonFanSetupId ?? "") &&
        (entry.buttonOwnerId ?? "") === (args.buttonOwnerId ?? "") &&
        (entry.panelOwnerButtonId ?? "") === (args.panelOwnerButtonId ?? "") &&
        (entry.buttonPopoutSettingsPath ?? "") === (args.buttonPopoutSettingsPath ?? "") &&
        (entry.buttonPopoutChoiceId ?? "") === (args.buttonPopoutChoiceId ?? "") &&
        (entry.installedPageFileName ?? "") === (args.installedPageFileName ?? "") &&
        (entry.installedPageId ?? "") === (args.installedPageId ?? "")
      );
    }) ?? null
  );
}

export function writeRegisteredLayoutWindowSnapshotBounds(
  windowLabel: string,
  bounds: FlowCellBounds | null | undefined
): void {
  const existing = readRegisteredLayoutWindowEntry(windowLabel);
  if (!existing) {
    return;
  }

  const normalizedBounds = normalizeBounds(bounds);
  if (!normalizedBounds) {
    return;
  }

  writeRegisteredLayoutWindowEntry({
    ...existing,
    snapshotBounds: normalizedBounds
  });
}

export function writeRegisteredLayoutWindowButtonDisplayMode(
  windowLabel: string,
  displayMode: "collapsed" | "expanded"
): void {
  const existing = readRegisteredLayoutWindowEntry(windowLabel);
  if (!existing) {
    return;
  }
  writeRegisteredLayoutWindowEntry({
    ...existing,
    buttonDisplayMode: displayMode
  });
}

export function writeRegisteredLayoutWindowCloseOffset(windowLabel: string, offset: ButtonWindowCloseOffset | undefined): void {
  if (offset !== undefined && !isButtonWindowCloseOffset(offset)) return;
  const entry = readRegisteredLayoutWindowEntry(windowLabel);
  if (!entry || (entry.kind !== "button-popout" && entry.kind !== "button-fan")) return;
  writeRegisteredLayoutWindowEntry({ ...entry, buttonCloseControlOffset: offset });
}

export function readLastMainPageLayoutDirectory(): string | null {
  if (!canUseStorage()) {
    return null;
  }

  const savedDirectory = window.localStorage
    .getItem(LAST_SAVED_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY)?.trim();
  if (savedDirectory) return savedDirectory;

  // Keep the old last-used directory as the first-use fallback for users who
  // have not saved a layout since the saved-folder preference was introduced.
  const lastUsedDirectory = window.localStorage
    .getItem(LAST_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY)?.trim();
  return lastUsedDirectory || null;
}

export function writeLastSavedMainPageLayoutDirectory(directory: string | null | undefined): void {
  if (!canUseStorage()) return;
  const normalized = directory?.trim();
  if (normalized) window.localStorage.setItem(LAST_SAVED_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY, normalized);
}

export function writeLastMainPageLayoutDirectory(
  directory: string | null | undefined
): void {
  if (!canUseStorage()) {
    return;
  }

  const normalized = directory?.trim();
  if (!normalized) {
    window.localStorage.removeItem(LAST_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY);
    return;
  }

  window.localStorage.setItem(LAST_MAIN_PAGE_LAYOUT_DIRECTORY_STORAGE_KEY, normalized);
}
