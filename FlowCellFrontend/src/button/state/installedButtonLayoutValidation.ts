import { isButtonSkinVariantCount } from "../skins/buttonSkinFamily.js";
import { isButtonSymbolBarSetting } from "../skins/buttonSymbolBar.js";
import {
  validateButtonPlacementActivationCycle,
  validateButtonVisualStateMap,
  type ButtonStateValidationIssue
} from "./buttonStateValidation.js";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): never {
  throw new Error(`Installed tool-set layout '${path}' ${message}`);
}

function rejectUnknownKeys(
  record: UnknownRecord,
  allowedKeys: readonly string[],
  path: string
): void {
  const allowed = new Set(allowedKeys);
  const unsupported = Object.keys(record).find((key) => !allowed.has(key));
  if (unsupported) invalid(`${path}.${unsupported}`, "is not supported.");
}

function requireFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    invalid(path, "must be a finite number.");
  }
  return value;
}

function requireNonemptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) {
    invalid(path, "must be a nonempty string.");
  }
  return value;
}

function validateJsonValue(value: unknown, path: string, ancestors = new Set<object>()): void {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return;
  }
  if (typeof value !== "object" || value === null) {
    invalid(path, "must contain only JSON values.");
  }
  if (ancestors.has(value)) invalid(path, "must not contain a circular value.");
  ancestors.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => validateJsonValue(item, `${path}.${index}`, ancestors));
  } else {
    Object.entries(value).forEach(([key, item]) =>
      validateJsonValue(item, `${path}.${key}`, ancestors)
    );
  }
  ancestors.delete(value);
}

function validateRect(value: unknown, path: string): void {
  if (!isRecord(value)) invalid(path, "must be an object.");
  requireFiniteNumber(value.x, `${path}.x`);
  requireFiniteNumber(value.y, `${path}.y`);
  const width = requireFiniteNumber(value.width, `${path}.width`);
  const height = requireFiniteNumber(value.height, `${path}.height`);
  if (width <= 0 || height <= 0) invalid(path, "must have positive width and height.");
}

function validateOptionalBoolean(record: UnknownRecord, key: string, path: string): void {
  if (record[key] !== undefined && typeof record[key] !== "boolean") {
    invalid(`${path}.${key}`, "must be boolean.");
  }
}

function validateOptionalFiniteNumber(record: UnknownRecord, key: string, path: string): void {
  if (record[key] !== undefined) requireFiniteNumber(record[key], `${path}.${key}`);
}

function validateServiceTarget(value: unknown, path: string): void {
  if (!isRecord(value)) invalid(path, "must be an object.");
  if (value.kind === "core-action") {
    rejectUnknownKeys(value, ["kind", "actionId", "payload", "events"], path);
    requireNonemptyString(value.actionId, `${path}.actionId`);
  } else if (value.kind === "tool-set-action") {
    rejectUnknownKeys(
      value,
      ["kind", "programName", "panelName", "ownerFileName", "command", "payload", "events"],
      path
    );
    // Omitting all three routing keys targets the installing tool set itself;
    // resolveInstalledToolFields fills them from the owner's children.
    const selfTarget = ["programName", "panelName", "ownerFileName"].every((key) => value[key] === undefined);
    if (!selfTarget) {
      requireNonemptyString(value.programName, `${path}.programName`);
      requireNonemptyString(value.panelName, `${path}.panelName`);
      requireNonemptyString(value.ownerFileName, `${path}.ownerFileName`);
    }
    requireNonemptyString(value.command, `${path}.command`);
  } else {
    invalid(`${path}.kind`, "must be 'core-action' or 'tool-set-action'.");
  }
  if (value.payload !== undefined) {
    if (!isRecord(value.payload)) invalid(`${path}.payload`, "must be an object.");
    validateJsonValue(value.payload, `${path}.payload`);
  }
  if (value.events !== undefined) {
    if (!isRecord(value.events)) invalid(`${path}.events`, "must be an object.");
    validateJsonValue(value.events, `${path}.events`);
  }
}

