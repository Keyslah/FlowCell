"""main-texture-sample: writes render specs for render_pieces.py from <work>/job.json into <work>/specs/.

  pilot   one rail-shaped patch per piece (keys too) at final pixel density, texture unturned (uv_angle 0), for fit_pilot.py: exposure,
          feature size and crest direction against the piece's reference sphere
  turn    directional textures only: the patch at six texture angles under the page light, for fit_turn.py
  look    per piece, the same patch in five looks (normal strength x scan AO), for fit_look.py to pick the one whose
          relief matches the sphere
  sample  the sample at every size set (A = sphere size, B = half, C = quarter; job "sizes"): twelve Buttons at rest,
          the Buttons rail and the page base, final quality, one render set per size
  page    the program, panel and info rails at each size, for the full-page view (compose.py writes page.png)
  theme   after the user approves a sample and picks sizes (sample/pick.json): all 133 Main keys with their 12 press frames (two batches) and the
          program, panel and info rails. The Buttons rail and page base are the approved sample's own renders.

Universal by design: nothing here is tuned to one material. Every piece starts from the neutral look (common.LOOK:
the scan as authored, white studio) and the pilot and look fit move texture size, angle and relief to its own
reference. Every still is supersampled (job "supersample", default 2) from the full-resolution maps.
Usage: python make_specs.py <work>/job.json pilot|turn|look|sample|page [labels]|theme"""
import json
import os
import sys

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import LOOK, layout, load_job, set_texture, sizes, work  # noqa: E402

job = load_job(sys.argv[1])
mode = sys.argv[2]
L = layout()
keys_by_name = {k["name"]: k for k in L["keys"]}
rails_by_name = {r["name"]: r for r in L["rails"]}
FIT_SAMPLES = 256            # per final pixel for pilot and look patches
PATCH = "program-rail"       # rail-shaped patch for rail and page pilots (the page's own slab is 15x bigger)
# Relief candidates for fit_look.py: from a gentle as-authored surface to the deep moss look.
LOOKS = [{"normal": 0.5, "ao": 0.0, "ao_power": 1.0}, {"normal": 1.0, "ao": 0.0, "ao_power": 1.0},
         {"normal": 1.0, "ao": 1.0, "ao_power": 1.0}, {"normal": 2.0, "ao": 1.0, "ao_power": 1.0},
         {"normal": 3.0, "ao": 1.0, "ao_power": 2.0}]
TURNS = [-75, -45, -15, 15, 45, 75]   # uv_angle candidates (crests turn by -uv_angle on the surface)
os.makedirs(work(job, "specs"), exist_ok=True)


# Buttons show less than one scan each, so they need no de-tiling, and the denoiser only smooths their grain: by default
# they render every grain of the 8K scan (the user: "I want the full popping 8 fucking K", Desert Sand 2026-11-30).
KEY_RENDER = {"denoise": False, "detile": False}


def piece_look(kind):
    base = dict(LOOK, **KEY_RENDER) if kind == "keys" else dict(LOOK)
    return dict(base, **job.get("look", {}), **job["pieces"][kind].get("look", {}))


def piece_spec(kind, exposure, samples=None):
    piece = job["pieces"][kind]
    material = piece["material"]
    spec = {"exposure": float(exposure), "material": {"id": material["id"], "name": material["name"],
                                                       "author": material.get("author", "")},
            "material_blend": material["blend"], "persistent": True,
            "supersample": int(job.get("supersample", 2)),
            "key": dict(L["key_look"], texture=float(job["pieces"]["keys"]["texture"]),
                        samples=int(samples or job["pieces"]["keys"]["samples"])),
            "rail": dict(L["rail_look"], texture=float(job["pieces"]["rail"]["texture"]),
                         samples=int(samples or job["pieces"]["rail"]["samples"])),
            "keys": [], "rails": []}
    spec.update(piece_look(kind))
    return spec


def write(name, spec):
    path = work(job, "specs", f"{name}.json")
    json.dump(spec, open(path, "w", encoding="utf-8"), indent=1)
    print("wrote", name, "| material", spec["material"]["name"], "| exposure", round(spec["exposure"], 3),
          "| keys", len(spec["keys"]), "| rails", [r["name"] for r in spec["rails"]], "| base", "base" in spec,
          "| supersample", spec["supersample"])


def angled(item, kind, angle="piece"):
    value = job["pieces"][kind].get("uv_angle") if angle == "piece" else angle
    if value is not None:
        item["uv_angle"] = float(value)
    return item


def key(key_name, rest_only, angle="piece", **extra):
    item = angled(dict(keys_by_name[key_name], tone=1.0), "keys", angle)
    if rest_only:
        item["rest_only"] = True
    item.update(extra)
    return item


def rail(rail_name, kind, angle="piece", **extra):
    item = angled(dict(rails_by_name[rail_name], tone=1.0, texture=float(job["pieces"][kind]["texture"])), kind, angle)
    item.update(extra)
    return item


