import { invoke } from "@tauri-apps/api/core";
import { packButtonDocumentTransport, unpackButtonDocumentTransport } from "./buttonDocumentTransport.js";
import type {
  ButtonExecutionTarget,
  ButtonPlacement,
  ButtonRecord,
  ButtonSourceIdentity,
  ButtonStateDocument,
  ButtonSurface,
  ButtonToolField,
  ButtonToolSetChildBehavior,
  ButtonRect
} from "../types.js";
import {
  DEFAULT_BUTTON_SURFACE_ID,
  createButtonStateDocument,
  cloneButtonDocument,
  ensureMainPageSkinDefaults
} from "./buttonDefaults.js";
import { MAIN_KEY_BUTTON_SKIN_ID } from "../skins/mainKeyButtonSkin.js";
import { DEFAULT_BUTTON_SKIN, enableDefaultGrayHoverHighlightOnce, getDefaultButtonSize } from "../skins/defaultButtonSkin.js";
import {
  buttonSpacingPixelsFromMillimeters,
  buttonRectsOverlap,
  createStarterButtonLayout
} from "../geometry/buttonGeometry.js";
import {
  normalizeLoadedButtonStateDocument,
  parseButtonStateDocumentJson,
  validateButtonStateDocument
} from "./buttonStateValidation.js";
import { cleanUpButtonDocumentSkins } from "./buttonSkinCleanup.js";
import { createButtonSourceIdentity } from "./sourceIdentity.js";
import { arrangeDefaultPanelButtons, defaultPanelButtonSize } from "./buttonPanelDefaults.js";
import { applyInstalledSourceUpdate } from "./sourceUpdateOperations.js";
import { repairLegacyAlignmentToolSet } from "./alignmentToolSetLegacyRepair.js";
import { prepareLastLayoutPanelUpdates } from "./lastLayoutPanelUpdates.js";
import { readLastLayoutPath } from "../../lib/startupSettings.js";
import type { LayoutSnapshot } from "../../types.js";
import { validateInstalledButtonLayout } from "./installedButtonLayoutValidation.js";
import { DEFAULT_MAIN_LOOK } from "./defaultMainLook.js";
import { resolveInstalledToolFields } from "./installedToolFields.js";
import { assignInstalledToolSetSkins, type InstalledToolSetAppearance, type InstalledToolSetPlacementPresentation } from "./installedToolSetSkins.js";
import { normalizeGridToolSetPaintOrder } from "./toolsetLayoutOrder.js";
import {
  validateButtonPlacementFile,
  type ButtonPlacementFile
} from "./buttonPlacementFile.js";
import {
  normalizeButtonSettingsFile,
  validateButtonSettingsFile,
  type ButtonSettingsFile,
  type ButtonSettingsPlacementKind
} from "./buttonSettingsFile.js";

export interface InstalledButtonChildResult {
  slot: string;
  label: string;
  tooltip?: string;
  executionTarget: ButtonExecutionTarget;
}

export interface InstalledButtonLayout {
  mode?: "grid";
  width?: number;
  height?: number;
  placements?: Record<string, ButtonRect & { zIndex?: number }>;
  placementPresentation?: Record<string, InstalledToolSetPlacementPresentation>;
  fields?: ButtonToolField[];
  childBehaviors?: Record<string, ButtonToolSetChildBehavior>;
  appearance?: InstalledToolSetAppearance;
  updatePolicy?: {
    appendMissingChildSlots?: boolean;
  };
}

export interface InstallButtonSourceResult {
  ownerButtonId: string;
  themeContributionOnly?: boolean;
  sourceIdentity: ButtonSourceIdentity;
  executionTarget: ButtonExecutionTarget | null;
  label: string;
  tooltip: string;
  children: InstalledButtonChildResult[];
  previousDefaultLabel?: string;
  layout?: InstalledButtonLayout;
  updateTransactionToken?: string;
}

export interface InstallButtonSourceRequest {
  ownerButtonId: string;
  programName: string;
  panelName: string;
  sourcePath: string;
  importKind: "script" | "tool-set" | "auto";
  bundledSourceId?: string;
  bundledSourceVersion?: string;
}

interface LegacyButtonBootstrapResult {
  migrationToken: string;
  installs: Record<string, unknown>[];
}

interface BundledProgramSourceSyncEntry {
  programName: string;
  bundledSourceId: string;
  status: "current" | "updated" | "installed" | "not-installed" | "failed";
  message: string;
  descriptor?: Record<string, unknown>;
}

interface BundledProgramSourceSyncResponse {
  sources: BundledProgramSourceSyncEntry[];
}

export interface SynchronizeBundledButtonSourcesOptions {
  includeStarters?: boolean;
  programName?: string;
}