function validateToolField(value: unknown, path: string): { id: string; kind: string } {
  if (!isRecord(value)) invalid(path, "must be an object.");
  const id = requireNonemptyString(value.id, `${path}.id`);
  requireNonemptyString(value.kind, `${path}.kind`);
  const baseKeys = [
    "id",
    "kind",
    "label",
    "payloadKey",
    "defaultValue",
    "x",
    "y",
    "width",
    "height",
    "zIndex",
    "hidden",
    "disabled",
    "serviceTrigger",
    "serviceTarget"
  ];
  const kindKeys: Record<string, readonly string[]> = {
    text: ["placeholder"],
    number: ["minimum", "maximum", "step"],
    range: ["minimum", "maximum", "step", "linkToggleField", "format"],
    select: ["options"],
    toggle: [],
    path: ["pathKind", "filter"],
    color: [],
    display: ["format"]
  };
  const allowedKindKeys = kindKeys[String(value.kind)];
  if (!allowedKindKeys) invalid(`${path}.kind`, "is not supported.");
  rejectUnknownKeys(value, [...baseKeys, ...allowedKindKeys], path);
  if (typeof value.label !== "string") invalid(`${path}.label`, "must be a string.");
  if (typeof value.payloadKey !== "string") invalid(`${path}.payloadKey`, "must be a string.");
  validateRect(value, path);
  requireFiniteNumber(value.zIndex, `${path}.zIndex`);
  validateOptionalBoolean(value, "hidden", path);
  validateOptionalBoolean(value, "disabled", path);
  if (
    value.serviceTrigger !== undefined &&
    value.serviceTrigger !== "change" &&
    value.serviceTrigger !== "activate" &&
    value.serviceTrigger !== "input"
  ) {
    invalid(`${path}.serviceTrigger`, "must be 'change', 'activate', or 'input'.");
  }
  if (value.serviceTrigger === "input" && value.kind !== "range") {
    invalid(`${path}.serviceTrigger`, "may be 'input' only for range fields.");
  }
  if (value.serviceTarget !== undefined) {
    validateServiceTarget(value.serviceTarget, `${path}.serviceTarget`);
  }

  switch (value.kind) {
    case "text":
      if (typeof value.defaultValue !== "string") invalid(`${path}.defaultValue`, "must be a string.");
      if (value.placeholder !== undefined && typeof value.placeholder !== "string") {
        invalid(`${path}.placeholder`, "must be a string.");
      }
      break;
    case "number":
      requireFiniteNumber(value.defaultValue, `${path}.defaultValue`);
      validateOptionalFiniteNumber(value, "minimum", path);
      validateOptionalFiniteNumber(value, "maximum", path);
      validateOptionalFiniteNumber(value, "step", path);
      break;
    case "select": {
      const primitiveDefault = value.defaultValue === null ||
        typeof value.defaultValue === "string" ||
        typeof value.defaultValue === "boolean" ||
        (typeof value.defaultValue === "number" && Number.isFinite(value.defaultValue));
      if (!primitiveDefault) invalid(`${path}.defaultValue`, "must be a JSON primitive.");
      if (!Array.isArray(value.options) || value.options.length === 0) {
        invalid(`${path}.options`, "must be a nonempty array.");
      }
      const optionIds = new Set<string>();
      const optionValues: unknown[] = [];
      value.options.forEach((option, index) => {
        const optionPath = `${path}.options.${index}`;
        if (!isRecord(option)) invalid(optionPath, "must be an object.");
        rejectUnknownKeys(option, ["id", "label", "value"], optionPath);
        const optionId = requireNonemptyString(option.id, `${optionPath}.id`).toLocaleLowerCase("en-US");
        if (optionIds.has(optionId)) invalid(`${optionPath}.id`, "must be unique.");
        optionIds.add(optionId);
        requireNonemptyString(option.label, `${optionPath}.label`);
        validateJsonValue(option.value, `${optionPath}.value`);
        const primitive = option.value === null ||
          typeof option.value === "string" ||
          typeof option.value === "boolean" ||
          (typeof option.value === "number" && Number.isFinite(option.value));
        if (!primitive) invalid(`${optionPath}.value`, "must be a JSON primitive.");
        if (optionValues.some((candidate) => Object.is(candidate, option.value))) {
          invalid(`${optionPath}.value`, "must be unique.");
        }
        optionValues.push(option.value);
      });
      if (!optionValues.some((candidate) => Object.is(candidate, value.defaultValue))) {
        invalid(`${path}.defaultValue`, "must match one option value.");
      }
      break;
    }
    case "range": {
      const minimum = requireFiniteNumber(value.minimum, `${path}.minimum`);
      const maximum = requireFiniteNumber(value.maximum, `${path}.maximum`);
      if (minimum >= maximum) invalid(`${path}.minimum`, "must be less than maximum.");
      const defaultValue = requireFiniteNumber(value.defaultValue, `${path}.defaultValue`);
      if (defaultValue < minimum || defaultValue > maximum) {
        invalid(`${path}.defaultValue`, "must be within minimum..maximum.");
      }
      if (value.step !== undefined && requireFiniteNumber(value.step, `${path}.step`) <= 0) {
        invalid(`${path}.step`, "must be positive.");
      }
      if (value.linkToggleField !== undefined) requireNonemptyString(value.linkToggleField, `${path}.linkToggleField`);
      if (value.format !== undefined && typeof value.format !== "string") {
        invalid(`${path}.format`, "must be a string.");
      }
      break;
    }
    case "toggle":
      if (typeof value.defaultValue !== "boolean") invalid(`${path}.defaultValue`, "must be boolean.");
      break;
    case "path":
      if (typeof value.defaultValue !== "string") invalid(`${path}.defaultValue`, "must be a string.");
      if (value.pathKind !== "file" && value.pathKind !== "folder") {
        invalid(`${path}.pathKind`, "must be 'file' or 'folder'.");
      }
      if (value.filter !== undefined && typeof value.filter !== "string") {
        invalid(`${path}.filter`, "must be a string.");
      }
      break;
    case "color":
      if (typeof value.defaultValue !== "string") invalid(`${path}.defaultValue`, "must be a string.");
      break;
    case "display":
      validateJsonValue(value.defaultValue, `${path}.defaultValue`);
      if (
        value.defaultValue !== null &&
        !["string", "number", "boolean"].includes(typeof value.defaultValue)
      ) {
        invalid(`${path}.defaultValue`, "must be a JSON primitive.");
      }
      if (value.format !== undefined && typeof value.format !== "string") {
        invalid(`${path}.format`, "must be a string.");
      }
      break;
    default:
      invalid(`${path}.kind`, "is not supported.");
  }
  return { id, kind: value.kind };
}

