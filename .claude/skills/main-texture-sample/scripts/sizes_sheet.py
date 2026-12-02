"""main-texture-sample: the size choice in two pictures, after every size set is composed and shot.

  sample/sizes.png             the full samples stacked (A, B, C ...), each captioned with its size
  sample/sizes-vs-spheres.png  per piece, the reference sphere next to that piece at every size, at 1:1

The user picks per piece ("buttons C, rail A, background B"); compose.py --pick then builds that mix from the
existing renders, with no new render. Usage: python sizes_sheet.py <work>/job.json"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import layout, load_job, set_texture, sizes, work  # noqa: E402

job = load_job(sys.argv[1])
L = layout()["sample"]
labels = list(sizes(job))
font = ImageFont.truetype("segoeui.ttf", 22)
small = ImageFont.truetype("segoeui.ttf", 16)
NAMES = {"keys": "Buttons", "rail": "Rails", "ground": "Background"}


def caption(label):
    parts = []
    for kind in ("keys", "rail", "ground"):
        tex = set_texture(job, kind, label)
        parts.append(f"{NAMES[kind]} {tex:g} (one scan per {tex * 260.4:.0f} px)")
    note = " - the Fab sphere's size" if all(abs(set_texture(job, k, label) - 0.74) < 1e-6 for k in NAMES) else ""
    return f"{label}{note}: " + ", ".join(parts)


# 1. The samples stacked.
shots = [Image.open(work(job, "sample", label, "sample.png")).convert("RGB") for label in labels]
w = max(s.width for s in shots)
bar = 44
sheet = Image.new("RGB", (w, sum(s.height + bar for s in shots)), (24, 24, 24))
draw = ImageDraw.Draw(sheet)
y = 0
for label, shot in zip(labels, shots):
    draw.text((16, y + 9), caption(label), fill=(240, 240, 240), font=font)
    sheet.paste(shot, (0, y + bar))
    y += shot.height + bar
sheet.save(work(job, "sample", "sizes.png"))
print("sheet", work(job, "sample", "sizes.png"), sheet.size)

# 2. Each piece at every size next to its sphere, 1:1 crops (2x px of the samples).
S, cell, pad, top = 120, 220, 12, 28
spots = {"keys": None, "rail": (1080, 260), "ground": (1090, 30)}


def sphere(path):
    im = np.asarray(Image.open(path).convert("RGB"))
    h, w_, _ = im.shape
    bg = np.median(im[5:25, w_ // 2 - 40:w_ // 2 + 40].reshape(-1, 3), axis=0)
    mask = np.abs(im.astype(int) - bg).sum(-1) > 18
    mask[:60, :160] = False
    ys, xs = np.nonzero(mask)
    cy, cx = int((ys.min() + ys.max()) / 2), int((xs.min() + xs.max()) / 2)
    return Image.fromarray(im[cy - S // 2:cy + S // 2, cx - S // 2:cx + S // 2])


def crop(label, kind):
    img = Image.open(work(job, "sample", label, "sample-nolabels.png")).convert("RGB")
    if kind == "keys":
        name, _, x, y = L["buttons"][0]
        w_ = int(name[1:4])
        x0, y0 = int(x * 2 + 6), int(y * 2 + 6)
        face = img.crop((x0, y0, x0 + w_ * 2 - 12, y0 + 75 - 12))
        tile = Image.new("RGB", (S, S), (24, 24, 24))
        tile.paste(face.crop((0, 0, S, face.height)), (0, (S - face.height) // 2))
        return tile
    x, y = spots[kind]
    return img.crop((x, y, x + S, y + S))


pieces = [k for k in ("keys", "rail", "ground") if job["pieces"][k].get("photo")]
strip = Image.new("RGB", (pad + (len(labels) + 1) * (cell + pad), pad + len(pieces) * (cell + top + pad)), (40, 40, 40))
draw = ImageDraw.Draw(strip)
for r, kind in enumerate(pieces):
    y0 = pad + r * (cell + top + pad)
    tiles = [(f"{NAMES[kind]}: original", sphere(work(job, job["pieces"][kind]["photo"])))]
    tiles += [(f"{label}: {set_texture(job, kind, label):g}", crop(label, kind)) for label in labels]
    for c, (text, tile) in enumerate(tiles):
        x0 = pad + c * (cell + pad)
        strip.paste(tile.resize((cell, cell), Image.NEAREST), (x0, y0 + top))
        draw.text((x0, y0 + 4), text, fill=(235, 235, 235), font=small)
strip.save(work(job, "sample", "sizes-vs-spheres.png"))
print("sheet", work(job, "sample", "sizes-vs-spheres.png"), strip.size)
