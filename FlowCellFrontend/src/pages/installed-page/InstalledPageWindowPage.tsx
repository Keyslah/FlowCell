import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useMemo, useRef, useState } from "react";

import type { InstalledPageWindowContext } from "../../lib/windowContext";
import { installProgramUndoKeys, trackProgramAction, type ProgramUndoShortcut } from "../../lib/programUndo";
import { forwardProgramUndo } from "../../lib/tauri";
import {
  isInstalledPageCoreActionPlan,
  runInstalledPageCoreAction
} from "./installedPageCoreBroker";
import "./installedPageWindowPage.css";

interface InstalledPageTextResource {
  path: string;
  content: string;
}

interface InstalledPageAssetResource {
  path: string;
  mimeType: string;
  base64: string;
}

export interface InstalledPageDescriptor {
  ownerButtonId: string;
  programId: string;
  programName: string;
  panelName: string;
  fileName: string;
  sourceRecordId: string;
  installedOwnerRoot: string;
  pageId: string;
  label: string;
  tooltip: string;
  entryHtml: string;
  scripts: InstalledPageTextResource[];
  styles: InstalledPageTextResource[];
  assets: InstalledPageAssetResource[];
  window: {
    title: string;
    width: number;
    height: number;
    minWidth: number;
    minHeight: number;
    frameless?: boolean;
    alwaysOnTop: boolean;
  };
  declaredResourcePaths: string[];
  declaredActions: unknown[];
  declaredCapabilities: string[];
  ownerRuntimeStateNamespace: string;
  sharedProgramDataNamespace?: string;
  supportedDataFormats: string[];
  config: unknown;
  refreshEvents: string[];
  themeContribution?: { version: 1; persistentFieldIds: string[]; assetFieldIds: string[] } | null;
  sourceId?: string | null;
  sourceVersion?: string | null;
  embeddedTheme?: boolean;
  /** Internal Core-owned shipped page; never resolved as an installed source. */
  coreOwned?: boolean;
}

export interface TrustedBuiltinPage {
  descriptor: InstalledPageDescriptor;
  runAction(actionId: string, payload: unknown): Promise<unknown>;
}

interface PageRequestMessage {
  channel: "flowcell-installed-page";
  type: "request";
  nonce: string;
  requestId: string;
  actionId: string;
  payload: unknown;
}

interface PageSecurityProbeMessage {
  channel: "flowcell-installed-page";
  type: "security-probe";
  nonce: string;
  href: string;
  hasTauriInternals: boolean;
  hasTauriInvoke: boolean;
  hasTauriGlobal: boolean;
  hasNodeProcess: boolean;
  hasFlowcellPage: boolean;
  hasRawWryIpc: boolean;
}

interface PageUndoMessage {
  channel: "flowcell-installed-page";
  type: "undo";
  nonce: string;
  requestId: string;
  shortcut: ProgramUndoShortcut;
}

interface InstalledPageNativeMessage {
  messageJson: string;
}

