(function palettePage() {
  "use strict";
  const bridge = window.flowcellPage;
  const colors = document.getElementById("colors");
  const status = document.getElementById("status");
  const add = document.getElementById("add");
  const manage = document.getElementById("manage");
  const refresh = document.getElementById("refresh");
  const confirm = document.getElementById("confirm");
  const confirmLabel = document.getElementById("confirm-label");
  const remove = document.getElementById("remove");
  const cancel = document.getElementById("cancel");
  let swatches = [];
  let busy = false;
  let managing = false;
  let pendingRemoval = null;

  function setBusy(value) {
    busy = value;
    add.disabled = value;
    manage.disabled = value;
    refresh.disabled = value;
    remove.disabled = value;
    cancel.disabled = value;
    for (const button of colors.querySelectorAll("button")) button.disabled = value;
  }
  function render() {
    colors.replaceChildren();
    for (const color of swatches) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = managing ? "swatch manage" : "swatch";
      button.style.backgroundColor = color.preview;
      button.setAttribute("aria-label", `${managing ? "Remove" : "Select"} color ${color.preview}`);
      button.title = color.preview;
      button.disabled = busy;
      button.addEventListener("click", () => {
        if (managing) {
          pendingRemoval = color;
          confirmLabel.textContent = `Remove ${color.preview}?`;
          confirm.hidden = false;
        } else void select(color);
      });
      colors.appendChild(button);
    }
    manage.setAttribute("aria-pressed", String(managing));
    manage.textContent = managing ? "Done" : "Manage colors";
    if (!managing) { pendingRemoval = null; confirm.hidden = true; }
  }
  function acceptColors(result) {
    if (!result || !Array.isArray(result.colors) || result.colors.some(color =>
      !color || !/^[a-f0-9]{32}$/.test(color.id) || !/^#[a-f0-9]{6}$/i.test(color.preview))) {
      throw new Error("Krita returned invalid palette data.");
    }
    swatches = result.colors;
    render();
    status.textContent = swatches.length ? "Select a color to use it." : "No saved colors yet.";
  }
  async function request(action, payload = {}) {
    if (busy) return null;
    setBusy(true);
    try { return await bridge.request(action, payload); }
    catch (error) { status.textContent = error instanceof Error ? error.message : String(error); return null; }
    finally { setBusy(false); }
  }
  async function load() {
    const result = await request("list");
    if (result) { try { acceptColors(result); } catch (error) { status.textContent = error.message; } }
  }
  async function select(color) {
    const result = await request("select", { id: color.id });
    if (result) status.textContent = `Selected ${color.preview}.`;
  }
  add.addEventListener("click", async () => {
    const result = await request("add");
    if (result) { try { acceptColors(result); } catch (error) { status.textContent = error.message; } }
  });
  manage.addEventListener("click", () => { managing = !managing; render(); });
  refresh.addEventListener("click", () => { void load(); });
  cancel.addEventListener("click", () => { pendingRemoval = null; confirm.hidden = true; });
  remove.addEventListener("click", async () => {
    if (!pendingRemoval) return;
    const result = await request("remove", { id: pendingRemoval.id });
    if (result) {
      pendingRemoval = null;
      confirm.hidden = true;
      try { acceptColors(result); } catch (error) { status.textContent = error.message; }
    }
  });
  if (!bridge || typeof bridge.request !== "function") status.textContent = "FlowCell's page bridge is unavailable.";
  else void load();
})();
