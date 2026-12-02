"""main-texture-sample: how a rendered piece differs from its reference sphere, at 1:1, on the sphere's flat-facing
centre and a clean square of the piece's top face: feature size, crest direction and relief (common.py measures).
Use it on any render set to check a piece by numbers before showing it; the sheet puts the two squares side by side.
Usage: python match_reference.py <work>/job.json <keys|rail|ground> [render prefix, default sample] [item name]"""
import os
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import direction, load_job, piece_patch, relief, size_ratio, sphere_patch, work  # noqa: E402

job = load_job(sys.argv[1])
kind = sys.argv[2]
prefix = sys.argv[3] if len(sys.argv) > 3 else "sample"
item = sys.argv[4] if len(sys.argv) > 4 else None
piece = job["pieces"][kind]
photo = sphere_patch(work(job, piece["photo"]))
patch = piece_patch(job, prefix, kind, item)
k, err = size_ratio(photo, patch)
pd, pc = direction(photo)
rd, rc = direction(patch)
fmt = lambda v: "[" + ", ".join(f"{x:+.2f}" for x in v) + "]"
print(f"{kind}: render features are {k:.2f}x the photo's (fit error {err:.3f}); texture {piece['texture']:.3f} -> "
      f"{piece['texture'] / k:.3f} would match")
print(f"  direction  photo {pd:+.0f} deg (coherence {pc:.2f})   render {rd:+.0f} deg (coherence {rc:.2f})")
print(f"  relief     photo {fmt(relief(photo))}   render {fmt(relief(patch))}   (stops: 2/10/90/98th percentile)")
side = 240
sheet = Image.new("RGB", (side * 2 + 30, side + 20), (40, 40, 40))
for i, im in enumerate((photo, patch)):
    tile = Image.fromarray(np.clip(np.round(im * 255), 0, 255).astype(np.uint8)).resize((side, side), Image.NEAREST)
    sheet.paste(tile, (10 + i * (side + 10), 10))
out = work(job, "sample", f"match-{kind}-{prefix}{'-' + item if item else ''}.png")
os.makedirs(os.path.dirname(out), exist_ok=True)
sheet.save(out)
print("  sheet", out)
