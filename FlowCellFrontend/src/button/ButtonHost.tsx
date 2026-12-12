import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState
} from "react";
import { flushSync } from "react-dom";
import { resolveButtonPlacementPresentation } from "./state/buttonPresentation.js";
import type {
  ButtonCoreMeasurement,
  ButtonCycleAdvanceTrigger,
  ButtonEditorMode,
  ButtonPlacement,
  ButtonRecord,
  ButtonSelectToolField,
  ButtonSkin,
  ButtonThemeOverride,
  ButtonSkinVisualState,
  ButtonToolField,
  ButtonVisualMeasurement,
  ButtonVisualState,
  JsonValue
} from "./types";
import { ButtonSkinRenderer } from "./skins/ButtonSkinRenderer";
import { readButtonSkinHighlightOnActive } from "./skins/buttonSkinColors";
import { useButtonSkinFamily } from "./skins/useButtonSkinFamily";
import { isBundledMainKeyDefaultSkin } from "./skins/mainKeyButtonSkin";
import { useMainKeyMaterial } from "./skins/useMainKeyMaterial";
import { renderedKeyGroup } from "./skins/renderedKeyTwin";
import { ButtonSelectFieldFanout } from "./ButtonSelectFieldFanout";
import {
  executeButtonRecord,
  resolveButtonPressEventPlan,
  type ButtonExecutionResult
} from "./runtime/ButtonRuntimeAdapter";
import { notifyButtonActivationEffect } from "./runtime/buttonActivationEffects";
import {
  BUTTON_SKIN_VISUAL_STATES,
  getButtonActivationStateCount,
  getButtonPlacementActivationStateCount,
  resolveButtonAppearance
} from "./runtime/buttonActivationState";
import {
  advanceButtonActivationState,
  subscribeButtonActivationState,
  triggerButtonActivationState
} from "./runtime/ButtonActivationStateBus";
import { buttonPlacementActivationCycleUsesResultMatches } from "./runtime/buttonActivationResultSync";
import { isButtonWindowGeometryTransitionActive } from "./windows/buttonWindowGeometryTransition";
import { isNativeButtonHoverManaged } from "./windows/nativeButtonHover";
import { showButtonInputsContextMenu } from "./runtime/buttonInputs";
import { captureInstalledPageAnchor } from "./runtime/installedPageAnchor";

export interface ButtonHostProps {
  button: ButtonRecord;
  placement: ButtonPlacement;
  skin: ButtonSkin;
  themeOverride?: ButtonThemeOverride;
  mode?: ButtonEditorMode;
  selected?: boolean;
  selectionOnly?: boolean;
  constrained?: boolean;
  fields?: readonly ButtonToolField[];
  fieldValues?: Readonly<Record<string, JsonValue>>;
  onFieldPatch?: (
    patch: Readonly<Record<string, JsonValue>>,
    nextValues: Readonly<Record<string, JsonValue>>
  ) => void;
  onFieldActivate?: (
    field: ButtonToolField,
    currentValue: JsonValue
  ) => Promise<JsonValue | undefined>;
  onRequestInlineEditorFocus?: () => void | Promise<void>;
  onSelectExpandedChange?: (expanded: boolean) => void;
  onSelect?: (event: PointerEvent | KeyboardEvent) => void;
  onActivate?: (button: ButtonRecord, event: PointerEvent | KeyboardEvent) => void | Promise<void>;
  onDoubleActivate?: (button: ButtonRecord, event: MouseEvent) => void | Promise<void>;
  onRequestContextMenu?: (button: ButtonRecord, event: MouseEvent) => void;
  onHoverStart?: (button: ButtonRecord, event: PointerEvent) => void;
  onHoverEnd?: (button: ButtonRecord, event: PointerEvent) => void;
  onHoverCancel?: (button: ButtonRecord, event: PointerEvent) => void;
  onExecutionResult?: (result: ButtonExecutionResult) => void;
  familySkinCentering?: "both" | "vertical";
  /**
   * Draw-time skin swap (the Main page paints its keys in the active Main look and claims their pictures).
   * It runs after the family choice and never changes which skin is assigned, how the Button is sized and
   * centered, or what is saved. Without it, Main keys follow the Main page's look and pictures.
   */
  renderSkin?: (skin: ButtonSkin) => ButtonSkin;
  /** Draw-time restyle after the Main look is painted (Main's window controls show their 24 px white symbol). */
  finishSkin?: (skin: ButtonSkin) => ButtonSkin;
  onMeasurement?: (measurement: ButtonCoreMeasurement) => void;
  onVisualMeasurement?: (measurement: ButtonVisualMeasurement) => void;
  visualMeasurementSamplingKey?: string | number;
  onPrepareVisualStateChange?: (state: ButtonVisualState) => void | Promise<void>;
  onVisualStateChange?: (state: ButtonVisualState) => void;
  onNaturalMeasurement?: (measurement: ButtonCoreMeasurement) => void;
}

const HOLD_MS = 400;
const RELEASE_MS = 140;
const SELECT_HOVER_HANDOFF_MS = 140;
const ERROR_MS = 1800;
const PLAY_SAFETY_MS = 15_000;
let buttonHostInteractionSequence = 0;

