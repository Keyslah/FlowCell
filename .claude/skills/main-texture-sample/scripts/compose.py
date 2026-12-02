"""main-texture-sample: composes the Main page sample from the sample renders, like the Green Marble and Nordic Moss
samples: the page base, the Buttons rail and twelve Buttons at 2x, each placed by its rendered top face exactly as
FlowCell places the skins, then the labels as live text (FlowCell's thin lit label: Segoe UI Variable Display 300,
optical size 36, glow from 4 px, plus-lighter; pure white unless job.json "labels.color" says otherwise).

Tone: a piece with a reference photo gets compose_sample.py's grade (its shade depth and bright tips fitted to the
photo's sphere centre, caps 2.5 low / 1.6 high, median on the photo's x lift). A piece without one keeps its render
contrast and gets its fit_pilot target median. The exact grade parameters go to sample/grade.json: the theme
step applies them unchanged to every theme picture, so the theme looks like the approved sample.

Size sets: `--set A` composes size set A into <work>/sample/A/ (every piece at that size). `--pick keys=C,rail=A,
ground=B` composes the user's choice from the existing renders into <work>/sample/ (no new render) and writes
sample/pick.json: that is the approved sample the theme step builds from.
Each writes sample-nolabels.png, sample.html, grade.json, tone-report.json into its folder; shoot.ps1 then
screenshots sample.html to sample.png in headless Edge.
Usage: python compose.py <work>/job.json --set A | --pick keys=A,rail=A,ground=A"""
import json
import os
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (apply, dehaze, face_pixels, fit, fit_color, layout, load, load_job, luma, measure_falloff,  # noqa: E402
                    photo_target, set_render, set_texture, sizes, sphere_patch, to_lab, to_lin, work)

job = load_job(sys.argv[1])
L_FULL = layout()
L = L_FULL["sample"]
S = 2
args = sys.argv[2:]
if len(args) == 2 and args[0] == "--set" and args[1] in sizes(job):
    choice = {kind: args[1] for kind in ("keys", "rail", "ground")}
    out_dir = work(job, "sample", args[1])
elif len(args) == 2 and args[0] == "--pick":
    choice = dict(part.split("=", 1) for part in args[1].split(","))
    if sorted(choice) != ["ground", "keys", "rail"] or any(v not in sizes(job) for v in choice.values()):
        raise SystemExit(f"--pick needs keys=, rail= and ground= with size labels from {list(sizes(job))}")
    out_dir = work(job, "sample")
else:
    raise SystemExit(f"usage: compose.py <job> --set <label> | --pick keys=<label>,rail=<label>,ground=<label>; "
                     f"labels {sizes(job)}")
renders = {kind: set_render(job, kind, label) for kind, label in choice.items()}
os.makedirs(out_dir, exist_ok=True)
page = tuple(job.get("page_rgb", [14, 15, 13]))
PAGE = layout()["page"]
RAILS_BOX = [min(v[0] for v in PAGE["rails"].values()), min(v[1] for v in PAGE["rails"].values()),
             max(v[0] + v[2] for v in PAGE["rails"].values()), max(v[1] + v[3] for v in PAGE["rails"].values())]
RECTS = {"rail": PAGE["rails"][L["rail"]]}       # the sample's rail is the Buttons rail: its real place on the page
# The sample's Buttons, each at its place in the sample (CSS px), and the area they span together. In FlowCell a key
# picture is shared by Buttons all over the page, so a gradient across the Buttons is a runtime effect there (see
# SKILL.md, Options); in the sample each Button is graded by its own place.
KEY_RECTS = {name: [x, y, float(int(name[1:4])), 37.294964] for name, _, x, y in L["buttons"]}
BUTTONS_BOX = [min(r[0] for r in KEY_RECTS.values()), min(r[1] for r in KEY_RECTS.values()),
               max(r[0] + r[2] for r in KEY_RECTS.values()), max(r[1] + r[3] for r in KEY_RECTS.values())]
canvas = Image.new("RGBA", (L["canvas"][0] * S, L["canvas"][1] * S), page + (255,))


