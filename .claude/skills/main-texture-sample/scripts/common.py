"""Shared pieces for main-texture-sample: the job file, paths, and the tone measuring and grading the Nordic Moss
sample and theme used (compose_sample.py / package_theme.py, 2026-11-29/30), unchanged in behaviour."""
import json
import os
import re

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
PIECES = ("keys", "rail", "ground")
TOOLS = {
    "blender": r"C:\Users\aaron\AppData\Local\Programs\Blender Foundation\Blender 5.2\blender.exe",
    "addons": r"C:\Users\aaron\AppData\Roaming\Blender Foundation\Blender\5.2\scripts\addons",
    "keys_blend": r"D:\Dev\Projects\Keys\Blender\Keys.blend",
}
# The neutral starting look for ANY texture: the scan as authored (normal strength 1, no AO or cavity multiplied in,
# its own colour) under the white page studio of the approved themes (pure white key light, low sky and fill, no
# softbox, no specular veil, Standard view). fit_look.py then moves the relief to each texture's own reference.
# Never put one material's tuning here: Nordic Moss's moss look (normal 3, AO^4, cavity 1, saturation 0.935) carved
# Desert Sand's ripples deep and greyed its colour (2026-11-30). Saturation stays 1.0: below 1 Blender's HSV node
# lifts the weakest channel of a strong colour a lot (Red Desert Sand's blue/red went from 0.022 to 0.085).
# "denoise" is off for every piece: the denoiser smooths the 8K scan's grain ("it looks fuzzy", Red Desert Sand rails,
# 2026-11-30, while the maps were verified 8192 px); supersampling with these sample counts leaves no visible noise.
LOOK = {"finish": 0.5, "specular": 0.0, "ao": 0.0, "ao_power": 1.0, "cavity": 0.0, "normal": 1.0, "sky": 0.1,
        "softbox": 0.0, "fill": 0.15, "view": "Standard", "look": "None", "saturation": 1.0, "filter_width": 1.0,
        "denoise": False}
# Every sample is rendered at several texture sizes so the user can pick per piece (the user, 2026-11-30: "the skill
# should include different sizes in the sample"). A = the Fab sphere's size (one scan across the ball), B = half,
# C = quarter (Nordic Moss's buttons were picked at 0.18). job.json "sizes" overrides; a piece with
# "texture_locked" keeps its own size in every set.
SIZES = {"A": 0.74, "B": 0.37, "C": 0.18}
HAZE = 0.035                      # render_pieces.py: denoiser noise left on the empty floor
CAP_LOW, CAP_HIGH = 2.5, 1.6      # higher per-pixel caps turned grain into bright speckle


def load_job(path):
    path = os.path.abspath(path)
    job = json.load(open(path, encoding="utf-8"))
    job["_path"] = path
    job["_work"] = os.path.dirname(path)
    job["_tools"] = dict(TOOLS, **job.get("tools", {}))
    for kind in PIECES:
        if kind not in job.get("pieces", {}):
            raise SystemExit(f"job.json: pieces.{kind} is missing")
    return job


def save_job(job):
    clean = {k: v for k, v in job.items() if not k.startswith("_")}
    tmp = job["_path"] + ".tmp"
    json.dump(clean, open(tmp, "w", encoding="utf-8"), indent=1)
    os.replace(tmp, job["_path"])


def sizes(job):
    return dict(job.get("sizes") or SIZES)


def set_texture(job, kind, label):
    """The texture a piece is rendered with in size set `label` (its own size when the user locked it)."""
    piece = job["pieces"][kind]
    return float(piece["texture"]) if piece.get("texture_locked") else float(sizes(job)[label])


def set_render(job, kind, label):
    """The render set holding a piece at size `label`: a locked piece renders once, in the first set."""
    first = next(iter(sizes(job)))
    return f"sample-{first if job['pieces'][kind].get('texture_locked') else label}"


def work(job, *parts):
    return os.path.join(job["_work"], *parts)


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def layout():
    return json.load(open(os.path.join(HERE, "layout.json"), encoding="utf-8"))


def to_lin(s):
    return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)


