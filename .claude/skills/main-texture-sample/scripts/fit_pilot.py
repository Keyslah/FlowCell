"""main-texture-sample: step one of fitting each piece to its reference sphere, from the pilot patch.

  exposure   the patch's median lands on the sphere's median x the piece's "lift" (PILOT AGAIN when the pilot was
             too dark or too bright to measure in 8 bits: re-run the pilot and this script)
  uv_angle   for a texture with a clear direction (ripples, strata, grain) both in its own height map and on the
             sphere: the angle that turns the scan's crests to the sphere's. Key Studio turns the texture by
             -uv_angle on the surface, so uv_angle = (scan direction) - (sphere direction). Read from the scan's
             height map, never from a lit render: ripples running along the studio light almost vanish and across it
             look carved, which fooled the first Desert Sand sample. Without a clear direction it stays empty and
             each key keeps its own random turn.

Relief and texture size come next, from the look renders (fit_look.py).
Usage: python fit_pilot.py <work>/job.json"""
import json
import math
import os
import sys

import numpy as np

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (PIECES, dehaze, direction, face_pixels, load, load_job, luma, photo_target, save_job,  # noqa: E402
                    scan_direction, scan_target, sphere_patch, to_lin, to_srgb, work)

job = load_job(sys.argv[1])
again = False
for kind in PIECES:
    piece = job["pieces"][kind]
    pilot = json.load(open(work(job, "specs", f"pilot-{kind}.json"), encoding="utf-8"))
    item = pilot["rails"][0]
    root = work(job, "render", f"pilot-{kind}", "rails")
    info = json.load(open(os.path.join(root, f"{item['name']}.json")))
    pixels = face_pixels(dehaze(load(os.path.join(root, f"{item['name']}.png"))), info["face"], 20)
    srgb_median = float(np.median(luma(pixels)))
    measured = float(np.median(luma(to_lin(pixels))))
    photo = piece.get("photo")
    lift = float(piece.get("lift", 1.0))
    target = photo_target(work(job, photo), lift) if photo else scan_target(piece["folder"], lift)
    pilot_e = float(pilot["exposure"])
    exposure = pilot_e + math.log2(target / max(measured, 1e-6))
    coarse = srgb_median * 255 < 12 or srgb_median * 255 > 240
    if coarse:
        again = True
        piece["pilot_exposure"] = round(exposure, 3)
    piece["exposure"] = round(exposure, 3)
    piece["target_linear"] = target
    line = (f"{kind:6s} median {srgb_median * 255:5.1f}/255 at {pilot_e:+.2f} -> exposure {exposure:+.3f} "
            f"(target {float(to_srgb(target)) * 255:.1f}/255, lift {lift:g})" + ("  TOO COARSE" if coarse else ""))
    td, tc = scan_direction(piece["folder"])
    if photo:
        pd, pc = direction(sphere_patch(work(job, photo)))
        if pc >= 0.3 and tc >= 0.3:
            angle = ((td - pd + 90.0) % 180.0) - 90.0
            piece["uv_angle"] = round(angle, 1)
            line += f" | crests: scan {td:+.0f} ({tc:.2f}), sphere {pd:+.0f} ({pc:.2f}) -> uv_angle {angle:+.0f}"
        else:
            piece["uv_angle"] = None
            line += f" | no clear direction (scan {tc:.2f}, sphere {pc:.2f}): random turns"
    print(line, flush=True)
save_job(job)
print("PILOT AGAIN" if again else "PILOT DONE", flush=True)
