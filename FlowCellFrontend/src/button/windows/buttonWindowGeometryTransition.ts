export const BUTTON_WINDOW_GEOMETRY_TRANSITION_ATTRIBUTE =
  "data-button-window-geometry-transition";

export function setButtonWindowGeometryTransitionActive(active: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.toggleAttribute(
    BUTTON_WINDOW_GEOMETRY_TRANSITION_ATTRIBUTE,
    active
  );
}

export function isButtonWindowGeometryTransitionActive(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute(
    BUTTON_WINDOW_GEOMETRY_TRANSITION_ATTRIBUTE
  );
}

export function waitForAppliedButtonWindowRender(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return waitForButtonWindowFrames(2);
}

export function waitForButtonWindowHitTestTurn(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return waitForButtonWindowFrames(1);
}

// Inactive or occluded WebViews may stop delivering animation frames. Do not
// leave the geometry transition (and therefore hit testing) blocked forever.
function waitForButtonWindowFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let frame: number | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 250);
    const next = () => {
      if (--count <= 0) finish();
      else frame = window.requestAnimationFrame(next);
    };
    frame = window.requestAnimationFrame(next);
  });
}
