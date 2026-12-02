"""main-texture-sample, theme step: turns the theme renders into FlowCell's pictures, graded exactly like the
approved sample (sample/grade.json from compose.py, applied unchanged so every key, rail and the page share the
sample's tone). Nordic Moss's package_theme.py, made general.

Writes:
  <work>/package/keys/<name>/{strip.webp, shot.json, motion.json}   all 133 keys, 12 frames each (theme-keys1/2)
  <work>/finished-assets/<slug>-rail-{program,panel,buttons,info}.webp
      (buttons = the approved sample's Buttons rail render itself, the others = theme-rails)
  <work>/finished-assets/<slug>-base.webp   the approved sample's page base, cut to the 1276 x 762 window frame at 2x
Every rail must land on the shared rail frames (layout.json rail_frames) and the base on 2552 x 1524, or nothing is
written for it. Usage: python package_theme.py <work>/job.json [keys|slabs|all]"""
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HAZE, apply, dehaze, layout, load, load_job, save_webp, slug, work  # noqa: E402

job = load_job(sys.argv[1])
what = sys.argv[2] if len(sys.argv) > 2 else "all"
L = layout()
name_slug = job.get("slug") or slug(job["name"])
params = json.load(open(work(job, "sample", "grade.json")))
# The user's pick (compose.py --pick): which size set the approved Buttons rail and page base came from.
pick_path = work(job, "sample", "pick.json")
pick = json.load(open(pick_path)) if os.path.exists(pick_path) else {k: {"render": "sample"} for k in ("rail", "ground")}
RENDER, PACKAGE, FINISHED = work(job, "render"), work(job, "package"), work(job, "finished-assets")
os.makedirs(PACKAGE, exist_ok=True)
os.makedirs(FINISHED, exist_ok=True)

if what in ("keys", "all"):
    out_keys = os.path.join(PACKAGE, "keys")
    os.makedirs(out_keys, exist_ok=True)
    count = 0
    for batch in ("theme-keys1", "theme-keys2"):
        root = os.path.join(RENDER, batch, "keys")
        for name in sorted(os.listdir(root)):
            src = os.path.join(root, name)
            shot = json.load(open(os.path.join(src, "shot.json")))
            if shot["frames"] != 12 or not os.path.exists(os.path.join(src, "motion.json")):
                raise SystemExit(f"{name}: not a finished 12-frame key")
            strip = dehaze(np.concatenate([load(os.path.join(src, f"frame_{i:02d}.png")) for i in range(12)], axis=1))
            if count == 0:
                # The renderer's own strip (same frames, same dehaze) must match this one up to WebP loss.
                blender = load(os.path.join(src, "strip.webp"))
                solid = (strip[..., 3] > 0.99) & (blender[..., 3] > 0.99)
                signed = (strip[..., :3] - blender[..., :3])[solid] * 255
                probe = os.path.join(PACKAGE, "probe.webp")
                save_webp(strip, probe, 84)
                own = np.abs(strip[..., :3] - load(probe)[..., :3])[solid].mean() * 255
                os.remove(probe)
                diff, bias = np.abs(signed).mean(), np.abs(signed.mean(0)).max()
                alpha = np.abs(strip[..., 3] - blender[..., 3]).max() * 255
                print(f"CHECK {name}: vs the renderer's strip {diff:.2f}/255 (own WebP loss {own:.2f}), bias {bias:.2f}, "
                      f"max alpha {alpha:.1f}/255", flush=True)
                if diff > own + 0.5 or bias > 0.5 or alpha > 2.0:
                    raise SystemExit("The packaged strip does not match the renderer's strip")
            dst = os.path.join(out_keys, name)
            os.makedirs(dst, exist_ok=True)
            # Keys take tone and colour; a falloff (rails and page only) needs one face, and a strip has twelve.
            save_webp(apply(strip, params["keys"]), os.path.join(dst, "strip.webp"), 84)
            for meta in ("shot.json", "motion.json"):
                shutil.copyfile(os.path.join(src, meta), os.path.join(dst, meta))
            count += 1
    if count != len(L["keys"]):
        raise SystemExit(f"Packaged {count} keys, the Main page needs {len(L['keys'])}")
    print("KEYS packaged", count, flush=True)


