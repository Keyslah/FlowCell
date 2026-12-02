"""main-texture-sample: for a directional texture (ripples, strata, grain lines), keeps the texture angle whose lit
render looks most like the reference sphere: crests running the sphere's way, with relief that still reads.

The page's studio light is fixed (it sets every Button's shadow), and a sphere is lit its own way, so the scan's
own direction is not enough: Red Desert Sand's ripples turned to the sphere's angle ran along the studio light and
almost vanished (2026-11-30). The angle sweep (make_specs.py turn) shows each candidate under the real light.
Score = relief distance to the sphere + crest-direction difference / 45 deg, where the sphere's mirror-image slant
counts as a match (its slant is only how the scan was wrapped on the ball) and a direction the render barely shows
counts as a miss. Writes uv_angle to job.json and <work>/sample/turn-<piece>.png (sphere + every angle).
Usage: python fit_turn.py <work>/job.json"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PIECES, direction, load_job, piece_patch, relief, save_job, sphere_patch, work  # noqa: E402

job = load_job(sys.argv[1])
font = ImageFont.truetype("segoeui.ttf", 14)
os.makedirs(work(job, "sample"), exist_ok=True)
for kind in PIECES:
    piece = job["pieces"][kind]
    spec_path = work(job, "specs", f"turn-{kind}.json")
    if piece.get("uv_angle") is None or not os.path.exists(spec_path):
        continue
    items = json.load(open(spec_path, encoding="utf-8"))["rails"]
    sphere = sphere_patch(work(job, piece["photo"]))
    want = np.array(relief(sphere))
    pd, pc = direction(sphere)
    rows = []
    for item in items:
        patch = piece_patch(job, "turn", kind, item["name"])
        rd, rc = direction(patch)
        got = np.array(relief(patch))
        # A mirror-image slant counts as a match: a sphere's slant is only how the scan was wrapped on the ball,
        # and under the page light the sphere's own slant can run along the light and fade (Red Desert Sand).
        off = min(abs(((rd - pd + 90.0) % 180.0) - 90.0), abs(((rd + pd + 90.0) % 180.0) - 90.0))
        miss = off / 45.0 if rc >= 0.2 else 2.0
        score = float(np.sum(np.abs(got - want) * np.array([2.0, 2.0, 1.0, 1.0]))) + miss
        rows.append((score, item["uv_angle"], rd, rc, got, patch))
    rows.sort(key=lambda r: r[0])
    best = rows[0]
    piece["uv_angle"] = best[1]
    print(f"{kind}: sphere crests {pd:+.0f} deg (coherence {pc:.2f}), relief {[round(float(v), 2) for v in want]}")
    for score, angle, rd, rc, got, _ in sorted(rows, key=lambda r: r[1]):
        print(f"   {'*' if angle == best[1] else ' '} uv_angle {angle:+4.0f}: crests {rd:+4.0f} (coherence {rc:.2f}) "
              f"relief {[round(float(v), 2) for v in got]} score {score:.2f}")
    side = 200
    tiles = [("sphere", sphere)] + [(f"{'*' if a == best[1] else ''}uv_angle {a:+.0f}", p) for _, a, _, _, _, p in sorted(rows, key=lambda r: r[1])]
    sheet = Image.new("RGB", (10 + (side + 10) * len(tiles), side + 40), (40, 40, 40))
    draw = ImageDraw.Draw(sheet)
    for i, (label, im) in enumerate(tiles):
        x = 10 + i * (side + 10)
        sheet.paste(Image.fromarray(np.clip(np.round(im * 255), 0, 255).astype(np.uint8)).resize((side, side), Image.NEAREST), (x, 30))
        draw.text((x, 8), label, fill=(235, 235, 235), font=font)
    sheet.save(work(job, "sample", f"turn-{kind}.png"))
save_job(job)
print("TURNS SET", flush=True)
