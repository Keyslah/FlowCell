import { getCurrentWindow } from "@tauri-apps/api/window";
import type { FlowCellBounds } from "../../types";
import { resolveButtonWebviewPixelRatio } from "../windows/buttonWindowGeometry";

// A hold captures its actual core bounds before the asynchronous page opener runs.
// Each WebView owns its own map; unrelated Buttons never share an anchor.
const pending = new Map<string, Promise<FlowCellBounds | null>>();

export function captureInstalledPageAnchor(ownerId: string, element: Element): void {
  const rect = element.getBoundingClientRect();
  const ratio = resolveButtonWebviewPixelRatio(undefined, window.devicePixelRatio);
  const bounds = getCurrentWindow().innerPosition().then(position => ({
    Left: position.x + rect.left * ratio,
    Top: position.y + rect.top * ratio,
    Width: rect.width * ratio,
    Height: rect.height * ratio
  })).catch(() => null);
  pending.set(ownerId, bounds);
  window.setTimeout(() => { if (pending.get(ownerId) === bounds) pending.delete(ownerId); }, 5000);
}

export async function consumeInstalledPageAnchor(ownerId: string): Promise<FlowCellBounds | undefined> {
  const result = pending.get(ownerId);
  pending.delete(ownerId);
  return (await result) ?? undefined;
}
