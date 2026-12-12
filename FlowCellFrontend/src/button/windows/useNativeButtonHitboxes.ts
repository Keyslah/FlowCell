import { useEffect, useRef, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  getNativeInputSnapshot,
  listenNativeInputSnapshots
} from "../../lib/nativeKeyState";
import {
  BUTTON_WINDOW_GEOMETRY_TRANSITION_ATTRIBUTE,
  isButtonWindowGeometryTransitionActive
} from "./buttonWindowGeometryTransition";
import {
  clearNativeButtonHoverShapes,
  listenNativeButtonHover,
  publishNativeButtonHoverShapes,
  retainNativeButtonHoverManaged,
  type NativeButtonHoverEvent,
  type NativeButtonHoverShape,
  type NativeButtonHoverShapes
} from "./nativeButtonHover";
import { measureNativeHoverGeometry } from "./nativeHoverShapes";

interface InteractiveInventory {
  hitboxes: InteractiveHitbox[];
  buttonHosts: InteractiveHitbox[];
}

interface InteractiveHitbox {
  element: Element;
  buttonHost: HTMLElement | null;
}

const INTERACTIVE_INVENTORY_SAFETY_REFRESH_MS = 1_000;
// Measurement normally runs on the next frame; occluded WebViews may stop
// delivering frames, so a timer measures anyway.
const MEASURE_FALLBACK_MS = 50;
const GEOMETRY_TRANSITION_RECHECK_MS = 100;
const SHAPE_ATTRIBUTE_FILTER = [
  "class", "style", "hidden", "inert", "d", "transform", "points",
  "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r"
];
const ANIMATION_EVENTS = [
  "transitionrun", "transitionend", "transitioncancel",
  "animationstart", "animationend", "animationcancel"
] as const;

// Keys stay stable per element for the life of this window, so a hover event
// that arrives after a re-measure (or after this hook re-mounts) still finds
// its Button.
let nextShapeKey = 0;
const shapeKeys = new WeakMap<Element, string>();
const knownHitboxes = new Map<string, InteractiveHitbox>();
// ButtonHost ignores a leave while the window's geometry is changing; such a
// leave waits here until the change ends.
const pendingLeaves = new Set<string>();

function dispatchNativeHover(key: string, entered: boolean): void {
  if (entered) pendingLeaves.delete(key);
  else if (isButtonWindowGeometryTransitionActive()) {
    pendingLeaves.add(key);
    return;
  }
  const hitbox = knownHitboxes.get(key);
  if (!hitbox?.buttonHost || !hitbox.element.isConnected) return;
  hitbox.element.dispatchEvent(new PointerEvent(entered ? "pointerenter" : "pointerleave", {
    bubbles: false
  }));
}

function flushPendingLeaves(hoveredKey: string | null): void {
  if (pendingLeaves.size === 0 || isButtonWindowGeometryTransitionActive()) return;
  const keys = [...pendingLeaves];
  pendingLeaves.clear();
  keys.forEach((key) => {
    if (key !== hoveredKey) dispatchNativeHover(key, false);
  });
}

function shapeKeyFor(hitbox: InteractiveHitbox): string {
  let key = shapeKeys.get(hitbox.element);
  if (!key) {
    nextShapeKey += 1;
    key = `shape-${nextShapeKey}`;
    shapeKeys.set(hitbox.element, key);
  }
  knownHitboxes.set(key, hitbox);
  return key;
}

function pruneKnownHitboxes(): void {
  for (const [key, hitbox] of knownHitboxes) {
    if (!hitbox.element.isConnected) knownHitboxes.delete(key);
  }
}

function interactiveHitboxIsInert(hitbox: InteractiveHitbox): boolean {
  return Boolean(
    hitbox.buttonHost?.closest("[inert]") ||
    (hitbox.element instanceof HTMLElement && hitbox.element.closest("[inert]"))
  );
}