function collectFieldReferences(value: unknown, references: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectFieldReferences(item, references));
    return;
  }
  if (!isRecord(value)) return;
  if (Object.keys(value).length === 1 && typeof value.$field === "string") {
    references.add(value.$field);
    return;
  }
  Object.values(value).forEach((item) => collectFieldReferences(item, references));
}

function validateBehavior(
  value: unknown,
  path: string,
  fieldKinds: ReadonlyMap<string, string>
): void {
  if (!isRecord(value)) invalid(path, "must be an object.");
  rejectUnknownKeys(
    value,
    [
      "toggleFields",
      "fieldPatch",
      "activationPatch",
      "activateField",
      "inlineEditField",
      "selectField",
      "labelField",
      "execute",
      "payloadTemplate"
    ],
    path
  );
  if (value.toggleFields !== undefined) {
    if (!Array.isArray(value.toggleFields) || value.toggleFields.some((item) => typeof item !== "string")) {
      invalid(`${path}.toggleFields`, "must be an array of strings.");
    }
  }
  const references = new Set<string>(value.toggleFields as string[] | undefined ?? []);
  for (const key of ["fieldPatch", "activationPatch", "payloadTemplate"] as const) {
    if (value[key] === undefined) continue;
    if (!isRecord(value[key])) invalid(`${path}.${key}`, "must be an object.");
    validateJsonValue(value[key], `${path}.${key}`);
    if (key === "payloadTemplate") {
      collectFieldReferences(value[key], references);
    } else {
      Object.keys(value[key]).forEach((fieldId) => references.add(fieldId));
    }
  }
  for (const key of ["activateField", "inlineEditField", "selectField", "labelField"] as const) {
    if (value[key] !== undefined) {
      references.add(requireNonemptyString(value[key], `${path}.${key}`));
    }
  }
  validateOptionalBoolean(value, "execute", path);
  for (const reference of references) {
    if (!fieldKinds.has(reference.toLocaleLowerCase("en-US"))) {
      invalid(path, `references unknown field '${reference}'.`);
    }
  }
  if (value.inlineEditField !== undefined && value.selectField !== undefined) {
    invalid(path, "cannot combine inlineEditField with selectField.");
  }
  if (typeof value.selectField === "string") {
    const kind = fieldKinds.get(value.selectField.toLocaleLowerCase("en-US"));
    if (kind !== "select" || value.execute !== false) {
      invalid(`${path}.selectField`, "requires a select field and execute false.");
    }
  }
  if (typeof value.inlineEditField === "string") {
    const kind = fieldKinds.get(value.inlineEditField.toLocaleLowerCase("en-US"));
    if ((kind !== "text" && kind !== "number") || value.execute !== false) {
      invalid(`${path}.inlineEditField`, "requires a text or number field and execute false.");
    }
  }
}

