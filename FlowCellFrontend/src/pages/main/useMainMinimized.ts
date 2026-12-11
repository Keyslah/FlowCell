import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** Release Main's visual tree while keeping its background coordinators alive. */
export function useMainMinimized(): boolean {
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    const currentWindow = getCurrentWindow();
    let disposed = false;
    let revision = 0;
    let lastTarget: boolean | null = null;
    let stopResize: (() => void) | undefined;
    let stopFocus: (() => void) | undefined;

    const refresh = async () => {
      const currentRevision = ++revision;
      let next: boolean;
      try {
        next = await currentWindow.isMinimized();
      } catch (error) {
        console.warn("Could not read Main window minimized state.", error);
        return;
      }
      if (disposed || currentRevision !== revision) return;
      setMinimized(next);
      if (lastTarget === next) return;
      lastTarget = next;
      try {
        await invoke("set_main_webview_memory_target", { minimized: next });
      } catch (error) {
        if (lastTarget === next) lastTarget = null;
        console.warn("Could not update Main WebView memory target.", error);
      }
    };
    const onVisibilityChange = () => void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    void currentWindow.onResized(() => void refresh()).then((stop) => {
      if (disposed) stop();
      else { stopResize = stop; void refresh(); }
    }).catch((error) => console.warn("Could not watch Main window size.", error));
    void currentWindow.onFocusChanged(() => void refresh()).then((stop) => {
      if (disposed) stop();
      else { stopFocus = stop; void refresh(); }
    }).catch((error) => console.warn("Could not watch Main window focus.", error));
    void refresh();
    return () => {
      disposed = true;
      revision += 1;
      stopResize?.();
      stopFocus?.();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return minimized;
}
