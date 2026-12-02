"""main-texture-sample: picks each piece's relief look from the look renders (make_specs.py look): the candidate whose
detrended relief (shade depth and bright tips around the median, without the sphere's light falloff) is closest to
its reference sphere's, and writes it to job.json as the piece's "look". Also prints the remaining size and direction
differences of the chosen candidate, so a wrong texture size or angle shows up before the sample is rendered.
Writes <work>/sample/look-<piece>.png: the sphere next to every candidate at 1:1, the chosen one marked.
Usage: python fit_look.py <work>/job.json"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PIECES, direction, load_job, piece_patch, relief, save_job, sphere_patch, wavelength, work  # noqa: E402

job = load_job(sys.argv[1])
spec_dir = work(job, "specs")
font = ImageFont.truetype("segoeui.ttf", 14)
os.makedirs(work(job, "sample"), exist_ok=True)
size_changed = False
for kind in PIECES:
    piece = job["pieces"][kind]
    if not piece.get("photo"):
        print(f"{kind}: no reference photo, look stays neutral")
        continue
    looks = {item["name"]: item["look"] for item in json.load(open(os.path.join(spec_dir, f"look-{kind}.json")))["rails"]}
    sphere = sphere_patch(work(job, piece["photo"]))
    want = np.array(relief(sphere))
    scored = []
    for name, look in looks.items():
        patch = piece_patch(job, "look", kind, name)
        got = np.array(relief(patch))
        # Shade depth counts double: it is what the eye reads as deep or flat.
        score = float(np.sum(np.abs(got - want) * np.array([2.0, 2.0, 1.0, 1.0])))
        scored.append((score, name, look, got, patch))
    scored.sort(key=lambda s: s[0])
    best = scored[0]
    piece["look"] = dict(piece.get("look", {}), **best[2])
    # Texture size is not fitted here: Fab spheres show one scan across (texture 0.74 at the user's screenshot
    # size, checked on 2 m and 0.5 m scans), and blur-sensitive size measures misread sand (2026-11-30). The pattern
    # spacing is reported as a check.
    size_note = f"pattern spacing sphere {wavelength(sphere):.1f} px, render {wavelength(best[4]):.1f} px"
    (pd, _), (rd, _) = direction(sphere), direction(best[4])
    fmt = lambda v: "[" + ", ".join(f"{x:+.2f}" for x in v) + "]"
    print(f"{kind}: sphere relief {fmt(want)}")
    for score, name, look, got, _ in scored:
        print(f"   {'*' if name == best[1] else ' '} {name} {look} relief {fmt(got)} distance {score:.2f}")
    print(f"   chosen {best[2]} | {size_note} | crests sphere {pd:+.0f} vs render {rd:+.0f} deg")
    side = 200
    sheet = Image.new("RGB", (10 + (side + 10) * (len(scored) + 1), side + 40), (40, 40, 40))
    draw = ImageDraw.Draw(sheet)
    tiles = [("sphere", sphere)] + [(f"{'*' if n == best[1] else ''}{n}: normal {lk['normal']:g}, ao {lk['ao']:g}", p)
                                    for _, n, lk, _, p in sorted(scored, key=lambda s: s[1])]
    for i, (label, im) in enumerate(tiles):
        x = 10 + i * (side + 10)
        tile = Image.fromarray(np.clip(np.round(im * 255), 0, 255).astype(np.uint8)).resize((side, side), Image.NEAREST)
        sheet.paste(tile, (x, 30))
        draw.text((x, 8), label, fill=(235, 235, 235), font=font)
    sheet.save(work(job, "sample", f"look-{kind}.png"))
save_job(job)
print("LOOK AGAIN" if size_changed else "LOOKS SET", flush=True)