function validateAppearance(value: unknown, childSlots?: readonly string[]): void {
  if (!isRecord(value)) invalid("appearance", "must be an object.");
  rejectUnknownKeys(value, ["skins", "owner", "children"], "appearance");
  if (!isRecord(value.skins)) invalid("appearance.skins", "must be an object.");
  const skins = value.skins;
  for (const [key, entry] of Object.entries(skins)) {
    const path = `appearance.skins.${key}`;
    if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(key) || !isRecord(entry)) invalid(path, "must name a skin object.");
    rejectUnknownKeys(entry, ["source", "variants"], path);
    requireNonemptyString(entry.source, `${path}.source`);
    if (entry.variants === undefined) continue;
    if (!isRecord(entry.variants)) invalid(`${path}.variants`, "must be an object.");
    for (const [count, source] of Object.entries(entry.variants)) {
      if (!isButtonSkinVariantCount(count)) invalid(`${path}.variants`, "must use canonical character counts.");
      requireNonemptyString(source, `${path}.variants.${count}`);
    }
  }

  const validateAssignment = (assignment: unknown, path: string): void => {
    const key = requireNonemptyString(assignment, path);
    if (!Object.hasOwn(skins, key)) invalid(path, "must name a declared skin.");
  };
  if (value.owner !== undefined) validateAssignment(value.owner, "appearance.owner");
  if (value.children !== undefined) {
    if (!isRecord(value.children)) invalid("appearance.children", "must be an object.");
    for (const [slot, assignment] of Object.entries(value.children)) {
      if (!slot.trim()) invalid("appearance.children", "cannot contain an empty slot.");
      if (childSlots && !childSlots.includes(slot)) invalid(`appearance.children.${slot}`, "must name a declared child slot.");
      validateAssignment(assignment, `appearance.children.${slot}`);
    }
  }
}

