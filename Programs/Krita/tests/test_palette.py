"""Background palette checks with fake Krita objects; no GUI or artwork is used."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest

SOURCE = Path(__file__).resolve().parents[1] / "SupportScripts" / "flowcell_layers" / "palette.py"


class FakeLock:
    busy = False

    def __init__(self, _path):
        pass

    def setStaleLockTime(self, _time):
        pass

    def tryLock(self, _time):
        return not self.busy

    def unlock(self):
        pass


qt = types.ModuleType("PyQt5")
core = types.ModuleType("PyQt5.QtCore")
core.QLockFile = FakeLock
sys.modules["PyQt5"] = qt
sys.modules["PyQt5.QtCore"] = core
package = types.ModuleType("palette_test_package")
package.__path__ = []
sys.modules[package.__name__] = package
brushes = types.ModuleType("palette_test_package.brushes")
brushes.capture_color = lambda color: {"model": "RGBA", "depth": "U8", "profile": "sRGB",
                                       "components": [1.0, 0.0, 0.0, 1.0], "value": color.value}
brushes.restore_color = lambda saved: Color(saved["value"])
sys.modules[brushes.__name__] = brushes
spec = importlib.util.spec_from_file_location("palette_test_package.palette", SOURCE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Color:
    def __init__(self, value):
        self.value = value

    def colorForCanvas(self, _canvas):
        return self

    def isValid(self):
        return True

    def name(self):
        return self.value


class View:
    def __init__(self, color, eraser):
        self.color = Color(color)
        self.eraser = eraser

    def foregroundColor(self):
        return self.color

    def canvas(self):
        return object()

    def eraserMode(self):
        return self.eraser

    def setForeGroundColor(self, color):
        self.color = color
        self.eraser = False  # Mirrors Krita's possible foreground-change effect.

    def setEraserMode(self, enabled):
        self.eraser = enabled


class Bridge:
    def __init__(self, directory):
        self.directory = Path(directory)

    def write_json(self, path, value):
        path.write_text(json.dumps(value), encoding="utf-8")


class PaletteChecks(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.bridge = Bridge(self.directory.name)
        self.palette = module.Palette(self.bridge)
        FakeLock.busy = False

    def test_save_reopen_apply_and_remove(self):
        view = View("#123456", True)
        created = self.palette.add(view)["colors"]
        self.assertEqual(len(created), 1)
        self.assertEqual(created[0]["preview"], "#123456")
        reopened = module.Palette(self.bridge)
        self.assertEqual(reopened.list()["colors"], created)
        view.color = Color("#ffffff")
        reopened.select(view, created[0]["id"])
        self.assertEqual(view.color.value, "#123456")
        self.assertTrue(view.eraser)
        self.assertEqual(reopened.remove(created[0]["id"])["colors"], [])

    def test_corrupt_palette_is_never_overwritten(self):
        path = self.bridge.directory / "palette-swatches.json"
        original = '{"version": 1, "colors": [false]}'
        path.write_text(original, encoding="utf-8")
        with self.assertRaises(ValueError):
            self.palette.add(View("#123456", False))
        self.assertEqual(path.read_text(encoding="utf-8"), original)

    def test_lock_contention_leaves_existing_palette_intact(self):
        self.palette.add(View("#abcdef", False))
        before = self.palette.path.read_bytes()
        FakeLock.busy = True
        with self.assertRaises(ValueError):
            self.palette.add(View("#123456", False))
        self.assertEqual(self.palette.path.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