def grade_params(kind, parts, rects=None):
    """Tone first (median, shade depth and tips like the original), then the piece's light falloff when it has one
    ("falloff": true = as strong as on the original, or a number of stops; "falloff_direction" = [dx, dy] toward the
    lit side, default the page light at the upper left), then the original's colour at each brightness
    ("color_match", on unless false). `rects` places each part (rail or Button) inside the falloff's span."""
    piece = job["pieces"][kind]
    photo = work(job, piece["photo"]) if piece.get("photo") else None
    target = photo_target(photo, float(piece.get("lift", 1.0))) if photo else piece.get("target_linear")
    lit = None
    if photo and piece.get("reference_side", "lit" if kind == "keys" else None) == "lit":
        # The original's true colour is on its lit side: its shadowed side is the ball's shading, and copying that
        # made the Desert Sand buttons "some burnt red" instead of the sphere's "beautiful coral orange". Tone and colour
        # targets then come from the lit half only, and the colour is one shift for the whole piece.
        sphere = sphere_patch(photo, size=240).reshape(-1, 3)
        lab = to_lab(sphere)
        lit = sphere[lab[:, 0] >= np.median(lab[:, 0])]
        target = float(np.median(luma(to_lin(lit)))) * float(piece.get("lift", 1.0))
    params = fit(parts, photo, target)
    if photo and piece.get("falloff"):
        stops = measure_falloff(photo) if piece["falloff"] is True else float(piece["falloff"])
        params["falloff"] = {"stops": round(stops, 3)}
        if piece.get("falloff_direction"):
            params["falloff"]["direction"] = [float(v) for v in piece["falloff_direction"]]
        if piece.get("falloff_span"):
            params["falloff"]["span"] = [float(v) for v in piece["falloff_span"]]
        if kind == "rail":
            params["falloff"]["box"] = RAILS_BOX          # one gradient across all four rails
        elif kind == "keys":
            params["falloff"]["box"] = BUTTONS_BOX        # one gradient across all the Buttons
    if photo and piece.get("color_match", True):
        rects = rects or [RECTS.get(kind)] * len(parts)
        toned = np.concatenate([face_pixels(apply(r, params, f, rect), f, i) for (r, f, i), rect in zip(parts, rects)])
        if lit is not None:
            have, want = np.median(to_lab(toned), axis=0), np.median(to_lab(lit), axis=0)
            params["color"] = {"L": [50.0], "da": [float(want[1] - have[1])], "db": [float(want[2] - have[2])]}
        else:
            params["color"] = fit_color(toned, sphere_patch(photo, size=240).reshape(-1, 3))
    return params


def place(rgba, face, at):
    img = Image.fromarray(np.clip(np.round(rgba * 255), 0, 255).astype(np.uint8), "RGBA")
    x, y = int(round(at[0] * S - face["left"])), int(round(at[1] * S - face["top"]))
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    layer.paste(img, (x, y))
    canvas.alpha_composite(layer)


render = work(job, "render")
params = {}


def lossless(png):
    """The renderer's lossless picture, dehazed like its WebP copy. Never grade the WebP copies: the grade deepens
    shade up to 2.5x and turns WebP's blocks into visible blotches on smooth materials (Desert Sand, 2026-11-30)."""
    return dehaze(load(png))


base_dir = os.path.join(render, f"{renders['ground']}-ground", "base")
base_info = json.load(open(os.path.join(base_dir, "main-base.json")))
base = lossless(os.path.join(base_dir, "main-base.png"))
params["ground"] = grade_params("ground", [(base, base_info["face"], 48)])
graded_base = apply(base, params["ground"], base_info["face"])
place(graded_base, base_info["face"], L["base_at"])
# The page's colour token for the theme file (Nordic Moss: #131108): the graded page face's median colour.
page_hex = "#" + "".join(f"{int(round(v * 255)):02X}" for v in np.median(face_pixels(graded_base, base_info["face"], 48), axis=0))

