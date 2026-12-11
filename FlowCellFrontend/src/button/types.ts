export const BUTTON_STATE_SCHEMA_VERSION = 1 as const;
export const BUTTON_SKIN_COMPILER_VERSION = 1 as const;

export type ButtonId = string;
export type ButtonPlacementId = string;
export type ButtonSurfaceId = string;
export type ButtonSkinId = string;
export type ButtonPopoutUnitId = string;
export type ButtonFanSetupId = string;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export type ButtonRole =
  | "single-script"
  | "tool-set-owner"
  | "tool-set-child"
  | "panel-owner";

export type ButtonTextFitMode = "shrink" | "stack-whole-words" | "shrink-and-stack";
export type ButtonTextAlignment = "skin" | "left" | "center" | "right";
export type ButtonTextGlowMode = "hover" | "active" | "always";
/** Side of a Button's symbol bar (see skins/buttonSymbolBar.ts). */
export type ButtonSymbolBar = "left" | "right" | "under" | "over";
export type ButtonResizeAnchor = "top-left";
export type ButtonWindowFitMode = "surface" | "hitbox" | "visual";
export type ButtonSurfaceKind =
  | "main"
  | "panel"
  | "regular-popout"
  | "tool-set-popout"
  | "fan";

export interface ButtonRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ButtonDesktopBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type ButtonActivationAnimationPresetId = "plus-rise" | "star-wars-lightsaber";

export type ButtonAnimationFrequency =
  | { mode: "every-press" }
  | { mode: "every-n-presses"; presses: number }
  | { mode: "random-presses"; minimum: number; maximum: number };

/** Normalized playback time and opacity multiplier for one fade curve point. */
export interface ButtonAnimationFadePoint {
  time: number;
  opacity: number;
}

export interface ButtonActivationAnimation {
  presetId: ButtonActivationAnimationPresetId;
  desktopBounds: ButtonDesktopBounds;
  opacity?: number;
  frequency?: ButtonAnimationFrequency;
  fadeCurve?: ButtonAnimationFadePoint[];
}

export interface ButtonCoreMeasurement {
  width: number;
  height: number;
  visualOverflow: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
}

export interface ButtonVisualState {
  hovered: boolean;
  pressed: boolean;
  held: boolean;
  play: boolean;
  release: boolean;
  error: boolean;
}

export type ButtonActivationMode = "momentary" | "toggle" | "cycle";

export type ButtonCycleAdvanceTrigger = "press" | "hover" | "release";

export const BUTTON_PLACEMENT_CYCLE_MAX_STATES = 64 as const;

export type ButtonAppearanceTrigger =
  | "rest"
  | "hover"
  | "play"
  | "pressed"
  | "held"
  | "release"
  | "selected"
  | "disabled"
  | "error";

export type ButtonAppearanceLabelTrigger = Exclude<ButtonAppearanceTrigger, "rest">;

export type ButtonSkinVisualState =
  | "base"
  | "hover"
  | "play"
  | "pressed"
  | "held"
  | "release"
  | "disabled"
  | "error";

export interface ButtonActivationState {
  id: string;
  label: string;
  labelOverrides: Partial<Record<ButtonAppearanceLabelTrigger, string>>;
}

export interface ButtonActivationBehavior {
  mode: ButtonActivationMode;
  states: ButtonActivationState[];
}

export interface ButtonPlacementCycleState {
  id: string;
  label: string;
  advanceTrigger: ButtonCycleAdvanceTrigger;
  visualState: ButtonSkinVisualState;
  resultMatches?: JsonObject[];
}

export interface ButtonPlacementActivationCycle {
  states: ButtonPlacementCycleState[];
}

export type ButtonVisualStateMap = Record<
  string,
  Partial<Record<ButtonAppearanceTrigger, ButtonSkinVisualState>>
>;

export interface ButtonVisualMeasurement extends ButtonCoreMeasurement {
  state: ButtonVisualState;
}

