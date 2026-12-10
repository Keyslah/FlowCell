export interface ButtonWindowDragPoint {
  x: number;
  y: number;
}

export interface ButtonWindowDragSnapshot extends ButtonWindowDragPoint {
  primaryButtonDown: boolean;
}

const DRAG_OPERATION_TIMEOUT_MS = 3_000;

// Pointer events use webview coordinates, while native input snapshots use
// physical desktop pixels. Capture the press before any asynchronous setup.
export function buttonWindowDragPointerFromClient(args: {
  clientX: number;
  clientY: number;
  canvasLeft: number;
  canvasTop: number;
  scaleFactor: number;
}): ButtonWindowDragPoint {
  return {
    x: args.canvasLeft + args.clientX * args.scaleFactor,
    y: args.canvasTop + args.clientY * args.scaleFactor
  };
}

export async function withButtonWindowDragTimeout<T>(
  operation: Promise<T>,
  timeoutMs = DRAG_OPERATION_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = globalThis.setTimeout(() => reject(new Error("Button window drag timed out.")), timeoutMs);
      })
    ]);
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

// Continue observing the pointer while the window prepares its geometry, so
// moving the mouse after releasing it cannot move the popout a second time.
export async function captureButtonWindowDragSetup(args: {
  prepare: () => Promise<void>;
  readSnapshot: () => Promise<ButtonWindowDragSnapshot | null>;
  pollMs?: number;
  operationTimeoutMs?: number;
}): Promise<ButtonWindowDragSnapshot | null> {
  const timeoutMs = args.operationTimeoutMs ?? DRAG_OPERATION_TIMEOUT_MS;
  const prepared = withButtonWindowDragTimeout(args.prepare(), timeoutMs);
  let preparationFinished = false;
  void prepared.then(
    () => { preparationFinished = true; },
    () => { preparationFinished = true; }
  );
  for (;;) {
    // Finish the in-flight input read even if preparation completes while it is
    // pending; otherwise a release snapshot in that read could be discarded.
    const snapshot = await withButtonWindowDragTimeout(args.readSnapshot().catch(() => null), timeoutMs);
    if (snapshot && Number.isFinite(snapshot.x) && Number.isFinite(snapshot.y) &&
      snapshot.primaryButtonDown === false) {
      await prepared;
      return snapshot;
    }
    if (preparationFinished) {
      await prepared;
      return null;
    }
    await Promise.race([
      prepared,
      new Promise<void>((resolve) => globalThis.setTimeout(resolve, args.pollMs ?? 16))
    ]);
  }
}

export async function trackButtonWindowDrag(args: {
  initialPointer: ButtonWindowDragPoint;
  readSnapshot: () => Promise<ButtonWindowDragSnapshot | null>;
  onPosition: (point: ButtonWindowDragPoint) => Promise<void>;
  pollMs?: number;
  operationTimeoutMs?: number;
  maxMissingSnapshots?: number;
}): Promise<void> {
  const pollMs = args.pollMs ?? 16;
  const timeoutMs = args.operationTimeoutMs ?? DRAG_OPERATION_TIMEOUT_MS;
  const maxMissing = args.maxMissingSnapshots ?? 5;
  let lastPoint = args.initialPointer;
  let missing = 0;

  for (;;) {
    const startedAt = Date.now();
    const snapshot = await withButtonWindowDragTimeout(args.readSnapshot().catch(() => null), timeoutMs);
    if (
      !snapshot || !Number.isFinite(snapshot.x) || !Number.isFinite(snapshot.y) ||
      typeof snapshot.primaryButtonDown !== "boolean"
    ) {
      if (++missing >= maxMissing) throw new Error("Could not read the pointer during Button window drag.");
    } else {
      missing = 0;
      if (snapshot.x !== lastPoint.x || snapshot.y !== lastPoint.y) {
        lastPoint = { x: snapshot.x, y: snapshot.y };
        await withButtonWindowDragTimeout(args.onPosition(lastPoint), timeoutMs);
      }
      // The release snapshot also has the final position and must be applied.
      if (!snapshot.primaryButtonDown) return;
    }
    const remaining = Math.max(0, pollMs - (Date.now() - startedAt));
    if (remaining) await new Promise<void>((resolve) => globalThis.setTimeout(resolve, remaining));
  }
}