interface CompletedPageActionResult {
  kind: "complete";
  value: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPageRequestMessage(value: unknown, nonce: string): value is PageRequestMessage {
  if (!isRecord(value)) return false;
  return value.channel === "flowcell-installed-page" &&
    value.type === "request" &&
    value.nonce === nonce &&
    typeof value.requestId === "string" &&
    value.requestId.length > 0 &&
    value.requestId.length <= 160 &&
    typeof value.actionId === "string" &&
    value.actionId.length > 0 &&
    value.actionId.length <= 160;
}

function isPageUndoMessage(value: unknown, nonce: string): value is PageUndoMessage {
  return isRecord(value) && value.channel === "flowcell-installed-page" &&
    value.type === "undo" && value.nonce === nonce &&
    typeof value.requestId === "string" && value.requestId.length > 0 && value.requestId.length <= 160 &&
    (value.shortcut === "undo" || value.shortcut === "redo-shift-z" || value.shortcut === "redo-y");
}

function isPageSecurityProbeMessage(
  value: unknown,
  nonce: string
): value is PageSecurityProbeMessage {
  if (!isRecord(value)) return false;
  return value.channel === "flowcell-installed-page" &&
    value.type === "security-probe" &&
    value.nonce === nonce &&
    typeof value.href === "string" &&
    typeof value.hasTauriInternals === "boolean" &&
    typeof value.hasTauriInvoke === "boolean" &&
    typeof value.hasTauriGlobal === "boolean" &&
    typeof value.hasNodeProcess === "boolean" &&
    typeof value.hasFlowcellPage === "boolean" &&
    typeof value.hasRawWryIpc === "boolean";
}

function escapeInlineScript(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script");
}

function replaceDeclaredAssetPaths(
  source: string,
  assets: readonly InstalledPageAssetResource[]
): string {
  return [...assets]
    .sort((left, right) => right.path.length - left.path.length)
    .reduce((current, asset) => {
      const dataUrl = `data:${asset.mimeType};base64,${asset.base64}`;
      return current.split(asset.path).join(dataUrl);
    }, source);
}

function insertBeforeClosingTag(source: string, tag: "head" | "body", content: string): string {
  const pattern = new RegExp(`</${tag}\\s*>`, "i");
  if (pattern.test(source)) return source.replace(pattern, `${content}</${tag}>`);
  if (tag === "head") return `${content}${source}`;
  return `${source}${content}`;
}

function sanitizeEntryHtml(source: string): string {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  parsed.querySelectorAll(
    "script, style, link, base, iframe, frame, frameset, object, embed, portal, template, meta[http-equiv]"
  ).forEach((element) => element.remove());
  parsed.querySelectorAll("*").forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLocaleLowerCase("en");
      const value = attribute.value.trim().toLocaleLowerCase("en");
      const isEventHandler = name.startsWith("on");
      const isActiveDocumentAttribute = [
        "srcdoc", "action", "formaction", "ping", "integrity", "nonce"
      ].includes(name);
      const isUnsafeUrl = ["src", "href", "xlink:href", "poster"].includes(name) &&
        Boolean(value) &&
        !value.startsWith("data:") &&
        !value.startsWith("blob:") &&
        !value.startsWith("#");
      if (isEventHandler || isActiveDocumentAttribute || isUnsafeUrl || name === "style") {
        element.removeAttribute(attribute.name);
      }
    }
  });
  return `<!doctype html>\n${parsed.documentElement.outerHTML}`;
}

