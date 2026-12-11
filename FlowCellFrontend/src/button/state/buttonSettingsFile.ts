import { isButtonWindowCloseOffset } from "../windows/buttonWindowCloseControl.js";
import { isButtonActivationAnimationPresetId, isButtonAnimationFadeCurve, isButtonAnimationFrequency, isButtonAnimationOpacity } from "../animations/buttonActivationAnimations.js";
import type {
  ButtonActivationBehavior,
  ButtonActivationAnimation,
  ButtonDesktopBounds,
  ButtonFanAnimationSettings,
  ButtonPlacement,
  ButtonPopoutInteractionMode,
  ButtonPopoutUnit,
  ButtonPopoutCloseRule,
  ButtonPopoutOpenRule,
  ButtonRole,
  ButtonSkin,
  ButtonStateDocument,
  ButtonSurface,
  ButtonSurfaceKind,
  ButtonThemeOverride,
  ButtonToolField,
  ProgramPopoutColorOverride,
  ToolSetButtonPopoutUnit,
  ButtonWindowFitMode
} from "../types.js";
import { cloneButtonDocument } from "./buttonDefaults.js";
import { validateButtonStateDocument } from "./buttonStateValidation.js";
import { deriveRegularPopoutSelectionKey } from "./sourceIdentity.js";
import { resolveButtonWindowEnvelope } from "../windows/buttonWindowGeometry.js";
import { normalizeProgramPopoutColorOverride, normalizeProgramPopoutThemeLock } from "../../theme/programPopoutTheme.js";
import { BUTTON_PRESENTATION_OVERRIDE_KEYS } from "./buttonPresentation.js";
import { isButtonTextGlowCurve, isButtonTextGlowSetting } from "../skins/buttonTextGlow.js";
import { isBundledMainPageKeySkin } from "../skins/mainKeyButtonSkin.js";
import { DEFAULT_BUTTON_SKIN, upgradeDefaultGrayLabelMotion } from "../skins/defaultButtonSkin.js";
import { foldGrayCopiesIntoDefaultGray } from "./buttonSkinCleanup.js";
import { isButtonSymbolBarSetting } from "../skins/buttonSymbolBar.js";

export const BUTTON_SETTINGS_FILE_FORMAT = "flowcell-button-settings/v1" as const;
export const BUTTON_SETTINGS_FILE_EXTENSION = ".json" as const;

export type ButtonSettingsPlacementKind = "main-page" | "fan" | "pop-out";

export interface ButtonSettingsFileSurface {
  name: string;
  kind: ButtonSurfaceKind;
  width: number;
  height: number;
  visualOverflowAllowance: number;
  uniformButtonSize: { width: number; height: number } | null;
}

export type ButtonSettingsFilePlacement = Omit<
  ButtonPlacement,
  "id" | "buttonId" | "surfaceId" | "skinOverrideId"
>;

export interface ButtonSettingsFileEntry {
  placementId: string;
  buttonId: string;
  buttonRole: ButtonRole;
  label: string;
  activationBehavior: ButtonActivationBehavior | null;
  activationAnimation: ButtonActivationAnimation | null;
  skin: ButtonSkin;
  placement: ButtonSettingsFilePlacement;
  popoutColorOverride?: ProgramPopoutColorOverride;
  popoutThemeLock?: ButtonThemeOverride;
}

interface ButtonSettingsMainPageBehavior {
  kind: "main-page";
}

interface ButtonSettingsPopoutBehaviorBase {
  closeControlOffset?: { x: number; y: number };
  fanAnimation?: ButtonFanAnimationSettings;
  interactionMode: ButtonPopoutInteractionMode;
  ownerButtonId: string | null;
  ownerPlacementId: string | null;
  openRule: ButtonPopoutOpenRule;
  closeRule: ButtonPopoutCloseRule;
  transparency: number;
  pinnedDefault: boolean;
  windowFitMode: ButtonWindowFitMode;
}

interface ButtonSettingsRegularPopoutBehavior extends ButtonSettingsPopoutBehaviorBase {
  kind: "regular-popout";
}

interface ButtonSettingsToolSetPopoutBehavior extends ButtonSettingsPopoutBehaviorBase {
  kind: "tool-set-popout";
  ownerButtonId: string;
  /** Layout only; field actions and values remain owned by the installed Tool Set. */
  fieldLayout?: Array<Pick<ButtonToolField, "id" | "kind" | "x" | "y" | "width" | "height"> & {
    zIndex?: number;
    hidden?: boolean;
  }>;
}

interface ButtonSettingsFanBehavior {
  closeControlOffset?: { x: number; y: number };
  kind: "fan";
  panelOwnerButtonId: string;
  selectedToolSetOwnerButtonIds: string[];
  toolSetOwnerAnchors: Record<string, ButtonDesktopBounds>;
  openRule: ButtonPopoutOpenRule;
  closeRule: ButtonPopoutCloseRule;
  pinnedDefault: boolean;
  animation: ButtonFanAnimationSettings;
  windowFitMode: ButtonWindowFitMode;
}

export type ButtonSettingsFileBehavior =
  | ButtonSettingsMainPageBehavior
  | ButtonSettingsRegularPopoutBehavior
  | ButtonSettingsToolSetPopoutBehavior
  | ButtonSettingsFanBehavior;

export interface ButtonSettingsFile {
  format: typeof BUTTON_SETTINGS_FILE_FORMAT;
  savedAt: string;
  placementKind: ButtonSettingsPlacementKind;
  programName: string;
  panelName: string;
  sourceSurfaceId: string;
  surface: ButtonSettingsFileSurface;
  behavior: ButtonSettingsFileBehavior;
  entries: ButtonSettingsFileEntry[];
}

export interface ButtonSettingsFileBuildContext {
  programName: string;
  panelName: string;
  savedAt?: string;
}

export interface ButtonSettingsFileApplyContext {
  programName: string;
  panelName: string;
}

export interface ButtonSettingsFileValidationResult {
  valid: boolean;
  issues: string[];
}

export interface TransientButtonPopoutSettingsDocument {
  document: ButtonStateDocument;
  popoutUnitId: string;
  ownerButtonId?: string;
}