export interface ButtonSourceIdentity {
  displayProgramName: string;
  displayPanelName: string;
  displayFileName: string;
  normalizedProgramName: string;
  normalizedPanelName: string;
  normalizedFileName: string;
}

export interface ButtonEventActionMetadata {
  type?: string;
  action?: string;
  data?: JsonValue;
}

export type ButtonEventMetadata = Record<string, ButtonEventActionMetadata>;

export interface PanelScriptExecutionTarget {
  kind: "panel-script";
  programName: string;
  panelName: string;
  fileName: string;
  events?: ButtonEventMetadata;
}

export interface ToolSetActionExecutionTarget {
  kind: "tool-set-action";
  programName: string;
  panelName: string;
  ownerFileName: string;
  command: string;
  payload?: JsonObject;
  events?: ButtonEventMetadata;
}

export interface CoreActionExecutionTarget {
  kind: "core-action";
  actionId: string;
  payload?: JsonObject;
  events?: ButtonEventMetadata;
}

export type ButtonExecutionTarget =
  | PanelScriptExecutionTarget
  | ToolSetActionExecutionTarget
  | CoreActionExecutionTarget;

export type ButtonPayloadTemplateValue =
  | JsonPrimitive
  | ButtonPayloadTemplateValue[]
  | { [key: string]: ButtonPayloadTemplateValue }
  | { $field: string };

export type ButtonPayloadTemplate = Record<string, ButtonPayloadTemplateValue>;

export interface ButtonToolSetChildBehavior {
  toggleFields?: string[];
  fieldPatch?: Record<string, JsonValue>;
  activationPatch?: Record<string, JsonValue>;
  activateField?: string;
  inlineEditField?: string;
  selectField?: string;
  labelField?: string;
  execute?: boolean;
  payloadTemplate?: ButtonPayloadTemplate;
}

export interface ButtonRecord {
  id: ButtonId;
  role: ButtonRole;
  sourceIdentity: ButtonSourceIdentity | null;
  label: string;
  tooltip: string;
  executionTarget: ButtonExecutionTarget | null;
  defaultSkinId: ButtonSkinId;
  defaultTextFitMode: ButtonTextFitMode;
  disabled: boolean;
  activationAnimation: ButtonActivationAnimation | null;
  activationBehavior: ButtonActivationBehavior | null;
  toolSetParentId: ButtonId | null;
  toolSetBehavior: ButtonToolSetChildBehavior | null;
  metadata: JsonObject;
}

export interface ButtonPlacement extends ButtonRect {
  id: ButtonPlacementId;
  buttonId: ButtonId;
  surfaceId: ButtonSurfaceId;
  zIndex: number;
  skinOverrideId: ButtonSkinId | null;
  textFitMode: ButtonTextFitMode;
  textAlignment: ButtonTextAlignment;
  textOffsetX: number;
  textOffsetY: number;
  /** Optional host-owned light on the rendered text or symbol. Absent or null is off. */
  textGlow?: ButtonTextGlowMode | null;
  /** Strength along the glow's trail, start to end. Absent or null fades evenly from full to nothing. */
  textGlowCurve?: ProgramPopoutGradientCurvePoint[] | null;
  /** Optional straight bar beside or across the text, such as an axis mark. Absent or null is none. */
  symbolBar?: ButtonSymbolBar | null;
  minimumFontSize: number;
  textSizeOverride: number | null;
  allowLabelResize: boolean;
  matchHitboxToSkin: boolean;
  allowStretching: boolean;
  highlightOnHover: boolean;
  resizeAnchor: ButtonResizeAnchor;
  activationCycle: ButtonPlacementActivationCycle | null;
  visualStateMap: ButtonVisualStateMap | null;
  /** Private presentation for this occurrence; execution and ownership stay on the Button. */
  presentationOverride?: Partial<Pick<ButtonRecord,
    "label" | "tooltip" | "defaultTextFitMode" | "activationAnimation" | "activationBehavior">>;
}

