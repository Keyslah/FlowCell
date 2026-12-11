import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ButtonStateDocument } from "../types";
import {
  createButtonDraftRequestId,
  requestButtonDraft,
  subscribeButtonDraftCancel,
  subscribeButtonDrafts
} from "../state/ButtonDraftBus";
import { mergeButtonWindowDraft } from "../windows/useButtonWindowDocument";

/**
 * The documents of a grouped window's Main settings-backed Pops, one per draft session.
 * Each is requested from Main and followed exactly like that Pop's own window would follow
 * it (this window is the requester), then merged with canonical rules the same way.
 */
export function useGroupedDraftDocuments(
  draftSessionIds: readonly string[],
  canonical: ButtonStateDocument | null
): Record<string, ButtonStateDocument> {
  const [drafts, setDrafts] = useState<Record<string, ButtonStateDocument>>({});
  const requestIds = useRef(new Map<string, string>());
  const signature = [...new Set(draftSessionIds)].sort().join("\n");

  useEffect(() => {
    if (!signature) return;
    const requesterLabel = getCurrentWindow().label;
    let cancelled = false;
    const cleanups: Array<() => void> = [];
    const addCleanup = (cleanup: () => void) => {
      if (cancelled) cleanup();
      else cleanups.push(cleanup);
    };
    for (const sessionId of signature.split("\n")) {
      const requestId = createButtonDraftRequestId(requesterLabel);
      requestIds.current.set(sessionId, requestId);
      void (async () => {
        addCleanup(await subscribeButtonDrafts(sessionId, (draft) => {
          if (!cancelled) setDrafts((current) => ({ ...current, [sessionId]: draft }));
        }, { requesterLabel, requestId }));
        addCleanup(await subscribeButtonDraftCancel(sessionId, () => {
          if (cancelled) return;
          setDrafts((current) => {
            if (!(sessionId in current)) return current;
            const remaining = { ...current };
            delete remaining[sessionId];
            return remaining;
          });
        }));
        if (!cancelled) await requestButtonDraft(sessionId, requesterLabel, requestId);
      })().catch((error) => console.error("A grouped Pop-out could not load its Buttons.", error));
    }
    return () => {
      cancelled = true;
      cleanups.splice(0).forEach((cleanup) => cleanup());
    };
  }, [signature]);

  // Like a Pop window, ask again after each canonical commit so the draft stays current.
  const canonicalRevision = canonical?.revision;
  const seenRevision = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (canonicalRevision === undefined) return;
    const previous = seenRevision.current;
    seenRevision.current = canonicalRevision;
    if (previous === undefined || previous === canonicalRevision || !signature) return;
    const requesterLabel = getCurrentWindow().label;
    for (const sessionId of signature.split("\n")) {
      const requestId = requestIds.current.get(sessionId);
      if (requestId) void requestButtonDraft(sessionId, requesterLabel, requestId).catch(() => {});
    }
  }, [canonicalRevision, signature]);

  return useMemo(() => {
    const merged: Record<string, ButtonStateDocument> = {};
    for (const sessionId of signature ? signature.split("\n") : []) {
      const draft = drafts[sessionId];
      if (draft) merged[sessionId] = mergeButtonWindowDraft(draft, canonical);
    }
    return merged;
  }, [drafts, canonical, signature]);
}