const BUTTON_ROLES = new Set<ButtonRole>([
  "single-script",
  "tool-set-owner",
  "tool-set-child",
  "panel-owner"
]);
const BUTTON_SURFACE_KINDS = new Set<ButtonSurfaceKind>([
  "main",
  "panel",
  "regular-popout",
  "tool-set-popout",
  "fan"
]);
const BUTTON_TEXT_FIT_MODES = new Set(["shrink", "stack-whole-words", "shrink-and-stack"]);
const BUTTON_TEXT_ALIGNMENTS = new Set(["skin", "left", "center", "right"]);
const BUTTON_WINDOW_FIT_MODES = new Set<ButtonWindowFitMode>(["surface", "hitbox", "visual"]);
const BUTTON_OPEN_RULES = new Set<ButtonPopoutOpenRule>(["toggle", "click", "hover", "manual"]);
const BUTTON_CLOSE_RULES = new Set<ButtonPopoutCloseRule>(["toggle", "escape", "hover-out", "manual"]);
const BUTTON_INTERACTION_MODES = new Set<ButtonPopoutInteractionMode>(["pop", "fan"]);
const BUTTON_SKIN_KEYS = [
  "id",
  "name",
  "structure",
  "keyframes",
  "base",
  "hover",
  "play",
  "pressed",
  "held",
  "release",
  "disabled",
  "error",
  "metadata",
  "compileCache"
] as const;
const BUTTON_SETTINGS_PLACEMENT_KEYS = [
  "x",
  "y",
  "width",
  "height",
  "zIndex",
  "textFitMode",
  "textAlignment",
  "textOffsetX",
  "textOffsetY",
  "minimumFontSize",
  "textSizeOverride",
  "allowLabelResize",
  "matchHitboxToSkin",
  "allowStretching",
  "highlightOnHover",
  "resizeAnchor",
  "activationCycle",
  "visualStateMap"
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function normalized(value: string): string {
  return value.normalize("NFC").trim().toLocaleLowerCase("en");
}

function namesMatch(left: string, right: string): boolean {
  return normalized(left) === normalized(right);
}

export function normalizeButtonSettingsFile(value: unknown): unknown {
  if (!isObject(value) || !isObject(value.behavior)) return value;
  const behavior: Record<string, unknown> = { ...value.behavior };
  let changed = false;
  if (behavior.kind === "regular-popout" || behavior.kind === "tool-set-popout") {
    if (!Object.hasOwn(behavior, "interactionMode")) {
      behavior.interactionMode = "pop";
      changed = true;
    }
    if (!Object.hasOwn(behavior, "ownerPlacementId")) {
      behavior.ownerPlacementId = null;
      changed = true;
    }
    if (!Object.hasOwn(behavior, "ownerButtonId")) {
      behavior.ownerButtonId = null;
      changed = true;
    }
  } else if (
    behavior.kind === "fan" &&
    isObject(behavior.animation) &&
    !Object.hasOwn(behavior.animation, "spinEnabled")
  ) {
    behavior.animation = { ...behavior.animation, spinEnabled: false };
    changed = true;
  }
  let entries = value.entries;
  if (["regular-popout", "tool-set-popout", "fan"].includes(String(behavior.kind)) && Array.isArray(entries)) {
    const isOwner = (entry: Record<string, unknown>) => behavior.kind === "fan"
      ? entry.buttonId === behavior.panelOwnerButtonId
      : entry.placementId === behavior.ownerPlacementId;
    const contentSkin = entries.find((entry) => isObject(entry) && !isOwner(entry) &&
      isObject(entry.skin) && !isBundledMainPageKeySkin(entry.skin))?.skin ?? DEFAULT_BUTTON_SKIN;
    entries = entries.map((entry) => {
      if (!isObject(entry) || !isOwner(entry) || !isBundledMainPageKeySkin(entry.skin)) return entry;
      changed = true;
      return { ...entry, skin: structuredClone(contentSkin) };
    });
  }
  return changed ? { ...value, behavior, entries } : value;
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  path: string,
  issues: string[]
): void {
  const expected = new Set(keys);
  for (const key of Object.keys(value)) {
    if (!expected.has(key)) issues.push(`${path}.${key}: Unknown field.`);
  }
  for (const key of keys) {
    if (!(key in value)) issues.push(`${path}.${key}: Missing field.`);
  }
}

function isUtcIsoTimestamp(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    return false;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function validateFanAnimation(value: unknown, path: string, issues: string[]): void {
  if (!isObject(value)) {
    issues.push(`${path}: Expected Fan animation settings.`);
    return;
  }
  hasExactKeys(value, ["durationMs", "easing", "staggerMs", "spinEnabled"], path, issues);
  if (!isFiniteNumber(value.durationMs) || value.durationMs < 0) {
    issues.push(`${path}.durationMs: Expected a nonnegative finite number.`);
  }
  if (typeof value.easing !== "string") issues.push(`${path}.easing: Expected a string.`);
  if (!isFiniteNumber(value.staggerMs) || value.staggerMs < 0) {
    issues.push(`${path}.staggerMs: Expected a nonnegative finite number.`);
  }
  if (typeof value.spinEnabled !== "boolean") issues.push(`${path}.spinEnabled: Expected a boolean.`);
}

function validateBounds(
  value: unknown,
  path: string,
  issues: string[],
  coordinateKeys: readonly [string, string] = ["left", "top"]
): void {
  if (!isObject(value)) {
    issues.push(`${path}: Expected a bounds object.`);
    return;
  }
  hasExactKeys(value, [coordinateKeys[0], coordinateKeys[1], "width", "height"], path, issues);
  for (const key of coordinateKeys) {
    if (!isFiniteNumber(value[key])) issues.push(`${path}.${key}: Expected a finite number.`);
  }
  for (const key of ["width", "height"] as const) {
    if (!isFiniteNumber(value[key]) || value[key] <= 0) {
      issues.push(`${path}.${key}: Expected a positive finite number.`);
    }
  }
}

function validateAnimation(value: unknown, path: string, issues: string[]): void {
  if (value === null) return;
  if (!isObject(value)) {
    issues.push(`${path}: Expected null or an activation-animation object.`);
    return;
  }
  hasExactKeys({ opacity: 1, frequency: undefined, fadeCurve: undefined, ...value }, ["presetId", "desktopBounds", "opacity", "frequency", "fadeCurve"], path, issues);
  if (!isButtonActivationAnimationPresetId(value.presetId)) {
    issues.push(`${path}.presetId: Unsupported activation-animation preset.`);
  }
  if (value.opacity !== undefined && !isButtonAnimationOpacity(value.opacity)) {
    issues.push(`${path}.opacity: Expected a number from 0 to 1.`);
  }
  if (value.frequency !== undefined && !isButtonAnimationFrequency(value.frequency)) {
    issues.push(`${path}.frequency: Expected every press, a press count, or an ordered random range from 1 to 10000.`);
  }
  if (value.fadeCurve !== undefined && !isButtonAnimationFadeCurve(value.fadeCurve)) {
    issues.push(`${path}.fadeCurve: Expected 2-16 ordered fade points spanning time 0 to 1 with opacity from 0 to 1.`);
  }
  validateBounds(value.desktopBounds, `${path}.desktopBounds`, issues);
}

function validateSkin(value: unknown, path: string, issues: string[]): void {
  if (!isObject(value)) {
    issues.push(`${path}: Expected a Button skin object.`);
    return;
  }
  hasExactKeys(value, BUTTON_SKIN_KEYS, path, issues);
  if (!nonemptyString(value.id)) issues.push(`${path}.id: Expected a nonempty skin ID.`);
  if (typeof value.name !== "string") issues.push(`${path}.name: Expected a string.`);
  for (const section of [
    "structure",
    "keyframes",
    "base",
    "hover",
    "play",
    "pressed",
    "held",
    "release",
    "disabled",
    "error"
  ]) {
    if (typeof value[section] !== "string") issues.push(`${path}.${section}: Expected a string.`);
  }
  if (!isObject(value.metadata)) issues.push(`${path}.metadata: Expected a JSON object.`);
  if (value.compileCache !== null) {
    if (!isObject(value.compileCache)) {
      issues.push(`${path}.compileCache: Expected null or a compile-cache object.`);
    } else {
      hasExactKeys(
        value.compileCache,
        ["compilerVersion", "sourceFingerprint"],
        `${path}.compileCache`,
        issues
      );
      if (value.compileCache.compilerVersion !== 1) {
        issues.push(`${path}.compileCache.compilerVersion: Unsupported compiler version.`);
      }
      if (typeof value.compileCache.sourceFingerprint !== "string") {
        issues.push(`${path}.compileCache.sourceFingerprint: Expected a string.`);
      }
    }
  }
}

function validatePlacement(
  value: unknown,
  index: number,
  surface: ButtonSettingsFileSurface | null,
  issues: string[],
  /**
   * A Fan's owner Button is an anchor rather than surface content, so it may sit
   * at any offset from the Buttons it opens, including outside the saved surface
   * and on the negative side of its origin.
   */
  unboundedPlacement = false
): void {
  const path = `settings.entries.${index}.placement`;
  if (!isObject(value)) {
    issues.push(`${path}: Expected a placement settings object.`);
    return;
  }
  const { presentationOverride, textGlow, textGlowCurve, symbolBar, ...legacyPlacement } = value;
  hasExactKeys(legacyPlacement, BUTTON_SETTINGS_PLACEMENT_KEYS, path, issues);
  if (!isButtonTextGlowSetting(textGlow)) {
    issues.push(`${path}.textGlow: Unsupported text glow.`);
  }
  if (!isButtonTextGlowCurve(textGlowCurve)) {
    issues.push(`${path}.textGlowCurve: Unsupported text glow curve.`);
  }
  if (!isButtonSymbolBarSetting(symbolBar)) {
    issues.push(`${path}.symbolBar: Expected left, right, under, over or none.`);
  }
  if (presentationOverride !== undefined && (!isObject(presentationOverride) || Object.keys(presentationOverride).some((key) =>
    !(BUTTON_PRESENTATION_OVERRIDE_KEYS as readonly string[]).includes(key)))) {
    issues.push(`${path}.presentationOverride: Expected occurrence presentation fields only.`);
  }
  for (const key of ["x", "y"] as const) {
    if (!isFiniteNumber(value[key]) || (!unboundedPlacement && value[key] < 0)) {
      issues.push(
        `${path}.${key}: Expected a ${unboundedPlacement ? "" : "nonnegative "}finite number.`
      );
    }
  }
  for (const key of ["width", "height"] as const) {
    if (!isFiniteNumber(value[key]) || value[key] <= 0) {
      issues.push(`${path}.${key}: Expected a positive finite number.`);
    }
  }
  if (!Number.isSafeInteger(value.zIndex) || value.zIndex !== index) {
    issues.push(`${path}.zIndex: Expected the ordered index ${index}.`);
  }
  if (!BUTTON_TEXT_FIT_MODES.has(String(value.textFitMode))) {
    issues.push(`${path}.textFitMode: Unsupported text-fit mode.`);
  }
  if (!BUTTON_TEXT_ALIGNMENTS.has(String(value.textAlignment))) {
    issues.push(`${path}.textAlignment: Unsupported text alignment.`);
  }
  for (const key of ["textOffsetX", "textOffsetY"] as const) {
    if (!isFiniteNumber(value[key])) issues.push(`${path}.${key}: Expected a finite number.`);
  }
  if (!isFiniteNumber(value.minimumFontSize) || value.minimumFontSize <= 0) {
    issues.push(`${path}.minimumFontSize: Expected a positive finite number.`);
  }
  if (
    value.textSizeOverride !== null &&
    (!isFiniteNumber(value.textSizeOverride) || value.textSizeOverride <= 0)
  ) {
    issues.push(`${path}.textSizeOverride: Expected null or a positive finite number.`);
  }
  for (const key of [
    "allowLabelResize",
    "matchHitboxToSkin",
    "allowStretching",
    "highlightOnHover"
  ] as const) {
    if (typeof value[key] !== "boolean") issues.push(`${path}.${key}: Expected a boolean.`);
  }
  if (value.resizeAnchor !== "top-left") {
    issues.push(`${path}.resizeAnchor: Expected 'top-left'.`);
  }
  if (value.activationCycle !== null && !isObject(value.activationCycle)) {
    issues.push(`${path}.activationCycle: Expected null or an activation-cycle object.`);
  }
  if (value.visualStateMap !== null && !isObject(value.visualStateMap)) {
    issues.push(`${path}.visualStateMap: Expected null or a visual-state map.`);
  }
  if (
    surface &&
    !unboundedPlacement &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isFiniteNumber(value.width) &&
    isFiniteNumber(value.height) &&
    (value.x + value.width > surface.width || value.y + value.height > surface.height)
  ) {
    issues.push(`${path}: Placement exceeds the saved surface bounds.`);
  }
}

function validateBehavior(
  value: unknown,
  placementKind: ButtonSettingsPlacementKind | null,
  issues: string[]
): void {
  const path = "settings.behavior";
  if (!isObject(value) || typeof value.kind !== "string") {
    issues.push(`${path}: Expected a placement behavior object.`);
    return;
  }
  if (value.kind === "main-page") {
    hasExactKeys(value, ["kind"], path, issues);
    if (placementKind !== "main-page") {
      issues.push(`${path}.kind: Main Page behavior requires Main Page settings.`);
    }
    return;
  }
  if (value.kind === "regular-popout" || value.kind === "tool-set-popout") {
    hasExactKeys(
      value,
      [
        "kind", "interactionMode", "ownerButtonId", "ownerPlacementId", "openRule",
        "closeRule", "transparency", "pinnedDefault", "windowFitMode",
        ...("fanAnimation" in value ? ["fanAnimation"] : []),
        ...("closeControlOffset" in value ? ["closeControlOffset"] : []),
        ...(value.kind === "tool-set-popout" && "fieldLayout" in value ? ["fieldLayout"] : [])
      ],
      path,
      issues
    );
    if (value.closeControlOffset !== undefined && !isButtonWindowCloseOffset(value.closeControlOffset)) issues.push(`${path}.closeControlOffset: Expected finite x/y offsets.`);
    if ("fanAnimation" in value) validateFanAnimation(value.fanAnimation, `${path}.fanAnimation`, issues);
    if (value.kind === "tool-set-popout" && "fieldLayout" in value) {
      if (!Array.isArray(value.fieldLayout)) {
        issues.push(`${path}.fieldLayout: Expected an array of Tool Set field layouts.`);
      } else {
        const ids = new Set<string>();
        value.fieldLayout.forEach((field, index) => {
          const fieldPath = `${path}.fieldLayout.${index}`;
          if (!isObject(field)) { issues.push(`${fieldPath}: Expected a field layout.`); return; }
          hasExactKeys(field, ["id", "kind", "x", "y", "width", "height",
            ...("zIndex" in field ? ["zIndex"] : []), ...("hidden" in field ? ["hidden"] : [])], fieldPath, issues);
          if (!nonemptyString(field.id) || ids.has(field.id)) issues.push(`${fieldPath}.id: Expected a unique nonempty field ID.`);
          else ids.add(field.id);
          if (!["text", "number", "range", "select", "toggle", "path", "color", "display"].includes(String(field.kind))) {
            issues.push(`${fieldPath}.kind: Unsupported field kind.`);
          }
          if (![field.x, field.y, field.width, field.height].every(isFiniteNumber) ||
              Number(field.width) <= 0 || Number(field.height) <= 0) {
            issues.push(`${fieldPath}: Expected finite coordinates and positive dimensions.`);
          }
          if (field.zIndex !== undefined && !isFiniteNumber(field.zIndex)) issues.push(`${fieldPath}.zIndex: Expected a finite number.`);
          if (field.hidden !== undefined && typeof field.hidden !== "boolean") issues.push(`${fieldPath}.hidden: Expected a boolean.`);
        });
      }
    }
    if (placementKind !== "pop-out") {
      issues.push(`${path}.kind: Pop-out behavior requires Pop-out settings.`);
    }
    if (value.kind === "tool-set-popout" && !nonemptyString(value.ownerButtonId)) {
      issues.push(`${path}.ownerButtonId: Expected a nonempty owner Button ID.`);
    }
    if (value.ownerButtonId !== null && !nonemptyString(value.ownerButtonId)) {
      issues.push(`${path}.ownerButtonId: Expected null or a nonempty owner Button ID.`);
    }
    if (value.ownerPlacementId !== null && !nonemptyString(value.ownerPlacementId)) {
      issues.push(`${path}.ownerPlacementId: Expected null or a nonempty owner placement ID.`);
    }
    if (!BUTTON_INTERACTION_MODES.has(value.interactionMode as ButtonPopoutInteractionMode)) {
      issues.push(`${path}.interactionMode: Unsupported Pop-out interaction mode.`);
    }
    if (value.kind === "regular-popout" && ((value.ownerButtonId === null) !== (value.ownerPlacementId === null))) {
      issues.push(`${path}: Regular Pop-out owner Button and placement must be assigned together.`);
    }
    if (
      value.interactionMode === "fan" &&
      (!nonemptyString(value.ownerButtonId) || !nonemptyString(value.ownerPlacementId))
    ) {
      issues.push(`${path}: Fan-mode Pop-out requires an exact owner Button placement.`);
    }
    if (!BUTTON_OPEN_RULES.has(value.openRule as ButtonPopoutOpenRule)) {
      issues.push(`${path}.openRule: Unsupported Pop-out open rule.`);
    }
    if (!BUTTON_CLOSE_RULES.has(value.closeRule as ButtonPopoutCloseRule)) {
      issues.push(`${path}.closeRule: Unsupported Pop-out close rule.`);
    }
    if (!isFiniteNumber(value.transparency) || value.transparency < 0 || value.transparency > 1) {
      issues.push(`${path}.transparency: Expected a finite value from 0 through 1.`);
    }
    if (typeof value.pinnedDefault !== "boolean") {
      issues.push(`${path}.pinnedDefault: Expected a boolean.`);
    }
    if (!BUTTON_WINDOW_FIT_MODES.has(value.windowFitMode as ButtonWindowFitMode)) {
      issues.push(`${path}.windowFitMode: Unsupported window-fit mode.`);
    }
    return;
  }
  if (value.kind === "fan") {
    hasExactKeys(
      value,
      [
        "kind",
        "panelOwnerButtonId",
        "selectedToolSetOwnerButtonIds",
        "toolSetOwnerAnchors",
        "openRule",
        "closeRule",
        "pinnedDefault",
        "animation",
        "windowFitMode",
        ...("closeControlOffset" in value ? ["closeControlOffset"] : [])
      ],
      path,
      issues
    );
    if (value.closeControlOffset !== undefined && !isButtonWindowCloseOffset(value.closeControlOffset)) issues.push(`${path}.closeControlOffset: Expected finite x/y offsets.`);
    if (placementKind !== "fan") issues.push(`${path}.kind: Fan behavior requires Fan settings.`);
    if (!nonemptyString(value.panelOwnerButtonId)) {
      issues.push(`${path}.panelOwnerButtonId: Expected a nonempty panel-owner Button ID.`);
    }
    if (
      !Array.isArray(value.selectedToolSetOwnerButtonIds) ||
      !value.selectedToolSetOwnerButtonIds.every(nonemptyString) ||
      new Set(value.selectedToolSetOwnerButtonIds).size !== value.selectedToolSetOwnerButtonIds.length
    ) {
      issues.push(`${path}.selectedToolSetOwnerButtonIds: Expected unique nonempty Button IDs.`);
    }
    if (!isObject(value.toolSetOwnerAnchors)) {
      issues.push(`${path}.toolSetOwnerAnchors: Expected an anchor map.`);
    } else {
      for (const [ownerId, bounds] of Object.entries(value.toolSetOwnerAnchors)) {
        validateBounds(bounds, `${path}.toolSetOwnerAnchors.${ownerId}`, issues);
      }
    }
    if (!BUTTON_OPEN_RULES.has(value.openRule as ButtonPopoutOpenRule)) {
      issues.push(`${path}.openRule: Unsupported Fan open rule.`);
    }
    if (!BUTTON_CLOSE_RULES.has(value.closeRule as ButtonPopoutCloseRule)) {
      issues.push(`${path}.closeRule: Unsupported Fan close rule.`);
    }
    if (typeof value.pinnedDefault !== "boolean") {
      issues.push(`${path}.pinnedDefault: Expected a boolean.`);
    }
    validateFanAnimation(value.animation, `${path}.animation`, issues);
    if (!BUTTON_WINDOW_FIT_MODES.has(value.windowFitMode as ButtonWindowFitMode)) {
      issues.push(`${path}.windowFitMode: Unsupported window-fit mode.`);
    }
    return;
  }
  issues.push(`${path}.kind: Unsupported placement behavior.`);
}

export function buttonSettingsPlacementKind(
  surface: Pick<ButtonSurface, "kind">
): ButtonSettingsPlacementKind {
  if (surface.kind === "main" || surface.kind === "panel") return "main-page";
  if (surface.kind === "fan") return "fan";
  return "pop-out";
}

export function buttonSettingsPlacementLabel(kind: ButtonSettingsPlacementKind): string {
  if (kind === "main-page") return "Main Page";
  if (kind === "fan") return "Fan";
  return "Pop-out";
}

export function validateButtonSettingsFile(value: unknown): ButtonSettingsFileValidationResult {
  const issues: string[] = [];
  value = normalizeButtonSettingsFile(value);
  if (!isObject(value)) {
    return { valid: false, issues: ["settings: Button settings file must be an object."] };
  }
  hasExactKeys(
    value,
    [
      "format",
      "savedAt",
      "placementKind",
      "programName",
      "panelName",
      "sourceSurfaceId",
      "surface",
      "behavior",
      "entries"
    ],
    "settings",
    issues
  );
  if (value.format !== BUTTON_SETTINGS_FILE_FORMAT) {
    issues.push(`settings.format: Expected '${BUTTON_SETTINGS_FILE_FORMAT}'.`);
  }
  if (!isUtcIsoTimestamp(value.savedAt)) {
    issues.push("settings.savedAt: Expected a UTC ISO timestamp.");
  }
  const placementKind = (
    value.placementKind === "main-page" ||
    value.placementKind === "fan" ||
    value.placementKind === "pop-out"
  ) ? value.placementKind : null;
  if (!placementKind) issues.push("settings.placementKind: Unsupported placement type.");
  if (!nonemptyString(value.programName)) {
    issues.push("settings.programName: Expected a nonempty program name.");
  }
  if (!nonemptyString(value.panelName)) {
    issues.push("settings.panelName: Expected a nonempty panel name.");
  }
  if (!nonemptyString(value.sourceSurfaceId)) {
    issues.push("settings.sourceSurfaceId: Expected a nonempty source surface ID.");
  }

  let surface: ButtonSettingsFileSurface | null = null;
  if (!isObject(value.surface)) {
    issues.push("settings.surface: Expected a surface settings object.");
  } else {
    hasExactKeys(
      value.surface,
      ["name", "kind", "width", "height", "visualOverflowAllowance", "uniformButtonSize"],
      "settings.surface",
      issues
    );
    if (!nonemptyString(value.surface.name)) {
      issues.push("settings.surface.name: Expected a nonempty surface name.");
    }
    if (!BUTTON_SURFACE_KINDS.has(value.surface.kind as ButtonSurfaceKind)) {
      issues.push("settings.surface.kind: Unsupported Button surface kind.");
    }
    if (!isFiniteNumber(value.surface.width) || value.surface.width <= 0) {
      issues.push("settings.surface.width: Expected a positive finite number.");
    }
    if (!isFiniteNumber(value.surface.height) || value.surface.height <= 0) {
      issues.push("settings.surface.height: Expected a positive finite number.");
    }
    if (
      !isFiniteNumber(value.surface.visualOverflowAllowance) ||
      value.surface.visualOverflowAllowance < 0
    ) {
      issues.push("settings.surface.visualOverflowAllowance: Expected a nonnegative finite number.");
    }
    if (value.surface.uniformButtonSize !== null) {
      validateBounds(
        isObject(value.surface.uniformButtonSize)
          ? { left: 0, top: 0, ...value.surface.uniformButtonSize }
          : value.surface.uniformButtonSize,
        "settings.surface.uniformButtonSize",
        issues
      );
    }
    if (
      placementKind &&
      BUTTON_SURFACE_KINDS.has(value.surface.kind as ButtonSurfaceKind) &&
      buttonSettingsPlacementKind({ kind: value.surface.kind as ButtonSurfaceKind }) !== placementKind
    ) {
      issues.push("settings.surface.kind: Surface kind does not match the placement type.");
    }
    surface = value.surface as unknown as ButtonSettingsFileSurface;
  }

  validateBehavior(value.behavior, placementKind, issues);
  if (!Array.isArray(value.entries)) {
    issues.push("settings.entries: Expected an ordered settings entry array.");
  } else {
    const placementIds = new Set<string>();
    const buttonIds = new Set<string>();
    value.entries.forEach((entry, index) => {
      const path = `settings.entries.${index}`;
      if (!isObject(entry)) {
        issues.push(`${path}: Expected a Button settings entry.`);
        return;
      }
      hasExactKeys(
        entry,
        [
          "placementId",
          "buttonId",
          "buttonRole",
          "label",
          "activationBehavior",
          "activationAnimation",
          "skin",
          "placement",
          ...(Object.hasOwn(entry, "popoutColorOverride") ? ["popoutColorOverride"] : []),
          ...(Object.hasOwn(entry, "popoutThemeLock") ? ["popoutThemeLock"] : [])
        ],
        path,
        issues
      );
      if (!nonemptyString(entry.placementId)) {
        issues.push(`${path}.placementId: Expected a nonempty placement ID.`);
      } else if (placementIds.has(entry.placementId)) {
        issues.push(`${path}.placementId: Duplicate placement ID '${entry.placementId}'.`);
      } else {
        placementIds.add(entry.placementId);
      }
      if (!nonemptyString(entry.buttonId)) {
        issues.push(`${path}.buttonId: Expected a nonempty Button ID.`);
      } else if (buttonIds.has(entry.buttonId)) {
        issues.push(`${path}.buttonId: Duplicate Button ID '${entry.buttonId}'.`);
      } else {
        buttonIds.add(entry.buttonId);
      }
      if (!BUTTON_ROLES.has(entry.buttonRole as ButtonRole)) {
        issues.push(`${path}.buttonRole: Unsupported Button role.`);
      }
      if (typeof entry.label !== "string") issues.push(`${path}.label: Expected a string.`);
      if (Object.hasOwn(entry, "popoutColorOverride") &&
        (placementKind === "main-page" || !normalizeProgramPopoutColorOverride(entry.popoutColorOverride))) {
        issues.push(`${path}.popoutColorOverride: Expected valid popped Button surface or text colors.`);
      }
      if (Object.hasOwn(entry, "popoutThemeLock") &&
        (placementKind === "main-page" || !normalizeProgramPopoutThemeLock(entry.popoutThemeLock))) {
        issues.push(`${path}.popoutThemeLock: Expected valid frozen popped Button appearance.`);
      }
      if (entry.activationBehavior !== null && !isObject(entry.activationBehavior)) {
        issues.push(`${path}.activationBehavior: Expected null or an activation-behavior object.`);
      }
      validateAnimation(entry.activationAnimation, `${path}.activationAnimation`, issues);
      validateSkin(entry.skin, `${path}.skin`, issues);
      validatePlacement(
        entry.placement,
        index,
        surface,
        issues,
        isObject(value.behavior) &&
          (
            (
              value.behavior.kind === "fan" &&
              entry.buttonId === value.behavior.panelOwnerButtonId
            ) ||
            (
              (value.behavior.kind === "regular-popout" ||
                value.behavior.kind === "tool-set-popout") &&
              entry.placementId === value.behavior.ownerPlacementId
            )
          )
      );
    });
    if (
      isObject(value.behavior) &&
      (value.behavior.kind === "regular-popout" || value.behavior.kind === "tool-set-popout") &&
      nonemptyString(value.behavior.ownerPlacementId)
    ) {
      const behavior = value.behavior;
      const ownerEntry = value.entries.find(
        (entry) => isObject(entry) && entry.placementId === behavior.ownerPlacementId
      );
      if (!isObject(ownerEntry)) {
        issues.push("settings.behavior.ownerPlacementId: No settings entry has this placement ID.");
      } else if (ownerEntry.buttonId !== behavior.ownerButtonId) {
        issues.push("settings.behavior.ownerButtonId: Owner Button does not match its placement entry.");
      } else if (
        behavior.kind === "tool-set-popout" &&
        ownerEntry.buttonRole !== "tool-set-owner"
      ) {
        issues.push("settings.behavior.ownerPlacementId: Tool Set owner entry has the wrong Button role.");
      } else if (
        behavior.kind === "regular-popout" &&
        ownerEntry.buttonRole !== "single-script" &&
        ownerEntry.buttonRole !== "panel-owner"
      ) {
        issues.push("settings.behavior.ownerPlacementId: Regular owner entry has the wrong Button role.");
      }
    }
  }
  return { valid: issues.length === 0, issues };
}

function resolveBehavior(
  document: ButtonStateDocument,
  surface: ButtonSurface
): ButtonSettingsFileBehavior {
  if (surface.kind === "main" || surface.kind === "panel") return { kind: "main-page" };
  if (surface.kind === "fan") {
    const setup = Object.values(document.fanSetups).find(
      (candidate) => candidate.fanSurfaceId === surface.id
    );
    if (!setup) throw new Error(`Fan surface '${surface.id}' has no saved Fan setup.`);
    return {
      kind: "fan",
      panelOwnerButtonId: setup.panelOwnerButtonId,
      selectedToolSetOwnerButtonIds: [...setup.selectedToolSetOwnerButtonIds],
      toolSetOwnerAnchors: structuredClone(setup.toolSetOwnerAnchors),
      openRule: setup.openRule,
      closeRule: setup.closeRule,
      pinnedDefault: setup.pinnedDefault,
      animation: structuredClone(setup.animation),
      ...(setup.closeControlOffset ? { closeControlOffset: { ...setup.closeControlOffset } } : {}),
      windowFitMode: setup.windowFitMode ?? "surface"
    };
  }
  const unit = Object.values(document.popoutUnits).find(
    (candidate) => candidate.surfaceId === surface.id
  );
  if (!unit) throw new Error(`Pop-out surface '${surface.id}' has no saved Pop-out unit.`);
  const common = {
    interactionMode: unit.interactionMode ?? "pop",
    ...(unit.fanAnimation ? { fanAnimation: structuredClone(unit.fanAnimation) } : {}),
    ownerPlacementId: unit.ownerPlacementId ?? null,
    openRule: unit.openRule,
    closeRule: unit.closeRule,
    transparency: unit.transparency,
    pinnedDefault: unit.pinnedDefault,
    ...(unit.closeControlOffset ? { closeControlOffset: { ...unit.closeControlOffset } } : {}),
    windowFitMode: unit.windowFitMode ?? "surface"
  };
  return unit.kind === "tool-set"
    ? { kind: "tool-set-popout", ownerButtonId: unit.ownerButtonId, ...common,
        fieldLayout: unit.fields.map(({ id, kind, x, y, width, height, zIndex, hidden }) =>
          ({ id, kind, x, y, width, height, ...(isFiniteNumber(zIndex) ? { zIndex } : {}), hidden: hidden === true })) }
    : { kind: "regular-popout", ownerButtonId: unit.ownerButtonId ?? null, ...common };
}

function restoreToolSetFieldLayout(
  fields: readonly ButtonToolField[],
  layout: ButtonSettingsToolSetPopoutBehavior["fieldLayout"]
): ButtonToolField[] {
  // Older settings did not include field positions; retain their installed layout.
  if (!layout) return [...fields];
  const savedById = new Map(layout.map((field) => [field.id, field]));
  if (savedById.size !== fields.length || fields.some((field) => savedById.get(field.id)?.kind !== field.kind)) {
    throw new Error("These Tool Set settings no longer match the installed fields, so their saved layout cannot be restored.");
  }
  return fields.map((field) => {
    const { x, y, width, height, zIndex, hidden } = savedById.get(field.id)!;
    return { ...field, x, y, width, height,
      ...(zIndex === undefined ? {} : { zIndex }), ...(hidden === undefined ? {} : { hidden }) };
  });
}

export function buildButtonSettingsFile(
  document: ButtonStateDocument,
  surfaceId: string,
  context: ButtonSettingsFileBuildContext
): ButtonSettingsFile {
  const surface = document.surfaces[surfaceId];
  if (!surface) throw new Error(`Button surface '${surfaceId}' does not exist.`);
  const entries = surface.placementIds.map((placementId, index): ButtonSettingsFileEntry => {
    const placement = document.placements[placementId];
    if (!placement || placement.surfaceId !== surface.id) {
      throw new Error(`Button surface '${surface.id}' has an invalid placement '${placementId}'.`);
    }
    const button = document.buttons[placement.buttonId];
    if (!button) throw new Error(`Button placement '${placementId}' has no Button.`);
    const skin = document.skins[placement.skinOverrideId ?? button.defaultSkinId];
    if (!skin) throw new Error(`Button '${button.id}' has no effective skin.`);
    const {
      id: _placementId,
      buttonId: _buttonId,
      surfaceId: _surfaceId,
      skinOverrideId: _skinOverrideId,
      ...placementSettings
    } = placement;
    return {
      placementId,
      buttonId: button.id,
      buttonRole: button.role,
      label: button.label,
      activationBehavior: structuredClone(button.activationBehavior),
      activationAnimation: structuredClone(button.activationAnimation),
      skin: structuredClone(skin),
      ...(document.programPopoutColorOverrides?.[placementId]
        ? { popoutColorOverride: normalizeProgramPopoutColorOverride(document.programPopoutColorOverrides[placementId])! }
        : {}),
      ...(document.programPopoutThemeLocks?.[placementId]
        ? { popoutThemeLock: normalizeProgramPopoutThemeLock(document.programPopoutThemeLocks[placementId])! }
        : {}),
      placement: {
        ...structuredClone(placementSettings),
        zIndex: index
      }
    };
  });
  const file: ButtonSettingsFile = {
    format: BUTTON_SETTINGS_FILE_FORMAT,
    savedAt: context.savedAt ?? new Date().toISOString(),
    placementKind: buttonSettingsPlacementKind(surface),
    programName: context.programName.trim(),
    panelName: context.panelName.trim(),
    sourceSurfaceId: surface.id,
    surface: {
      name: surface.name,
      kind: surface.kind,
      width: surface.width,
      height: surface.height,
      visualOverflowAllowance: surface.visualOverflowAllowance,
      uniformButtonSize: surface.uniformButtonSize
        ? { ...surface.uniformButtonSize }
        : null
    },
    behavior: resolveBehavior(document, surface),
    entries
  };
  const validation = validateButtonSettingsFile(file);
  if (!validation.valid) throw new Error(validation.issues.join("\n"));
  return file;
}

function skinsEqual(left: ButtonSkin, right: ButtonSkin): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function uniqueRecordId(records: Record<string, unknown>, preferredId: string, prefix: string): string {
  if (!records[preferredId]) return preferredId;
  const base = `${prefix}-${preferredId}`;
  if (!records[base]) return base;
  for (let suffix = 2; suffix < Number.MAX_SAFE_INTEGER; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!records[candidate]) return candidate;
  }
  throw new Error(`Could not create a unique ${prefix} ID.`);
}

function installSettingsSkin(
  document: ButtonStateDocument,
  savedSkin: ButtonSkin
): string {
  // A gray skin saved before its text moved with the face moves now, like the same skin in saved Buttons.
  const skin = (upgradeDefaultGrayLabelMotion({ ...savedSkin }) as ButtonSkin | null) ?? savedSkin;
  const current = document.skins[skin.id];
  if (current && skinsEqual(current, skin)) return skin.id;
  const skinId = current
    ? uniqueRecordId(document.skins, skin.id, "settings-skin")
    : skin.id;
  document.skins[skinId] = {
    ...structuredClone(skin),
    id: skinId
  };
  return skinId;
}

function toolSetSlot(document: ButtonStateDocument, buttonId: string): string | null {
  const slot = document.buttons[buttonId]?.metadata.toolSetSlot;
  return typeof slot === "string" && slot.trim()
    ? slot.trim().toLocaleLowerCase("en")
    : null;
}

function mapCrossToolSetSettingsFile(
  document: ButtonStateDocument,
  surface: ButtonSurface,
  file: ButtonSettingsFile
): ButtonSettingsFile {
  if (surface.kind !== "tool-set-popout" || file.behavior.kind !== "tool-set-popout") {
    return file;
  }
  const unit = Object.values(document.popoutUnits).find(
    (candidate): candidate is ToolSetButtonPopoutUnit =>
      candidate.kind === "tool-set" && candidate.surfaceId === surface.id
  );
  if (!unit || file.behavior.ownerButtonId === unit.ownerButtonId) return file;

  const behavior = file.behavior;
  const savedOwnerEntry = behavior.ownerPlacementId
    ? file.entries.find((entry) => entry.placementId === behavior.ownerPlacementId)
    : undefined;
  if (behavior.ownerPlacementId && !savedOwnerEntry) {
    throw new Error("Tool Set Fan settings have no entry for their saved owner placement.");
  }
  if (savedOwnerEntry && savedOwnerEntry.buttonRole !== "tool-set-owner") {
    throw new Error("Tool Set Fan settings identify a non-owner Button as their owner placement.");
  }
  const savedChildEntries = file.entries.filter((entry) => entry !== savedOwnerEntry);
  if (savedChildEntries.some((entry) => entry.buttonRole !== "tool-set-child")) {
    throw new Error("Tool Set settings may contain only package children and one optional owner placement.");
  }
  const targetChildren = unit.childPlacementIds.map((placementId) => {
    const placement = document.placements[placementId];
    const button = placement ? document.buttons[placement.buttonId] : undefined;
    if (!placement || placement.surfaceId !== surface.id || !button) {
      throw new Error(`Tool Set child placement '${placementId}' is no longer available.`);
    }
    return { placement, button, slot: toolSetSlot(document, button.id) };
  });
  if (savedChildEntries.length !== targetChildren.length) {
    throw new Error(
      "Tool Set settings require the same number of package-owned child Buttons."
    );
  }

  const remainingTargets = [...targetChildren];
  const targetBySavedPlacementId = new Map<string, (typeof targetChildren)[number]>();
  for (const entry of savedChildEntries) {
    const savedSlot = toolSetSlot(document, entry.buttonId);
    const matchingIndex = savedSlot
      ? remainingTargets.findIndex((candidate) => candidate.slot === savedSlot)
      : -1;
    const targetIndex = matchingIndex >= 0 ? matchingIndex : 0;
    const [target] = remainingTargets.splice(targetIndex, 1);
    if (!target) throw new Error("Tool Set settings could not map every saved child Button.");
    targetBySavedPlacementId.set(entry.placementId, target);
  }

  const targetOwner = document.buttons[unit.ownerButtonId];
  if (!targetOwner || targetOwner.role !== "tool-set-owner") {
    throw new Error("The selected Tool Set no longer has its package-owned owner Button.");
  }
  const mappedEntries = file.entries.map((entry): ButtonSettingsFileEntry => {
    if (entry === savedOwnerEntry) {
      return {
        ...structuredClone(entry),
        placementId: unit.ownerPlacementId ?? entry.placementId,
        buttonId: targetOwner.id,
        buttonRole: targetOwner.role,
        label: targetOwner.label,
        activationBehavior: structuredClone(targetOwner.activationBehavior),
        activationAnimation: structuredClone(targetOwner.activationAnimation)
      };
    }
    const target = targetBySavedPlacementId.get(entry.placementId);
    if (!target) throw new Error(`Tool Set settings child '${entry.placementId}' was not mapped.`);
    return {
      ...structuredClone(entry),
      placementId: target.placement.id,
      buttonId: target.button.id,
      buttonRole: target.button.role,
      label: target.button.label,
      activationBehavior: structuredClone(target.button.activationBehavior),
      activationAnimation: structuredClone(target.button.activationAnimation)
    };
  });
  const mappedOwnerEntry = savedOwnerEntry
    ? mappedEntries[file.entries.indexOf(savedOwnerEntry)]
    : undefined;
  let fieldLayout = behavior.fieldLayout;
  if (fieldLayout) {
    if (fieldLayout.length !== unit.fields.length) {
      throw new Error("These Tool Set settings no longer match the installed fields, so their saved layout cannot be restored.");
    } else {
      const remainingFields = [...unit.fields];
      const matches = fieldLayout.map((saved) => {
        const index = remainingFields.findIndex((field) => field.id === saved.id && field.kind === saved.kind);
        return index < 0 ? undefined : remainingFields.splice(index, 1)[0];
      });
      const mapped = fieldLayout.map((saved, savedIndex) => {
        if (matches[savedIndex]) return { ...saved, id: matches[savedIndex]!.id };
        const index = remainingFields.findIndex((field) => field.kind === saved.kind);
        if (index < 0) return null;
        const [target] = remainingFields.splice(index, 1);
        return { ...saved, id: target.id };
      });
      if (mapped.some((field) => field === null)) {
        throw new Error("These Tool Set settings no longer match the installed fields, so their saved layout cannot be restored.");
      }
      fieldLayout = mapped.filter((field): field is NonNullable<typeof field> => field !== null);
    }
  }
  const { fieldLayout: _sourceFieldLayout, ...mappedBehavior } = file.behavior;
  return {
    ...structuredClone(file),
    behavior: {
      ...structuredClone(mappedBehavior),
      ...(fieldLayout ? { fieldLayout } : {}),
      ownerButtonId: unit.ownerButtonId,
      ownerPlacementId: mappedOwnerEntry?.placementId ?? null
    },
    entries: mappedEntries
  };
}

function refreshPopoutDesktopEnvelope(
  document: ButtonStateDocument,
  surface: ButtonSurface,
  unit: ButtonPopoutUnit
): void {
  const contentPlacementIds = unit.kind === "tool-set"
    ? unit.childPlacementIds
    : unit.memberPlacementIds;
  const placementIds = new Set(contentPlacementIds);
  if (unit.interactionMode === "fan" && unit.ownerPlacementId) {
    placementIds.add(unit.ownerPlacementId);
  }
  const placements = [...placementIds].flatMap((placementId) => {
    const placement = document.placements[placementId];
    return placement && placement.surfaceId === surface.id ? [placement] : [];
  });
  const windowFitMode = unit.windowFitMode ?? "surface";
  const envelope = resolveButtonWindowEnvelope({
    mode: windowFitMode,
    surfaceBounds: { x: 0, y: 0, width: surface.width, height: surface.height },
    placements,
    fixedRects: unit.kind === "tool-set"
      ? unit.fields.map((field) => ({
          x: field.x,
          y: field.y,
          width: field.width,
          height: field.height
        }))
      : []
  });
  unit.desktopBoundsFitMode = windowFitMode;
  unit.desktopBoundsEnvelope = envelope.resting;
}

function updateSurfaceOwnerRecords(
  document: ButtonStateDocument,
  surface: ButtonSurface,
  file: ButtonSettingsFile
): void {
  if (surface.kind === "main" || surface.kind === "panel") {
    if (file.behavior.kind !== "main-page") {
      throw new Error("Main Page settings do not match the selected surface.");
    }
    return;
  }
  if (surface.kind === "regular-popout" || surface.kind === "tool-set-popout") {
    const unit = Object.values(document.popoutUnits).find(
      (candidate) => candidate.surfaceId === surface.id
    );
    if (!unit) throw new Error("The selected Pop-out no longer has a canonical owner.");
    const expectedBehavior = unit.kind === "tool-set" ? "tool-set-popout" : "regular-popout";
    if (file.behavior.kind !== expectedBehavior) {
      throw new Error("Regular and Tool Set Pop-out settings cannot be interchanged.");
    }
    unit.openRule = file.behavior.openRule;
    unit.closeRule = file.behavior.closeRule;
    unit.interactionMode = file.behavior.interactionMode;
    if (file.behavior.fanAnimation) unit.fanAnimation = structuredClone(file.behavior.fanAnimation);
    else delete unit.fanAnimation;
    unit.transparency = file.behavior.transparency;
    unit.pinnedDefault = file.behavior.pinnedDefault;
    unit.closeControlOffset = file.behavior.closeControlOffset ? { ...file.behavior.closeControlOffset } : undefined;
    unit.windowFitMode = file.behavior.windowFitMode;
    unit.canonicalBounds = { x: 0, y: 0, width: surface.width, height: surface.height };
    if (unit.kind === "regular" && file.behavior.kind === "regular-popout") {
      unit.automaticLayout = false;
      const ownerButtonId = file.behavior.ownerButtonId;
      const ownerPlacements = ownerButtonId
        ? surface.placementIds.filter(
            (placementId) => document.placements[placementId]?.buttonId === ownerButtonId
          )
        : [];
      if (ownerButtonId && ownerPlacements.length !== 1) {
        throw new Error("Regular Fan settings must contain exactly one placement for the owner Button.");
      }
      unit.ownerButtonId = ownerButtonId;
      unit.ownerPlacementId = ownerPlacements[0] ?? null;
      unit.memberPlacementIds = surface.placementIds.filter((placementId) => {
        const placement = document.placements[placementId];
        return placement && ["single-script", "tool-set-owner"].includes(document.buttons[placement.buttonId]?.role);
      });
      unit.memberSourceIdentities = unit.memberPlacementIds.map((placementId) => {
        const placement = document.placements[placementId];
        const identity = placement ? document.buttons[placement.buttonId]?.sourceIdentity : null;
        if (!identity) {
          throw new Error(`Regular Pop-out placement '${placementId}' has no script identity.`);
        }
        return structuredClone(identity);
      });
      unit.selectionKey = deriveRegularPopoutSelectionKey(unit.memberSourceIdentities);
      refreshPopoutDesktopEnvelope(document, surface, unit);
      return;
    }
    if (unit.kind === "tool-set" && file.behavior.kind === "tool-set-popout") {
      unit.fields = restoreToolSetFieldLayout(unit.fields, file.behavior.fieldLayout);
      const ownerPlacements = surface.placementIds.filter(
        (placementId) => document.placements[placementId]?.buttonId === unit.ownerButtonId
      );
      if (file.behavior.ownerPlacementId && ownerPlacements.length !== 1) {
        throw new Error("Tool Set Fan settings must contain exactly one placement for the owner Button.");
      }
      unit.ownerPlacementId = ownerPlacements[0] ?? null;
      const childPlacementIds = surface.placementIds.filter(
        (placementId) => placementId !== unit.ownerPlacementId
      );
      const childButtonIds = childPlacementIds.map(
        (placementId) => document.placements[placementId].buttonId
      );
      for (const buttonId of childButtonIds) {
        const child = document.buttons[buttonId];
        const packageChild = child?.role === "tool-set-child" && child.toolSetParentId === unit.ownerButtonId;
        const extra = unit.templateUnitId && child?.sourceIdentity && ["single-script", "tool-set-owner"].includes(child.role) &&
          child.id !== unit.ownerButtonId && buttonBelongsToPanel(document, child.id, { programName: file.programName, panelName: file.panelName });
        if (!packageChild && !extra) throw new Error(`Button '${buttonId}' does not belong in this Tool Set Pop-out.`);
      }
      unit.childButtonIds = childButtonIds;
      unit.childPlacementIds = childPlacementIds;
      refreshPopoutDesktopEnvelope(document, surface, unit);
      return;
    }
    throw new Error("The selected Pop-out settings are internally inconsistent.");
  }

  const setup = Object.values(document.fanSetups).find(
    (candidate) => candidate.fanSurfaceId === surface.id
  );
  if (!setup || file.behavior.kind !== "fan") {
    throw new Error("The selected Fan no longer has matching canonical settings.");
  }
  if (file.behavior.panelOwnerButtonId !== setup.panelOwnerButtonId) {
    throw new Error("Fan settings belong to a different panel owner.");
  }
  const panelOwnerPlacements = surface.placementIds.filter((placementId) =>
    document.placements[placementId]?.buttonId === setup.panelOwnerButtonId
  );
  if (panelOwnerPlacements.length !== 1) {
    throw new Error("Fan settings must contain exactly one placement for the selected panel owner.");
  }
  const memberPlacementIds = surface.placementIds.filter((placementId) => {
    const placement = document.placements[placementId];
    return placement && document.buttons[placement.buttonId]?.role === "single-script";
  });
  const selectedOwnerIds = [...file.behavior.selectedToolSetOwnerButtonIds];
  for (const ownerId of selectedOwnerIds) {
    if (document.buttons[ownerId]?.role !== "tool-set-owner") {
      throw new Error(`Fan Tool Set owner '${ownerId}' is no longer available.`);
    }
    if (!file.behavior.toolSetOwnerAnchors[ownerId]) {
      throw new Error(`Fan Tool Set owner '${ownerId}' has no saved anchor.`);
    }
  }
  setup.fanMemberPlacementIds = memberPlacementIds;
  setup.fanMemberButtonIds = memberPlacementIds.map(
    (placementId) => document.placements[placementId].buttonId
  );
  setup.selectedToolSetOwnerButtonIds = selectedOwnerIds;
  setup.toolSetOwnerAnchors = structuredClone(file.behavior.toolSetOwnerAnchors);
  setup.openRule = file.behavior.openRule;
  setup.closeRule = file.behavior.closeRule;
  setup.pinnedDefault = file.behavior.pinnedDefault;
  setup.animation = structuredClone(file.behavior.animation);
  setup.closeControlOffset = file.behavior.closeControlOffset ? { ...file.behavior.closeControlOffset } : undefined;
  setup.windowFitMode = file.behavior.windowFitMode;
}

function omitDeletedPopoutButtons(document: ButtonStateDocument, file: ButtonSettingsFile): ButtonSettingsFile {
  if (file.placementKind !== "pop-out") return file;
  const next = structuredClone(file);
  next.entries = next.entries.filter(entry => Boolean(document.buttons[entry.buttonId]));
  if (next.behavior.kind === "tool-set-popout" && !document.buttons[next.behavior.ownerButtonId]) {
    next.surface.kind = "regular-popout";
    const { fieldLayout: _fieldLayout, ...behavior } = next.behavior;
    next.behavior = { ...behavior, kind: "regular-popout", ownerButtonId: null, ownerPlacementId: null, interactionMode: "pop" };
  }
  if (next.behavior.kind === "regular-popout" && next.behavior.ownerButtonId && !document.buttons[next.behavior.ownerButtonId]) {
    next.behavior.ownerButtonId = null;
    next.behavior.ownerPlacementId = null;
    next.behavior.interactionMode = "pop";
  }
  return next;
}

export function applyButtonSettingsFile(
  document: ButtonStateDocument,
  selectedSurfaceId: string,
  value: unknown,
  context: ButtonSettingsFileApplyContext
): ButtonStateDocument {
  const normalizedValue = normalizeButtonSettingsFile(value);
  const fileValidation = validateButtonSettingsFile(normalizedValue);
  if (!fileValidation.valid) throw new Error(fileValidation.issues.join("\n"));
  let file = omitDeletedPopoutButtons(document, normalizedValue as ButtonSettingsFile);
  const selectedSurface = document.surfaces[selectedSurfaceId];
  if (!selectedSurface) throw new Error("Select an existing Button surface before loading settings.");
  if (file.placementKind !== buttonSettingsPlacementKind(selectedSurface)) {
    throw new Error(
      `${buttonSettingsPlacementLabel(file.placementKind)} settings cannot be loaded into ` +
      `${buttonSettingsPlacementLabel(buttonSettingsPlacementKind(selectedSurface))}.`
    );
  }
  if (file.surface.kind !== selectedSurface.kind) {
    throw new Error(
      `These ${buttonSettingsPlacementLabel(file.placementKind)} settings were saved from a ` +
      `different concrete surface type.`
    );
  }
  const sameConcreteSurface = file.sourceSurfaceId === selectedSurfaceId;
  const crossToolSetTemplate =
    file.behavior.kind === "tool-set-popout" && selectedSurface.kind === "tool-set-popout";
  if (
    !sameConcreteSurface &&
    !crossToolSetTemplate &&
    (!namesMatch(file.programName, context.programName) ||
      !namesMatch(file.panelName, context.panelName))
  ) {
    throw new Error(
      `These settings belong to '${file.programName} / ${file.panelName}', not ` +
      `'${context.programName} / ${context.panelName}'.`
    );
  }
  file = mapCrossToolSetSettingsFile(document, selectedSurface, file);

  const next = cloneButtonDocument(document);
  const nextSurface = next.surfaces[selectedSurfaceId];
  const previousPlacements = nextSurface.placementIds.flatMap((placementId) => {
    const placement = next.placements[placementId];
    return placement ? [placement] : [];
  });
  const previousPlacementByButtonId = new Map(
    previousPlacements.map((placement) => [placement.buttonId, placement])
  );
  const previousThemeOverrides = new Map(
    previousPlacements.map((placement) => [placement.buttonId, next.themeOverrides?.[placement.id]])
  );
  for (const placement of previousPlacements) {
    delete next.placements[placement.id];
    if (next.themeOverrides) delete next.themeOverrides[placement.id];
    if (next.programPopoutColorOverrides) delete next.programPopoutColorOverrides[placement.id];
    if (next.programPopoutThemeLocks) delete next.programPopoutThemeLocks[placement.id];
  }

  nextSurface.name = file.surface.name;
  nextSurface.width = file.surface.width;
  nextSurface.height = file.surface.height;
  nextSurface.visualOverflowAllowance = file.surface.visualOverflowAllowance;
  nextSurface.uniformButtonSize = file.surface.uniformButtonSize
    ? { ...file.surface.uniformButtonSize }
    : null;
  nextSurface.placementIds = [];

  for (const entry of file.entries) {
    const button = next.buttons[entry.buttonId];
    if (!button) {
      throw new Error(
        `Button '${entry.buttonId}' is not installed. Settings never recreate actions or source packages.`
      );
    }
    if (button.role !== entry.buttonRole) {
      throw new Error(`Button '${entry.buttonId}' no longer has the saved role '${entry.buttonRole}'.`);
    }
    const previousPlacement = previousPlacementByButtonId.get(entry.buttonId);
    const preferredPlacementId = previousPlacement?.id ?? entry.placementId;
    const placementId = uniqueRecordId(next.placements, preferredPlacementId, "settings-placement");
    const skinId = installSettingsSkin(next, entry.skin);
    button.label = entry.label;
    button.activationBehavior = structuredClone(entry.activationBehavior);
    button.activationAnimation = structuredClone(entry.activationAnimation);
    next.placements[placementId] = {
      id: placementId,
      buttonId: button.id,
      surfaceId: selectedSurfaceId,
      skinOverrideId: skinId,
      ...structuredClone(entry.placement),
      zIndex: nextSurface.placementIds.length
    };
    nextSurface.placementIds.push(placementId);
    const previousThemeOverride = previousThemeOverrides.get(entry.buttonId);
    if (previousThemeOverride) {
      next.themeOverrides ??= {};
      next.themeOverrides[placementId] = previousThemeOverride;
    }
    if (entry.popoutColorOverride) {
      next.programPopoutColorOverrides ??= {};
      next.programPopoutColorOverrides[placementId] = normalizeProgramPopoutColorOverride(entry.popoutColorOverride)!;
      next.programPopoutColorOverrideRevisions ??= {};
      next.programPopoutColorOverrideRevisions[normalized(context.programName)] ??= { surface: 0, text: 0 };
    }
    if (entry.popoutThemeLock) {
      next.programPopoutThemeLocks ??= {};
      next.programPopoutThemeLocks[placementId] = normalizeProgramPopoutThemeLock(entry.popoutThemeLock)!;
    }
  }

  updateSurfaceOwnerRecords(next, nextSurface, file);
  // Gray copies saved in the file draw plain Default Gray, as on every load.
  const folded = foldGrayCopiesIntoDefaultGray(next);
  const documentValidation = validateButtonStateDocument(folded);
  if (!documentValidation.valid) {
    throw new Error(
      documentValidation.issues
        .slice(0, 12)
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("\n")
    );
  }
  return folded;
}

function buttonBelongsToPanel(
  document: ButtonStateDocument,
  buttonId: string,
  context: ButtonSettingsFileApplyContext
): boolean {
  const identity = document.buttons[buttonId]?.sourceIdentity;
  return Boolean(
    identity &&
    namesMatch(identity.displayProgramName, context.programName) &&
    namesMatch(identity.displayPanelName, context.panelName)
  );
}

/**
 * Builds the document consumed by a Main-page Open Pop window. The returned
 * document is an isolated draft and must never be saved as canonical state.
 */
export function buildTransientButtonPopoutSettingsDocument(
  document: ButtonStateDocument,
  value: unknown,
  context: ButtonSettingsFileApplyContext,
  transientChoiceId: string
): TransientButtonPopoutSettingsDocument {
  const normalizedValue = normalizeButtonSettingsFile(value);
  const fileValidation = validateButtonSettingsFile(normalizedValue);
  if (!fileValidation.valid) throw new Error(fileValidation.issues.join("\n"));
  const file = omitDeletedPopoutButtons(document, normalizedValue as ButtonSettingsFile);
  if (file.placementKind !== "pop-out") {
    throw new Error("Open Pop accepts only Pop-out settings files.");
  }
  const choiceId = transientChoiceId.trim();
  if (!choiceId) throw new Error("Open Pop requires a stable transient choice ID.");

  const working = cloneButtonDocument(document);
  const transientSurfaceId = uniqueRecordId(
    working.surfaces,
    `open-pop-surface-${choiceId}`,
    "open-pop-surface"
  );
  const transientUnitId = uniqueRecordId(
    working.popoutUnits,
    `open-pop-unit-${choiceId}`,
    "open-pop-unit"
  );
  working.surfaces[transientSurfaceId] = {
    id: transientSurfaceId,
    name: file.surface.name,
    kind: file.surface.kind,
    width: file.surface.width,
    height: file.surface.height,
    placementIds: [],
    visualOverflowAllowance: file.surface.visualOverflowAllowance,
    uniformButtonSize: file.surface.uniformButtonSize
      ? { ...file.surface.uniformButtonSize }
      : null
  };

  let unit: ButtonPopoutUnit;
  if (file.behavior.kind === "regular-popout") {
    const behavior = file.behavior;
    const ownerEntry = behavior.ownerPlacementId
      ? file.entries.find((entry) => entry.placementId === behavior.ownerPlacementId)
      : undefined;
    if (behavior.ownerPlacementId && !ownerEntry) {
      throw new Error("Regular Fan settings have no entry for their saved owner placement.");
    }
    const memberEntries = file.entries.filter((entry) => ["single-script", "tool-set-owner"].includes(entry.buttonRole));
    if (file.entries.some((entry) => !["single-script", "tool-set-owner"].includes(entry.buttonRole) && entry !== ownerEntry)) {
      throw new Error("A regular Pop-out may contain only script Buttons and one optional panel owner.");
    }
    const buttons = memberEntries.map((entry) => {
      const button = working.buttons[entry.buttonId];
      if (!button) {
        throw new Error(
          `Button '${entry.buttonId}' is not installed. Open Pop never recreates actions or source packages.`
        );
      }
      if (
        entry.buttonRole !== button.role ||
        !["single-script", "tool-set-owner"].includes(button.role) ||
        !buttonBelongsToPanel(working, button.id, context)
      ) {
        throw new Error(
          `Button '${entry.buttonId}' does not belong to '${context.programName} / ${context.panelName}'.`
        );
      }
      return button;
    });
    if (ownerEntry) {
      const owner = working.buttons[ownerEntry.buttonId];
      if (
        !owner ||
        owner.id !== file.behavior.ownerButtonId ||
        (owner.role !== "single-script" && owner.role !== "panel-owner")
      ) {
        throw new Error("Regular Fan settings no longer have their exact owner Button.");
      }
    }
    const memberSourceIdentities = buttons.map((button) =>
      structuredClone(button.sourceIdentity!)
    );
    unit = {
      id: transientUnitId,
      name: file.surface.name,
      kind: "regular",
      surfaceId: transientSurfaceId,
      canonicalBounds: {
        x: 0,
        y: 0,
        width: file.surface.width,
        height: file.surface.height
      },
      desktopBounds: null,
      desktopBoundsFitMode: file.behavior.windowFitMode,
      desktopBoundsEnvelope: {
        x: 0,
        y: 0,
        width: file.surface.width,
        height: file.surface.height
      },
      memberPlacementIds: [],
      openRule: file.behavior.openRule,
      closeRule: file.behavior.closeRule,
      interactionMode: file.behavior.interactionMode,
      ...(file.behavior.fanAnimation ? { fanAnimation: structuredClone(file.behavior.fanAnimation) } : {}),
      ownerButtonId: file.behavior.ownerButtonId,
      ownerPlacementId: null,
      transparency: file.behavior.transparency,
      pinnedDefault: file.behavior.pinnedDefault,
      ...(file.behavior.closeControlOffset ? { closeControlOffset: { ...file.behavior.closeControlOffset } } : {}),
      windowFitMode: file.behavior.windowFitMode,
      memberSourceIdentities,
      selectionKey: deriveRegularPopoutSelectionKey(memberSourceIdentities)
    };
  } else if (file.behavior.kind === "tool-set-popout") {
    const behavior = file.behavior;
    const owner = working.buttons[behavior.ownerButtonId];
    if (
      !owner ||
      owner.role !== "tool-set-owner" ||
      !buttonBelongsToPanel(working, owner.id, context)
    ) {
      throw new Error(
        `Tool Set owner '${behavior.ownerButtonId}' does not belong to ` +
        `'${context.programName} / ${context.panelName}'.`
      );
    }
    const sourceUnit = Object.values(working.popoutUnits).find(
      (candidate): candidate is ToolSetButtonPopoutUnit =>
        candidate.kind === "tool-set" &&
        candidate.ownerButtonId === owner.id && !candidate.templateUnitId
    );
    if (!sourceUnit) {
      throw new Error(`Tool Set owner '${owner.label}' no longer has an installed Pop-out.`);
    }
    const ownerEntry = behavior.ownerPlacementId
      ? file.entries.find((entry) => entry.placementId === behavior.ownerPlacementId)
      : undefined;
    if (behavior.ownerPlacementId && !ownerEntry) {
      throw new Error("Tool Set Fan settings have no entry for their saved owner placement.");
    }
    if (ownerEntry && (ownerEntry.buttonId !== owner.id || ownerEntry.buttonRole !== "tool-set-owner")) {
      throw new Error("Tool Set Fan settings no longer have their exact owner Button.");
    }
    const childEntries = file.entries.filter((entry) => entry !== ownerEntry);
    for (const entry of childEntries) {
      const child = working.buttons[entry.buttonId];
      const packageChild = child?.role === "tool-set-child" && child.toolSetParentId === owner.id;
      const extra = child && ["single-script", "tool-set-owner"].includes(child.role) && child.id !== owner.id && buttonBelongsToPanel(working, child.id, context);
      if (!packageChild && !extra) throw new Error(`Button '${entry.buttonId}' does not belong in '${owner.label}'.`);
    }
    unit = {
      ...structuredClone(sourceUnit),
      fields: restoreToolSetFieldLayout(sourceUnit.fields, behavior.fieldLayout),
      templateUnitId: sourceUnit.templateUnitId ?? sourceUnit.id,
      id: transientUnitId,
      name: file.surface.name,
      surfaceId: transientSurfaceId,
      canonicalBounds: {
        x: 0,
        y: 0,
        width: file.surface.width,
        height: file.surface.height
      },
      desktopBounds: null,
      desktopBoundsFitMode: file.behavior.windowFitMode,
      desktopBoundsEnvelope: {
        x: 0,
        y: 0,
        width: file.surface.width,
        height: file.surface.height
      },
      childPlacementIds: [],
      openRule: file.behavior.openRule,
      closeRule: file.behavior.closeRule,
      interactionMode: file.behavior.interactionMode,
      ...(file.behavior.fanAnimation ? { fanAnimation: structuredClone(file.behavior.fanAnimation) } : {}),
      ownerPlacementId: null,
      transparency: file.behavior.transparency,
      pinnedDefault: file.behavior.pinnedDefault,
      ...(file.behavior.closeControlOffset ? { closeControlOffset: { ...file.behavior.closeControlOffset } } : {}),
      windowFitMode: file.behavior.windowFitMode
    };
  } else {
    throw new Error("Open Pop accepts only regular or Tool Set Pop-out settings.");
  }

  const transientSurface = working.surfaces[transientSurfaceId];
  const transientPlacementBySavedId = new Map<string, string>();
  for (const entry of file.entries) {
    const button = working.buttons[entry.buttonId];
    if (!button) {
      throw new Error(
        `Button '${entry.buttonId}' is not installed. Open Pop never recreates actions or source packages.`
      );
    }
    const skinId = installSettingsSkin(working, entry.skin);
    const placementId = uniqueRecordId(
      working.placements,
      `open-pop-${choiceId}-${entry.placementId}`,
      "open-pop-placement"
    );
    button.label = entry.label;
    button.activationBehavior = structuredClone(entry.activationBehavior);
    button.activationAnimation = structuredClone(entry.activationAnimation);
    working.placements[placementId] = {
      id: placementId,
      buttonId: button.id,
      surfaceId: transientSurfaceId,
      skinOverrideId: skinId,
      ...structuredClone(entry.placement),
      zIndex: transientSurface.placementIds.length
    };
    transientSurface.placementIds.push(placementId);
    transientPlacementBySavedId.set(entry.placementId, placementId);
    if (entry.popoutColorOverride) {
      working.programPopoutColorOverrides ??= {};
      working.programPopoutColorOverrides[placementId] = normalizeProgramPopoutColorOverride(entry.popoutColorOverride)!;
      working.programPopoutColorOverrideRevisions ??= {};
      working.programPopoutColorOverrideRevisions[normalized(context.programName)] ??= { surface: 0, text: 0 };
    }
    if (entry.popoutThemeLock) {
      working.programPopoutThemeLocks ??= {};
      working.programPopoutThemeLocks[placementId] = normalizeProgramPopoutThemeLock(entry.popoutThemeLock)!;
    }
  }
  const transientOwnerPlacementId = file.behavior.ownerPlacementId
    ? transientPlacementBySavedId.get(file.behavior.ownerPlacementId) ?? null
    : null;
  if (unit.kind === "regular") {
    unit.ownerPlacementId = transientOwnerPlacementId;
    unit.memberPlacementIds = transientSurface.placementIds.filter((placementId) => {
      const placement = working.placements[placementId];
      return placement && ["single-script", "tool-set-owner"].includes(working.buttons[placement.buttonId]?.role);
    });
  } else {
    unit.ownerPlacementId = transientOwnerPlacementId;
    unit.childPlacementIds = transientSurface.placementIds.filter(
      (placementId) => placementId !== transientOwnerPlacementId
    );
    unit.childButtonIds = unit.childPlacementIds.map(
      (placementId) => working.placements[placementId].buttonId
    );
  }
  working.popoutUnits[unit.id] = unit;

  // Gray copies saved in the file draw plain Default Gray, as on every load.
  const folded = foldGrayCopiesIntoDefaultGray(working);
  const documentValidation = validateButtonStateDocument(folded);
  if (!documentValidation.valid) {
    throw new Error(
      documentValidation.issues
        .slice(0, 12)
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("\n")
    );
  }
  return {
    document: folded,
    popoutUnitId: transientUnitId,
    ...(unit.ownerButtonId ? { ownerButtonId: unit.ownerButtonId } : {})
  };
}
