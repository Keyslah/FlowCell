"""main-texture-sample: turns a Fab listing's preview sphere into a reference photo like the user's own screenshots.

A Fab Megascans listing's first gallery image ("Media 1 for listing ...", 2560 x 1440) is the material on a sphere
over a flat grey page. The user's sphere screenshots (Nordic Moss) showed the sphere about 392 px across, and the
samples were matched to them 1:1 (one scan across the sphere ~ texture 0.74 in the 2x sample), so the preview is
scaled until its sphere is that size and cut to a square with page all round (common.photo_centre needs page rows at
the top). This is a reference picture only; texture maps are never resized.
Usage: python sphere_reference.py <preview.jpg> <out.png> [sphere diameter px, default 392]"""
import sys

import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
diameter = float(sys.argv[3]) if len(sys.argv) > 3 else 392.0
im = Image.open(src).convert("RGB")
a = np.asarray(im, np.float64)
h, w, _ = a.shape
bg = np.median(a[5:25, w // 2 - 40:w // 2 + 40].reshape(-1, 3), axis=0)
mask = np.abs(a - bg).sum(-1) > 18
ys, xs = np.nonzero(mask)
if not len(ys):
    raise SystemExit("No sphere found against the page colour")
found = ((xs.max() - xs.min()) + (ys.max() - ys.min())) / 2
cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
scale = diameter / found
side = diameter * 1.4
small = im.resize((round(w * scale), round(h * scale)), Image.LANCZOS)
left, top = round(cx * scale - side / 2), round(cy * scale - side / 2)
box = small.crop((left, top, left + round(side), top + round(side)))
box.save(out)
print(f"sphere {found:.0f} px -> {diameter:.0f} px (x{scale:.4f}); page {bg.round(1)}; saved {out} {box.size}")