function isTauriWindowHost(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Early documents stamped collapsedPanelOwnerBounds with a {left: 0, top: 0}
// placeholder at fan creation, which force-placed the fan window at the
// desktop origin. A dragged anchor never lands at exactly (0,0), so treat it
// as "never anchored" and let the fan window fall back to a visible default.
function stripPlaceholderFanAnchors(document: ButtonStateDocument): ButtonStateDocument {
  for (const setup of Object.values(document.fanSetups)) {
    const bounds = setup.collapsedPanelOwnerBounds;
    if (bounds && bounds.left === 0 && bounds.top === 0) {
      delete setup.collapsedPanelOwnerBounds;
    }
  }
  return document;
}

function normalizeLoadedToolSetPaintOrder(document: ButtonStateDocument): ButtonStateDocument {
  // Installed Tool Sets currently use the grid layout contract. Normalize on
  // load as well as install/update so older saved documents cannot retain a
  // stale z-order that lets a later row or bottom control paint underneath.
  for (const unit of Object.values(document.popoutUnits)) {
    if (unit.kind !== "tool-set") continue;
    normalizeGridToolSetPaintOrder(
      unit.childPlacementIds
        .map((placementId) => document.placements[placementId])
        .filter((placement): placement is ButtonPlacement => Boolean(placement)),
      "grid"
    );
  }
  return document;
}

/** The shipped Main page settings (sizes, skins, theme overrides) on top of a new, empty document. */
function withDefaultMainLook(document: ButtonStateDocument): ButtonStateDocument {
  const look = structuredClone(DEFAULT_MAIN_LOOK) as unknown as Pick<
    ButtonStateDocument, "settings" | "surfaces" | "buttons" | "placements" | "skins" | "themeOverrides"
  >;
  const next = cloneButtonDocument(document);
  next.settings = { ...next.settings, ...look.settings };
  next.surfaces = { ...next.surfaces, ...look.surfaces };
  next.buttons = { ...next.buttons, ...look.buttons };
  next.placements = { ...next.placements, ...look.placements };
  next.skins = { ...next.skins, ...look.skins };
  next.themeOverrides = { ...next.themeOverrides, ...look.themeOverrides };
  return next;
}

function parseLoadedDocument(value: unknown): ButtonStateDocument {
  value = unpackButtonDocumentTransport(value);
  if (value === null || value === undefined || value === "") {
    return createButtonStateDocument();
  }
  const result = typeof value === "string"
    ? parseButtonStateDocumentJson(value)
    : validateButtonStateDocument(normalizeLoadedButtonStateDocument(
        typeof value === "object" && value && "document" in value
          ? (value as { document: unknown }).document
          : value
      ));
  if (!result.structurallyValid || !result.document) {
    throw new Error(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
  }
  // Saved skins stay exactly what the Buttons use, stored once; old keys become Main keys.
  return cleanUpButtonDocumentSkins(normalizeLoadedToolSetPaintOrder(stripPlaceholderFanAnchors(cloneButtonDocument(result.document))));
}

export function buttonStateDocumentsEqual(
  left: ButtonStateDocument,
  right: ButtonStateDocument
): boolean {
  const valuesEqual = (leftValue: unknown, rightValue: unknown): boolean => {
    if (leftValue === rightValue) return true;
    if (
      !leftValue ||
      !rightValue ||
      typeof leftValue !== "object" ||
      typeof rightValue !== "object"
    ) {
      return false;
    }
    if (Array.isArray(leftValue) || Array.isArray(rightValue)) {
      return Boolean(
        Array.isArray(leftValue) &&
        Array.isArray(rightValue) &&
        leftValue.length === rightValue.length &&
        leftValue.every((value, index) => valuesEqual(value, rightValue[index]))
      );
    }
    const leftRecord = leftValue as Record<string, unknown>;
    const rightRecord = rightValue as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord);
    const rightKeys = Object.keys(rightRecord);
    return Boolean(
      leftKeys.length === rightKeys.length &&
      leftKeys.every(
        (key) => Object.hasOwn(rightRecord, key) && valuesEqual(leftRecord[key], rightRecord[key])
      )
    );
  };
  return valuesEqual(left, right);
}

interface ButtonStateSnapshotLoad {
  generation: number;
  promise: Promise<ButtonStateDocument>;
}

export interface ButtonStateBootstrapResult {
  document: ButtonStateDocument;
  changed: boolean;
}

export interface ButtonStateBootstrapSequenceResult {
  initialDocument: ButtonStateDocument;
  bootstrapResult: ButtonStateBootstrapResult | null;
  error: unknown | null;
  cancelled: boolean;
}

/**
 * Makes the recovered canonical snapshot available before optional bootstrap
 * work can fail. The caller keeps that accepted snapshot when the later stage
 * returns an error.
 */
export async function runButtonStateBootstrapSequence(
  loadInitialDocument: () => Promise<ButtonStateDocument>,
  acceptInitialDocument: (document: ButtonStateDocument) => boolean,
  runBootstrap: (initialDocument: ButtonStateDocument) => Promise<ButtonStateBootstrapResult>
): Promise<ButtonStateBootstrapSequenceResult> {
  const initialDocument = await loadInitialDocument();
  if (!acceptInitialDocument(initialDocument)) {
    return {
      initialDocument,
      bootstrapResult: null,
      error: null,
      cancelled: true
    };
  }
  try {
    return {
      initialDocument,
      bootstrapResult: await runBootstrap(initialDocument),
      error: null,
      cancelled: false
    };
  } catch (error) {
    return {
      initialDocument,
      bootstrapResult: null,
      error,
      cancelled: false
    };
  }
}

let buttonStateSnapshotGeneration = 0;
let buttonStateSnapshotLoadInFlight: ButtonStateSnapshotLoad | null = null;
let buttonStateBootstrapPromise: Promise<ButtonStateBootstrapResult> | null = null;

async function loadButtonStateSnapshotInner(): Promise<ButtonStateDocument> {
  if (!isTauriWindowHost()) return createButtonStateDocument();
  const response = await invoke<unknown>("load_button_state");
  return parseLoadedDocument(response);
}

/**
 * Reads the recovered canonical document without running source migration or
 * bundled-program synchronization. All secondary windows use this path so a
 * render-time state read cannot mutate global Button state.
 */
export async function loadButtonStateDocument(): Promise<ButtonStateDocument> {
  const generation = buttonStateSnapshotGeneration;
  if (
    !buttonStateSnapshotLoadInFlight ||
    buttonStateSnapshotLoadInFlight.generation !== generation
  ) {
    buttonStateSnapshotLoadInFlight = {
      generation,
      promise: loadButtonStateSnapshotInner()
    };
  }
  const pendingLoad = buttonStateSnapshotLoadInFlight;
  try {
    return cloneButtonDocument(await pendingLoad.promise);
  } finally {
    if (buttonStateSnapshotLoadInFlight === pendingLoad) {
      buttonStateSnapshotLoadInFlight = null;
    }
  }
}

async function bootstrapButtonStateDocumentInner(): Promise<ButtonStateBootstrapResult> {
  if (!isTauriWindowHost()) {
    return { document: createButtonStateDocument(), changed: false };
  }
  const bootstrap = await invoke<LegacyButtonBootstrapResult | null>(
    "prepare_legacy_button_bootstrap"
  );
  let response = await invoke<unknown>("load_button_state");
  let document = parseLoadedDocument(response);
  const initialRevision = document.revision;
  const saved = unpackButtonDocumentTransport(response);
  if (saved === null || saved === undefined || saved === "") {
    // A computer with no saved Button state starts from the shipped Main page settings.
    document = await saveButtonStateDocument(withDefaultMainLook(document), document.revision);
  }
  if (enableDefaultGrayHoverHighlightOnce(document.skins[DEFAULT_BUTTON_SKIN.id])) {
    document = await saveButtonStateDocument(document, document.revision);
  }
  if (repairLegacyAlignmentToolSet(document)) {
    document = await saveButtonStateDocument(document, document.revision);
  }
  const finishBootstrap = async (
    candidate: ButtonStateDocument
  ): Promise<ButtonStateBootstrapResult> => {
    const synchronized = await synchronizeBundledButtonSources(candidate);
    return {
      document: synchronized,
      changed: synchronized.revision !== initialRevision
    };
  };
  if (!bootstrap) return finishBootstrap(document);

  const installs = bootstrap.installs.map(normalizeLegacyInstallResult);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (installs.every((install) => migrationInstallIsRepresented(document, install))) {
      return finishBootstrap(document);
    }
    const migrated = mergeLegacyInstallsIntoDocument(document, installs);
    try {
      return finishBootstrap(await saveButtonStateDocument(
        migrated,
        document.revision,
        [],
        bootstrap.migrationToken
      ));
    } catch (error) {
      response = await invoke<unknown>("load_button_state");
      const latest = parseLoadedDocument(response);
      if (installs.every((install) => migrationInstallIsRepresented(latest, install))) {
        return finishBootstrap(latest);
      }
      if (attempt === 0 && latest.revision !== document.revision) {
        document = latest;
        continue;
      }
      throw error;
    }
  }
  return finishBootstrap(document);
}