def crop_base(raw, coverage, out_webp):
    """crop_base.py (Plastered Wall 03): cut to the window frame at 2x, dehaze, slab coverage vs floor shadow,
    a 2 px fade at the frame's right and bottom edges, straight alpha."""
    K, (FW, FH), FADE = 2, (L["base_frame"]["size"][0] // 2, L["base_frame"]["size"][1] // 2), 2.0
    raw = raw[:FH * K, :FW * K].astype(np.float32)
    cov = coverage[:FH * K, :FW * K, 3].astype(np.float32)
    alpha = np.clip((raw[:, :, 3] - HAZE) / (1 - HAZE), 0, 1)
    shadow = np.clip((alpha - cov) / np.maximum(1 - cov, 1e-4), 0, 1)

    def smooth(e0, e1, x):
        t = np.clip((x - e0) / (e1 - e0), 0, 1)
        return t * t * (3 - 2 * t)

    fade = (smooth(0, FADE, (FH * K - 0.5 - np.arange(FH * K)) / K)[:, None]
            * smooth(0, FADE, (FW * K - 0.5 - np.arange(FW * K)) / K)[None, :])
    new_alpha = cov + (1 - cov) * shadow * fade
    rgb = np.where(new_alpha[:, :, None] > 1e-4,
                   np.clip(raw[:, :, :3] * alpha[:, :, None] / np.maximum(new_alpha, 1e-4)[:, :, None], 0, 1), 0)
    Image.fromarray((np.dstack([rgb, new_alpha]) * 255 + 0.5).astype(np.uint8), "RGBA").save(out_webp, "WEBP", quality=88, method=6)


if what in ("slabs", "all"):
    frames = L["rail_frames"]
    for rail in ("program-rail", "panel-rail", "buttons-rail", "info-rail"):
        folder = os.path.join(RENDER, f"{pick['rail']['render']}-rail" if rail == "buttons-rail" else "theme-rails", "rails")
        info = json.load(open(os.path.join(folder, f"{rail}.json")))
        want = frames[rail]
        face = [info["face"][k] for k in ("left", "top", "right", "bottom")]
        if [info["image"]["w"], info["image"]["h"]] != want["size"] or any(abs(a - b) > 0.002 for a, b in zip(face, want["face"])):
            raise SystemExit(f"{rail}: picture {info['image']} face {face} is not the shared rail frame {want}")
        path = os.path.join(FINISHED, f"{name_slug}-rail-{rail.split('-')[0]}.webp")
        # A light falloff spans all four rails at once: each rail gets its slice by its place on the Main page.
        rect = L["page"]["rails"][rail]
        save_webp(apply(dehaze(load(os.path.join(folder, f"{rail}.png"))), params["rail"], info["face"], rect), path, 88)
        print("RAIL", rail, Image.open(path).size, "->", path, flush=True)
    base_dir = os.path.join(RENDER, f"{pick['ground']['render']}-ground", "base")
    raw = load(os.path.join(base_dir, "main-base.png"))
    base_info = json.load(open(os.path.join(base_dir, "main-base.json")))
    graded = apply(raw, params["ground"], base_info["face"])
    graded[..., 3] = raw[..., 3]            # crop_base does the dehaze, coverage and edge fade itself
    graded = np.round(np.clip(graded, 0, 1) * 255) / 255   # 8-bit, as the graded picture always was before the cut
    target = os.path.join(FINISHED, f"{name_slug}-base.webp")
    crop_base(graded, load(os.path.join(base_dir, "main-base-coverage.png")), target)
    with Image.open(target) as im:
        if list(im.size) != L["base_frame"]["size"]:
            raise SystemExit(f"Unexpected base size {im.size}")
        print("BASE", im.size, "->", target, flush=True)
