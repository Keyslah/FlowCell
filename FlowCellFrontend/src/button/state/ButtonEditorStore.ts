import { useCallback, useMemo, useRef, useState } from "react";
import type { ButtonStateDocument } from "../types";
import { cloneButtonDocument } from "./buttonDefaults";
import { withCanonicalButtonInputs } from "../windows/buttonConfiguredInputs";

export interface ButtonDocumentTransactionOptions {
  label: string;
  coalesceKey?: string;
  coalesceWindowMs?: number;
  settingsFilePath?: { surfaceId: string; path: string | null };
}

export interface ButtonEditorNavigation {
  programName: string;
  panelName: string;
  surfaceId: string;
  focusedPlacementId: string | null;
  selectedPlacementIds: string[];
}

interface ButtonHistoryEntry {
  document: ButtonStateDocument;
  settingsFilePaths: Record<string, string | null>;
  navigation: ButtonEditorNavigation | null;
  label: string;
  coalesceKey?: string;
  timestamp: number;
}

interface ButtonEditorHistoryState {
  committed: ButtonStateDocument;
  draft: ButtonStateDocument;
  settingsFilePaths: Record<string, string | null>;
  historyNavigation: { selection: ButtonEditorNavigation | null } | null;
  past: ButtonHistoryEntry[];
  future: ButtonHistoryEntry[];
}

export interface ButtonEditorStore {
  committed: ButtonStateDocument;
  draft: ButtonStateDocument;
  settingsFilePaths: Record<string, string | null>;
  historyNavigation: { selection: ButtonEditorNavigation | null } | null;
  rememberSettingsFile: (surfaceId: string, path: string | null) => void;
  canUndo: boolean;
  canRedo: boolean;
  current: () => ButtonStateDocument;
  transact: (
    update: (draft: ButtonStateDocument) => void | ButtonStateDocument,
    options: ButtonDocumentTransactionOptions
  ) => void;
  undo: () => void;
  redo: () => void;
  acceptSaved: (document: ButtonStateDocument) => void;
  acceptScopedSaved: (
    document: ButtonStateDocument,
    applySavedScope: (draft: ButtonStateDocument, saved: ButtonStateDocument) => void
  ) => void;
  cancel: () => void;
  resetFromRepository: (document: ButtonStateDocument) => void;
  syncConfiguredInputs: (document: ButtonStateDocument) => void;
}

const HISTORY_LIMIT = 150;

export function applyButtonDocumentTransaction(
  document: ButtonStateDocument,
  update: (draft: ButtonStateDocument) => void | ButtonStateDocument
): ButtonStateDocument {
  const next = cloneButtonDocument(document);
  return update(next) ?? next;
}

