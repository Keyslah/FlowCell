/**
 * The render the Main page drew for each Main key, shared with every other FlowCell window through
 * localStorage, so the Button Editor, Pop-outs and Fans paint each key with the same picture as Main.
 * Picks accumulate per look: a panel that is closed on Main keeps the picks it had when it last showed.
 */
const STORAGE_KEY = "flowcell.main-key-picks.v1";

type PickBook = Record<string, Record<string, string>>;

let book: PickBook | null = null;
let version = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let storageAttached = false;
const pending = new Map<string, Map<string, string>>();
const listeners = new Set<() => void>();

function store(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readBook(): PickBook {
  if (book) return book;
  const next: PickBook = {};
  try {
    const raw = store()?.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [material, picks] of Object.entries(parsed as Record<string, unknown>)) {
        if (!picks || typeof picks !== "object" || Array.isArray(picks)) continue;
        next[material] = Object.fromEntries(Object.entries(picks as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      }
    }
  } catch {
    // An unreadable record only costs the shared picks; every key still draws its own render.
  }
  book = next;
  return next;
}

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function flush(): void {
  flushTimer = null;
  book = null; // merge with picks another window wrote meanwhile
  const current = readBook();
  let changed = false;
  for (const [material, byId] of pending) {
    const picks = current[material] ??= {};
    for (const [id, name] of byId) {
      if (picks[id] === name) continue;
      picks[id] = name;
      changed = true;
    }
  }
  pending.clear();
  if (!changed) return;
  try {
    store()?.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Storage full or unavailable: other windows keep their previous picks.
  }
  notify();
}

/** Main page only: remember the render a key draws so other windows can draw the same one. */
export function publishMainKeyPick(material: string, id: string, name: string): void {
  const queued = pending.get(material)?.get(id);
  if (queued === name || (queued === undefined && readBook()[material]?.[id] === name)) return;
  let byId = pending.get(material);
  if (!byId) {
    byId = new Map();
    pending.set(material, byId);
  }
  byId.set(id, name);
  if (!flushTimer) flushTimer = setTimeout(flush, 250);
}

/** The render the Main page last drew for a key in a look, if it has drawn that key. */
export function readMainKeyPick(material: string, id: string): string | undefined {
  return readBook()[material]?.[id];
}

function handleStorage(event: StorageEvent): void {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  book = null;
  notify();
}

export function subscribeMainKeyPicks(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageAttached && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    storageAttached = true;
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && storageAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
      storageAttached = false;
    }
  };
}

/** Changes whenever another window publishes picks; following hosts redraw then. */
export function mainKeyPicksVersion(): number {
  return version;
}
