import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { showOpenFileDialog } from "../../lib/tauri";
import { installLatestBlender, type BlenderInventory } from "../../lib/blenderInstallation";
import "./programSetup.css";

type SyncResult = { version: string; count: number } | { version: string; needsPreferenceChoice: true };

const LOOKING = "Looking for Blender on this computer…";
const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Opened from the Blender Program Button's right-click menu. Every choice is one click: get the latest Blender,
 * use one of the installations found on this computer (the same search the Blender program package uses when it
 * is added), or pick a blender.exe. Each connects the installed FlowCell Buttons to that Blender right away.
 */
export default function UpdateBlenderWindowPage() {
  const [inventory, setInventory] = useState<BlenderInventory>({ registered: "", candidates: [] });
  const [busy, setBusy] = useState(true);
  const [firstRun, setFirstRun] = useState<{ executable: string; version: string } | null>(null);
  const [message, setMessage] = useState(LOOKING);
  const [error, setError] = useState("");
  const working = useRef(false);

  function applyInventory(next: BlenderInventory) {
    setInventory(next);
    setMessage(next.candidates.length ? "" : "No Blender was found on this computer. Get the latest Blender or pick blender.exe.");
  }

  useEffect(() => {
    let active = true;
    void invoke<BlenderInventory>("detect_blender_installations").then(next => {
      if (active) applyInventory(next);
    }).catch(reason => { if (active) { setMessage(""); setError(String(reason)); } })
      .finally(() => { if (active) setBusy(false); });
    const stop = getCurrentWindow().onCloseRequested(event => {
      if (working.current) event.preventDefault();
    });
    return () => { active = false; void stop.then(unlisten => unlisten()); };
  }, []);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) { setMessage(""); setError(String(reason)); }
    finally { working.current = false; setBusy(false); }
  }

  async function sync(executable: string, expectedVersion: string | null = null, preferenceChoice: "import" | "defaults" | null = null) {
    setMessage("Connecting Blender and rebuilding your installed FlowCell actions…");
    const result = await invoke<SyncResult>("sync_blender_installation", { executable, expectedVersion, preferenceChoice });
    if ("needsPreferenceChoice" in result) {
      setFirstRun({ executable, version: result.version });
      setMessage("");
      return;
    }
    setFirstRun(null);
    setInventory(current => ({ ...current, registered: executable }));
    setMessage(`Synced ${result.count} FlowCell actions to Blender ${result.version}. Open or restart that Blender version to load the bridge.`);
  }

  async function getLatest() {
    setMessage("Windows Package Manager is getting the latest Blender. Approve the Windows installer prompt if it appears.");
    const { inventory: next, version, path } = await installLatestBlender();
    applyInventory(next);
    if (path) await sync(path, version);
    else setMessage("Blender installation finished. Choose it in the list below to connect FlowCell.");
  }

  async function pickExecutable() {
    const [chosen] = await showOpenFileDialog({ title: "Choose blender.exe", filter: "Applications (*.exe)|*.exe", multiselect: false });
    if (chosen) await sync(chosen);
  }

  async function lookAgain() {
    setMessage(LOOKING);
    applyInventory(await invoke<BlenderInventory>("detect_blender_installations"));
  }

  const registered = inventory.registered;
  const registeredFound = !!registered && inventory.candidates.some(item => samePath(item.path, registered));

  return <main className="program-setup blender-update" aria-busy={busy}>
    <h1>Update Blender</h1>
    {firstRun ? <>
      <p>Set up Blender {firstRun.version} before syncing your buttons. You can import your previous Blender settings, including add-ons, or start with Blender’s defaults.</p>
      <div className="blender-update__actions">
        <button disabled={busy} onClick={() => void run(() => sync(firstRun.executable, firstRun.version, "import"))}>Import settings and sync</button>
        <button disabled={busy} onClick={() => void run(() => sync(firstRun.executable, firstRun.version, "defaults"))}>Use defaults and sync</button>
        <button disabled={busy} onClick={() => { setFirstRun(null); setMessage("Sync cancelled."); setError(""); }}>Cancel</button>
      </div>
    </> : <>
      <section className="blender-update__latest">
        <button className="is-active blender-update__primary" disabled={busy} onClick={() => void run(getLatest)}>Get latest Blender</button>
        <p className="blender-update__note">Downloads and installs the newest Blender with Windows Package Manager, then connects your FlowCell buttons to it. Save your work and close Blender first. Clicking accepts the package and source agreements.</p>
      </section>
      <section>
        <div className="blender-update__heading">
          <h2>Blender on this computer</h2>
          <button disabled={busy} onClick={() => void run(lookAgain)}>Look again</button>
        </div>
        {inventory.candidates.length > 0 && <ul className="blender-update__list">
          {inventory.candidates.map(item => {
            const current = !!registered && samePath(item.path, registered);
            return <li key={item.path} className={current ? "is-current" : undefined}>
              <span className="blender-update__item">
                <span><strong>Blender {item.version}</strong>{current && <span className="blender-update__badge">In use</span>}</span>
                <span className="blender-update__path">{item.path}</span>
              </span>
              <button disabled={busy} onClick={() => void run(() => sync(item.path))}>{current ? "Sync again" : "Use this one"}</button>
            </li>;
          })}
        </ul>}
        {registered && !registeredFound && <p className="blender-update__path">FlowCell uses <strong>{registered}</strong></p>}
        <button disabled={busy} onClick={() => void run(pickExecutable)}>Pick blender.exe…</button>
      </section>
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
