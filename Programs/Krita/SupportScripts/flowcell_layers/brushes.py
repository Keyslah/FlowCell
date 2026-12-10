"""Native preset dialog and fixed-data handoff to regular FlowCell Buttons."""
import hashlib
import json
import math
import re
import uuid

from krita import Krita, ManagedColor
from PyQt5.QtCore import QObject, QMetaObject, Qt, QTimer, pyqtSlot
from PyQt5.QtWidgets import QWidget, QDialog, QLineEdit


def capture_color(color):
    components = list(color.components())
    if not components or not all(math.isfinite(value) for value in components):
        raise ValueError("The current color could not be saved.")
    return {"model": color.colorModel(), "depth": color.colorDepth(),
            "profile": color.colorProfile(), "components": components}


def restore_color(saved):
    if not isinstance(saved, dict):
        raise ValueError("This brush Button has invalid color data.")
    model, depth, profile, values = (saved.get(key) for key in
                                      ("model", "depth", "profile", "components"))
    if (not all(isinstance(value, str) and value for value in (model, depth))
            or not isinstance(profile, str)
            or not isinstance(values, list) or not values
            or not all(isinstance(value, (int, float)) and math.isfinite(value) for value in values)):
        raise ValueError("This brush Button has invalid color data.")
    color = ManagedColor(model, depth, profile)
    if (color.colorModel(), color.colorDepth()) != (model, depth) or (
            profile and color.colorProfile() != profile):
        raise ValueError("The saved brush color profile is unavailable.")
    if len(color.components()) != len(values):
        raise ValueError("The saved brush color has incompatible channels.")
    color.setComponents(values)
    return color


def capture_state(view):
    state = {"version": 1, "opacity": view.paintingOpacity(), "flow": view.paintingFlow(),
             "rotation": view.brushRotation(), "patternSize": view.patternSize(),
             "blend": view.currentBlendingMode(), "eraser": view.eraserMode(),
             "alphaLock": view.globalAlphaLock(), "disablePressure": view.disablePressure(),
             "foreground": capture_color(view.foregroundColor()),
             "background": capture_color(view.backgroundColor())}
    if (not all(math.isfinite(state[key]) for key in ("opacity", "flow", "rotation", "patternSize"))
            or not state["blend"]):
        raise ValueError("The current brush settings could not be saved.")
    return state


def prepare_state(state):
    if not isinstance(state, dict) or state.get("version") != 1:
        raise ValueError("This brush Button has invalid saved settings.")
    if (not all(isinstance(state.get(key), (int, float)) and math.isfinite(state[key])
                for key in ("opacity", "flow", "rotation", "patternSize"))
            or not 0 <= state["opacity"] <= 1 or not 0 <= state["flow"] <= 1
            or not isinstance(state.get("blend"), str) or not state["blend"]
            or not all(isinstance(state.get(key), bool)
                       for key in ("eraser", "alphaLock", "disablePressure"))):
        raise ValueError("This brush Button has invalid saved settings.")
    return restore_color(state.get("foreground")), restore_color(state.get("background"))


def apply_state(view, state, foreground, background):
    # Setting the foreground color can switch eraser mode off in Krita.
    view.setForeGroundColor(foreground)
    view.setBackGroundColor(background)
    view.setPaintingOpacity(state["opacity"])
    view.setPaintingFlow(state["flow"])
    view.setBrushRotation(state["rotation"])
    view.setPatternSize(state["patternSize"])
    view.setGlobalAlphaLock(state["alphaLock"])
    view.setDisablePressure(state["disablePressure"])
    view.setEraserMode(state["eraser"])
    view.setCurrentBlendingMode(state["blend"])


