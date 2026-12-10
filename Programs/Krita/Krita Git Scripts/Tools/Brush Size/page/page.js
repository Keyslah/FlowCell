(function brushSizePage() {
  "use strict";
  const bridge = window.flowcellPage;
  const track = document.getElementById("track");
  const current = document.getElementById("current");
  const preview = document.getElementById("preview");
  const status = document.getElementById("status");
  const input = document.getElementById("size");
  const set = document.getElementById("set");
  const close = document.getElementById("close");
  let maximum = null;
  let selected = null;
  let candidate = null;
  let pendingPreview = null;
  let pendingCommit = null;
  let pendingClear = false;
  let inFlight = false;
  let live = true;
  let hovering = false;

  function valueAt(event) {
    const rect = track.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left - 8) / Math.max(1, rect.width - 16)));
    return 0.01 + (maximum - 0.01) * fraction * fraction * fraction;
  }
  function position(size) {
    const fraction = maximum > 0.01 ? Math.cbrt(Math.max(0, (size - 0.01) / (maximum - 0.01))) : 0;
    return `${8 + fraction * Math.max(0, track.clientWidth - 16)}px`;
  }
  function show(size, isPreview) {
    candidate = size;
    current.style.left = position(selected);
    preview.style.left = position(size);
    track.dataset.preview = String(isPreview);
    track.setAttribute("aria-valuemin", "0.01");
    track.setAttribute("aria-valuemax", String(maximum));
    track.setAttribute("aria-valuenow", String(size));
    track.setAttribute("aria-valuetext", `${size} pixels`);
    status.textContent = `${size} px`;
  }
  async function pump() {
    if (inFlight || !live || maximum === null) return;
    let action, size;
    if (pendingCommit !== null) {
      action = "commit"; size = pendingCommit; pendingCommit = null; pendingPreview = null; pendingClear = false;
    } else if (pendingClear) {
      action = "clear"; pendingClear = false;
    } else if (pendingPreview !== null) {
      action = "preview"; size = pendingPreview; pendingPreview = null;
    } else return;
    inFlight = true;
    try {
      const result = await bridge.request(action, action === "clear" ? {} : {size});
      if (action === "commit" && result && Number.isFinite(result.size)) {
        selected = result.size;
        input.value = String(selected);
        if (!hovering && pendingPreview === null) show(selected, false);
        else current.style.left = position(selected);
      }
    } catch (error) {
      if (live) status.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      inFlight = false;
      if (live && (pendingCommit !== null || pendingClear || pendingPreview !== null)) void pump();
    }
  }
  function requestPreview(size) {
    if (maximum === null) return;
    pendingPreview = size;
    pendingClear = false;
    show(size, true);
    void pump();
  }
  function clear() {
    hovering = false;
    pendingPreview = null;
    pendingClear = true;
    if (selected !== null) show(selected, false);
    void pump();
  }
  function commit(size) {
    if (maximum === null || !Number.isFinite(size) || size < 0.01 || size > maximum) {
      status.textContent = `Choose a size from 0.01 px to ${maximum} px.`;
      return;
    }
    pendingCommit = size;
    pendingPreview = null;
    pendingClear = false;
    show(size, hovering);
    void pump();
  }
  track.addEventListener("pointermove", event => {
    if (maximum === null) return;
    hovering = true;
    requestPreview(valueAt(event));
  });
  track.addEventListener("pointerleave", clear);
  track.addEventListener("click", event => { if (maximum !== null) commit(valueAt(event)); });
  track.addEventListener("keydown", event => {
    if (maximum === null) return;
    let fraction = maximum > 0.01 ? Math.cbrt(Math.max(0, (candidate - 0.01) / (maximum - 0.01))) : 0;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") fraction = Math.max(0, fraction - 0.01);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") fraction = Math.min(1, fraction + 0.01);
    else if (event.key === "Home") fraction = 0;
    else if (event.key === "End") fraction = 1;
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); commit(candidate); return; }
    else return;
    event.preventDefault();
    hovering = true;
    requestPreview(0.01 + (maximum - 0.01) * fraction * fraction * fraction);
  });
  track.addEventListener("blur", clear);
  set.addEventListener("click", () => { hovering = false; commit(Number(input.value)); });
  input.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); commit(Number(input.value)); } });
  close.addEventListener("click", () => { clear(); if (bridge && typeof bridge.close === "function") bridge.close(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") { clear(); if (bridge && typeof bridge.close === "function") bridge.close(); } });
  window.addEventListener("resize", () => { if (maximum !== null) show(candidate, hovering); });
  window.addEventListener("beforeunload", () => { live = false; });
  if (!bridge || typeof bridge.request !== "function") { status.textContent = "FlowCell's page bridge is unavailable."; return; }
  void bridge.request("status", {}).then(result => {
    if (!result || !Number.isFinite(result.size) || !Number.isFinite(result.max) || result.max < 0.01 ||
        result.size < 0.01 || result.size > result.max) throw new Error("Krita returned an invalid brush size.");
    maximum = result.max;
    selected = result.size;
    input.max = String(maximum);
    input.value = String(selected);
    input.disabled = false;
    set.disabled = false;
    track.setAttribute("aria-disabled", "false");
    show(selected, false);
  }).catch(error => { status.textContent = error instanceof Error ? error.message : String(error); });
})();
