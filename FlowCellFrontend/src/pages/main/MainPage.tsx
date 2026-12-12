import { getMainKeyButtonSkin } from "../../button/skins/mainKeyButtonSkin";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from "react";
import { listen } from "@tauri-apps/api/event";
import {
  availableMonitors,
  getCurrentWindow,
  monitorFromPoint,
  type Window as TauriWindow
} from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";

import { CanonicalActionButton } from "../../button/CanonicalActionButton";
import { useMainKeyMaterialReady } from "../../button/skins/useMainKeyMaterial";
import { useMainMinimized } from "./useMainMinimized";
import { layoutButtonIdentity, selectDistinctLayoutButtons, toggleLayoutButtonSelection } from "./layoutSelection";
import { editButtonInputs, hasEditableButtonInputs } from "../../button/runtime/buttonInputs";
import { startButtonActivationStateCoordinator } from "../../button/runtime/ButtonActivationStateBus";
import { addKritaBrushToPanel, startKritaBrushButtonSync } from "../../button/state/kritaBrushButtons";
import { ExactPageFrame } from "../../components/ExactPageFrame";
import { RailSurface } from "../../components/RailSurface";
import {
  beginProgramUnregistration,
  connectRunningLayoutPrograms,
  emitProgramSetupCommitted,
  finalizePanelDeletion,
  finalizeProgramUnregistration,
  finalizeProgramRename,
  loadLayoutSnapshot,
  listPanelFolders,
  listPanelScriptFiles,
  listProgramFolders,
  PROGRAM_SETUP_COMMITTED_EVENT,
  preparePanelDeletion,
  renamePanelFolder,
  recoverProgramRename,
  rollbackProgramUnregistration,
  rollbackPanelDeletion,
  saveLayoutSnapshot,
  showOpenLayoutDialog,
  showSaveLayoutDialog,
  type PanelScriptFileRecord,
  type ProgramSetupCommittedEvent
} from "../../lib/programRails";
import {
  readLastMainPageLayoutDirectory,
  readProgramGroupWindows,
  readRegisteredLayoutWindow,
  writeLastMainPageLayoutDirectory,
  writeLastSavedMainPageLayoutDirectory
} from "../../lib/layoutSnapshots";
import {
  readLastLayoutPath,
  readStartupSettings,
  writeLastLayoutPath,
  writeStartupSettings,
  type StartupSettings
} from "../../lib/startupSettings";
import {
  closeInstalledPageWindow,
  openAddPanelWindow,
  openAddProgramWindow,
  openUpdateBlenderWindow,
  openBindsWindow,
  openInstalledPageWindow,
  openMacroLabWindow,
  openThemeEditorWindow,
  resolveInstalledPageOpenDescriptor,
  type InstalledPageOpenDescriptor,
  reloadCurrentHostWindow
} from "../../lib/coreWindows";
import {
  buildButtonFanWindowLabel,
  buildButtonPopoutWindowLabel,
  closeButtonFanWindow,
  isButtonProgramGroupWindowLabel,
  closeManagedButtonWindow,
  closeButtonPopoutWindow,
  findProgramGroupWindowLabelFor,
  hideShownProgramGroupEntry,
  openButtonEditorWindow,
  openButtonFanWindow,
  openButtonPopoutWindow,
  openButtonProgramGroupWindow,
  programGroupEntryWindowLabel,
  toggleButtonPopoutWindow
} from "../../button/windows/buttonWindows";
import { isUsableButtonWindowBounds } from "../../button/windows/buttonWindowGeometry";
import {
  bootstrapButtonStateDocument,
  buttonSettingsFileExists,
  getButtonSettingsDirectory,
  loadButtonSettingsFile,
  loadButtonStateDocument,
  resolveButtonSettingsFilePath,
  runButtonStateBootstrapSequence,
  saveButtonStateDocument
} from "../../button/state/ButtonStateRepository";
import {
  removedInstalledPageOwnerIds,
  scopedInstalledPageOwnerIds
} from "../../button/state/installedPageLifecycle";
import {
  publishButtonCommit,
  publishButtonDraftToWindow,
  registerButtonDraftResponder,
  subscribeButtonDrafts,
  subscribeButtonRestingWindowBounds,
  subscribeButtonCommits
} from "../../button/state/ButtonDraftBus";
import { cloneButtonDocument } from "../../button/state/buttonDefaults";
import {
  applyPanelPopoutPreset, availablePanelPopoutPresetsForPanel,
  panelPopoutPresetFromPath, panelPopoutPresetPath
} from "../../button/state/buttonPanelPopoutPresets";
import {
  buildQuickDefaultFanDocument,
  ensureDefaultPanelPopout,
  ensureRegularPopout,
  removeOwnedButtonGraph
} from "../../button/state/buttonDocumentOperations";
import {
  applyButtonSettingsFile,
  buildTransientButtonPopoutSettingsDocument,
  buildButtonSettingsFile
} from "../../button/state/buttonSettingsFile";
import { findPanelOwnerButton, resolvePanelOwnerMainPlacement } from "../../button/state/panelOwnerButtonOperations";
import { getButtonDefaultPopoutChoice } from "../../button/state/buttonDefaultPopout";
import { BUTTON_FAN_STYLE_CATALOG, resolveButtonFanStyle } from "../../button/fan/buttonFanMotion";
import { DEFAULT_BUTTON_FAN_DIRECTION, resolveButtonFanExpansionDirection, type ButtonFanExpansionDirection } from "../../button/fan/buttonFanDirection";
import { loadMainPageButtonBootstrap } from "../../button/state/mainPageButtonBootstrap";
import {
  removePanelButtonDocumentScope,
  removeProgramButtonDocumentScope,
  renamePanelButtonDocumentScope
} from "../../button/state/buttonDocumentScopeOperations";
import {
  executeButtonRecord,
  resolveButtonPressEventPlan
} from "../../button/runtime/ButtonRuntimeAdapter";
import {
  ownerButtonIdFromHotkeyPayload,
  resolveToolSetOwnerActivationTarget,
  TOOL_SET_OWNER_HOTKEY_EVENT,
  type ToolSetOwnerHotkeyPayload
} from "../../button/runtime/toolSetOwnerHotkeyBridge";
import type {
  ButtonRecord as CanonicalButtonRecord,
  ButtonSourceIdentity,
  ButtonStateDocument,
  ToolSetButtonPopoutUnit
} from "../../button/types";
import {
  listFrontendPanelMacros,
  MACRO_PANEL_CHANGED_EVENT,
  runFrontendMacro
} from "../../lib/macros";
import {
  readMotionSettings,
  subscribeMotionSettings,
  type MotionSettings
} from "../../lib/motionSettings";
import { showOpenFileDialog } from "../../lib/tauri";
// The default Main look; the theme runtime normally sets the background before the first paint matters.
import mainBackground from "../../assets/backgrounds/shrubland-australian-gravel-base-faint-shadow.webp";
import type { FlowCellBounds, LayoutSnapshot, LayoutSnapshotWindow, LayoutSnapshotWindowMode } from "../../types";
import type { ButtonProgramGroupWindowEntry } from "../../lib/windowContext";
import {
  buttonSpacingPixelsFromMillimeters,
  orderButtonRectsByVisualRows
} from "../../button/geometry/buttonGeometry";
import {
  buildButtonsSurfaceButtons,
  buildPanelRailButtons,
  buildProgramRailButtons,
  MAIN_PAGE_BASE_OFFSET,
  page,
  pageFrame,
  PANEL_BUTTON_GAP,
  panelButtonViewport,
  rails,
  staticButtons,
  type ButtonRecord
} from "./mainLayout";
import { MainButtonHost, MainControlHost } from "./MainButtonHost";
import WindowsSetup from "../program-setup/WindowsSetup";
import {
  resolveFlowCellMainPageButtonLayout,
  resolveFlowCellMainPagePopLook,
  resolveFlowCellMainPagePresentation,
  setFlowCellMainPageProgramButtonLabel
} from "../../button/state/mainPageButtonOperations";
import "./mainPage.css";

type ButtonContextMenuState = {
  buttonId: string;
  x: number;
  y: number;
  hasEditableInputs?: boolean;
};

type FanSetupMenuState = {
  left: number;
  top: number;
};

type MacroPanelChangedPayload = {
  programName?: string;
  panelName?: string;
};

// Five 44px actions, four 6px gaps, plus 6px padding and 1px borders.
const BUTTON_CONTEXT_MENU_WIDTH = 234;
const BUTTON_CONTEXT_MENU_HEIGHT = 258;
const BUTTON_CONTEXT_MENU_MARGIN = 8;
const BUTTON_STATE_MUTATION_ATTEMPTS = 3;
const MAIN_FAN_DIRECTIONS: ReadonlyArray<{ id: ButtonFanExpansionDirection; name: string }> = [
  { id: "left", name: "Left" }, { id: "right", name: "Right" },
  { id: "top", name: "Top" }, { id: "bottom", name: "Bottom" }
];
// Version 7 marks bounds stored in physical desktop pixels, captured exactly
// as the window sits on its monitor and restored verbatim (position first,
// then size — see applyWindowBounds / windowing's applyWindowPlacement).
const LAYOUT_SNAPSHOT_VERSION = 11;


function layoutMonitorKeyForWorkArea(workArea: { position: { x: number; y: number }; size: { width: number; height: number } }): string {
  return [workArea.position.x, workArea.position.y, workArea.size.width, workArea.size.height].join(":");
}

async function resolveLayoutMonitorKey(bounds: FlowCellBounds): Promise<string> {
  const monitor = await monitorFromPoint(
    bounds.Left + bounds.Width / 2,
    bounds.Top + bounds.Height / 2
  ).catch(() => null);
  if (monitor) return layoutMonitorKeyForWorkArea(monitor.workArea);
  const monitors = await availableMonitors().catch(() => []);
  const first = monitors[0];
  return first ? layoutMonitorKeyForWorkArea(first.workArea) : "unknown";
}

interface MainLastPopChoice {
  path: string;
  choiceId: string;
}

interface MainPopDraftSession {
  document: ButtonStateDocument;
  cleanups: Array<() => void>;
  windowCleanupRegistered: boolean;
}

interface MainPopOpenOptions {
  closeControlOffset?: { x: number; y: number };
  programName?: string;
  panelName?: string;
  bounds?: FlowCellBounds;
  displayMode?: "collapsed" | "expanded";
  reveal?: boolean;
  toggle?: boolean;
  toolSetOwnerButtonId?: string;
  /** Load Layout closed every earlier window, so the Pop starts a new draft session. */
  freshSession?: boolean;
}

interface SettingsBackedPopoutRestoreDescriptor {
  document: ButtonStateDocument;
  choice: MainLastPopChoice;
  panelOwnerButtonId: string;
  toolSetOwnerButtonId?: string;
}

function mainPopDraftSessionId(panelOwnerButtonId: string, choiceId: string): string {
  return `main-open-pop:${panelOwnerButtonId}:${choiceId}`;
}