function findInteractiveInventory(root: HTMLElement): InteractiveInventory {
  const buttonHitboxes = Array.from(
    root.querySelectorAll<HTMLElement>("[data-button-skin-host]")
  ).flatMap((host): InteractiveHitbox[] => {
    const core = host.shadowRoot?.querySelector<HTMLElement | SVGElement>("[data-core]");
    return core ? [{ element: core, buttonHost: host }] : [];
  });
  const fields = Array.from(
    root.querySelectorAll<HTMLElement>("[data-button-tool-field-id]")
  ).flatMap((field) => {
    const controls = Array.from(
      field.querySelectorAll<HTMLElement>("button,input,select,textarea,[tabindex]")
    ).filter((control) => !(control as HTMLButtonElement).disabled);
    if (field.classList.contains("button-tool-field--display")) {
      return controls;
    }
    return controls.length > 0 ? [field] : [];
  });
  const resizeHandles = Array.from(
    root.querySelectorAll<HTMLElement>("[data-button-window-resize-handle],[data-button-window-close-control]")
  );
  const hitboxCandidates: InteractiveHitbox[] = [
    ...buttonHitboxes,
    ...fields.map((element) => ({ element, buttonHost: null })),
    ...resizeHandles.map((element) => ({ element, buttonHost: null }))
  ];
  const hitboxes = hitboxCandidates
    .flatMap((hitbox): InteractiveHitbox[] => {
      const { element } = hitbox;
      if (!element.isConnected) return [];
      if (interactiveHitboxIsInert(hitbox)) return [];
      const style = window.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return [];
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      return [hitbox];
    });
  return {
    hitboxes,
    buttonHosts: hitboxes.filter((hitbox) => hitbox.buttonHost !== null)
  };
}

/** The element whose painted area is a Button's hit area. */
function buttonHitShapeElement(core: Element): Element {
  const authored = core.querySelector("[data-hit-shape]");
  return authored?.isConnected ? authored : core;
}

function hasRunningFiniteAnimation(shadowRoots: Iterable<ShadowRoot>): boolean {
  const running = (animations: Animation[]) => animations.some((animation) => {
    if (animation.playState !== "running") return false;
    const end = animation.effect?.getComputedTiming().endTime;
    return typeof end === "number" && Number.isFinite(end);
  });
  if (typeof document.getAnimations === "function" && running(document.getAnimations())) return true;
  for (const shadowRoot of shadowRoots) {
    if (typeof shadowRoot.getAnimations === "function" && running(shadowRoot.getAnimations())) return true;
  }
  return false;
}

/**
 * Native hover for a transparent Button window. The page only publishes its
 * exact hit shapes when its layout changes; Rust tests every mouse move against
 * them, switches the window's click-through itself, and sends ordered
 * enter/leave transitions that drive ButtonHost's existing hover logic.
 */
