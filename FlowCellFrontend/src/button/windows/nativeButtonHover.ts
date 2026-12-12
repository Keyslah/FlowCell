import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { NativeHoverGeometry } from "./nativeHoverShapes";

export const NATIVE_BUTTON_HOVER_EVENT = "flowcell-native-button-hover";

export interface NativeButtonHoverShape {
  key: string;
  /** A Button core; other shapes (fields, resize handles, close) only take input. */
  button: boolean;
  /** Allowed outside the window's clip rectangle (the close control). */
  ignoreClip?: boolean;
  geometry: NativeHoverGeometry;
}

export interface NativeButtonHoverShapes {
  session: string;
  revision: number;
  pixelRatio: number;
  enabled: boolean;
  suspended: boolean;
  clip: { x: number; y: number; width: number; height: number } | null;
  shapes: NativeButtonHoverShape[];
}

export interface NativeButtonHoverTransition {
  key: string;
  entered: boolean;
}

export interface NativeButtonHoverEvent {
  label: string;
  revision: number;
  transitions: NativeButtonHoverTransition[];
  hovered: string | null;
  inside: boolean;
}

let managedCount = 0;

/**
 * True while this window's Button hover comes from native hit testing. The
 * browser's own pointerenter/pointerleave then must not drive hover, so enter
 * and leave never fire twice once the window accepts the mouse.
 */
export function isNativeButtonHoverManaged(): boolean {
  return managedCount > 0;
}

export function retainNativeButtonHoverManaged(): () => void {
  managedCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    managedCount -= 1;
  };
}

/** Resolves true once Rust owns this window's hover and click-through. */
export async function publishNativeButtonHoverShapes(shapes: NativeButtonHoverShapes): Promise<boolean> {
  try {
    return await invoke<boolean>("publish_button_hover_shapes", { shapes });
  } catch {
    return false;
  }
}

export function clearNativeButtonHoverShapes(session: string): Promise<void> {
  return invoke("clear_button_hover_shapes", { session }).then(() => undefined, () => undefined);
}

export function listenNativeButtonHover(
  label: string,
  onEvent: (event: NativeButtonHoverEvent) => void
): Promise<UnlistenFn> {
  return listen<NativeButtonHoverEvent>(NATIVE_BUTTON_HOVER_EVENT, ({ payload }) => {
    if (payload?.label === label && Array.isArray(payload.transitions)) onEvent(payload);
  });
}