function nextButtonHostInteractionId(placementId: string): string {
  buttonHostInteractionSequence += 1;
  const uniquePart = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}:${buttonHostInteractionSequence}`;
  return `${placementId}:${uniquePart}`;
}

function eventTargetsInlineEditor(event: Event): boolean {
  return event.composedPath().some(
    (target) => target instanceof Element && target.hasAttribute("data-button-inline-editor")
  );
}

function deepestActiveElement(): Element | null {
  let activeElement = document.activeElement;
  while (activeElement?.shadowRoot?.activeElement) {
    activeElement = activeElement.shadowRoot.activeElement;
  }
  return activeElement;
}

function commitActiveInlineEditorBeforeButtonPress(): void {
  const activeElement = deepestActiveElement();
  if (
    !(activeElement instanceof HTMLElement) ||
    !activeElement.hasAttribute("data-button-inline-editor")
  ) return;
  flushSync(() => activeElement.blur());
}

function selectInlineEditorContents(element: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}

function focusAndSelectInlineEditor(element: HTMLElement): void {
  element.focus({ preventScroll: true });
  selectInlineEditorContents(element);
}

function isButtonSelectValue(
  value: JsonValue | undefined
): value is ButtonSelectToolField["defaultValue"] {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

export function ButtonHost({
  button: canonicalButton,
  placement,
  skin: assignedSkin,
  themeOverride,
  mode = "run",
  selected = false,
  selectionOnly = false,
  constrained = true,
  fields,
  fieldValues,
  onFieldPatch,
  onFieldActivate,
  onRequestInlineEditorFocus,
  onSelectExpandedChange,
  onSelect,
  onActivate,
  onDoubleActivate,
  onRequestContextMenu,
  onHoverStart,
  onHoverEnd,
  onHoverCancel,
  onExecutionResult,
  familySkinCentering = "both",
  renderSkin,
  finishSkin,
  onMeasurement,
  onVisualMeasurement,
  visualMeasurementSamplingKey,
  onPrepareVisualStateChange,
  onVisualStateChange,
  onNaturalMeasurement
}: ButtonHostProps) {
  const button = useMemo(() => resolveButtonPlacementPresentation(canonicalButton, placement), [canonicalButton, placement]);
  const bundledMainHeader = isBundledMainKeyDefaultSkin(assignedSkin) &&
    button.metadata.mainPageControl === true && button.metadata.mainPageSection === "Header Buttons" &&
    !placement.matchHitboxToSkin;
  const skin = useButtonSkinFamily(assignedSkin, placement.id, button.label,
    bundledMainHeader ? placement.width : undefined, placement.textSizeOverride ?? undefined);
  // A different authored width must fit inside the saved placement, including in uniform rows.
  const skinPlacement = useMemo(() => skin === assignedSkin || placement.matchHitboxToSkin || bundledMainHeader
    ? placement
    : { ...placement, matchHitboxToSkin: true }, [assignedSkin, placement, skin, bundledMainHeader]);
  const [coreElement, setCoreElement] = useState<HTMLElement | SVGElement | null>(null);
  const [labelElement, setLabelElement] = useState<HTMLElement | SVGElement | null>(null);
  const [shadowRoot, setShadowRoot] = useState<ShadowRoot | null>(null);
  const [hovered, setHovered] = useState(false);
  // Every window paints Main keys in the active Main look with the picture the Main page drew. Only a
  // Button that draws a Main key asks for that look, so other windows never load its pictures.
  const drawsMainKey = useMemo(() => !renderSkin && renderedKeyGroup(skin) !== null, [renderSkin, skin]);
  const followMainLook = useMainKeyMaterial(drawsMainKey ? { id: canonicalButton.id, follow: true } : undefined);
  const paintSkin = renderSkin ?? followMainLook;
  const drawnSkin = useMemo(() => {
    const painted = paintSkin ? paintSkin(skin) : skin;
    return finishSkin ? finishSkin(painted) : painted;
  }, [finishSkin, paintSkin, skin]);
  const [pressed, setPressed] = useState(false);
  const [held, setHeld] = useState(false);
  const [play, setPlay] = useState(false);
  const [release, setRelease] = useState(false);
  const [error, setError] = useState(false);
  const [selectExpanded, setSelectExpanded] = useState(false);
  const [selectPinned, setSelectPinned] = useState(false);
  const [selectActiveIndex, setSelectActiveIndex] = useState(0);
  const selectListboxId = useId();
  const [activationStateIndex, setActivationStateIndex] = useState(0);
  const activationStateIndexRef = useRef(activationStateIndex);
  activationStateIndexRef.current = activationStateIndex;
  const activationCycle = placement.activationCycle && placement.activationCycle.states.length >= 2
    ? placement.activationCycle
    : null;
  const inlineEditFieldId = button.toolSetBehavior?.inlineEditField;
  const inlineEditField = fields?.find((field) => (
    field.id === inlineEditFieldId && (field.kind === "number" || field.kind === "text")
  ));
  const inlineEditValue = inlineEditField
    ? fieldValues?.[inlineEditField.id] ?? inlineEditField.defaultValue
    : undefined;
  const hasSelectBehavior = Boolean(
    button.toolSetBehavior && Object.hasOwn(button.toolSetBehavior, "selectField")
  );
  const rawSelectFieldId = button.toolSetBehavior?.selectField;
  const selectFieldId = typeof rawSelectFieldId === "string" ? rawSelectFieldId.trim() : undefined;
  const selectField = fields?.find((field): field is ButtonSelectToolField => (
    field.id === selectFieldId && field.kind === "select"
  ));
  const rawSelectValue = selectField ? fieldValues?.[selectField.id] : undefined;
  const selectValue = selectField
    ? isButtonSelectValue(rawSelectValue) ? rawSelectValue : selectField.defaultValue
    : undefined;
  const matchedSelectOptionIndex = selectField
    ? selectField.options.findIndex((option) => Object.is(option.value, selectValue))
    : -1;
  const selectedSelectOptionIndex = Math.max(0, matchedSelectOptionIndex);
  const selectedSelectOption = matchedSelectOptionIndex >= 0
    ? selectField?.options[matchedSelectOptionIndex]
    : undefined;
  const interactionDisabled = button.disabled || (
    hasSelectBehavior && (!selectField || Boolean(selectField.disabled))
  );
  const activationStateCount = activationCycle
    ? getButtonPlacementActivationStateCount(activationCycle)
    : getButtonActivationStateCount(button.activationBehavior);
  const activationStateKey = activationCycle || placement.presentationOverride?.activationBehavior ? placement.id : button.id;
  const activationStateKeyRef = useRef(activationStateKey);
  activationStateKeyRef.current = activationStateKey;
  const authoredVisualStates = useMemo(() => new Set<ButtonSkinVisualState>(
    BUTTON_SKIN_VISUAL_STATES.filter((visualState) => (
      visualState === "base" || Boolean(skin[visualState].trim())
    ))
  ), [skin]);
  // An active Button whose highlight shows is marked by that highlight alone, so it rests and its
  // face and text still move on hover and press. Without a visible highlight (or with an authored
  // selected mapping) the Button keeps latching into its pressed look while selected.
  const activeHighlightShown = mode === "run" && selected &&
    Boolean(themeOverride?.activeEnabled ?? readButtonSkinHighlightOnActive(drawnSkin) ?? false);
  const selectedMappedExplicitly = Boolean(placement.visualStateMap &&
    Object.values(placement.visualStateMap).some((map) => map.selected !== undefined));
  const latchedSelected = selected && (!activeHighlightShown || selectedMappedExplicitly);
  const visualPressed = pressed || latchedSelected;
  const visualRelease = latchedSelected ? false : release;
  const rawVisualState: ButtonVisualState = {
    hovered,
    pressed: visualPressed,
    held,
    play,
    release: visualRelease,
    error
  };
  const resolvedAppearance = resolveButtonAppearance({
    buttonLabel: button.label,
    activationBehavior: button.activationBehavior,
    activationCycle,
    activeStateIndex: activationStateIndex,
    visualStateMap: placement.visualStateMap,
    authoredVisualStates,
    appearance: {
      hovered,
      pressed,
      held,
      play,
      release,
      selected: latchedSelected,
      disabled: interactionDisabled,
      error
    }
  });
  const labelField = fields?.find((field) => field.id === button.toolSetBehavior?.labelField);
  const renderedLabel = inlineEditField
    ? String(inlineEditValue ?? "")
    : selectField
      ? selectedSelectOption?.label ?? String(selectValue ?? "")
      : labelField
        ? String(fieldValues?.[labelField.id] ?? labelField.defaultValue ?? "")
        : resolvedAppearance.label;
  const pointerActiveRef = useRef(false);
  const hoverActiveRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdPageRef = useRef(false);
  const holdDispatchedRef = useRef(false);
  const holdCancelledRef = useRef(false);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const releaseTimerRef = useRef<number | null>(null);
  const selectCloseTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const playTimerRef = useRef<number | null>(null);
  const playVisualAvailableRef = useRef(true);
  const playRequestedRef = useRef(false);
  const playActiveRef = useRef(false);
  const animationCountRef = useRef(0);
  const animationStartedRef = useRef(false);
  const playVisualProbeGenerationRef = useRef(0);
  const pressEventPlanRef = useRef<ReturnType<typeof resolveButtonPressEventPlan> | null>(null);
  const pressActivationInteractionIdRef = useRef<string | null>(null);
  const eventQueueRef = useRef<Promise<void>>(Promise.resolve());
  const activationTriggerQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingHoverLeaveRef = useRef(false);
  const syntheticHoverSessionRef = useRef(false);
  const inlineEditorElementRef = useRef<HTMLElement | null>(null);
  const selectExpandedRef = useRef(selectExpanded);
  const selectPinnedRef = useRef(selectPinned);
  const selectActiveIndexRef = useRef(selectActiveIndex);
  const selectFieldRef = useRef(selectField);
  const selectedSelectOptionIndexRef = useRef(selectedSelectOptionIndex);
  const fieldValuesRef = useRef(fieldValues);
  // Volatile inputs flow through refs so the pointer/keyboard listeners stay
  // attached across re-renders; detaching mid-hover fakes a hoverLeave and
  // strands the hover state.
  const modeRef = useRef(mode);
  const selectionOnlyRef = useRef(selectionOnly);
  const buttonRef = useRef(button);
  const placementRef = useRef(placement);
  const onSelectRef = useRef(onSelect);
  const onDoubleActivateRef = useRef(onDoubleActivate);
  const onRequestContextMenuRef = useRef(onRequestContextMenu);
  const onRequestInlineEditorFocusRef = useRef(onRequestInlineEditorFocus);
  const onSelectExpandedChangeRef = useRef(onSelectExpandedChange);
  const onFieldPatchRef = useRef(onFieldPatch);
  const onHoverStartRef = useRef(onHoverStart);
  const onHoverEndRef = useRef(onHoverEnd);
  const onHoverCancelRef = useRef(onHoverCancel);
  const onVisualStateChangeRef = useRef(onVisualStateChange);
  const requestActivationTriggerRef = useRef((
    _trigger: ButtonCycleAdvanceTrigger,
    _interactionId: string,
    _allowSelectionOnlyTrigger = false
  ) => {});
  modeRef.current = mode;
  buttonRef.current = button;
  placementRef.current = placement;
  onSelectRef.current = onSelect;
  onDoubleActivateRef.current = onDoubleActivate;
  onRequestContextMenuRef.current = onRequestContextMenu;
  onRequestInlineEditorFocusRef.current = onRequestInlineEditorFocus;
  onSelectExpandedChangeRef.current = onSelectExpandedChange;
  onFieldPatchRef.current = onFieldPatch;
  onHoverStartRef.current = onHoverStart;
  onHoverEndRef.current = onHoverEnd;
  onHoverCancelRef.current = onHoverCancel;
  onVisualStateChangeRef.current = onVisualStateChange;
  selectExpandedRef.current = selectExpanded;
  selectPinnedRef.current = selectPinned;
  selectActiveIndexRef.current = selectActiveIndex;
  selectFieldRef.current = selectField;
  selectedSelectOptionIndexRef.current = selectedSelectOptionIndex;
  fieldValuesRef.current = fieldValues;
  requestActivationTriggerRef.current = (trigger, interactionId, allowSelectionOnlyTrigger = false) => {
    const currentPlacement = placementRef.current;
    const cycle = currentPlacement.activationCycle;
    if (
      modeRef.current !== "run" ||
      (selectionOnlyRef.current && trigger !== "hover" && !allowSelectionOnlyTrigger) ||
      buttonRef.current.disabled ||
      Boolean(
        buttonRef.current.toolSetBehavior &&
        Object.hasOwn(buttonRef.current.toolSetBehavior, "selectField")
      ) ||
      !cycle ||
      cycle.states.length < 2 ||
      buttonPlacementActivationCycleUsesResultMatches(cycle)
    ) return;
    const invoke = () => triggerButtonActivationState(
      currentPlacement.id,
      cycle.states.map((state) => state.advanceTrigger),
      trigger,
      interactionId
    );
    const previous = activationTriggerQueueRef.current;
    const queued = previous.then(invoke, invoke);
    activationTriggerQueueRef.current = queued;
    void queued.catch((triggerError) => {
      console.error(`Button '${buttonRef.current.label}' could not advance its placement cycle.`, triggerError);
    });
  };
  const appliedVisualStateRef = useRef<ButtonVisualState>(rawVisualState);
  playVisualAvailableRef.current = !activationCycle || authoredVisualStates.has("play");

  useEffect(() => {
    if (activationStateCount <= 1) {
      setActivationStateIndex(0);
      return;
    }
    let disposed = false;
    let unsubscribe: (() => void) | null = null;
    void subscribeButtonActivationState(
      activationStateKey,
      activationStateCount,
      (index) => {
        if (disposed) return;
        if (index === activationStateIndexRef.current) return;
        activationStateIndexRef.current = index;
        setActivationStateIndex(index);
      }
    ).then((nextUnsubscribe) => {
      if (disposed) nextUnsubscribe();
      else unsubscribe = nextUnsubscribe;
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [activationStateCount, activationStateKey]);

  const clearTimer = (timer: { current: number | null }) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const cancelSelectClose = useCallback(() => {
    if (selectCloseTimerRef.current !== null) {
      window.clearTimeout(selectCloseTimerRef.current);
      selectCloseTimerRef.current = null;
    }
  }, []);

  const setSelectActive = useCallback((index: number) => {
    const optionCount = selectFieldRef.current?.options.length ?? 0;
    if (optionCount <= 0) return;
    const nextIndex = Math.max(0, Math.min(optionCount - 1, index));
    selectActiveIndexRef.current = nextIndex;
    setSelectActiveIndex(nextIndex);
  }, []);

  const closeSelectFanout = useCallback(() => {
    cancelSelectClose();
    selectExpandedRef.current = false;
    selectPinnedRef.current = false;
    setSelectExpanded(false);
    setSelectPinned(false);
  }, [cancelSelectClose]);

  const openSelectFanout = useCallback((pinned: boolean) => {
    const field = selectFieldRef.current;
    if (
      modeRef.current !== "run" ||
      buttonRef.current.disabled ||
      field?.disabled ||
      !field ||
      field.options.length <= 0
    ) return;
    cancelSelectClose();
    if (!selectExpandedRef.current) {
      setSelectActive(selectedSelectOptionIndexRef.current);
    }
    selectExpandedRef.current = true;
    setSelectExpanded(true);
    if (pinned) {
      selectPinnedRef.current = true;
      setSelectPinned(true);
    }
  }, [cancelSelectClose, setSelectActive]);

  const toggleSelectPinned = useCallback(() => {
    if (selectExpandedRef.current && selectPinnedRef.current) {
      closeSelectFanout();
      return;
    }
    openSelectFanout(true);
  }, [closeSelectFanout, openSelectFanout]);

  const scheduleSelectClose = useCallback(() => {
    cancelSelectClose();
    if (!selectExpandedRef.current || selectPinnedRef.current) return;
    selectCloseTimerRef.current = window.setTimeout(() => {
      selectCloseTimerRef.current = null;
      if (!selectPinnedRef.current) closeSelectFanout();
    }, SELECT_HOVER_HANDOFF_MS);
  }, [cancelSelectClose, closeSelectFanout]);

  const chooseSelectOption = useCallback((index: number) => {
    const field = selectFieldRef.current;
    const option = field?.options[index];
    if (!field || !option || field.disabled || buttonRef.current.disabled) return;
    const nextValues = {
      ...(fieldValuesRef.current ?? {}),
      [field.id]: option.value
    };
    onFieldPatchRef.current?.({ [field.id]: option.value }, nextValues);
    closeSelectFanout();
  }, [closeSelectFanout]);

  const moveSelectActive = useCallback((direction: "previous" | "next" | "first" | "last") => {
    const field = selectFieldRef.current;
    const optionCount = field?.options.length ?? 0;
    if (optionCount <= 0) return;
    const wasExpanded = selectExpandedRef.current;
    const currentIndex = wasExpanded
      ? selectActiveIndexRef.current
      : selectedSelectOptionIndexRef.current;
    openSelectFanout(true);
    const nextIndex = direction === "first"
      ? 0
      : direction === "last"
        ? optionCount - 1
        : direction === "next"
          ? (currentIndex + 1) % optionCount
          : (currentIndex - 1 + optionCount) % optionCount;
    setSelectActive(nextIndex);
  }, [openSelectFanout, setSelectActive]);

  useEffect(() => {
    onSelectExpandedChangeRef.current?.(selectExpanded);
  }, [selectExpanded]);

  useEffect(() => {
    if (!selectField || mode !== "run" || interactionDisabled) {
      closeSelectFanout();
    }
  }, [closeSelectFanout, interactionDisabled, mode, selectField]);

  useEffect(() => {
    const optionCount = selectField?.options.length ?? 0;
    if (!selectExpandedRef.current) {
      setSelectActive(selectedSelectOptionIndex);
    } else if (optionCount > 0 && selectActiveIndexRef.current >= optionCount) {
      setSelectActive(optionCount - 1);
    }
  }, [selectField?.options.length, selectedSelectOptionIndex, setSelectActive]);

  useEffect(() => {
    if (!selectExpanded) return;
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeSelectFanout();
    };
    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => document.removeEventListener("keydown", handleDocumentKeyDown, true);
  }, [closeSelectFanout, selectExpanded]);

  const finishPlay = useCallback(() => {
    playRequestedRef.current = false;
    playActiveRef.current = false;
    playVisualProbeGenerationRef.current += 1;
    clearTimer(playTimerRef);
    animationCountRef.current = 0;
    animationStartedRef.current = false;
    setPlay(false);
  }, []);

  const startPlay = useCallback(() => {
    if (
      !playVisualAvailableRef.current ||
      playRequestedRef.current ||
      appliedVisualStateRef.current.play
    ) return;
    playRequestedRef.current = true;
    playVisualProbeGenerationRef.current += 1;
    setPlay(true);
  }, []);

  const handleAppliedVisualState = useCallback((state: ButtonVisualState) => {
    appliedVisualStateRef.current = state;
    onVisualStateChangeRef.current?.(state);
    if (!state.play) {
      if (playActiveRef.current) finishPlay();
      return;
    }
    if (!playRequestedRef.current || playActiveRef.current) return;
    playActiveRef.current = true;
    animationCountRef.current = 0;
    animationStartedRef.current = false;
    clearTimer(playTimerRef);
    playTimerRef.current = window.setTimeout(finishPlay, PLAY_SAFETY_MS);
    const generation = ++playVisualProbeGenerationRef.current;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (
        generation === playVisualProbeGenerationRef.current &&
        playActiveRef.current &&
        !animationStartedRef.current
      ) {
        finishPlay();
      }
    }));
  }, [finishPlay]);

  selectionOnlyRef.current = selectionOnly;

  useEffect(() => {
    const element = labelElement;
    const field = inlineEditField;
    if (!element || !field || mode !== "run" || button.disabled) return;
    if (!(element instanceof HTMLElement)) {
      console.error(`Button '${button.label}' cannot inline-edit an SVG label node.`);
      return;
    }
    inlineEditorElementRef.current = element;
    const currentValue = inlineEditValue ?? field.defaultValue;
    const managedAttributes = [
      "aria-label",
      "aria-valuemax",
      "aria-valuemin",
      "aria-valuenow",
      "contenteditable",
      "data-button-inline-editor",
      "inputmode",
      "role",
      "spellcheck",
      "tabindex"
    ];
    const previousAttributes = new Map(
      managedAttributes.map((attribute) => [attribute, element.getAttribute(attribute)])
    );
    const managedStyles = ["cursor", "outline", "pointer-events", "user-select"];
    const previousStyles = new Map(
      managedStyles.map((property) => [property, element.style.getPropertyValue(property)])
    );
    element.setAttribute("data-button-inline-editor", "true");
    element.setAttribute("contenteditable", "true");
    element.setAttribute("role", field.kind === "number" ? "spinbutton" : "textbox");
    element.setAttribute("aria-label", field.label || "Value");
    element.setAttribute("tabindex", "0");
    element.setAttribute("spellcheck", "false");
    if (field.kind === "number") {
      element.setAttribute("inputmode", "decimal");
      if (field.minimum !== undefined) element.setAttribute("aria-valuemin", String(field.minimum));
      if (field.maximum !== undefined) element.setAttribute("aria-valuemax", String(field.maximum));
      element.setAttribute("aria-valuenow", String(currentValue));
    }
    Object.assign(element.style, {
      cursor: "text",
      outline: "none",
      pointerEvents: "auto",
      userSelect: "text"
    });

    const restore = () => {
      element.textContent = String(currentValue ?? "");
    };
    const commit = () => {
      const raw = element.textContent?.trim() ?? "";
      const nextValue = field.kind === "number" ? Number(raw) : raw;
      if (field.kind === "number" && (!raw || !Number.isFinite(nextValue))) {
        restore();
        return;
      }
      onFieldPatchRef.current?.(
        { [field.id]: nextValue },
        { ...(fieldValues ?? {}), [field.id]: nextValue }
      );
    };
    const handleFocus = () => {
      selectInlineEditorContents(element);
    };
    let skipNextBlurCommit = false;
    const handleKeyDown = (event: Event) => {
      const keyboardEvent = event as KeyboardEvent;
      keyboardEvent.stopPropagation();
      if (keyboardEvent.key === "Enter") {
        keyboardEvent.preventDefault();
        element.blur();
      } else if (keyboardEvent.key === "Escape") {
        keyboardEvent.preventDefault();
        skipNextBlurCommit = true;
        restore();
        element.blur();
      }
    };
    const handleBlur = () => {
      if (skipNextBlurCommit) {
        skipNextBlurCommit = false;
        return;
      }
      commit();
    };
    element.addEventListener("focus", handleFocus);
    element.addEventListener("keydown", handleKeyDown);
    element.addEventListener("blur", handleBlur);
    return () => {
      if (inlineEditorElementRef.current === element) {
        inlineEditorElementRef.current = null;
      }
      element.removeEventListener("focus", handleFocus);
      element.removeEventListener("keydown", handleKeyDown);
      element.removeEventListener("blur", handleBlur);
      for (const [attribute, previousValue] of previousAttributes) {
        if (previousValue === null) element.removeAttribute(attribute);
        else element.setAttribute(attribute, previousValue);
      }
      for (const [property, previousValue] of previousStyles) {
        if (!previousValue) element.style.removeProperty(property);
        else element.style.setProperty(property, previousValue);
      }
    };
  }, [button.disabled, fieldValues, inlineEditField, inlineEditValue, labelElement, mode]);

  const runEvent = useCallback(async (eventName: string, activationEvent?: PointerEvent | KeyboardEvent) => {
    if (mode === "edit" || interactionDisabled) return;
    try {
      if (hasSelectBehavior) {
        if (selectField && eventName === "click") toggleSelectPinned();
        return;
      }
      if (selectionOnly && eventName !== "holdOpen") {
        if (eventName === "click" && onActivate && activationEvent) {
          await onActivate(button, activationEvent);
          onExecutionResult?.({ executed: false, fieldValues: fieldValues ?? {}, fieldPatch: {} });
        }
        return;
      }
      if (eventName === "click" && onActivate && activationEvent) {
        if (
          button.role === "panel-owner" ||
          button.role === "tool-set-owner" ||
          !button.executionTarget ||
          button.toolSetBehavior?.execute === false
        ) {
          notifyButtonActivationEffect(button);
        }
        await onActivate(button, activationEvent);
        onExecutionResult?.({ executed: false, fieldValues: fieldValues ?? {}, fieldPatch: {} });
        const pressPlan = resolveButtonPressEventPlan(button);
        const primaryEventName = pressPlan.runClickOnRelease ? "click" : "pressDown";
        if (!activationCycle && eventName === primaryEventName && activationStateCount > 1) {
          await advanceButtonActivationState(activationStateKey, activationStateCount);
        }
        return;
      }
      const result = await executeButtonRecord(button, eventName === "holdOpen" ? "click" : eventName, {
        fields,
        fieldValues,
        payloadOverride: activationEvent
          ? { modifiers: { shift: activationEvent.shiftKey, ctrl: activationEvent.ctrlKey, alt: activationEvent.altKey, meta: activationEvent.metaKey } }
          : undefined,
        onFieldActivate,
        onFieldPatch
      });
      onExecutionResult?.(result);
      const pressPlan = resolveButtonPressEventPlan(button);
      const primaryEventName = pressPlan.runClickOnRelease ? "click" : "pressDown";
      if (!activationCycle && eventName === primaryEventName && activationStateCount > 1) {
        await advanceButtonActivationState(activationStateKey, activationStateCount);
      }
    } catch (executionError) {
      console.error(`Button '${button.label}' failed.`, executionError);
      setError(true);
      clearTimer(errorTimerRef);
      errorTimerRef.current = window.setTimeout(() => setError(false), ERROR_MS);
      onExecutionResult?.({
        executed: false,
        message: executionError instanceof Error ? executionError.message : String(executionError),
        fieldValues: fieldValues ?? {},
        fieldPatch: {}
      });
    }
  }, [mode, interactionDisabled, hasSelectBehavior, selectField, toggleSelectPinned, selectionOnly, onActivate, button, onExecutionResult, fieldValues, fields, onFieldActivate, onFieldPatch, activationCycle, activationStateCount]);
  const runEventRef = useRef(runEvent);
  runEventRef.current = runEvent;
  const enqueueEvent = useCallback((
    eventName: string,
    activationEvent?: PointerEvent | KeyboardEvent
  ) => {
    const invoke = () => runEventRef.current(eventName, activationEvent);
    const queued = eventQueueRef.current.then(invoke, invoke);
    eventQueueRef.current = queued;
    return queued;
  }, []);

  useEffect(() => {
    if (!coreElement) return;
    const selectRuntimeActive = mode === "run" && Boolean(selectField);
    coreElement.setAttribute(
      "role",
      inlineEditField ? "group" : selectRuntimeActive ? "combobox" : "button"
    );
    coreElement.setAttribute(
      "aria-label",
      inlineEditField
        ? `${inlineEditField.label || "Value"}: ${renderedLabel}`
        : selectRuntimeActive
          ? `${selectField?.label || "Option"}: ${renderedLabel}`
          : renderedLabel || "FlowCell Button"
    );
    coreElement.setAttribute("aria-disabled", interactionDisabled ? "true" : "false");
    if (selectRuntimeActive) {
      coreElement.setAttribute("aria-haspopup", "listbox");
      coreElement.setAttribute("aria-expanded", selectExpanded ? "true" : "false");
      coreElement.setAttribute("aria-controls", selectListboxId);
      coreElement.setAttribute("aria-autocomplete", "none");
      if (selectExpanded && (selectField?.options.length ?? 0) > 0) {
        coreElement.setAttribute(
          "aria-activedescendant",
          `${selectListboxId}-option-${selectActiveIndex}`
        );
      } else {
        coreElement.removeAttribute("aria-activedescendant");
      }
    } else {
      coreElement.removeAttribute("aria-haspopup");
      coreElement.removeAttribute("aria-expanded");
      coreElement.removeAttribute("aria-controls");
      coreElement.removeAttribute("aria-autocomplete");
      coreElement.removeAttribute("aria-activedescendant");
    }
    let accessibilityListbox: HTMLElement | null = null;
    const coreRoot = coreElement.getRootNode();
    if (selectRuntimeActive && coreRoot instanceof ShadowRoot) {
      accessibilityListbox = document.createElement("span");
      accessibilityListbox.id = selectListboxId;
      accessibilityListbox.setAttribute("role", "listbox");
      accessibilityListbox.setAttribute("aria-label", selectField?.label || "Options");
      accessibilityListbox.hidden = !selectExpanded;
      accessibilityListbox.setAttribute("data-button-select-accessibility-listbox", "true");
      accessibilityListbox.style.cssText = "position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;clip-path:inset(50%)!important;white-space:nowrap!important;border:0!important;pointer-events:none!important";
      selectField?.options.forEach((option, index) => {
        const accessibleOption = document.createElement("span");
        accessibleOption.id = `${selectListboxId}-option-${index}`;
        accessibleOption.setAttribute("role", "option");
        accessibleOption.setAttribute("aria-label", option.label);
        accessibleOption.setAttribute(
          "aria-selected",
          Object.is(option.value, selectValue) ? "true" : "false"
        );
        accessibleOption.setAttribute("aria-disabled", interactionDisabled ? "true" : "false");
        accessibleOption.textContent = option.label;
        accessibilityListbox?.appendChild(accessibleOption);
      });
      coreRoot.appendChild(accessibilityListbox);
    }
    if (
      !selectRuntimeActive && (
        selected ||
        activationCycle?.states.length === 2 ||
        (!activationCycle && button.activationBehavior?.mode === "toggle")
      )
    ) {
      coreElement.setAttribute(
        "aria-pressed",
        selected || activationStateIndex > 0 ? "true" : "false"
      );
    } else {
      coreElement.removeAttribute("aria-pressed");
    }
    if (button.tooltip) coreElement.setAttribute("title", button.tooltip);
    else coreElement.removeAttribute("title");
    coreElement.setAttribute("tabindex", mode === "run" && !interactionDisabled && !inlineEditField ? "0" : "-1");
    coreElement.setAttribute("data-button-id", button.id);
    coreElement.setAttribute("data-button-core-interactive", "true");
    (coreElement as HTMLElement).style.cursor = mode === "edit"
      ? "move"
      : interactionDisabled
        ? "not-allowed"
        : inlineEditField
          ? "text"
          : "pointer";
    return () => accessibilityListbox?.remove();
  }, [activationCycle, activationStateIndex, coreElement, button, inlineEditField, interactionDisabled, mode, renderedLabel, selectActiveIndex, selectExpanded, selectField, selectListboxId, selectValue, selected]);

  useEffect(() => {
    if (!coreElement) return;
    const interactionElement = coreElement;
    const beginPress = (activationEvent: PointerEvent | KeyboardEvent) => {
      const currentSelectFieldId = buttonRef.current.toolSetBehavior?.selectField;
      const declaresSelectField = Boolean(
        buttonRef.current.toolSetBehavior &&
        Object.hasOwn(buttonRef.current.toolSetBehavior, "selectField")
      );
      const currentSelectField = selectFieldRef.current;
      if (
        buttonRef.current.disabled ||
        (
          declaresSelectField &&
          (
            typeof currentSelectFieldId !== "string" ||
            !currentSelectFieldId.trim() ||
            !currentSelectField ||
            currentSelectField.disabled
          )
        )
      ) return;
      if (modeRef.current === "edit") {
        onSelectRef.current?.(activationEvent);
        return;
      }
      if (pointerActiveRef.current) return;
      const pressEventPlan = selectionOnlyRef.current
        ? {
            dispatchPressDown: false,
            dispatchPressUp: false,
            runClickOnRelease: true,
            synthesizeHoverSessionForKeyboard: false
          }
        : resolveButtonPressEventPlan(buttonRef.current);
      pressEventPlanRef.current = pressEventPlan;
      pointerActiveRef.current = true;
      const target = buttonRef.current.executionTarget;
      const holdPage = target?.kind === "core-action" &&
        target.actionId === "open-installed-page" && target.payload?.openOnHold === true;
      holdPageRef.current = holdPage;
      holdDispatchedRef.current = false;
      holdCancelledRef.current = false;
      holdOriginRef.current = activationEvent instanceof PointerEvent
        ? { x: activationEvent.clientX, y: activationEvent.clientY } : null;
      if (selectionOnlyRef.current) {
        pressActivationInteractionIdRef.current = null;
      } else {
        const interactionId = nextButtonHostInteractionId(placementRef.current.id);
        pressActivationInteractionIdRef.current = interactionId;
        requestActivationTriggerRef.current("press", interactionId);
      }
      setPressed(true);
      if (!selectionOnlyRef.current) startPlay();
      clearTimer(holdTimerRef);
      holdTimerRef.current = window.setTimeout(() => {
        if (!pointerActiveRef.current || holdCancelledRef.current) return;
        setHeld(true);
        if (holdPageRef.current) {
          holdDispatchedRef.current = true;
          captureInstalledPageAnchor(buttonRef.current.id, interactionElement);
          void enqueueEvent("holdOpen", activationEvent);
        }
      }, HOLD_MS);
      const synthesizeHoverSession = (
        activationEvent instanceof KeyboardEvent &&
        !hoverActiveRef.current &&
        pressEventPlan.synthesizeHoverSessionForKeyboard
      );
      syntheticHoverSessionRef.current = synthesizeHoverSession;
      if (synthesizeHoverSession) {
        void enqueueEvent("hoverEnter", activationEvent);
      }
      if (pressEventPlan.dispatchPressDown) {
        void enqueueEvent("pressDown", activationEvent);
      }
    };
    const finishPress = (activationEvent: PointerEvent | KeyboardEvent) => {
      if (!pointerActiveRef.current || modeRef.current === "edit") return;
      const pressEventPlan = pressEventPlanRef.current ?? resolveButtonPressEventPlan(buttonRef.current);
      pressEventPlanRef.current = null;
      const activationInteractionId = pressActivationInteractionIdRef.current;
      pressActivationInteractionIdRef.current = null;
      pointerActiveRef.current = false;
      clearTimer(holdTimerRef);
      setPressed(false);
      setHeld(false);
      setRelease(true);
      clearTimer(releaseTimerRef);
      releaseTimerRef.current = window.setTimeout(() => setRelease(false), RELEASE_MS);
      if (activationInteractionId) {
        requestActivationTriggerRef.current("release", activationInteractionId);
      }
      if (pressEventPlan.runClickOnRelease && (!holdPageRef.current ||
        (selectionOnlyRef.current && !holdDispatchedRef.current && !holdCancelledRef.current))) {
        void enqueueEvent("click", activationEvent);
      }
      holdPageRef.current = false;
      holdDispatchedRef.current = false;
      holdOriginRef.current = null;
      if (pressEventPlan.dispatchPressUp) {
        void enqueueEvent("pressUp", activationEvent);
      }
      if (syntheticHoverSessionRef.current || pendingHoverLeaveRef.current) {
        syntheticHoverSessionRef.current = false;
        pendingHoverLeaveRef.current = false;
        void enqueueEvent("hoverLeave", activationEvent);
      }
    };
    const cancelPress = (activationEvent?: PointerEvent | KeyboardEvent) => {
      const wasActive = pointerActiveRef.current;
      const pressEventPlan = pressEventPlanRef.current;
      pressEventPlanRef.current = null;
      pressActivationInteractionIdRef.current = null;
      pointerActiveRef.current = false;
      holdPageRef.current = false;
      holdDispatchedRef.current = false;
      holdOriginRef.current = null;
      holdCancelledRef.current = false;
      clearTimer(holdTimerRef);
      setPressed(false);
      setHeld(false);
      if (wasActive && pressEventPlan?.dispatchPressUp) {
        void enqueueEvent("pressUp", activationEvent);
      }
      if (syntheticHoverSessionRef.current || pendingHoverLeaveRef.current) {
        syntheticHoverSessionRef.current = false;
        pendingHoverLeaveRef.current = false;
        void enqueueEvent("hoverLeave", activationEvent);
      }
    };
    const handlePointerEnter = (event: Event) => {
      // In a Button window, Rust's native hover is the only enter/leave source;
      // the browser's own events would repeat it once the window takes input.
      if (event.isTrusted && isNativeButtonHoverManaged()) return;
      if (hoverActiveRef.current) return;
      const resumesActiveHoverSession = (
        pointerActiveRef.current &&
        (pendingHoverLeaveRef.current || syntheticHoverSessionRef.current)
      );
      pendingHoverLeaveRef.current = false;
      if (resumesActiveHoverSession) syntheticHoverSessionRef.current = false;
      hoverActiveRef.current = true;
      onHoverStartRef.current?.(buttonRef.current, event as PointerEvent);
      if (selectFieldRef.current) openSelectFanout(false);
      if (!resumesActiveHoverSession) {
        requestActivationTriggerRef.current(
          "hover",
          nextButtonHostInteractionId(placementRef.current.id)
        );
        void enqueueEvent("hoverEnter");
      }
      setHovered(true);
    };
    const handlePointerLeave = (event: Event) => {
      if (event.isTrusted && isNativeButtonHoverManaged()) return;
      if (isButtonWindowGeometryTransitionActive()) return;
      if (!hoverActiveRef.current) return;
      hoverActiveRef.current = false;
      setHovered(false);
      onHoverEndRef.current?.(buttonRef.current, event as PointerEvent);
      if (selectFieldRef.current) scheduleSelectClose();
      const shouldDeferHoverLeave = (
        pointerActiveRef.current &&
        Boolean(pressEventPlanRef.current?.dispatchPressUp)
      );
      if (shouldDeferHoverLeave) pendingHoverLeaveRef.current = true;
      else void enqueueEvent("hoverLeave");
    };
    const handlePointerDown = (event: Event) => {
      const pointerEvent = event as PointerEvent;
      if (pointerEvent.button !== 0) return;
      const inlineEditor = eventTargetsInlineEditor(event);
      const inlineEditorElement = inlineEditorElementRef.current;
      if (!inlineEditor) {
        commitActiveInlineEditorBeforeButtonPress();
        event.preventDefault();
      }
      if (inlineEditorElement && modeRef.current === "run" && !buttonRef.current.disabled) {
        const focusEditor = () => {
          if (
            inlineEditorElementRef.current !== inlineEditorElement ||
            !inlineEditorElement.isConnected
          ) return;
          focusAndSelectInlineEditor(inlineEditorElement);
        };
        focusEditor();
        const requestInlineEditorFocus = onRequestInlineEditorFocusRef.current;
        if (requestInlineEditorFocus) {
          void (async () => {
            try {
              await requestInlineEditorFocus();
              focusEditor();
            } catch (focusError) {
              console.error(
                `Button '${buttonRef.current.label}' could not focus its inline editor window.`,
                focusError
              );
            }
          })();
        }
      }
      if (selectFieldRef.current && modeRef.current === "run") {
        interactionElement.focus({ preventScroll: true });
      }
      event.stopPropagation();
      beginPress(pointerEvent);
      if (!inlineEditor) {
        try {
          interactionElement.setPointerCapture?.(pointerEvent.pointerId);
        } catch {
          // Pointer capture improves delivery inside the WebView, but a capture
          // failure must not cancel the already-armed Button press.
        }
      }
    };
    const handlePointerUp = (event: Event) => {
      if (!eventTargetsInlineEditor(event)) event.preventDefault();
      event.stopPropagation();
      finishPress(event as PointerEvent);
    };
    const handlePointerMove = (event: Event) => {
      const origin = holdOriginRef.current;
      if (!holdPageRef.current || !pointerActiveRef.current || !origin) return;
      const pointer = event as PointerEvent;
      if (Math.hypot(pointer.clientX - origin.x, pointer.clientY - origin.y) > 8) {
        holdCancelledRef.current = true;
        clearTimer(holdTimerRef);
      }
    };
    const handlePointerCancel = (event: Event) => {
      cancelPress(event as PointerEvent);
      if (hoverActiveRef.current) {
        hoverActiveRef.current = false;
        setHovered(false);
        void enqueueEvent("hoverLeave");
      }
      onHoverCancelRef.current?.(buttonRef.current, event as PointerEvent);
      if (selectFieldRef.current) scheduleSelectClose();
    };
    const handleDoubleClick = (event: Event) => {
      if (
        buttonRef.current.toolSetBehavior &&
        Object.hasOwn(buttonRef.current.toolSetBehavior, "selectField")
      ) return;
      const handler = onDoubleActivateRef.current;
      if (!handler) return;
      void (async () => {
        try {
          await handler(buttonRef.current, event as MouseEvent);
          const stateCount = getButtonActivationStateCount(buttonRef.current.activationBehavior);
          const placementCycle = placementRef.current.activationCycle;
          if (selectionOnlyRef.current) {
            if (placementCycle && placementCycle.states.length >= 2) {
              const interactionId = nextButtonHostInteractionId(placementRef.current.id);
              requestActivationTriggerRef.current("press", interactionId, true);
              requestActivationTriggerRef.current("release", interactionId, true);
            } else if (stateCount > 1) {
              await advanceButtonActivationState(activationStateKeyRef.current, stateCount);
            }
          }
        } catch (activationError) {
          console.error(`Button '${buttonRef.current.label}' could not complete its double activation.`, activationError);
        }
      })();
    };
    const handleContextMenu = (event: Event) => {
      const handler = onRequestContextMenuRef.current;
      if (!handler && (modeRef.current !== "run" ||
        (!buttonRef.current.sourceIdentity && !buttonRef.current.toolSetParentId))) return;
      event.preventDefault();
      event.stopPropagation();
      if (handler) handler(buttonRef.current, event as MouseEvent);
      else void showButtonInputsContextMenu(buttonRef.current).catch((error) => window.alert(String(error)));
    };
    const handleKeyDown = (event: Event) => {
      if (eventTargetsInlineEditor(event)) return;
      const keyboardEvent = event as KeyboardEvent;
      const currentSelectField = selectFieldRef.current;
      if (
        modeRef.current === "run" &&
        currentSelectField &&
        !currentSelectField.disabled &&
        !buttonRef.current.disabled
      ) {
        const handled = [
          "Enter",
          " ",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Home",
          "End",
          "Escape"
        ].includes(keyboardEvent.key);
        if (handled) {
          keyboardEvent.preventDefault();
          keyboardEvent.stopPropagation();
        }
        if (keyboardEvent.key === "Escape") {
          closeSelectFanout();
          return;
        }
        if (keyboardEvent.key === "ArrowDown" || keyboardEvent.key === "ArrowRight") {
          moveSelectActive("next");
          return;
        }
        if (keyboardEvent.key === "ArrowUp" || keyboardEvent.key === "ArrowLeft") {
          moveSelectActive("previous");
          return;
        }
        if (keyboardEvent.key === "Home") {
          moveSelectActive("first");
          return;
        }
        if (keyboardEvent.key === "End") {
          moveSelectActive("last");
          return;
        }
        if (keyboardEvent.key === "Enter" || keyboardEvent.key === " ") {
          if (keyboardEvent.repeat) return;
          if (selectExpandedRef.current) chooseSelectOption(selectActiveIndexRef.current);
          else openSelectFanout(true);
          return;
        }
      }
      if ((keyboardEvent.key === "Enter" || keyboardEvent.key === " ") && !keyboardEvent.repeat) {
        keyboardEvent.preventDefault();
        beginPress(keyboardEvent);
      }
    };
    const handleKeyUp = (event: Event) => {
      if (eventTargetsInlineEditor(event)) return;
      const keyboardEvent = event as KeyboardEvent;
      if (
        selectFieldRef.current &&
        (keyboardEvent.key === "Enter" || keyboardEvent.key === " ")
      ) {
        keyboardEvent.preventDefault();
        keyboardEvent.stopPropagation();
        return;
      }
      if (keyboardEvent.key === "Enter" || keyboardEvent.key === " ") {
        keyboardEvent.preventDefault();
        finishPress(keyboardEvent);
      }
    };
    const handleBlur = () => {
      cancelPress();
    };
    interactionElement.addEventListener("pointerenter", handlePointerEnter);
    interactionElement.addEventListener("pointerleave", handlePointerLeave);
    interactionElement.addEventListener("pointerdown", handlePointerDown);
    interactionElement.addEventListener("pointerup", handlePointerUp);
    interactionElement.addEventListener("pointermove", handlePointerMove);
    interactionElement.addEventListener("pointercancel", handlePointerCancel);
    interactionElement.addEventListener("lostpointercapture", handleBlur);
    interactionElement.addEventListener("dblclick", handleDoubleClick);
    interactionElement.addEventListener("contextmenu", handleContextMenu);
    interactionElement.addEventListener("keydown", handleKeyDown);
    interactionElement.addEventListener("keyup", handleKeyUp);
    interactionElement.addEventListener("blur", handleBlur);
    // Mouse presses prevent core focus, so leaving the app need not blur the core.
    window.addEventListener("blur", handleBlur);
    return () => {
      interactionElement.removeEventListener("pointerenter", handlePointerEnter);
      interactionElement.removeEventListener("pointerleave", handlePointerLeave);
      interactionElement.removeEventListener("pointerdown", handlePointerDown);
      interactionElement.removeEventListener("pointerup", handlePointerUp);
      interactionElement.removeEventListener("pointermove", handlePointerMove);
      interactionElement.removeEventListener("pointercancel", handlePointerCancel);
      interactionElement.removeEventListener("lostpointercapture", handleBlur);
      interactionElement.removeEventListener("dblclick", handleDoubleClick);
      interactionElement.removeEventListener("contextmenu", handleContextMenu);
      interactionElement.removeEventListener("keydown", handleKeyDown);
      interactionElement.removeEventListener("keyup", handleKeyUp);
      interactionElement.removeEventListener("blur", handleBlur);
      window.removeEventListener("blur", handleBlur);
      cancelPress();
      if (hoverActiveRef.current) {
        hoverActiveRef.current = false;
        setHovered(false);
        void enqueueEvent("hoverLeave");
      }
    };
  }, [
    chooseSelectOption,
    closeSelectFanout,
    coreElement,
    enqueueEvent,
    moveSelectActive,
    openSelectFanout,
    scheduleSelectClose,
    startPlay
  ]);

  useEffect(() => {
    if (!shadowRoot) return;
    const handleAnimationStart = (event: Event) => {
      if (
        !playActiveRef.current ||
        !appliedVisualStateRef.current.play ||
        !(event.target instanceof Element) ||
        !event.target.matches("[data-anim]")
      ) return;
      animationStartedRef.current = true;
      animationCountRef.current += 1;
    };
    const handleAnimationFinish = (event: Event) => {
      if (
        !playActiveRef.current ||
        !appliedVisualStateRef.current.play ||
        !(event.target instanceof Element) ||
        !event.target.matches("[data-anim]")
      ) return;
      animationCountRef.current = Math.max(0, animationCountRef.current - 1);
      if (animationStartedRef.current && animationCountRef.current === 0) {
        finishPlay();
      }
    };
    shadowRoot.addEventListener("animationstart", handleAnimationStart);
    shadowRoot.addEventListener("animationend", handleAnimationFinish);
    shadowRoot.addEventListener("animationcancel", handleAnimationFinish);
    return () => {
      shadowRoot.removeEventListener("animationstart", handleAnimationStart);
      shadowRoot.removeEventListener("animationend", handleAnimationFinish);
      shadowRoot.removeEventListener("animationcancel", handleAnimationFinish);
    };
  }, [finishPlay, shadowRoot]);

  useEffect(() => () => {
    clearTimer(holdTimerRef);
    clearTimer(releaseTimerRef);
    clearTimer(selectCloseTimerRef);
    clearTimer(errorTimerRef);
    clearTimer(playTimerRef);
    playVisualProbeGenerationRef.current += 1;
    onSelectExpandedChangeRef.current?.(false);
  }, []);

  return (
    <span
      className="button-system-host"
      data-button-host-id={button.id}
      data-button-select-expanded={selectExpanded ? "true" : "false"}
      data-button-select-pinned={selectPinned ? "true" : "false"}
      style={{
        display: "inline-block",
        position: "relative",
        width: placement.width,
        height: placement.height,
        verticalAlign: "top",
        overflow: "visible",
        pointerEvents: "none"
      }}
    >
      <ButtonSkinRenderer
        skin={drawnSkin}
        themeOverride={themeOverride}
        label={renderedLabel}
        width={placement.width}
        height={placement.height}
        constrained={constrained}
        matchHitboxToSkin={skinPlacement.matchHitboxToSkin}
        allowStretching={placement.allowStretching}
        centerSkinInRect={skin !== assignedSkin ? familySkinCentering : undefined}
        textFitMode={placement.textFitMode}
        textAlignment={placement.textAlignment}
        textOffsetX={placement.textOffsetX}
        textOffsetY={placement.textOffsetY}
        textGlow={placement.textGlow}
        textGlowCurve={placement.textGlowCurve}
        symbolBar={placement.symbolBar}
        minimumFontSize={placement.minimumFontSize}
        textSizeOverride={placement.textSizeOverride ?? undefined}
        hovered={resolvedAppearance.flags.hovered}
        pressed={resolvedAppearance.flags.pressed}
        pointerPressed={pressed}
        interactiveKeyTravel={mode === "run"}
        held={resolvedAppearance.flags.held}
        play={resolvedAppearance.flags.play}
        release={resolvedAppearance.flags.release}
        disabled={resolvedAppearance.flags.disabled}
        error={resolvedAppearance.flags.error}
        highlightOnHover={placement.highlightOnHover}
        activeHighlight={mode === "run" && selected}
        rawHovered={hovered}
        samplingState={rawVisualState}
        transitionSamplingKey={`${activationStateIndex}:${resolvedAppearance.activeTrigger}:${resolvedAppearance.visualState}:${visualMeasurementSamplingKey ?? "default"}`}
        onCoreElementChange={setCoreElement}
        onLabelElementChange={setLabelElement}
        onShadowRootChange={setShadowRoot}
        onMeasurement={onMeasurement}
        onVisualMeasurement={onVisualMeasurement}
        onNaturalMeasurement={onNaturalMeasurement}
        onPrepareVisualStateChange={onPrepareVisualStateChange}
        onVisualStateChange={handleAppliedVisualState}
      />
      {mode === "run" && selectExpanded && selectField ? (
        <ButtonSelectFieldFanout
          field={selectField}
          placement={skinPlacement}
          skin={skin}
          listboxId={selectListboxId}
          selectedValue={selectValue === undefined ? selectField.defaultValue : selectValue}
          activeIndex={selectActiveIndex}
          disabled={interactionDisabled}
          constrained={constrained}
          onChoose={chooseSelectOption}
          onOptionHover={setSelectActive}
          onHoverHandoffStart={scheduleSelectClose}
          onHoverHandoffEnd={cancelSelectClose}
        />
      ) : null}
    </span>
  );
}
