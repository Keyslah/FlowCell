import type { LayoutSnapshotWindow } from "../../types";

export function layoutButtonIdentity(entry: LayoutSnapshotWindow): string | null {
  if (entry.Kind === "button-fan") {
    const owner = entry.ButtonOwnerId?.trim();
    return owner ? `button-fan-owner:${owner}` : null;
  }
  if (entry.Kind === "button-popout") {
    const owner = entry.ButtonOwnerId?.trim() || entry.ButtonPopoutUnitId?.trim();
    return owner ? `button-popout:${owner}` : null;
  }
  return null;
}

export function selectDistinctLayoutButtons(windows: readonly LayoutSnapshotWindow[]): string[] {
  const identities = new Set<string>();
  return windows.flatMap((entry, index) => {
    const identity = layoutButtonIdentity(entry);
    if (!identity || identities.has(identity)) return [];
    identities.add(identity);
    return [String(index)];
  });
}

export function toggleLayoutButtonSelection(windows: readonly LayoutSnapshotWindow[], current: readonly string[], index: number): string[] {
  const key = String(index);
  if (current.includes(key)) return current.filter((candidate) => candidate !== key);
  const identity = layoutButtonIdentity(windows[index]);
  return [...current.filter((candidate) => layoutButtonIdentity(windows[Number(candidate)]) !== identity), key];
}
