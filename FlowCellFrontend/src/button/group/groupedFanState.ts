export interface GroupedFanState {
  expanded: boolean;
  pinned: boolean;
}

export function initialFanState(pinnedDefault: boolean, expanded = pinnedDefault): GroupedFanState {
  return { expanded, pinned: pinnedDefault && expanded };
}

export function hoverFan(state: GroupedFanState, hovering: boolean): GroupedFanState {
  if (hovering) return { ...state, expanded: true };
  return state.pinned ? state : { ...state, expanded: false };
}

export function toggleFanPin(state: GroupedFanState): GroupedFanState {
  return state.pinned ? { expanded: false, pinned: false } : { expanded: true, pinned: true };
}

export function closeFan(_state: GroupedFanState): GroupedFanState {
  return { expanded: false, pinned: false };
}

export interface GroupedFanMotion {
  /** Drawn expanded. Stays true while the closing motion plays, like an individual Fan. */
  rendered: boolean;
  phase: "resting" | "opening" | "closing";
  sequence: number;
}

export function restingFanMotion(expanded: boolean): GroupedFanMotion {
  return { rendered: expanded, phase: "resting", sequence: 0 };
}

/** Starts the open or close motion a new target state needs (none when not animated). */
export function advanceFanMotion(motion: GroupedFanMotion, expanded: boolean, animated: boolean): GroupedFanMotion {
  if (expanded) {
    if (motion.rendered && motion.phase !== "closing") return motion;
    return { rendered: true, phase: animated ? "opening" : "resting", sequence: motion.sequence + 1 };
  }
  if (!motion.rendered || motion.phase === "closing") return motion;
  return animated
    ? { rendered: true, phase: "closing", sequence: motion.sequence + 1 }
    : { rendered: false, phase: "resting", sequence: motion.sequence + 1 };
}

/** A finished opening settles open; a finished closing collapses. Stale completions are ignored. */
export function completeFanMotion(
  motion: GroupedFanMotion,
  phase: "opening" | "closing",
  sequence: number
): GroupedFanMotion {
  if (motion.phase !== phase || motion.sequence !== sequence) return motion;
  return { rendered: phase === "opening", phase: "resting", sequence };
}
