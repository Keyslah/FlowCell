"""Persistent FlowCell swatches: save and recall Krita foreground colors.

Requires the active Krita view for adding or applying a swatch. Applying a
swatch changes only the foreground color, while preserving eraser mode. Removing
a swatch changes the FlowCell palette file and does not delete Krita resources.
"""
import json
import math
import re
import uuid
from contextlib import contextmanager

from PyQt5.QtCore import QLockFile
from .brushes import capture_color, restore_color


class Palette:
    def __init__(self, bridge):
        self.bridge = bridge
        self.path = bridge.directory / "palette-swatches.json"

    @contextmanager
    def writing(self):
        lock = QLockFile(str(self.path) + ".lock")
        lock.setStaleLockTime(0)
        if not lock.tryLock(0):
            raise ValueError("The palette is being changed in another Krita window; try again.")
        try:
            yield
        finally:
            lock.unlock()

    def read(self):
        if not self.path.exists():
            return []
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise ValueError("Saved palette colors could not be read; they were left unchanged.") from error
        if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("colors"), list):
            raise ValueError("Saved palette colors have an unsupported format; they were left unchanged.")
        colors = data["colors"]
        ids = set()
        for entry in colors:
            if (not isinstance(entry, dict) or not isinstance(entry.get("id"), str)
                    or not re.fullmatch(r"[a-f0-9]{32}", entry["id"])
                    or entry["id"] in ids or not isinstance(entry.get("color"), dict)
                    or not isinstance(entry.get("preview"), str)
                    or not re.fullmatch(r"#[a-fA-F0-9]{6}", entry["preview"])):
                raise ValueError("Saved palette colors are invalid; they were left unchanged.")
            color = entry["color"]
            if (not all(isinstance(color.get(key), str) and color[key] for key in ("model", "depth"))
                    or not isinstance(color.get("profile"), str)
                    or not isinstance(color.get("components"), list) or not color["components"]
                    or not all(isinstance(value, (int, float)) and math.isfinite(value)
                               for value in color["components"])):
                raise ValueError("Saved palette colors are invalid; they were left unchanged.")
            ids.add(entry["id"])
        return colors

    def list(self):
        return {"colors": [{"id": item["id"], "preview": item["preview"]} for item in self.read()]}

    def add(self, view):
        current = view.foregroundColor()
        saved = capture_color(current)
        # Check that the managed color can be reconstructed before publishing it.
        restore_color(saved)
        preview = current.colorForCanvas(view.canvas())
        if not preview.isValid():
            raise ValueError("The current foreground color could not be saved.")
        with self.writing():
            colors = self.read()
            colors.append({"id": uuid.uuid4().hex, "preview": preview.name(), "color": saved})
            self.bridge.write_json(self.path, {"version": 1, "colors": colors})
            return self.list()

    def select(self, view, swatch_id):
        color = self.find(swatch_id)
        saved = restore_color(color["color"])
        eraser = view.eraserMode()
        view.setForeGroundColor(saved)
        view.setEraserMode(eraser)
        return {"selected": swatch_id}

    def remove(self, swatch_id):
        with self.writing():
            colors = self.read()
            self.find(swatch_id, colors)
            self.bridge.write_json(self.path, {"version": 1,
                                                "colors": [item for item in colors if item["id"] != swatch_id]})
            return self.list()

    def find(self, swatch_id, colors=None):
        if not isinstance(swatch_id, str) or not re.fullmatch(r"[a-f0-9]{32}", swatch_id):
            raise ValueError("Invalid palette color identity.")
        for entry in colors if colors is not None else self.read():
            if entry["id"] == swatch_id:
                return entry
        raise ValueError("This palette color is no longer available.")