function buildBridgeSource(descriptor: InstalledPageDescriptor, nonce: string): string {
  const publicDescriptor = {
    pageId: descriptor.pageId,
    programName: descriptor.programName,
    label: descriptor.label,
    tooltip: descriptor.tooltip,
    config: descriptor.config,
    assets: Object.fromEntries(descriptor.assets.map((asset) => [
      asset.path,
      `data:${asset.mimeType};base64,${asset.base64}`
    ])),
    refreshEvents: descriptor.refreshEvents,
    themeContribution: descriptor.themeContribution,
    embeddedTheme: descriptor.embeddedTheme === true,
    coreOwned: descriptor.coreOwned === true,
    frameless: descriptor.window?.frameless === true
  };
  return escapeInlineScript(`(() => {
    "use strict";
    const channel = "flowcell-installed-page";
    const nonce = ${JSON.stringify(nonce)};
    const nativePostMessage = window.ipc && typeof window.ipc.postMessage === "function"
      ? window.ipc.postMessage.bind(window.ipc)
      : null;
    if (!nativePostMessage) throw new Error("The isolated FlowCell page bridge is unavailable.");
    const sendNative = (message) => nativePostMessage(JSON.stringify(message));
    const tauriInternals = window.__TAURI_INTERNALS__;
    const hasTauriInternals = Object.prototype.hasOwnProperty.call(window, "__TAURI_INTERNALS__");
    const hasTauriInvoke = Boolean(tauriInternals && typeof tauriInternals.invoke === "function");
    const hasTauriGlobal = Object.prototype.hasOwnProperty.call(window, "__TAURI__");
    const hasNodeProcess = Boolean(window.process && window.process.versions && window.process.versions.node);
    const sendSecurityProbe = (hasFlowcellPage) => sendNative(Object.freeze({
      channel,
      type: "security-probe",
      nonce,
      href: window.location.href,
      hasTauriInternals,
      hasTauriInvoke,
      hasTauriGlobal,
      hasNodeProcess,
      hasFlowcellPage,
      hasRawWryIpc: Boolean(window.ipc && typeof window.ipc.postMessage === "function")
    }));
    if (hasTauriInternals || hasTauriInvoke || hasTauriGlobal || hasNodeProcess) {
      sendSecurityProbe(false);
      throw new Error("Installed page isolation failed closed because a privileged runtime was exposed.");
    }
    const pending = new Map();
    let sequence = 0;
    let themeHandler = null;
    let activeThemeRequest = null;
    const themeCancelled = () => new Error("FLOWCELL_THEME_OUTCOME_UNKNOWN: The Theme operation stopped waiting. Blender may already have changed; refresh before retrying.");
    const descriptor = Object.freeze(${JSON.stringify(publicDescriptor)});
    const request = (actionId, payload = {}) => new Promise((resolve, reject) => {
      const themeRequest = activeThemeRequest;
      if (themeRequest && themeRequest.cancelled) { reject(themeCancelled()); return; }
      if (typeof actionId !== "string" || !actionId.trim()) {
        reject(new Error("A declared page action ID is required."));
        return;
      }
      const requestId = String(Date.now()) + "-" + String(++sequence);
      pending.set(requestId, { resolve, reject, themeRequest });
      sendNative({ channel, type: "request", nonce, requestId, actionId, payload });
    });
    if (!descriptor.coreOwned) (${installProgramUndoKeys.toString()})(window, (shortcut) => new Promise((resolve, reject) => {
      const requestId = "undo-" + String(Date.now()) + "-" + String(++sequence);
      pending.set(requestId, { resolve, reject });
      sendNative({ channel, type: "undo", nonce, requestId, shortcut });
    }), (error) => {
      const notice = document.createElement("div");
      notice.setAttribute("role", "alert");
      notice.textContent = "Undo/Redo: " + String(error && error.message || error);
      notice.style.cssText = "position:fixed;bottom:12px;left:12px;right:12px;padding:10px;background:#302329;color:#fff;z-index:2147483647;pointer-events:none;border-radius:6px";
      document.body.appendChild(notice);
      setTimeout(() => notice.remove(), 5000);
    });
    Object.defineProperty(window, "flowcellPage", {
      value: Object.freeze({ descriptor, request,
        close: () => { if (descriptor.frameless) sendNative({ channel, type: "close", nonce }); },
        setThemeHandler: (handler) => { themeHandler = typeof handler === "function" ? handler : null; },
        themeReady: () => { if (descriptor.embeddedTheme) sendNative({ channel, type: "theme-ready", nonce }); },
        themeLibrary: (action) => {
          if (!descriptor.embeddedTheme || !["save", "open", "previous", "next"].includes(action)) return;
          sendNative({ channel, type: "theme-library", nonce, action });
        }
      }),
      writable: false,
      configurable: false
    });
    sendSecurityProbe(Boolean(window.flowcellPage && typeof window.flowcellPage.request === "function"));
    addEventListener("message", (event) => {
      if (event.source !== window || !event.data || event.data.channel !== channel ||
          event.data.nonce !== nonce) return;
      if (event.data.type === "theme-cancel" && descriptor.embeddedTheme) {
        if (!activeThemeRequest || activeThemeRequest.id !== event.data.requestId) return;
        activeThemeRequest.cancelled = true;
        for (const [requestId, entry] of pending) {
          if (entry.themeRequest !== activeThemeRequest) continue;
          pending.delete(requestId);
          entry.reject(themeCancelled());
        }
      } else if (event.data.type === "theme-request" && descriptor.embeddedTheme) {
        const message = event.data;
        if (activeThemeRequest) {
          sendNative({ channel, type: "theme-response", nonce, requestId: message.requestId,
            ok: false, result: null, error: "A program Theme operation is already running." });
          return;
        }
        const themeRequest = { id: message.requestId, cancelled: false };
        activeThemeRequest = themeRequest;
        Promise.resolve().then(() => {
          if (themeRequest.cancelled) throw themeCancelled();
          if (!themeHandler) throw new Error("The program Theme controls are still loading.");
          return themeHandler(message.operation, message.value);
        }).then((result) => {
          if (themeRequest.cancelled) throw themeCancelled();
          return result;
        }).then((result) => sendNative({ channel, type: "theme-response", nonce,
          requestId: message.requestId, ok: true, result: result ?? null, error: null
        }), (error) => sendNative({ channel, type: "theme-response", nonce,
          requestId: message.requestId, ok: false, result: null, error: String(error && error.message || error)
        })).finally(() => { if (activeThemeRequest === themeRequest) activeThemeRequest = null; });
      } else if (event.data.type === "response") {
        const entry = pending.get(event.data.requestId);
        if (!entry) return;
        pending.delete(event.data.requestId);
        if (event.data.ok === true) entry.resolve(event.data.result);
        else entry.reject(new Error(typeof event.data.error === "string" ? event.data.error : "Page action failed."));
      } else if (event.data.type === "refresh") {
        dispatchEvent(new CustomEvent("flowcell:page-refresh", { detail: {
          eventId: event.data.eventId,
          payload: event.data.payload
        }}));
      }
    });
    addEventListener("DOMContentLoaded", () => {
      document.addEventListener("submit", (event) => event.preventDefault(), true);
      document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target.closest("a") : null;
        if (target) event.preventDefault();
      }, true);
      dispatchEvent(new CustomEvent("flowcell:page-ready", { detail: descriptor }));
    }, { once: true });
  })();`);
}

