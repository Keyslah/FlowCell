import { isButtonWindowCloseOffset } from "../windows/buttonWindowCloseControl.js";
import {
  BUTTON_PLACEMENT_CYCLE_MAX_STATES,
  BUTTON_SKIN_COMPILER_VERSION,
  BUTTON_STATE_SCHEMA_VERSION,
  type ButtonActivationBehavior,
  type ButtonExecutionTarget,
  type ButtonPlacementActivationCycle,
  type ButtonPopoutUnit,
  type ButtonRect,
  type ButtonRecord,
  type ButtonSourceIdentity,
  type ButtonStateDocument,
  type ButtonToolField
} from "../types.js";
import { buttonRectsOverlap } from "../geometry/buttonGeometry.js";
import {
  createButtonSourceIdentity,
  deriveRegularPopoutSelectionKey
} from "./sourceIdentity.js";
import { BUTTON_SKIN_SECTION_ORDER } from "../skins/buttonSkinFormat.js";
import { validateButtonSkin } from "../skins/skinValidator.js";
import { isButtonTextGlowCurve, isButtonTextGlowSetting } from "../skins/buttonTextGlow.js";
import { isButtonSymbolBarSetting } from "../skins/buttonSymbolBar.js";
import {
  DEFAULT_BUTTON_SKIN,
  LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE,
  upgradeDefaultGrayLabelMotion
} from "../skins/defaultButtonSkin.js";
import { isBundledMainPageKeySkin } from "../skins/mainKeyButtonSkin.js";
import {
  normalizeButtonGlowAmount,
  normalizeButtonHighlightAmount,
  normalizeButtonSkinColor
} from "../skins/buttonSkinColors.js";
import { isButtonActivationAnimationPresetId, isButtonAnimationFadeCurve, isButtonAnimationFrequency, isButtonAnimationOpacity } from "../animations/buttonActivationAnimations.js";
import { normalizeProgramPopoutColorOverride, normalizeProgramPopoutThemeLock, normalizeProgramPopoutThemeSettings } from "../../theme/programPopoutTheme.js";
import { BUTTON_PRESENTATION_OVERRIDE_KEYS, resolveButtonPlacementPresentation } from "./buttonPresentation.js";

export interface ButtonStateValidationIssue {
  path: string;
  message: string;
  severity: "fatal" | "error";
}

