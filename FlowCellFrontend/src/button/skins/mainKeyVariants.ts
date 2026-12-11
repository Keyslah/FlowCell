/**
 * Which rendered picture each Main key draws when its look has several renders of one key width (Green Marble),
 * so no two keys on the page show the same picture. Every Main key host claims a slot in its key's width group.
 * Keys that always show (header and rails) are placed before panel content, so opening another program's panel
 * never changes them. Each key prefers the slot its id hashes to and otherwise takes the next free one, so adding
 * or removing a key moves as few others as possible.
 */
export interface MainKeyClaim {
  /** The Main Button or control id. */
  id: string;
  /** The rendered key width the host draws ("k100"). */
  group: string;
  /** 0 for keys that always show, 1 for panel content. */
  priority: number;
}

const claims = new Map<string, MainKeyClaim>();
const listeners = new Set<() => void>();
let version = 0;

function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  return value >>> 0;
}

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

export function claimMainKeySlot(claim: MainKeyClaim): void {
  const current = claims.get(claim.id);
  if (current && current.group === claim.group && current.priority === claim.priority) return;
  claims.set(claim.id, claim);
  changed();
}

export function releaseMainKeySlot(id: string): void {
  if (claims.delete(id)) changed();
}

export function subscribeMainKeySlots(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Changes whenever any claim changes; hosts re-pick their slot then. */
export function mainKeySlotsVersion(): number {
  return version;
}

/** A key's own stable render choice when nothing claimed it (Buttons that never appear on the Main page). */
export function mainKeyPreferredSlot(id: string, poolSize: number): number | undefined {
  return poolSize < 1 ? undefined : hash(id) % poolSize;
}

/**
 * The slot (0 to poolSize - 1) for a claimed key, or undefined before it has claimed. Slots repeat only when a
 * width group has more keys than pictures.
 */
export function mainKeySlot(id: string, poolSize: number): number | undefined {
  const own = claims.get(id);
  if (!own || poolSize < 1) return undefined;
  const members = [...claims.values()]
    .filter((claim) => claim.group === own.group)
    .map((claim) => ({ claim, preferred: hash(claim.id) }))
    .sort((a, b) => a.claim.priority - b.claim.priority || a.preferred - b.preferred ||
      (a.claim.id < b.claim.id ? -1 : a.claim.id > b.claim.id ? 1 : 0));
  const taken = new Set<number>();
  for (const { claim, preferred } of members) {
    let slot = preferred % poolSize;
    for (let step = 0; step < poolSize && taken.has(slot); step += 1) slot = (slot + 1) % poolSize;
    taken.add(slot);
    if (claim.id === id) return slot;
  }
  return undefined;
}