/** Runs legacy migration and bundled-source synchronization once from Main. */
export async function bootstrapButtonStateDocument(): Promise<ButtonStateBootstrapResult> {
  if (!buttonStateBootstrapPromise) {
    buttonStateBootstrapPromise = (async () => {
      try {
        const result = await bootstrapButtonStateDocumentInner();
        if (isTauriWindowHost()) {
          await invoke("set_button_bootstrap_failure", { message: null }).catch(() => {});
        }
        return result;
      } catch (error) {
        buttonStateBootstrapPromise = null;
        if (isTauriWindowHost()) {
          const message = error instanceof Error ? error.message : String(error);
          await invoke("set_button_bootstrap_failure", { message }).catch(() => {});
        }
        throw error;
      }
    })();
  }
  const result = await buttonStateBootstrapPromise;
  return {
    document: cloneButtonDocument(result.document),
    changed: result.changed
  };
}

export async function saveButtonStateDocument(
  document: ButtonStateDocument,
  expectedRevision: number,
  uninstallOwnerButtonIds: readonly string[] = [],
  migrationToken?: string,
  programRenameToken?: string
): Promise<ButtonStateDocument> {
  // Every save keeps only the skins Buttons use, each look stored once.
  const next = cleanUpButtonDocumentSkins(cloneButtonDocument(document));
  let saveLayoutUpdates = async () => {};
  if (isTauriWindowHost()) {
    const previous = await loadButtonStateDocument();
    if (previous.revision === expectedRevision) {
      saveLayoutUpdates = await prepareLastLayoutPanelUpdates(previous, next, readLastLayoutPath(), {
        loadLayout: (path) => invoke<LayoutSnapshot>("load_layout_snapshot", { path }),
        loadSettings: loadButtonSettingsFile,
        resolveSettingsPath: (path, program, panel) => resolveButtonSettingsFilePath(path, "pop-out", program, panel),
        saveSettings: saveButtonSettingsFile
      });
    }
  }
  next.revision = expectedRevision + 1;
  const validation = validateButtonStateDocument(next);
  if (!validation.valid) {
    throw new Error(validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
  }
  if (!isTauriWindowHost()) return next;
  buttonStateSnapshotGeneration += 1;
  let response: unknown;
  try {
    response = await invoke<unknown>("commit_button_state", {
      request: {
        document: packButtonDocumentTransport(next),
        expectedRevision,
        uninstallOwnerButtonIds: [...uninstallOwnerButtonIds],
        migrationToken,
        programRenameToken
      }
    });
  } finally {
    // A native commit can report a post-commit cleanup error after canonical
    // state was already persisted, so every attempt invalidates snapshot reads.
    buttonStateSnapshotGeneration += 1;
  }
  await saveLayoutUpdates();
  if (response === null || response === undefined) return next;
  if (typeof response === "number") return { ...next, revision: response };
  return parseLoadedDocument(response);
}

export async function saveButtonPlacementFile(
  path: string,
  file: ButtonPlacementFile
): Promise<string> {
  const validation = validateButtonPlacementFile(file);
  if (!validation.valid) {
    throw new Error(validation.issues.join("\n"));
  }
  if (!isTauriWindowHost()) {
    throw new Error("Button placement files can only be saved from the FlowCell desktop host.");
  }
  return invoke<string>("save_button_placement_file", { path, file });
}

export async function getButtonEditorDirectory(): Promise<string> {
  if (!isTauriWindowHost()) {
    throw new Error("The Button editor directory is only available from the FlowCell desktop host.");
  }
  return invoke<string>("get_button_editor_directory");
}

export async function loadButtonPlacementFile(path: string): Promise<ButtonPlacementFile> {
  if (!path.trim()) throw new Error("Button placement load path cannot be empty.");
  if (!isTauriWindowHost()) {
    throw new Error("Button placement files can only be loaded from the FlowCell desktop host.");
  }
  const file = await invoke<unknown>("load_button_placement_file", { path });
  const validation = validateButtonPlacementFile(file);
  if (!validation.valid) {
    throw new Error(validation.issues.join("\n"));
  }
  return file as ButtonPlacementFile;
}

export async function getButtonSettingsDirectory(
  placementKind: ButtonSettingsPlacementKind,
  programName: string,
  panelName: string
): Promise<string> {
  if (!isTauriWindowHost()) {
    throw new Error("Button settings directories are only available from the FlowCell desktop host.");
  }
  return invoke<string>("get_button_settings_directory", {
    placementKind,
    programName,
    panelName
  });
}

function legacyButtonSettingsFileName(
  path: string,
  placementKind: ButtonSettingsPlacementKind
): string | null {
  const trimmedPath = path.trim();
  const legacyFolder = placementKind === "main-page"
    ? "Main Page"
    : placementKind === "pop-out"
      ? "Pop-out"
      : "Fan";
  const normalizedPath = trimmedPath.replace(/\//g, "\\");
  const legacyMarker = `\\Button editor\\${legacyFolder}\\`;
  const legacyMarkerIndex = normalizedPath.toLowerCase().lastIndexOf(
    legacyMarker.toLowerCase()
  );
  if (legacyMarkerIndex < 0) return null;

  const fileName = normalizedPath.slice(legacyMarkerIndex + legacyMarker.length);
  if (
    !fileName ||
    fileName.includes("\\") ||
    !fileName.toLowerCase().endsWith(".flowcell-button-settings.json")
  ) {
    return null;
  }
  return fileName;
}

export function rebaseLegacyButtonSettingsFilePath(
  path: string,
  placementKind: ButtonSettingsPlacementKind,
  scopedDirectory: string
): string {
  const trimmedPath = path.trim();
  const fileName = legacyButtonSettingsFileName(trimmedPath, placementKind);
  if (!fileName) return trimmedPath;
  const separator = scopedDirectory.includes("\\") ? "\\" : "/";
  return `${scopedDirectory.replace(/[\\/]+$/g, "")}${separator}${fileName}`;
}

export async function resolveButtonSettingsFilePath(
  path: string,
  placementKind: ButtonSettingsPlacementKind,
  programName: string,
  panelName: string
): Promise<string> {
  if (!legacyButtonSettingsFileName(path, placementKind)) return path.trim();
  const scopedDirectory = await getButtonSettingsDirectory(
    placementKind,
    programName,
    panelName
  );
  return rebaseLegacyButtonSettingsFilePath(path, placementKind, scopedDirectory);
}

export async function saveButtonSettingsFile(
  path: string,
  file: ButtonSettingsFile,
  createNew = false
): Promise<string> {
  const validation = validateButtonSettingsFile(file);
  if (!validation.valid) throw new Error(validation.issues.join("\n"));
  if (!isTauriWindowHost()) {
    throw new Error("Button settings files can only be saved from the FlowCell desktop host.");
  }
  return invoke<string>("save_button_settings_file", { path, file: packButtonDocumentTransport(file), createNew });
}

/** Whether a Button settings file is still on disk; a saved layout leaves out a Pop-out whose file was deleted. */
export async function buttonSettingsFileExists(path: string): Promise<boolean> {
  if (!path.trim()) return false;
  // Only the desktop host can look; elsewhere loading reports why it cannot read the file.
  if (!isTauriWindowHost()) return true;
  return invoke<boolean>("button_settings_file_exists", { path });
}

export async function loadButtonSettingsFile(path: string): Promise<ButtonSettingsFile> {
  if (!path.trim()) throw new Error("Button settings load path cannot be empty.");
  if (!isTauriWindowHost()) {
    throw new Error("Button settings files can only be loaded from the FlowCell desktop host.");
  }
  const file = normalizeButtonSettingsFile(
    unpackButtonDocumentTransport(await invoke<unknown>("load_button_settings_file", { path }))
  );
  const validation = validateButtonSettingsFile(file);
  if (!validation.valid) throw new Error(validation.issues.join("\n"));
  return file as ButtonSettingsFile;
}

export async function initializeButtonSettingsDefault(
  placementKind: ButtonSettingsPlacementKind,
  surfaceId: string,
  file: ButtonSettingsFile,
  expectedRevision: number
): Promise<string> {
  const validation = validateButtonSettingsFile(file);
  if (!validation.valid) throw new Error(validation.issues.join("\n"));
  if (!isTauriWindowHost()) {
    throw new Error("Button settings defaults are only available from the FlowCell desktop host.");
  }
  return invoke<string>("initialize_button_settings_default", {
    placementKind,
    surfaceId,
    file: packButtonDocumentTransport(file),
    expectedRevision
  });
}

export async function loadButtonSettingsDefault(
  placementKind: ButtonSettingsPlacementKind,
  surfaceId: string
): Promise<ButtonSettingsFile | null> {
  if (!isTauriWindowHost()) {
    throw new Error("Button settings defaults are only available from the FlowCell desktop host.");
  }
  const loaded = await invoke<unknown>("load_button_settings_default", {
    placementKind,
    surfaceId
  });
  const file = normalizeButtonSettingsFile(unpackButtonDocumentTransport(loaded));
  if (file === null || file === undefined) return null;
  const validation = validateButtonSettingsFile(file);
  if (!validation.valid) throw new Error(validation.issues.join("\n"));
  return file as ButtonSettingsFile;
}

export async function updateButtonSettingsDefault(
  placementKind: ButtonSettingsPlacementKind,
  surfaceId: string,
  file: ButtonSettingsFile,
  expectedRevision: number
): Promise<string> {
  const validation = validateButtonSettingsFile(file);
  if (!validation.valid) throw new Error(validation.issues.join("\n"));
  if (!isTauriWindowHost()) {
    throw new Error("Button settings defaults are only available from the FlowCell desktop host.");
  }
  return invoke<string>("update_button_settings_default", {
    placementKind,
    surfaceId,
    file: packButtonDocumentTransport(file),
    expectedRevision
  });
}

export async function getButtonSkinDirectory(): Promise<string> {
  if (!isTauriWindowHost()) {
    throw new Error("The Button skin directory is only available from the FlowCell desktop host.");
  }
  return invoke<string>("get_button_skin_directory");
}

export async function openButtonSkinDirectory(): Promise<string> {
  if (!isTauriWindowHost()) {
    throw new Error("The Button skin directory is only available from the FlowCell desktop host.");
  }
  return invoke<string>("open_button_skin_directory");
}

export async function listButtonSkinFiles(): Promise<string[]> {
  if (!isTauriWindowHost()) return [];
  return invoke<string[]>("list_button_skin_files");
}

export async function loadButtonSkinFile(path: string): Promise<string> {
  if (!path.trim()) throw new Error("Button skin load path cannot be empty.");
  if (!isTauriWindowHost()) {
    throw new Error("Button skin files can only be loaded from the FlowCell desktop host.");
  }
  return invoke<string>("load_button_skin_file", { path });
}

export async function saveButtonSkinFile(path: string, source: string): Promise<string> {
  if (!path.trim()) throw new Error("Button skin save path cannot be empty.");
  if (!source.trim()) throw new Error("Button skin source cannot be empty.");
  if (!isTauriWindowHost()) {
    throw new Error("Button skin files can only be saved from the FlowCell desktop host.");
  }
  return invoke<string>("save_button_skin_file", { path, source });
}

function normalizeInstallResult(
  request: InstallButtonSourceRequest,
  response: Record<string, unknown>
): InstallButtonSourceResult {
  const rawIdentity = (response.sourceIdentity ?? {}) as Record<string, unknown>;
  const owner = (response.owner ?? {}) as Record<string, unknown>;
  const sharedEvents = response.events && typeof response.events === "object"
    ? response.events as Record<string, never>
    : undefined;
  const identity = createButtonSourceIdentity(
    String(rawIdentity.programName ?? rawIdentity.displayProgramName ?? request.programName),
    String(rawIdentity.panelName ?? rawIdentity.displayPanelName ?? request.panelName),
    String(rawIdentity.fileName ?? rawIdentity.displayFileName ?? "")
  );
  if (!identity.normalizedFileName) {
    throw new Error("The installed Button source did not return a stable file identity.");
  }
  const ownerTarget = (owner.executionTarget ?? null) as ButtonExecutionTarget | null;
  return {
    ownerButtonId: String(response.ownerButtonId ?? request.ownerButtonId),
    themeContributionOnly: response.themeContributionOnly === true,
    sourceIdentity: identity,
    executionTarget: ownerTarget && sharedEvents
      ? { ...ownerTarget, events: { ...(ownerTarget.events ?? {}), ...sharedEvents } }
      : ownerTarget,
    label: String(owner.label ?? identity.displayFileName),
    previousDefaultLabel: typeof response.previousDefaultLabel === "string"
      ? response.previousDefaultLabel
      : undefined,
    tooltip: String(owner.tooltip ?? ""),
    children: Array.isArray(response.children)
      ? response.children.map((child) => {
          const record = child as Record<string, unknown>;
          return {
            slot: String(record.slot ?? record.command ?? ""),
            label: String(record.label ?? record.slot ?? "Button"),
            tooltip: typeof record.tooltip === "string" ? record.tooltip : undefined,
            executionTarget: (() => {
              const target = (record.executionTarget ?? record.target) as ButtonExecutionTarget;
              const childEvents = record.events && typeof record.events === "object"
                ? record.events as Record<string, never>
                : sharedEvents;
              return childEvents
                ? { ...target, events: { ...(target.events ?? {}), ...childEvents } }
                : target;
            })()
          };
        })
      : [],
    layout: validateInstalledButtonLayout(
      response.layout as InstalledButtonLayout | undefined,
      Array.isArray(response.children) ? response.children.map((child) => {
        const record = child as Record<string, unknown>;
        return String(record.slot ?? record.command ?? "");
      }) : []
    ),
    updateTransactionToken: typeof response.updateTransactionToken === "string" &&
      response.updateTransactionToken.trim()
      ? response.updateTransactionToken
      : undefined
  };
}

export function normalizeLegacyInstallResult(
  response: Record<string, unknown>
): InstallButtonSourceResult {
  const identity = (response.sourceIdentity ?? {}) as Record<string, unknown>;
  return normalizeInstallResult(
    {
      ownerButtonId: String(response.ownerButtonId ?? ""),
      programName: String(identity.programName ?? identity.displayProgramName ?? ""),
      panelName: String(identity.panelName ?? identity.displayPanelName ?? ""),
      sourcePath: "",
      importKind: Array.isArray(response.children) && response.children.length > 0
        ? "tool-set"
        : "script"
    },
    response
  );
}

function migrationInstallIsRepresented(
  document: ButtonStateDocument,
  install: InstallButtonSourceResult
): boolean {
  const identity = document.buttons[install.ownerButtonId]?.sourceIdentity;
  return Boolean(identity &&
    identity.normalizedProgramName === install.sourceIdentity.normalizedProgramName &&
    identity.normalizedPanelName === install.sourceIdentity.normalizedPanelName &&
    identity.normalizedFileName === install.sourceIdentity.normalizedFileName);
}

function stableDocumentIdSegment(value: string): string {
  const normalized = value.trim().toLocaleLowerCase();
  return Array.from(normalized)
    .map((character) => character.codePointAt(0)?.toString(16) ?? "0")
    .join("-") || "item";
}

function createMigratedButtonRecord(args: {
  document: ButtonStateDocument;
  id: string;
  role: ButtonRecord["role"];
  label: string;
  tooltip?: string;
  sourceIdentity?: ButtonSourceIdentity;
  executionTarget?: ButtonExecutionTarget | null;
  parentId?: string;
  behavior?: ButtonToolSetChildBehavior | null;
  metadata?: ButtonRecord["metadata"];
}): ButtonRecord {
  return {
    id: args.id,
    role: args.role,
    sourceIdentity: args.sourceIdentity ?? null,
    label: args.label,
    tooltip: args.tooltip ?? "",
    executionTarget: args.executionTarget ?? null,
    defaultSkinId: args.document.settings.defaultSkinId,
    defaultTextFitMode: "shrink",
    disabled: false,
    activationAnimation: null,
    activationBehavior: null,
    toolSetParentId: args.parentId ?? null,
    toolSetBehavior: args.behavior ?? null,
    metadata: args.metadata ?? {}
  };
}

function ensureMigrationPanelSurface(
  document: ButtonStateDocument,
  identity: ButtonSourceIdentity
): ButtonSurface {
  const id = `surface-panel-${stableDocumentIdSegment(identity.displayProgramName)}-${stableDocumentIdSegment(identity.displayPanelName)}`;
  const existing = document.surfaces[id];
  if (existing) return existing;
  const surface: ButtonSurface = {
    id,
    name: `${identity.displayProgramName} / ${identity.displayPanelName}`,
    kind: "panel",
    width: 960,
    height: 640,
    placementIds: [],
    visualOverflowAllowance: 24,
    uniformButtonSize: null
  };
  document.surfaces[id] = surface;
  return surface;
}

function addMigratedPlacement(
  document: ButtonStateDocument,
  surface: ButtonSurface,
  buttonId: string,
  id: string,
  rect: ButtonRect & { zIndex?: number },
  growSurface = true
): ButtonPlacement {
  if (document.placements[id]) {
    throw new Error(`Migration placement '${id}' already exists.`);
  }
  const placement: ButtonPlacement = {
    id,
    buttonId,
    surfaceId: surface.id,
    ...rect,
    zIndex: rect.zIndex ?? surface.placementIds.length,
    skinOverrideId: surface.kind === "panel" || surface.kind === "main" ? MAIN_KEY_BUTTON_SKIN_ID : null,
    textFitMode: document.buttons[buttonId]?.defaultTextFitMode ?? "shrink",
    textAlignment: "skin",
    textOffsetX: 0,
    textOffsetY: 0,
    minimumFontSize: document.settings.defaultMinimumFontSize,
    textSizeOverride: null,
    allowLabelResize: false,
    matchHitboxToSkin: !surface.uniformButtonSize,
    allowStretching: false,
    highlightOnHover: false,
    activationCycle: null,
    visualStateMap: null,
    resizeAnchor: "top-left"
  };
  document.placements[id] = placement;
  surface.placementIds.push(id);
  if (growSurface) {
    surface.width = Math.max(surface.width, rect.x + rect.width + document.settings.defaultSurfacePadding);
    surface.height = Math.max(surface.height, rect.y + rect.height + document.settings.defaultSurfacePadding);
  }
  return placement;
}

function addMigratedSingle(
  document: ButtonStateDocument,
  install: InstallButtonSourceResult,
  panelSurface: ButtonSurface
): void {
  if (!install.executionTarget) {
    throw new Error(`Migrated script '${install.label}' has no execution target.`);
  }
  document.buttons[install.ownerButtonId] = createMigratedButtonRecord({
    document,
    id: install.ownerButtonId,
    role: "single-script",
    label: install.label,
    tooltip: install.tooltip,
    sourceIdentity: install.sourceIdentity,
    executionTarget: install.executionTarget,
    metadata: install.themeContributionOnly ? { themeContributionOnly: true } : undefined
  });
  if (install.themeContributionOnly) return;
  const rect = nextMigrationPanelRect(document, panelSurface, install.ownerButtonId);
  addMigratedPlacement(
    document,
    panelSurface,
    install.ownerButtonId,
    `placement-${install.ownerButtonId}`,
    rect
  );
}

function nextMigrationPanelRect(
  document: ButtonStateDocument,
  panelSurface: ButtonSurface,
  buttonId?: string
): ButtonRect {
  const size = buttonId && document.buttons[buttonId]
    ? defaultPanelButtonSize(document, document.buttons[buttonId])
    : { width: 160, height: 44 };
  const width = panelSurface.uniformButtonSize?.width ?? size.width;
  const height = panelSurface.uniformButtonSize?.height ?? size.height;
  const occupied = panelSurface.placementIds.flatMap((placementId) => {
    const placement = document.placements[placementId];
    return placement ? [placement] : [];
  });
  for (let index = 0; index < occupied.length + 10_000; index += 1) {
    const candidate = {
      x: 8 + (index % 5) * (width + 8),
      y: 8 + Math.floor(index / 5) * (height + 8),
      width,
      height
    };
    if (!occupied.some((placement) => buttonRectsOverlap(candidate, placement))) {
      return candidate;
    }
  }
  throw new Error(`No free placement slot is available on '${panelSurface.name}'.`);
}

function addMigratedToolSet(
  document: ButtonStateDocument,
  install: InstallButtonSourceResult,
  panelSurface: ButtonSurface
): void {
  if (install.children.length === 0) {
    throw new Error(`Migrated tool set '${install.label}' has no child Buttons.`);
  }
  const layout = validateInstalledButtonLayout(install.layout, install.children.map((child) => child.slot));
  document.buttons[install.ownerButtonId] = createMigratedButtonRecord({
    document,
    id: install.ownerButtonId,
    role: "tool-set-owner",
    label: install.label,
    tooltip: install.tooltip,
    sourceIdentity: install.sourceIdentity
  });
  const ownerRect = nextMigrationPanelRect(document, panelSurface);
  const ownerPlacement = addMigratedPlacement(
    document,
    panelSurface,
    install.ownerButtonId,
    `placement-${install.ownerButtonId}`,
    ownerRect
  );

  const starter = createStarterButtonLayout(
    install.children.map((child) => ({ id: child.slot,
      ...(document.skins[document.settings.defaultSkinId]?.structure === DEFAULT_BUTTON_SKIN.structure &&
        !layout?.appearance?.children?.[child.slot]
        ? getDefaultButtonSize(child.label, 42, 144, layout?.placementPresentation?.[child.slot]?.textSizeOverride ?? undefined)
        : { width: 144, height: 42 }) })),
    {
      padding: document.settings.defaultSurfacePadding,
      gap: buttonSpacingPixelsFromMillimeters(document.settings.buttonSpacingMm),
      maximumColumns: 4
    }
  );
  const childRects = install.children.map((child) =>
    layout?.placements?.[child.slot] ?? starter.rects[child.slot]
  );
  const fieldWidth = Math.max(0, ...(layout?.fields ?? []).map((field) => field.x + field.width));
  const fieldHeight = Math.max(0, ...(layout?.fields ?? []).map((field) => field.y + field.height));
  const childWidth = Math.max(0, ...childRects.map((rect) => rect.x + rect.width));
  const childHeight = Math.max(0, ...childRects.map((rect) => rect.y + rect.height));
  const surfaceId = `surface-toolset-${install.ownerButtonId}`;
  const surface: ButtonSurface = {
    id: surfaceId,
    name: `${install.label} Tool Set`,
    kind: "tool-set-popout",
    width: layout?.width ?? Math.max(240, starter.requiredWidth, childWidth + document.settings.defaultSurfacePadding, fieldWidth + document.settings.defaultSurfacePadding),
    height: layout?.height ?? Math.max(120, starter.requiredHeight, childHeight + document.settings.defaultSurfacePadding, fieldHeight + document.settings.defaultSurfacePadding),
    placementIds: [],
    visualOverflowAllowance: 24,
    uniformButtonSize: null
  };
  if (document.surfaces[surfaceId]) {
    throw new Error(`Migration surface '${surfaceId}' already exists.`);
  }
  document.surfaces[surfaceId] = surface;

  const childButtonIds: string[] = [];
  const childPlacements: ButtonPlacement[] = [];
  const appearanceTargets = [{ placement: ownerPlacement, skinKey: layout?.appearance?.owner }];
  install.children.forEach((child, index) => {
    const childId = `button-child-${install.ownerButtonId}-${stableDocumentIdSegment(child.slot)}-${index}`;
    childButtonIds.push(childId);
    document.buttons[childId] = createMigratedButtonRecord({
      document,
      id: childId,
      role: "tool-set-child",
      label: child.label,
      tooltip: child.tooltip,
      executionTarget: child.executionTarget,
      parentId: install.ownerButtonId,
      behavior: layout?.childBehaviors?.[child.slot] ?? null,
      metadata: { toolSetSlot: child.slot }
    });
    const placement = addMigratedPlacement(
      document,
      surface,
      childId,
      `placement-${childId}`,
      childRects[index],
      false
    );
    Object.assign(placement, cloneButtonDocument(layout?.placementPresentation?.[child.slot] ?? {}));
    childPlacements.push(placement);
    appearanceTargets.push({ placement, skinKey: layout?.appearance?.children?.[child.slot] });
  });
  normalizeGridToolSetPaintOrder(childPlacements, layout?.mode);
  assignInstalledToolSetSkins(document, layout?.appearance, appearanceTargets);
  const unitId = `popout-${install.ownerButtonId}`;
  document.popoutUnits[unitId] = {
    id: unitId,
    name: install.label,
    kind: "tool-set",
    surfaceId,
    canonicalBounds: { x: 0, y: 0, width: surface.width, height: surface.height },
    desktopBounds: null,
    desktopBoundsFitMode: "surface",
    desktopBoundsEnvelope: { x: 0, y: 0, width: surface.width, height: surface.height },
    childPlacementIds: [...surface.placementIds],
    openRule: "toggle",
    closeRule: "toggle",
    interactionMode: "pop",
    ownerPlacementId: null,
    transparency: 1,
    pinnedDefault: false,
    windowFitMode: "surface",
    ownerButtonId: install.ownerButtonId,
    childButtonIds,
    fields: resolveInstalledToolFields(layout?.fields, install.children)
  };
}

export function mergeLegacyInstallsIntoDocument(
  base: ButtonStateDocument,
  installs: readonly InstallButtonSourceResult[]
): ButtonStateDocument {
  const document = cloneButtonDocument(base);
  const newPanelSurfaceIds = new Set<string>();
  for (const install of installs) {
    if (migrationInstallIsRepresented(document, install)) continue;
    if (document.buttons[install.ownerButtonId]) {
      throw new Error(`Migration owner '${install.ownerButtonId}' conflicts with an existing Button.`);
    }
    const panelSurface = ensureMigrationPanelSurface(document, install.sourceIdentity);
    if (!base.surfaces[panelSurface.id]) newPanelSurfaceIds.add(panelSurface.id);
    if (install.children.length > 0) {
      addMigratedToolSet(document, install, panelSurface);
    } else {
      addMigratedSingle(document, install, panelSurface);
    }
  }
  for (const surfaceId of newPanelSurfaceIds) arrangeDefaultPanelButtons(document, surfaceId);
  if (!document.surfaces[DEFAULT_BUTTON_SURFACE_ID]) {
    throw new Error("Canonical Button state is missing its main surface.");
  }
  return document;
}

export function reconcileBundledProgramSources(
  base: ButtonStateDocument,
  descriptors: readonly Record<string, unknown>[]
): ButtonStateDocument {
  let document = cloneButtonDocument(base);
  const missing: InstallButtonSourceResult[] = [];
  const seenOwners = new Set<string>();
  for (const descriptor of descriptors) {
    const installed = normalizeLegacyInstallResult(descriptor);
    if (!installed.ownerButtonId || seenOwners.has(installed.ownerButtonId)) {
      throw new Error(
        installed.ownerButtonId
          ? `Bundled source synchronization returned owner '${installed.ownerButtonId}' more than once.`
          : "Bundled source synchronization returned a descriptor without an owner Button ID."
      );
    }
    seenOwners.add(installed.ownerButtonId);
    if (document.buttons[installed.ownerButtonId]) {
      applyInstalledSourceUpdate(document, installed);
    } else {
      missing.push(installed);
    }
  }
  if (missing.length > 0) {
    document = mergeLegacyInstallsIntoDocument(document, missing);
  }
  // Source bootstrap runs before Main's Editor/Pop discovery. Apply Main's own
  // default here as well so first-run panel Buttons never inherit the gray Pop-out skin.
  ensureMainPageSkinDefaults(document);
  return document;
}

export async function synchronizeBundledButtonSources(
  base: ButtonStateDocument,
  options: SynchronizeBundledButtonSourcesOptions = {}
): Promise<ButtonStateDocument> {
  if (!isTauriWindowHost()) return base;
  const programName = options.programName?.trim();
  const response = await invoke<BundledProgramSourceSyncResponse>(
    "synchronize_bundled_program_sources",
    {
      includeStarters: options.includeStarters ?? false,
      ...(programName ? { programName } : {})
    }
  );
  for (const source of response.sources) {
    if (source.status !== "failed") continue;
    console.error(
      `Bundled Button source '${source.programName}/${source.bundledSourceId}' failed to synchronize.`,
      source.message
    );
  }
  const descriptors = response.sources.flatMap((source) =>
    source.status !== "failed" && source.descriptor ? [source.descriptor] : []
  );
  let current = base;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const next = reconcileBundledProgramSources(current, descriptors);
    if (buttonStateDocumentsEqual(next, current)) return current;
    try {
      return await saveButtonStateDocument(next, current.revision);
    } catch (error) {
      const latest = parseLoadedDocument(await invoke<unknown>("load_button_state"));
      const verified = reconcileBundledProgramSources(latest, descriptors);
      if (buttonStateDocumentsEqual(verified, latest)) return latest;
      if (attempt === 0 && latest.revision !== current.revision) {
        current = latest;
        continue;
      }
      throw error;
    }
  }
  return current;
}

export async function installButtonSource(
  request: InstallButtonSourceRequest
): Promise<InstallButtonSourceResult> {
  if (!isTauriWindowHost()) {
    throw new Error("Button sources can only be installed from the FlowCell desktop host.");
  }
  const response = await invoke<Record<string, unknown>>("install_button_source", { request: { ...request } });
  return normalizeInstallResult(request, response);
}

export async function updateButtonSource(
  request: InstallButtonSourceRequest
): Promise<InstallButtonSourceResult> {
  if (!isTauriWindowHost()) {
    throw new Error("Button sources can only be updated from the FlowCell desktop host.");
  }
  const response = await invoke<Record<string, unknown>>("update_button_source", {
    request: { ...request }
  });
  return normalizeInstallResult(request, response);
}

export type ButtonSourceUpdateTransactionOutcome = "finalized" | "rolled-back";

async function resolveButtonSourceUpdateTransaction(
  command: "finalize_button_source_update" | "rollback_button_source_update",
  ownerButtonId: string,
  transactionToken: string
): Promise<ButtonSourceUpdateTransactionOutcome> {
  if (!isTauriWindowHost()) {
    throw new Error("Button source updates can only be resolved from the FlowCell desktop host.");
  }
  const outcome = await invoke<string>(command, { ownerButtonId, transactionToken });
  if (outcome !== "finalized" && outcome !== "rolled-back") {
    throw new Error(`Button source update returned an invalid transaction outcome '${outcome}'.`);
  }
  return outcome;
}

export function finalizeButtonSourceUpdate(
  ownerButtonId: string,
  transactionToken: string
): Promise<ButtonSourceUpdateTransactionOutcome> {
  return resolveButtonSourceUpdateTransaction(
    "finalize_button_source_update",
    ownerButtonId,
    transactionToken
  );
}

export function rollbackButtonSourceUpdate(
  ownerButtonId: string,
  transactionToken: string
): Promise<ButtonSourceUpdateTransactionOutcome> {
  return resolveButtonSourceUpdateTransaction(
    "rollback_button_source_update",
    ownerButtonId,
    transactionToken
  );
}

export const commitButtonStateDocument = saveButtonStateDocument;

export async function uninstallButtonSource(args: {
  ownerButtonId: string;
  sourceIdentity: ButtonSourceIdentity;
}): Promise<void> {
  if (!isTauriWindowHost()) return;
  await invoke("uninstall_button_source", {
    request: {
      ownerButtonId: args.ownerButtonId,
      programName: args.sourceIdentity.displayProgramName,
      panelName: args.sourceIdentity.displayPanelName,
      fileName: args.sourceIdentity.displayFileName
    }
  });
}
