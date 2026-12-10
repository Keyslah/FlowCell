(function historyPage() {
  "use strict";
  const bridge = window.flowcellPage;
  const track = document.getElementById("track");
  const status = document.getElementById("status");
  const selection = document.getElementById("selection");
  const current = document.getElementById("current");
  const preview = document.getElementById("preview");
  const refresh = document.getElementById("refresh");
  const close = document.getElementById("close");
  let snapshot = null;
  let candidate = null;
  let busy = false;

  function errorText(error) { return error instanceof Error ? error.message : String(error); }
  function location(index) {
    const height = Math.max(0, track.clientHeight - 14);
    return `${7 + (snapshot.count ? index / snapshot.count : 0) * height}px`;
  }
  function setBusy(value) {
    busy = value;
    refresh.disabled = value;
    track.setAttribute("aria-disabled", String(value || !snapshot || snapshot.count === 0));
  }
  function display(index, hovering) {
    if (!snapshot) return;
    const name = snapshot.labels[index] || `Step ${index}`;
    selection.textContent = `${index} / ${snapshot.count}: ${name}`;
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", String(snapshot.count));
    track.setAttribute("aria-valuenow", String(index));
    track.setAttribute("aria-valuetext", name);
    current.style.top = location(snapshot.index);
    preview.style.top = location(index);
    track.dataset.preview = String(hovering);
  }
  function indexAt(event) {
    const bounds = track.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientY - bounds.top - 7) / Math.max(1, bounds.height - 14)));
    return Math.round(fraction * snapshot.count);
  }
  async function load() {
    if (busy) return;
    setBusy(true);
    snapshot = null;
    candidate = null;
    track.dataset.preview = "false";
    selection.textContent = "";
    status.textContent = "Loading Krita history…";
    try {
      const data = await bridge.request("snapshot", {});
      if (!Number.isInteger(data.pid) || !Number.isInteger(data.index) || !Number.isInteger(data.count) ||
          data.count < 0 || data.index < 0 || data.index > data.count ||
          !Array.isArray(data.labels) || data.labels.length !== data.count + 1 || typeof data.token !== "string") {
        throw new Error("Krita returned invalid history information.");
      }
      snapshot = data;
      candidate = data.index;
      status.textContent = data.count ? "Choose a history position." : "There are no undo or redo steps.";
      display(candidate, false);
    } catch (error) { status.textContent = errorText(error); }
    finally { setBusy(false); }
  }
  async function select(index) {
    if (busy || !snapshot || snapshot.count === 0) return;
    const requested = snapshot;
    setBusy(true);
    try {
      await bridge.request("select", { pid: requested.pid, token: requested.token, index });
      snapshot = null;
      status.textContent = "History position selected.";
    } catch (error) {
      snapshot = null;
      status.textContent = errorText(error);
      selection.textContent = "";
      track.dataset.preview = "false";
      return;
    } finally { setBusy(false); }
    await load();
  }
  track.addEventListener("pointermove", event => {
    if (busy || !snapshot || !snapshot.count) return;
    candidate = indexAt(event);
    display(candidate, true);
  });
  track.addEventListener("pointerleave", () => {
    if (!snapshot) return;
    candidate = snapshot.index;
    display(candidate, false);
  });
  track.addEventListener("click", event => {
    if (snapshot && snapshot.count && !busy) void select(indexAt(event));
  });
  track.addEventListener("keydown", event => {
    if (!snapshot || !snapshot.count || busy) return;
    if (event.key === "ArrowUp") candidate = Math.max(0, candidate - 1);
    else if (event.key === "ArrowDown") candidate = Math.min(snapshot.count, candidate + 1);
    else if (event.key === "Home") candidate = 0;
    else if (event.key === "End") candidate = snapshot.count;
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void select(candidate); return; }
    else return;
    event.preventDefault();
    display(candidate, true);
  });
  window.addEventListener("resize", () => { if (snapshot) display(candidate, track.dataset.preview === "true"); });
  refresh.addEventListener("click", () => { void load(); });
  close.addEventListener("click", () => bridge?.close?.());
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); bridge?.close?.(); }
  });
  if (!bridge || typeof bridge.request !== "function") status.textContent = "FlowCell's page bridge is unavailable.";
  else void load();
})();