def to_srgb(l):
    l = np.clip(l, 0.0, 1.0)
    return np.where(l <= 0.0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - 0.055)


def luma(rgb):
    return 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]


def load(path):
    return np.asarray(Image.open(path).convert("RGBA"), np.float64) / 255.0


def save_webp(rgba, path, quality):
    Image.fromarray(np.clip(np.round(rgba * 255), 0, 255).astype(np.uint8), "RGBA").save(path, "WEBP", quality=quality, method=6)


def dehaze(rgba):
    rgba = rgba.copy()
    rgba[..., 3] = np.clip((rgba[..., 3] - HAZE) / (1 - HAZE), 0, 1)
    return rgba


def photo_centre(path, size=120):
    """The centre of a Fab preview sphere screenshot: the sphere is found against the page colour at the top."""
    im = np.asarray(Image.open(path).convert("RGB"), np.float64) / 255.0
    h, w, _ = im.shape
    bg = np.median(im[5:25, w // 2 - 40:w // 2 + 40].reshape(-1, 3), axis=0)
    mask = np.abs(im - bg).sum(-1) > 18 / 255.0
    mask[:60, :160] = False
    ys, xs = np.nonzero(mask)
    if not len(ys):
        raise SystemExit(f"{path}: no sphere found (the top rows must show the page around it)")
    cy, cx = int((ys.min() + ys.max()) / 2), int((xs.min() + xs.max()) / 2)
    half = min(size // 2, cy, cx, h - cy, w - cx)
    return im[cy - half:cy + half, cx - half:cx + half].reshape(-1, 3)


def offsets(rgb_srgb):
    """Median linear luma and the 2nd / 10th / 90th / 98th percentiles in stops from it."""
    y = np.maximum(luma(to_lin(rgb_srgb)), 1e-6)
    med = np.median(y)
    return float(med), [float(np.log2(np.percentile(y, p) / med)) for p in (2, 10, 90, 98)]


def face_pixels(rgba, face, inset):
    l, t, r, b = (int(round(face[k])) for k in ("left", "top", "right", "bottom"))
    part = rgba[t + inset:b - inset, l + inset:r - inset]
    return part[part[..., 3] > 0.999][:, :3]


def grade(rgba, pivot, c_low, c_high, target):
    """Split log-contrast around `pivot` (linear luma): darker pixels go c_low times further down, brighter ones
    c_high times further up; then the piece is scaled in linear light so its median lands on `target`."""
    out = rgba.copy()
    lin = to_lin(rgba[..., :3])
    a = rgba[..., 3]
    ys = (luma(lin) * a) / np.maximum(a, 1e-4)
    x = np.log2(np.maximum(ys, 1e-7) / pivot)
    gain = 2.0 ** ((np.where(x < 0, c_low, c_high) - 1.0) * x) * (target / pivot)
    out[..., :3] = to_srgb(lin * gain[..., None])
    return out


def spread(off):
    return (off[0] + off[1]) / 2, (off[2] + off[3]) / 2


def face_square(rgba, face, inset, size=160):
    """The largest centred square (up to `size`) inside a face, as an opaque RGBA patch."""
    side = int(min(size, face["right"] - face["left"] - 2 * inset, face["bottom"] - face["top"] - 2 * inset))
    cx, cy = (face["left"] + face["right"]) / 2, (face["top"] + face["bottom"]) / 2
    x0, y0 = int(cx - side / 2), int(cy - side / 2)
    return rgba[y0:y0 + side, x0:x0 + side]


def patch_relief(rgba_patches):
    """Mean detrended relief (stops) of several RGBA patches: measured exactly like the sphere's (relief())."""
    return list(np.mean([relief(p[..., :3]) for p in rgba_patches], axis=0))


def fit(parts, photo=None, target=None):
    """parts: [(rgba, face, inset)]. With a reference photo: fit the shade depth and bright tips to the photo's
    sphere centre (refined 6 times) and aim the median at `target` (the photo's median x lift). Without one:
    no contrast change, median to `target` (or left where it is). Both sides are measured the same way: detrended
    relief of a centred square (the sphere's light falloff and a big face's slow tone changes are not texture)."""
    med, _ = offsets(np.concatenate([face_pixels(r, f, i) for r, f, i in parts]))
    squares = [face_square(r, f, i) for r, f, i in parts]
    off0 = patch_relief(squares)
    c_low = c_high = 1.0
    poff = None
    if photo is not None:
        poff = relief(sphere_patch(photo))
        want_low, want_high = spread(poff)
        for _ in range(6):
            got_low, got_high = spread(patch_relief([grade(s, med, c_low, c_high, target) for s in squares]))
            c_low = float(np.clip(c_low * want_low / got_low, 1.0, CAP_LOW)) if got_low else c_low
            c_high = float(np.clip(c_high * want_high / got_high, 1.0, CAP_HIGH)) if got_high else c_high
    target = med if target is None else target
    off = patch_relief([grade(s, med, c_low, c_high, target) for s in squares])
    gmed, _ = offsets(np.concatenate([face_pixels(grade(r, med, c_low, c_high, target), f, i) for r, f, i in parts]))
    return {"pivot": med, "c_low": c_low, "c_high": c_high, "target": float(target),
            "render_median_srgb": round(float(to_srgb(med)) * 255, 1), "graded_median_srgb": round(float(to_srgb(gmed)) * 255, 1),
            "render_offsets": [round(float(v), 2) for v in off0], "graded_offsets": [round(float(v), 2) for v in off],
            "photo_offsets": [round(float(v), 2) for v in poff] if poff else None}


def apply(rgba, params, face=None, rect=None):
    """The grade a piece was given in its approved sample, in order: tone (median and contrast), the light falloff
    (when the piece has one: across the whole page when `rect`, the piece's place on the Main page, is known) and
    the colour-by-brightness match."""
    out = grade(rgba, params["pivot"], params["c_low"], params["c_high"], params["target"])
    if params.get("falloff") and face is not None:
        out = apply_falloff(out, face, params["falloff"], rect)
    if params.get("color"):
        out = apply_color(out, params["color"])
    return out


# --- Colour and light like the original ---------------------------------------------------------------------------
# Desert Sand (2026-11-30): "same colors at least ... the original has a nice red to light orange gradient ... change
# the lighting to make it work". Fab previews are lit from the upper right with a strong falloff across the ball, and
# their colour shifts with brightness (Red Desert Sand: deep red where dim, light orange where lit), while a render
# under one even white light keeps a single hue. The falloff comes from the page's own light (upper left: every
# shadow falls right and down), as strong as the original's; the colour table copies the original's colour at each
# brightness. Both are stored in grade.json and applied unchanged to every theme picture.
PAGE_LIGHT = (-0.7071, -0.7071)      # image x right, y down: the page is lit from the upper left
_M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
_WHITE = np.array([0.95047, 1.0, 1.08883])


def to_lab(rgb_srgb):
    xyz = to_lin(rgb_srgb) @ _M.T / _WHITE
    f = np.where(xyz > 0.008856, np.cbrt(np.maximum(xyz, 0)), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def from_lab(lab):
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    xyz = np.where(f ** 3 > 0.008856, f ** 3, (f - 16 / 116) / 7.787) * _WHITE
    return to_srgb(np.clip(xyz @ np.linalg.inv(_M).T, 0.0, 1.0))


def measure_falloff(photo):
    """Stops of light falloff across the original's flat-facing centre (240 px of the 392 px sphere)."""
    im = sphere_patch(photo, size=240)
    g = np.log2(np.maximum(luma(to_lin(im)), 1e-5))
    h, w = g.shape
    y, x = np.mgrid[0:h, 0:w] / (h - 1) - 0.5
    basis = np.stack([np.ones_like(x), x, y], -1).reshape(-1, 3)
    _, gx, gy = np.linalg.lstsq(basis, g.reshape(-1), rcond=None)[0]
    return float(abs(gx) + abs(gy))       # corner to corner along the light, like apply_falloff's "stops"


def apply_falloff(rgba, face, falloff, rect=None):
    """Light falling off toward the page light, `stops` from one corner of its span to the other, centred so the
    middle keeps its brightness. With `rect` (the piece's x, y, w, h on the Main page) and the falloff's "box" (the
    page area it spans, e.g. all four rails), every rail shows its own slice of ONE gradient across the page (the
    user: "the gradient should go across all the rails ... not each one by itself"). Without them it spans the face.
    Linear light; alpha untouched."""
    l, t, r, b = (face[k] for k in ("left", "top", "right", "bottom"))
    h, w = rgba.shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype(np.float64)
    if rect is not None and falloff.get("box"):
        px = rect[0] + (x + 0.5 - l) / max(r - l, 1.0) * rect[2]          # page coordinates of each picture pixel
        py = rect[1] + (y + 0.5 - t) / max(b - t, 1.0) * rect[3]
        x0, y0, x1, y1 = falloff["box"]
        u = (px - (x0 + x1) / 2) / (x1 - x0)
        v = (py - (y0 + y1) / 2) / (y1 - y0)
    else:
        u = (x + 0.5 - (l + r) / 2) / max(r - l, 1.0)
        v = (y + 0.5 - (t + b) / 2) / max(b - t, 1.0)
    dx, dy = falloff.get("direction", PAGE_LIGHT)
    span = abs(dx) + abs(dy)
    # t runs 0 at the dim corner to 1 at the lit corner; "span" places that run on the full gradient, in fractions of
    # `stops` around the middle tone: [-0.5, 0.5] = dark to light (default), [0, 0.5] = from the middle tone up to the
    # light end (the user, Desert Sand: "start the gradients at the middle kind of orange ... to the light orange").
    t = np.clip((u * dx + v * dy) / span + 0.5, 0.0, 1.0)
    lo, hi = falloff.get("span", [-0.5, 0.5])
    gain = 2.0 ** (float(falloff["stops"]) * (lo + (hi - lo) * t))
    out = rgba.copy()
    out[..., :3] = to_srgb(to_lin(rgba[..., :3]) * gain[..., None])
    return out


def fit_color(render_rgb, photo_rgb):
    """The original's colour at each brightness: for L* bands across the photo's range, the mean a*/b* shift that
    brings the render's colour to the photo's."""
    pl, rl = to_lab(photo_rgb), to_lab(render_rgb)
    centres = np.percentile(pl[:, 0], [3, 10, 25, 50, 75, 90, 97])
    edges = np.concatenate([[-np.inf], (centres[1:] + centres[:-1]) / 2, [np.inf]])
    da, db, keep = [], [], []
    for i, c in enumerate(centres):
        pm = (pl[:, 0] >= edges[i]) & (pl[:, 0] < edges[i + 1])
        rm = (rl[:, 0] >= edges[i]) & (rl[:, 0] < edges[i + 1])
        if pm.sum() >= 30 and rm.sum() >= 30:
            da.append(float(pl[pm, 1].mean() - rl[rm, 1].mean()))
            db.append(float(pl[pm, 2].mean() - rl[rm, 2].mean()))
            keep.append(float(c))
    if not keep:
        return None
    return {"L": keep, "da": da, "db": db}


def apply_color(rgba, color):
    lab = to_lab(rgba[..., :3])
    lab[..., 1] += np.interp(lab[..., 0], color["L"], color["da"])
    lab[..., 2] += np.interp(lab[..., 0], color["L"], color["db"])
    out = rgba.copy()
    out[..., :3] = from_lab(lab)
    return out


def photo_target(path, lift=1.0):
    med, _ = offsets(photo_centre(path))
    return med * lift


# --- Matching a piece to its reference sphere (universal: every look comes from the reference, never from another
# material). Desert Sand (2026-11-30) failed on brightness-only checks: its rail came out with ripples turned 90
# degrees, deeper and without the scan's crisp grain, all invisible to median and percentile numbers.
SIG = np.exp(np.linspace(np.log(0.4), np.log(24), 60))


def sphere_patch(path, size=160):
    """The flat-facing centre of a reference sphere as an image (RGB floats), found like photo_centre."""
    im = np.asarray(Image.open(path).convert("RGB"), np.float64) / 255.0
    h, w, _ = im.shape
    bg = np.median(im[5:25, w // 2 - 40:w // 2 + 40].reshape(-1, 3), axis=0)
    mask = np.abs(im - bg).sum(-1) > 18 / 255.0
    mask[:60, :160] = False
    ys, xs = np.nonzero(mask)
    cy, cx = int((ys.min() + ys.max()) / 2), int((xs.min() + xs.max()) / 2)
    half = min(size // 2, cy, cx, h - cy, w - cx)
    return im[cy - half:cy + half, cx - half:cx + half]


def detrended(img):
    """Log-luma with a quadratic surface removed: a sphere's own light falloff across the patch would otherwise
    dominate the feature size and the relief (it made the sand photo read 4x coarser than it is)."""
    g = np.log(np.maximum(luma(img), 1e-4))
    h, w = g.shape
    y, x = np.mgrid[0:h, 0:w] / max(h, w)
    basis = np.stack([np.ones_like(x), x, y, x * x, y * y, x * y], -1).reshape(-1, 6)
    coef, *_ = np.linalg.lstsq(basis, g.reshape(-1), rcond=None)
    return g - (basis @ coef).reshape(h, w)


def _curve(img):
    g = detrended(img)
    g = g - g.mean()
    h, w = g.shape
    g = g * np.outer(np.hanning(h), np.hanning(w))
    power = np.abs(np.fft.fft2(g)) ** 2
    fy, fx = np.meshgrid(np.fft.fftfreq(h), np.fft.fftfreq(w), indexing="ij")
    f2 = fx ** 2 + fy ** 2
    power[0, 0] = 0.0
    total = power.sum()
    return np.array([(power * np.exp(-4 * np.pi ** 2 * s ** 2 * f2)).sum() / total for s in SIG])


def size_ratio(photo, patch):
    """(k, error): the patch's features are k times the photo's (Nordic Moss's feature_scale.py method)."""
    vp, vs = _curve(photo), _curve(patch)
    best = None
    for k in np.exp(np.linspace(np.log(0.25), np.log(8), 300)):
        shifted = np.interp(np.log(SIG * k), np.log(SIG), vs, left=np.nan, right=np.nan)
        ok = ~np.isnan(shifted) & (vp > 0.02)
        if ok.sum() < 12:
            continue
        err = np.mean((np.log(shifted[ok]) - np.log(vp[ok])) ** 2)
        if best is None or err < best[1]:
            best = (float(k), float(err))
    return best


def wavelength(img):
    """The dominant pattern spacing in px: the peak of the detrended power spectrum, ignoring wavelengths longer
    than a quarter of the patch. Robust for patterned textures (ripples, cracks, strata); a check only."""
    g = detrended(img)
    g = g - g.mean()
    h, w = g.shape
    g = g * np.outer(np.hanning(h), np.hanning(w))
    power = np.abs(np.fft.fft2(g)) ** 2
    fy, fx = np.meshgrid(np.fft.fftfreq(h), np.fft.fftfreq(w), indexing="ij")
    f = np.hypot(fx, fy)
    power[f < 4.0 / h] = 0.0
    bins = np.linspace(0, 0.5, 60)
    index = np.digitize(f, bins)
    radial = np.array([power[index == i].sum() for i in range(1, len(bins))])
    k = int(np.argmax(radial))
    return float(2.0 / (bins[k] + bins[k + 1]))


def direction(img):
    """(degrees, coherence): the dominant crest direction, 0 = horizontal, +ve rising to the right (y up)."""
    g = detrended(img)
    gy, gx = np.gradient(g)
    jxx, jyy, jxy = (gx * gx).sum(), (gy * gy).sum(), (gx * gy).sum()
    grad = 0.5 * np.degrees(np.arctan2(2 * jxy, jxx - jyy))
    crest = (-(grad + 90.0) + 90.0) % 180.0 - 90.0
    lam = np.sqrt((jxx - jyy) ** 2 + 4 * jxy ** 2)
    return float(crest), float(lam / max(jxx + jyy, 1e-12))


def relief(img):
    """Detrended log-luma spread in stops: 2/10/90/98th percentiles from the median."""
    g = detrended(img) / np.log(2)
    med = np.median(g)
    return [float(np.percentile(g, p) - med) for p in (2, 10, 90, 98)]


def spec_items(job, prefix, kind):
    """(keys, rails, base) item names a render run was asked for (its spec): stale files from earlier runs in the
    same folder are never read (they fooled the first Desert Sand pilot twice)."""
    spec = json.load(open(work(job, "specs", f"{prefix}-{kind}.json"), encoding="utf-8"))
    return ([i["name"] for i in spec.get("keys", [])], [i["name"] for i in spec.get("rails", [])],
            ["main-base"] if "base" in spec else [])


def piece_patch(job, prefix, kind, item=None, size=160):
    """A clean square from the middle of a rendered piece's top face (lossless, dehazed). `item` picks one key or
    rail of the run (default: the run's first item, from its spec); keys give their rest frame's face."""
    keys, rails, base = spec_items(job, prefix, kind)
    item = item or (keys + rails + base)[0]
    if item in keys:
        root = work(job, "render", f"{prefix}-{kind}", "keys")
        shot = json.load(open(os.path.join(root, item, "shot.json")))
        rgba, face = dehaze(load(os.path.join(root, item, "frame_00.png"))), shot["faces"][0]
        size = min(size, int(face["bottom"] - face["top"]) - 12)
    else:
        folder = work(job, "render", f"{prefix}-{kind}", "base" if item in base else "rails")
        info = json.load(open(os.path.join(folder, f"{item}.json")))
        rgba, face = dehaze(load(os.path.join(folder, f"{item}.png"))), info["face"]
    cx, cy = (face["left"] + face["right"]) / 2, (face["top"] + face["bottom"]) / 2
    x0, y0 = int(cx - size / 2), int(cy - size / 2)
    return rgba[y0:y0 + size, x0:x0 + size, :3]


def scan_direction(folder):
    """(degrees, coherence) of the scan's own crests, read from its height map (Displacement / Height / Bump, else
    the normal map's strength), which no studio light can hide or exaggerate. Measured on a 1024 px measuring copy;
    the render always uses the full-resolution maps. Image top = UV v 1, so this is the texture's UV direction."""
    names = sorted(os.listdir(folder))
    pick = None
    for word in ("displacement", "height", "disp", "bump"):
        pick = next((n for n in names if re.search(rf"(?:^|[_\-. ]){word}(?:[_\-. ]\d+k)?$", os.path.splitext(n)[0], re.I)
                     and n.lower().endswith((".jpg", ".jpeg", ".png", ".tif", ".tiff", ".exr"))), None)
        if pick:
            break
    if pick is None:
        return 0.0, 0.0
    im = Image.open(os.path.join(folder, pick)).convert("L").resize((1024, 1024), Image.BOX)
    g = np.asarray(im, np.float64) / 255.0
    gy, gx = np.gradient(g)
    jxx, jyy, jxy = (gx * gx).sum(), (gy * gy).sum(), (gx * gy).sum()
    grad = 0.5 * np.degrees(np.arctan2(2 * jxy, jxx - jyy))
    crest = (-(grad + 90.0) + 90.0) % 180.0 - 90.0
    lam = np.sqrt((jxx - jyy) ** 2 + 4 * jxy ** 2)
    return float(crest), float(lam / max(jxx + jyy, 1e-12))


def find_basecolor(folder):
    for name in sorted(os.listdir(folder)):
        stem = os.path.splitext(name)[0].lower()
        if name.lower().endswith((".jpg", ".jpeg", ".png", ".tif", ".tiff")) and \
                re.search(r"(?:^|[_\-. ])(?:basecolor|base_color|albedo|diffuse|diff|color|col)(?:[_\-. ]\d+k)?$", stem):
            return os.path.join(folder, name)
    raise SystemExit(f"no base colour map in {folder}")


def scan_target(folder, lift=1.0):
    """No reference photo: the scan's own photographed brightness (median of its base colour map, read at full
    resolution, every 8th texel for speed) times `lift`."""
    im = np.asarray(Image.open(find_basecolor(folder)).convert("RGB"))[::8, ::8].reshape(-1, 3) / 255.0
    return float(np.median(luma(to_lin(im)))) * lift