/**
 * Host-owned appearance layered over an assigned Button skin by the Theme
 * Editor. Null highlight values inherit from the assigned skin (and then the
 * legacy placement fallback), so untouched Theme controls never rewrite a
 * skin's authored behavior or source.
 */
export interface ButtonThemeOverride {
  colors: Record<string, string>;
  hoverEnabled: boolean | null;
  activeEnabled: boolean | null;
  hoverColor: string | null;
  activeColor: string | null;
  /** @deprecated Compatibility fallback for the original combined Highlight Amount control. */
  highlightAmount?: number | null;
  /** Optional for compatibility with Button state and Theme files saved before these controls existed. */
  hoverHighlightAmount?: number | null;
  activeHighlightAmount?: number | null;
  hoverGlowAmount?: number | null;
  activeGlowAmount?: number | null;
  idleEnabled?: boolean;
  idleColor?: string;
  idleHighlightAmount?: number;
  idleGlowAmount?: number;
}

/**
 * One point of a gradient curve in the unit box: x is the position along the gradient
 * direction and y the progress through the ordered stops. Aligned/free points carry
 * their own relative Bezier handles; auto/corner handles are derived from neighbors.
 */
export interface ProgramPopoutGradientCurvePoint {
  x: number;
  y: number;
  mode: "auto" | "corner" | "aligned" | "free";
  inX?: number;
  inY?: number;
  outX?: number;
  outY?: number;
}

/** Program-owned appearance shared by every popped instance, independent of its tools. */
export interface ProgramPopoutThemeSettings {
  version: 1;
  colors: string[];
  spread: number;
  scatter: number;
  seed: number;
  screenTopToBottom: boolean;
  /** Fill direction in degrees: 0 runs top-to-bottom, 90 left-to-right. Absent means 0. */
  angle?: number;
  /** Fill position-to-stop mapping. Absent means linear. */
  curve?: ProgramPopoutGradientCurvePoint[];
  textColor: string;
  /** Ordered text gradient stops. Absent means the solid textColor. */
  textColors?: string[];
  textAngle?: number;
  textCurve?: ProgramPopoutGradientCurvePoint[];
  textScreenTopToBottom?: boolean;
  /** Regular Highlight spatial multiplier, also used while hovered. Absent means full strength. */
  highlightCurve?: ProgramPopoutGradientCurvePoint[];
  /** Active Highlight multiplier. Absent inherits the legacy shared highlightCurve. */
  activeHighlightCurve?: ProgramPopoutGradientCurvePoint[];
  highlightAngle?: number;
  highlightScreenTopToBottom?: boolean;
  /** Regular Glow multiplier. Absent means full strength. */
  glowCurve?: ProgramPopoutGradientCurvePoint[];
  /** State Glow multipliers. Absent inherit the legacy shared glowCurve. */
  hoverGlowCurve?: ProgramPopoutGradientCurvePoint[];
  activeGlowCurve?: ProgramPopoutGradientCurvePoint[];
  glowAngle?: number;
  glowScreenTopToBottom?: boolean;
  hoverEnabled: boolean;
  activeEnabled: boolean;
  hoverColor: string;
  activeColor: string;
  hoverHighlightAmount: number;
  activeHighlightAmount: number;
  hoverGlowAmount: number;
  activeGlowAmount: number;
  /** Optional idle-only effects; older packages leave these disabled. */
  idleEnabled?: boolean;
  idleColor?: string;
  idleHighlightAmount?: number;
  idleGlowAmount?: number;
}

export interface ProgramPopoutColorOverride {
  surface?: string;
  text?: string;
}

export interface ProgramPopoutColorOverrideRevision {
  surface: number;
  text: number;
}

export interface ButtonSurface {
  id: ButtonSurfaceId;
  name: string;
  kind: ButtonSurfaceKind;
  width: number;
  height: number;
  placementIds: ButtonPlacementId[];
  visualOverflowAllowance: number;
  uniformButtonSize: Pick<ButtonRect, "width" | "height"> | null;
}