class BrushButtons(QObject):
    def __init__(self, bridge):
        super().__init__(bridge)
        self.bridge = bridge
        self.pending = None
        self.dialog = None

    def open_save(self, view):
        if self.pending:
            self.dialog.raise_()
            self.dialog.activateWindow()
            return "Finish saving the current brush first."
        window = view.window().qwindow()
        editor = window.findChild(QWidget, "KisPaintOpPresetsEditor")
        dialog = window.findChild(QDialog, "WdgSaveBrushPreset")
        if not editor or not dialog or not hasattr(dialog, "resourceSelected"):
            raise ValueError("This Krita window does not expose its preset save dialog.")
        if not view.currentBrushPreset():
            raise ValueError("Select a brush in Krita first.")
        size = view.brushSize()
        if not math.isfinite(size) or size <= 0:
            raise ValueError("The current brush size is invalid.")
        state = capture_state(view)
        prepare_state(state)
        self.pending = {"view": view, "size": size, "state": state}
        self.dialog = dialog
        # The native signal is emitted only after a successful resource save.
        # A zero-argument Qt slot avoids marshalling Krita's private KoResourceSP.
        dialog.resourceSelected.connect(self.saved)
        dialog.finished.connect(self.finished)
        try:
            QMetaObject.invokeMethod(editor, "slotSaveNewBrushPreset", Qt.DirectConnection)
            if not dialog.isVisible():
                raise ValueError("Krita did not open its preset save dialog.")
            window.raise_()
            dialog.raise_()
            dialog.activateWindow()
        except Exception:
            self.disconnect_dialog()
            raise
        return "Name your brush, choose its thumbnail, then Save."

    def disconnect_dialog(self):
        if self.dialog:
            for signal, slot in ((self.dialog.resourceSelected, self.saved),
                                 (self.dialog.finished, self.finished)):
                try:
                    signal.disconnect(slot)
                except (TypeError, RuntimeError):
                    pass
        self.pending = None
        self.dialog = None

    @pyqtSlot(int)
    def finished(self, _result):
        self.disconnect_dialog()

    @pyqtSlot()
    def saved(self):
        pending = self.pending
        if not pending:
            return
        field = self.dialog.findChild(QLineEdit, "newBrushNameTexField")
        expected_name = field.text() if field else None
        self.disconnect_dialog()
        # Resolve the saved resource after native signal delivery. Krita does not
        # always select it when its full brush editor was never opened.
        QTimer.singleShot(0, lambda: self.publish_saved(pending, expected_name))

    def publish_saved(self, pending, expected_name):
        try:
            matches = [r for r in Krita.instance().resources("preset").values()
                       if r.name() == expected_name]
            if len(matches) != 1:
                raise ValueError("The saved preset is ambiguous; no Button was created.")
            resource = matches[0]
            if not resource.filename():
                raise ValueError("The saved preset has no filename; no Button was created.")
            record = {
                "id": hashlib.sha256(resource.filename().encode("utf-8")).hexdigest(),
                "revision": "v2-" + str(uuid.uuid4()), "name": resource.name(),
                "filename": resource.filename(), "size": pending["size"],
            }
            directory = self.bridge.directory / "brush-buttons"
            directory.mkdir(parents=True, exist_ok=True)
            # A revision-specific sidecar leaves the preceding button usable if
            # publishing the new record fails or overlaps a recall.
            state_path = directory / (record["id"] + "." + record["revision"] + ".state.json")
            self.bridge.write_json(state_path, pending["state"])
            self.bridge.write_json(directory / (record["id"] + ".json"), record)
            pending["view"].setCurrentBrushPreset(resource)
            pending["view"].setBrushSize(pending["size"])
            foreground, background = prepare_state(pending["state"])
            apply_state(pending["view"], pending["state"], foreground, background)
            self.bridge.notify("Saved brush. Adding its FlowCell button.")
        except Exception as error:
            self.bridge.notify(str(error))
            (self.bridge.directory / "last-brush-error.log").write_text(str(error), encoding="utf-8")

    def select(self, view, brush_id):
        if not isinstance(brush_id, str) or not re.fullmatch(r"[a-f0-9]{64}", brush_id):
            raise ValueError("Invalid brush Button identity.")
        path = self.bridge.directory / "brush-buttons" / (brush_id + ".json")
        record = json.loads(path.read_text(encoding="utf-8"))
        size = record["size"]
        if not isinstance(size, (int, float)) or not math.isfinite(size) or not 0 < size <= 1000000:
            raise ValueError("This brush Button has an invalid saved size.")
        matches = [r for r in Krita.instance().resources("preset").values()
                   if r.filename() == record["filename"]]
        if len(matches) != 1:
            raise ValueError("The saved brush is missing or ambiguous in Krita.")
        state = None
        revision = record.get("revision", "")
        if isinstance(revision, str) and revision.startswith("v2-"):
            if not re.fullmatch(r"v2-[a-f0-9-]{36}", revision):
                raise ValueError("This brush Button has invalid saved settings.")
            state_path = path.with_name(brush_id + "." + revision + ".state.json")
            try:
                state = json.loads(state_path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as error:
                raise ValueError("This brush Button's saved settings are missing or invalid.") from error
            foreground, background = prepare_state(state)
        view.setCurrentBrushPreset(matches[0])
        view.setBrushSize(size)
        if state is not None:
            apply_state(view, state, foreground, background)
        if view.currentBrushPreset().filename() != record["filename"] or abs(view.brushSize() - size) > 0.01:
            raise ValueError("Krita could not restore the saved brush and size.")
        return "{} · {:g} px".format(matches[0].name(), round(size, 2))