export interface ButtonStateValidationResult {
  valid: boolean;
  structurallyValid: boolean;
  document?: ButtonStateDocument;
  issues: ButtonStateValidationIssue[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasDuplicateStrings(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

function haveSameStringMembers(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}

const BUTTON_TEXT_FIT_MODES = new Set(["shrink", "stack-whole-words", "shrink-and-stack"]);
const BUTTON_TEXT_ALIGNMENTS = new Set(["skin", "left", "center", "right"]);
const BUTTON_SURFACE_KINDS = new Set(["main", "panel", "regular-popout", "tool-set-popout", "fan"]);
const BUTTON_WINDOW_FIT_MODES = new Set(["surface", "hitbox", "visual"]);
const BUTTON_ACTIVATION_MODES = new Set(["momentary", "toggle", "cycle"]);
const BUTTON_ACTIVATION_ADVANCE_TRIGGERS = new Set(["press", "hover", "release"]);
/**
 * A Fan's owner Button anchors the Fan rather than sitting inside its content,
 * so it is the one placement allowed to live at any offset from the Buttons it
 * opens: outside the saved surface, on the negative side of its origin, and
 * overlapping them. Pop-out owners retain this exemption while hidden in Pop
 * mode so a saved anchor remains valid when switching views. Every other
 * placement keeps the exact bounds and overlap rules.
 */
function unboundedFanOwnerPlacementId(
  document: Record<string, any>,
  surfaceId: string,
  placements: readonly Record<string, any>[]
): string | null {
  const popoutUnit = isObject(document.popoutUnits)
    ? Object.values(document.popoutUnits).find(
        (candidate) =>
          isObject(candidate) &&
          (candidate.kind === "regular" || candidate.kind === "tool-set") &&
          candidate.surfaceId === surfaceId &&
          typeof candidate.ownerPlacementId === "string" &&
          typeof candidate.ownerButtonId === "string"
      )
    : undefined;
  if (isObject(popoutUnit)) {
    const ownerPlacement = placements.find(
      (placement) =>
        placement.id === popoutUnit.ownerPlacementId &&
        placement.buttonId === popoutUnit.ownerButtonId
    );
    if (ownerPlacement) return ownerPlacement.id;
  }
  const surface = document.surfaces?.[surfaceId];
  if (!isObject(surface) || surface.kind !== "fan" || !isObject(document.fanSetups)) return null;
  const setup = Object.values(document.fanSetups).find(
    (candidate) => isObject(candidate) && candidate.fanSurfaceId === surfaceId
  );
  if (!isObject(setup) || typeof setup.panelOwnerButtonId !== "string") return null;
  return placements.find((placement) => placement.buttonId === setup.panelOwnerButtonId)?.id ?? null;
}

const BUTTON_APPEARANCE_TRIGGERS = new Set([
  "rest",
  "hover",
  "play",
  "pressed",
  "held",
  "release",
  "selected",
  "disabled",
  "error"
]);
const BUTTON_APPEARANCE_LABEL_TRIGGERS = new Set([
  "hover",
  "play",
  "pressed",
  "held",
  "release",
  "selected",
  "disabled",
  "error"
]);
const BUTTON_SKIN_VISUAL_STATES = new Set([
  "base",
  "hover",
  "play",
  "pressed",
  "held",
  "release",
  "disabled",
  "error"
]);

function isUsableDesktopBounds(value: unknown): boolean {
  return isObject(value) &&
    isFiniteNumber(value.left) &&
    isFiniteNumber(value.top) &&
    isFiniteNumber(value.width) &&
    isFiniteNumber(value.height) &&
    value.width > 0 &&
    value.height > 0;
}

function isUsableButtonRect(value: unknown): value is ButtonRect {
  return isObject(value) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isFiniteNumber(value.width) &&
    isFiniteNumber(value.height) &&
    value.width > 0 &&
    value.height > 0;
}

function addIssue(
  issues: ButtonStateValidationIssue[],
  path: string,
  message: string,
  severity: ButtonStateValidationIssue["severity"] = "error"
): void {
  issues.push({ path, message, severity });
}

function validateIdentity(
  value: unknown,
  path: string,
  issues: ButtonStateValidationIssue[]
): value is ButtonSourceIdentity {
  if (!isObject(value)) {
    addIssue(issues, path, "Source identity must be an object.");
    return false;
  }
  const fields = [
    "displayProgramName",
    "displayPanelName",
    "displayFileName",
    "normalizedProgramName",
    "normalizedPanelName",
    "normalizedFileName"
  ] as const;
  if (fields.some((field) => typeof value[field] !== "string")) {
    addIssue(issues, path, "Source identity fields must be strings.");
    return false;
  }
  const expected = createButtonSourceIdentity(
    value.displayProgramName as string,
    value.displayPanelName as string,
    value.displayFileName as string
  );
  if (
    value.normalizedProgramName !== expected.normalizedProgramName ||
    value.normalizedPanelName !== expected.normalizedPanelName ||
    value.normalizedFileName !== expected.normalizedFileName
  ) {
    addIssue(issues, path, "Stored normalized source identity does not match its display identity.");
  }
  return true;
}

function validateExecutionTarget(
  value: unknown,
  path: string,
  issues: ButtonStateValidationIssue[]
): value is ButtonExecutionTarget {
  if (!isObject(value) || typeof value.kind !== "string") {
    addIssue(issues, path, "Execution target must have a kind.");
    return false;
  }
  if (value.kind === "panel-script") {
    const valid = [value.programName, value.panelName, value.fileName].every(
      (part) => typeof part === "string" && part.trim().length > 0
    );
    if (!valid) addIssue(issues, path, "Panel-script targets require program, panel, and file names.");
    return valid;
  }
  if (value.kind === "tool-set-action") {
    const valid = [value.programName, value.panelName, value.ownerFileName, value.command].every(
      (part) => typeof part === "string" && part.trim().length > 0
    );
    if (!valid) addIssue(issues, path, "Tool-set targets require program, panel, owner file, and command.");
    return valid;
  }
  if (value.kind === "core-action") {
    const valid = typeof value.actionId === "string" && value.actionId.trim().length > 0;
    if (!valid) addIssue(issues, path, "Core-action targets require an explicit stored actionId.");
    return valid;
  }
  addIssue(issues, path, `Unknown execution target kind '${String(value.kind)}'.`);
  return false;
}

function validateButtonActivationBehavior(
  value: unknown,
  path: string,
  issues: ButtonStateValidationIssue[]
): value is ButtonActivationBehavior {
  if (!isObject(value)) {
    addIssue(issues, path, "Button activation behavior must be an object or null.");
    return false;
  }
  if (!BUTTON_ACTIVATION_MODES.has(String(value.mode))) {
    addIssue(issues, `${path}.mode`, "Button activation mode is invalid.");
  }
  if (!Array.isArray(value.states)) {
    addIssue(issues, `${path}.states`, "Button activation states must be an array.");
    return false;
  }
  if (value.states.length === 0) {
    addIssue(issues, `${path}.states`, "Button activation behavior requires at least one state.");
  }
  if ((value.mode === "toggle" || value.mode === "cycle") && value.states.length < 2) {
    addIssue(issues, `${path}.states`, `${String(value.mode)} behavior requires at least two states.`);
  }

  const stateIds: string[] = [];
  value.states.forEach((state, index) => {
    const statePath = `${path}.states.${index}`;
    if (!isObject(state)) {
      addIssue(issues, statePath, "Button activation state must be an object.");
      return;
    }
    if (typeof state.id !== "string" || state.id.trim().length === 0) {
      addIssue(issues, `${statePath}.id`, "Button activation state requires a stable nonempty ID.");
    } else {
      stateIds.push(state.id);
    }
    if (typeof state.label !== "string") {
      addIssue(issues, `${statePath}.label`, "Button activation state label must be a string.");
    }
    if (!isObject(state.labelOverrides)) {
      addIssue(issues, `${statePath}.labelOverrides`, "Button state label overrides must be an object.");
      return;
    }
    for (const [trigger, label] of Object.entries(state.labelOverrides)) {
      if (!BUTTON_APPEARANCE_LABEL_TRIGGERS.has(trigger)) {
        addIssue(issues, `${statePath}.labelOverrides.${trigger}`, "Button state label trigger is invalid.");
      }
      if (typeof label !== "string") {
        addIssue(issues, `${statePath}.labelOverrides.${trigger}`, "Button state label override must be a string.");
      }
    }
  });
  if (hasDuplicateStrings(stateIds)) {
    addIssue(issues, `${path}.states`, "Button activation state IDs must be unique.");
  }
  return true;
}

export function validateButtonVisualStateMap(
  value: unknown,
  button: unknown,
  activationCycle: unknown,
  path: string,
  issues: ButtonStateValidationIssue[]
): void {
  if (!isObject(value)) {
    addIssue(issues, path, "Button visual-state map must be an object or null.");
    return;
  }
  const behavior = isObject(button) ? button.activationBehavior : null;
  const placementCycleStates = isObject(activationCycle) && Array.isArray(activationCycle.states)
    ? activationCycle.states
    : null;
  const usesPlacementCycle = placementCycleStates !== null && placementCycleStates.length >= 2;
  const knownStateIds = new Set(
    usesPlacementCycle
      ? placementCycleStates
        .filter(isObject)
        .map((state) => state.id)
        .filter((id): id is string => typeof id === "string")
      : isObject(behavior) && Array.isArray(behavior.states)
      ? behavior.states
        .filter(isObject)
        .map((state) => state.id)
        .filter((id): id is string => typeof id === "string")
      : []
  );
  if (!usesPlacementCycle && !isObject(behavior)) {
    addIssue(issues, path, "A visual-state map requires a placement activation cycle or Button activation behavior.");
  }
  for (const [stateId, stateMap] of Object.entries(value)) {
    const statePath = `${path}.${stateId}`;
    if (!knownStateIds.has(stateId)) {
      addIssue(
        issues,
        statePath,
        usesPlacementCycle
          ? "Visual-state map references an unknown placement activation-cycle state."
          : "Visual-state map references an unknown Button activation state."
      );
    }
    if (!isObject(stateMap)) {
      addIssue(issues, statePath, "Visual-state assignments must be an object.");
      continue;
    }
    for (const [trigger, visualState] of Object.entries(stateMap)) {
      if (!BUTTON_APPEARANCE_TRIGGERS.has(trigger)) {
        addIssue(issues, `${statePath}.${trigger}`, "Button appearance trigger is invalid.");
      }
      if (!BUTTON_SKIN_VISUAL_STATES.has(String(visualState))) {
        addIssue(issues, `${statePath}.${trigger}`, "Button skin visual state is invalid.");
      }
    }
  }
}

export function validateButtonPlacementActivationCycle(
  value: unknown,
  path: string,
  issues: ButtonStateValidationIssue[]
): value is ButtonPlacementActivationCycle {
  if (!isObject(value)) {
    addIssue(issues, path, "Placement activation cycle must be an object or null.");
    return false;
  }
  if (!Array.isArray(value.states)) {
    addIssue(issues, `${path}.states`, "Placement activation-cycle states must be an array.");
    return false;
  }
  if (value.states.length < 2) {
    addIssue(issues, `${path}.states`, "Placement activation cycle requires at least two states.");
  }
  if (value.states.length > BUTTON_PLACEMENT_CYCLE_MAX_STATES) {
    addIssue(
      issues,
      `${path}.states`,
      `Placement activation cycle cannot exceed ${BUTTON_PLACEMENT_CYCLE_MAX_STATES} states.`
    );
  }

  const stateIds: string[] = [];
  value.states.forEach((state, index) => {
    const statePath = `${path}.states.${index}`;
    if (!isObject(state)) {
      addIssue(issues, statePath, "Placement activation-cycle state must be an object.");
      return;
    }
    if (typeof state.id !== "string" || state.id.trim().length === 0) {
      addIssue(issues, `${statePath}.id`, "Placement activation-cycle state requires a stable nonempty ID.");
    } else {
      stateIds.push(state.id);
    }
    if (typeof state.label !== "string") {
      addIssue(issues, `${statePath}.label`, "Placement activation-cycle state label must be a string.");
    }
    if (
      typeof state.advanceTrigger !== "string" ||
      !BUTTON_ACTIVATION_ADVANCE_TRIGGERS.has(state.advanceTrigger)
    ) {
      addIssue(
        issues,
        `${statePath}.advanceTrigger`,
        "Placement activation-cycle trigger must be press, hover, or release."
      );
    }
    if (
      typeof state.visualState !== "string" ||
      !BUTTON_SKIN_VISUAL_STATES.has(state.visualState)
    ) {
      addIssue(issues, `${statePath}.visualState`, "Placement activation-cycle visual state is invalid.");
    }
    if (state.resultMatches !== undefined) {
      if (!Array.isArray(state.resultMatches)) {
        addIssue(
          issues,
          `${statePath}.resultMatches`,
          "Placement activation-cycle result matches must be an array of JSON objects."
        );
      } else {
        state.resultMatches.forEach((match, matchIndex) => {
          if (!isObject(match)) {
            addIssue(
              issues,
              `${statePath}.resultMatches.${matchIndex}`,
              "Placement activation-cycle result match must be a JSON object."
            );
          }
        });
      }
    }
  });
  if (hasDuplicateStrings(stateIds)) {
    addIssue(issues, `${path}.states`, "Placement activation-cycle state IDs must be unique.");
  }
  return true;
}

function validateButtonRecord(
  value: unknown,
  key: string,
  issues: ButtonStateValidationIssue[]
): value is ButtonRecord {
  const path = `buttons.${key}`;
  if (!isObject(value)) {
    addIssue(issues, path, "Button record must be an object.");
    return false;
  }
  const roles = ["single-script", "tool-set-owner", "tool-set-child", "panel-owner"];
  if (value.id !== key) addIssue(issues, `${path}.id`, "Button ID must match its map key.");
  if (!roles.includes(String(value.role))) addIssue(issues, `${path}.role`, "Button role is invalid.");
  if (typeof value.label !== "string" || typeof value.tooltip !== "string") {
    addIssue(issues, path, "Button label and tooltip must be strings.");
  }
  if (typeof value.defaultSkinId !== "string" || typeof value.disabled !== "boolean") {
    addIssue(issues, path, "Button skin and disabled state are invalid.");
  }
  if (!Object.hasOwn(value, "activationAnimation") || value.activationAnimation === undefined) {
    addIssue(issues, `${path}.activationAnimation`, "Button activation animation must be present and may be null.");
  } else if (value.activationAnimation !== null) {
    const animationPath = `${path}.activationAnimation`;
    if (!isObject(value.activationAnimation)) {
      addIssue(issues, animationPath, "Button activation animation must be an object or null.");
    } else {
      if (!isButtonActivationAnimationPresetId(value.activationAnimation.presetId)) {
        addIssue(issues, `${animationPath}.presetId`, "Button activation animation preset is invalid.");
      }
      if (value.activationAnimation.opacity !== undefined && !isButtonAnimationOpacity(value.activationAnimation.opacity)) {
        addIssue(issues, `${animationPath}.opacity`, "Button animation opacity must be from 0 to 1.");
      }
      if (value.activationAnimation.frequency !== undefined && !isButtonAnimationFrequency(value.activationAnimation.frequency)) {
        addIssue(issues, `${animationPath}.frequency`, "Button animation frequency must use whole press counts from 1 to 10000 and an ordered range.");
      }
      if (value.activationAnimation.fadeCurve !== undefined && !isButtonAnimationFadeCurve(value.activationAnimation.fadeCurve)) {
        addIssue(issues, `${animationPath}.fadeCurve`, "Button animation fade curve must contain 2-16 ordered unit-range points spanning time 0 to 1.");
      }
      if (!isUsableDesktopBounds(value.activationAnimation.desktopBounds)) {
        addIssue(
          issues,
          `${animationPath}.desktopBounds`,
          "Button activation animation requires finite positive physical desktop bounds."
        );
      }
    }
  }
  if (!Object.hasOwn(value, "activationBehavior") || value.activationBehavior === undefined) {
    addIssue(issues, `${path}.activationBehavior`, "Button activation behavior must be present and may be null.");
  } else if (value.activationBehavior !== null) {
    validateButtonActivationBehavior(value.activationBehavior, `${path}.activationBehavior`, issues);
  }
  if (!BUTTON_TEXT_FIT_MODES.has(String(value.defaultTextFitMode))) {
    addIssue(issues, `${path}.defaultTextFitMode`, "Default text-fit mode is invalid.");
  }
  if (!isObject(value.metadata)) addIssue(issues, `${path}.metadata`, "Button metadata must be an object.");
  if (value.sourceIdentity !== null) validateIdentity(value.sourceIdentity, `${path}.sourceIdentity`, issues);
  if (value.executionTarget !== null) validateExecutionTarget(value.executionTarget, `${path}.executionTarget`, issues);
  if (value.role === "tool-set-child") {
    if (typeof value.toolSetParentId !== "string" || !value.toolSetParentId) {
      addIssue(issues, `${path}.toolSetParentId`, "Tool-set child Buttons require a parent ID.");
    }
    if (value.executionTarget === null) addIssue(issues, `${path}.executionTarget`, "Tool-set child Buttons require a target.");
  } else if (value.toolSetParentId !== null) {
    addIssue(issues, `${path}.toolSetParentId`, "Only tool-set child Buttons may have a parent ID.");
  }
  if ((value.role === "tool-set-owner" || value.role === "panel-owner") && value.executionTarget !== null) {
    addIssue(issues, `${path}.executionTarget`, "Owner Buttons must not execute directly.");
  }
  if (value.role !== "tool-set-child" && value.toolSetBehavior !== null) {
    addIssue(issues, `${path}.toolSetBehavior`, "Only tool-set child Buttons may have child behavior.");
  }
  return true;
}

function validateToolField(field: unknown, path: string, issues: ButtonStateValidationIssue[]): field is ButtonToolField {
  if (!isObject(field)) {
    addIssue(issues, path, "Tool field must be an object.");
    return false;
  }
  const kinds = ["text", "number", "range", "select", "toggle", "path", "color", "display"];
  if (!kinds.includes(String(field.kind))) addIssue(issues, `${path}.kind`, "Tool field kind is invalid.");
  if (typeof field.id !== "string" || !field.id || typeof field.payloadKey !== "string") {
    addIssue(issues, path, "Tool fields require stable IDs and payload keys.");
  }
  if (![field.x, field.y, field.width, field.height].every(isFiniteNumber) || Number(field.width) <= 0 || Number(field.height) <= 0) {
    addIssue(issues, path, "Tool field geometry must be finite and positive.");
  }
  if (field.serviceTarget !== undefined) validateExecutionTarget(field.serviceTarget, `${path}.serviceTarget`, issues);
  if (field.hidden !== undefined && typeof field.hidden !== "boolean") addIssue(issues, `${path}.hidden`, "hidden must be boolean.");
  if (field.kind === "toggle" && typeof field.defaultValue !== "boolean") addIssue(issues, `${path}.defaultValue`, "Toggle defaults must be boolean.");
  if (field.kind === "number" && !isFiniteNumber(field.defaultValue)) addIssue(issues, `${path}.defaultValue`, "Number defaults must be finite.");
  if (field.serviceTrigger !== undefined && !["change", "activate", "input"].includes(String(field.serviceTrigger))) {
    addIssue(issues, `${path}.serviceTrigger`, "serviceTrigger must be 'change', 'activate', or 'input'.");
  }
  if (field.serviceTrigger === "input" && field.kind !== "range") {
    addIssue(issues, `${path}.serviceTrigger`, "Only range fields may commit on input.");
  }
  if (field.kind === "range") {
    if (!isFiniteNumber(field.minimum) || !isFiniteNumber(field.maximum) || Number(field.minimum) >= Number(field.maximum)) {
      addIssue(issues, path, "Range fields require finite minimum < maximum.");
    } else if (!isFiniteNumber(field.defaultValue) || Number(field.defaultValue) < Number(field.minimum) || Number(field.defaultValue) > Number(field.maximum)) {
      addIssue(issues, `${path}.defaultValue`, "Range defaults must be finite and within minimum..maximum.");
    }
    if (field.step !== undefined && (!isFiniteNumber(field.step) || Number(field.step) <= 0)) {
      addIssue(issues, `${path}.step`, "Range step must be positive.");
    }
    if (field.linkToggleField !== undefined && (typeof field.linkToggleField !== "string" || !field.linkToggleField.trim())) {
      addIssue(issues, `${path}.linkToggleField`, "linkToggleField must name a toggle field.");
    }
    if (field.format !== undefined && typeof field.format !== "string") {
      addIssue(issues, `${path}.format`, "format must be a string.");
    }
  }
  if (["text", "path", "color"].includes(String(field.kind)) && typeof field.defaultValue !== "string") addIssue(issues, `${path}.defaultValue`, `${String(field.kind)} defaults must be strings.`);
  if (field.kind === "select") {
    const options = Array.isArray(field.options) ? field.options : [];
    if (options.length === 0) {
      addIssue(issues, `${path}.options`, "Select fields require at least one stable option.");
    }
    const optionIds = new Set<string>();
    const optionValues: unknown[] = [];
    options.forEach((option, index) => {
      const optionPath = `${path}.options.${index}`;
      if (!isObject(option)) {
        addIssue(issues, optionPath, "Select options must be objects.");
        return;
      }
      const normalizedId = typeof option.id === "string" ? option.id.trim().toLocaleLowerCase("en-US") : "";
      if (!normalizedId) {
        addIssue(issues, `${optionPath}.id`, "Select option IDs must be nonempty strings.");
      } else if (optionIds.has(normalizedId)) {
        addIssue(issues, `${optionPath}.id`, "Select option IDs must be unique.");
      } else {
        optionIds.add(normalizedId);
      }
      if (typeof option.label !== "string" || !option.label.trim()) {
        addIssue(issues, `${optionPath}.label`, "Select option labels must be nonempty strings.");
      }
      const primitiveValue = (
        option.value === null ||
        typeof option.value === "string" ||
        typeof option.value === "boolean" ||
        (typeof option.value === "number" && Number.isFinite(option.value))
      );
      if (!primitiveValue) {
        addIssue(issues, `${optionPath}.value`, "Select option values must be JSON primitives.");
      } else if (optionValues.some((value) => Object.is(value, option.value))) {
        addIssue(issues, `${optionPath}.value`, "Select option values must be unique.");
      } else {
        optionValues.push(option.value);
      }
    });
    if (options.filter((option) => isObject(option) && Object.is(option.value, field.defaultValue)).length !== 1) {
      addIssue(issues, `${path}.defaultValue`, "Select defaults must match one stable option value.");
    }
  }
  return true;
}

function collectPayloadFieldReferences(value: unknown, references: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectPayloadFieldReferences(item, references));
    return;
  }
  if (!isObject(value)) return;
  if (Object.keys(value).length === 1 && typeof value.$field === "string") {
    references.add(value.$field);
    return;
  }
  Object.values(value).forEach((item) => collectPayloadFieldReferences(item, references));
}

function validateTopLevel(value: unknown, issues: ButtonStateValidationIssue[]): value is ButtonStateDocument {
  if (!isObject(value)) {
    addIssue(issues, "$", "Button state must be a JSON object.", "fatal");
    return false;
  }
  if (value.schemaVersion !== BUTTON_STATE_SCHEMA_VERSION) {
    addIssue(issues, "schemaVersion", `Unsupported Button schema version '${String(value.schemaVersion)}'.`, "fatal");
  }
  if (!Number.isInteger(value.revision) || Number(value.revision) < 0) {
    addIssue(issues, "revision", "Revision must be a nonnegative integer.", "fatal");
  }
  for (const key of ["buttons", "placements", "surfaces", "skins", "popoutUnits", "fanSetups", "settings"]) {
    if (!isObject(value[key])) addIssue(issues, key, `${key} must be an object.`, "fatal");
  }
  if (value.themeOverrides !== undefined && !isObject(value.themeOverrides)) {
    addIssue(issues, "themeOverrides", "Theme overrides must be an object.", "fatal");
  }
  if (value.programPopoutThemes !== undefined && !isObject(value.programPopoutThemes)) {
    addIssue(issues, "programPopoutThemes", "Program popout themes must be an object.", "fatal");
  }
  for (const key of ["programPopoutColorOverrides", "programPopoutColorOverrideRevisions", "programPopoutThemeLocks"]) {
    if (value[key] !== undefined && !isObject(value[key])) addIssue(issues, key, `${key} must be an object.`, "fatal");
  }
  return !issues.some((issue) => issue.severity === "fatal");
}

/**
 * Backfills defaults introduced while schema version 1 documents were already
 * in use. Missing fields are normalized, while malformed explicit
 * values remain untouched so strict validation still reports them.
 */
export function normalizeLoadedButtonStateDocument(value: unknown): unknown {
  if (!isObject(value) || !isObject(value.placements)) return value;
  let changed = false;
  const skins = isObject(value.skins) ? { ...value.skins } : value.skins;
  if (isObject(skins)) {
    for (const [id, candidate] of Object.entries(skins)) {
      if (!isObject(candidate)) continue;
      // Every gray skin's label dips with the face, like the Align axis buttons.
      let skin = upgradeDefaultGrayLabelMotion(candidate) ?? candidate;
      if (skin.structure === LEGACY_DEFAULT_BUTTON_SKIN_STRUCTURE && typeof skin.base === "string" &&
          skin.base.includes("--flowcell-button-shade-surface-face-light:var(--flowcell-button-color-surface,#E6E6E6);")) {
        skin = { ...skin, structure: DEFAULT_BUTTON_SKIN.structure, compileCache: null };
      }
      if (skin === candidate) continue;
      skins[id] = skin;
      changed = true;
    }
  }
  const themeOverrides = isObject(value.themeOverrides)
    ? { ...value.themeOverrides }
    : {};
  if (!Object.hasOwn(value, "themeOverrides")) changed = true;
  const settings: Record<string, unknown> | unknown = isObject(value.settings)
    ? { ...value.settings }
    : value.settings;
  if (isObject(settings) && !Object.hasOwn(settings, "buttonSpacingMm")) {
    settings.buttonSpacingMm = 0;
    changed = true;
  }
  const buttons: Record<string, unknown> = isObject(value.buttons)
    ? { ...value.buttons }
    : {};
  for (const [id, candidate] of Object.entries(buttons)) {
    if (!isObject(candidate)) continue;
    const button: Record<string, unknown> = { ...candidate };
    if (!Object.hasOwn(button, "activationAnimation")) {
      button.activationAnimation = null;
      changed = true;
    }
    if (!Object.hasOwn(button, "activationBehavior")) {
      button.activationBehavior = null;
      changed = true;
    }
    buttons[id] = button;
  }
  const placements: Record<string, unknown> = { ...value.placements };
  for (const [id, candidate] of Object.entries(placements)) {
    if (!isObject(candidate)) continue;
    const placement: Record<string, unknown> = { ...candidate };
    if (!Object.hasOwn(placement, "matchHitboxToSkin")) {
      placement.matchHitboxToSkin = true;
      changed = true;
    }
    if (!Object.hasOwn(placement, "allowStretching")) {
      placement.allowStretching = false;
      changed = true;
    }
    if (!Object.hasOwn(placement, "highlightOnHover")) {
      placement.highlightOnHover = false;
      changed = true;
    }
    if (!Object.hasOwn(placement, "textSizeOverride")) {
      placement.textSizeOverride = null;
      changed = true;
    }
    if (!Object.hasOwn(placement, "textAlignment")) {
      placement.textAlignment = "skin";
      changed = true;
    }
    if (!Object.hasOwn(placement, "textOffsetX")) {
      placement.textOffsetX = 0;
      changed = true;
    }
    if (!Object.hasOwn(placement, "textOffsetY")) {
      placement.textOffsetY = 0;
      changed = true;
    }
    if (!Object.hasOwn(placement, "visualStateMap")) {
      placement.visualStateMap = null;
      changed = true;
    }
    if (!Object.hasOwn(placement, "activationCycle")) {
      placement.activationCycle = null;
      changed = true;
    }
    placements[id] = placement;
  }
  const surfaces: Record<string, unknown> = isObject(value.surfaces)
    ? { ...value.surfaces }
    : {};
  for (const [id, candidate] of Object.entries(surfaces)) {
    if (!isObject(candidate)) continue;
    const surface: Record<string, unknown> = { ...candidate };
    if (!Object.hasOwn(surface, "uniformButtonSize")) {
      surface.uniformButtonSize = null;
      changed = true;
    }
    surfaces[id] = surface;
  }
  const popoutUnits = isObject(value.popoutUnits) ? { ...value.popoutUnits } : value.popoutUnits;
  if (isObject(popoutUnits)) {
    for (const [id, candidate] of Object.entries(popoutUnits)) {
      if (!isObject(candidate)) continue;
      const unit = { ...candidate };
      if (!Object.hasOwn(unit, "windowFitMode")) {
        unit.windowFitMode = "surface";
        changed = true;
      }
      if (!Object.hasOwn(unit, "desktopBoundsFitMode")) {
        unit.desktopBoundsFitMode = "surface";
        changed = true;
      }
      if (!Object.hasOwn(unit, "desktopBoundsEnvelope") && isUsableButtonRect(unit.canonicalBounds)) {
        unit.desktopBoundsEnvelope = { ...unit.canonicalBounds };
        changed = true;
      }
      if (!Object.hasOwn(unit, "interactionMode")) {
        unit.interactionMode = "pop";
        changed = true;
      }
      if (!Object.hasOwn(unit, "ownerPlacementId")) {
        unit.ownerPlacementId = null;
        changed = true;
      }
      if (unit.kind === "regular" && !Object.hasOwn(unit, "ownerButtonId")) {
        unit.ownerButtonId = null;
        changed = true;
      }
      popoutUnits[id] = unit;
    }
  }
  const fanSetups = isObject(value.fanSetups) ? { ...value.fanSetups } : value.fanSetups;
  if (isObject(fanSetups)) {
    for (const [id, candidate] of Object.entries(fanSetups)) {
      if (!isObject(candidate)) continue;
      const setup = { ...candidate };
      if (!Object.hasOwn(setup, "windowFitMode")) {
        setup.windowFitMode = "surface";
        changed = true;
      }
      if (!Object.hasOwn(setup, "collapsedBoundsFitMode")) {
        setup.collapsedBoundsFitMode = "surface";
        changed = true;
      }
      if (isObject(setup.animation) && !Object.hasOwn(setup.animation, "spinEnabled")) {
        setup.animation = { ...setup.animation, spinEnabled: false };
        changed = true;
      }
      fanSetups[id] = setup;
    }
  }
  if (isObject(skins)) {
    const repairOwnerSkin = (ownerId: unknown, surfaceId: unknown, memberIds: unknown) => {
      if (typeof ownerId !== "string" || typeof surfaceId !== "string") return;
      const owner = placements[ownerId];
      if (!isObject(owner) || owner.surfaceId !== surfaceId) return;
      const button = typeof owner.buttonId === "string" ? buttons[owner.buttonId] : null;
      const skinId = owner.skinOverrideId ?? (isObject(button) ? button.defaultSkinId : null);
      if (typeof skinId !== "string" || !isBundledMainPageKeySkin(skins[skinId])) return;
      // The old owner clone carried Main's exact default. Preserve its anchor,
      // size and authored behavior while borrowing the Pop-out's skin only.
      const contentSkinId = (Array.isArray(memberIds) ? memberIds : []).map((id) => {
        const member = typeof id === "string" && id !== ownerId ? placements[id] : null;
        if (!isObject(member) || member.surfaceId !== surfaceId) return null;
        const memberButton = typeof member.buttonId === "string" ? buttons[member.buttonId] : null;
        const candidateId = member.skinOverrideId ?? (isObject(memberButton) ? memberButton.defaultSkinId : null);
        return typeof candidateId === "string" && isObject(skins[candidateId]) &&
          !isBundledMainPageKeySkin(skins[candidateId]) ? candidateId : null;
      }).find((id): id is string => Boolean(id));
      if (!contentSkinId && !isObject(skins[DEFAULT_BUTTON_SKIN.id])) {
        skins[DEFAULT_BUTTON_SKIN.id] = structuredClone(DEFAULT_BUTTON_SKIN);
      }
      placements[ownerId] = { ...owner, skinOverrideId: contentSkinId ?? DEFAULT_BUTTON_SKIN.id };
      changed = true;
    };
    for (const candidate of Object.values(isObject(popoutUnits) ? popoutUnits : {})) {
      if (!isObject(candidate) || (candidate.kind !== "regular" && candidate.kind !== "tool-set")) continue;
      const surface = typeof candidate.surfaceId === "string" ? surfaces[candidate.surfaceId] : null;
      if (!isObject(surface) || !["regular-popout", "tool-set-popout"].includes(String(surface.kind))) continue;
      repairOwnerSkin(candidate.ownerPlacementId, candidate.surfaceId,
        candidate.kind === "regular" ? candidate.memberPlacementIds : candidate.childPlacementIds);
    }
    for (const candidate of Object.values(isObject(fanSetups) ? fanSetups : {})) {
      if (!isObject(candidate)) continue;
      const surface = typeof candidate.fanSurfaceId === "string" ? surfaces[candidate.fanSurfaceId] : null;
      if (!isObject(surface) || surface.kind !== "fan" || !Array.isArray(surface.placementIds)) continue;
      const ownerId = surface.placementIds.find((id) => typeof id === "string" &&
        isObject(placements[id]) && placements[id].buttonId === candidate.panelOwnerButtonId);
      repairOwnerSkin(ownerId, candidate.fanSurfaceId, candidate.fanMemberPlacementIds);
    }
  }
  return changed
    ? { ...value, buttons, placements, surfaces, skins, popoutUnits, fanSetups, themeOverrides, settings }
    : value;
}

export function validateButtonStateDocument(value: unknown): ButtonStateValidationResult {
  const issues: ButtonStateValidationIssue[] = [];
  if (!validateTopLevel(value, issues)) {
    return { valid: false, structurallyValid: false, issues };
  }
  const document = value as unknown as ButtonStateDocument;

  const settings = document.settings;
  for (const [key, minimum] of [
    ["gridSize", 1],
    ["snapTolerance", 0],
    ["buttonSpacingMm", 0],
    ["defaultGap", 0],
    ["defaultSurfacePadding", 0],
    ["defaultMinimumFontSize", 1]
  ] as const) {
    if (!isFiniteNumber(settings[key]) || settings[key] < minimum) {
      addIssue(issues, `settings.${key}`, `${key} is outside its valid range.`);
    }
  }
  if (typeof settings.defaultSkinId !== "string" || typeof settings.allowSurfaceAutoExpansion !== "boolean") {
    addIssue(issues, "settings", "Default skin and surface-expansion settings are invalid.");
  }

  for (const [key, button] of Object.entries(document.buttons)) validateButtonRecord(button, key, issues);
  for (const [key, skin] of Object.entries(document.skins)) {
    const path = `skins.${key}`;
    if (!isObject(skin) || skin.id !== key || typeof skin.name !== "string") {
      addIssue(issues, path, "Skin ID/name is invalid.");
      continue;
    }
    const sectionsAreStrings = BUTTON_SKIN_SECTION_ORDER.every((section) => typeof skin[section] === "string");
    if (!sectionsAreStrings) {
      addIssue(issues, path, "Every skin source section must be a string.");
    }
    if (!isObject(skin.metadata)) addIssue(issues, `${path}.metadata`, "Skin metadata must be an object.");
    if (skin.compileCache !== null) {
      if (
        !isObject(skin.compileCache) ||
        skin.compileCache.compilerVersion !== BUTTON_SKIN_COMPILER_VERSION ||
        typeof skin.compileCache.sourceFingerprint !== "string"
      ) {
        addIssue(issues, `${path}.compileCache`, "Skin compile cache is invalid.");
      }
    }
    if (!sectionsAreStrings) continue;
    const validation = validateButtonSkin(skin as unknown as Parameters<typeof validateButtonSkin>[0]);
    validation.diagnostics.forEach((diagnostic) => addIssue(issues, `${path}.${diagnostic.section}`, diagnostic.message));
  }
  if (!document.skins[settings.defaultSkinId]) addIssue(issues, "settings.defaultSkinId", "Default skin does not exist.");

  for (const [key, surface] of Object.entries(document.surfaces)) {
    const path = `surfaces.${key}`;
    if (!isObject(surface)) {
      addIssue(issues, path, "Surface must be an object.");
      continue;
    }
    if (surface.id !== key || !isFiniteNumber(surface.width) || !isFiniteNumber(surface.height) || surface.width <= 0 || surface.height <= 0) {
      addIssue(issues, path, "Surface ID and dimensions are invalid.");
    }
    if (typeof surface.name !== "string" || !surface.name.trim()) addIssue(issues, `${path}.name`, "Surface name must be a nonempty string.");
    if (!BUTTON_SURFACE_KINDS.has(String(surface.kind))) addIssue(issues, `${path}.kind`, "Surface kind is invalid.");
    if (!Array.isArray(surface.placementIds) || !surface.placementIds.every((id) => typeof id === "string")) {
      addIssue(issues, `${path}.placementIds`, "Surface placement IDs must be an array of strings.");
    }
    if (!isFiniteNumber(surface.visualOverflowAllowance) || surface.visualOverflowAllowance < 0) {
      addIssue(issues, `${path}.visualOverflowAllowance`, "Surface visual-overflow allowance must be finite and nonnegative.");
    }
    const uniformButtonSize = surface.uniformButtonSize;
    if (
      uniformButtonSize !== undefined &&
      uniformButtonSize !== null &&
      (
        !isObject(uniformButtonSize) ||
        !isFiniteNumber(uniformButtonSize.width) ||
        !isFiniteNumber(uniformButtonSize.height) ||
        uniformButtonSize.width <= 0 ||
        uniformButtonSize.height <= 0 ||
        uniformButtonSize.width > surface.width ||
        uniformButtonSize.height > surface.height
      )
    ) {
      addIssue(issues, `${path}.uniformButtonSize`, "Uniform Button size must be null or contain positive finite dimensions that fit the surface.");
    }
  }
  for (const [key, placement] of Object.entries(document.placements)) {
    const path = `placements.${key}`;
    if (!isObject(placement)) {
      addIssue(issues, path, "Placement must be an object.");
      continue;
    }
    if (placement.id !== key) addIssue(issues, `${path}.id`, "Placement ID must match its map key.");
    if (![placement.x, placement.y, placement.width, placement.height, placement.zIndex].every(isFiniteNumber) || placement.width <= 0 || placement.height <= 0) {
      addIssue(issues, path, "Placement geometry must be finite and positive.");
    }
    if (!document.buttons[placement.buttonId]) addIssue(issues, `${path}.buttonId`, "Placement references a missing Button.");
    if (document.buttons[placement.buttonId]?.metadata?.themeContributionOnly === true) {
      addIssue(issues, `${path}.buttonId`, "Theme contributions are edited through Theme and cannot have ordinary Button placements.");
    }
    if (placement.presentationOverride !== undefined) {
      if (!isObject(placement.presentationOverride) || Object.keys(placement.presentationOverride).some((key) =>
        !(BUTTON_PRESENTATION_OVERRIDE_KEYS as readonly string[]).includes(key))) {
        addIssue(issues, `${path}.presentationOverride`, "A placement may override presentation only, never execution or ownership.");
      } else if (document.buttons[placement.buttonId]) {
        validateButtonRecord(resolveButtonPlacementPresentation(document.buttons[placement.buttonId], placement), placement.buttonId, issues);
      }
    }
    const surface = document.surfaces[placement.surfaceId];
    if (!isObject(surface)) addIssue(issues, `${path}.surfaceId`, "Placement references a missing surface.");
    else if (Array.isArray(surface.placementIds) && !surface.placementIds.includes(key)) {
      addIssue(issues, path, "Placement is missing from its surface's placement list.");
    }
    const skinId = placement.skinOverrideId ?? document.buttons[placement.buttonId]?.defaultSkinId;
    if (skinId && !document.skins[skinId]) addIssue(issues, `${path}.skinOverrideId`, "Placement references a missing skin.");
    if (placement.skinOverrideId !== null && typeof placement.skinOverrideId !== "string") {
      addIssue(issues, `${path}.skinOverrideId`, "Skin override must be a skin ID or null.");
    }
    if (!Object.hasOwn(placement, "visualStateMap") || placement.visualStateMap === undefined) {
      addIssue(issues, `${path}.visualStateMap`, "Placement visual-state map must be present and may be null.");
    } else if (placement.visualStateMap !== null) {
      validateButtonVisualStateMap(
        placement.visualStateMap,
        document.buttons[placement.buttonId] ? resolveButtonPlacementPresentation(document.buttons[placement.buttonId], placement) : undefined,
        placement.activationCycle,
        `${path}.visualStateMap`,
        issues
      );
    }
    if (!Object.hasOwn(placement, "activationCycle") || placement.activationCycle === undefined) {
      addIssue(issues, `${path}.activationCycle`, "Placement activation cycle must be present and may be null.");
    } else if (placement.activationCycle !== null) {
      validateButtonPlacementActivationCycle(
        placement.activationCycle,
        `${path}.activationCycle`,
        issues
      );
    }
    if (!BUTTON_TEXT_FIT_MODES.has(String(placement.textFitMode))) {
      addIssue(issues, `${path}.textFitMode`, "Placement text-fit mode is invalid.");
    }
    if (!BUTTON_TEXT_ALIGNMENTS.has(String(placement.textAlignment))) {
      addIssue(issues, `${path}.textAlignment`, "Placement text alignment is invalid.");
    }
    if (!isFiniteNumber(placement.textOffsetX)) {
      addIssue(issues, `${path}.textOffsetX`, "Horizontal text offset must be finite.");
    }
    if (!isFiniteNumber(placement.textOffsetY)) {
      addIssue(issues, `${path}.textOffsetY`, "Vertical text offset must be finite.");
    }
    if (!isButtonTextGlowSetting(placement.textGlow)) {
      addIssue(issues, `${path}.textGlow`, "Placement text glow is invalid.");
    }
    if (!isButtonTextGlowCurve(placement.textGlowCurve)) {
      addIssue(issues, `${path}.textGlowCurve`, "Placement text glow curve is invalid.");
    }
    if (!isButtonSymbolBarSetting(placement.symbolBar)) {
      addIssue(issues, `${path}.symbolBar`, "Placement symbol bar must be left, right, under, over or none.");
    }
    if (!isFiniteNumber(placement.minimumFontSize) || placement.minimumFontSize <= 0) {
      addIssue(issues, `${path}.minimumFontSize`, "Minimum font size must be finite and positive.");
    }
    if (
      placement.textSizeOverride !== null &&
      (!isFiniteNumber(placement.textSizeOverride) || placement.textSizeOverride <= 0)
    ) {
      addIssue(issues, `${path}.textSizeOverride`, "Font size override must be null or finite and positive.");
    }
    if (typeof placement.allowLabelResize !== "boolean") {
      addIssue(issues, `${path}.allowLabelResize`, "Label-resize permission must be boolean.");
    }
    if (typeof placement.matchHitboxToSkin !== "boolean") {
      addIssue(issues, `${path}.matchHitboxToSkin`, "Hitbox-to-skin matching must be boolean.");
    }
    if (typeof placement.allowStretching !== "boolean") {
      addIssue(issues, `${path}.allowStretching`, "Stretching permission must be boolean.");
    }
    if (typeof placement.highlightOnHover !== "boolean") {
      addIssue(issues, `${path}.highlightOnHover`, "Hover highlighting must be boolean.");
    }
    if (placement.resizeAnchor !== "top-left") {
      addIssue(issues, `${path}.resizeAnchor`, "Placement resize anchor is invalid.");
    }
  }

  for (const [programName, settings] of Object.entries(document.programPopoutThemes ?? {})) {
    if (!programName || programName !== programName.normalize("NFC").trim().toLocaleLowerCase("en") ||
      !normalizeProgramPopoutThemeSettings(settings)) {
      addIssue(issues, `programPopoutThemes.${programName}`, "Program popout theme name or appearance settings are invalid.");
    }
  }

  for (const [placementId, override] of Object.entries(document.programPopoutColorOverrides ?? {})) {
    const placement = document.placements[placementId];
    const kind = placement && document.surfaces[placement.surfaceId]?.kind;
    if (!placement || !["regular-popout", "tool-set-popout", "fan"].includes(kind) ||
      !normalizeProgramPopoutColorOverride(override)) {
      addIssue(issues, `programPopoutColorOverrides.${placementId}`, "Individual popped Button colors require a popped placement and valid surface or text colors.");
    }
  }
  for (const [programName, revision] of Object.entries(document.programPopoutColorOverrideRevisions ?? {})) {
    if (!programName || programName !== programName.normalize("NFC").trim().toLocaleLowerCase("en") ||
      !isObject(revision) || Object.keys(revision).length !== 2 ||
      ![revision.surface, revision.text].every((value) => Number.isSafeInteger(value) && Number(value) >= 0)) {
      addIssue(issues, `programPopoutColorOverrideRevisions.${programName}`, "Individual popped Button color revisions require a program name and nonnegative surface/text counters.");
    }
  }

  for (const [placementId, appearance] of Object.entries(document.programPopoutThemeLocks ?? {})) {
    const placement = document.placements[placementId];
    const kind = placement && document.surfaces[placement.surfaceId]?.kind;
    if (!placement || !["regular-popout", "tool-set-popout", "fan"].includes(kind) ||
        !normalizeProgramPopoutThemeLock(appearance)) {
      addIssue(issues, `programPopoutThemeLocks.${placementId}`, "Frozen Button appearance requires a popped placement and valid resolved appearance.");
    }
  }

  for (const [placementId, override] of Object.entries(document.themeOverrides ?? {})) {
    const path = `themeOverrides.${placementId}`;
    if (!document.placements[placementId]) {
      addIssue(issues, path, "Theme override references a missing placement.");
    }
    if (!isObject(override)) {
      addIssue(issues, path, "Theme override must be an object.");
      continue;
    }
    const requiredKeys = ["colors", "hoverEnabled", "activeEnabled", "hoverColor", "activeColor"];
    const amountKeys = [
      "highlightAmount",
      "hoverHighlightAmount",
      "activeHighlightAmount",
      "hoverGlowAmount",
      "activeGlowAmount"
    ];
    const allowedKeys = new Set([...requiredKeys, ...amountKeys, "idleEnabled", "idleColor", "idleHighlightAmount", "idleGlowAmount"]);
    if (
      Object.keys(override).some((key) => !allowedKeys.has(key)) ||
      !requiredKeys.every((key) => Object.hasOwn(override, key))
    ) {
      addIssue(issues, path, "Theme override fields are invalid.");
      continue;
    }
    if (!isObject(override.colors)) {
      addIssue(issues, `${path}.colors`, "Theme override colors must be an object.");
    } else {
      for (const [role, color] of Object.entries(override.colors)) {
        if (!/^[a-z][a-z0-9-]*$/.test(role)) {
          addIssue(issues, `${path}.colors.${role}`, "Theme color role is invalid.");
        }
        if (typeof color !== "string" || !normalizeButtonSkinColor(color)) {
          addIssue(issues, `${path}.colors.${role}`, "Theme color must be a concrete CSS color.");
        }
      }
    }
    for (const key of ["hoverEnabled", "activeEnabled"] as const) {
      if (override[key] !== null && typeof override[key] !== "boolean") {
        addIssue(issues, `${path}.${key}`, "Theme highlight setting must be boolean or null.");
      }
    }
    for (const key of ["hoverColor", "activeColor"] as const) {
      const color = override[key];
      if (color !== null && (typeof color !== "string" || !normalizeButtonSkinColor(color))) {
        addIssue(issues, `${path}.${key}`, "Theme highlight color must be a concrete CSS color or null.");
      }
    }
    for (const key of amountKeys) {
      if (
        override[key] !== undefined &&
        override[key] !== null &&
        (key === "hoverHighlightAmount" || key === "activeHighlightAmount"
          ? normalizeButtonHighlightAmount(override[key])
          : normalizeButtonGlowAmount(override[key])) === null
      ) {
        addIssue(
          issues,
          `${path}.${key}`,
          "Theme highlight or glow amount must be a whole percentage from 0 through 100 or null."
        );
      }
    }
    if (override.idleEnabled !== undefined && typeof override.idleEnabled !== "boolean") {
      addIssue(issues, `${path}.idleEnabled`, "Idle highlight setting must be boolean.");
    }
    if (override.idleColor !== undefined && (typeof override.idleColor !== "string" || !normalizeButtonSkinColor(override.idleColor))) {
      addIssue(issues, `${path}.idleColor`, "Idle highlight color must be a concrete CSS color.");
    }
    for (const key of ["idleHighlightAmount", "idleGlowAmount"] as const) {
      if (override[key] !== undefined && (key === "idleHighlightAmount"
        ? normalizeButtonHighlightAmount(override[key]) : normalizeButtonGlowAmount(override[key])) === null) {
        addIssue(issues, `${path}.${key}`, "Idle highlight or glow amount is invalid.");
      }
    }
  }

  for (const [surfaceId, surface] of Object.entries(document.surfaces)) {
    if (!isObject(surface) || !Array.isArray(surface.placementIds)) continue;
    const placements = surface.placementIds
      .map((id) => typeof id === "string" ? document.placements[id] : undefined)
      .filter((placement): placement is NonNullable<typeof placement> => isObject(placement));
    const unboundedPlacementId = unboundedFanOwnerPlacementId(document, surfaceId, placements);
    const seen = new Set<string>();
    for (const placement of placements) {
      if (seen.has(placement.id)) addIssue(issues, `surfaces.${surfaceId}.placementIds`, `Duplicate placement '${placement.id}'.`);
      seen.add(placement.id);
      if (placement.surfaceId !== surfaceId) addIssue(issues, `placements.${placement.id}.surfaceId`, "Placement belongs to a different surface.");
      if (
        placement.id !== unboundedPlacementId &&
        (placement.x < 0 || placement.y < 0 || placement.x + placement.width > surface.width || placement.y + placement.height > surface.height)
      ) {
        addIssue(issues, `placements.${placement.id}`, "Placement is outside its exact surface bounds.");
      }
    }
    const uniformButtonSize = surface.uniformButtonSize;
    if (
      isObject(uniformButtonSize) &&
      isFiniteNumber(uniformButtonSize.width) &&
      isFiniteNumber(uniformButtonSize.height) &&
      placements.some((placement) =>
        placement.id !== unboundedPlacementId &&
        (
          Math.abs(placement.width - uniformButtonSize.width) > 0.05 ||
          Math.abs(placement.height - uniformButtonSize.height) > 0.05 ||
          placement.matchHitboxToSkin !== false ||
          placement.allowLabelResize !== false
        )
      )
    ) {
      addIssue(
        issues,
        `surfaces.${surfaceId}.uniformButtonSize`,
        "Every placement on a uniformly sized surface must use its fixed dimensions."
      );
    }
    for (let left = 0; left < placements.length; left += 1) {
      for (let right = left + 1; right < placements.length; right += 1) {
        const leftPlacement = placements[left];
        const rightPlacement = placements[right];
        if (
          leftPlacement?.id === unboundedPlacementId ||
          rightPlacement?.id === unboundedPlacementId
        ) {
          continue;
        }
        if (leftPlacement && rightPlacement && buttonRectsOverlap(leftPlacement, rightPlacement)) {
          addIssue(issues, `surfaces.${surfaceId}`, `Placements '${leftPlacement.id}' and '${rightPlacement.id}' overlap.`);
        }
      }
    }
  }

  for (const [key, rawUnit] of Object.entries(document.popoutUnits)) {
    const path = `popoutUnits.${key}`;
    if (!isObject(rawUnit)) {
      addIssue(issues, path, "Popout unit must be an object.");
      continue;
    }
    if (rawUnit.kind !== "regular" && rawUnit.kind !== "tool-set") {
      addIssue(issues, `${path}.kind`, "Popout kind is invalid.");
      continue;
    }
    const unit = rawUnit as unknown as ButtonPopoutUnit;
    if (unit.closeControlOffset !== undefined && !isButtonWindowCloseOffset(unit.closeControlOffset)) addIssue(issues, `${path}.closeControlOffset`, "Close X position must contain finite x/y offsets.");
    const commonKeys = [
      "id", "name", "kind", "surfaceId", "canonicalBounds", "desktopBounds",
      "openRule", "closeRule", "transparency", "pinnedDefault", "windowFitMode",
      "desktopBoundsFitMode", "desktopBoundsEnvelope", "interactionMode", "ownerPlacementId", "closeControlOffset", "fanAnimation"
    ];
    const allowedKeys = new Set(unit.kind === "regular"
      ? [...commonKeys, "ownerButtonId", "memberPlacementIds", "memberSourceIdentities", "selectionKey", "automaticLayout"]
      : [...commonKeys, "ownerButtonId", "childButtonIds", "childPlacementIds", "fields", "templateUnitId"]);
    Object.keys(rawUnit).forEach((property) => {
      if (!allowedKeys.has(property)) addIssue(issues, `${path}.${property}`, `Property '${property}' is not part of the ${unit.kind} popout contract.`);
    });
    if (unit.fanAnimation !== undefined) {
      const animation = unit.fanAnimation;
      const animationPath = `${path}.fanAnimation`;
      if (!isObject(animation)) {
        addIssue(issues, animationPath, "Fan animation settings must be an object.");
      } else {
        const animationKeys = new Set(["durationMs", "easing", "staggerMs", "spinEnabled"]);
        Object.keys(animation).forEach((property) => {
          if (!animationKeys.has(property)) addIssue(issues, `${animationPath}.${property}`, "Unknown Fan animation setting.");
        });
        if (!isFiniteNumber(animation.durationMs) || animation.durationMs < 0) addIssue(issues, `${animationPath}.durationMs`, "Fan duration must be a nonnegative finite number.");
        if (typeof animation.easing !== "string") addIssue(issues, `${animationPath}.easing`, "Fan easing must be a string.");
        if (!isFiniteNumber(animation.staggerMs) || animation.staggerMs < 0) addIssue(issues, `${animationPath}.staggerMs`, "Fan stagger must be a nonnegative finite number.");
        if (typeof animation.spinEnabled !== "boolean") addIssue(issues, `${animationPath}.spinEnabled`, "Fan spin setting must be a boolean.");
      }
    }
    if (unit.id !== key || !document.surfaces[unit.surfaceId]) addIssue(issues, path, "Popout ID or surface reference is invalid.");
    if (!BUTTON_WINDOW_FIT_MODES.has(unit.windowFitMode ?? "surface")) {
      addIssue(issues, `${path}.windowFitMode`, "Popout window-fit mode is invalid.");
    }
    if (!BUTTON_WINDOW_FIT_MODES.has(unit.desktopBoundsFitMode ?? "surface")) {
      addIssue(issues, `${path}.desktopBoundsFitMode`, "Popout desktop-bounds fit mode is invalid.");
    }
    if (unit.desktopBounds !== null && !isUsableDesktopBounds(unit.desktopBounds)) {
      addIssue(issues, `${path}.desktopBounds`, "Popout desktop bounds must be null or finite with positive dimensions.");
    }
    if (unit.desktopBoundsEnvelope && !isUsableButtonRect(unit.desktopBoundsEnvelope)) {
      addIssue(issues, `${path}.desktopBoundsEnvelope`, "Popout desktop-bounds envelope is invalid.");
    }
    const interactionMode = unit.interactionMode ?? "pop";
    if (interactionMode !== "pop" && interactionMode !== "fan") {
      addIssue(issues, `${path}.interactionMode`, "Popout interaction mode is invalid.");
    }
    const ownerButtonId = unit.kind === "tool-set"
      ? unit.ownerButtonId
      : unit.ownerButtonId ?? null;
    const ownerPlacementId = unit.ownerPlacementId ?? null;
    if (unit.kind === "regular" && (ownerButtonId === null) !== (ownerPlacementId === null)) {
      addIssue(issues, path, "Popout owner Button and placement must be assigned together.");
    }
    if (interactionMode === "fan" && (!ownerButtonId || !ownerPlacementId)) {
      addIssue(issues, path, "Fan-mode Popout requires an exact owner Button placement.");
    }
    const ownerPlacement = typeof ownerPlacementId === "string"
      ? document.placements[ownerPlacementId]
      : undefined;
    const ownerButton = typeof ownerButtonId === "string"
      ? document.buttons[ownerButtonId]
      : undefined;
    if (ownerPlacementId !== null && (
      typeof ownerPlacementId !== "string" ||
      !ownerPlacement ||
      ownerPlacement.surfaceId !== unit.surfaceId
    )) {
      addIssue(issues, `${path}.ownerPlacementId`, "Popout owner placement must exist on its exact surface.");
    }
    if (ownerButtonId !== null && (
      typeof ownerButtonId !== "string" ||
      !ownerButton ||
      (ownerPlacementId !== null && ownerPlacement?.buttonId !== ownerButtonId)
    )) {
      addIssue(issues, `${path}.ownerButtonId`, "Popout owner Button must match its exact placement.");
    }
    if (unit.kind === "regular") {
      const placementIds = Array.isArray(unit.memberPlacementIds) ? unit.memberPlacementIds : [];
      const identities = Array.isArray(unit.memberSourceIdentities) ? unit.memberSourceIdentities : [];
      if (!Array.isArray(unit.memberPlacementIds)) addIssue(issues, `${path}.memberPlacementIds`, "Regular member placement IDs must be an array.");
      if (!Array.isArray(unit.memberSourceIdentities)) addIssue(issues, `${path}.memberSourceIdentities`, "Regular member source identities must be an array.");
      if (hasDuplicateStrings(placementIds)) addIssue(issues, `${path}.memberPlacementIds`, "Regular member placement IDs must be unique.");
      const surface = document.surfaces[unit.surfaceId];
      if (surface?.kind !== "regular-popout") addIssue(issues, `${path}.surfaceId`, "Regular popout must reference a regular-popout surface.");
      const ownedPlacementIds = ownerPlacementId && !placementIds.includes(ownerPlacementId)
        ? [...placementIds, ownerPlacementId]
        : placementIds;
      if (surface && !haveSameStringMembers(ownedPlacementIds, surface.placementIds)) {
        addIssue(issues, `${path}.memberPlacementIds`, "Regular member and owner placement IDs must exactly match the popout surface.");
      }
      if (ownerButton && ownerButton.role !== "single-script" && ownerButton.role !== "panel-owner") {
        addIssue(issues, `${path}.ownerButtonId`, "Regular Popout owner must be a script or panel-owner Button.");
      }
      const validIdentities = identities.filter((identity, index): identity is ButtonSourceIdentity =>
        validateIdentity(identity, `${path}.memberSourceIdentities.${index}`, issues)
      );
      const placedIdentities: ButtonSourceIdentity[] = [];
      placementIds.forEach((placementId) => {
        const placement = document.placements[placementId];
        const button = placement ? document.buttons[placement.buttonId] : undefined;
        if (!placement || placement.surfaceId !== unit.surfaceId || !button || !["single-script", "tool-set-owner"].includes(button.role) || !button.sourceIdentity) {
          addIssue(issues, `${path}.memberPlacementIds`, `Invalid regular member placement '${placementId}'.`);
          return;
        }
        placedIdentities.push(button.sourceIdentity);
      });
      if (typeof unit.selectionKey !== "string" || !unit.selectionKey.trim()) {
        addIssue(issues, `${path}.selectionKey`, "Regular selection key must be nonempty.");
      } else {
        if (validIdentities.length === identities.length && unit.selectionKey !== deriveRegularPopoutSelectionKey(validIdentities)) {
          addIssue(issues, `${path}.selectionKey`, "Regular selection key does not match its member source identities.");
        }
        if (placedIdentities.length === placementIds.length && unit.selectionKey !== deriveRegularPopoutSelectionKey(placedIdentities)) {
          addIssue(issues, `${path}.memberSourceIdentities`, "Regular member source identities do not match its member placements.");
        }
      }
    } else {
      const fields = Array.isArray(unit.fields) ? unit.fields : [];
      if (!Array.isArray(unit.fields)) addIssue(issues, `${path}.fields`, "Tool-set fields must be an array.");
      const fieldIds = new Set<string>();
      fields.forEach((field, index) => {
        if (!validateToolField(field, `${path}.fields.${index}`, issues)) return;
        if (fieldIds.has(field.id)) addIssue(issues, `${path}.fields.${index}.id`, "Tool field IDs must be unique in a popout.");
        fieldIds.add(field.id);
      });
      fields.forEach((field, index) => {
        if (!isObject(field) || field.kind !== "range" || typeof field.linkToggleField !== "string") return;
        const linked = fields.find((candidate) => isObject(candidate) && candidate.id === field.linkToggleField);
        if (!isObject(linked) || linked.kind !== "toggle") {
          addIssue(issues, `${path}.fields.${index}.linkToggleField`, `Link field '${field.linkToggleField}' is missing or not a toggle.`);
        }
      });
      const owner = typeof unit.ownerButtonId === "string" ? document.buttons[unit.ownerButtonId] : undefined;
      if (unit.templateUnitId !== undefined) {
        const template = document.popoutUnits[unit.templateUnitId];
        if (!template || template.kind !== "tool-set" || template.templateUnitId || template.ownerButtonId !== unit.ownerButtonId || template.id === unit.id) {
          addIssue(issues, `${path}.templateUnitId`, "Custom Tool Set Pop-out must reference its original package Pop-out.");
        }
      }
      if (!owner || owner.role !== "tool-set-owner") addIssue(issues, `${path}.ownerButtonId`, "Tool-set popout requires a tool-set owner.");
      const childButtonIds = Array.isArray(unit.childButtonIds) ? unit.childButtonIds : [];
      const childPlacementIds = Array.isArray(unit.childPlacementIds) ? unit.childPlacementIds : [];
      if (!Array.isArray(unit.childButtonIds)) addIssue(issues, `${path}.childButtonIds`, "Tool-set child Button IDs must be an array.");
      if (!Array.isArray(unit.childPlacementIds)) addIssue(issues, `${path}.childPlacementIds`, "Tool-set child placement IDs must be an array.");
      if (hasDuplicateStrings(childButtonIds)) addIssue(issues, `${path}.childButtonIds`, "Tool-set child Button IDs must be unique.");
      if (hasDuplicateStrings(childPlacementIds)) addIssue(issues, `${path}.childPlacementIds`, "Tool-set child placement IDs must be unique.");
      const surface = document.surfaces[unit.surfaceId];
      if (surface?.kind !== "tool-set-popout") addIssue(issues, `${path}.surfaceId`, "Tool-set popout must reference a tool-set-popout surface.");
      const ownedPlacementIds = ownerPlacementId
        ? [...childPlacementIds, ownerPlacementId]
        : childPlacementIds;
      if (surface && !haveSameStringMembers(ownedPlacementIds, surface.placementIds)) {
        addIssue(issues, `${path}.childPlacementIds`, "Tool-set child and owner placement IDs must exactly match the popout surface.");
      }
      const placedChildButtonIds: string[] = [];
      childPlacementIds.forEach((placementId) => {
        const placement = document.placements[placementId];
        if (!placement || placement.surfaceId !== unit.surfaceId) {
          addIssue(issues, `${path}.childPlacementIds`, `Invalid tool-set child placement '${placementId}'.`);
          return;
        }
        placedChildButtonIds.push(placement.buttonId);
      });
      if (!haveSameStringMembers(childButtonIds, placedChildButtonIds)) {
        addIssue(issues, `${path}.childButtonIds`, "Tool-set child Button IDs must exactly match its child placements.");
      }
      for (const childId of childButtonIds) {
        const child = document.buttons[childId];
        if (unit.templateUnitId && child?.sourceIdentity && ["single-script", "tool-set-owner"].includes(child.role) && child.id !== owner?.id &&
            child.sourceIdentity.normalizedProgramName === owner?.sourceIdentity?.normalizedProgramName &&
            child.sourceIdentity.normalizedPanelName === owner?.sourceIdentity?.normalizedPanelName) continue;
        if (!child || child.role !== "tool-set-child" || child.toolSetParentId !== owner?.id) {
          addIssue(issues, `${path}.childButtonIds`, `Invalid tool-set child '${childId}'.`);
        }
        const behavior = child?.toolSetBehavior;
        for (const fieldId of behavior?.toggleFields ?? []) {
          const field = fields.find((candidate) => candidate.id === fieldId);
          if (!field || field.kind !== "toggle") addIssue(issues, `buttons.${childId}.toolSetBehavior.toggleFields`, `Toggle field '${fieldId}' is missing or not boolean.`);
        }
        for (const fieldId of Object.keys(behavior?.fieldPatch ?? {})) {
          if (!fieldIds.has(fieldId)) addIssue(issues, `buttons.${childId}.toolSetBehavior.fieldPatch`, `Patched field '${fieldId}' does not exist.`);
        }
        for (const fieldId of Object.keys(behavior?.activationPatch ?? {})) {
          if (!fieldIds.has(fieldId)) addIssue(issues, `buttons.${childId}.toolSetBehavior.activationPatch`, `Activation-patched field '${fieldId}' does not exist.`);
        }
        if (behavior && Object.hasOwn(behavior, "labelField") &&
            (typeof behavior.labelField !== "string" || !fieldIds.has(behavior.labelField))) {
          addIssue(issues, `buttons.${childId}.toolSetBehavior.labelField`, "Label field must name an existing tool field.");
        }
        if (behavior?.activateField) {
          const field = fields.find((candidate) => candidate.id === behavior.activateField);
          if (!field || field.kind !== "path") {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.activateField`,
              `Activated field '${behavior.activateField}' is missing or is not a path field.`
            );
          }
        }
        if (behavior?.inlineEditField) {
          const field = fields.find((candidate) => candidate.id === behavior.inlineEditField);
          if (!field || (field.kind !== "number" && field.kind !== "text")) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.inlineEditField`,
              `Inline-edited field '${behavior.inlineEditField}' is missing or is not a number/text field.`
            );
          }
          if (field?.serviceTarget) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.inlineEditField`,
              "Inline-edited fields cannot dispatch a field service."
            );
          }
          if (behavior.execute !== false) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.execute`,
              "Inline-edit Buttons must be state-only controls."
            );
          }
        }
        if (behavior && Object.hasOwn(behavior, "selectField")) {
          const selectFieldId = typeof behavior.selectField === "string"
            ? behavior.selectField.trim()
            : "";
          if (!selectFieldId) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.selectField`,
              "Select fanout field IDs must be nonempty strings."
            );
          }
          const field = fields.find((candidate) => candidate.id === selectFieldId);
          if (!field || field.kind !== "select") {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.selectField`,
              `Selected field '${selectFieldId}' is missing or is not a select field.`
            );
          }
          if (field?.hidden !== true) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.selectField`,
              "Select fanout fields must be hidden so the skinned Button is their only visible control."
            );
          }
          if (field?.serviceTarget) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.selectField`,
              "Select fanout fields cannot dispatch a field service."
            );
          }
          if (behavior.execute !== false) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior.execute`,
              "Select fanout Buttons must be state-only controls."
            );
          }
          if (behavior.inlineEditField) {
            addIssue(
              issues,
              `buttons.${childId}.toolSetBehavior`,
              "A child cannot be both an inline editor and a select fanout."
            );
          }
        }
        const references = new Set<string>();
        collectPayloadFieldReferences(behavior?.payloadTemplate, references);
        for (const fieldId of references) {
          if (!fieldIds.has(fieldId)) addIssue(issues, `buttons.${childId}.toolSetBehavior.payloadTemplate`, `Payload field '${fieldId}' does not exist.`);
        }
      }
    }
  }

  const fanNames = new Map<string, string>();
  for (const [key, rawSetup] of Object.entries(document.fanSetups)) {
    const path = `fanSetups.${key}`;
    if (!isObject(rawSetup)) {
      addIssue(issues, path, "Fan setup must be an object.");
      continue;
    }
    const setup = rawSetup as unknown as ButtonStateDocument["fanSetups"][string];
    if (setup.closeControlOffset !== undefined && !isButtonWindowCloseOffset(setup.closeControlOffset)) addIssue(issues, `${path}.closeControlOffset`, "Close X position must contain finite x/y offsets.");
    if (setup.id !== key || !document.surfaces[setup.fanSurfaceId]) addIssue(issues, path, "Fan setup ID or surface is invalid.");
    if (!BUTTON_WINDOW_FIT_MODES.has(setup.windowFitMode ?? "surface")) {
      addIssue(issues, `${path}.windowFitMode`, "Fan window-fit mode is invalid.");
    }
    if (!BUTTON_WINDOW_FIT_MODES.has(setup.collapsedBoundsFitMode ?? "surface")) {
      addIssue(issues, `${path}.collapsedBoundsFitMode`, "Fan collapsed-bounds fit mode is invalid.");
    }
    if (setup.collapsedBoundsEnvelope && !isUsableButtonRect(setup.collapsedBoundsEnvelope)) {
      addIssue(issues, `${path}.collapsedBoundsEnvelope`, "Fan collapsed-bounds envelope is invalid.");
    }
    if (!isObject(setup.animation)) {
      addIssue(issues, `${path}.animation`, "Fan animation settings must be an object.");
    } else {
      if (!isFiniteNumber(setup.animation.durationMs) || setup.animation.durationMs < 0) {
        addIssue(issues, `${path}.animation.durationMs`, "Fan duration must be a nonnegative finite number.");
      }
      if (typeof setup.animation.easing !== "string") {
        addIssue(issues, `${path}.animation.easing`, "Fan easing must be a string.");
      }
      if (!isFiniteNumber(setup.animation.staggerMs) || setup.animation.staggerMs < 0) {
        addIssue(issues, `${path}.animation.staggerMs`, "Fan stagger must be a nonnegative finite number.");
      }
      if (typeof setup.animation.spinEnabled !== "boolean") {
        addIssue(issues, `${path}.animation.spinEnabled`, "Fan spin setting must be a boolean.");
      }
    }
    const normalizedName = typeof setup.name === "string" ? setup.name.trim().toLocaleLowerCase("en") : "";
    const normalizedProgram = typeof setup.programName === "string" ? setup.programName.trim().toLocaleLowerCase("en") : "";
    const normalizedPanel = typeof setup.panelName === "string" ? setup.panelName.trim().toLocaleLowerCase("en") : "";
    if (!normalizedName || !normalizedProgram || !normalizedPanel) {
      addIssue(issues, path, "Fan name, program, and panel must be nonempty.");
    } else {
      const nameKey = `${normalizedProgram}\u0000${normalizedPanel}\u0000${normalizedName}`;
      const existing = fanNames.get(nameKey);
      if (existing) addIssue(issues, `${path}.name`, `Fan setup name duplicates '${existing}' for the same program and panel.`);
      else fanNames.set(nameKey, key);
    }
    const panelOwner = document.buttons[setup.panelOwnerButtonId];
    if (panelOwner?.role !== "panel-owner") {
      addIssue(issues, `${path}.panelOwnerButtonId`, "Fan setup requires a panel owner.");
    } else {
      const ownerProgram = typeof panelOwner.metadata.programName === "string"
        ? panelOwner.metadata.programName.trim().toLocaleLowerCase("en")
        : "";
      const ownerPanel = typeof panelOwner.metadata.panelName === "string"
        ? panelOwner.metadata.panelName.trim().toLocaleLowerCase("en")
        : "";
      if (ownerProgram !== normalizedProgram || ownerPanel !== normalizedPanel) {
        addIssue(
          issues,
          `${path}.panelOwnerButtonId`,
          "Fan setup program and panel must match its panel owner."
        );
      }
    }
    const memberButtonIds = Array.isArray(setup.fanMemberButtonIds) ? setup.fanMemberButtonIds : [];
    const selectedOwnerIds = Array.isArray(setup.selectedToolSetOwnerButtonIds) ? setup.selectedToolSetOwnerButtonIds : [];
    const memberPlacementIds = Array.isArray(setup.fanMemberPlacementIds) ? setup.fanMemberPlacementIds : [];
    if (!Array.isArray(setup.fanMemberButtonIds)) addIssue(issues, `${path}.fanMemberButtonIds`, "Fan member Button IDs must be an array.");
    if (!Array.isArray(setup.selectedToolSetOwnerButtonIds)) addIssue(issues, `${path}.selectedToolSetOwnerButtonIds`, "Selected tool-set owner IDs must be an array.");
    if (!Array.isArray(setup.fanMemberPlacementIds)) addIssue(issues, `${path}.fanMemberPlacementIds`, "Fan member placement IDs must be an array.");
    if (!isObject(setup.toolSetOwnerAnchors)) addIssue(issues, `${path}.toolSetOwnerAnchors`, "Tool-set owner anchors must be an object.");
    if (hasDuplicateStrings(memberButtonIds)) addIssue(issues, `${path}.fanMemberButtonIds`, "Fan member Button IDs must be unique.");
    if (hasDuplicateStrings(selectedOwnerIds)) addIssue(issues, `${path}.selectedToolSetOwnerButtonIds`, "Selected tool-set owner IDs must be unique.");
    if (hasDuplicateStrings(memberPlacementIds)) addIssue(issues, `${path}.fanMemberPlacementIds`, "Fan member placement IDs must be unique.");
    memberButtonIds.forEach((id) => {
      if (document.buttons[id]?.role !== "single-script") addIssue(issues, `${path}.fanMemberButtonIds`, `Fan member '${id}' is not a single-script Button.`);
    });
    const fanSurface = document.surfaces[setup.fanSurfaceId];
    if (fanSurface && fanSurface.kind !== "fan") {
      addIssue(issues, `${path}.fanSurfaceId`, "Fan setup surface must be a fan surface.");
    }
    const panelOwnerPlacementIds = (fanSurface?.placementIds ?? []).filter((placementId) => {
      const placement = document.placements[placementId];
      return placement?.surfaceId === setup.fanSurfaceId && placement.buttonId === setup.panelOwnerButtonId;
    });
    if (panelOwnerPlacementIds.length !== 1) {
      addIssue(
        issues,
        `${path}.panelOwnerButtonId`,
        "Fan surface must contain exactly one placement for its panel owner."
      );
    }
    const surfaceMemberPlacementIds = (fanSurface?.placementIds ?? []).filter((placementId) => {
      const placement = document.placements[placementId];
      return placement?.surfaceId === setup.fanSurfaceId && document.buttons[placement.buttonId]?.role === "single-script";
    });
    if (!haveSameStringMembers(memberPlacementIds, surfaceMemberPlacementIds)) {
      addIssue(issues, `${path}.fanMemberPlacementIds`, "Fan member placement IDs must exactly match single-script placements on the fan surface.");
    }
    const placedMemberButtonIds = memberPlacementIds
      .map((placementId) => document.placements[placementId])
      .filter((placement) => placement?.surfaceId === setup.fanSurfaceId)
      .map((placement) => placement.buttonId);
    if (!haveSameStringMembers(memberButtonIds, placedMemberButtonIds)) {
      addIssue(issues, `${path}.fanMemberButtonIds`, "Fan member Button IDs must exactly match its member placements.");
    }
    selectedOwnerIds.forEach((id) => {
      if (document.buttons[id]?.role !== "tool-set-owner") addIssue(issues, `${path}.selectedToolSetOwnerButtonIds`, `Selected owner '${id}' is not a tool-set owner.`);
      if (!isUsableDesktopBounds(setup.toolSetOwnerAnchors?.[id])) addIssue(issues, `${path}.toolSetOwnerAnchors.${id}`, "Selected tool-set owner requires finite saved bounds with positive dimensions.");
    });
    if (
      setup.collapsedPanelOwnerBounds !== undefined &&
      !isUsableDesktopBounds(setup.collapsedPanelOwnerBounds)
    ) {
      addIssue(issues, `${path}.collapsedPanelOwnerBounds`, "Collapsed panel-owner bounds must be finite with positive dimensions when present.");
    }
  }

  return {
    valid: issues.length === 0,
    structurallyValid: true,
    document,
    issues
  };
}

export function parseButtonStateDocumentJson(source: string): ButtonStateValidationResult {
  try {
    return validateButtonStateDocument(normalizeLoadedButtonStateDocument(JSON.parse(source)));
  } catch (error) {
    return {
      valid: false,
      structurallyValid: false,
      issues: [{
        path: "$",
        message: error instanceof Error ? error.message : String(error),
        severity: "fatal"
      }]
    };
  }
}
