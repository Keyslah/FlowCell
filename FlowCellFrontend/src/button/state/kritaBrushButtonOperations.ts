import type { ButtonStateDocument } from "../types.js";

export interface SavedBrush {
  id: string;
  revision: string;
  label: string;
  sourcePath: string;
}

export interface PendingBrushButtons {
  ids: string[];
  errors: { id: string; error: string }[];
}

export function createBrushSyncQueue(
  scan: () => Promise<PendingBrushButtons>,
  syncBrush: (id: string) => Promise<void>,
  onError: (message: string) => void
) {
  let stopped = false;
  let requested = false;
  let active: Promise<void> | undefined;
  let previousErrors = new Set<string>();

  async function drain() {
    try {
      while (requested && !stopped) {
        requested = false;
        const failures = new Set<string>();
        try {
          const { ids, errors } = await scan();
          for (const { id, error } of errors) failures.add(`${id}: ${error}`);
          for (const id of ids) {
            if (stopped) return;
            try {
              await syncBrush(id);
            } catch (error) {
              failures.add(`${id}: ${error instanceof Error ? error.message : String(error)}`);
            }
          }
        } catch (error) {
          failures.add(`Could not read saved Krita brushes: ${error}`);
        }
        const newErrors = [...failures].filter(message => !previousErrors.has(message));
        previousErrors = failures;
        if (!stopped && newErrors.length) onError(newErrors.join("\n"));
      }
    } finally {
      active = undefined;
    }
  }

  return {
    request(): Promise<void> {
      if (stopped) return Promise.resolve();
      requested = true;
      active ??= Promise.resolve().then(drain);
      return active;
    },
    stop() { stopped = true; }
  };
}

export function applySavedBrushLabels(document: ButtonStateDocument, brush: SavedBrush): void {
  for (const button of Object.values(document.buttons)) {
    if (button.metadata.kritaBrushId !== brush.id) continue;
    if (!button.metadata.kritaBrushLabel || button.label === button.metadata.kritaBrushLabel) {
      button.label = brush.label;
    }
    button.metadata.kritaBrushLabel = brush.label;
    button.metadata.kritaBrushRevision = brush.revision;
  }
}

