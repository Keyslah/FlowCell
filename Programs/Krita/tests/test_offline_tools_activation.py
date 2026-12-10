"""Exercise offline Tools activation only inside disposable, isolated fixtures.

The helper is invoked with FixtureMode and fake resource/local roots under the
OS temporary directory. No installed application, user state or UI is touched.
"""
import hashlib
import base64
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "SupportScripts" / "Install-KritaToolsOffline.ps1"
SOURCE = json.loads((ROOT / "flowcell.program.json").read_text(encoding="utf-8"))


class OfflineActivationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="flowcell-krita-tools-fixture-")
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.resource = base / "resource"
        self.local = base / "local"
        self.resource.mkdir()
        (self.resource / "flowcell-installed.json").write_text("{}", encoding="utf-8")
        (self.resource / "flowcell.runtime.json").write_text(json.dumps({"localRoot": str(self.local)}), encoding="utf-8")
        self.krita = self.local / "Programs" / "Krita"
        (self.krita / "Krita Git Scripts" / "Tools").mkdir(parents=True)
        (self.local / "program-registration").mkdir(parents=True)
        (self.local / "button-system").mkdir(parents=True)
        self.layout = self.local / "button-system" / "button-state.json"
        self.layout.write_bytes(b'{"user":"layout must remain unchanged"}\n')
        self.old_entry = next(entry for entry in SOURCE["bundledSources"] if entry["id"] == "plain-krita.tools.ill-svg")
        manifest = dict(SOURCE)
        manifest["bundledSources"] = [self.old_entry]
        self.manifest = self.krita / "flowcell.program.json"
        self.manifest.write_text(json.dumps(manifest), encoding="utf-8")
        self.registration = self.local / "program-registration" / "plain-krita.json"
        self.registration.write_text(json.dumps({"schemaVersion": 1, "programId": "plain-krita", "programName": "Krita",
                                                  "enabledSources": [{"sourceId": self.old_entry["id"], "panelName": "Tools", "version": self.old_entry["version"]}]}), encoding="utf-8")

    def invoke(self):
        return subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(SCRIPT),
                               "-ResourceRoot", str(self.resource), "-FixtureMode"], capture_output=True, text=True, timeout=60)

    def test_activation_preserves_existing_state_backs_up_and_is_idempotent(self):
        old_manifest = self.manifest.read_bytes()
        old_registration = self.registration.read_bytes()
        layout = self.layout.read_bytes()
        result = self.invoke()
        self.assertEqual(result.returncode, 0, result.stderr)
        manifest = json.loads(self.manifest.read_text(encoding="utf-8"))
        registration = json.loads(self.registration.read_text(encoding="utf-8"))
        self.assertEqual(len(manifest["bundledSources"]), 36)
        self.assertEqual(len(registration["enabledSources"]), 36)
        self.assertEqual(manifest["bundledSources"][-1], self.old_entry)
        self.assertEqual(registration["enabledSources"][-1]["sourceId"], self.old_entry["id"])
        self.assertEqual(self.layout.read_bytes(), layout)
        backups = list((self.local / "backups").glob("krita-tools-activation-*"))
        self.assertEqual(len(backups), 1)
        self.assertEqual((backups[0] / "flowcell.program.json").read_bytes(), old_manifest)
        self.assertEqual((backups[0] / "plain-krita.json").read_bytes(), old_registration)
        for entry in manifest["bundledSources"][:-1]:
            source = ROOT / entry["sourcePath"]
            copied = self.krita / entry["sourcePath"]
            self.assertTrue(copied.is_dir(), entry["id"])
            expected = {p.relative_to(source).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in source.rglob("*") if p.is_file()}
            actual = {p.relative_to(copied).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in copied.rglob("*") if p.is_file()}
            self.assertEqual(actual, expected, entry["id"])
        second = self.invoke()
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertIn("already present and match", second.stdout)
        self.assertEqual(len(list((self.local / "backups").glob("krita-tools-activation-*"))), 1)

    def test_conflicting_package_fails_before_any_change(self):
        folder = self.krita / "Krita Git Scripts" / "Tools" / "Brush Size"
        folder.mkdir()
        (folder / "user-data.txt").write_text("keep", encoding="utf-8")
        old = (self.manifest.read_bytes(), self.registration.read_bytes(), self.layout.read_bytes())
        result = self.invoke()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("will not be overwritten", result.stderr)
        self.assertEqual((self.manifest.read_bytes(), self.registration.read_bytes(), self.layout.read_bytes()), old)
        self.assertEqual((folder / "user-data.txt").read_text(), "keep")
        self.assertFalse((self.local / "backups").exists())

    def test_extra_empty_directory_in_existing_package_is_preserved_as_conflict(self):
        first = self.invoke()
        self.assertEqual(first.returncode, 0, first.stderr)
        extra = self.krita / "Krita Git Scripts" / "Tools" / "Brush Size" / "user-empty-folder"
        extra.mkdir()
        before = (self.manifest.read_bytes(), self.registration.read_bytes())
        second = self.invoke()
        self.assertNotEqual(second.returncode, 0)
        self.assertIn("will not be overwritten", second.stderr)
        self.assertTrue(extra.is_dir())
        self.assertEqual((self.manifest.read_bytes(), self.registration.read_bytes()), before)

    def test_process_guard_targets_only_owned_frontend_and_backend(self):
        script_path = str(SCRIPT).replace("'", "''")
        powershell = r'''
$tokens = $null; $errors = $null
$tree = [System.Management.Automation.Language.Parser]::ParseFile('__SCRIPT__', [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw 'Helper syntax error.' }
$function = $tree.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Assert-NoOwnedProcess' }, $true)
Invoke-Expression $function.Extent.Text
function Get-CimInstance { param($ClassName) return $script:fakeProcesses }
$root = 'C:\FixtureFlowCell'
$frontend = "$root\flowcell_frontend.exe"
$runtime = "$root\flowcellbackend\runtime\AutoHotkey64.exe"
$backend = "$root\flowcellbackend\FlowCellBackend.ahk"
function Expect-Result($process, [bool]$blocked) {
  $script:fakeProcesses = @($process)
  $didBlock = $false
  try { Assert-NoOwnedProcess $root } catch { $didBlock = $true }
  if ($didBlock -ne $blocked) { throw "Unexpected process-guard result for $($process.Name)" }
}
Expect-Result ([pscustomobject]@{Name='flowcell_frontend.exe';ExecutablePath=$frontend;CommandLine='';ProcessId=1}) $true
Expect-Result ([pscustomobject]@{Name='flowcell_frontend.exe';ExecutablePath='C:\Other\flowcell_frontend.exe';CommandLine='';ProcessId=2}) $false
$owned = '"' + $runtime + '" "' + $backend + '" --headless --backend-role=installed'
Expect-Result ([pscustomobject]@{Name='AutoHotkey64.exe';ExecutablePath=$runtime;CommandLine=$owned;ProcessId=3}) $true
Expect-Result ([pscustomobject]@{Name='AutoHotkey64.exe';ExecutablePath=$runtime;CommandLine=('"' + $runtime + '" "C:\Other\Script.ahk"');ProcessId=4}) $false
Expect-Result ([pscustomobject]@{Name='AutoHotkey64.exe';ExecutablePath='C:\Other\AutoHotkey64.exe';CommandLine=$owned;ProcessId=5}) $false
Expect-Result ([pscustomobject]@{Name='AutoHotkey64.exe';ExecutablePath=$runtime;CommandLine=$null;ProcessId=6}) $true
'''.replace("__SCRIPT__", script_path)
        encoded = base64.b64encode(powershell.encode("utf-16le")).decode("ascii")
        result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