function buildIsolatedPageDocument(descriptor: InstalledPageDescriptor, nonce: string): string {
  const csp = [
    "default-src 'none'",
    "base-uri 'none'",
    "connect-src 'none'",
    "child-src 'none'",
    "font-src data:",
    "form-action 'none'",
    "frame-src 'none'",
    "img-src data: blob:",
    "manifest-src 'none'",
    "media-src data: blob:",
    "object-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "worker-src 'none'"
  ].join("; ");
  const head = [
    `<meta http-equiv="Content-Security-Policy" content=${JSON.stringify(csp)}>`,
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...descriptor.styles.map((style) =>
      `<style data-flowcell-page-resource=${JSON.stringify(style.path)}>${replaceDeclaredAssetPaths(style.content, descriptor.assets)}</style>`
    )
  ].join("\n");
  const scripts = [
    `<script>${buildBridgeSource(descriptor, nonce)}</script>`,
    ...descriptor.scripts.map((script) =>
      `<script data-flowcell-page-resource=${JSON.stringify(script.path)}>${escapeInlineScript(
        replaceDeclaredAssetPaths(script.content, descriptor.assets)
      )}</script>`
    )
  ].join("\n");
  let document = sanitizeEntryHtml(
    replaceDeclaredAssetPaths(descriptor.entryHtml, descriptor.assets)
  );
  document = insertBeforeClosingTag(document, "head", head);
  document = insertBeforeClosingTag(document, "body", scripts);
  return document;
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function revealInstalledPageError(
  reason: unknown,
  isDisposed: () => boolean,
  reveal: (message: string) => void
): Promise<void> {
  if (isDisposed()) return;
  const message = formatError(reason);
  try {
    await invoke<void>("unmount_installed_page_webview");
  } catch {
    if (!isDisposed()) await getCurrentWindow().destroy().catch(() => {});
    return;
  }
  if (!isDisposed()) reveal(message);
}

export interface InstalledPageThemeBridge {
  request(operation: "capture" | "validate" | "stage" | "apply" | "refresh" | "policy" | "set-active", value?: unknown): Promise<unknown>;
}

export default function InstalledPageWindowPage({
  context, embedded = false, embeddedVisible = true, onThemeBridge, onThemeLibrary, builtinPage, canClose
}: {
  context: InstalledPageWindowContext;
  embedded?: boolean;
  embeddedVisible?: boolean;
  canClose?: () => boolean;
  onThemeBridge?: (bridge: InstalledPageThemeBridge | null) => void;
  onThemeLibrary?: (action: "save" | "open" | "previous" | "next") => void;
  /** Only trusted bundled Core callers can supply this renderer/action adapter. */
  builtinPage?: TrustedBuiltinPage;
}) {
  const [descriptor, setDescriptor] = useState<InstalledPageDescriptor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isolationVerified, setIsolationVerified] = useState(false);
  const [themeReady, setThemeReady] = useState(false);
  const closeInProgressRef = useRef(false);
  const hostRef = useRef<HTMLElement | null>(null);
  const visibleRef = useRef(embeddedVisible);
  visibleRef.current = embeddedVisible;
  const callbacksRef = useRef({ onThemeBridge, onThemeLibrary, canClose });
  callbacksRef.current = { onThemeBridge, onThemeLibrary, canClose };
  const themeRequests = useRef(new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; operation: string }>());
  const readBounds = () => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!embedded || !rect) return undefined;
    const ratio = window.devicePixelRatio || 1;
    return { visible: visibleRef.current && rect.width > 0 && rect.height > 0, x: Math.max(0, Math.round(rect.left * ratio)), y: Math.max(0, Math.round(rect.top * ratio)),
      width: Math.max(1, Math.round(rect.width * ratio)), height: Math.max(1, Math.round(rect.height * ratio)) };
  };
  const nonce = useMemo(() => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }, []);
  const pageDocument = useMemo(
    () => descriptor ? buildIsolatedPageDocument(descriptor, nonce) : "",
    [descriptor, nonce]
  );

  useEffect(() => {
    let disposed = false;
    setDescriptor(null);
    setError(null);
    setIsolationVerified(false);
    setThemeReady(false);
    if (builtinPage) {
      setDescriptor({ ...builtinPage.descriptor, embeddedTheme: embedded, coreOwned: true });
      return () => { disposed = true; };
    }
    void invoke<InstalledPageDescriptor>("resolve_installed_page", {
      ownerButtonId: context.ownerButtonId,
      programName: context.programName,
      panelName: context.panelName,
      fileName: context.fileName,
      pageId: context.pageId
    }).then(async (resolved) => {
      if (disposed) return;
      setDescriptor({ ...resolved, embeddedTheme: embedded });
      if (!embedded) await getCurrentWindow().setTitle(`FlowCell - ${resolved.window.title}`).catch(() => {});
    }).catch((reason) => {
      if (!disposed) setError(formatError(reason));
    });
    return () => {
      disposed = true;
    };
  }, [context, embedded, builtinPage]);

  useEffect(() => {
    if (!descriptor) return;
    let disposed = false;
    let unlistenNative: UnlistenFn | null = null;
    let unlistenClose: UnlistenFn | null = null;
    let unlistenResize: UnlistenFn | null = null;
    let boundsObserver: ResizeObserver | null = null;
    let updateBounds: (() => void) | null = null;
    let isolationProofReceived = false;
    let isolationProofTimeout: ReturnType<typeof setTimeout> | null = null;
    const currentWindow = getCurrentWindow();
    const failPage = (reason: unknown) => {
      void revealInstalledPageError(reason, () => disposed, (message) => {
        setDescriptor(null);
        setIsolationVerified(false);
        setError(message);
      });
    };
    const postToPage = (message: Record<string, unknown>) =>
      invoke<void>("post_installed_page_webview_message", {
        messageJson: JSON.stringify(message)
      });
    const handlePageRequest = (message: PageRequestMessage) => {
      if (disposed) return;
      const payloadJson = JSON.stringify(message.payload ?? null);
      if (payloadJson.length > 1024 * 1024) {
        void postToPage({
          channel: "flowcell-installed-page",
          type: "response",
          nonce,
          requestId: message.requestId,
          ok: false,
          error: "Page action payload exceeds the 1 MiB request limit."
        }).catch((reason) => {
          if (!disposed) failPage(reason);
        });
        return;
      }
      const identity = {
        ownerButtonId: context.ownerButtonId,
        programName: context.programName,
        panelName: context.panelName,
        fileName: context.fileName,
        pageId: context.pageId
      };
      const runAction = builtinPage
        ? () => builtinPage.runAction(message.actionId, message.payload)
        : () => trackProgramAction(context.programName, () => invoke<CompletedPageActionResult | unknown>("run_installed_page_action", {
        ...identity,
        actionId: message.actionId,
        payloadJson
      }).then(async (runResult) => {
        if (isInstalledPageCoreActionPlan(runResult)) {
          const brokerResponse = await runInstalledPageCoreAction(
            identity,
            message.actionId,
            runResult
          );
          return invoke<unknown>("complete_installed_page_core_action", {
            ...identity,
            actionId: message.actionId,
            responseJson: JSON.stringify(brokerResponse)
          });
        }
        if (!isRecord(runResult) || runResult.kind !== "complete") {
          throw new Error("Installed page action returned an invalid broker result.");
        }
        return (runResult as unknown as CompletedPageActionResult).value;
      }));
      void runAction().then((result) => postToPage({
        channel: "flowcell-installed-page",
        type: "response",
        nonce,
        requestId: message.requestId,
        ok: true,
        result
      })).catch((reason) => {
        void postToPage({
          channel: "flowcell-installed-page",
          type: "response",
          nonce,
          requestId: message.requestId,
          ok: false,
          error: formatError(reason)
        }).catch((postReason) => {
          if (!disposed) failPage(postReason);
        });
      });
    };
    void (async () => {
      const disposeNative = await listen<InstalledPageNativeMessage>(
        "flowcell-installed-page-native-message",
        (event) => {
          if (disposed || typeof event.payload?.messageJson !== "string") return;
          let message: unknown;
          try {
            message = JSON.parse(event.payload.messageJson);
          } catch {
            return;
          }
          if (isRecord(message) && message.channel === "flowcell-installed-page" && message.nonce === nonce) {
            if (message.type === "close" && descriptor.window.frameless) {
              void currentWindow.close().catch((reason) => setError(formatError(reason)));
              return;
            }
            if (message.type === "theme-ready") { setThemeReady(true); return; }
            if (message.type === "theme-response" && typeof message.requestId === "string") {
              const pending = themeRequests.current.get(message.requestId);
              if (pending) {
                clearTimeout(pending.timer);
                themeRequests.current.delete(message.requestId);
                if (message.ok === true) pending.resolve(message.result);
                else pending.reject(new Error(String(message.error || "Program Theme operation failed.")));
              }
              return;
            }
            if (message.type === "theme-library" && ["save", "open", "previous", "next"].includes(String(message.action))) {
              callbacksRef.current.onThemeLibrary?.(message.action as "save" | "open" | "previous" | "next");
              return;
            }
          }
          if (isPageSecurityProbeMessage(message, nonce)) {
            isolationProofReceived = true;
            if (isolationProofTimeout !== null) {
              clearTimeout(isolationProofTimeout);
              isolationProofTimeout = null;
            }
            const verified = message.href === "https://flowcell-page.localhost/index.html" &&
              !message.hasTauriInternals &&
              !message.hasTauriInvoke &&
              !message.hasTauriGlobal &&
              !message.hasNodeProcess &&
              message.hasFlowcellPage &&
              message.hasRawWryIpc;
            setIsolationVerified(verified);
            if (!verified) {
              failPage("Installed page isolation failed closed because its default execution context was not isolated.");
            }
            return;
          }
          if (isPageUndoMessage(message, nonce)) {
            if (builtinPage) return;
            const request = message;
            void forwardProgramUndo(request.shortcut, context.programName).then(() => postToPage({
              channel: "flowcell-installed-page", type: "response", nonce,
              requestId: request.requestId, ok: true, result: null
            })).catch((reason) => postToPage({
              channel: "flowcell-installed-page", type: "response", nonce,
              requestId: request.requestId, ok: false, error: formatError(reason)
            }));
            return;
          }
          if (isPageRequestMessage(message, nonce)) handlePageRequest(message);
        }
      );
      if (disposed) {
        disposeNative();
        return;
      }
      unlistenNative = disposeNative;
      const disposeClose = await currentWindow.onCloseRequested((event) => {
        event.preventDefault();
        if (callbacksRef.current.canClose?.() === false) return;
        if (closeInProgressRef.current) return;
        closeInProgressRef.current = true;
        void (async () => {
          let childUnmounted = false;
          try {
            await invoke<void>("unmount_installed_page_webview");
            childUnmounted = true;
          } catch {
            // Destroying the parent is the safe fallback when the raw child cannot unmount.
          }
          try {
            await currentWindow.destroy();
          } catch (reason) {
            if (childUnmounted && !disposed) setError(formatError(reason));
          } finally {
            closeInProgressRef.current = false;
          }
        })();
      });
      if (disposed) {
        disposeClose();
        await invoke("unmount_installed_page_webview").catch(() => {});
        return;
      }
      unlistenClose = disposeClose;
      await invoke("mount_installed_page_webview", {
        html: pageDocument,
        nonce,
        bounds: readBounds()
      });
      if (disposed) {
        await invoke("unmount_installed_page_webview").catch(() => {});
        return;
      }
      if (!isolationProofReceived) {
        isolationProofTimeout = setTimeout(() => {
          isolationProofTimeout = null;
          if (disposed || isolationProofReceived) return;
          failPage("Installed page isolation failed closed because its default-world proof was not received.");
        }, 5_000);
      }
      const disposeResize = await currentWindow.onResized(({ payload }) => {
        void invoke("resize_installed_page_webview", {
          width: payload.width,
          height: payload.height,
          bounds: readBounds()
        }).catch((reason) => {
          if (!disposed) failPage(reason);
        });
      });
      if (disposed) disposeResize(); else unlistenResize = disposeResize;
      if (embedded && hostRef.current) {
        updateBounds = () => {
          const bounds = readBounds();
          if (bounds && !disposed) void invoke("resize_installed_page_webview", {
            width: bounds.width, height: bounds.height, bounds
          }).catch((reason) => { if (!disposed) failPage(reason); });
        };
        boundsObserver = new ResizeObserver(updateBounds);
        boundsObserver.observe(hostRef.current);
        window.addEventListener("scroll", updateBounds, true);
      }
    })().catch((reason) => {
      if (!disposed) failPage(reason);
    });
    return () => {
      disposed = true;
      if (isolationProofTimeout !== null) clearTimeout(isolationProofTimeout);
      unlistenNative?.();
      unlistenClose?.();
      unlistenResize?.();
      boundsObserver?.disconnect();
      if (updateBounds) window.removeEventListener("scroll", updateBounds, true);
      for (const pending of themeRequests.current.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error(`${pending.operation === "apply" ? "FLOWCELL_THEME_OUTCOME_UNKNOWN: " : ""}The selected program Theme changed before the operation completed.`));
      }
      themeRequests.current.clear();
      callbacksRef.current.onThemeBridge?.(null);
      void invoke("unmount_installed_page_webview").catch(() => {});
    };
  }, [context, descriptor, nonce, pageDocument, embedded, builtinPage]);

  useEffect(() => {
    if (!descriptor || !isolationVerified || descriptor.refreshEvents.length === 0) return;
    let disposed = false;
    const unlisten: UnlistenFn[] = [];
    const failPage = (reason: unknown) => {
      void revealInstalledPageError(reason, () => disposed, (message) => {
        setDescriptor(null);
        setIsolationVerified(false);
        setError(message);
      });
    };
    void Promise.all(descriptor.refreshEvents.map(async (eventId) => {
      const dispose = await listen<unknown>(eventId, (event) => {
        void invoke("post_installed_page_webview_message", {
          messageJson: JSON.stringify({
            channel: "flowcell-installed-page",
            type: "refresh",
            nonce,
            eventId,
            payload: event.payload
          })
        }).catch((reason) => {
          if (!disposed) failPage(reason);
        });
      });
      if (disposed) dispose(); else unlisten.push(dispose);
    })).catch((reason) => {
      if (!disposed) failPage(reason);
    });
    return () => {
      disposed = true;
      unlisten.forEach((dispose) => dispose());
    };
  }, [descriptor, isolationVerified, nonce]);

  useEffect(() => {
    if (!embedded || !isolationVerified) return;
    const bounds = readBounds();
    if (bounds) void invoke("resize_installed_page_webview", { width: bounds.width, height: bounds.height, bounds }).catch(() => {});
  }, [embedded, embeddedVisible, isolationVerified]);

  useEffect(() => {
    if (!embedded || !isolationVerified) return;
    if (!themeReady) return;
    callbacksRef.current.onThemeBridge?.({ request: (operation, value) => new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {
        themeRequests.current.delete(requestId);
        void invoke("post_installed_page_webview_message", { messageJson: JSON.stringify({
          channel: "flowcell-installed-page", type: "theme-cancel", nonce, requestId
        }) }).catch(() => {});
        reject(new Error(`${operation === "apply" ? "FLOWCELL_THEME_OUTCOME_UNKNOWN: " : ""}The program Theme ${operation} operation timed out after 30 seconds. Refresh the program controls before retrying.`));
      }, 30_000);
      themeRequests.current.set(requestId, { resolve, reject, timer, operation });
      void invoke("post_installed_page_webview_message", { messageJson: JSON.stringify({
        channel: "flowcell-installed-page", type: "theme-request", nonce, requestId, operation, value
      }) }).catch((reason) => {
        clearTimeout(timer); themeRequests.current.delete(requestId); reject(reason);
      });
    }) });
    return () => callbacksRef.current.onThemeBridge?.(null);
  }, [embedded, isolationVerified, nonce, themeReady]);

  if (error) {
    return (
      <main ref={hostRef} className="installed-page-host installed-page-host--error">
        <h1>Installed page unavailable</h1>
        <p>{error}</p>
      </main>
    );
  }
  if (!descriptor || !isolationVerified) {
    return <main ref={hostRef} className="installed-page-host installed-page-host--loading">Loading installed page…</main>;
  }
  return <main ref={hostRef} className="installed-page-host" aria-label={descriptor.window.title} />;
}
