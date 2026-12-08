import type { ButtonStateDocument } from "../types.js";
import { loadButtonStateDocument, saveButtonStateDocument } from "./ButtonStateRepository.js";
import { publishButtonCommit } from "./ButtonDraftBus.js";

export async function commitWindowBounds(
  initial: ButtonStateDocument,
  update: (current: ButtonStateDocument) => ButtonStateDocument | null
): Promise<void> {
  let current = initial;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const next = update(current);
    if (!next) return;
    try {
      const saved = await saveButtonStateDocument(next, current.revision);
      await publishButtonCommit(saved);
      return;
    } catch (error) {
      if (attempt === 4 || !String(error).includes("Button state changed before Save.")) throw error;
      current = await loadButtonStateDocument();
    }
  }
}