def base(samples, scale=2):
    ground = job["pieces"]["ground"]
    return angled(dict(L["base"], tone=1.0, texture=float(ground["texture"]), samples=int(samples), scale=scale), "ground")


def exposure(kind):
    value = job["pieces"][kind].get("exposure")
    if value is None:
        raise SystemExit(f"pieces.{kind}.exposure is not set: run the pilot and fit_pilot.py first")
    return value


def patch_spec(kind, e, items):
    """Pilot and look renders are rail-shaped patches for every piece (keys too: a 37 px key face is too small to
    measure size or direction), in that piece's material, texture and angle."""
    spec = piece_spec(kind, e, samples=FIT_SAMPLES)
    spec["rails"] = items
    return spec


if mode == "pilot":
    for kind in ("keys", "rail", "ground"):
        e = job["pieces"][kind].get("pilot_exposure", 2.0)
        write(f"pilot-{kind}", patch_spec(kind, e, [rail(PATCH, kind, angle=0.0)]))

elif mode == "turn":
    # Directional textures only (fit_pilot set a uv_angle): the patch at six angles under the page's own light,
    # for fit_turn.py to keep the angle whose lit render runs like the sphere and keeps its relief.
    for kind in ("keys", "rail", "ground"):
        if job["pieces"][kind].get("uv_angle") is None:
            continue
        items = [rail(PATCH, kind, angle=float(a), name=f"turn{int(a):+d}", look=LOOKS[3]) for a in TURNS]
        write(f"turn-{kind}", patch_spec(kind, exposure(kind), items))

elif mode == "page":
    # The other three rails at each size (or the sizes named after "page"), for the page view in compose.py: one
    # light falloff across all the rails can only be judged with every rail on the page.
    for label in (sys.argv[3:] or list(sizes(job))):
        if job["pieces"]["rail"].get("texture_locked") and label != list(sizes(job))[0]:
            continue
        job["pieces"]["rail"]["texture"] = set_texture(job, "rail", label)
        spec = piece_spec("rail", exposure("rail"))
        spec["rails"] = [rail(name, "rail") for name in ("program-rail", "panel-rail", "info-rail")]
        write(f"page-{label}-rail", spec)

elif mode == "look":
    for kind in ("keys", "rail", "ground"):
        items = []
        for i, look in enumerate(LOOKS):
            name = f"look-{i}"
            items.append(rail(PATCH, kind, name=name, look=look))
        write(f"look-{kind}", patch_spec(kind, exposure(kind), items))

elif mode == "sample":
    # One render set per size (sample-A-keys, sample-A-rail, sample-A-ground, sample-B-...): the user picks per piece.
    # The angle and look fitted at the sphere's size apply to every size; a locked piece renders once (first set).
    labels = list(sizes(job))
    names = []
    for label in labels:
        for kind in ("keys", "rail", "ground"):
            if job["pieces"][kind].get("texture_locked") and label != labels[0]:
                continue
            job["pieces"][kind]["texture"] = set_texture(job, kind, label)
        for kind, build in (("keys", lambda: [key(n, True) for n, *_ in L["sample"]["buttons"]]),
                            ("rail", lambda: [rail(L["sample"]["rail"], "rail")]), ("ground", None)):
            if job["pieces"][kind].get("texture_locked") and label != labels[0]:
                continue
            spec = piece_spec(kind, exposure(kind))
            if kind == "keys":
                spec["keys"] = build()
            elif kind == "rail":
                spec["rails"] = build()
            else:
                spec["base"] = base(job["pieces"]["ground"]["samples"])
            write(f"sample-{label}-{kind}", spec)
            names.append(f"sample-{label}-{kind}")
    print("SPECS", " ".join(names))

elif mode == "theme":
    pick_path = work(job, "sample", "pick.json")
    if not os.path.exists(work(job, "sample", "grade.json")) or not os.path.exists(pick_path):
        raise SystemExit("No approved sample here: compose the user's pick first (compose.py <job> --pick ...)")
    pick = json.load(open(pick_path, encoding="utf-8"))
    for kind in ("keys", "rail", "ground"):
        job["pieces"][kind]["texture"] = float(pick[kind]["texture"])
    names = [k["name"] for k in L["keys"]]
    half = (len(names) + 1) // 2
    for batch, chunk in (("theme-keys1", names[:half]), ("theme-keys2", names[half:])):
        spec = piece_spec("keys", exposure("keys"))
        spec["keys"] = [key(name, False) for name in chunk]
        write(batch, spec)
    spec = piece_spec("rail", exposure("rail"))
    spec["rails"] = [rail(name, "rail") for name in ("program-rail", "panel-rail", "info-rail")]
    write("theme-rails", spec)

else:
    raise SystemExit("mode must be pilot, turn, look, sample, page or theme")
