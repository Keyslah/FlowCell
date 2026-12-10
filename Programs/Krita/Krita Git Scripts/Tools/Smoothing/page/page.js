(function smoothingPage() {
  "use strict";
  const bridge = window.flowcellPage;
  const presets = document.getElementById("presets");
  const status = document.getElementById("status");
  const capture = document.getElementById("capture");
  const fallback = document.getElementById("fallback");
  const current = document.getElementById("current");
  const manage = document.getElementById("manage");
  const refresh = document.getElementById("refresh");
  const confirm = document.getElementById("confirm");
  const confirmLabel = document.getElementById("confirm-label");
  const remove = document.getElementById("remove");
  const cancel = document.getElementById("cancel");
  const details = document.getElementById("details");
  const detailTitle = document.getElementById("detail-title");
  const detailList = document.getElementById("detail-list");
  const closeDetails = document.getElementById("close-details");
  const modes = ["Off", "Basic", "Weighted", "Stabilizer", "Pixel"];
  let library = null;
  let managing = false;
  let busy = false;
  let pendingRemoval = null;

  function setBusy(value) {
    busy = value;
    for (const button of document.querySelectorAll("button")) button.disabled = value;
  }
  function validLibrary(value) {
    return value && value.version === 1 && (value.fallback === 0 || value.fallback === 1) &&
      Array.isArray(value.presets) && value.presets.every(item => item && typeof item.label === "string" &&
        /^[a-f0-9-]{36}$/.test(item.id) && item.state && Number.isInteger(item.state.mode));
  }
  function acceptLibrary(value) {
    if (!validLibrary(value)) throw new Error("Krita returned invalid smoothing presets.");
    library = value;
    fallback.textContent = `New buttons: ${modes[value.fallback]}`;
    presets.replaceChildren();
    for (const preset of value.presets) {
      const row = document.createElement("div");
      row.className = "preset";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "name";
      button.textContent = preset.label;
      button.title = `Toggle ${preset.label} and ${modes[preset.fallback]}`;
      button.addEventListener("click", () => { void apply(preset); });
      const inspect = document.createElement("button");
      inspect.type = "button";
      inspect.className = "detail";
      inspect.textContent = "Details";
      inspect.setAttribute("aria-label", `View ${preset.label} settings`);
      inspect.addEventListener("click", () => { void showSaved(preset); });
      const install = document.createElement("button");
      install.type = "button";
      install.className = "detail";
      install.textContent = "Add button";
      install.setAttribute("aria-label", `Add ${preset.label} to FlowCell`);
      install.addEventListener("click", () => { void installPreset(preset); });
      row.append(button, inspect, install);
      if (managing) {
        const erase = document.createElement("button");
        erase.type = "button";
        erase.className = "remove";
        erase.textContent = "×";
        erase.setAttribute("aria-label", `Remove ${preset.label}`);
        erase.addEventListener("click", () => {
          pendingRemoval = preset;
          confirmLabel.textContent = `Remove ${preset.label}?`;
          confirm.hidden = false;
        });
        row.appendChild(erase);
      }
      presets.appendChild(row);
    }
    status.textContent = value.presets.length ? "Choose a smoothing button." : "No smoothing buttons yet.";
    manage.setAttribute("aria-pressed", String(managing));
    manage.textContent = managing ? "Done" : "Manage";
    if (!managing) { pendingRemoval = null; confirm.hidden = true; }
  }
  async function request(action, payload = {}) {
    if (busy) return null;
    setBusy(true);
    try { return await bridge.request(action, payload); }
    catch (error) { status.textContent = error instanceof Error ? error.message : String(error); return null; }
    finally { setBusy(false); }
  }
  function accept(value) {
    try { acceptLibrary(value); } catch (error) { status.textContent = error.message; }
  }
  async function load() { const result = await request("list"); if (result) accept(result); }
  async function apply(preset) {
    const result = await request("apply", {id: preset.id});
    if (result) status.textContent = `Smoothing: ${modes[result.mode] || "Unknown"}.`;
  }
  async function installPreset(preset) {
    const staged = await request("stage", {id: preset.id, label: preset.label});
    if (!staged) return;
    const installed = await request("install-generated", {stageToken: staged.stageToken,
      stagedSourcePath: staged.stagedSourcePath, panelName: "Tools"});
    if (installed && installed.installed) status.textContent = `${preset.label} added to Krita Tools.`;
  }
  function showDetails(title, state, alternate) {
    if (!state || !Number.isInteger(state.mode) || !modes[state.mode]) { status.textContent = "Krita returned invalid smoothing settings."; return; }
    detailTitle.textContent = title;
    detailList.replaceChildren();
    const add = (label, value) => {
      const dt = document.createElement("dt"); dt.textContent = label;
      const dd = document.createElement("dd"); dd.textContent = String(value);
      detailList.append(dt, dd);
    };
    const flag = value => value === true ? "On" : value === false ? "Off" : "Unavailable";
    const number = (value, unit = "") => typeof value === "number" && Number.isFinite(value) ? `${value}${unit}` : "Unavailable";
    add("Mode", modes[state.mode]);
    if (alternate === 0 || alternate === 1) add("Toggle to", modes[alternate]);
    const unit = state.mode === 2 ? " px" : state.mode === 3 ? " samples" : "";
    add("At max speed", number(state.distanceMin, unit));
    add("At min speed", number(state.distanceMax, unit));
    add("Lock speed ratio", flag(state.distanceLocked));
    add("Stroke ending", number(state.strokeEnding));
    add("Smooth pressure", flag(state.smoothPressure));
    add("Scalable distance", flag(state.scalableDistance));
    add("Delay", flag(state.delay));
    add("Delay distance", number(state.delayDistance, " px"));
    add("Finish line", flag(state.finishLine));
    add("Stabilize sensors", flag(state.stabilizeSensors));
    details.hidden = false;
  }
  async function showSaved(preset) {
    const result = await request("details", {id: preset.id});
    if (result) showDetails(preset.label, result.state, result.fallback);
  }
  capture.addEventListener("click", async () => {
    const result = await request("capture");
    if (!result) return;
    accept(result);
    if (validLibrary(result) && result.presets.length) await installPreset(result.presets[result.presets.length - 1]);
  });
  fallback.addEventListener("click", async () => {
    if (!library) return;
    const result = await request("fallback", {value: library.fallback === 0 ? 1 : 0});
    if (result) accept(result);
  });
  current.addEventListener("click", async () => {
    const result = await request("inspect");
    if (result) showDetails("Current brush", result.state);
  });
  manage.addEventListener("click", () => { managing = !managing; if (library) accept(library); });
  refresh.addEventListener("click", () => { void load(); });
  cancel.addEventListener("click", () => { pendingRemoval = null; confirm.hidden = true; });
  remove.addEventListener("click", async () => {
    if (!pendingRemoval) return;
    const result = await request("remove", {id: pendingRemoval.id});
    if (result) { pendingRemoval = null; confirm.hidden = true; accept(result); }
  });
  closeDetails.addEventListener("click", () => { details.hidden = true; });
  if (!bridge || typeof bridge.request !== "function") status.textContent = "FlowCell's page bridge is unavailable.";
  else void load();
})();