export function validateInstalledButtonLayout<T>(layout: T, childSlots?: readonly string[]): T {
  if (layout === undefined || layout === null) return layout;
  if (!isRecord(layout)) invalid("layout", "must be an object.");
  rejectUnknownKeys(
    layout,
    [
      "mode",
      "columns",
      "gap",
      "padding",
      "width",
      "height",
      "placements",
      "placementPresentation",
      "fields",
      "childBehaviors",
      "updatePolicy",
      "appearance"
    ],
    "layout"
  );

  if (layout.mode !== undefined && layout.mode !== "grid") {
    invalid("mode", "must be 'grid'.");
  }
  if (layout.columns !== undefined) {
    const columns = requireFiniteNumber(layout.columns, "columns");
    if (!Number.isInteger(columns) || columns <= 0) invalid("columns", "must be a positive integer.");
  }
  for (const key of ["gap", "padding"] as const) {
    if (layout[key] === undefined) continue;
    const value = requireFiniteNumber(layout[key], key);
    if (value < 0) invalid(key, "must be nonnegative.");
  }

  for (const key of ["width", "height"] as const) {
    if (layout[key] === undefined) continue;
    const value = requireFiniteNumber(layout[key], key);
    if (value <= 0) invalid(key, "must be positive.");
  }

  if (layout.placements !== undefined) {
    if (!isRecord(layout.placements)) invalid("placements", "must be an object.");
    Object.entries(layout.placements).forEach(([slot, rect]) => {
      if (!slot.trim()) invalid("placements", "cannot contain an empty slot.");
      validateRect(rect, `placements.${slot}`);
      rejectUnknownKeys(rect as UnknownRecord, ["x", "y", "width", "height", "zIndex"], `placements.${slot}`);
      validateOptionalFiniteNumber(rect as UnknownRecord, "zIndex", `placements.${slot}`);
    });
  }

  if (layout.placementPresentation !== undefined) {
    if (!isRecord(layout.placementPresentation)) invalid("placementPresentation", "must be an object.");
    for (const [slot, presentation] of Object.entries(layout.placementPresentation)) {
      const path = `placementPresentation.${slot}`;
      if (!slot.trim() || (childSlots && !childSlots.includes(slot))) invalid(path, "must name a declared child slot.");
      if (!isRecord(presentation)) invalid(path, "must be an object.");
      rejectUnknownKeys(presentation, ["textFitMode", "textAlignment", "textOffsetX", "textOffsetY",
        "minimumFontSize", "textSizeOverride", "allowLabelResize", "matchHitboxToSkin",
        "allowStretching", "highlightOnHover", "activationCycle", "visualStateMap", "symbolBar"], path);
      if (!isButtonSymbolBarSetting(presentation.symbolBar)) {
        invalid(`${path}.symbolBar`, "must be left, right, under, over or null.");
      }
      if (!["shrink", "stack-whole-words", "shrink-and-stack"].includes(String(presentation.textFitMode))) {
        invalid(`${path}.textFitMode`, "is not supported.");
      }
      if (!["skin", "left", "center", "right"].includes(String(presentation.textAlignment))) {
        invalid(`${path}.textAlignment`, "is not supported.");
      }
      for (const key of ["textOffsetX", "textOffsetY"] as const) requireFiniteNumber(presentation[key], `${path}.${key}`);
      if (requireFiniteNumber(presentation.minimumFontSize, `${path}.minimumFontSize`) <= 0) {
        invalid(`${path}.minimumFontSize`, "must be positive.");
      }
      if (presentation.textSizeOverride !== null && requireFiniteNumber(presentation.textSizeOverride, `${path}.textSizeOverride`) <= 0) {
        invalid(`${path}.textSizeOverride`, "must be null or positive.");
      }
      for (const key of ["allowLabelResize", "matchHitboxToSkin", "allowStretching", "highlightOnHover"] as const) {
        if (typeof presentation[key] !== "boolean") invalid(`${path}.${key}`, "must be boolean.");
      }
      const issues: ButtonStateValidationIssue[] = [];
      if (presentation.activationCycle !== undefined && presentation.activationCycle !== null) {
        validateJsonValue(presentation.activationCycle, `${path}.activationCycle`);
        validateButtonPlacementActivationCycle(presentation.activationCycle, `${path}.activationCycle`, issues);
      }
      if (presentation.visualStateMap !== undefined && presentation.visualStateMap !== null) {
        validateJsonValue(presentation.visualStateMap, `${path}.visualStateMap`);
        validateButtonVisualStateMap(presentation.visualStateMap, undefined, presentation.activationCycle,
          `${path}.visualStateMap`, issues);
      }
      if (issues.length) invalid(issues[0].path, issues[0].message);
    }
  }

  const fieldKinds = new Map<string, string>();
  if (layout.fields !== undefined) {
    if (!Array.isArray(layout.fields)) invalid("fields", "must be an array.");
    layout.fields.forEach((field, index) => {
      const { id, kind } = validateToolField(field, `fields.${index}`);
      const normalizedId = id.toLocaleLowerCase("en-US");
      if (fieldKinds.has(normalizedId)) invalid(`fields.${index}.id`, "must be unique.");
      fieldKinds.set(normalizedId, kind);
    });
    layout.fields.forEach((field, index) => {
      if (!isRecord(field) || field.kind !== "range" || typeof field.linkToggleField !== "string") return;
      if (fieldKinds.get(field.linkToggleField.toLocaleLowerCase("en-US")) !== "toggle") {
        invalid(`fields.${index}.linkToggleField`, `must name a toggle field, not '${field.linkToggleField}'.`);
      }
    });
  }

  if (layout.childBehaviors !== undefined) {
    if (!isRecord(layout.childBehaviors)) invalid("childBehaviors", "must be an object.");
    Object.entries(layout.childBehaviors).forEach(([slot, behavior]) => {
      if (!slot.trim()) invalid("childBehaviors", "cannot contain an empty slot.");
      validateBehavior(behavior, `childBehaviors.${slot}`, fieldKinds);
    });
  }

  if (layout.updatePolicy !== undefined) {
    if (!isRecord(layout.updatePolicy)) invalid("updatePolicy", "must be an object.");
    rejectUnknownKeys(layout.updatePolicy, ["appendMissingChildSlots"], "updatePolicy");
    validateOptionalBoolean(layout.updatePolicy, "appendMissingChildSlots", "updatePolicy");
  }
  if (layout.appearance !== undefined) validateAppearance(layout.appearance, childSlots);

  return layout;
}