export type ButtonSkinSectionName =
  | "structure"
  | "keyframes"
  | "base"
  | "hover"
  | "play"
  | "pressed"
  | "held"
  | "release"
  | "disabled"
  | "error";

export interface ButtonSkinCompileCache {
  compilerVersion: typeof BUTTON_SKIN_COMPILER_VERSION;
  sourceFingerprint: string;
}

export interface ButtonSkin {
  id: ButtonSkinId;
  name: string;
  structure: string;
  keyframes: string;
  base: string;
  hover: string;
  play: string;
  pressed: string;
  held: string;
  release: string;
  disabled: string;
  error: string;
  metadata: JsonObject;
  compileCache: ButtonSkinCompileCache | null;
}

export type ButtonPopoutOpenRule = "toggle" | "click" | "hover" | "manual";
export type ButtonPopoutCloseRule = "toggle" | "escape" | "hover-out" | "manual";
export type ButtonPopoutInteractionMode = "pop" | "fan";

export interface ButtonToolFieldOption {
  id: string;
  label: string;
  value: JsonPrimitive;
}

export type ButtonToolFieldServiceTarget = ToolSetActionExecutionTarget | CoreActionExecutionTarget;

interface ButtonToolFieldBase extends ButtonRect {
  id: string;
  label: string;
  payloadKey: string;
  zIndex: number;
  hidden?: boolean;
  disabled?: boolean;
  /** "input" (range fields only) also commits while the slider is being dragged. */
  serviceTrigger?: "change" | "activate" | "input";
  serviceTarget?: ButtonToolFieldServiceTarget;
}

export interface ButtonTextToolField extends ButtonToolFieldBase {
  kind: "text";
  defaultValue: string;
  placeholder?: string;
}

export interface ButtonNumberToolField extends ButtonToolFieldBase {
  kind: "number";
  defaultValue: number;
  minimum?: number;
  maximum?: number;
  step?: number;
}

export interface ButtonRangeToolField extends ButtonToolFieldBase {
  kind: "range";
  defaultValue: number;
  minimum: number;
  maximum: number;
  step?: number;
  /** While this toggle field is true, dragging moves every range field sharing it by the same amount. */
  linkToggleField?: string;
  /** Readout text; "{value}" is replaced with the current value. */
  format?: string;
}

export interface ButtonSelectToolField extends ButtonToolFieldBase {
  kind: "select";
  defaultValue: JsonPrimitive;
  options: ButtonToolFieldOption[];
}

export interface ButtonToggleToolField extends ButtonToolFieldBase {
  kind: "toggle";
  defaultValue: boolean;
}

export interface ButtonPathToolField extends ButtonToolFieldBase {
  kind: "path";
  defaultValue: string;
  pathKind: "file" | "folder";
  filter?: string;
}

export interface ButtonColorToolField extends ButtonToolFieldBase {
  kind: "color";
  defaultValue: string;
}

export interface ButtonDisplayToolField extends ButtonToolFieldBase {
  kind: "display";
  defaultValue: string | number | boolean | null;
  format?: string;
}

export type ButtonToolField =
  | ButtonTextToolField
  | ButtonNumberToolField
  | ButtonRangeToolField
  | ButtonSelectToolField
  | ButtonToggleToolField
  | ButtonPathToolField
  | ButtonColorToolField
  | ButtonDisplayToolField;

interface ButtonPopoutUnitBase {
  closeControlOffset?: { x: number; y: number };
  fanAnimation?: ButtonFanAnimationSettings;
  id: ButtonPopoutUnitId;
  name: string;
  surfaceId: ButtonSurfaceId;
  canonicalBounds: ButtonRect;
  desktopBounds: ButtonDesktopBounds | null;
  desktopBoundsFitMode?: ButtonWindowFitMode;
  desktopBoundsEnvelope?: ButtonRect;
  openRule: ButtonPopoutOpenRule;
  closeRule: ButtonPopoutCloseRule;
  interactionMode?: ButtonPopoutInteractionMode;
  ownerPlacementId?: ButtonPlacementId | null;
  transparency: number;
  pinnedDefault: boolean;
  windowFitMode?: ButtonWindowFitMode;
}