function stableMainPopChoiceId(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

async function loadMainPopSettingsFile(
  document: ButtonStateDocument, path: string, programName: string, panelName: string,
  toolSetOwnerButtonId?: string
) {
  const preset = panelPopoutPresetFromPath(path);
  if (!preset) {
    const file = await loadButtonSettingsFile(path);
    if (!toolSetOwnerButtonId) return file;
    const owner = document.buttons[toolSetOwnerButtonId];
    const unit = Object.values(document.popoutUnits).find((candidate) =>
      candidate.kind === "tool-set" && candidate.ownerButtonId === toolSetOwnerButtonId && !candidate.templateUnitId);
    if (owner?.role !== "tool-set-owner" || !unit ||
        !sourceIdentityMatchesFolderScope(owner.sourceIdentity, programName, panelName)) {
      throw new Error("The selected Tool Set is no longer installed in this panel.");
    }
    if (file.behavior.kind === "tool-set-popout" && file.behavior.ownerButtonId === owner.id) return file;
    const mapped = applyButtonSettingsFile(document, unit.surfaceId, file, { programName, panelName });
    return buildButtonSettingsFile(mapped, unit.surfaceId, { programName, panelName });
  }
  if (toolSetOwnerButtonId) throw new Error("A Tool Set default requires a Tool Set settings file.");
  if (!availablePanelPopoutPresetsForPanel(document, programName, panelName).some((entry) => entry.id === preset)) {
    throw new Error("The selected panel no longer has the complete Collections preset's scripts.");
  }
  const next = cloneButtonDocument(document);
  const button = Object.values(next.buttons).find((candidate) => candidate.role === "single-script" &&
    sourceIdentityMatchesFolderScope(candidate.sourceIdentity, programName, panelName));
  if (!button) throw new Error("The Collections preset's scripts are not installed.");
  const unit = ensureDefaultPanelPopout(next, button.id, { resetLayout: true });
  if (!applyPanelPopoutPreset(next, unit, preset)) throw new Error("The Collections preset's scripts no longer match.");
  return buildButtonSettingsFile(next, unit.surfaceId, { programName, panelName });
}

function applyMainPanelFanStyle(
  document: ButtonStateDocument, programName: string, panelName: string, styleId: string,
  direction: ButtonFanExpansionDirection = DEFAULT_BUTTON_FAN_DIRECTION
): boolean {
  const style = resolveButtonFanStyle(styleId);
  if (!style) throw new Error("The selected Fan style is no longer available.");
  const owner = findPanelOwnerButton(document, programName, panelName);
  if (!owner) throw new Error("The selected panel has no canonical panel-owner Button.");
  let changed = owner.metadata.panelFanMotionStyle !== style.id || owner.metadata.panelFanDirection !== direction;
  owner.metadata.panelFanMotionStyle = style.id;
  owner.metadata.panelFanDirection = direction;
  for (const setup of Object.values(document.fanSetups)) {
    if (!areFolderNamesEqual(setup.programName, programName) || !areFolderNamesEqual(setup.panelName, panelName)) continue;
    const animation = { ...setup.animation, ...style.animation };
    if (Object.entries(animation).some(([key, value]) => Reflect.get(setup.animation, key) !== value)) changed = true;
    setup.animation = animation;
  }
  for (const unit of Object.values(document.popoutUnits)) {
    const identities = unit.kind === "tool-set"
      ? [document.buttons[unit.ownerButtonId]?.sourceIdentity]
      : unit.memberSourceIdentities;
    if (!identities.length || !identities.every((identity) => sourceIdentityMatchesFolderScope(identity, programName, panelName))) continue;
    const animation = { durationMs: 180, easing: "ease-out", staggerMs: 30, ...unit.fanAnimation, ...style.animation };
    if (!unit.fanAnimation || Object.entries(animation).some(([key, value]) => Reflect.get(unit.fanAnimation!, key) !== value)) changed = true;
    unit.fanAnimation = animation;
  }
  return changed;
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type ButtonStateMutationResult = boolean | {
  changed: boolean;
  uninstallOwnerButtonIds?: readonly string[];
};

async function commitButtonStateMutationWithRetry(
  mutate: (document: ButtonStateDocument) => ButtonStateMutationResult,
  programRenameToken?: string
): Promise<ButtonStateDocument> {
  let current = await loadButtonStateDocument();
  for (let attempt = 0; attempt < BUTTON_STATE_MUTATION_ATTEMPTS; attempt += 1) {
    const draft = cloneButtonDocument(current);
    const result = mutate(draft);
    const changed = typeof result === "boolean" ? result : result.changed;
    const uninstallOwnerButtonIds = typeof result === "boolean"
      ? []
      : result.uninstallOwnerButtonIds ?? [];
    if (!changed) {
      if (programRenameToken) await finalizeProgramRename(programRenameToken);
      return current;
    }
    let saved: ButtonStateDocument;
    try {
      saved = await saveButtonStateDocument(
        draft,
        current.revision,
        uninstallOwnerButtonIds,
        undefined,
        programRenameToken
      );
    } catch (error) {
      const latest = await loadButtonStateDocument();
      const verificationDraft = cloneButtonDocument(latest);
      const verificationResult = mutate(verificationDraft);
      const mutationAlreadyApplied = typeof verificationResult === "boolean"
        ? !verificationResult
        : !verificationResult.changed;
      if (mutationAlreadyApplied) {
        if (programRenameToken) await recoverProgramRename(programRenameToken);
        return latest;
      }
      if (
        attempt < BUTTON_STATE_MUTATION_ATTEMPTS - 1 &&
        latest.revision !== current.revision
      ) {
        current = latest;
        continue;
      }
      throw error;
    }
    try {
      await publishButtonCommit(saved);
    } catch (error) {
      console.error(
        "Canonical Button state was saved, but its cross-window commit event failed.",
        error
      );
    }
    return saved;
  }
  return current;
}

async function closePanelOwnerFanWindows(ownerButtonIds: readonly string[]): Promise<void> {
  await Promise.all(
    [...new Set(ownerButtonIds)].map((ownerButtonId) => closeButtonFanWindow(ownerButtonId))
  );
}

async function closeRemovedButtonWindows(
  previous: ButtonStateDocument,
  next: ButtonStateDocument
): Promise<void> {
  const operations: Promise<void>[] = [];
  for (const unit of Object.values(previous.popoutUnits)) {
    if (next.popoutUnits[unit.id]) continue;
    operations.push(closeButtonPopoutWindow({
      popoutUnitId: unit.id,
      ownerButtonId: unit.kind === "tool-set" ? unit.ownerButtonId : undefined
    }));
  }
  const removedFanOwnerIds = Object.values(previous.fanSetups)
    .filter((setup) => !next.fanSetups[setup.id])
    .map((setup) => setup.panelOwnerButtonId);
  operations.push(...[...new Set(removedFanOwnerIds)].map(closeButtonFanWindow));
  operations.push(...removedInstalledPageOwnerIds(previous, next).map(closeInstalledPageWindow));
  await Promise.allSettled(operations);
}

function sourceIdentityMatchesFolderScope(
  identity: ButtonSourceIdentity | null,
  programName: string,
  panelName?: string
): boolean {
  return Boolean(
    identity &&
    areFolderNamesEqual(identity.displayProgramName, programName) &&
    (panelName === undefined || areFolderNamesEqual(identity.displayPanelName, panelName))
  );
}

type CanonicalRenameScope = {
  programName: string;
  panelName?: string;
};

function canonicalButtonMatchesRenameScope(
  button: CanonicalButtonRecord,
  scope: CanonicalRenameScope
): boolean {
  if (
    button.role !== "tool-set-child" &&
    sourceIdentityMatchesFolderScope(
      button.sourceIdentity,
      scope.programName,
      scope.panelName
    )
  ) {
    return true;
  }
  return Boolean(
    button.role === "panel-owner" &&
    typeof button.metadata.programName === "string" &&
    areFolderNamesEqual(button.metadata.programName, scope.programName) &&
    (scope.panelName === undefined || (
      typeof button.metadata.panelName === "string" &&
      areFolderNamesEqual(button.metadata.panelName, scope.panelName)
    ))
  );
}

function folderNamesMatchExactly(left: string, right: string): boolean {
  return left.normalize("NFC").trim() === right.normalize("NFC").trim();
}

function canonicalButtonMatchesRenameScopeExactly(
  button: CanonicalButtonRecord,
  scope: CanonicalRenameScope
): boolean {
  if (
    button.role !== "tool-set-child" &&
    button.sourceIdentity &&
    folderNamesMatchExactly(button.sourceIdentity.displayProgramName, scope.programName) &&
    (scope.panelName === undefined ||
      folderNamesMatchExactly(button.sourceIdentity.displayPanelName, scope.panelName))
  ) {
    return true;
  }
  return Boolean(
    button.role === "panel-owner" &&
    typeof button.metadata.programName === "string" &&
    folderNamesMatchExactly(button.metadata.programName, scope.programName) &&
    (scope.panelName === undefined || (
      typeof button.metadata.panelName === "string" &&
      folderNamesMatchExactly(button.metadata.panelName, scope.panelName)
    ))
  );
}

function collectCanonicalRenameButtonIds(
  document: ButtonStateDocument,
  scope: CanonicalRenameScope
): string[] {
  return Object.values(document.buttons)
    .filter((button) => canonicalButtonMatchesRenameScope(button, scope))
    .map((button) => button.id)
    .sort();
}

function canonicalRenameWasPersisted(
  document: ButtonStateDocument,
  buttonIds: readonly string[],
  previousScope: CanonicalRenameScope,
  nextScope: CanonicalRenameScope
): boolean {
  const caseOnlyProgramRename =
    areFolderNamesEqual(previousScope.programName, nextScope.programName) &&
    !folderNamesMatchExactly(previousScope.programName, nextScope.programName);
  const caseOnlyPanelRename =
    previousScope.panelName !== undefined &&
    nextScope.panelName !== undefined &&
    areFolderNamesEqual(previousScope.panelName, nextScope.panelName) &&
    !folderNamesMatchExactly(previousScope.panelName, nextScope.panelName);
  const matchesSide = caseOnlyProgramRename || caseOnlyPanelRename
    ? canonicalButtonMatchesRenameScopeExactly
    : canonicalButtonMatchesRenameScope;
  const trackedButtonsMigratedOrRemoved = buttonIds.every((buttonId) => {
    const button = document.buttons[buttonId];
    return !button || matchesSide(button, nextScope);
  });
  const previousScopeRemains = Object.values(document.buttons).some((button) =>
    matchesSide(button, previousScope)
  );
  return trackedButtonsMigratedOrRemoved && !previousScopeRemains;
}

async function recoverCanonicalRenameOrRollback(
  error: unknown,
  args: {
    affectedButtonIds: readonly string[];
    previousScope: CanonicalRenameScope;
    nextScope: CanonicalRenameScope;
    rollback: () => Promise<unknown>;
    recoverCommitted?: () => Promise<unknown>;
    label: string;
  }
): Promise<ButtonStateDocument> {
  let latest: ButtonStateDocument;
  try {
    latest = await loadButtonStateDocument();
  } catch (verificationError) {
    throw new Error(
      `${formatErrorMessage(error)}\n\nThe canonical Button state could not be verified, so the ${args.label} rename was retained to avoid an unsafe rollback. Verification also failed: ${formatErrorMessage(verificationError)}`
    );
  }
  if (canonicalRenameWasPersisted(
    latest,
    args.affectedButtonIds,
    args.previousScope,
    args.nextScope
  )) {
    if (args.recoverCommitted) await args.recoverCommitted();
    return latest;
  }
  try {
    await args.rollback();
  } catch (rollbackError) {
    throw new Error(
      `${formatErrorMessage(error)}\n\nThe canonical Button update failed and the ${args.label} rename could not be rolled back: ${formatErrorMessage(rollbackError)}`
    );
  }
  throw error;
}

async function closeRenamedButtonWindows(
  document: ButtonStateDocument,
  programName: string,
  panelName?: string
): Promise<void> {
  const operations: Promise<void>[] = [];
  for (const unit of Object.values(document.popoutUnits)) {
    const belongsToScope = unit.kind === "regular"
      ? unit.memberSourceIdentities.some((identity) =>
          sourceIdentityMatchesFolderScope(identity, programName, panelName)
        )
      : sourceIdentityMatchesFolderScope(
          document.buttons[unit.ownerButtonId]?.sourceIdentity ?? null,
          programName,
          panelName
        );
    if (!belongsToScope) continue;
    operations.push(closeButtonPopoutWindow({
      popoutUnitId: unit.id,
      ownerButtonId: unit.kind === "tool-set" ? unit.ownerButtonId : undefined
    }));
  }
  const fanOwnerIds = Object.values(document.fanSetups)
    .filter((setup) =>
      areFolderNamesEqual(setup.programName, programName) &&
      (panelName === undefined || areFolderNamesEqual(setup.panelName, panelName))
    )
    .map((setup) => setup.panelOwnerButtonId);
  operations.push(...[...new Set(fanOwnerIds)].map(closeButtonFanWindow));
  operations.push(...scopedInstalledPageOwnerIds(document, programName, panelName).map(closeInstalledPageWindow));
  await Promise.allSettled(operations);
}

function clampContextMenuPosition(x: number, y: number) {
  if (typeof window === "undefined") {
    return { x, y };
  }

  return {
    x: Math.max(
      BUTTON_CONTEXT_MENU_MARGIN,
      Math.min(x, window.innerWidth - BUTTON_CONTEXT_MENU_WIDTH - BUTTON_CONTEXT_MENU_MARGIN)
    ),
    y: Math.max(
      BUTTON_CONTEXT_MENU_MARGIN,
      Math.min(y, window.innerHeight - BUTTON_CONTEXT_MENU_HEIGHT - BUTTON_CONTEXT_MENU_MARGIN)
    )
  };
}

function serializeDomRect(node: Element | null): Record<string, number> | null {
  if (!(node instanceof Element)) {
    return null;
  }

  const rect = node.getBoundingClientRect();
  return {
    left: Number(rect.left.toFixed(3)),
    top: Number(rect.top.toFixed(3)),
    width: Number(rect.width.toFixed(3)),
    height: Number(rect.height.toFixed(3)),
    right: Number(rect.right.toFixed(3)),
    bottom: Number(rect.bottom.toFixed(3))
  };
}

function serializeButtonLayoutRect(button: ButtonRecord | null | undefined) {
  if (!button) {
    return null;
  }

  return {
    x: button.x,
    y: button.y,
    width: button.width,
    height: button.height
  };
}

function isToolSetRecord(record: PanelScriptFileRecord | null | undefined): boolean {
  return Boolean(record && (record.children?.length ?? 0) > 0);
}

async function listPanelButtonRecords(
  programName: string,
  panelName: string
): Promise<PanelScriptFileRecord[]> {
  const [sources, macros] = await Promise.all([
    listPanelScriptFiles(programName, panelName),
    listFrontendPanelMacros(programName, panelName)
  ]);
  return [
    ...sources,
    ...macros.map((macro) => ({
      fileName: `macro:${macro.id}`,
      label: macro.label,
      tooltip: `Run the saved '${macro.label}' macro.`,
      kind: "macro",
      macroId: macro.id
    }))
  ].sort((left, right) => left.label.localeCompare(right.label));
}

function canonicalButtonSourceKey(programName: string, panelName: string, fileName: string): string {
  return [programName, panelName, fileName]
    .map((value) => value.trim().normalize("NFKC").toLocaleLowerCase("en-US"))
    .join("\u001f");
}

function canonicalProgramPanelKey(programName: string, panelName: string): string {
  return [programName, panelName]
    .map((value) => value.trim().normalize("NFKC").toLocaleLowerCase("en-US"))
    .join("\u001f");
}

function canonicalPanelSourceInventorySignature(
  document: ButtonStateDocument,
  programName: string,
  panelName: string
): string {
  const childIdsByOwner = new Map<string, string[]>();
  for (const button of Object.values(document.buttons)) {
    if (!button.toolSetParentId) continue;
    const childIds = childIdsByOwner.get(button.toolSetParentId) ?? [];
    childIds.push(button.id);
    childIdsByOwner.set(button.toolSetParentId, childIds);
  }

  return JSON.stringify(
    Object.values(document.buttons)
      .flatMap((button) => {
        const identity = button.sourceIdentity;
        if (
          button.role === "tool-set-child" ||
          !identity ||
          !areFolderNamesEqual(identity.displayProgramName, programName) ||
          !areFolderNamesEqual(identity.displayPanelName, panelName)
        ) {
          return [];
        }
        return [{
          id: button.id,
          role: button.role,
          fileName: identity.displayFileName,
          childIds: [...(childIdsByOwner.get(button.id) ?? [])].sort()
        }];
      })
      .sort((left, right) => left.id.localeCompare(right.id))
  );
}

function isPanelScriptButtonAction(actionId: string): boolean {
  return actionId === "run-panel-script" || actionId === "run-panel-macro";
}

function needsSelectedProgramConnection(actionId: string): boolean {
  return isPanelScriptButtonAction(actionId) || [
    "pop-panel-script", "open-panel-pop-file", "open-fan-setup-menu", "edit-fan-setups",
    "edit-button-layout", "toggle-all-panel-scripts", "delete-selected-panel-scripts"
  ].includes(actionId);
}

function resolveFolderSelection(
  names: readonly string[],
  preferredName: string | null | undefined
): string | null {
  if (preferredName) {
    const matchedName = names.find(
      (name) => name.localeCompare(preferredName, undefined, { sensitivity: "accent" }) === 0
    );
    if (matchedName) {
      return matchedName;
    }
  }

  return names[0] ?? null;
}

function areFolderNamesEqual(
  left: string | null | undefined,
  right: string | null | undefined
): boolean {
  return (
    typeof left === "string" &&
    typeof right === "string" &&
    left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0
  );
}

function buildSuggestedLayoutName(): string {
  const now = new Date();
  const stamp = [
    now.getFullYear().toString().padStart(4, "0"),
    (now.getMonth() + 1).toString().padStart(2, "0"),
    now.getDate().toString().padStart(2, "0"),
    "-",
    now.getHours().toString().padStart(2, "0"),
    now.getMinutes().toString().padStart(2, "0"),
    now.getSeconds().toString().padStart(2, "0")
  ].join("");
  return `layout-${stamp}.flowlayout.json`;
}

function getParentDirectory(path: string): string | null {
  const normalized = path.trim();
  if (!normalized) {
    return null;
  }

  const separatorIndex = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
  if (separatorIndex < 0) {
    return null;
  }

  if (separatorIndex === 0 || (separatorIndex === 2 && /^[a-z]:[\\/]/i.test(normalized))) {
    return normalized.slice(0, separatorIndex + 1);
  }

  return normalized.slice(0, separatorIndex);
}

// The page (rails and Buttons, in page coordinates) sits inside the window's frame: centered,
// unless a page-shaped base slab sets --flowcell-main-page-left/top (themeRuntime) so the base
// reaches just past the rails' shadows.
const MAIN_PAGE_CONTENT_STYLE: CSSProperties = {
  width: `${page.width}px`,
  height: `${page.height}px`,
  left: `var(--flowcell-main-page-left, ${(pageFrame.width - page.width) / 2}px)`,
  top: `var(--flowcell-main-page-top, ${(pageFrame.height - page.height) / 2}px)`
};

// The base picture masks the header layers too; it covers the whole frame, so it is pinned there.
const MAIN_PAGE_BASE_MASK_STYLE: CSSProperties = {
  maskSize: `${pageFrame.width}px ${pageFrame.height}px`,
  maskPosition: `${-MAIN_PAGE_BASE_OFFSET.left}px ${-MAIN_PAGE_BASE_OFFSET.top}px`
};

function isValidFlowCellBounds(bounds: FlowCellBounds | null | undefined): bounds is FlowCellBounds {
  return isUsableButtonWindowBounds(bounds);
}

type WindowBoundsTarget = Pick<TauriWindow, "outerPosition" | "innerSize">;

async function captureWindowBounds(target: WindowBoundsTarget): Promise<FlowCellBounds | null> {
  const [position, size] = await Promise.all([
    target.outerPosition().catch(() => null),
    target.innerSize().catch(() => null)
  ]);

  if (!position || !size) {
    return null;
  }

  const bounds = {
    Left: Number(position.x.toFixed(3)),
    Top: Number(position.y.toFixed(3)),
    Width: Number(size.width.toFixed(3)),
    Height: Number(size.height.toFixed(3))
  };
  return isValidFlowCellBounds(bounds) ? bounds : null;
}

export default function MainPage() {
  const mainMinimized = useMainMinimized();
  const mainScrollPositions = useRef(new Map<string, { top: number; left: number }>());
  useLayoutEffect(() => {
    if (mainMinimized) return;
    for (const element of document.querySelectorAll<HTMLElement>(".main-page [data-main-scroll-key]")) {
      const key = element.dataset.mainScrollKey;
      const position = key ? mainScrollPositions.current.get(key) : undefined;
      if (position) {
        element.scrollTop = position.top;
        element.scrollLeft = position.left;
      }
    }
  }, [mainMinimized]);
  const layoutActionPendingRef = useRef(false);
  const preferredPanelSelectionRef = useRef<string | null>(null);
  const preferredSelectedPanelScriptFileNamesRef = useRef<{
    programName: string;
    panelName: string;
    fileNames: string[];
  } | null>(null);
  const panelFolderLoadRequestRef = useRef(0);
  const panelScriptLoadRequestRef = useRef(0);
  const startupProgramLoadRequestRef = useRef(0);
  const [contextMenu, setContextMenu] = useState<ButtonContextMenuState | null>(null);
  const [panelPopMenu, setPanelPopMenu] = useState<FanSetupMenuState | null>(null);
  const [programNames, setProgramNames] = useState<string[]>([]);
  const [selectedProgramName, setSelectedProgramName] = useState<string | null>(null);
  const [panelNames, setPanelNames] = useState<string[]>([]);
  const [selectedPanelName, setSelectedPanelName] = useState<string | null>(null);
  const [panelScripts, setPanelScripts] = useState<PanelScriptFileRecord[]>([]);
  const [selectedPanelScriptFileNames, setSelectedPanelScriptFileNames] = useState<string[]>([]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isLayoutSaveOptionsOpen, setIsLayoutSaveOptionsOpen] = useState(false);
  const [pendingLayoutSnapshot, setPendingLayoutSnapshot] = useState<LayoutSnapshot | null>(null);
  const [pendingLayoutWindowKeys, setPendingLayoutWindowKeys] = useState<string[]>([]);
  const [pendingLayoutGroupMode, setPendingLayoutGroupMode] = useState<LayoutSnapshotWindowMode>("individual");
  const [isFanOptionsOpen, setIsFanOptionsOpen] = useState(false);
  const [pendingFanStyleId, setPendingFanStyleId] = useState<string | null>(null);
  const [pendingFanDirection, setPendingFanDirection] = useState<ButtonFanExpansionDirection>(DEFAULT_BUTTON_FAN_DIRECTION);
  const [fanStyleBusy, setFanStyleBusy] = useState(false);
  const [startupSettings, setStartupSettings] = useState<StartupSettings>(() =>
    readStartupSettings()
  );
  const [spaceDragActive, setSpaceDragActive] = useState(false);
  const [spaceDragging, setSpaceDragging] = useState(false);
  const [motionSettings, setMotionSettings] = useState<MotionSettings>(() =>
    readMotionSettings()
  );
  const [hoveredRailId, setHoveredRailId] = useState<string | null>(null);
  const [buttonDocument, setButtonDocument] = useState<ButtonStateDocument | null>(null);
  const [buttonBootstrapError, setButtonBootstrapError] = useState<string | null>(null);
  const [buttonBootstrapReady, setButtonBootstrapReady] = useState(false);
  const [windowsSetupComplete, setWindowsSetupComplete] = useState(false);
  const [mainWindowActive, setMainWindowActive] = useState(false);
  const [startupProgramsReady, setStartupProgramsReady] = useState(false);
  const [readyProgram, setReadyProgram] = useState<string | null>(null);
  const [programConnectionError, setProgramConnectionError] = useState<string | null>(null);
  const [programConnectionRetry, setProgramConnectionRetry] = useState(0);
  const [windowsSetupPending, setWindowsSetupPending] = useState(true);
  const [loadedNavigationScope, setLoadedNavigationScope] = useState<string | null>(null);
  const [mainRevealed, setMainRevealed] = useState(false);
  const mainKeyMaterialReady = useMainKeyMaterialReady();
  const navigationScope = canonicalProgramPanelKey(selectedProgramName ?? "", selectedPanelName ?? "");
  // Existing controls can be used while Windows tools are being prepared.
  useEffect(() => {
    if (buttonBootstrapReady && startupProgramsReady && mainKeyMaterialReady && loadedNavigationScope === navigationScope) {
      setMainRevealed(true);
    }
  }, [buttonBootstrapReady, startupProgramsReady, mainKeyMaterialReady, loadedNavigationScope, navigationScope]);
  const startupProgramPreparationRef = useRef<Promise<boolean> | null>(null);
  const pendingProgramConnectionsRef = useRef(new Map<string, Promise<void>>());
  const ensureProgramConnected = useCallback((programName: string): Promise<void> => {
    const key = programName.toLocaleLowerCase();
    const existing = pendingProgramConnectionsRef.current.get(key);
    if (existing) return existing;
    const pending = connectRunningLayoutPrograms([programName]).finally(() => {
      if (pendingProgramConnectionsRef.current.get(key) === pending) pendingProgramConnectionsRef.current.delete(key);
    });
    pendingProgramConnectionsRef.current.set(key, pending);
    return pending;
  }, []);
  const buttonDocumentRef = useRef<ButtonStateDocument | null>(null);
  const previousButtonDocumentRef = useRef<ButtonStateDocument | null>(null);
  const mainPopDraftSessionsRef = useRef<Map<string, MainPopDraftSession>>(new Map());
  const quickFanOpeningRef = useRef(false);
  const selectedProgramNameRef = useRef<string | null>(selectedProgramName);
  const selectedPanelNameRef = useRef<string | null>(selectedPanelName);
  selectedProgramNameRef.current = selectedProgramName;
  selectedPanelNameRef.current = selectedPanelName;

  useEffect(() => {
    if (!selectedProgramName) {
      setReadyProgram(null);
      setProgramConnectionError(null);
      return;
    }
    let cancelled = false;
    setReadyProgram(null);
    setProgramConnectionError(null);
    void ensureProgramConnected(selectedProgramName).then(() => {
      if (!cancelled) setReadyProgram(selectedProgramName);
    }).catch((error) => {
      if (!cancelled) setProgramConnectionError(formatErrorMessage(error));
    });
    return () => { cancelled = true; };
  }, [selectedProgramName, programConnectionRetry, ensureProgramConnected]);

  useEffect(() => () => {
    for (const session of mainPopDraftSessionsRef.current.values()) {
      session.cleanups.forEach((cleanup) => cleanup());
    }
    mainPopDraftSessionsRef.current.clear();
  }, []);

  useEffect(() => {
    let disposed = false;
    let stopCoordinator: (() => void) | null = null;
    void startButtonActivationStateCoordinator()
      .then((stop) => {
        if (disposed) stop();
        else stopCoordinator = stop;
      })
      .catch((error) => {
        console.error("Button activation state coordinator could not start.", error);
      });
    return () => {
      disposed = true;
      stopCoordinator?.();
    };
  }, []);

  const applyPanelScriptRecords = useCallback((
    programName: string,
    panelName: string,
    records: PanelScriptFileRecord[]
  ) => {
    setPanelScripts(records);
    setLoadedNavigationScope(canonicalProgramPanelKey(programName, panelName));
    const preferredSelection = preferredSelectedPanelScriptFileNamesRef.current;
    if (
      !preferredSelection ||
      !areFolderNamesEqual(preferredSelection.programName, programName) ||
      !areFolderNamesEqual(preferredSelection.panelName, panelName)
    ) {
      return;
    }
    preferredSelectedPanelScriptFileNamesRef.current = null;
    const selectableFileNames = new Set(records.map((record) => record.fileName));
    setSelectedPanelScriptFileNames(
      preferredSelection.fileNames.filter((fileName) => selectableFileNames.has(fileName))
    );
  }, []);
  const acceptButtonDocument = useCallback((document: ButtonStateDocument) => {
    const current = buttonDocumentRef.current;
    if (current && document.revision <= current.revision) return false;
    buttonDocumentRef.current = document;
    setButtonDocument(document);
    return true;
  }, []);
  const commitButtonDocumentMutation = useCallback(async (
    mutate: (document: ButtonStateDocument) => ButtonStateMutationResult,
    programRenameToken?: string
  ) => {
    const saved = await commitButtonStateMutationWithRetry(mutate, programRenameToken);
    acceptButtonDocument(saved);
    return saved;
  }, [acceptButtonDocument]);

  useEffect(() => {
    const previous = previousButtonDocumentRef.current;
    previousButtonDocumentRef.current = buttonDocument;
    if (!previous || !buttonDocument) return;
    void closeRemovedButtonWindows(previous, buttonDocument);
  }, [buttonDocument]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;

    const refreshPanelSourceRecords = (programName: string, panelName: string) => {
      const requestId = panelScriptLoadRequestRef.current + 1;
      panelScriptLoadRequestRef.current = requestId;
      void listPanelButtonRecords(programName, panelName)
        .then((records) => {
          if (
            disposed ||
            panelScriptLoadRequestRef.current !== requestId ||
            !areFolderNamesEqual(selectedProgramNameRef.current, programName) ||
            !areFolderNamesEqual(selectedPanelNameRef.current, panelName)
          ) {
            return;
          }
          applyPanelScriptRecords(programName, panelName, records);
        })
        .catch((error) => {
          if (disposed || panelScriptLoadRequestRef.current !== requestId) return;
          setLoadedNavigationScope(canonicalProgramPanelKey(programName, panelName));
          console.error(
            `Failed to refresh panel scripts for ${programName}/${panelName}.`,
            error
          );
        });
    };

    void (async () => {
      let retainedCanonicalDocument = false;
      let commitSubscriptionError: unknown | null = null;
      try {
        try {
          unlisten = await subscribeButtonCommits((document) => {
            if (disposed) return;
            const previous = buttonDocumentRef.current;
            const programName = selectedProgramNameRef.current;
            const panelName = selectedPanelNameRef.current;
            const sourceInventoryChanged = Boolean(
              programName &&
              panelName &&
              (
                !previous ||
                canonicalPanelSourceInventorySignature(previous, programName, panelName) !==
                  canonicalPanelSourceInventorySignature(document, programName, panelName)
              )
            );
            if (
              !acceptButtonDocument(document) ||
              !sourceInventoryChanged ||
              !programName ||
              !panelName
            ) {
              return;
            }

            refreshPanelSourceRecords(programName, panelName);
          });
        } catch (error) {
          commitSubscriptionError = error;
          console.error("Failed to subscribe to canonical Button commits.", error);
        }
        if (disposed) {
          unlisten?.();
          unlisten = null;
          return;
        }

        const sequence = await runButtonStateBootstrapSequence(
          loadButtonStateDocument,
          (initialDocument) => {
            if (disposed) return false;
            retainedCanonicalDocument = true;
            acceptButtonDocument(initialDocument);
            return true;
          },
          () => bootstrapButtonStateDocument()
        );
        if (disposed || sequence.cancelled) return;
        if (sequence.error) throw sequence.error;
        if (!sequence.bootstrapResult) return;

        const { document, changed } = sequence.bootstrapResult;
        if (disposed) return;
        const accepted = acceptButtonDocument(document);
        const programName = selectedProgramNameRef.current;
        const panelName = selectedPanelNameRef.current;
        if (programName && panelName) {
          refreshPanelSourceRecords(programName, panelName);
        }
        if (accepted && changed) {
          await publishButtonCommit(document).catch((error) => {
            console.error("Failed to publish bootstrapped Button state.", error);
          });
        }
        setButtonBootstrapError(commitSubscriptionError
          ? `FlowCell loaded the canonical Button document, but live Button updates are unavailable.\n\n${formatErrorMessage(commitSubscriptionError)}`
          : null
        );
        setButtonBootstrapReady(true);
      } catch (error) {
        if (!disposed) {
          if (retainedCanonicalDocument || buttonDocumentRef.current) {
            console.error("Failed to bootstrap canonical Button state.", error);
            setButtonBootstrapError(
              `FlowCell kept the last valid canonical Button document and its skins. ` +
              `Automatic Button source synchronization failed.\n\n${formatErrorMessage(error)}`
            );
            // Recovery already supplied a usable document. Optional source sync
            // must not block Windows setup or the program navigation behind it.
            setButtonBootstrapReady(true);
          } else {
            console.error("Failed to load canonical Button state.", error);
            setButtonBootstrapError(
              `FlowCell could not load the canonical Button document.\n\n${formatErrorMessage(error)}`
            );
          }
        }
      }
    })();

    return () => {
      disposed = true;
      unlisten?.();
      unlisten = null;
    };
  }, [acceptButtonDocument, applyPanelScriptRecords]);

  // Motion settings are edited in their own window and applied live here.
  useEffect(() => {
    if (!buttonDocument || buttonBootstrapError) return;
    return startKritaBrushButtonSync(error => {
      console.error("Saved Krita brush could not be added to FlowCell.", error);
      window.alert(`Your brush is saved in Krita, but its FlowCell Button is pending.\n\n${formatErrorMessage(error)}`);
    });
  }, [Boolean(buttonDocument), buttonBootstrapError]);

  useEffect(() => subscribeMotionSettings(setMotionSettings), []);

  // Rails are pointer-events:none (so buttons on top keep their clicks). Detect the
  // hovered rail by hit-testing the pointer against each rail rect — no clicks are
  // intercepted, and it works through the scaled page plane since rects are viewport.
  const handleRailHoverPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const { clientX, clientY } = event;
    let nextRailId: string | null = null;
    document.querySelectorAll<HTMLElement>(".rail-surface").forEach((node) => {
      if (nextRailId) {
        return;
      }
      const rect = node.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        nextRailId = node.dataset.railId ?? null;
      }
    });
    setHoveredRailId((current) => (current === nextRailId ? current : nextRailId));
  };

  // Frameless window: hold Space then drag to move it.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space") {
        return;
      }
      event.preventDefault();
      if (!event.repeat) {
        setSpaceDragActive(true);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") {
        return;
      }
      event.preventDefault();
      setSpaceDragActive(false);
      setSpaceDragging(false);
    };
    const handleBlur = () => {
      setSpaceDragActive(false);
      setSpaceDragging(false);
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("keyup", handleKeyUp, { capture: true });
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("keyup", handleKeyUp, { capture: true });
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  const handleMainShellPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !spaceDragActive) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setSpaceDragging(true);
    void getCurrentWindow()
      .startDragging()
      .catch(() => setSpaceDragging(false));
  };

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    const restoreCursorEvents = () => {
      void currentWindow.setIgnoreCursorEvents(false).catch(() => {});
    };

    restoreCursorEvents();
    window.addEventListener("focus", restoreCursorEvents);
    window.addEventListener("pointerenter", restoreCursorEvents);
    return () => {
      window.removeEventListener("focus", restoreCursorEvents);
      window.removeEventListener("pointerenter", restoreCursorEvents);
    };
  }, []);

  useEffect(() => {
    if (getCurrentWindow().label !== "main") return;
    const unlistenPromise = listen<ProgramSetupCommittedEvent>(
      PROGRAM_SETUP_COMMITTED_EVENT,
      (event) => {
        startupProgramLoadRequestRef.current += 1;
        void (async () => {
          const nextProgramNames = await listProgramFolders();
          const programName = resolveFolderSelection(nextProgramNames, event.payload.programName);
          const nextPanelNames = programName ? await listPanelFolders(programName) : [];
          const panelName = event.payload.panelName
            ? resolveFolderSelection(nextPanelNames, event.payload.panelName)
            : resolveFolderSelection(nextPanelNames, selectedPanelNameRef.current);
          preferredPanelSelectionRef.current = panelName;
          selectedProgramNameRef.current = programName;
          selectedPanelNameRef.current = panelName;
          setProgramNames(nextProgramNames);
          setSelectedProgramName(programName);
          setPanelNames(nextPanelNames);
          setSelectedPanelName(panelName);
        })().catch((error) => {
          console.error("Failed to refresh navigation after managed Program setup.", error);
        });
      }
    );
    return () => {
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!selectedProgramName) {
      panelFolderLoadRequestRef.current += 1;
      setPanelNames([]);
      preferredPanelSelectionRef.current = null;
      setSelectedPanelName(null);
      return;
    }

    let cancelled = false;
    const requestId = panelFolderLoadRequestRef.current + 1;
    panelFolderLoadRequestRef.current = requestId;
    const preferredPanelName = preferredPanelSelectionRef.current;
    setPanelNames([]);
    if (!preferredPanelName) {
      setSelectedPanelName(null);
    }

    void (async () => {
      try {
        const nextPanelNames = await listPanelFolders(selectedProgramName);
        if (cancelled || panelFolderLoadRequestRef.current !== requestId) {
          return;
        }

        // Panel folders are the navigation source of truth. Ordinary program
        // navigation must not wait on or mutate canonical Button-owner state.
        setPanelNames(nextPanelNames);
        if (!nextPanelNames.length) setLoadedNavigationScope(canonicalProgramPanelKey(selectedProgramName, ""));
        setSelectedPanelName((current) => {
          const resolved = resolveFolderSelection(
            nextPanelNames,
            preferredPanelName ?? current
          );
          if (preferredPanelSelectionRef.current === preferredPanelName) {
            preferredPanelSelectionRef.current = null;
          }
          return resolved;
        });
      } catch (error) {
        if (cancelled || panelFolderLoadRequestRef.current !== requestId) {
          return;
        }

        if (!selectedPanelNameRef.current) setLoadedNavigationScope(canonicalProgramPanelKey(selectedProgramName, ""));
        console.error(
          `Failed to load panel folders for ${selectedProgramName}.`,
          error
        );
        window.alert(
          `Panel folders failed to load.\n\n${formatErrorMessage(error)}`
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedProgramName]);

  useEffect(() => {
    if (!selectedProgramName || !selectedPanelName) {
      panelScriptLoadRequestRef.current += 1;
      preferredSelectedPanelScriptFileNamesRef.current = null;
      setPanelScripts([]);
      return;
    }

    let cancelled = false;
    const requestId = panelScriptLoadRequestRef.current + 1;
    panelScriptLoadRequestRef.current = requestId;

    void (async () => {
      try {
        const nextPanelScripts = await listPanelButtonRecords(selectedProgramName, selectedPanelName);
        if (cancelled || panelScriptLoadRequestRef.current !== requestId) {
          return;
        }

        applyPanelScriptRecords(selectedProgramName, selectedPanelName, nextPanelScripts);
      } catch (error) {
        if (cancelled || panelScriptLoadRequestRef.current !== requestId) {
          return;
        }

        setLoadedNavigationScope(canonicalProgramPanelKey(selectedProgramName, selectedPanelName));
        console.error(
          `Failed to load panel scripts for ${selectedProgramName}/${selectedPanelName}.`,
          error
        );
        window.alert(`Panel scripts failed to load.\n\n${formatErrorMessage(error)}`);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyPanelScriptRecords, selectedPanelName, selectedProgramName]);

  useEffect(() => {
    if (!selectedProgramName || !selectedPanelName) {
      return;
    }

    const unlistenPromise = listen<MacroPanelChangedPayload>(
      MACRO_PANEL_CHANGED_EVENT,
      (event) => {
        if (
          event.payload?.programName !== selectedProgramName ||
          event.payload?.panelName !== selectedPanelName
        ) {
          return;
        }

        const requestId = panelScriptLoadRequestRef.current + 1;
        panelScriptLoadRequestRef.current = requestId;
        void (async () => {
          try {
            const nextPanelScripts = await listPanelButtonRecords(
              selectedProgramName,
              selectedPanelName
            );
            if (
              panelScriptLoadRequestRef.current !== requestId ||
              !areFolderNamesEqual(selectedProgramNameRef.current, selectedProgramName) ||
              !areFolderNamesEqual(selectedPanelNameRef.current, selectedPanelName)
            ) {
              return;
            }
            applyPanelScriptRecords(selectedProgramName, selectedPanelName, nextPanelScripts);
          } catch (error) {
            if (panelScriptLoadRequestRef.current !== requestId) return;
            setLoadedNavigationScope(canonicalProgramPanelKey(selectedProgramName, selectedPanelName));
            console.error(
              `Failed to refresh macro panel scripts for ${selectedProgramName}/${selectedPanelName}.`,
              error
            );
          }
        })();
      }
    );

    return () => {
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [applyPanelScriptRecords, selectedPanelName, selectedProgramName]);

  const programRailButtons = useMemo(
    () => {
      const discovered = buildProgramRailButtons(programNames, selectedProgramName);
      const savedPrograms = discovered.flatMap((button) => {
        if (!button.folderName) return [];
        const presentation = resolveFlowCellMainPagePresentation(buttonDocument, button);
        return presentation ? [{ programName: button.folderName, rect: presentation.placement }] : [];
      });
      const footer = discovered.find((button) => button.actionId === "add-program-folder");
      const savedFooter = footer ? resolveFlowCellMainPagePresentation(buttonDocument, footer)?.placement : undefined;
      return buildProgramRailButtons(programNames, selectedProgramName, savedPrograms, savedFooter);
    },
    [buttonDocument, programNames, selectedProgramName]
  );

  const orderedPanelScripts = useMemo(
    () => {
      if (!buttonDocument || !selectedProgramName || !selectedPanelName) return panelScripts;
      const placementRank = (record: PanelScriptFileRecord) => {
        const button = Object.values(buttonDocument.buttons).find((candidate) => {
          const identity = candidate.sourceIdentity;
          return Boolean(identity && canonicalButtonSourceKey(
            identity.displayProgramName,
            identity.displayPanelName,
            identity.displayFileName
          ) === canonicalButtonSourceKey(selectedProgramName, selectedPanelName, record.fileName));
        });
        const placement = button && Object.values(buttonDocument.placements)
          .filter((candidate) => candidate.buttonId === button.id)
          .find((candidate) => {
            const kind = buttonDocument.surfaces[candidate.surfaceId]?.kind;
            return kind === "main" || kind === "panel";
          });
        return placement
          ? [placement.y, placement.x, placement.zIndex]
          : [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
      };
      return [...panelScripts].sort((left, right) => {
        const leftRank = placementRank(left);
        const rightRank = placementRank(right);
        return leftRank[0] - rightRank[0] || leftRank[1] - rightRank[1] ||
          leftRank[2] - rightRank[2] || left.label.localeCompare(right.label);
      });
    },
    [buttonDocument, panelScripts, selectedPanelName, selectedProgramName]
  );
  const canonicalButtonsBySource = useMemo(() => {
    const entries = new Map<string, CanonicalButtonRecord>();
    if (!buttonDocument) return entries;
    for (const button of Object.values(buttonDocument.buttons)) {
      const identity = button.sourceIdentity;
      if (!identity || button.role === "tool-set-child") continue;
      entries.set(
        canonicalButtonSourceKey(
          identity.displayProgramName,
          identity.displayPanelName,
          identity.displayFileName
        ),
        button
      );
    }
    return entries;
  }, [buttonDocument]);
  const canonicalPresentationsBySource = useMemo(() => {
    const entries = new Map<string, {
      button: CanonicalButtonRecord;
      placement: ButtonStateDocument["placements"][string];
      skin: ButtonStateDocument["skins"][string];
    }>();
    if (!buttonDocument) return entries;
    for (const button of Object.values(buttonDocument.buttons)) {
      const identity = button.sourceIdentity;
      if (!identity || button.role === "tool-set-child") continue;
      // Main draws a Button only from its own Main placement, never from another window's.
      const rank = (surfaceId: string) => {
        const kind = buttonDocument.surfaces[surfaceId]?.kind;
        return kind === "panel" ? 0 : kind === "main" ? 1 : null;
      };
      const placement = Object.values(buttonDocument.placements)
        .filter((candidate) => candidate.buttonId === button.id && rank(candidate.surfaceId) !== null)
        .sort((left, right) => rank(left.surfaceId)! - rank(right.surfaceId)! || left.id.localeCompare(right.id))[0];
      if (!placement) continue;
      const skin = buttonDocument.skins[placement.skinOverrideId ?? button.defaultSkinId];
      if (!skin) continue;
      entries.set(
        canonicalButtonSourceKey(
          identity.displayProgramName,
          identity.displayPanelName,
          identity.displayFileName
        ),
        { button, placement, skin }
      );
    }
    return entries;
  }, [buttonDocument]);
  const canonicalPanelOwnerPresentations = useMemo(() => {
    const byPanel = new Map<string, {
      button: CanonicalButtonRecord;
      placement: ButtonStateDocument["placements"][string];
      skin: ButtonStateDocument["skins"][string];
    }>();
    const byButtonId = new Map<string, {
      button: CanonicalButtonRecord;
      placement: ButtonStateDocument["placements"][string];
      skin: ButtonStateDocument["skins"][string];
    }>();
    if (!buttonDocument) return { byPanel, byButtonId };
    for (const button of Object.values(buttonDocument.buttons)) {
      if (button.role !== "panel-owner") continue;
      const programName = typeof button.metadata.programName === "string"
        ? button.metadata.programName.trim()
        : "";
      const panelName = typeof button.metadata.panelName === "string"
        ? button.metadata.panelName.trim()
        : "";
      if (!programName || !panelName) continue;
      const placement = resolvePanelOwnerMainPlacement(
        buttonDocument,
        programName,
        panelName
      );
      if (!placement || placement.buttonId !== button.id) continue;
      const skin = buttonDocument.skins[placement.skinOverrideId ?? button.defaultSkinId];
      if (!skin) continue;
      const presentation = { button, placement, skin };
      byPanel.set(canonicalProgramPanelKey(programName, panelName), presentation);
      byButtonId.set(button.id, presentation);
    }
    return { byPanel, byButtonId };
  }, [buttonDocument]);
  const resolvedPanelScripts = useMemo(
    () => {
      if (!selectedProgramName || !selectedPanelName) return [];
      return orderedPanelScripts.flatMap((record) => {
        const presentation = canonicalPresentationsBySource.get(
          canonicalButtonSourceKey(selectedProgramName, selectedPanelName, record.fileName)
        );
        if (!presentation) return [];
        return [{
          ...record,
          canonicalButtonId: presentation.button.id,
          label: presentation.button.label,
          tooltip: presentation.button.tooltip.trim() || record.tooltip?.trim(),
          canonicalPlacement: {
            x: presentation.placement.x,
            y: presentation.placement.y,
            width: presentation.placement.width,
            height: presentation.placement.height
          }
        }];
      });
    },
    [canonicalPresentationsBySource, orderedPanelScripts, selectedPanelName, selectedProgramName]
  );
  const selectablePanelScriptFileNames = useMemo(
    () => resolvedPanelScripts.map((record) => record.fileName),
    [resolvedPanelScripts]
  );
  const resolvedPanelScriptsByFileName = useMemo(
    () => new Map(resolvedPanelScripts.map((record) => [record.fileName, record])),
    [resolvedPanelScripts]
  );
  const selectedPanelScriptFileNameSet = useMemo(
    () => new Set(selectedPanelScriptFileNames),
    [selectedPanelScriptFileNames]
  );
  const allSelectablePanelScriptsSelected = useMemo(
    () =>
      selectablePanelScriptFileNames.length > 0 &&
      selectablePanelScriptFileNames.every((fileName) =>
        selectedPanelScriptFileNameSet.has(fileName)
      ),
    [selectablePanelScriptFileNames, selectedPanelScriptFileNameSet]
  );
  const deleteSelectedPanelScriptsDisabled = selectedPanelScriptFileNames.length === 0;
  const toggleAllPanelScriptsDisabled = selectablePanelScriptFileNames.length === 0;
  const selectedPanelScriptRecords = useMemo(
    () =>
      resolvedPanelScripts.filter((record) => selectedPanelScriptFileNameSet.has(record.fileName)),
    [resolvedPanelScripts, selectedPanelScriptFileNameSet]
  );
  const popControlsDisabled = !selectedProgramName || !selectedPanelName;
  const panelPopoutPresets = useMemo(() => buttonDocument && selectedProgramName && selectedPanelName
    ? availablePanelPopoutPresetsForPanel(buttonDocument, selectedProgramName, selectedPanelName) : [],
    [buttonDocument, selectedProgramName, selectedPanelName]);
  const fanMenuDisabled = !selectedProgramName || !selectedPanelName;
  const fanOptionsDisabled = !selectedProgramName || !selectedPanelName;
  const orderButtonDisabled =
    !selectedProgramName || !selectedPanelName || resolvedPanelScripts.length <= 1;
  useEffect(() => {
    setPanelPopMenu(null);
    setIsFanOptionsOpen(false);
    setPendingFanStyleId(null);
    setPendingFanDirection(DEFAULT_BUTTON_FAN_DIRECTION);
  }, [selectedPanelName, selectedProgramName]);

  useEffect(() => {
    const nextSelectableScriptFileNames = new Set(selectablePanelScriptFileNames);
    setSelectedPanelScriptFileNames((current) => {
      const next = current.filter((fileName) => nextSelectableScriptFileNames.has(fileName));
      return next.length === current.length ? current : next;
    });
  }, [selectablePanelScriptFileNames]);

  const panelRailButtons = useMemo(
    () => {
      const savedPanels = selectedProgramName
        ? panelNames.flatMap((panelName) => {
            const presentation = canonicalPanelOwnerPresentations.byPanel.get(
              canonicalProgramPanelKey(selectedProgramName, panelName)
            );
            return presentation ? [{ panelName, rect: presentation.placement }] : [];
          })
        : [];
      const footer = buildPanelRailButtons([], null).find((button) => button.actionId === "add-panel-folder");
      const savedFooter = footer ? resolveFlowCellMainPagePresentation(buttonDocument, footer)?.placement : undefined;
      return buildPanelRailButtons(panelNames, selectedPanelName, savedPanels, savedFooter).map((button) => {
        if (
          button.actionId !== "select-panel-folder" ||
          !button.folderName ||
          !selectedProgramName
        ) {
          return button;
        }
        const presentation = canonicalPanelOwnerPresentations.byPanel.get(
          canonicalProgramPanelKey(selectedProgramName, button.folderName)
        );
        if (!presentation) return button;
        return {
          ...button,
          id: presentation.button.id,
          x: presentation.placement.x,
          y: presentation.placement.y,
          width: presentation.placement.width,
          height: presentation.placement.height,
          label: presentation.button.label,
          tooltip: presentation.button.tooltip
        };
      });
    },
    [
      buttonDocument,
      canonicalPanelOwnerPresentations,
      panelNames,
      selectedPanelName,
      selectedProgramName
    ]
  );

  const baseButtons = useMemo(
    () => [
      ...staticButtons,
      ...programRailButtons,
      ...panelRailButtons,
      ...buildButtonsSurfaceButtons(
        resolvedPanelScripts,
        {
          selectedScriptFileNames: selectedPanelScriptFileNames,
          fanSelectionCount: selectedPanelScriptRecords.length,
          deleteSelectionDisabled: deleteSelectedPanelScriptsDisabled,
          selectAllDisabled: toggleAllPanelScriptsDisabled,
          allSelectableScriptsSelected: allSelectablePanelScriptsSelected,
          orderDisabled: orderButtonDisabled,
          popDisabled: popControlsDisabled,
          fanDisabled: fanMenuDisabled,
          fanOptionsDisabled
        }
      )
    ].map((button) => resolveFlowCellMainPageButtonLayout(buttonDocument, button)),
    [
      allSelectablePanelScriptsSelected,
      buttonDocument,
      deleteSelectedPanelScriptsDisabled,
      fanOptionsDisabled,
      fanMenuDisabled,
      orderButtonDisabled,
      panelRailButtons,
      popControlsDisabled,
      programRailButtons,
      selectedPanelName,
      selectedProgramName,
      selectedPanelScriptFileNames,
      selectedPanelScriptRecords.length,
      resolvedPanelScripts,
      toggleAllPanelScriptsDisabled
    ]
  );

  const allButtons = baseButtons;
  const topLeftActionButtons = useMemo(
    () => orderButtonRectsByVisualRows(allButtons.filter((button) => button.groupId === "top-left-actions")),
    [allButtons]
  );
  // Minimize, maximize and close wear the Pop control's saved skin and size (the Buttons Editor draws them the same way).
  const popLook = resolveFlowCellMainPagePopLook(buttonDocument);
  const topRightActionButtons = staticButtons.filter((button) => button.groupId === "top-right-actions")
    .map((button) => popLook ? { ...button, width: popLook.width, height: popLook.height } : button);
  const independentlyPositionedButtons = useMemo(
    () =>
      orderButtonRectsByVisualRows(allButtons.filter(
        (button) => !button.scriptFileName &&
          button.groupId !== "top-left-actions" && button.groupId !== "top-right-actions"
      )),
    [allButtons]
  );
  const resolvedButtonsById = useMemo(
    () => new Map(allButtons.map((button) => [button.id, button])),
    [allButtons]
  );
  const panelButtons = allButtons.filter((button) => button.scriptFileName);
  const panelViewport = panelButtonViewport(resolvedButtonsById.get("buttons-add-script")?.x);
  const contextMenuButton = contextMenu ? (resolvedButtonsById.get(contextMenu.buttonId) ?? null) : null;
  const isScriptContextMenu =
    contextMenuButton &&
    isPanelScriptButtonAction(contextMenuButton.actionId) &&
    Boolean(contextMenuButton.scriptFileName);
  const isProgramFolderContextMenu =
    contextMenuButton?.actionId === "select-program-folder" && Boolean(contextMenuButton.folderName);
  const isPanelFolderContextMenu =
    contextMenuButton?.actionId === "select-panel-folder" && Boolean(contextMenuButton.folderName);
  const contextBrushButton = contextMenuButton?.scriptFileName && selectedProgramName && selectedPanelName
    ? canonicalButtonsBySource.get(canonicalButtonSourceKey(selectedProgramName, selectedPanelName, contextMenuButton.scriptFileName))
    : undefined;

  const closeContextMenu = () => {
    setContextMenu(null);
  };

  const handleButtonContextMenu = (
    button: ButtonRecord,
    event: MouseEvent
  ) => {
    const isPanelScriptButton =
      isPanelScriptButtonAction(button.actionId) && Boolean(button.scriptFileName);
    const isFolderRailButton =
      (button.actionId === "select-program-folder" ||
        button.actionId === "select-panel-folder") &&
      button.folderName;

    if (!isPanelScriptButton && !isFolderRailButton) {
      return;
    }

    const nextPosition = clampContextMenuPosition(event.clientX, event.clientY);
    const nextMenu = {
      buttonId: button.id,
      x: nextPosition.x,
      y: nextPosition.y
    };
    setContextMenu(nextMenu);
    const canonical = button.scriptFileName && selectedProgramName && selectedPanelName
      ? canonicalButtonsBySource.get(canonicalButtonSourceKey(selectedProgramName, selectedPanelName, button.scriptFileName))
      : undefined;
    if (canonical) void hasEditableButtonInputs(canonical, buttonDocument ?? undefined).then((hasEditableInputs) => {
      setContextMenu((current) => current === nextMenu ? { ...current, hasEditableInputs } : current);
    }).catch((error) => console.error("Button inputs could not be inspected.", error));
  };

  const togglePanelScriptSelection = (fileName: string) => {
    setSelectedPanelScriptFileNames((current) =>
      current.includes(fileName)
        ? current.filter((candidate) => candidate !== fileName)
        : [...current, fileName]
    );
  };

  const handleRunPanelMacro = async (macroId: string) => {
    if (!macroId.trim()) {
      window.alert("This macro button is missing its macro id.");
      return;
    }

    try {
      await runFrontendMacro(macroId);
    } catch (error) {
      console.error(`Failed to run macro ${macroId}.`, error);
      window.alert(`Macro could not be run.\n\n${formatErrorMessage(error)}`);
    }
  };

  const closeManagedLayoutWindows = useCallback(async (
    closeUnregisteredWindows = false
  ) => {
    const currentWindow = getCurrentWindow();
    const openWindows = await WebviewWindow.getAll();
    await Promise.all(
      openWindows
        .filter((windowHandle) => windowHandle.label !== currentWindow.label)
        .map(async (windowHandle) => {
          if (isButtonProgramGroupWindowLabel(windowHandle.label)) {
            await closeManagedButtonWindow(windowHandle.label);
            return;
          }
          const registeredWindow = readRegisteredLayoutWindow(windowHandle.label);
          if (!registeredWindow) {
            if (closeUnregisteredWindows) {
              await windowHandle.close();
            }
            return;
          }
          if (registeredWindow.kind === "installed-page") {
            if (!registeredWindow.buttonOwnerId) {
              throw new Error(`Installed Page window "${windowHandle.label}" is missing its owner identity.`);
            }
            await closeInstalledPageWindow(registeredWindow.buttonOwnerId);
            return;
          }
          await closeManagedButtonWindow(windowHandle.label);
        })
    );
  }, []);

  useEffect(() => {
    const mainWindow = getCurrentWindow();
    if (mainWindow.label !== "main") {
      return;
    }

    let closeInProgress = false;
    let disposed = false;
    const unlistenPromise = mainWindow.onCloseRequested(async (event) => {
      event.preventDefault();
      if (closeInProgress) {
        return;
      }

      closeInProgress = true;
      try {
        await closeManagedLayoutWindows(true);
        await mainWindow.destroy();
      } catch (error) {
        if (!disposed) {
          console.error("Failed to close every FlowCell window.", error);
          window.alert(`FlowCell could not close every window.\n\n${formatErrorMessage(error)}`);
        }
      } finally {
        closeInProgress = false;
      }
    });
    void unlistenPromise.catch((error) => {
      if (!disposed) {
        console.error("Failed to register the FlowCell close-all handler.", error);
      }
    });

    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [closeManagedLayoutWindows]);

  const captureLayoutSnapshotState = async (windowMode: LayoutSnapshotWindowMode = "individual"): Promise<LayoutSnapshot> => {
    const currentWindow = getCurrentWindow();
    const managedWindows: LayoutSnapshotWindow[] = [];
    const openWindows = (await WebviewWindow.getAll()).sort((left, right) => left.label.localeCompare(right.label));
    const openLabels = new Set(openWindows.map((windowHandle) => windowHandle.label));

    const registeredProgramGroups = typeof readProgramGroupWindows === "function"
      ? readProgramGroupWindows() : [];
    for (const group of registeredProgramGroups) {
      if (!openLabels.has(group.windowLabel)) continue;
      for (const entry of group.entries) {
        // Closed by its toggle: it is not on screen, so the layout does not keep it.
        if (entry.hidden) continue;
        managedWindows.push({
          Kind: entry.kind,
          WindowMode: "program-monitor",
          ProgramName: entry.programName,
          PanelName: entry.panelName,
          ButtonPopoutUnitId: entry.popoutUnitId,
          ButtonFanSetupId: entry.fanSetupId,
          ButtonOwnerId: entry.ownerButtonId ?? entry.panelOwnerButtonId,
          ButtonDisplayMode: entry.kind === "button-popout" ? entry.displayMode : undefined,
          ButtonCloseControlOffset: entry.closeControlOffset,
          PanelOwnerButtonId: entry.settingsBacked?.panelOwnerButtonId,
          ButtonPopoutSettingsPath: entry.settingsBacked?.settingsPath,
          ButtonPopoutChoiceId: entry.settingsBacked?.choiceId,
          Bounds: entry.bounds
        });
      }
    }

    for (const windowHandle of openWindows) {
      if (windowHandle.label === currentWindow.label) {
        continue;
      }

      const registeredWindow = readRegisteredLayoutWindow(windowHandle.label);
      if (!registeredWindow) {
        continue;
      }

      const isFixedButtonCanvas =
        registeredWindow.kind === "button-popout" ||
        registeredWindow.kind === "button-fan";
      const liveNativeBounds = isFixedButtonCanvas
        ? null
        : await captureWindowBounds(windowHandle);
      const bounds = isFixedButtonCanvas
        ? isValidFlowCellBounds(registeredWindow.snapshotBounds)
          ? registeredWindow.snapshotBounds
          : null
        : isValidFlowCellBounds(liveNativeBounds)
          ? liveNativeBounds
          : isValidFlowCellBounds(registeredWindow.snapshotBounds)
            ? registeredWindow.snapshotBounds
            : null;
      if (!isValidFlowCellBounds(bounds)) {
        continue;
      }
      managedWindows.push({
        Kind: registeredWindow.kind,
        WindowMode: registeredWindow.kind === "button-popout" || registeredWindow.kind === "button-fan"
          ? windowMode === "program-monitor" ? "program-monitor" : "individual"
          : undefined,
        ProgramName: registeredWindow.programName,
        PanelName: registeredWindow.panelName,
        ButtonPopoutUnitId: registeredWindow.buttonPopoutUnitId,
        ButtonFanSetupId: registeredWindow.buttonFanSetupId,
        ButtonOwnerId: registeredWindow.buttonOwnerId,
        PanelOwnerButtonId: registeredWindow.panelOwnerButtonId,
        // Fan display mode is live palette geometry, not a persisted Fan layout field.
        ButtonDisplayMode: registeredWindow.kind === "button-popout"
          ? registeredWindow.buttonDisplayMode : undefined,
        ButtonCloseControlOffset: registeredWindow.buttonCloseControlOffset,
        ButtonPopoutSettingsPath: registeredWindow.buttonPopoutSettingsPath,
        ButtonPopoutChoiceId: registeredWindow.buttonPopoutChoiceId,
        InstalledPageFileName: registeredWindow.installedPageFileName,
        InstalledPageId: registeredWindow.installedPageId,
        Bounds: bounds
      });
    }

    return {
      SavedAt: new Date().toISOString(),
      Version: LAYOUT_SNAPSHOT_VERSION,
      LayoutKind: "FlowCellWindowLayout",
      Windows: managedWindows
    };
  };

  const restoreLayoutSnapshotState = async (snapshot: LayoutSnapshot, connectPrograms = true) => {
    const resolvedInstalledPages = new Map<LayoutSnapshotWindow, InstalledPageOpenDescriptor>();
    const resolvedSettingsBackedPopouts = new Map<
      LayoutSnapshotWindow,
      SettingsBackedPopoutRestoreDescriptor
    >();
    const groupedEntriesByKey = new Map<string, {
      programName: string;
      monitorKey: string;
      entries: ButtonProgramGroupWindowEntry[];
    }>();
    const groupedSnapshotEntries = new Set<LayoutSnapshotWindow>();
    // Pop-outs whose Button settings file was deleted stay closed; the rest of the layout still opens.
    const leftOutSnapshotEntries = new Set<LayoutSnapshotWindow>();
    const addProgramGroupEntry = async (entry: ButtonProgramGroupWindowEntry) => {
      const monitorKey = await resolveLayoutMonitorKey(entry.bounds);
      const key = `${entry.programName.normalize("NFC").trim().toLocaleLowerCase("en-US")}\u0000${monitorKey}`;
      const group = groupedEntriesByKey.get(key) ?? { programName: entry.programName, monitorKey, entries: [] };
      group.entries.push(entry);
      groupedEntriesByKey.set(key, group);
    };
    let settingsBackedCanonicalDocument: ButtonStateDocument | null = null;
    for (const windowEntry of snapshot.Windows) {
      if (!isValidFlowCellBounds(windowEntry.Bounds)) {
        throw new Error("The layout contains invalid managed-window bounds.");
      }
      if (
        windowEntry.Kind === "button-popout" &&
        (windowEntry.ButtonPopoutSettingsPath || windowEntry.ButtonPopoutChoiceId)
      ) {
        if (
          !windowEntry.ProgramName ||
          !windowEntry.PanelName ||
          !windowEntry.ButtonPopoutUnitId ||
          !windowEntry.PanelOwnerButtonId ||
          !windowEntry.ButtonPopoutSettingsPath ||
          !windowEntry.ButtonPopoutChoiceId
        ) {
          throw new Error("The layout contains an incomplete settings-backed Button Pop-out identity.");
        }
        settingsBackedCanonicalDocument ??= await loadButtonStateDocument();
        const panelOwnerPlacement = resolvePanelOwnerMainPlacement(
          settingsBackedCanonicalDocument,
          windowEntry.ProgramName,
          windowEntry.PanelName
        );
        if (
          !panelOwnerPlacement ||
          panelOwnerPlacement.buttonId !== windowEntry.PanelOwnerButtonId
        ) {
          throw new Error("The saved Button Pop-out no longer matches its panel owner.");
        }
        const settingsPath = await resolveButtonSettingsFilePath(
          windowEntry.ButtonPopoutSettingsPath,
          "pop-out",
          windowEntry.ProgramName,
          windowEntry.PanelName
        );
        if (!panelPopoutPresetFromPath(settingsPath) && !(await buttonSettingsFileExists(settingsPath))) {
          console.warn("Load Layout left this Pop-out closed: its Button settings file no longer exists.", settingsPath);
          leftOutSnapshotEntries.add(windowEntry);
          continue;
        }
        const savedOwner = windowEntry.ButtonOwnerId
          ? settingsBackedCanonicalDocument.buttons[windowEntry.ButtonOwnerId] : undefined;
        if (windowEntry.ButtonOwnerId && !savedOwner) {
          throw new Error("The saved Button Pop-out owner is no longer installed.");
        }
        const toolSetOwnerButtonId = savedOwner?.role === "tool-set-owner" ? savedOwner.id : undefined;
        const settingsFile = await loadMainPopSettingsFile(settingsBackedCanonicalDocument, settingsPath,
          windowEntry.ProgramName, windowEntry.PanelName, toolSetOwnerButtonId);
        const transient = buildTransientButtonPopoutSettingsDocument(
          settingsBackedCanonicalDocument,
          settingsFile,
          {
            programName: windowEntry.ProgramName,
            panelName: windowEntry.PanelName
          },
          windowEntry.ButtonPopoutChoiceId
        );
        if (transient.popoutUnitId !== windowEntry.ButtonPopoutUnitId) {
          throw new Error("The saved Button Pop-out no longer matches its selected settings file.");
        }
        resolvedSettingsBackedPopouts.set(windowEntry, {
          document: settingsBackedCanonicalDocument,
          choice: {
            path: settingsPath,
            choiceId: windowEntry.ButtonPopoutChoiceId
          },
          panelOwnerButtonId: windowEntry.PanelOwnerButtonId,
          toolSetOwnerButtonId
        });
        if (windowEntry.WindowMode === "program-monitor") {
          // Drawn inside its program window from Main's draft session; openMainPopChoice
          // below still starts that session and routes the open to the group.
          await addProgramGroupEntry({
            kind: "button-popout",
            programName: windowEntry.ProgramName,
            panelName: windowEntry.PanelName,
            popoutUnitId: transient.popoutUnitId,
            ownerButtonId: transient.document.popoutUnits[transient.popoutUnitId]?.ownerButtonId ?? undefined,
            displayMode: windowEntry.ButtonDisplayMode,
            bounds: windowEntry.Bounds,
            closeControlOffset: windowEntry.ButtonCloseControlOffset,
            settingsBacked: {
              draftSessionId: mainPopDraftSessionId(windowEntry.PanelOwnerButtonId, windowEntry.ButtonPopoutChoiceId),
              panelOwnerButtonId: windowEntry.PanelOwnerButtonId,
              settingsPath,
              choiceId: windowEntry.ButtonPopoutChoiceId
            }
          });
        }
        continue;
      }
      if (windowEntry.Kind !== "installed-page") {
        if (
          windowEntry.WindowMode === "program-monitor" &&
          (windowEntry.Kind === "button-popout" || windowEntry.Kind === "button-fan") &&
          windowEntry.ProgramName
        ) {
          await addProgramGroupEntry({
            kind: windowEntry.Kind,
            programName: windowEntry.ProgramName,
            panelName: windowEntry.PanelName,
            popoutUnitId: windowEntry.ButtonPopoutUnitId,
            ownerButtonId: windowEntry.ButtonOwnerId,
            fanSetupId: windowEntry.ButtonFanSetupId,
            panelOwnerButtonId: windowEntry.Kind === "button-fan" ? windowEntry.ButtonOwnerId : undefined,
            displayMode: windowEntry.ButtonDisplayMode,
            bounds: windowEntry.Bounds,
            closeControlOffset: windowEntry.ButtonCloseControlOffset
          });
          groupedSnapshotEntries.add(windowEntry);
        }
        continue;
      }
      if (
        !windowEntry.ButtonOwnerId ||
        !windowEntry.ProgramName ||
        !windowEntry.PanelName ||
        !windowEntry.InstalledPageFileName ||
        !windowEntry.InstalledPageId
      ) {
        throw new Error("The layout contains an incomplete installed Page identity.");
      }
      resolvedInstalledPages.set(windowEntry, await resolveInstalledPageOpenDescriptor({
        ownerButtonId: windowEntry.ButtonOwnerId,
        programName: windowEntry.ProgramName,
        panelName: windowEntry.PanelName,
        fileName: windowEntry.InstalledPageFileName,
        pageId: windowEntry.InstalledPageId
      }));
    }

    await closeManagedLayoutWindows();
    // A grouped unit draws inside its program window. Close any individual copy of it that
    // is still open (unregistered windows survive closeManagedLayoutWindows) so it is never
    // shown twice.
    for (const group of groupedEntriesByKey.values()) {
      for (const entry of group.entries) {
        const individualLabel = programGroupEntryWindowLabel(entry);
        if (individualLabel && await WebviewWindow.getByLabel(individualLabel)) {
          await closeManagedButtonWindow(individualLabel);
        }
      }
    }
    if (connectPrograms) {
      await connectRunningLayoutPrograms(
        [...new Set(snapshot.Windows.map((entry) => entry.ProgramName?.trim()).filter(
          (name): name is string => Boolean(name)
        ))]
      ).catch((error) => console.warn("Could not connect an open layout program.", error));
    }
    for (const group of groupedEntriesByKey.values()) {
      await openButtonProgramGroupWindow({
        context: {
          kind: "button-program-group",
          schemaVersion: 1,
          programName: group.programName,
          monitorKey: group.monitorKey,
          entries: group.entries
        },
        reveal: Boolean(false)
      });
    }
    for (const windowEntry of snapshot.Windows) {
      if (groupedSnapshotEntries.has(windowEntry) || leftOutSnapshotEntries.has(windowEntry)) continue;
      switch (windowEntry.Kind) {
        case "button-editor":
          await openButtonEditorWindow({
            programName: windowEntry.ProgramName,
            panelName: windowEntry.PanelName,
            bounds: windowEntry.Bounds
          });
          break;
        case "button-popout":
          {
            const settingsBackedDescriptor = resolvedSettingsBackedPopouts.get(windowEntry);
            if (settingsBackedDescriptor) {
              if (!windowEntry.ProgramName || !windowEntry.PanelName) {
                throw new Error("The saved settings-backed Button Pop-out is missing its panel identity.");
              }
              await openMainPopChoice(
                settingsBackedDescriptor.choice,
                settingsBackedDescriptor.document,
                settingsBackedDescriptor.panelOwnerButtonId,
                {
                  programName: windowEntry.ProgramName,
                  panelName: windowEntry.PanelName,
                  toolSetOwnerButtonId: settingsBackedDescriptor.toolSetOwnerButtonId,
                  bounds: windowEntry.Bounds,
                  displayMode: windowEntry.ButtonDisplayMode,
                  closeControlOffset: windowEntry.ButtonCloseControlOffset,
                  reveal: false,
                  freshSession: true
                }
              );
              break;
            }
          }
          if (windowEntry.ProgramName && windowEntry.ButtonPopoutUnitId) {
            await openButtonPopoutWindow({
              programName: windowEntry.ProgramName,
              panelName: windowEntry.PanelName,
              popoutUnitId: windowEntry.ButtonPopoutUnitId,
              ownerButtonId: windowEntry.ButtonOwnerId,
              displayMode: windowEntry.ButtonDisplayMode,
              closeControlOffset: windowEntry.ButtonCloseControlOffset,
              bounds: windowEntry.Bounds,
              reveal: false
            });
          }
          break;
        case "button-fan":
          if (
            windowEntry.ProgramName &&
            windowEntry.PanelName &&
            windowEntry.ButtonFanSetupId &&
            windowEntry.ButtonOwnerId
          ) {
            settingsBackedCanonicalDocument ??= await loadButtonStateDocument();
            if (!settingsBackedCanonicalDocument.fanSetups[windowEntry.ButtonFanSetupId]) break;
            await openButtonFanWindow({
              programName: windowEntry.ProgramName,
              panelName: windowEntry.PanelName,
              fanSetupId: windowEntry.ButtonFanSetupId,
              panelOwnerButtonId: windowEntry.ButtonOwnerId,
              collapsedBounds: windowEntry.Bounds,
              closeControlOffset: windowEntry.ButtonCloseControlOffset,
              reveal: false
            });
          }
          break;
        case "installed-page":
          if (
            windowEntry.ButtonOwnerId &&
            windowEntry.ProgramName &&
            windowEntry.PanelName &&
            windowEntry.InstalledPageFileName &&
            windowEntry.InstalledPageId
          ) {
            const descriptor = resolvedInstalledPages.get(windowEntry);
            if (!descriptor) {
              throw new Error("The installed Page was not resolved before layout restore.");
            }
            if (descriptor.themeContribution?.version === 1) {
              await openThemeEditorWindow({ target: windowEntry.ProgramName });
              break;
            }
            await openInstalledPageWindow({
              ownerButtonId: windowEntry.ButtonOwnerId,
              programName: windowEntry.ProgramName,
              panelName: windowEntry.PanelName,
              fileName: windowEntry.InstalledPageFileName,
              pageId: windowEntry.InstalledPageId,
              title: descriptor.window.title,
              width: descriptor.window.width,
              height: descriptor.window.height,
              minWidth: descriptor.window.minWidth,
              minHeight: descriptor.window.minHeight,
              alwaysOnTop: descriptor.window.alwaysOnTop,
              openOnHold: descriptor.window.openOnHold,
              frameless: descriptor.window.frameless,
              anchorToButton: descriptor.window.anchorToButton,
              bounds: windowEntry.Bounds
            });
          }
          break;
      }
    }
  };

  const handleSaveLayout = async () => {
    if (layoutActionPendingRef.current) {
      return;
    }

    layoutActionPendingRef.current = true;
    try {
      const snapshot = await captureLayoutSnapshotState("individual");
      const snapshotWindows = snapshot.Windows ?? [];
      if (typeof setPendingLayoutSnapshot !== "function") {
        const targetPath = await showSaveLayoutDialog(
          buildSuggestedLayoutName(),
          readLastMainPageLayoutDirectory() ?? undefined
        );
        if (!targetPath) return;
        const savedPath = await saveLayoutSnapshot(targetPath, snapshot);
        writeLastMainPageLayoutDirectory(getParentDirectory(savedPath));
        writeLastSavedMainPageLayoutDirectory(getParentDirectory(savedPath));
        writeLastLayoutPath(savedPath);
        return;
      }
      const selectableKeys = selectDistinctLayoutButtons(snapshotWindows);
      setPendingLayoutSnapshot({ ...snapshot, Windows: snapshotWindows });
      setPendingLayoutWindowKeys(selectableKeys);
      // Re-saving a grouped layout keeps it grouped unless the user picks otherwise.
      setPendingLayoutGroupMode(
        snapshotWindows.some((entry) => entry.WindowMode === "program-monitor") ? "program-monitor" : "individual"
      );
      setIsLayoutSaveOptionsOpen(true);
    } finally {
      layoutActionPendingRef.current = false;
    }
  };

  const handleConfirmSaveLayout = async () => {
    if (layoutActionPendingRef.current || !pendingLayoutSnapshot) return;
    layoutActionPendingRef.current = true;
    try {
      const selected = new Set(pendingLayoutWindowKeys);
      const snapshot: LayoutSnapshot = {
        ...pendingLayoutSnapshot,
        Windows: pendingLayoutSnapshot.Windows.flatMap((windowEntry, index) => {
          const isButtonWindow = windowEntry.Kind === "button-popout" || windowEntry.Kind === "button-fan";
          if (isButtonWindow && !selected.has(String(index))) return [];
          return [{
            ...windowEntry,
            WindowMode: isButtonWindow
              ? pendingLayoutGroupMode === "program-monitor" ? "program-monitor" : "individual"
              : undefined
          }];
        })
      };
      const targetPath = await showSaveLayoutDialog(
        buildSuggestedLayoutName(),
        readLastMainPageLayoutDirectory() ?? undefined
      );
      if (!targetPath) {
        return;
      }

      const savedPath = await saveLayoutSnapshot(targetPath, snapshot);
      writeLastMainPageLayoutDirectory(getParentDirectory(savedPath));
      writeLastSavedMainPageLayoutDirectory(getParentDirectory(savedPath));
      writeLastLayoutPath(savedPath);
      setIsLayoutSaveOptionsOpen(false);
      setPendingLayoutSnapshot(null);
    } finally {
      layoutActionPendingRef.current = false;
    }
  };

  const handleCancelSaveLayout = () => {
    if (layoutActionPendingRef.current) return;
    setIsLayoutSaveOptionsOpen(false);
    setPendingLayoutSnapshot(null);
  };

  const handleLoadLayout = async () => {
    if (layoutActionPendingRef.current) {
      return;
    }

    layoutActionPendingRef.current = true;
    try {
      const selectedPath = await showOpenLayoutDialog(
        readLastMainPageLayoutDirectory() ?? undefined
      );
      if (!selectedPath) {
        return;
      }

      const snapshot = await loadLayoutSnapshot(selectedPath);
      writeLastMainPageLayoutDirectory(getParentDirectory(selectedPath));
      await restoreLayoutSnapshotState(snapshot);
      writeLastLayoutPath(selectedPath);
    } finally {
      layoutActionPendingRef.current = false;
    }
  };

  const handleStartupSettingChange = (changes: Partial<StartupSettings>) => {
    setStartupSettings((current) => {
      const next = { ...current, ...changes };
      writeStartupSettings(next);
      return next;
    });
  };

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    if (currentWindow.label !== "main") return;
    let disposed = false;
    let timer: number | undefined;
    const activate = () => {
      if (disposed) return;
      setMainWindowActive(true);
      if (timer !== undefined) window.clearInterval(timer);
    };
    const checkVisible = async () => {
      try { if (await currentWindow.isVisible()) activate(); } catch { /* Retry while the window initializes. */ }
    };
    timer = window.setInterval(() => { void checkVisible(); }, 250);
    void checkVisible();
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    if (currentWindow.label !== "main" || !buttonBootstrapReady || !mainWindowActive) {
      return;
    }
    let cancelled = false;
    const requestId = ++startupProgramLoadRequestRef.current;
    const prepare = (async () => {
      try {
        const nextProgramNames = await listProgramFolders();
        if (cancelled) return false;
        if (startupProgramLoadRequestRef.current === requestId) {
          setProgramNames(nextProgramNames);
          if (!nextProgramNames.length) setLoadedNavigationScope(canonicalProgramPanelKey("", ""));
          setSelectedProgramName((current) => resolveFolderSelection(nextProgramNames, current));
        }
        return true;
      } catch (error) {
        if (!cancelled && startupProgramLoadRequestRef.current === requestId) {
          if (!selectedProgramNameRef.current) setLoadedNavigationScope(canonicalProgramPanelKey("", ""));
          console.error("Failed to load program folders.", error);
          window.alert(`Program folders failed to load.\n\n${formatErrorMessage(error)}`);
        }
        return false;
      }
    })();
    startupProgramPreparationRef.current = prepare;
    void prepare.then(() => { if (!cancelled) setStartupProgramsReady(true); });
    return () => { cancelled = true; };
  }, [buttonBootstrapReady, mainWindowActive, ensureProgramConnected]);

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    if (currentWindow.label !== "main" || !windowsSetupComplete || !mainWindowActive || !startupProgramsReady) {
      return;
    }

    let cancelled = false;

    void (async () => {
      const settings = readStartupSettings();
      await (startupProgramPreparationRef.current ?? Promise.resolve(false));
      if (cancelled) return;

      if (settings.loadLastLayoutOnStartup) {
        const lastLayoutPath = readLastLayoutPath();
        if (lastLayoutPath) {
          try {
            const snapshot = await loadLayoutSnapshot(lastLayoutPath);
            if (!cancelled) {
              // The initial pass prepares only the selected program; saved layouts
              // may contain windows belonging to other programs.
              await restoreLayoutSnapshotState(snapshot, true);
              writeLastLayoutPath(lastLayoutPath);
            }
          } catch (error) {
            writeLastLayoutPath(null);
            console.error("Failed to load last layout on startup.", error);
          }
        }
      }

      if (!cancelled && settings.minimizeMainOnStartup) {
        try {
          await currentWindow.minimize();
        } catch (error) {
          console.error("Failed to minimize main window on startup.", error);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowsSetupComplete, mainWindowActive, startupProgramsReady]);

  const activateToolSetOwner = useCallback(async (
    ownerButtonId: string,
    sourceDocument?: ButtonStateDocument,
    behavior: "toggle" | "open" = "toggle"
  ) => {
    const document = sourceDocument ?? buttonDocumentRef.current ?? await loadButtonStateDocument();
    if (!buttonDocumentRef.current) acceptButtonDocument(document);
    const target = resolveToolSetOwnerActivationTarget(document, ownerButtonId);
    await ensureProgramConnected(target.programName);
    const defaultChoice = getButtonDefaultPopoutChoice(document, ownerButtonId);
    if (defaultChoice) {
      await openMainPopChoice(defaultChoice, document, undefined, {
        programName: target.programName, panelName: target.panelName, toggle: behavior === "toggle",
        toolSetOwnerButtonId: ownerButtonId
      });
      return;
    }
    const unit = document.popoutUnits[target.popoutUnitId];
    const ownerPlacement = unit?.ownerPlacementId
      ? document.placements[unit.ownerPlacementId]
      : undefined;
    const authoredFan = Boolean(
      unit?.interactionMode === "fan" &&
      ownerPlacement?.surfaceId === unit.surfaceId &&
      ownerPlacement.buttonId === unit.ownerButtonId
    );
    const windowArgs = {
      programName: target.programName,
      panelName: target.panelName,
      popoutUnitId: target.popoutUnitId,
      ownerButtonId: target.ownerButtonId,
      displayMode: authoredFan ? "collapsed" as const : "expanded" as const,
      bounds: authoredFan ? undefined : target.bounds
    };
    if (behavior === "open") {
      await openButtonPopoutWindow(windowArgs);
    } else {
      await toggleButtonPopoutWindow(windowArgs);
    }
  }, [acceptButtonDocument, ensureProgramConnected]);

  useEffect(() => {
    if (getCurrentWindow().label !== "main") return;
    const unlistenPromise = listen<ToolSetOwnerHotkeyPayload>(
      TOOL_SET_OWNER_HOTKEY_EVENT,
      (event) => {
        try {
          const ownerButtonId = ownerButtonIdFromHotkeyPayload(event.payload);
          void activateToolSetOwner(ownerButtonId).catch((error) => {
            console.error("Tool-set owner hotkey activation failed.", error);
            window.alert(`Tool set could not open.\n\n${formatErrorMessage(error)}`);
          });
        } catch (error) {
          console.error("Tool-set owner hotkey activation failed.", error);
        }
      }
    );
    return () => {
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [activateToolSetOwner]);

  const handleOpenToolSet = async (
    record: PanelScriptFileRecord,
    behavior: "toggle" | "open" = "toggle"
  ) => {
    if (!selectedProgramName || !selectedPanelName) {
      throw new Error("Select a program and panel before opening a tool set.");
    }
    const document = buttonDocument ?? await loadButtonStateDocument();
    if (!buttonDocument) acceptButtonDocument(document);
    const owner = canonicalButtonsBySource.get(
      canonicalButtonSourceKey(selectedProgramName, selectedPanelName, record.fileName)
    ) ?? Object.values(document.buttons).find((button) => {
      const identity = button.sourceIdentity;
      return Boolean(
        identity &&
        canonicalButtonSourceKey(
          identity.displayProgramName,
          identity.displayPanelName,
          identity.displayFileName
        ) === canonicalButtonSourceKey(selectedProgramName, selectedPanelName, record.fileName)
      );
    });
    if (!owner || owner.role !== "tool-set-owner") {
      throw new Error(`Canonical tool-set owner was not found for '${record.label}'.`);
    }
    await activateToolSetOwner(owner.id, document, behavior);
  };

  const handlePerformPanelScriptPrimaryAction = async (
    fileName: string,
    record: PanelScriptFileRecord | null = null,
    activationEvent?: MouseEvent | KeyboardEvent
  ) => {
    const matchedRecord =
      record ?? resolvedPanelScriptsByFileName.get(fileName) ?? null;
    if (matchedRecord?.kind?.trim().toLowerCase() === "macro") {
      await handleRunPanelMacro(matchedRecord.macroId ?? "");
      return;
    }

    if (matchedRecord && isToolSetRecord(matchedRecord)) {
      await handleOpenToolSet(matchedRecord);
      return;
    }

    if (!selectedProgramName || !selectedPanelName) {
      throw new Error("Select a program and panel before running a Button.");
    }
    let canonical = canonicalButtonsBySource.get(
      canonicalButtonSourceKey(selectedProgramName, selectedPanelName, fileName)
    );
    if (!canonical) {
      const document = buttonDocument ?? await loadButtonStateDocument();
      if (!buttonDocument) acceptButtonDocument(document);
      canonical = Object.values(document.buttons).find((button) => {
        const identity = button.sourceIdentity;
        return Boolean(
          identity &&
          canonicalButtonSourceKey(
            identity.displayProgramName,
            identity.displayPanelName,
            identity.displayFileName
          ) === canonicalButtonSourceKey(selectedProgramName, selectedPanelName, fileName)
        );
      });
    }
    if (!canonical) {
      throw new Error(`Installed source '${fileName}' has no canonical Button record.`);
    }
    const pressPlan = resolveButtonPressEventPlan(canonical);
    let firstExecutionError: unknown;
    const executeLifecycleEvent = async (eventName: string) => {
      try {
        await executeButtonRecord(canonical, eventName, {
          payloadOverride: activationEvent
            ? { modifiers: { shift: activationEvent.shiftKey, ctrl: activationEvent.ctrlKey, alt: activationEvent.altKey, meta: activationEvent.metaKey } }
            : undefined
        });
      } catch (error) {
        firstExecutionError ??= error;
      }
    };
    if (pressPlan.synthesizeHoverSessionForKeyboard) {
      await executeLifecycleEvent("hoverEnter");
    }
    if (pressPlan.dispatchPressDown) {
      await executeLifecycleEvent("pressDown");
    }
    if (pressPlan.runClickOnRelease) {
      await executeLifecycleEvent("click");
    }
    if (pressPlan.dispatchPressUp) {
      await executeLifecycleEvent("pressUp");
    }
    if (pressPlan.synthesizeHoverSessionForKeyboard) {
      await executeLifecycleEvent("hoverLeave");
    }
    if (firstExecutionError !== undefined) {
      throw firstExecutionError;
    }
  };

  const deletePanelScriptFileNames = async (fileNames: string[]) => {
    if (!selectedProgramName || !selectedPanelName) {
      window.alert("Select a program and panel before deleting buttons.");
      return false;
    }

    const normalizedFileNames = Array.from(
      new Set(
        fileNames
          .map((fileName) => fileName.trim())
          .filter((fileName) => fileName.length > 0)
      )
    );
    if (normalizedFileNames.length === 0) {
      return false;
    }

    const confirmMessage =
      normalizedFileNames.length === 1
        ? "Delete the selected Button and its owned Local Scripts package?"
        : `Delete ${normalizedFileNames.length} selected Buttons and their owned Local Scripts packages?`;
    if (!window.confirm(confirmMessage)) {
      return false;
    }

    try {
      const currentDocument = buttonDocument ?? await loadButtonStateDocument();
      const nextDocument = cloneButtonDocument(currentDocument);
      const uninstallOwnerIds = new Set<string>();
      for (const fileName of normalizedFileNames) {
        const key = canonicalButtonSourceKey(selectedProgramName, selectedPanelName, fileName);
        const root = Object.values(nextDocument.buttons).find((button) => {
          const identity = button.sourceIdentity;
          return Boolean(
            identity &&
            button.role !== "tool-set-child" &&
            canonicalButtonSourceKey(
              identity.displayProgramName,
              identity.displayPanelName,
              identity.displayFileName
            ) === key
          );
        });
        if (!root) throw new Error(`Canonical Button owner was not found for '${fileName}'.`);
        const removed = removeOwnedButtonGraph(nextDocument, root.id);
        removed.uninstallOwnerButtonIds.forEach((ownerId) => uninstallOwnerIds.add(ownerId));
      }
      const saved = await saveButtonStateDocument(
        nextDocument,
        currentDocument.revision,
        [...uninstallOwnerIds]
      );
      acceptButtonDocument(saved);
      await publishButtonCommit(saved);
      const requestId = panelScriptLoadRequestRef.current + 1;
      panelScriptLoadRequestRef.current = requestId;
      const nextPanelScripts = await listPanelButtonRecords(selectedProgramName, selectedPanelName);
      if (
        panelScriptLoadRequestRef.current !== requestId ||
        !areFolderNamesEqual(selectedProgramNameRef.current, selectedProgramName) ||
        !areFolderNamesEqual(selectedPanelNameRef.current, selectedPanelName)
      ) {
        return true;
      }
      const deletedFileNameSet = new Set(normalizedFileNames);
      setPanelScripts(nextPanelScripts);
      setSelectedPanelScriptFileNames((current) =>
        current.filter((fileName) => !deletedFileNameSet.has(fileName))
      );
      return true;
    } catch (error) {
      console.error(`Failed to delete panel scripts for ${selectedProgramName}.`, error);
      window.alert(`Selected buttons could not be deleted.\n\n${formatErrorMessage(error)}`);
      return false;
    }
  };

  const handleBindsContextMenuButton = () => {
    if (!contextMenuButton || !isPanelScriptButtonAction(contextMenuButton.actionId)) {
      closeContextMenu();
      return;
    }

    const { scriptFileName } = contextMenuButton;
    if (!selectedProgramName || !selectedPanelName || !scriptFileName) {
      closeContextMenu();
      window.alert("Select a program and panel before assigning a bind.");
      return;
    }

    // Matches the binds workspace button id built by the backend.
    const buttonId = `${selectedProgramName}::${selectedPanelName}::${scriptFileName}`;
    closeContextMenu();
    void openBindsWindow({
      programName: selectedProgramName,
      panelName: selectedPanelName,
      buttonId
    }).catch((error) => {
      console.error("Failed to open Binds.", error);
      window.alert(`Binds could not be opened.\n\n${formatErrorMessage(error)}`);
    });
  };

  const handleDeleteContextMenuButton = async () => {
    if (!contextMenuButton || !isPanelScriptButtonAction(contextMenuButton.actionId)) {
      closeContextMenu();
      return;
    }

    const { scriptFileName } = contextMenuButton;
    closeContextMenu();
    if (!scriptFileName) {
      return;
    }

    await deletePanelScriptFileNames([scriptFileName]);
  };

  const editContextMenuButtonText = async (textField: "label" | "tooltip") => {
    if (!contextMenuButton || !isPanelScriptButtonAction(contextMenuButton.actionId)) {
      closeContextMenu();
      return;
    }

    if (!selectedProgramName || !selectedPanelName) {
      closeContextMenu();
      window.alert("Select a program and panel before editing button text.");
      return;
    }

    const { scriptFileName } = contextMenuButton;
    if (!scriptFileName) {
      closeContextMenu();
      return;
    }

    closeContextMenu();
    const owner = canonicalButtonsBySource.get(
      canonicalButtonSourceKey(selectedProgramName, selectedPanelName, scriptFileName)
    );
    await openButtonEditorWindow({
      programName: selectedProgramName,
      panelName: selectedPanelName,
      buttonId: owner?.id,
      textField
    });
  };

  const handleRenameProgramContextMenuButton = async () => {
    if (
      !contextMenuButton ||
      contextMenuButton.actionId !== "select-program-folder" ||
      !contextMenuButton.folderName
    ) {
      closeContextMenu();
      return;
    }

    const programName = contextMenuButton.folderName;
    const currentLabel = resolveFlowCellMainPagePresentation(
      buttonDocument,
      contextMenuButton
    )?.button.label ?? contextMenuButton.label;
    closeContextMenu();

    const requestedLabel = window.prompt("Enter the Program Button label.", currentLabel);
    if (requestedLabel === null) {
      return;
    }

    const trimmedLabel = requestedLabel.trim();
    if (!trimmedLabel) {
      window.alert("Program Button label cannot be empty.");
      return;
    }

    if (currentLabel === trimmedLabel) {
      return;
    }

    try {
      await commitButtonDocumentMutation((document) =>
        setFlowCellMainPageProgramButtonLabel(
          document,
          programName,
          trimmedLabel
        )
      );
    } catch (error) {
      console.error(`Failed to save the Program Button label for ${programName}.`, error);
      window.alert(`Program Button label could not be saved.\n\n${formatErrorMessage(error)}`);
    }
  };

  const handleDeleteProgramContextMenuButton = async () => {
    if (
      !contextMenuButton ||
      contextMenuButton.actionId !== "select-program-folder" ||
      !contextMenuButton.folderName
    ) {
      closeContextMenu();
      return;
    }

    const currentName = contextMenuButton.folderName;
    closeContextMenu();

    if (
      !window.confirm(
        `Remove ${currentName} from FlowCell? Its installed Buttons and bindings will be removed, but the available program package will be kept so it can be added again.`
      )
    ) {
      return;
    }

    try {
      const currentDocument = await loadButtonStateDocument();
      const expectedOwnerButtonIds = collectCanonicalRenameButtonIds(currentDocument, {
        programName: currentName
      });
      const rollbackToken = await beginProgramUnregistration(currentName, expectedOwnerButtonIds);
      let savedDocument: ButtonStateDocument;
      try {
        savedDocument = await commitButtonDocumentMutation((document) =>
          removeProgramButtonDocumentScope(document, { programName: currentName })
        );
      } catch (canonicalError) {
        try {
          await rollbackProgramUnregistration(rollbackToken);
        } catch (rollbackError) {
          console.error(
            `Program registration rollback failed for ${currentName}; token ${rollbackToken} remains pending.`,
            rollbackError
          );
          throw new Error(
            `Canonical Button cleanup failed, and FlowCell could not restore the program registration. ` +
            `The rollback remains pending under token '${rollbackToken}'. ` +
            `Original error: ${formatErrorMessage(canonicalError)} ` +
            `Rollback error: ${formatErrorMessage(rollbackError)}`
          );
        }
        throw canonicalError;
      }
      await finalizeProgramUnregistration(rollbackToken);
      try {
        await closeRemovedButtonWindows(currentDocument, savedDocument);
      } catch (windowError) {
        console.error(
          `Program ${currentName} was removed, but one or more obsolete Button windows could not be closed.`,
          windowError
        );
      }
      const nextProgramNames = await listProgramFolders();
      const selectedProgramWasDeleted = areFolderNamesEqual(selectedProgramName, currentName);
      const nextSelectedProgramName = resolveFolderSelection(
        nextProgramNames,
        selectedProgramWasDeleted ? null : selectedProgramName
      );
      setProgramNames(nextProgramNames);
      setSelectedProgramName(nextSelectedProgramName);
      if (selectedProgramWasDeleted) {
        preferredPanelSelectionRef.current = null;
        setPanelNames([]);
        setSelectedPanelName(null);
        setPanelScripts([]);
        setSelectedPanelScriptFileNames([]);
      }
    } catch (error) {
      console.error(`Failed to delete program folder or clean up its canonical Buttons for ${currentName}.`, error);
      window.alert(`Program deletion or canonical Button cleanup failed.\n\n${formatErrorMessage(error)}`);
    }
  };

  const handleRenamePanelContextMenuButton = async () => {
    if (
      !contextMenuButton ||
      contextMenuButton.actionId !== "select-panel-folder" ||
      !contextMenuButton.folderName
    ) {
      closeContextMenu();
      return;
    }

    if (!selectedProgramName) {
      closeContextMenu();
      window.alert("Select a program before renaming a panel.");
      return;
    }

    const currentName = contextMenuButton.folderName;
    closeContextMenu();

    const requestedName = window.prompt("Enter the new panel folder name.", currentName);
    if (requestedName === null) {
      return;
    }

    const trimmedName = requestedName.trim();
    if (!trimmedName) {
      window.alert("Panel name cannot be empty.");
      return;
    }

    if (areFolderNamesEqual(currentName, trimmedName)) {
      return;
    }

    try {
      const currentDocument = await loadButtonStateDocument();
      const affectedButtonIds = collectCanonicalRenameButtonIds(currentDocument, {
        programName: selectedProgramName,
        panelName: currentName
      });
      const renamedPanelName = await renamePanelFolder(
        selectedProgramName,
        currentName,
        trimmedName
      );
      try {
        await commitButtonDocumentMutation((document) =>
          renamePanelButtonDocumentScope(document, {
            programName: selectedProgramName,
            currentPanelName: currentName,
            nextPanelName: renamedPanelName
          }).changed
        );
      } catch (error) {
        const recoveredDocument = await recoverCanonicalRenameOrRollback(error, {
          affectedButtonIds,
          previousScope: {
            programName: selectedProgramName,
            panelName: currentName
          },
          nextScope: {
            programName: selectedProgramName,
            panelName: renamedPanelName
          },
          rollback: () => renamePanelFolder(
            selectedProgramName,
            renamedPanelName,
            currentName
          ),
          label: "panel folder"
        });
        acceptButtonDocument(recoveredDocument);
      }
      await closeRenamedButtonWindows(
        currentDocument,
        selectedProgramName,
        currentName
      );
      const nextPanelNames = await listPanelFolders(selectedProgramName);
      const selectedPanelWasRenamed = areFolderNamesEqual(selectedPanelName, currentName);
      setPanelNames(nextPanelNames);
      setSelectedPanelName(
        resolveFolderSelection(
          nextPanelNames,
          selectedPanelWasRenamed ? renamedPanelName : selectedPanelName
        )
      );
    } catch (error) {
      console.error(
        `Failed to rename panel folder or its canonical Buttons ${selectedProgramName}/${currentName}.`,
        error
      );
      window.alert(`Panel rename or canonical Button updates failed.\n\n${formatErrorMessage(error)}`);
    }
  };

  const handleDeletePanelContextMenuButton = async () => {
    if (
      !contextMenuButton ||
      contextMenuButton.actionId !== "select-panel-folder" ||
      !contextMenuButton.folderName
    ) {
      closeContextMenu();
      return;
    }

    if (!selectedProgramName) {
      closeContextMenu();
      window.alert("Select a program before deleting a panel.");
      return;
    }

    const currentName = contextMenuButton.folderName;
    closeContextMenu();

    if (
      !window.confirm(
        `Delete panel ${currentName}? Its folder and buttons will be moved to the Recycle Bin.`
      )
    ) {
      return;
    }

    try {
      const currentDocument = await loadButtonStateDocument();
      const expectedOwnerButtonIds = collectCanonicalRenameButtonIds(currentDocument, {
        programName: selectedProgramName,
        panelName: currentName
      });
      const transactionToken = await preparePanelDeletion(
        selectedProgramName,
        currentName,
        expectedOwnerButtonIds
      );
      let savedDocument: ButtonStateDocument;
      try {
        savedDocument = await commitButtonDocumentMutation((document) =>
          removePanelButtonDocumentScope(document, {
            programName: selectedProgramName,
            panelName: currentName
          })
        );
      } catch (canonicalError) {
        try {
          await rollbackPanelDeletion(transactionToken);
        } catch (rollbackError) {
          console.error(
            `Panel deletion rollback failed for ${selectedProgramName}/${currentName}; ` +
              `transaction ${transactionToken} remains pending.`,
            rollbackError
          );
          throw new Error(
            `Canonical Button cleanup failed, and FlowCell could not cancel the panel deletion. ` +
              `The transaction remains pending under token '${transactionToken}'. ` +
              `Original error: ${formatErrorMessage(canonicalError)} ` +
              `Rollback error: ${formatErrorMessage(rollbackError)}`
          );
        }
        throw canonicalError;
      }
      await finalizePanelDeletion(transactionToken);
      // Notify only after native deletion succeeds. Omit the deleted panel as a
      // navigation target so Main retains its current valid panel selection.
      await emitProgramSetupCommitted({
        kind: "panel",
        programName: selectedProgramName
      }).catch((error) => {
        console.error("Panel was deleted, but its cross-window refresh event failed.", error);
      });
      await closeRemovedButtonWindows(currentDocument, savedDocument);
      const nextPanelNames = await listPanelFolders(selectedProgramName);
      const selectedPanelWasDeleted = areFolderNamesEqual(selectedPanelName, currentName);
      const nextSelectedPanelName = resolveFolderSelection(
        nextPanelNames,
        selectedPanelWasDeleted ? null : selectedPanelName
      );
      setPanelNames(nextPanelNames);
      setSelectedPanelName(nextSelectedPanelName);
      if (selectedPanelWasDeleted) {
        preferredSelectedPanelScriptFileNamesRef.current = null;
        setSelectedPanelScriptFileNames([]);
        setPanelScripts([]);
      }
    } catch (error) {
      console.error(
        `Failed to delete panel folder or clean up its canonical Buttons ${selectedProgramName}/${currentName}.`,
        error
      );
      window.alert(`Panel deletion or canonical Button cleanup failed.\n\n${formatErrorMessage(error)}`);
    }
  };

  const handleOpenQuickDefaultFan = async () => {
    if (!selectedProgramName || !selectedPanelName || quickFanOpeningRef.current) return;
    quickFanOpeningRef.current = true;
    try {
      const current = buttonDocumentRef.current ?? buttonDocument ?? await loadButtonStateDocument();
      const eligible = Object.values(current.buttons).filter((button) =>
        (button.role === "single-script" || button.role === "tool-set-owner") &&
        button.metadata.themeContributionOnly !== true &&
        sourceIdentityMatchesFolderScope(button.sourceIdentity, selectedProgramName, selectedPanelName));
      const buttons = selectedPanelScriptRecords.length > 0
        ? selectedPanelScriptRecords.map((record) => {
            const key = canonicalButtonSourceKey(selectedProgramName, selectedPanelName, record.fileName);
            const button = eligible.find((candidate) => candidate.sourceIdentity &&
              canonicalButtonSourceKey(candidate.sourceIdentity.displayProgramName,
                candidate.sourceIdentity.displayPanelName, candidate.sourceIdentity.displayFileName) === key);
            if (!button) throw new Error(`Canonical Button was not found for '${record.label}'.`);
            return button;
          })
        : eligible;
      const { document, setup } = buildQuickDefaultFanDocument({
        document: current, programName: selectedProgramName, panelName: selectedPanelName, buttons
      });
      const selectedOwners = new Set(setup.selectedToolSetOwnerButtonIds);
      const panelToolSets = Object.values(document.popoutUnits).filter(
        (unit): unit is ToolSetButtonPopoutUnit => unit.kind === "tool-set" && !unit.templateUnitId &&
          sourceIdentityMatchesFolderScope(document.buttons[unit.ownerButtonId]?.sourceIdentity,
            selectedProgramName, selectedPanelName));
      const toolSetWindows = setup.selectedToolSetOwnerButtonIds.map((ownerButtonId) => {
        const unit = panelToolSets.find((candidate) => candidate.ownerButtonId === ownerButtonId);
        const anchor = setup.toolSetOwnerAnchors[ownerButtonId];
        if (!unit || !anchor) throw new Error(`Tool-set owner '${ownerButtonId}' has no default Pop-out.`);
        return { unit, anchor };
      });
      const sessionPrefix = `main-quick-fan:${setup.panelOwnerButtonId}:`;
      for (const [id, previous] of mainPopDraftSessionsRef.current) {
        if (!id.startsWith(sessionPrefix)) continue;
        mainPopDraftSessionsRef.current.delete(id);
        previous.cleanups.splice(0).forEach((cleanup) => cleanup());
      }
      const openDraftWindow = async (
        windowLabel: string,
        targetId: string,
        kind: "fan" | "popout",
        open: (draftSessionId: string) => Promise<void>
      ) => {
        const sessionKey = `${sessionPrefix}${windowLabel}`;
        const sessionId = `${sessionKey}:${setup.id}`;
        const session: MainPopDraftSession = { document, cleanups: [], windowCleanupRegistered: false };
        mainPopDraftSessionsRef.current.set(sessionKey, session);
        const isCurrent = () => mainPopDraftSessionsRef.current.get(sessionKey) === session;
        const dispose = () => {
          if (isCurrent()) mainPopDraftSessionsRef.current.delete(sessionKey);
          session.cleanups.splice(0).forEach((cleanup) => cleanup());
        };
        const addCleanup = (cleanup: () => void) => {
          if (isCurrent()) session.cleanups.push(cleanup);
          else cleanup();
        };
        let opened = false;
        try {
          addCleanup(await registerButtonDraftResponder(sessionId, () => session.document));
          addCleanup(await subscribeButtonDrafts(sessionId, (draft) => {
            if (!isCurrent() || !draft.fanSetups[setup.id]) return;
            if (kind === "popout" && !draft.popoutUnits[targetId]) return;
            session.document = draft;
          }));
          addCleanup(await subscribeButtonRestingWindowBounds(sessionId, (update) => {
            if (!isCurrent()) return;
            if (kind === "fan" && update.kind === "fan" && update.fanSetupId === targetId) {
              const fan = session.document.fanSetups[targetId];
              if (!fan) return;
              session.document = { ...session.document, fanSetups: { ...session.document.fanSetups,
                [targetId]: { ...fan, collapsedPanelOwnerBounds: update.bounds,
                  collapsedBoundsFitMode: update.fitMode, collapsedBoundsEnvelope: update.envelope } } };
            } else if (kind === "popout" && update.kind === "popout" && update.popoutUnitId === targetId) {
              const unit = session.document.popoutUnits[targetId];
              if (!unit) return;
              session.document = { ...session.document, popoutUnits: { ...session.document.popoutUnits,
                [targetId]: { ...unit, desktopBounds: update.bounds,
                  desktopBoundsFitMode: update.fitMode, desktopBoundsEnvelope: update.envelope } } };
            }
          }));
          if (!isCurrent()) return;
          await open(sessionId);
          opened = true;
          const target = await WebviewWindow.getByLabel(windowLabel);
          if (!target) { dispose(); return; }
          addCleanup(await target.once("tauri://destroyed", () => { if (isCurrent()) dispose(); }));
          await publishButtonDraftToWindow(sessionId, windowLabel, session.document);
        } catch (error) {
          if (!opened) dispose();
          throw error;
        }
      };
      const operations = panelToolSets.filter((unit) => !selectedOwners.has(unit.ownerButtonId))
        .map((unit) => closeButtonPopoutWindow({ popoutUnitId: unit.id, ownerButtonId: unit.ownerButtonId }));
      operations.push(setup.fanMemberButtonIds.length > 0
        ? openDraftWindow(buildButtonFanWindowLabel(setup.panelOwnerButtonId), setup.id, "fan", (draftSessionId) =>
            openButtonFanWindow({ programName: setup.programName, panelName: setup.panelName,
              fanSetupId: setup.id, panelOwnerButtonId: setup.panelOwnerButtonId,
              draftSessionId, registerInLayout: false }))
        : closeButtonFanWindow(setup.panelOwnerButtonId));
      operations.push(...toolSetWindows.map(({ unit, anchor }) =>
        openDraftWindow(buildButtonPopoutWindowLabel({ popoutUnitId: unit.id, ownerButtonId: unit.ownerButtonId }),
          unit.id, "popout", (draftSessionId) => openButtonPopoutWindow({
            programName: setup.programName, panelName: setup.panelName,
            popoutUnitId: unit.id, ownerButtonId: unit.ownerButtonId, displayMode: "collapsed",
            draftSessionId, registerInLayout: false,
            bounds: { Left: anchor.left, Top: anchor.top, Width: anchor.width, Height: anchor.height }
          }))));
      const results = await Promise.allSettled(operations);
      const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failed) throw failed.reason;
    } catch (error) {
      console.error(`Failed to open a default Fan for ${selectedProgramName}/${selectedPanelName}.`, error);
      window.alert(`Fan could not be opened.\n\n${formatErrorMessage(error)}`);
    } finally {
      quickFanOpeningRef.current = false;
    }
  };

  const handleOpenFanOptions = () => {
    if (!selectedProgramName || !selectedPanelName || fanStyleBusy) return;
    const document = buttonDocumentRef.current;
    const owner = document ? findPanelOwnerButton(document, selectedProgramName, selectedPanelName) : null;
    setPendingFanStyleId(resolveButtonFanStyle(owner?.metadata.panelFanMotionStyle)?.id ?? "default");
    setPendingFanDirection(resolveButtonFanExpansionDirection(owner?.metadata.panelFanDirection));
    setIsFanOptionsOpen(true);
  };

  const handleCloseFanOptions = () => {
    if (fanStyleBusy) return;
    setIsFanOptionsOpen(false);
    setPendingFanStyleId(null);
    setPendingFanDirection(DEFAULT_BUTTON_FAN_DIRECTION);
  };

  const handleApplyFanStyle = async () => {
    if (!selectedProgramName || !selectedPanelName || !pendingFanStyleId || fanStyleBusy) return;
    setFanStyleBusy(true);
    try {
      await commitButtonDocumentMutation((draft) =>
        applyMainPanelFanStyle(draft, selectedProgramName, selectedPanelName, pendingFanStyleId, pendingFanDirection));
      setIsFanOptionsOpen(false);
      setPendingFanStyleId(null);
      setPendingFanDirection(DEFAULT_BUTTON_FAN_DIRECTION);
    } catch (error) {
      window.alert(`Fan options could not be saved.\n\n${formatErrorMessage(error)}`);
    } finally {
      setFanStyleBusy(false);
    }
  };

  const handleOpenButtonOrder = async () => {
    if (!selectedProgramName || !selectedPanelName) {
      window.alert("Select a program and panel before opening button order.");
      return;
    }

    try {
      await openButtonEditorWindow({
        programName: selectedProgramName,
        panelName: selectedPanelName
      });
    } catch (error) {
      console.error(
        `Failed to open button order for ${selectedProgramName}/${selectedPanelName}.`,
        error
      );
      window.alert(`Button order could not be opened.\n\n${formatErrorMessage(error)}`);
    }
  };

  const openMainPopChoice = async (
    choice: MainLastPopChoice,
    sourceDocument?: ButtonStateDocument,
    sourcePanelOwnerButtonId?: string,
    options: MainPopOpenOptions = {}
  ) => {
    const programName = options.programName ?? selectedProgramName;
    const panelName = options.panelName ?? selectedPanelName;
    if (!programName || !panelName) {
      throw new Error("Select a program and panel before opening a Pop-out.");
    }
    const canonical = sourceDocument ?? await loadButtonStateDocument();
    const panelOwnerPlacement = resolvePanelOwnerMainPlacement(
      canonical,
      programName,
      panelName
    );
    const panelOwnerButtonId = sourcePanelOwnerButtonId ?? panelOwnerPlacement?.buttonId;
    if (!panelOwnerPlacement || !panelOwnerButtonId) {
      throw new Error("The selected panel has no canonical panel-owner Button.");
    }
    if (sourcePanelOwnerButtonId && sourcePanelOwnerButtonId !== panelOwnerPlacement.buttonId) {
      throw new Error("The saved Pop-out no longer matches its panel owner.");
    }
    choice = {
      ...choice,
      path: await resolveButtonSettingsFilePath(
        choice.path,
        "pop-out",
        programName,
        panelName
      )
    };
    const settingsFile = await loadMainPopSettingsFile(canonical, choice.path, programName, panelName, options.toolSetOwnerButtonId);
    const transient = buildTransientButtonPopoutSettingsDocument(
      canonical,
      settingsFile,
      {
        programName,
        panelName
      },
      choice.choiceId
    );
    const openedUnit = transient.document.popoutUnits[transient.popoutUnitId];
    const sessionId = mainPopDraftSessionId(panelOwnerButtonId, choice.choiceId);
    if (options.toggle) {
      const existingLabel = buildButtonPopoutWindowLabel({
        popoutUnitId: transient.popoutUnitId, ownerButtonId: openedUnit?.ownerButtonId ?? undefined
      });
      if (await hideShownProgramGroupEntry(existingLabel, sessionId)) return;
      if (await WebviewWindow.getByLabel(existingLabel)) {
        await closeManagedButtonWindow(existingLabel);
        return;
      }
    }
    let session = mainPopDraftSessionsRef.current.get(sessionId);
    if (session && options.freshSession) {
      // Its earlier window is gone; a late close event from it must not end the new session,
      // which may now feed a program group window instead.
      mainPopDraftSessionsRef.current.delete(sessionId);
      session.cleanups.splice(0).forEach((cleanup) => cleanup());
      session = undefined;
    }
    const createdSession = !session;
    if (!session) {
      session = {
        document: transient.document,
        cleanups: [],
        windowCleanupRegistered: false
      };
      mainPopDraftSessionsRef.current.set(sessionId, session);
      try {
        const [stopResponding, stopListening] = await Promise.all([
          registerButtonDraftResponder(sessionId, () => session!.document),
          subscribeButtonDrafts(sessionId, (document) => {
            if (document.popoutUnits[transient.popoutUnitId]) {
              session!.document = document;
            }
          })
        ]);
        session.cleanups.push(stopResponding, stopListening);
      } catch (error) {
        session.cleanups.forEach((cleanup) => cleanup());
        mainPopDraftSessionsRef.current.delete(sessionId);
        throw error;
      }
    } else {
      session.document = transient.document;
    }
    const transientUnit = transient.document.popoutUnits[transient.popoutUnitId];
    const ownerPlacement = transientUnit?.ownerPlacementId
      ? transient.document.placements[transientUnit.ownerPlacementId]
      : undefined;
    const authoredFan = Boolean(
      transientUnit?.interactionMode === "fan" &&
      ownerPlacement?.surfaceId === transientUnit.surfaceId &&
      ownerPlacement.buttonId === transientUnit.ownerButtonId
    );

    const windowLabel = buildButtonPopoutWindowLabel({
      popoutUnitId: transient.popoutUnitId,
      ownerButtonId: transientUnit?.ownerButtonId ?? undefined
    });
    const disposeSession = () => {
      const active = mainPopDraftSessionsRef.current.get(sessionId);
      if (active !== session) return;
      mainPopDraftSessionsRef.current.delete(sessionId);
      active.cleanups.splice(0).forEach((cleanup) => cleanup());
    };
    try {
      await openButtonPopoutWindow({
        programName,
        panelName,
        popoutUnitId: transient.popoutUnitId,
        ownerButtonId: transientUnit?.ownerButtonId ?? undefined,
        displayMode: options.displayMode ?? (authoredFan ? "collapsed" : "expanded"),
        draftSessionId: sessionId,
        bounds: options.bounds,
        closeControlOffset: options.closeControlOffset,
        reveal: options.reveal,
        settingsBackedLayout: {
          panelOwnerButtonId,
          settingsPath: choice.path,
          choiceId: choice.choiceId
        }
      });
      if (!session.windowCleanupRegistered) {
        const target = await WebviewWindow.getByLabel(windowLabel);
        if (target) {
          const stopDestroyed = await target.once("tauri://destroyed", disposeSession);
          session.cleanups.push(stopDestroyed);
          session.windowCleanupRegistered = true;
        }
      }
      const groupLabel = await findProgramGroupWindowLabelFor(windowLabel, sessionId);
      await publishButtonDraftToWindow(sessionId, groupLabel ?? windowLabel, session.document);
    } catch (error) {
      if (createdSession) disposeSession();
      throw error;
    }
  };

  const openPanelButtonsPop = async (
    programName: string,
    panelName: string,
    selectedButtonIds: readonly string[] = []
  ) => {
    const current = buttonDocumentRef.current ?? await loadButtonStateDocument();
    const selectedIds = new Set(selectedButtonIds);
    const allPanelButtons = Object.values(current.buttons).filter((candidate) =>
      (candidate.role === "single-script" || candidate.role === "tool-set-owner") &&
      sourceIdentityMatchesFolderScope(candidate.sourceIdentity, programName, panelName)
    );
    const panelButtons = allPanelButtons.filter((candidate) => selectedIds.size === 0 || selectedIds.has(candidate.id));
    if (selectedIds.size > 0 && panelButtons.length !== selectedIds.size) {
      throw new Error("A selected Button no longer belongs to this panel. Refresh and select it again.");
    }
    const toolSetOwners = panelButtons.filter((candidate) => candidate.role === "tool-set-owner");
    const selectedOnlyToolSets = selectedIds.size > 0 && toolSetOwners.length === panelButtons.length;
    if (!selectedOnlyToolSets) {
      const panelOwner = findPanelOwnerButton(current, programName, panelName);
      const defaultChoice = panelOwner ? getButtonDefaultPopoutChoice(current, panelOwner.id) : null;
      if (defaultChoice) {
        await openMainPopChoice(defaultChoice, current, panelOwner!.id, { programName, panelName });
        return;
      }
    }
    for (const owner of toolSetOwners) {
      await activateToolSetOwner(owner.id, current, "open");
    }
    if (toolSetOwners.length > 0 && !panelButtons.some((candidate) => candidate.role === "single-script")) return;
    let popoutUnitId: string | null = null;
    const document = await commitButtonDocumentMutation((draft) => {
      const memberButtons = Object.values(draft.buttons).filter(
        (candidate) =>
          candidate.role === "single-script" &&
          sourceIdentityMatchesFolderScope(candidate.sourceIdentity, programName, panelName) &&
          (selectedIds.size === 0 || selectedIds.has(candidate.id))
      );
      if (memberButtons.length === 0) {
        throw new Error("This panel has no script Buttons for a default Pop-out.");
      }
      const previousIds = new Set(Object.keys(draft.popoutUnits));
      const unit = selectedIds.size === 0
        ? ensureDefaultPanelPopout(draft, memberButtons[0].id)
        : ensureRegularPopout(draft, memberButtons, { ownerless: true });
      popoutUnitId = unit.id;
      // Existing popup presentation belongs to that popup. A new complete
      // Collections popup receives its authored neutral design once.
      if (!previousIds.has(unit.id)) applyPanelPopoutPreset(draft, unit);
      return true;
    });
    if (!popoutUnitId) {
      throw new Error("FlowCell could not create the panel's default Pop-out.");
    }
    const unit = document.popoutUnits[popoutUnitId];
    if (!unit || unit.kind !== "regular") {
      throw new Error("The panel's default Pop-out is missing from canonical Button state.");
    }
    const ownerPlacement = unit.ownerPlacementId
      ? document.placements[unit.ownerPlacementId]
      : undefined;
    const authoredFan = Boolean(
      unit.interactionMode === "fan" &&
      unit.ownerButtonId &&
      ownerPlacement?.surfaceId === unit.surfaceId &&
      ownerPlacement.buttonId === unit.ownerButtonId
    );
    await openButtonPopoutWindow({
      programName,
      panelName,
      popoutUnitId: unit.id,
      ownerButtonId: authoredFan ? unit.ownerButtonId ?? undefined : undefined,
      displayMode: authoredFan ? "collapsed" : "expanded",
      bounds: !authoredFan && unit.desktopBounds
        ? {
            Left: unit.desktopBounds.left,
            Top: unit.desktopBounds.top,
            Width: unit.desktopBounds.width,
            Height: unit.desktopBounds.height
          }
        : undefined
    });
  };

  const handleOpenPanelPop = async () => {
    if (!selectedProgramName || !selectedPanelName) return;
    try {
      // Bundled panels can install before their Main owner has been discovered.
      // Reconcile through the same canonical path as the Editor before opening Pop.
      const { document: canonical } = await loadMainPageButtonBootstrap({
        removeStaleOwners: false
      });
      acceptButtonDocument(canonical);
      await openPanelButtonsPop(
        selectedProgramName,
        selectedPanelName,
        selectedPanelScriptRecords.map((record) => record.canonicalButtonId)
      );
    } catch (error) {
      console.error(
        `Failed to pop Buttons for ${selectedProgramName}/${selectedPanelName}.`,
        error
      );
      window.alert(`Pop window could not be opened.\n\n${formatErrorMessage(error)}`);
    }
  };

  const handleChoosePanelPop = async () => {
    if (!selectedProgramName || !selectedPanelName) return;
    try {
      const settingsDirectory = await getButtonSettingsDirectory(
        "pop-out",
        selectedProgramName,
        selectedPanelName
      );
      const selectedPath = (await showOpenFileDialog({
        title: `Open Pop for ${selectedProgramName} / ${selectedPanelName}`,
        filter: "JSON Files (*.json)|*.json",
        initialDirectory: settingsDirectory,
        multiselect: false
      }))[0]?.trim();
      if (!selectedPath) return;
      const canonical = await loadButtonStateDocument();
      const panelOwnerPlacement = resolvePanelOwnerMainPlacement(
        canonical,
        selectedProgramName,
        selectedPanelName
      );
      if (!panelOwnerPlacement) {
        throw new Error("The selected panel has no canonical panel-owner Button.");
      }
      await openMainPopChoice(
        {
          path: selectedPath,
          choiceId: stableMainPopChoiceId(`${panelOwnerPlacement.buttonId}\u0000${selectedPath}`)
        },
        canonical,
        panelOwnerPlacement.buttonId
      );
    } catch (error) {
      console.error(
        `Failed to choose a Pop-out for ${selectedProgramName}/${selectedPanelName}.`,
        error
      );
      window.alert(`Open Pop could not open the selected file.\n\n${formatErrorMessage(error)}`);
    }
  };

  const getMainChromeWindow = () => {
    const currentWindow = getCurrentWindow();
    return currentWindow.label === "main" ? currentWindow : null;
  };

  const handleMinimizeMainWindow = async () => {
    await getMainChromeWindow()?.minimize();
  };

  const handleToggleMaximizeMainWindow = async () => {
    const mainWindow = getMainChromeWindow();
    if (!mainWindow) {
      return;
    }

    if (await mainWindow.isMaximized()) {
      await mainWindow.unmaximize();
      return;
    }

    await mainWindow.maximize();
  };

  const handleCloseMainWindow = async () => {
    await getMainChromeWindow()?.close();
  };

  const handleButtonActivate = async (
    button: ButtonRecord,
    event: PointerEvent | KeyboardEvent
  ) => {
    if (selectedProgramName && !areFolderNamesEqual(readyProgram, selectedProgramName) && needsSelectedProgramConnection(button.actionId)) return;
    if (button.actionId === "top-left-button-1") {
      try {
        await handleSaveLayout();
      } catch (error) {
        console.error("Failed to save layout.", error);
        window.alert(`Layout could not be saved.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "top-left-button-2") {
      try {
        await handleLoadLayout();
      } catch (error) {
        console.error("Failed to load layout.", error);
        window.alert(`Layout could not be loaded.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "top-left-button-3") {
      try {
        await openBindsWindow();
      } catch (error) {
        console.error("Failed to open Binds.", error);
        window.alert(`Binds could not be opened.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "top-left-button-7") {
      await reloadCurrentHostWindow();
      return;
    }

    if (button.actionId === "open-settings") {
      setIsSettingsOpen(true);
      return;
    }

    if (button.actionId === "open-button-editor") {
      try {
        await openButtonEditorWindow();
      } catch (error) {
        console.error("Failed to open Buttons Editor.", error);
        window.alert(`Buttons Editor could not be opened.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "open-theme-editor") {
      try {
        await openThemeEditorWindow({ target: "FlowCell", page: "main" });
      } catch (error) {
        console.error("Failed to open Theme Editor.", error);
        window.alert(`Theme Editor could not be opened.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "top-right-button-1") {
      await handleMinimizeMainWindow();
      return;
    }

    if (button.actionId === "top-right-button-2") {
      await handleToggleMaximizeMainWindow();
      return;
    }

    if (button.actionId === "top-right-button-3") {
      await handleCloseMainWindow();
      return;
    }

    if (button.actionId === "select-program-folder" && button.folderName) {
      setSelectedProgramName(button.folderName);
      return;
    }

    if (button.actionId === "select-panel-folder" && button.folderName) {
      setSelectedPanelName(button.folderName);
      return;
    }

    if (button.actionId === "add-program-folder") {
      try {
        await openAddProgramWindow();
      } catch (error) {
        console.error("Failed to open Add Program.", error);
        window.alert(`Add Program could not be opened.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "add-panel-folder") {
      if (!selectedProgramName) {
        window.alert("Select a program before adding a panel.");
        return;
      }

      try {
        await openAddPanelWindow(selectedProgramName);
      } catch (error) {
        console.error("Failed to open Add Panel.", error);
        window.alert(`Add Panel could not be opened.\n\n${formatErrorMessage(error)}`);
      }
      return;
    }

    if (button.actionId === "add-panel-script") {
      if (!selectedProgramName) {
        window.alert("Select a program before adding a Button.");
        return;
      }

      if (!selectedPanelName) {
        window.alert("Select a panel before adding a Button.");
        return;
      }

      try {
        await openButtonEditorWindow({
          programName: selectedProgramName,
          panelName: selectedPanelName,
          lockImportDestination: true
        });
      } catch (error) {
        console.error(`Failed to add Button for ${selectedProgramName}.`, error);
        window.alert(`Button could not be added.\n\n${formatErrorMessage(error)}`);
      }

      return;
    }

    if (button.actionId === "add-panel-macro") {
      if (!selectedProgramName) {
        window.alert("Select a program before adding a macro.");
        return;
      }

      if (!selectedPanelName) {
        window.alert("Select a panel before adding a macro.");
        return;
      }

      await openMacroLabWindow({
        programName: selectedProgramName,
        panelName: selectedPanelName,
        attachToPanel: true
      });
      return;
    }

    if (button.actionId === "open-macro-lab") {
      if (!selectedProgramName) {
        window.alert("Select a program before opening Macro Lab.");
        return;
      }

      if (!selectedPanelName) {
        window.alert("Select a panel before opening Macro Lab.");
        return;
      }

      await openMacroLabWindow({
        programName: selectedProgramName,
        panelName: selectedPanelName
      });
      return;
    }

    if (button.actionId === "pop-panel-script") {
      await handleOpenPanelPop();
      return;
    }

    if (button.actionId === "open-panel-pop-file") {
      if (panelPopoutPresets.length > 0) {
        const target = event.currentTarget;
        const rect = target instanceof Element ? target.getBoundingClientRect() : null;
        setPanelPopMenu((current) => current ? null : {
          left: rect?.left ?? button.x,
          top: (rect?.bottom ?? button.y + button.height) + 6
        });
        return;
      }
      await handleChoosePanelPop();
      return;
    }

    if (button.actionId === "open-fan-setup-menu") {
      if (!fanMenuDisabled) await handleOpenQuickDefaultFan();
      return;
    }

    if (button.actionId === "edit-fan-setups") {
      if (!fanOptionsDisabled) handleOpenFanOptions();
      return;
    }

    if (button.actionId === "edit-button-layout") {
      if (orderButtonDisabled) {
        return;
      }

      await handleOpenButtonOrder();
      return;
    }

    if (button.actionId === "toggle-all-panel-scripts") {
      if (toggleAllPanelScriptsDisabled) {
        return;
      }

      setSelectedPanelScriptFileNames((current) => {
        const currentSelection = new Set(current);
        const hasEverySelectableScript =
          selectablePanelScriptFileNames.length > 0 &&
          selectablePanelScriptFileNames.every((fileName) => currentSelection.has(fileName));
        return hasEverySelectableScript ? [] : [...selectablePanelScriptFileNames];
      });
      return;
    }

    if (button.actionId === "delete-selected-panel-scripts") {
      if (deleteSelectedPanelScriptsDisabled) {
        return;
      }

      await deletePanelScriptFileNames(selectedPanelScriptFileNames);
      return;
    }

    if (isPanelScriptButtonAction(button.actionId) && button.scriptFileName) {
      togglePanelScriptSelection(button.scriptFileName);
      return;
    }
  };

  const handleButtonDoubleActivate = async (
    button: ButtonRecord,
    event: MouseEvent
  ) => {
    if (
      button.disabled || (selectedProgramName && !areFolderNamesEqual(readyProgram, selectedProgramName)) ||
      !isPanelScriptButtonAction(button.actionId) ||
      !button.scriptFileName
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const matchedRecord =
      resolvedPanelScriptsByFileName.get(button.scriptFileName) ?? null;
    try {
      await handlePerformPanelScriptPrimaryAction(button.scriptFileName, matchedRecord, event);
    } catch (error) {
      console.error(`Button '${button.label}' could not run.`, error);
      window.alert(`Button '${button.label}' could not run.\n\n${formatErrorMessage(error)}`);
      throw error;
    }
  };

  const canonicalPresentationForMainButton = (button: ButtonRecord) => {
    if (button.scriptFileName && selectedProgramName && selectedPanelName) {
      return canonicalPresentationsBySource.get(
        canonicalButtonSourceKey(
          selectedProgramName,
          selectedPanelName,
          button.scriptFileName
        )
      );
    }
    return canonicalPanelOwnerPresentations.byButtonId.get(button.id) ??
      resolveFlowCellMainPagePresentation(buttonDocument, button);
  };

  const withConnectionAvailability = (button: ButtonRecord): ButtonRecord =>
    selectedProgramName && !areFolderNamesEqual(readyProgram, selectedProgramName) && needsSelectedProgramConnection(button.actionId)
      ? { ...button, disabled: true }
      : button;

  const renderIndependentButton = (button: ButtonRecord) => {
    button = withConnectionAvailability(button);
    const presentation = canonicalPresentationForMainButton(button);
    const inPanel = Boolean(button.scriptFileName);
    if (!presentation) {
      return inPanel ? null : (
        <MainControlHost
          key={button.id}
          control={button}
          onActivate={handleButtonActivate}
          onRequestContextMenu={handleButtonContextMenu}
        />
      );
    }
    const { placement } = presentation;
    const scale = inPanel ? Math.min(
      1,
      panelViewport.maxButtonWidth / placement.width,
      panelViewport.maxButtonHeight / placement.height
    ) : 1;
    return (
      <MainButtonHost
        key={button.id}
        button={button}
        absolute={!inPanel}
        canonicalPresentation={scale === 1 ? presentation : {
          ...presentation,
          placement: { ...placement, width: placement.width * scale, height: placement.height * scale }
        }}
        onActivate={handleButtonActivate}
        onDoubleActivate={handleButtonDoubleActivate}
        onRequestContextMenu={handleButtonContextMenu}
      />
    );
  };

  const folderRailLists = ["program-rail", "panel-rail"].map((railId) => ({
    rail: rails.find((rail) => rail.id === railId)!,
    buttons: independentlyPositionedButtons.filter((button) => button.railId === railId &&
      (button.actionId === "select-program-folder" || button.actionId === "select-panel-folder"))
  }));
  const scrollingFolderIds = new Set(folderRailLists.filter(({ buttons }) => buttons.length > 10)
    .flatMap(({ buttons }) => buttons.map((button) => button.id)));

  return (
    <>{!mainMinimized ? <main
      className={[
        "main-page",
        spaceDragActive ? "main-page--space-drag" : "",
        spaceDragging ? "main-page--dragging" : ""
      ]
        .filter(Boolean)
        .join(" ")}
      onPointerDownCapture={handleMainShellPointerDown}
      onScrollCapture={(event) => {
        const element = event.target;
        if (!(element instanceof HTMLElement) || !element.dataset.mainScrollKey) return;
        mainScrollPositions.current.set(element.dataset.mainScrollKey, {
          top: element.scrollTop,
          left: element.scrollLeft
        });
      }}
      onPointerMove={handleRailHoverPointerMove}
      onPointerLeave={() => {
        setHoveredRailId(null);
      }}
      onPointerUp={() => setSpaceDragging(false)}
      onPointerCancel={() => {
        setSpaceDragging(false);
      }}
    >
      <ExactPageFrame page={pageFrame}>
        {buttonBootstrapError ? (
          <section
            className="main-page__bootstrap-error"
            role="alert"
            aria-live="assertive"
          >
            <strong>Canonical Button state warning</strong>
            <p>{buttonBootstrapError}</p>
            <button
              type="button"
              className="main-page__bootstrap-error-close"
              aria-label="Dismiss canonical Button state warning"
              onClick={() => setButtonBootstrapError(null)}
            >
              ×
            </button>
          </section>
        ) : null}
        {selectedProgramName && !areFolderNamesEqual(readyProgram, selectedProgramName) ? (
          <section className="main-page__bootstrap-error" role={programConnectionError ? "alert" : "status"} style={{ left: 18, top: 18, right: "auto", bottom: "auto" }}>
            <strong>{programConnectionError ? `${selectedProgramName} connection failed` : `Connecting ${selectedProgramName}…`}</strong>
            {programConnectionError ? <><p>{programConnectionError}</p><button type="button" onClick={() => setProgramConnectionRetry((value) => value + 1)}>Retry connection</button></> : null}
          </section>
        ) : null}
        <div className="main-page__page" inert={!mainRevealed} style={mainRevealed ? undefined : { opacity: 0 }}>
          <div
            className="main-page__background"
            aria-hidden="true"
            style={{ backgroundImage: `var(--flowcell-main-background-image, url(${mainBackground}))` }}
          />
          <div className="main-page__content" style={MAIN_PAGE_CONTENT_STYLE}>
          {rails.map((rail) => (
            <RailSurface
              key={rail.id}
              rail={rail}
              isHovered={hoveredRailId === rail.id}
              motion={motionSettings.railHover}
            />
          ))}
          {buttonDocument && topLeftActionButtons.length > 0 ? (
            <div
              className="main-page__button-group main-page__button-group--placement-layer"
              style={MAIN_PAGE_BASE_MASK_STYLE}
            >
              {topLeftActionButtons.map((button) => (
                resolveFlowCellMainPagePresentation(buttonDocument, button) ? <MainButtonHost
                  key={button.id}
                  button={withConnectionAvailability(button)}
                  canonicalPresentation={resolveFlowCellMainPagePresentation(buttonDocument, button)!}
                  onActivate={handleButtonActivate}
                  onRequestContextMenu={handleButtonContextMenu}
                /> : <MainControlHost
                  key={button.id}
                  control={withConnectionAvailability(button)}
                  onActivate={handleButtonActivate}
                  onRequestContextMenu={handleButtonContextMenu}
                />
              ))}
            </div>
          ) : null}
          {buttonDocument && topRightActionButtons.length > 0 ? (
            <div
              className="main-page__button-group main-page__button-group--placement-layer"
              style={MAIN_PAGE_BASE_MASK_STYLE}
            >
              {topRightActionButtons.map((button) => (
                resolveFlowCellMainPagePresentation(buttonDocument, button) ? <MainButtonHost
                  key={button.id}
                  button={withConnectionAvailability(button)}
                  canonicalPresentation={{ ...resolveFlowCellMainPagePresentation(buttonDocument, button)!,
                    skin: popLook?.skin ?? getMainKeyButtonSkin("Pop", button.width) }}
                  onActivate={handleButtonActivate}
                  onRequestContextMenu={handleButtonContextMenu}
                /> : <MainControlHost
                  key={button.id}
                  control={withConnectionAvailability(button)}
                  onActivate={handleButtonActivate}
                  onRequestContextMenu={handleButtonContextMenu}
                />
              ))}
            </div>
          ) : null}
          {buttonDocument ? independentlyPositionedButtons.map((button) =>
            scrollingFolderIds.has(button.id) ? null : renderIndependentButton(button)) : null}
          {buttonDocument ? folderRailLists.filter(({ buttons }) => buttons.length > 10).map(({ rail, buttons }) => {
            const top = 117.758993;
            const step = Math.max(49.726618, ...buttons.map((button) => button.height + 12.431654));
            const firstY = 125.758993;
            return <section key={rail.id} className="main-page__folder-rail-scroll"
              data-main-scroll-key={`rail:${rail.id}`}
              aria-label={rail.name + " folders"} tabIndex={0}
              style={{ left: rail.x, top, width: rail.width, height: 640 - top }}>
              <div style={{ position: "relative", height: firstY - top + buttons.length * step }}>
                <div style={{ position: "absolute", left: -rail.x, top: -top }}>
                  {buttons.map((button, index) => renderIndependentButton({ ...button, y: firstY + index * step }))}
                </div>
              </div>
            </section>;
          }) : null}
          {buttonDocument && panelButtons.length > 0 ? (
            <section
              key={canonicalProgramPanelKey(selectedProgramName ?? "", selectedPanelName ?? "")}
              className="main-page__panel-buttons"
              data-main-scroll-key={`panel:${canonicalProgramPanelKey(selectedProgramName ?? "", selectedPanelName ?? "")}`}
              aria-label="Panel Buttons"
              inert={Boolean(selectedProgramName && !areFolderNamesEqual(readyProgram, selectedProgramName))}
              tabIndex={0}
              style={{
                left: panelViewport.x,
                top: panelViewport.y,
                width: panelViewport.width,
                height: panelViewport.height,
                paddingLeft: panelViewport.paddingLeft,
                "--panel-button-gap": `${PANEL_BUTTON_GAP}px`
              } as CSSProperties}
            >
              {panelButtons.map(renderIndependentButton)}
            </section>
          ) : null}
          </div>
          {panelPopMenu ? (
            <>
              <div className="fan-setup-menu__backdrop" aria-hidden="true" onMouseDown={() => setPanelPopMenu(null)} />
              <div className="fan-setup-menu" role="menu" aria-label="Load Collections Pop-out"
                style={{ left: panelPopMenu.left, top: panelPopMenu.top }} onMouseDown={(event) => event.stopPropagation()}>
                <div className="fan-setup-menu__title">Collections Pop-outs</div>
                {panelPopoutPresets.map((preset) => <CanonicalActionButton key={preset.id}
                  id={`panel-pop-preset:${preset.id}`} label={preset.label} className="fan-setup-menu__item"
                  onActivate={async () => {
                    setPanelPopMenu(null);
                    const path = panelPopoutPresetPath(preset.id);
                    try { await openMainPopChoice({ path, choiceId: stableMainPopChoiceId(path) }); }
                    catch (error) { window.alert(`Pop window could not be opened.\n\n${formatErrorMessage(error)}`); }
                  }} />)}
                <CanonicalActionButton id="panel-pop-preset:browse" label="Browse saved Pop-out…"
                  className="fan-setup-menu__item" onActivate={async () => { setPanelPopMenu(null); await handleChoosePanelPop(); }} />
              </div>
            </>
          ) : null}
          {contextMenu &&
          contextMenuButton &&
          (isScriptContextMenu || isProgramFolderContextMenu || isPanelFolderContextMenu) ? (
            <>
              <div
                className="button-context-menu__backdrop"
                aria-hidden="true"
                onMouseDown={closeContextMenu}
              />
              <div
                className="button-context-menu"
                role="menu"
                aria-label={`Actions for ${contextMenuButton.label}`}
                style={{
                  left: `${contextMenu.x}px`,
                  top: `${contextMenu.y}px`
                }}
                onMouseDown={(event) => event.stopPropagation()}
              >
                {isScriptContextMenu ? (
                  <>
                    {contextMenu.hasEditableInputs && contextBrushButton ? <CanonicalActionButton
                      id={`button-context-inputs:${contextMenuButton.id}`}
                      label="Edit Inputs…"
                      className="button-context-menu__item"
                      onActivate={async () => {
                        const selected = contextBrushButton;
                        closeContextMenu();
                        try { await editButtonInputs(selected); }
                        catch (error) { window.alert(formatErrorMessage(error)); }
                      }}
                    /> : null}
                    {contextBrushButton?.metadata.kritaBrushId ? <CanonicalActionButton
                      id={`button-context-brush-panel:${contextMenuButton.id}`}
                      label="Add to panel"
                      className="button-context-menu__item"
                      onActivate={async () => {
                        const brush = contextBrushButton;
                        closeContextMenu();
                        const panels = await listPanelFolders("Krita");
                        const target = window.prompt(`Add this brush to a Krita panel:\n${panels.join(", ")}`, selectedPanelName ?? "Brushes");
                        if (!target?.trim()) return;
                        try { await addKritaBrushToPanel(brush, target); }
                        catch (error) { window.alert(formatErrorMessage(error)); }
                      }}
                    /> : null}
                    <CanonicalActionButton
                      id={`button-context-description:${contextMenuButton.id}`}
                      label="Update Description"
                      className="button-context-menu__item"
                      onActivate={() => editContextMenuButtonText("tooltip")}
                    />
                    <CanonicalActionButton
                      id={`button-context-rename:${contextMenuButton.id}`}
                      label="Rename Button"
                      className="button-context-menu__item"
                      onActivate={() => editContextMenuButtonText("label")}
                    />
                    <CanonicalActionButton
                      id={`button-context-binds:${contextMenuButton.id}`}
                      label="Binds"
                      className="button-context-menu__item"
                      onActivate={handleBindsContextMenuButton}
                    />
                    <CanonicalActionButton
                      id={`button-context-delete:${contextMenuButton.id}`}
                      label="Delete Button"
                      className="button-context-menu__item"
                      onActivate={() => {
                        void handleDeleteContextMenuButton();
                      }}
                    />
                  </>
                ) : null}
                {isProgramFolderContextMenu ? (
                  <>
                    {/* Keyed to the real Program folder, so renaming the Program Button keeps this item. */}
                    {contextMenuButton.folderName?.toLowerCase() === "blender" ? <CanonicalActionButton
                      id={`button-context-update-blender:${contextMenuButton.id}`}
                      label="Update Blender"
                      className="button-context-menu__item"
                      onActivate={async () => {
                        closeContextMenu();
                        try { await openUpdateBlenderWindow(); }
                        catch (error) { window.alert(formatErrorMessage(error)); }
                      }}
                    /> : null}
                    <CanonicalActionButton
                      id={`button-context-rename-program:${contextMenuButton.id}`}
                      label="Rename Program Button"
                      className="button-context-menu__item"
                      onActivate={() => {
                        void handleRenameProgramContextMenuButton();
                      }}
                    />
                    <CanonicalActionButton
                      id={`button-context-delete-program:${contextMenuButton.id}`}
                      label="Delete Program"
                      className="button-context-menu__item"
                      onActivate={() => {
                        void handleDeleteProgramContextMenuButton();
                      }}
                    />
                  </>
                ) : null}
                {isPanelFolderContextMenu ? (
                  <>
                    <CanonicalActionButton
                      id={`button-context-rename-panel:${contextMenuButton.id}`}
                      label="Rename Panel"
                      className="button-context-menu__item"
                      onActivate={() => {
                        void handleRenamePanelContextMenuButton();
                      }}
                    />
                    <CanonicalActionButton
                      id={`button-context-delete-panel:${contextMenuButton.id}`}
                      label="Delete Panel"
                      className="button-context-menu__item"
                      onActivate={() => {
                        void handleDeletePanelContextMenuButton();
                      }}
                    />
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {isFanOptionsOpen ? (
            <>
              <div className="main-page__settings-backdrop" aria-hidden="true" onMouseDown={handleCloseFanOptions} />
              <section className="main-page__settings main-page__fan-options" role="dialog" aria-modal="true"
                aria-label="Fan Options" onMouseDown={(event) => event.stopPropagation()}
                aria-busy={fanStyleBusy}
                onKeyDown={(event) => { if (event.key === "Escape") handleCloseFanOptions(); }}>
                <header className="main-page__settings-header">
                  <h2>Fan Options</h2>
                  <button type="button" className="main-page__settings-close" aria-label="Close Fan Options"
                    autoFocus disabled={fanStyleBusy} onClick={handleCloseFanOptions}>X</button>
                </header>
                <fieldset className="main-page__fan-options-group">
                  <legend>Animation</legend>
                  {BUTTON_FAN_STYLE_CATALOG.map((style) => <button key={style.id} type="button"
                    className="main-page__fan-style" disabled={fanStyleBusy}
                    aria-pressed={pendingFanStyleId === style.id}
                    onClick={() => setPendingFanStyleId(style.id)}>{style.name}</button>)}
                </fieldset>
                <fieldset className="main-page__fan-options-group">
                  <legend>Direction</legend>
                  <div className="main-page__fan-directions">
                    {MAIN_FAN_DIRECTIONS.map((direction) => <button key={direction.id} type="button"
                      className="main-page__fan-direction" disabled={fanStyleBusy}
                      aria-pressed={pendingFanDirection === direction.id}
                      onClick={() => setPendingFanDirection(direction.id)}>{direction.name}</button>)}
                  </div>
                </fieldset>
                <button type="button" className="main-page__fan-apply" disabled={fanStyleBusy || !pendingFanStyleId}
                  onClick={() => void handleApplyFanStyle()}>Apply</button>
              </section>
            </>
          ) : null}
          {isLayoutSaveOptionsOpen && pendingLayoutSnapshot ? (
            <>
              <div className="main-page__settings-backdrop" aria-hidden="true" onMouseDown={handleCancelSaveLayout} />
              <section
                className="main-page__settings main-page__layout-save-options"
                role="dialog"
                aria-modal="true"
                aria-label="Save Layout"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <header className="main-page__settings-header">
                  <h2>Save Layout</h2>
                  <button type="button" className="main-page__settings-close" aria-label="Close Save Layout"
                    onClick={handleCancelSaveLayout}>X</button>
                </header>
                <p>Choose which Button windows belong in this layout. If a Button is open both grouped and individually, select the position you want to save.</p>
                <fieldset className="main-page__fan-options-group">
                  <legend>Button windows</legend>
                  {pendingLayoutSnapshot.Windows.map((windowEntry, index) => {
                    const isButtonWindow = windowEntry.Kind === "button-popout" || windowEntry.Kind === "button-fan";
                    if (!isButtonWindow) return null;
                    const identity = layoutButtonIdentity(windowEntry);
                    const duplicate = identity && pendingLayoutSnapshot.Windows.filter((candidate) =>
                      layoutButtonIdentity(candidate) === identity).length > 1;
                    const label = [windowEntry.ProgramName, windowEntry.PanelName,
                      windowEntry.Kind === "button-fan" ? "Fan" : "Pop-out",
                      duplicate ? windowEntry.WindowMode === "program-monitor" ? "grouped" : "individual" : null
                    ].filter(Boolean).join(" / ");
                    const key = String(index);
                    return (
                      <label key={key} className="main-page__settings-option">
                        <input type="checkbox" checked={pendingLayoutWindowKeys.includes(key)}
                          onChange={() => setPendingLayoutWindowKeys((current) =>
                            toggleLayoutButtonSelection(pendingLayoutSnapshot.Windows, current, index))} />
                        <span>{label || "Button window"}</span>
                      </label>
                    );
                  })}
                </fieldset>
                <fieldset className="main-page__fan-options-group">
                  <legend>Window arrangement</legend>
                  <label className="main-page__settings-option">
                    <input type="radio" name="layout-window-mode" checked={pendingLayoutGroupMode === "individual"}
                      onChange={() => setPendingLayoutGroupMode("individual")} />
                    <span>Keep individual popouts</span>
                  </label>
                  <label className="main-page__settings-option">
                    <input type="radio" name="layout-window-mode" checked={pendingLayoutGroupMode === "program-monitor"}
                      onChange={() => setPendingLayoutGroupMode("program-monitor")} />
                    <span>One window per program per monitor (uses less memory for when you have a permanent layout)</span>
                  </label>
                </fieldset>
                <div className="main-page__settings-actions">
                  <button type="button" className="main-page__fan-apply" onClick={() => void handleConfirmSaveLayout().catch((error) => {
                    console.error("Failed to save layout.", error);
                    window.alert(`Layout could not be saved.\n\n${formatErrorMessage(error)}`);
                  })}>Save Layout</button>
                  <button type="button" className="main-page__fan-apply" onClick={handleCancelSaveLayout}>Cancel</button>
                </div>
              </section>
            </>
          ) : null}
          {isSettingsOpen ? (
            <>
              <div
                className="main-page__settings-backdrop"
                aria-hidden="true"
                onMouseDown={() => setIsSettingsOpen(false)}
              />
              <section
                className="main-page__settings"
                role="dialog"
                aria-modal="true"
                aria-label="FlowCell Settings"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <header className="main-page__settings-header">
                  <h2>Settings</h2>
                  <button
                    type="button"
                    className="main-page__settings-close"
                    aria-label="Close settings"
                    onClick={() => setIsSettingsOpen(false)}
                  >
                    X
                  </button>
                </header>
                <label className="main-page__settings-option">
                  <input
                    type="checkbox"
                    checked={startupSettings.loadLastLayoutOnStartup}
                    onChange={(event) =>
                      handleStartupSettingChange({
                        loadLastLayoutOnStartup: event.target.checked
                      })
                    }
                  />
                  <span>Load last layout on startup</span>
                </label>
                <label className="main-page__settings-option">
                  <input
                    type="checkbox"
                    checked={startupSettings.minimizeMainOnStartup}
                    onChange={(event) =>
                      handleStartupSettingChange({
                        minimizeMainOnStartup: event.target.checked
                      })
                    }
                  />
                  <span>Minimize main page on startup</span>
                </label>
              </section>
            </>
          ) : null}
        </div>
      </ExactPageFrame>
    </main> : null}
    {buttonBootstrapReady && windowsSetupPending && mainWindowActive ? (
      <WindowsSetup
        onStartupReady={() => setWindowsSetupComplete(true)}
        onComplete={() => { setWindowsSetupComplete(true); setWindowsSetupPending(false); }}
      />
    ) : null}
    </>
  );
}
