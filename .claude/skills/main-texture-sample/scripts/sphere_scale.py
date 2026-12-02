"""main-texture-sample: how big one scan is on a Fab preview sphere, so the sample can match the sphere's texture size.

The photo's centre patch is searched (normalised cross-correlation, 8 turns/flips) in the scan's base colour resized
to each candidate tile size. This only measures; nothing rendered ever uses a resized map.
Prints the best tile sizes in photo px and the Key Studio texture value that shows one scan at that size in the 2x
sample (photo px are treated as sample px, the same 1:1 the Nordic Moss sample was matched at).
Usage: python sphere_scale.py <photo.png> <basecolor map> [css px per texture unit: 260.4 Megascans, 230.4 BlenderKit]"""
import os
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import luma  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
photo_path, base_path = sys.argv[1], sys.argv[2]
unit = float(sys.argv[3]) if len(sys.argv) > 3 else 260.4
im = np.asarray(Image.open(photo_path).convert("RGB"), np.float64)
h, w, _ = im.shape
bg = np.median(im[5:25, w // 2 - 40:w // 2 + 40].reshape(-1, 3), axis=0)
mask = np.abs(im - bg).sum(-1) > 18
mask[:60, :160] = False
ys, xs = np.nonzero(mask)
cy, cx = int((ys.min() + ys.max()) / 2), int((xs.min() + xs.max()) / 2)
R = ((ys.max() - ys.min()) + (xs.max() - xs.min())) / 4
half = Image.fromarray(im.astype(np.uint8)).resize((w // 2, h // 2), Image.BOX)
P = 44                                                   # template side in half-res px (88 photo px)
hc = np.asarray(half, np.float64)
t0 = luma(hc[cy // 2 - P // 2:cy // 2 + P // 2, cx // 2 - P // 2:cx // 2 + P // 2])
templates = []
for k in range(4):
    for flip in (False, True):
        t = np.rot90(t0, k)
        t = t[:, ::-1] if flip else t
        t = t - t.mean()
        templates.append((k, flip, t / np.linalg.norm(t)))

src = Image.open(base_path).convert("RGB").resize((2048, 2048), Image.BOX)   # measuring copy only
best = []
for T in np.exp(np.linspace(np.log(60), np.log(700), 40)):        # tile size in half-res px
    T = int(round(T))
    tile = luma(np.asarray(src.resize((T, T), Image.LANCZOS), np.float64))
    img = np.tile(tile, (3, 3))[: T + P, : T + P]
    H, W = img.shape
    c1 = np.pad(img, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    c2 = np.pad(img ** 2, ((1, 0), (1, 0))).cumsum(0).cumsum(1)

    def box(c):
        return c[P:, P:] - c[:-P, P:] - c[P:, :-P] + c[:-P, :-P]

    s1, s2 = box(c1), box(c2)
    norm = np.sqrt(np.maximum(s2 - s1 ** 2 / (P * P), 1e-9))
    F = np.fft.rfft2(img)
    top = (-1.0, None)
    for k, flip, t in templates:
        corr = np.fft.irfft2(F * np.conj(np.fft.rfft2(t, s=img.shape)), s=img.shape)[: H - P + 1, : W - P + 1]
        v = float((corr / norm).max())
        if v > top[0]:
            top = (v, (k, flip))
    best.append((top[0], T * 2, top[1]))
scores = sorted(v for v, _, _ in best)
best.sort(reverse=True)
print(f"sphere about {2 * R:.0f} photo px across (rough: the page around it is not perfectly flat)")
for v, T, o in best[:6]:
    print(f"  one scan = {T:5d} photo px  (match {v:.3f}, turn {o[0] * 90}, flip {o[1]})  ->  texture {T / 2 / unit:.3f}")
# A clear find stands well above the typical score. Self-similar textures (sand ripples, 2026-11-30: every size
# scored 0.29-0.31) can't be measured this way: then keep the default size or the size the user named.
if best[0][0] - scores[len(scores) // 2] < 0.05:
    print("NO CLEAR MATCH: this texture can't be sized from its sphere; keep the default size or the user's")