rail_dir = os.path.join(render, f"{renders['rail']}-rail", "rails")
rail_info = json.load(open(os.path.join(rail_dir, f"{L['rail']}.json")))
rail = lossless(os.path.join(rail_dir, f"{L['rail']}.png"))
params["rail"] = grade_params("rail", [(rail, rail_info["face"], 40)])
graded_rail = apply(rail, params["rail"], rail_info["face"], RECTS["rail"])
place(graded_rail, rail_info["face"], L["rail_at"])
# The sample frame shows only the top of the Buttons rail: keep the whole graded rail too, so a light falloff or
# colour sweep across it can be judged in full (on the page colour, at 1x).
full = Image.new("RGBA", (graded_rail.shape[1], graded_rail.shape[0]), page + (255,))
full.alpha_composite(Image.fromarray(np.clip(np.round(graded_rail * 255), 0, 255).astype(np.uint8), "RGBA"))
full.convert("RGB").resize((graded_rail.shape[1] // 2, graded_rail.shape[0] // 2), Image.LANCZOS).save(os.path.join(out_dir, "rail-full.png"))

keys, labels = [], []
for name, text, x, y in L["buttons"]:
    folder = os.path.join(render, f"{renders['keys']}-keys", "keys", name)
    shot = json.load(open(os.path.join(folder, "shot.json")))
    keys.append((lossless(os.path.join(folder, "frame_00.png")), shot, text, x, y))   # the rest frame
params["keys"] = grade_params("keys", [(rgba, shot["faces"][0], 6) for rgba, shot, _, _, _ in keys],
                              [KEY_RECTS[shot["name"]] for _, shot, _, _, _ in keys])
for rgba, shot, text, x, y in keys:
    place(apply(rgba, params["keys"], shot["faces"][0], KEY_RECTS[shot["name"]]), shot["faces"][0], (x, y))
    labels.append((text, x, y, shot["w"], shot["h"]))

canvas.convert("RGB").save(os.path.join(out_dir, "sample-nolabels.png"))
tiles = {"keys": keys[0][1].get("tile_px"), "rail": rail_info.get("tile_px"), "ground": base_info.get("tile_px")}
report = {kind: dict(p, size=choice[kind], css_px_per_scan=tiles[kind], texture=set_texture(job, kind, choice[kind]))
          for kind, p in params.items()}
report["ground"]["page_color"] = page_hex
json.dump(params, open(os.path.join(out_dir, "grade.json"), "w"), indent=1)
json.dump(report, open(os.path.join(out_dir, "tone-report.json"), "w"), indent=1)
if args[0] == "--pick":
    json.dump({kind: {"size": label, "texture": set_texture(job, kind, label), "render": renders[kind]}
               for kind, label in choice.items()}, open(os.path.join(out_dir, "pick.json"), "w"), indent=1)
for kind, info in report.items():
    print(kind, {k: v for k, v in info.items() if k not in ("pivot", "target")}, flush=True)

# The page view: the page base and all four rails at their real places, so one light falloff across the rails (or
# anything else that spans the page) can be judged whole. Needs the other rails rendered: make_specs.py <job> page.
page_rails = work(job, "render", f"page-{choice['rail']}-rail", "rails")
page_labels = []
if os.path.isdir(page_rails):
    K = 2
    fw, fh = PAGE["frame"]
    ox, oy = PAGE["offset"]
    view = Image.new("RGBA", (fw * K, fh * K), page + (255,))

    def put(rgba, face, rect):
        sx = rect[2] * K / (face["right"] - face["left"])
        sy = rect[3] * K / (face["bottom"] - face["top"])
        img = Image.fromarray(np.clip(np.round(rgba * 255), 0, 255).astype(np.uint8), "RGBA")
        img = img.resize((max(1, round(img.width * sx)), max(1, round(img.height * sy))), Image.LANCZOS)
        layer = Image.new("RGBA", view.size, (0, 0, 0, 0))
        layer.paste(img, (round((rect[0] + ox) * K - face["left"] * sx), round((rect[1] + oy) * K - face["top"] * sy)))
        view.alpha_composite(layer)

    bx, by = L_FULL["base"]["face_at"]
    put(graded_base, base_info["face"], [bx - ox, by - oy, base_info["w"], base_info["h"]])
    for rail_id, rect in PAGE["rails"].items():
        if rail_id == L["rail"]:
            put(graded_rail, rail_info["face"], rect)
            continue
        info = json.load(open(os.path.join(page_rails, f"{rail_id}.json")))
        put(apply(lossless(os.path.join(page_rails, f"{rail_id}.png")), params["rail"], info["face"], rect), info["face"], rect)
    # The sample's Buttons on the page, placed relative to the Buttons rail exactly as in the sample (the top row
    # stands on the page above it), each with the grade it has in the sample.
    rx, ry = PAGE["rails"][L["rail"]][0], PAGE["rails"][L["rail"]][1]
    for rgba, shot, text, x, y in keys:
        px, py = rx + (x - L["rail_at"][0]), ry + (y - L["rail_at"][1])
        put(apply(rgba, params["keys"], shot["faces"][0], KEY_RECTS[shot["name"]]), shot["faces"][0],
            [px, py, shot["w"], shot["h"]])
        page_labels.append((text, px + ox, py + oy, shot["w"], shot["h"]))
    view.convert("RGB").save(os.path.join(out_dir, "page-nolabels.png"))
    print("page view", os.path.join(out_dir, "page-nolabels.png"), "(shoot.ps1 -Name page for the labels)", flush=True)

# Labels: the two approved looks. "lit" = Nordic Moss's thin label lit from inside the cut (dark keys; pure white
# unless labels.color says otherwise). "cut" = the saved Chipped Concrete label, dark text engraved into a light key
# (white light would vanish on it). "auto" picks by the graded key median.
labels_cfg = job.get("labels", {})
style = labels_cfg.get("style", "auto")
if style == "auto":
    style = "cut" if report["keys"]["graded_median_srgb"] >= 110 else "lit"
light = labels_cfg.get("color", "255,255,255")
LABEL_CSS = {
    "lit": f"""font-family: 'Segoe UI Variable Display', 'Segoe UI', sans-serif; font-size: 15px; font-weight: 300;
  font-variation-settings: 'opsz' 36; color: rgb({light});
  text-shadow: 0 0 4px rgba({light},0.4), 0 0 10px rgba({light},0.3), 0 0 18px rgba({light},0.18);
  mix-blend-mode: plus-lighter;""",
    "cut": """font-family: 'Segoe UI', sans-serif; font-size: 15px; font-weight: 700; line-height: 1.2;
  box-sizing: border-box; padding: 0 7px; color: rgba(46,38,31,0.86); text-shadow: 0 -1px 0 rgba(24,17,10,0.3);""",
}
report["labels"] = style
json.dump(report, open(os.path.join(out_dir, "tone-report.json"), "w"), indent=1)
spans = "\n".join(
    f'<span class="label" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px">{text}</span>' for text, x, y, w, h in labels)
html = f"""<!doctype html>
<html><head><meta charset="utf-8"><style>
html, body {{ margin: 0; padding: 0; background: #000; }}
.page {{ position: relative; width: {L['canvas'][0]}px; height: {L['canvas'][1]}px; overflow: hidden; isolation: isolate;
  background: url('sample-nolabels.png') 0 0 / {L['canvas'][0]}px {L['canvas'][1]}px no-repeat; }}
.label {{ position: absolute; display: flex; align-items: center; justify-content: center; white-space: nowrap;
  {LABEL_CSS[style]} }}
</style></head><body><div class="page">
{spans}
</div></body></html>
"""
open(os.path.join(out_dir, "sample.html"), "w", encoding="utf-8").write(html)
print("labels", style, "| wrote", os.path.join(out_dir, "sample.html"), flush=True)
if page_labels:
    fw, fh = PAGE["frame"]
    spans = "\n".join(f'<span class="label" style="left:{x:.2f}px;top:{y:.2f}px;width:{w}px;height:{h}px">{text}</span>'
                      for text, x, y, w, h in page_labels)
    page_html = (html.replace(f"width: {L['canvas'][0]}px; height: {L['canvas'][1]}px", f"width: {fw}px; height: {fh}px")
                 .replace(f"url('sample-nolabels.png') 0 0 / {L['canvas'][0]}px {L['canvas'][1]}px",
                          f"url('page-nolabels.png') 0 0 / {fw}px {fh}px"))
    page_html = page_html[:page_html.index('<div class="page">') + len('<div class="page">')] + "\n" + spans + "\n</div></body></html>\n"
    open(os.path.join(out_dir, "page.html"), "w", encoding="utf-8").write(page_html)
    print("page labels | wrote", os.path.join(out_dir, "page.html"), flush=True)