export function useNativeButtonHitboxes(args: {
  rootRef: RefObject<HTMLElement | null>;
  broadPhaseRef?: RefObject<HTMLElement | null>;
  broadPhasePadding?: number;
  enabled?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  onButtonHoverChange?: (target: HTMLElement | null) => void;
  onNativeSpaceChange?: (spaceDown: boolean) => void;
}): void {
  const onHoverChangeRef = useRef(args.onHoverChange);
  const onButtonHoverChangeRef = useRef(args.onButtonHoverChange);
  onButtonHoverChangeRef.current = args.onButtonHoverChange;
  const onNativeSpaceChangeRef = useRef(args.onNativeSpaceChange);
  onHoverChangeRef.current = args.onHoverChange;
  onNativeSpaceChangeRef.current = args.onNativeSpaceChange;

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    const label = currentWindow.label;
    const session = `${label}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
    let cancelled = false;
    let revision = 0;
    let lastPublishedSignature = "";
    let releaseManaged: (() => void) | null = null;
    let currentHoverState: boolean | null = null;
    let hoveredKey: string | null = null;
    let transitionBlockedSince: number | null = null;
    let inventory: InteractiveInventory = { hitboxes: [], buttonHosts: [] };
    let inventoryDirty = true;
    let inventoryRefreshedAt = 0;
    let currentSpaceState: boolean | null = null;
    let measureFrame: number | null = null;
    let measureTimer: number | null = null;
    let transitionRetryTimer: number | null = null;
    let safetyInterval: number | null = null;
    let observedResizeElements = new Set<Element>();
    let observedShadowRoots = new Set<ShadowRoot>();
    let unlistenHover: (() => void) | null = null;
    let unlistenNativeInput: (() => void) | null = null;
    let unlistenScaleChanged: (() => void) | null = null;
    const retryTimers = new Set<number>();
    let requestMeasure: () => void = () => {};

    const notifyNativeSpace = (spaceDown: boolean) => {
      if (currentSpaceState === spaceDown) return;
      currentSpaceState = spaceDown;
      onNativeSpaceChangeRef.current?.(spaceDown);
    };

    const markDirtyAndMeasure = () => {
      inventoryDirty = true;
      requestMeasure();
    };
    const measureOnAnimation = () => requestMeasure();
    const mutationObserver = typeof MutationObserver !== "undefined"
      ? new MutationObserver(markDirtyAndMeasure)
      : null;
    const shapeObserver = typeof MutationObserver !== "undefined"
      ? new MutationObserver(markDirtyAndMeasure)
      : null;
    const shadowObserver = typeof MutationObserver !== "undefined"
      ? new MutationObserver(markDirtyAndMeasure)
      : null;
    const transitionObserver = typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => {
        flushPendingLeaves(hoveredKey);
        requestMeasure();
      })
      : null;
    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(markDirtyAndMeasure)
      : null;

    // Do not alter the transition marker: another geometry operation may own
    // it. If it remains set unusually long, resume hit testing from the latest
    // known geometry so a stalled native call cannot trap the window forever.
    const geometryTransitionBlocksHitTest = () => {
      if (!isButtonWindowGeometryTransitionActive()) {
        transitionBlockedSince = null;
        return false;
      }
      transitionBlockedSince ??= Date.now();
      return Date.now() - transitionBlockedSince < 3_000;
    };

    const refreshInventory = (root: HTMLElement): InteractiveInventory => {
      const now = Date.now();
      if (inventory.hitboxes.some(({ element }) => !element.isConnected)) {
        inventoryDirty = true;
      }
      if (
        inventoryDirty ||
        now - inventoryRefreshedAt >= INTERACTIVE_INVENTORY_SAFETY_REFRESH_MS
      ) {
        inventory = findInteractiveInventory(root);
        inventoryDirty = false;
        inventoryRefreshedAt = now;
        pruneKnownHitboxes();
        const shapeTargets = inventory.hitboxes.map((hitbox) =>
          hitbox.buttonHost ? buttonHitShapeElement(hitbox.element) : hitbox.element);
        const broadPhaseElement = args.broadPhaseRef?.current;
        const nextResizeElements = new Set<Element>([
          ...(broadPhaseElement ? [broadPhaseElement] : []),
          ...inventory.hitboxes.map(({ element }) => element),
          ...shapeTargets
        ]);
        observedResizeElements.forEach((element) => {
          if (!nextResizeElements.has(element)) resizeObserver?.unobserve(element);
        });
        nextResizeElements.forEach((element) => {
          if (!observedResizeElements.has(element)) resizeObserver?.observe(element);
        });
        observedResizeElements = nextResizeElements;

        // Skins change their shapes inside shadow roots, which the light-DOM
        // observer cannot see: watch each hit target and each skin's tree.
        shapeObserver?.disconnect();
        new Set([...inventory.hitboxes.map(({ element }) => element), ...shapeTargets]).forEach((target) => {
          shapeObserver?.observe(target, { attributes: true, attributeFilter: SHAPE_ATTRIBUTE_FILTER });
        });
        const nextShadowRoots = new Set(inventory.buttonHosts.flatMap(({ buttonHost }) =>
          buttonHost?.shadowRoot ? [buttonHost.shadowRoot] : []));
        shadowObserver?.disconnect();
        nextShadowRoots.forEach((shadowRoot) => {
          shadowObserver?.observe(shadowRoot, { childList: true, subtree: true });
          if (!observedShadowRoots.has(shadowRoot)) {
            ANIMATION_EVENTS.forEach((type) => shadowRoot.addEventListener(type, measureOnAnimation));
          }
        });
        observedShadowRoots.forEach((shadowRoot) => {
          if (!nextShadowRoots.has(shadowRoot)) {
            ANIMATION_EVENTS.forEach((type) => shadowRoot.removeEventListener(type, measureOnAnimation));
          }
        });
        observedShadowRoots = nextShadowRoots;
      }
      return inventory;
    };

    const scheduleTransitionRetry = () => {
      if (cancelled || transitionRetryTimer !== null) return;
      transitionRetryTimer = window.setTimeout(() => {
        transitionRetryTimer = null;
        requestMeasure();
      }, GEOMETRY_TRANSITION_RECHECK_MS);
    };

    const measure = () => {
      if (measureFrame !== null) window.cancelAnimationFrame(measureFrame);
      if (measureTimer !== null) window.clearTimeout(measureTimer);
      measureFrame = null;
      measureTimer = null;
      if (cancelled) return;
      flushPendingLeaves(hoveredKey);
      const root = args.rootRef.current;
      const enabled = root !== null && args.enabled !== false;
      const suspended = enabled && geometryTransitionBlocksHitTest();
      const shapes: NativeButtonHoverShape[] = [];
      let clip: NativeButtonHoverShapes["clip"] = null;
      if (root && enabled && !suspended) {
        const current = refreshInventory(root);
        const broadPhaseElement = args.broadPhaseRef?.current;
        if (broadPhaseElement) {
          const rect = broadPhaseElement.getBoundingClientRect();
          const padding = Math.max(0, args.broadPhasePadding ?? 0);
          clip = {
            x: rect.left - padding,
            y: rect.top - padding,
            width: rect.width + padding * 2,
            height: rect.height + padding * 2
          };
        }
        for (const hitbox of current.hitboxes) {
          if (!hitbox.element.isConnected || interactiveHitboxIsInert(hitbox)) continue;
          const target = hitbox.buttonHost ? buttonHitShapeElement(hitbox.element) : hitbox.element;
          const geometries = measureNativeHoverGeometry(target);
          if (geometries.length === 0) continue;
          const key = shapeKeyFor(hitbox);
          const ignoreClip = hitbox.element.hasAttribute("data-button-window-close-control");
          for (const geometry of geometries) {
            shapes.push({
              key,
              button: hitbox.buttonHost !== null,
              ...(ignoreClip ? { ignoreClip } : {}),
              geometry
            });
          }
        }
      }
      if (suspended || pendingLeaves.size > 0) scheduleTransitionRetry();

      const payload = {
        session,
        pixelRatio: window.devicePixelRatio > 0 ? window.devicePixelRatio : 1,
        enabled,
        suspended,
        clip,
        shapes
      };
      const signature = JSON.stringify(payload);
      if (signature !== lastPublishedSignature) {
        lastPublishedSignature = signature;
        revision += 1;
        void publishNativeButtonHoverShapes({ ...payload, revision }).then((accepted) => {
          if (cancelled) return;
          // A failed publish is retried by the next measure (at the latest the
          // 1 s safety check) even when the layout has not changed.
          if (!accepted) {
            if (lastPublishedSignature === signature) lastPublishedSignature = "";
            return;
          }
          releaseManaged ??= retainNativeButtonHoverManaged();
        });
      }
      // Follow running geometry (Fan motion, hover transforms) frame by frame.
      if (!suspended && hasRunningFiniteAnimation(observedShadowRoots)) requestMeasure();
    };

    requestMeasure = () => {
      if (cancelled || measureFrame !== null) return;
      measureFrame = window.requestAnimationFrame(measure);
      measureTimer ??= window.setTimeout(measure, MEASURE_FALLBACK_MS);
    };

    const applyHoverEvent = (event: NativeButtonHoverEvent) => {
      if (cancelled) return;
      for (const transition of event.transitions) {
        dispatchNativeHover(transition.key, transition.entered);
      }
      hoveredKey = event.hovered;
      const hovered = event.hovered ? knownHitboxes.get(event.hovered) : undefined;
      onButtonHoverChangeRef.current?.(hovered?.buttonHost?.isConnected ? hovered.buttonHost : null);
      if (currentHoverState !== event.inside) {
        currentHoverState = event.inside;
        onHoverChangeRef.current?.(event.inside);
      }
      // A skin may move or resize its hit shape on hover or press.
      if (event.transitions.length > 0) requestMeasure();
    };

    const retryDelay = (attempt: number) =>
      [50, 100, 250, 500, 1_000][Math.min(attempt, 4)];
    const retryLater = (attempt: number, action: () => void) => {
      if (cancelled) return;
      const timer = window.setTimeout(() => {
        retryTimers.delete(timer);
        action();
      }, retryDelay(attempt));
      retryTimers.add(timer);
    };

    // Subscribe before the first publish so the first enter is never missed.
    const subscribeHover = (attempt = 0) => {
      if (cancelled || unlistenHover) return;
      void listenNativeButtonHover(label, applyHoverEvent)
        .then((unlisten) => {
          if (cancelled) {
            unlisten();
            return;
          }
          unlistenHover = unlisten;
          requestMeasure();
        })
        .catch(() => retryLater(attempt, () => subscribeHover(attempt + 1)));
    };

    const syncNativeSpace = (attempt = 0) => {
      void getNativeInputSnapshot().then((snapshot) => {
        if (cancelled) return;
        if (snapshot) notifyNativeSpace(snapshot.spaceDown);
        else retryLater(attempt, () => syncNativeSpace(attempt + 1));
      });
    };

    const subscribeNativeInput = (attempt = 0) => {
      if (cancelled || unlistenNativeInput) return;
      void listenNativeInputSnapshots((snapshot) => notifyNativeSpace(snapshot.spaceDown))
        .then((unlisten) => {
          if (cancelled) {
            unlisten();
            return;
          }
          unlistenNativeInput = unlisten;
          syncNativeSpace();
        })
        .catch(() => retryLater(attempt, () => subscribeNativeInput(attempt + 1)));
    };

    const root = args.rootRef.current;
    if (root) {
      mutationObserver?.observe(root, {
        attributes: true,
        attributeFilter: [
          "class",
          "disabled",
          "hidden",
          "inert",
          "style",
          "data-button-pointer-pressed",
          "data-button-field-dragging",
          "data-button-hover",
          "data-button-pressed",
          "data-button-held",
          "data-button-release"
        ],
        childList: true,
        subtree: true
      });
      ANIMATION_EVENTS.forEach((type) => root.addEventListener(type, measureOnAnimation));
    }
    transitionObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [BUTTON_WINDOW_GEOMETRY_TRANSITION_ATTRIBUTE]
    });
    const onResize = () => markDirtyAndMeasure();
    window.addEventListener("resize", onResize);
    safetyInterval = window.setInterval(() => requestMeasure(), INTERACTIVE_INVENTORY_SAFETY_REFRESH_MS);
    void currentWindow
      .onScaleChanged(() => markDirtyAndMeasure())
      .then((unlisten) => {
        if (cancelled) unlisten();
        else unlistenScaleChanged = unlisten;
      })
      .catch(() => {});

    subscribeHover();
    subscribeNativeInput();

    return () => {
      cancelled = true;
      if (measureFrame !== null) window.cancelAnimationFrame(measureFrame);
      if (measureTimer !== null) window.clearTimeout(measureTimer);
      if (transitionRetryTimer !== null) window.clearTimeout(transitionRetryTimer);
      if (safetyInterval !== null) window.clearInterval(safetyInterval);
      retryTimers.forEach((timer) => window.clearTimeout(timer));
      retryTimers.clear();
      unlistenHover?.();
      unlistenNativeInput?.();
      unlistenScaleChanged?.();
      mutationObserver?.disconnect();
      shapeObserver?.disconnect();
      shadowObserver?.disconnect();
      transitionObserver?.disconnect();
      resizeObserver?.disconnect();
      observedResizeElements.clear();
      observedShadowRoots.forEach((shadowRoot) => {
        ANIMATION_EVENTS.forEach((type) => shadowRoot.removeEventListener(type, measureOnAnimation));
      });
      observedShadowRoots.clear();
      if (root) ANIMATION_EVENTS.forEach((type) => root.removeEventListener(type, measureOnAnimation));
      window.removeEventListener("resize", onResize);
      // Rust's leave for this registration may reach no listener, so end the
      // hover here; a later native leave for it is then a no-op.
      if (hoveredKey) dispatchNativeHover(hoveredKey, false);
      if (hoveredKey || currentHoverState) {
        onButtonHoverChangeRef.current?.(null);
        onHoverChangeRef.current?.(false);
      }
      releaseManaged?.();
      void clearNativeButtonHoverShapes(session);
    };
  }, [
    args.broadPhasePadding,
    args.broadPhaseRef,
    args.enabled,
    args.rootRef
  ]);
}