export interface RegularButtonPopoutUnit extends ButtonPopoutUnitBase {
  kind: "regular";
  automaticLayout?: boolean;
  ownerButtonId?: ButtonId | null;
  memberPlacementIds: ButtonPlacementId[];
  memberSourceIdentities: ButtonSourceIdentity[];
  selectionKey: string;
}

export interface ToolSetButtonPopoutUnit extends ButtonPopoutUnitBase {
  kind: "tool-set";
  /** User-saved arrangement; the package-owned original remains unchanged. */
  templateUnitId?: string;
  ownerButtonId: ButtonId;
  childButtonIds: ButtonId[];
  childPlacementIds: ButtonPlacementId[];
  fields: ButtonToolField[];
}

export type ButtonPopoutUnit = RegularButtonPopoutUnit | ToolSetButtonPopoutUnit;

export interface ButtonFanAnimationSettings {
  durationMs: number;
  easing: string;
  staggerMs: number;
  spinEnabled: boolean;
}

export interface ButtonFanSetup {
  closeControlOffset?: { x: number; y: number };
  id: ButtonFanSetupId;
  name: string;
  programName: string;
  panelName: string;
  panelOwnerButtonId: ButtonId;
  fanMemberButtonIds: ButtonId[];
  selectedToolSetOwnerButtonIds: ButtonId[];
  fanSurfaceId: ButtonSurfaceId;
  fanMemberPlacementIds: ButtonPlacementId[];
  toolSetOwnerAnchors: Record<ButtonId, ButtonDesktopBounds>;
  // Physical desktop pixels captured when the user drags the collapsed fan
  // window; absent until the fan has been anchored for the first time.
  collapsedPanelOwnerBounds?: ButtonDesktopBounds;
  collapsedBoundsFitMode?: ButtonWindowFitMode;
  collapsedBoundsEnvelope?: ButtonRect;
  openRule: ButtonPopoutOpenRule;
  closeRule: ButtonPopoutCloseRule;
  pinnedDefault: boolean;
  animation: ButtonFanAnimationSettings;
  windowFitMode?: ButtonWindowFitMode;
}

export interface ButtonDocumentSettings {
  gridSize: number;
  snapTolerance: number;
  buttonSpacingMm: number;
  defaultGap: number;
  defaultSurfacePadding: number;
  defaultSkinId: ButtonSkinId;
  defaultMinimumFontSize: number;
  allowSurfaceAutoExpansion: boolean;
}

export interface ButtonStateDocument {
  schemaVersion: typeof BUTTON_STATE_SCHEMA_VERSION;
  revision: number;
  buttons: Record<ButtonId, ButtonRecord>;
  placements: Record<ButtonPlacementId, ButtonPlacement>;
  surfaces: Record<ButtonSurfaceId, ButtonSurface>;
  skins: Record<ButtonSkinId, ButtonSkin>;
  popoutUnits: Record<ButtonPopoutUnitId, ButtonPopoutUnit>;
  fanSetups: Record<ButtonFanSetupId, ButtonFanSetup>;
  themeOverrides?: Record<ButtonPlacementId, ButtonThemeOverride>;
  programPopoutThemes?: Record<string, ProgramPopoutThemeSettings>;
  programPopoutColorOverrides?: Record<ButtonPlacementId, ProgramPopoutColorOverride>;
  /** Unchecked Theme targets retain their resolved appearance until explicitly re-enabled. */
  programPopoutThemeLocks?: Record<ButtonPlacementId, ButtonThemeOverride>;
  programPopoutColorOverrideRevisions?: Record<string, ProgramPopoutColorOverrideRevision>;
  settings: ButtonDocumentSettings;
}

export type ButtonEditorMode = "run" | "edit";
