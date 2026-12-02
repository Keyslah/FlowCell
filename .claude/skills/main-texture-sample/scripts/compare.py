"""main-texture-sample: each reference photo's sphere centre next to same-size crops of the sample at 1:1, with
colour and darkness numbers, so the sample is checked against what the user showed before anyone sees it.
Rows only for pieces that have a photo in job.json. Writes compare-1to1.png into the sample folder.
Usage: python compare.py <work>/job.json [sample folder under <work>, default sample]"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import layout, load_job, luma, work  # noqa: E402

job = load_job(sys.argv[1])
L = layout()["sample"]
folder = sys.argv[2] if len(sys.argv) > 2 else "sample"
sample = Image.open(work(job, folder, "sample-nolabels.png")).convert("RGB")
S = 120
# Clean squares of the sample (2x px): the page right of the top Buttons (clear of the rail and keys), the rail's
# open right side and its bottom.
spots = {"ground": [(1090, 30), (1240, 60), (1160, 90)], "rail": [(1080, 260), (1170, 420), (300, 520)]}


def centre(path):
    im = np.asarray(Image.open(path).convert("RGB"))
    h, w, _ = im.shape
    bg = np.median(im[5:25, w // 2 - 40:w // 2 + 40].reshape(-1, 3), axis=0)
    mask = np.abs(im.astype(int) - bg).sum(-1) > 18
    mask[:60, :160] = False
    ys, xs = np.nonzero(mask)
    cy, cx = int((ys.min() + ys.max()) / 2), int((xs.min() + xs.max()) / 2)
    return Image.fromarray(im[cy - S // 2:cy + S // 2, cx - S // 2:cx + S // 2])


def key_tile(index):
    """Three strips of one key face (without its edges) stacked into one tile."""
    name, _, x, y = L["buttons"][index]
    w = int(name[1:4])
    fx0, fy0 = int(x * 2 + 6), int(y * 2 + 6)
    face = sample.crop((fx0, fy0, fx0 + w * 2 - 12, fy0 + 75 - 12))
    tile = Image.new("RGB", (S, S))
    for k in range(3):
        left = k * S % max(face.width - S, 1)
        tile.paste(face.crop((left, 0, left + S, min(40, face.height))), (0, k * 40))
    return tile


def describe(tile):
    a = np.asarray(tile, np.float64).reshape(-1, 3)
    p = np.percentile(luma(a), [2, 10, 50, 90, 98])
    return f"mean RGB {a.mean(0).round(1)} | luma 2/10/50/90/98 {p.round(1)}"


rows = [(kind, job["pieces"][kind]["photo"]) for kind in ("keys", "ground", "rail") if job["pieces"][kind].get("photo")]
if not rows:
    raise SystemExit("No reference photos in job.json: nothing to compare")
font = ImageFont.truetype("segoeui.ttf", 16)
cell, pad, top = 240, 12, 28
sheet = Image.new("RGB", (pad + 4 * (cell + pad), len(rows) * (cell + top + pad) + pad), (40, 40, 40))
d = ImageDraw.Draw(sheet)
for r, (kind, photo) in enumerate(rows):
    y0 = pad + r * (cell + top + pad)
    tiles = [(f"{kind}: photo", centre(work(job, photo)))]
    if kind == "keys":
        tiles += [(f"sample {i + 1}", key_tile(n)) for i, n in enumerate((1, 3, 11))]
    else:
        tiles += [(f"sample {i + 1}", sample.crop((x, y, x + S, y + S))) for i, (x, y) in enumerate(spots[kind])]
    for c, (label, tile) in enumerate(tiles):
        x = pad + c * (cell + pad)
        sheet.paste(tile.resize((cell, cell), Image.NEAREST), (x, y0 + top))
        d.text((x, y0 + 4), label, fill=(235, 235, 235), font=font)
        print(f"{kind:7s} {label:14s} {describe(tile)}")
out = work(job, folder, "compare-1to1.png")
sheet.save(out)
print("sheet", out, sheet.size)