export function useButtonEditorStore(
  initialDocument: ButtonStateDocument,
  captureNavigation?: () => ButtonEditorNavigation | null
): ButtonEditorStore {
  const [state, setState] = useState<ButtonEditorHistoryState>(() => ({
    committed: cloneButtonDocument(initialDocument),
    draft: cloneButtonDocument(initialDocument),
    settingsFilePaths: {},
    historyNavigation: null,
    past: [],
    future: []
  }));
  const draftRef = useRef(state.draft);
  const captureNavigationRef = useRef(captureNavigation);
  captureNavigationRef.current = captureNavigation;
  draftRef.current = state.draft;

  const transact = useCallback<ButtonEditorStore["transact"]>((update, options) => {
    const navigation = captureNavigationRef.current?.() ?? null;
    setState((current) => {
      const nextDraft = applyButtonDocumentTransaction(current.draft, update);
      const now = Date.now();
      const last = current.past[current.past.length - 1];
      const coalesce = Boolean(
        options.coalesceKey &&
        current.future.length === 0 &&
        last?.coalesceKey === options.coalesceKey &&
        now - last.timestamp <= (options.coalesceWindowMs ?? 600)
      );
      const past = coalesce
        ? current.past.map((entry, index) =>
            index === current.past.length - 1 ? { ...entry, timestamp: now } : entry
          )
        : [
            ...current.past,
            {
              document: cloneButtonDocument(current.draft),
              settingsFilePaths: current.settingsFilePaths,
              navigation,
              label: options.label,
              coalesceKey: options.coalesceKey,
              timestamp: now
            }
          ].slice(-HISTORY_LIMIT);
      const settingsFilePaths = options.settingsFilePath
        ? { ...current.settingsFilePaths, [options.settingsFilePath.surfaceId]: options.settingsFilePath.path }
        : current.settingsFilePaths;
      return { ...current, draft: nextDraft, settingsFilePaths, past, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    const navigation = captureNavigationRef.current?.() ?? null;
    setState((current) => {
      const previous = current.past[current.past.length - 1];
      if (!previous) return current;
      return {
        ...current,
        draft: cloneButtonDocument(previous.document),
        settingsFilePaths: previous.settingsFilePaths,
        historyNavigation: { selection: previous.navigation },
        past: current.past.slice(0, -1),
        future: [
          {
            document: cloneButtonDocument(current.draft),
            settingsFilePaths: current.settingsFilePaths,
            navigation,
            label: previous.label,
            timestamp: Date.now()
          },
          ...current.future
        ].slice(0, HISTORY_LIMIT)
      };
    });
  }, []);

  const redo = useCallback(() => {
    const navigation = captureNavigationRef.current?.() ?? null;
    setState((current) => {
      const next = current.future[0];
      if (!next) return current;
      return {
        ...current,
        draft: cloneButtonDocument(next.document),
        settingsFilePaths: next.settingsFilePaths,
        historyNavigation: { selection: next.navigation },
        past: [
          ...current.past,
          {
            document: cloneButtonDocument(current.draft),
            settingsFilePaths: current.settingsFilePaths,
            navigation,
            label: next.label,
            timestamp: Date.now()
          }
        ].slice(-HISTORY_LIMIT),
        future: current.future.slice(1)
      };
    });
  }, []);

  const acceptSaved = useCallback((document: ButtonStateDocument) => {
    setState({
      committed: cloneButtonDocument(document),
      draft: cloneButtonDocument(document),
      settingsFilePaths: {},
      historyNavigation: null,
      past: [],
      future: []
    });
  }, []);

  // A successful scoped save is no longer undoable, including its file association.
  // Rebase the association through history just as acceptScopedSaved rebases the document.
  const rememberSettingsFile = useCallback((surfaceId: string, path: string | null) => {
    setState((current) => {
      const remember = (paths: Record<string, string | null>) => ({ ...paths, [surfaceId]: path });
      return {
        ...current,
        settingsFilePaths: remember(current.settingsFilePaths),
        past: current.past.map((entry) => ({ ...entry, settingsFilePaths: remember(entry.settingsFilePaths) })),
        future: current.future.map((entry) => ({ ...entry, settingsFilePaths: remember(entry.settingsFilePaths) }))
      };
    });
  }, []);

  const acceptScopedSaved = useCallback<ButtonEditorStore["acceptScopedSaved"]>((
    document,
    applySavedScope
  ) => {
    setState((current) => {
      const saved = cloneButtonDocument(document);
      const rebase = (source: ButtonStateDocument): ButtonStateDocument => {
        const next = cloneButtonDocument(source);
        applySavedScope(next, saved);
        next.revision = saved.revision;
        return next;
      };
      return {
        committed: saved,
        draft: rebase(current.draft),
        settingsFilePaths: current.settingsFilePaths,
        historyNavigation: current.historyNavigation,
        past: current.past.map((entry) => ({
          ...entry,
          document: rebase(entry.document)
        })),
        future: current.future.map((entry) => ({
          ...entry,
          document: rebase(entry.document)
        }))
      };
    });
  }, []);

  const cancel = useCallback(() => {
    setState((current) => ({
      ...current,
      draft: cloneButtonDocument(current.committed),
      past: [],
      future: []
    }));
  }, []);

  const resetFromRepository = useCallback((document: ButtonStateDocument) => {
    setState({
      committed: cloneButtonDocument(document),
      draft: cloneButtonDocument(document),
      settingsFilePaths: {},
      historyNavigation: null,
      past: [],
      future: []
    });
  }, []);

  const syncConfiguredInputs = useCallback((document: ButtonStateDocument) => {
    setState((current) => ({
      ...current,
      committed: withCanonicalButtonInputs(current.committed, document),
      draft: withCanonicalButtonInputs(current.draft, document),
      past: current.past.map((entry) => ({ ...entry, document: withCanonicalButtonInputs(entry.document, document) })),
      future: current.future.map((entry) => ({ ...entry, document: withCanonicalButtonInputs(entry.document, document) }))
    }));
  }, []);

  return useMemo(() => ({
    committed: state.committed,
    draft: state.draft,
    settingsFilePaths: state.settingsFilePaths,
    historyNavigation: state.historyNavigation,
    rememberSettingsFile,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    current: () => draftRef.current,
    transact,
    undo,
    redo,
    acceptSaved,
    acceptScopedSaved,
    cancel,
    resetFromRepository,
    syncConfiguredInputs
  }), [state, transact, undo, redo, acceptSaved, acceptScopedSaved, cancel, resetFromRepository, syncConfiguredInputs, rememberSettingsFile]);
}
