"""main-texture-sample renderer: Main page keys, rails and the page base in one material, rendered from real
geometry in Key Studio's scene. Copied unchanged (apart from this note) from the Nordic Moss theme's render_nordic.py
(2026-11-30), which carries every approved treatment: Chipped Concrete key shapes and 12-frame travel, long gradual
edge wear (rounded_wear), the rails' long tapered breaks, the remeshed key well, per-key texture cuts ("uv_seed"),
white studio light (every light (1,1,1), neutral sky) and the moss shading controls.

Spec fields (make_specs.py writes them): exposure, finish, material {id,name,author}, key / rail looks (texture,
samples, scale, ...), keys [...], rails [...], base {...}, persistent, plus the look: specular, ao, ao_power, cavity,
normal, sky, fill, softbox, key_light, key_tilt, view, look, saturation, filter_width.

main-texture-sample additions (2026-11-30, both optional, off unless the spec asks): "supersample" renders every
still at that many times the pixels with as many fewer samples and shrinks it back with Lanczos 3, and an item's
"uv_angle" turns its texture to a fixed angle.

Runs in a background Blender (-b --factory-startup), opens Keys.blend read-only and saves no .blend; the user's open
Blender is never touched. Textures are used exactly as the material file points to them: full resolution.
Args after --: addon_root keys_file material_blend spec_json out_dir (out_dir must be absolute)
"""
import importlib
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
addon_root, keys_file, material_blend, spec_path, out_dir = args[:5]
spec = json.load(open(spec_path, encoding="utf-8"))
sys.path.insert(0, addon_root)
ks = importlib.import_module("key_studio")
ks.register()
bpy.ops.wm.open_mainfile(filepath=keys_file)
scene = bpy.data.scenes[ks.SCENE_NAME]
bpy.context.window.scene = scene
settings = scene.key_studio
# Green Marble (2026-11-29): a spec may set Key Studio's Finish (0 matte, 0.5 as authored, 1 glossy).
if "finish" in spec:
    settings.finish = float(spec["finish"])
U, SKEW = ks.U, ks.SKEW_Y
for obj in list(scene.objects):
    if obj.type in {"MESH", "CURVE", "SURFACE", "FONT", "META"}:
        obj.hide_render = True
record = spec.get("material") or {"id": "517265d2-1d5c-4722-8d24-18938d685cd4", "name": "Chipped Concrete", "author": "Poly Haven"}
material = ks.append_material(material_blend, record)
print("MATERIAL", material.name, "| finish", settings.finish, "| organic", settings.organic,
      "| texture", settings.texture_size, "| one pour", settings.one_pour, "| travel", settings.travel, flush=True)

# Nordic Moss: white light. Every studio light pure white, the sky neutral grey at the warm sky's luminance.
for obj in scene.objects:
    if obj.type == "LIGHT":
        obj.data.color = (1.0, 1.0, 1.0)
        obj.data.use_temperature = False
for key, name in (("key_light", "Studio Key Light"), ("fill", "Studio Fill Light"), ("softbox", "Studio Softbox")):
    light = scene.objects.get(name)
    if light is not None and key in spec:
        light.data.energy *= float(spec[key])
# Nordic Moss: "key_tilt" = the key light's angle from straight down, in degrees (Keys.blend: 62.4 = a low side light).
if "key_tilt" in spec and scene.objects.get("Studio Key Light") is not None:
    scene.objects["Studio Key Light"].rotation_euler.x = math.radians(float(spec["key_tilt"]))
sky_nodes = scene.world.node_tree.nodes
sky_color = sky_nodes["Background"].inputs["Color"]
grey = 0.2126 * sky_color.default_value[0] + 0.7152 * sky_color.default_value[1] + 0.0722 * sky_color.default_value[2]
sky_color.default_value = (grey, grey, grey, 1.0)
if "sky" in spec:
    for socket in ("To Min", "To Max"):
        sky_nodes["Map Range"].inputs[socket].default_value *= float(spec["sky"])
ao_mixes = [node for node in material.node_tree.nodes if node.name.startswith("AO Mix")]


def apply_material_look(values):
    """The scan's AO, cavity, normal strength and specular. main-texture-sample: an item may carry its own "look"
    (applied just before it renders), so one run can compare several looks on the same piece."""
    for node in ao_mixes:
        next(s for s in node.inputs if s.identifier == "Factor_Float").default_value = float(values.get("ao", 1.0))
    for node in material.node_tree.nodes:
        if node.name.startswith("AO Gamma"):
            node.inputs["Gamma"].default_value = float(values.get("ao_power", 1.0))
        elif node.name.startswith("Cavity Mix"):
            next(s for s in node.inputs if s.identifier == "Factor_Float").default_value = float(values.get("cavity", 0.0))
        elif node.name.startswith("Moss Normal"):
            node.inputs["Strength"].default_value = float(values.get("normal", 1.0))
        elif node.bl_idname == "ShaderNodeBsdfPrincipled" and "specular" in values:
            node.inputs["Specular IOR Level"].default_value = float(values["specular"])


apply_material_look(spec)
# main-texture-sample: "detile": false draws the scan whole (no second, shifted copy blended in), so its grain is
# never averaged with another copy's. Pieces that show less than one scan (Buttons at the sphere's size) need no
# de-tiling.
if spec.get("detile") is False:
    for node in material.node_tree.nodes:
        feeds = node.inputs["Value"].links if node.bl_idname == "ShaderNodeMapRange" else []
        if feeds and feeds[0].from_node.name.startswith("Detile Mask"):
            node.inputs["To Min"].default_value = 0.0
            node.inputs["To Max"].default_value = 0.0
    print("DETILE off", flush=True)
print("MOSS ao_power", spec.get("ao_power", 1.0), "| cavity", spec.get("cavity", 0.0), "| normal", spec.get("normal", 1.0),
      "| specular", spec.get("specular", "authored"), flush=True)
if "view" in spec:
    scene.view_settings.view_transform = spec["view"]
if "look" in spec:
    scene.view_settings.look = spec["look"]
print("LIGHT", [(o.name, tuple(round(c, 3) for c in o.data.color), round(o.data.energy, 3)) for o in scene.objects if o.type == "LIGHT"],
      "| sky", round(grey, 4), [round(sky_nodes["Map Range"].inputs[s].default_value, 4) for s in ("To Min", "To Max")],
      "| ao", [round(next(s for s in n.inputs if s.identifier == "Factor_Float").default_value, 2) for n in ao_mixes],
      "| view", scene.view_settings.view_transform, "/", scene.view_settings.look, flush=True)

prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "HIP"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == "HIP"
scene.render.engine = "CYCLES"
scene.cycles.device = "GPU"
scene.cycles.use_adaptive_sampling = False
# main-texture-sample: "denoise": false keeps every grain of the 8K scan (the denoiser smooths sub-pixel grain;
# with supersampling and 1024 samples per pixel the noise left is invisible).
DENOISE = bool(spec.get("denoise", True))
scene.cycles.use_denoising = DENOISE
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
scene.cycles.seed = 7
# Nordic Moss: a spec may narrow Cycles' pixel filter (default Blackman-Harris 1.5 px), which softens tiny moss grain.
if "filter_width" in spec:
    scene.cycles.filter_width = float(spec["filter_width"])
scene.render.film_transparent = True
scene.view_settings.exposure = spec["exposure"]
scene.render.resolution_percentage = 100
scene.render.use_persistent_data = bool(spec.get("persistent", False))   # Green Marble: keep textures between frames
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"
camera = scene.camera
HAZE = 0.035          # denoiser noise left on the empty floor; anything fainter is nothing


def link(obj):
    scene.collection.objects.link(obj)
    return obj


def catcher(well_source=None, solver="MANIFOLD", well_mesh=None):
    """The floor that catches shadows. A key gets a key-shaped well in it so it can sink, like the snapshot shot.
    Concrete Moss: `well_mesh` (the key's clean unworn shape) and `solver` pick how the well is cut."""
    half, thick = 30.0, 4.0 * U
    corners = [(-half, -half, -thick), (half, -half, -thick), (half, half, -thick), (-half, half, -thick),
               (-half, -half, 0.0), (half, -half, 0.0), (half, half, 0.0), (-half, half, 0.0)]
    mesh = bpy.data.meshes.new("KS Floor")
    mesh.from_pydata(corners, [], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    mesh.update()
    mesh.materials.append(bpy.data.materials["Studio Base"])
    floor = link(bpy.data.objects.new("KS Floor", mesh))
    floor.is_shadow_catcher = True
    well = None
    if well_source is not None:
        well = link(bpy.data.objects.new("KS Well", well_mesh or well_source.data))
        well.location, well.rotation_euler = well_source.location, well_source.rotation_euler
        well.hide_render = True
        hole = floor.modifiers.new("well", "BOOLEAN")
        hole.operation, hole.object, hole.solver = "DIFFERENCE", well, solver
    return floor, well


def set_tone(value):
    """Key Studio tones each object at random by its name (up to 40% either way); here the tone is chosen."""
    for node in material.node_tree.nodes:
        if node.bl_idname == "ShaderNodeHueSaturation" and node.name.startswith("KS Tone"):
            # Green Marble: a spec may set "saturation" (the coal rails go neutral under the warm studio light).
            for socket, default in (("Hue", 0.5), ("Saturation", float(spec.get("saturation", 1.0))), ("Value", value)):
                for link in list(socket_links(node.inputs[socket])):
                    material.node_tree.links.remove(link)
                node.inputs[socket].default_value = default


def socket_links(socket):
    return [link for link in material.node_tree.links if link.to_socket == socket]


def dress(obj, index, rng, texture, item=None):
    obj["ks_index"] = 900 + index
    obj["ks_x"], obj["ks_y"] = 0.0, 0.0
    obj["ks_uv_u"], obj["ks_uv_v"] = (float(v) for v in rng.uniform(0, 1, 2))
    obj["ks_uv_turn"], obj["ks_uv_flip"] = int(rng.integers(0, 4)), int(rng.integers(0, 2))
    obj["ks_uv_lean"] = float(rng.uniform(-0.3, 0.3))
    # main-texture-sample: "uv_angle" (degrees) turns the texture to a fixed angle, unmirrored, so a directional
    # texture (sand ripples) runs the way its reference does; its cut (offset) stays the item's own.
    if item is not None and item.get("uv_angle") is not None:
        obj["ks_uv_turn"], obj["ks_uv_flip"] = 0, 0
        obj["ks_uv_lean"] = math.radians(float(item["uv_angle"])) / max(float(settings.organic), 1e-6)
    settings.selected_size = texture
    ks.put_material(scene, material, targets=[obj.name])
    return round(ks.texture_tile(settings, obj), 1)


def key_breaks(shape):
    return []                      # Concrete Moss: no round bites on keys (see moss_weather)
    rng = np.random.default_rng(shape["seed"])
    breaks = []
    for _ in range(shape["breaks"]):
        along = float(rng.uniform(0.0, 0.45))
        breaks.append((rng.choice((-1, 1)) * shape["w"] / 2 * (1 - along), rng.choice((-1, 1)) * shape["h"] / 2,
                       shape["height"], float(rng.uniform(3.0, 7.0))))
    return breaks


ks.corner_breaks = key_breaks


# Concrete Moss wear (this render only; the Key Studio add-on file is untouched): no round bites and no small
# thresholded chips. Edges wear back in long, gradual stretches instead: a slow noise along the edge (about
# `MOSS_WEAR_SPAN` px per rise and fall) sets how far each stretch is worn, with no threshold, so the wear swells
# and fades along the edge and never ends in a hook. Key Studio's own warp and its fine nicks stay as they were.
MOSS_WEAR_SPAN = 46.0
MOSS_WEAR_DEPTH = {"key": 2.2, "slab": 3.2}
_moss_wear_kind = ["key"]


def moss_weather(mesh, world_px, breaks, organic):
    points, normals = ks.read_mesh(mesh)
    points_px = points / U
    world = points_px + np.array(world_px, np.float32)
    upward = np.clip(normals[:, 2], 0, 1)
    height = organic * ((0.16 + 0.5 * (1 - upward)) * ks.fbm(world / 24.0, 2) + 0.05 * ks.fbm(world / 6.0, 2))
    worn = ks.smooth(0.04, 0.3, ks.vertex_convexity(mesh, points_px, normals))
    nick = worn * ks.smooth(0.0, 0.32, ks.fbm(world / 1.9) + 0.24 * ks.fbm(world / 0.6, 2))
    gradual = ks.smooth(-0.45, 0.55, ks.fbm(world / MOSS_WEAR_SPAN + 41.0, 2))
    wear = worn * gradual * MOSS_WEAR_DEPTH[_moss_wear_kind[0]]
    points_px += normals * (height - organic * nick * 0.16 - wear)[:, None]
    mesh.vertices.foreach_set("co", (points_px * U).ravel())
    mesh.update()


# Rounded wear (Chipped Concrete, 2026-11-21). moss_weather pushes every edge vertex in along its own normal by up
# to MOSS_WEAR_DEPTH px, but the edge it pushes is only about 1 px round, so the worn band folds over into steps that
# read as lines along the walls (the user: "I don't like those lines on the edges of the button"). Here the same
# long, gradual wear is a rounding instead: each stretch of the top edge is rounded over with a radius that swells and
# fades along the edge (the slab's own edge radius plus MOSS_WEAR_DEPTH x the same slow noise), every vertex in that
# corner zone projected onto the arc, so the surface can't fold. The noise is offset per shape seed (its own
# generator), so same-size keys wear in different places. Key Studio's warp and fine nicks then go on top as before.
_wear_shape = [None]


def box_distance(points_xy, w, h, radii):
    """Signed distance (px, negative inside) to the rounded rectangle Key Studio builds the shape from, and the outward
    direction of its nearest edge. Radii in rounded_ring's order: bottom right, top right, top left, bottom left."""
    x, y = points_xy[:, 0], points_xy[:, 1]
    br, tr, tl, bl = radii
    r = np.where(x > 0, np.where(y > 0, tr, br), np.where(y > 0, tl, bl)).astype(np.float32)
    qx, qy = np.abs(x) - w / 2 + r, np.abs(y) - h / 2 + r
    outside = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2)
    distance = np.minimum(np.maximum(qx, qy), 0) + outside - r
    corner = (qx > 0) & (qy > 0)
    nx = np.where(corner, np.maximum(qx, 0) / np.maximum(outside, 1e-6), (qx >= qy).astype(np.float32))
    ny = np.where(corner, np.maximum(qy, 0) / np.maximum(outside, 1e-6), (qy > qx).astype(np.float32))
    sx, sy = np.where(x < 0, -1.0, 1.0), np.where(y < 0, -1.0, 1.0)
    return distance, np.stack([nx * sx, ny * sy], 1).astype(np.float32)


def rounded_wear(mesh, world_px, breaks, organic):
    shape = _wear_shape[0]
    points, _ = ks.read_mesh(mesh)
    points_px = points / U
    top = float(shape["height"])
    distance, outward = box_distance(points_px[:, :2], float(shape["w"]), float(shape["h"]), shape["radii"])
    inset, depth = -distance, top - points_px[:, 2]
    shift = np.random.default_rng([int(shape["seed"]), 2611]).uniform(-60.0, 60.0, 3).astype(np.float32)
    world = points_px + np.array(world_px, np.float32)
    gradual = ks.smooth(-0.45, 0.55, ks.fbm(world / MOSS_WEAR_SPAN + 41.0 + shift, 2))
    radius = float(shape["edge"]) + MOSS_WEAR_DEPTH[_moss_wear_kind[0]] * gradual
    # In the edge's corner zone (within `radius` of both the wall and the top), anything outside the arc of that
    # radius goes onto it, along the line from the arc's centre: a monotonic projection, so nothing crosses over.
    across, down = inset - radius, depth - radius
    reach = np.sqrt(across * across + down * down)
    onto = np.where((inset < radius) & (depth < radius) & (reach > radius), radius / np.maximum(reach, 1e-6), 1.0)
    new_inset, new_depth = radius + across * onto, radius + down * onto
    points_px[:, :2] -= outward * (new_inset - inset)[:, None]
    points_px[:, 2] = top - new_depth
    mesh.vertices.foreach_set("co", (points_px * U).ravel())
    mesh.update()
    # Key Studio's own warp and fine nicks, on the rounded shape (moss_weather's, minus the push).
    points, normals = ks.read_mesh(mesh)
    points_px = points / U
    world = points_px + np.array(world_px, np.float32)
    upward = np.clip(normals[:, 2], 0, 1)
    height = organic * ((0.16 + 0.5 * (1 - upward)) * ks.fbm(world / 24.0, 2) + 0.05 * ks.fbm(world / 6.0, 2))
    worn = ks.smooth(0.04, 0.3, ks.vertex_convexity(mesh, points_px, normals))
    nick = worn * ks.smooth(0.0, 0.32, ks.fbm(world / 1.9) + 0.24 * ks.fbm(world / 0.6, 2))
    points_px += normals * (height - organic * nick * 0.16)[:, None]
    mesh.vertices.foreach_set("co", (points_px * U).ravel())
    mesh.update()


ks.weather_mesh = moss_weather if spec.get("wear") == "moss" else rounded_wear
print("WEAR", ks.weather_mesh.__name__, flush=True)


def build_key(index, item, look):
    _moss_wear_kind[0] = "key"
    rng = np.random.default_rng(item["seed"])
    shape = {
        "x": 0.0, "y": 0.0, "w": float(item["w"]), "h": float(item["h"]),
        "height": look["height"] * (1 + float(rng.uniform(-0.1, 0.1))),
        "radii": tuple(float(r) for r in rng.uniform(1.0, 5.0, 4)),
        "edge": float(rng.uniform(0.7, 1.4)),
        "tilt": (float(rng.normal(0, 0.005)), float(rng.normal(0, 0.005)), float(rng.normal(0, 0.003))),
        "breaks": int(rng.integers(1, 3)),
        "seed": int(rng.integers(0, 1 << 30)),
        "organic": 1.0,
    }
    _wear_shape[0] = shape
    mesh = ks.key_mesh(scene, item["name"], shape)
    obj = link(bpy.data.objects.new(item["name"], mesh))
    obj.rotation_euler = shape["tilt"]
    obj["ks_w"], obj["ks_h"], obj["ks_top"] = shape["w"], shape["h"], shape["height"]
    # Green Marble variants: the same key shape (its own seed) with the material cut from another place, turned
    # and mirrored by "uv_seed", so keys of one width each show their own part of the marble.
    uv_rng = np.random.default_rng(item["uv_seed"]) if "uv_seed" in item else rng
    tile = dress(obj, index, uv_rng, look["texture"], item)
    return obj, shape, tile


def chunk_cutter(center, radius, seed, squash, turn):
    """A rough, lumpy rock: what a broken-off piece of concrete leaves behind when it is cut away."""
    rng = np.random.default_rng(seed)
    solid = bmesh.new()
    bmesh.ops.create_icosphere(solid, subdivisions=3, radius=1.0)
    points = np.array([v.co[:] for v in solid.verts], np.float32)
    lumps = ks.fbm(points * 1.5 + rng.uniform(-40, 40, 3).astype(np.float32), 3)
    facets = ks.fbm(points * 4.5 + rng.uniform(-40, 40, 3).astype(np.float32), 2)
    scale = radius * (1.0 + 0.2 * lumps + 0.07 * facets)
    points = points * scale[:, None] * np.array(squash, np.float32)
    c, s = math.cos(turn), math.sin(turn)
    points[:, :2] = points[:, :2] @ np.array([[c, -s], [s, c]], np.float32).T
    points += np.array(center, np.float32)
    for vert, point in zip(solid.verts, points):
        vert.co = (point * U).tolist()
    mesh = bpy.data.meshes.new("KS Chunk")
    solid.to_mesh(mesh)
    solid.free()
    cutter = link(bpy.data.objects.new("KS Chunk", mesh))
    cutter.hide_render = True
    return cutter


def broken_pieces(anchor, inward, along_axis, depth, along, full, top, seed, drop=None):
    """What one break takes away: one to three irregular faceted pieces (random-point hulls, roughened with
    noise), anchored on the slab's edge at `anchor` and reaching about `depth` px into it, each its own
    length, reach and place along the edge, so no two breaks share an outline. Full breaks go through the
    slab, the others are shallow spalls off the top; every break is wider at the top, like a real one."""
    rng = np.random.default_rng(seed)
    anchor, inward, along_axis = (np.array(v, np.float32) for v in (anchor, inward, along_axis))
    pieces = []
    for lobe in range(int(rng.integers(1, 4))):
        reach = depth * float(rng.uniform(0.85, 1.15) if lobe == 0 else rng.uniform(0.45, 0.85))
        span = along * float(rng.uniform(0.7, 1.0) if lobe == 0 else rng.uniform(0.3, 0.6))
        shift = 0.0 if lobe == 0 else along * float(rng.uniform(-0.8, 0.8))
        # "drop" (page base only) sets how far a spall goes down from the top; rails keep 4-10 px.
        low = -6.0 if full else (top - drop * float(rng.uniform(0.8, 1.2)) if drop else top - float(rng.uniform(4.0, 10.0)))
        count = int(rng.integers(10, 17))
        z = rng.uniform(low, top + 8.0, count)
        flare = 0.45 + 0.55 * np.clip((z - low) / max(top - low, 1e-3), 0.0, 1.0)
        u = shift + span * rng.uniform(-1.0, 1.0, count)
        v = reach * flare * rng.uniform(-0.6, 1.0, count)
        # Make sure the piece really reaches in at the top, at a point of its own along the edge.
        deep = int(rng.integers(3, 6))
        u = np.append(u, shift + span * rng.uniform(-0.75, 0.75, deep))
        v = np.append(v, reach * rng.uniform(0.7, 1.0, deep))
        z = np.append(z, top + rng.uniform(-2.0, 3.0, deep))
        points = np.zeros((len(u), 3), np.float32)
        points[:, :2] = anchor + u[:, None] * along_axis + v[:, None] * inward
        points[:, 2] = z
        size = min(reach, span)
        solid = bmesh.new()
        for point in points:
            solid.verts.new((point * U).tolist())
        bmesh.ops.convex_hull(solid, input=solid.verts)
        mesh = bpy.data.meshes.new("KS Piece")
        solid.to_mesh(mesh)
        solid.free()
        rough = remesh(mesh, 0.9)
        bpy.data.meshes.remove(mesh)
        co, normals = ks.read_mesh(rough)
        co_px = co / U
        grain = rng.uniform(-60, 60, 3).astype(np.float32)
        bumps = (0.9 * ks.fbm(co_px / 6.0 + grain, 3) + 0.35 * ks.fbm(co_px / 1.8 + grain, 2)) * float(size * 0.2)
        co_px += normals * bumps[:, None]
        rough.vertices.foreach_set("co", (co_px * U).ravel())
        rough.update()
        cutter = link(bpy.data.objects.new("KS Piece", rough))
        cutter.hide_render = True
        pieces.append(cutter)
    return pieces


def long_break(anchor, inward, along_axis, depth, along, top, seed, shape=None):
    """One long worn break (page base only): a cut that runs `along` px either way along the edge and reaches about
    `depth` px in, tapering to nothing at both ends with its depth wandering on the way, wider at the top like a real
    break. Built as one closed prism of cross-sections, then remeshed and roughened like the other pieces."""
    rng = np.random.default_rng(seed)
    anchor, inward, along_axis = (np.array(v, np.float32) for v in (anchor, inward, along_axis))
    count = max(16, int(2 * along / 2.5))
    u = np.linspace(-along, along, count)
    t = (u + along) / (2 * along)
    if shape is None:
        phase = rng.uniform(0.0, 2 * math.pi, 3)
        wander = (1.0 + 0.16 * np.sin(2 * math.pi * 1.6 * t + phase[0]) + 0.09 * np.sin(2 * math.pi * 4.2 * t + phase[1])
                  + 0.05 * np.sin(2 * math.pi * 9.3 * t + phase[2]))

        def taper_of(tt):
            # Peters out: the depth eases in from nothing over the first 30% and back out over the last 30%.
            return ks.smooth(0.0, 0.3, tt) * ks.smooth(0.0, 0.3, 1.0 - tt)
    else:
        # A break of its own: "peak" moves the deepest point along it, "ramps" sets how long each end takes to
        # fade out, "wiggle" scales how much the depth wanders (own frequencies per break) and "dips" are shallower
        # spots [where, width, how much]. Both ends still ease out to nothing.
        gamma = math.log(0.5) / math.log(shape.get("peak", 0.5))
        ramp_in, ramp_out = shape.get("ramps", (0.3, 0.3))
        freqs = rng.uniform((1.0, 3.0, 7.0), (2.2, 5.5, 12.0))
        amps = rng.uniform((0.1, 0.05, 0.02), (0.22, 0.12, 0.05)) * shape.get("wiggle", 1.0)
        phase = rng.uniform(0.0, 2 * math.pi, 3)
        wander = 1.0 + sum(a * np.sin(2 * math.pi * f * t + p) for a, f, p in zip(amps, freqs, phase))
        for where, width, amount in shape.get("dips", []):
            wander = wander * (1.0 - amount * np.exp(-((t - where) / width) ** 2))

        def taper_of(tt):
            warped = np.clip(tt, 0.0, 1.0) ** gamma
            return ks.smooth(0.0, ramp_in, warped) * ks.smooth(0.0, ramp_out, 1.0 - warped)
    reach = np.maximum(depth * taper_of(t) * wander, 0.05)
    low, high, outside = -6.0, top + 8.0, -8.0
    section = [(outside, low, None), (0.45, low, 1), (0.72, (low + top) / 2, 1), (1.0, top, 1), (1.05, high, 1), (outside, high, None)]
    verts = []
    for i in range(count):
        for v, z, scaled in section:
            reach_v = v * reach[i] if scaled else v
            x, y = anchor + u[i] * along_axis + reach_v * inward
            verts.append((float(x) * U, float(y) * U, float(z) * U))
    k = len(section)
    faces = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j)
             for i in range(count - 1) for j in range(k)]
    faces.append(tuple(reversed(range(k))))
    faces.append(tuple((count - 1) * k + j for j in range(k)))
    mesh = bpy.data.meshes.new("KS Long Break")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    rough = remesh(mesh, 0.9)
    bpy.data.meshes.remove(mesh)
    co, normals = ks.read_mesh(rough)
    co_px = co / U
    grain = rng.uniform(-60, 60, 3).astype(np.float32)
    # Roughness fades with the depth toward both ends, so the tips smooth out instead of hooking.
    along_px = (co_px[:, :2] - anchor) @ along_axis
    t_v = np.clip((along_px + along) / (2 * along), 0.0, 1.0)
    fade = taper_of(t_v)
    bumps = (0.9 * ks.fbm(co_px / 6.0 + grain, 3) + 0.35 * ks.fbm(co_px / 1.8 + grain, 2)) * float(depth * 0.18) * fade
    co_px += normals * bumps[:, None]
    rough.vertices.foreach_set("co", (co_px * U).ravel())
    rough.update()
    cutter = link(bpy.data.objects.new("KS Long Break", rough))
    cutter.hide_render = True
    return [cutter]


def remesh(mesh, voxel):
    holder = link(bpy.data.objects.new("KS Remesh", mesh))
    mod = holder.modifiers.new("remesh", "REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = voxel * U
    mod.adaptivity = 0
    mod.use_smooth_shade = True
    depsgraph = scene.view_layers[0].depsgraph
    depsgraph.update()
    result = bpy.data.meshes.new_from_object(holder.evaluated_get(depsgraph))
    bpy.data.objects.remove(holder)
    return result


def wear_breaks(mesh, chunks, look):
    """Ages every break: the rims and fracture faces round over and soften, the rest of the slab only a little,
    so nothing reads as a fresh crack. Laplacian smoothing weighted by nearness to each chunk."""
    points = ks.read_mesh(mesh)[0] / U
    near = np.zeros(len(points), np.float32)
    for center, radius, semi, turn in chunks:
        offset = (points - np.array(center, np.float32)) / (np.array(semi, np.float32) * radius)
        distance = np.sqrt((offset ** 2).sum(1))
        near = np.maximum(near, 1.0 - ks.smooth(1.0, 1.6, distance))
    # "wear_near" (page base only) scales how hard the breaks themselves round over; rails use the full 1.0.
    weight = look["wear_base"] + (1.0 - look["wear_base"]) * near * look.get("wear_near", 1.0)
    pairs = np.empty(len(mesh.edges) * 2, np.int32)
    mesh.edges.foreach_get("vertices", pairs)
    a, b = pairs[0::2], pairs[1::2]
    count = len(points)
    degree = np.maximum(np.bincount(a, minlength=count) + np.bincount(b, minlength=count), 1).astype(np.float32)
    for _ in range(look["wear_passes"]):
        total = np.zeros_like(points)
        for axis in range(3):
            total[:, axis] = np.bincount(a, points[b, axis], count) + np.bincount(b, points[a, axis], count)
        points += 0.5 * weight[:, None] * (total / degree[:, None] - points)
    mesh.vertices.foreach_set("co", (points * U).ravel())
    mesh.update()


def break_allowed(item, x, y):
    """The page base sits a few px outside the rails and header Buttons, so its random edge bites stay out of the
    strips where one would reach under them ("break_keepout", page px), except where "break_allow" opens a strip
    again. Rails carry neither key, so every break they draw is kept and their random sequence is unchanged."""
    if "break_keepout" not in item:
        return True
    left, top = item["face_at"]
    page_x, page_y = x + left + item["w"] / 2, top + item["h"] / 2 - y

    def inside(rect):
        return rect[0] <= page_x <= rect[2] and rect[1] <= page_y <= rect[3]

    return not any(map(inside, item["break_keepout"])) or any(map(inside, item.get("break_allow", [])))


def build_rail(index, item, look):
    _moss_wear_kind[0] = "slab"
    rng = np.random.default_rng(item["seed"])
    w, h, top = float(item["w"]), float(item["h"]), float(look["height"])
    shape = {"x": 0.0, "y": 0.0, "w": w, "h": h, "height": top,
             "radii": tuple(float(r) for r in rng.uniform(1.0, 3.5, 4)), "edge": float(rng.uniform(1.2, 1.8)),
             "tilt": (0.0, 0.0, 0.0), "breaks": 0, "seed": int(rng.integers(0, 1 << 30)), "organic": 1.0}
    if "radii" in item:       # a slab may ask for its own corners (the page base has one worn round); rails never do
        shape["radii"] = tuple(float(r) for r in item["radii"])
    keep = ks.VOXEL
    ks.VOXEL = look["voxel"]
    try:
        mesh = ks.cube_mesh(scene, item["name"], shape)
    finally:
        ks.VOXEL = keep
    # Key Studio's own wear, with more and bigger broken spots spread along every edge.
    breaks = []
    perimeter = 2 * (w + h)
    # "random_breaks" (page base only) sets how many small random edge bites it gets; rails keep their count.
    for _ in range(int(item.get("random_breaks", int(perimeter / 140) + 3))):
        along = float(rng.uniform(0, perimeter))
        if along < w:
            x, y = -w / 2 + along, h / 2
        elif along < w + h:
            x, y = w / 2, h / 2 - (along - w)
        elif along < 2 * w + h:
            x, y = w / 2 - (along - w - h), -h / 2
        else:
            x, y = -w / 2, -h / 2 + (along - 2 * w - h)
        radius = float(rng.uniform(3.0, 8.0))
        if not break_allowed(item, x, y):
            continue
        breaks.append((x, y, top, radius))
    # Big missing chunks, placed per rail where no Button sits: each bites about `depth` px in from its
    # edge (or corner) over about 2 x `along` px, through the whole slab ("full") or as a spall off the
    # top ("half"). The record kept per chunk is only for the wear pass: where it is and how far it reaches.
    chunks, cuts = [], []
    root = math.sqrt(0.5)
    for spec_chunk in item["chunks"]:
        full = spec_chunk.get("z", "full") == "full"
        if spec_chunk["side"] == "corner":
            sx, sy = spec_chunk["sx"], spec_chunk["sy"]
            depth = (spec_chunk["depth_x"] + spec_chunk["depth_y"]) / 2 * 1.15
            along = (spec_chunk["depth_x"] + spec_chunk["depth_y"]) / 2
            anchor, inward, axis = (sx * w / 2, sy * h / 2), (-sx * root, -sy * root), (sx * root, -sy * root)
        elif spec_chunk["side"] in ("top", "bottom"):
            sy = 1 if spec_chunk["side"] == "top" else -1
            depth, along = spec_chunk["depth"], spec_chunk["along"]
            anchor, inward, axis = (spec_chunk["at"], sy * h / 2), (0.0, -sy), (1.0, 0.0)
        else:
            sx = 1 if spec_chunk["side"] == "right" else -1
            depth, along = spec_chunk["depth"], spec_chunk["along"]
            anchor, inward, axis = (sx * w / 2, spec_chunk["at"]), (-sx, 0.0), (0.0, 1.0)
        cuts.append((anchor, inward, axis, depth, along, full, spec_chunk.get("drop"), spec_chunk.get("kind"),
                     spec_chunk.get("shape")))
        chunks.append(((anchor[0], anchor[1], top), 1.0, (along + depth, along + depth, top + 10.0), full))
    for anchor, inward, axis, depth, along, full, drop, kind, chip_shape in cuts:
        piece_seed = int(rng.integers(0, 1 << 30))
        pieces = (long_break(anchor, inward, axis, depth, along, top, piece_seed, chip_shape) if kind == "long"
                  else broken_pieces(anchor, inward, axis, depth, along, full, top, piece_seed, drop))
        for cutter in pieces:
            cut = ks.cut_away(scene, mesh, cutter)
            if look.get("debug"):
                box = np.array(cutter.bound_box) / U
                print("CUT piece", len(cutter.data.vertices), "verts | box px", box.min(0).round(1).tolist(), box.max(0).round(1).tolist(),
                      "| rail verts", len(mesh.vertices), "->", len(cut.vertices), flush=True)
            piece = cutter.data
            bpy.data.objects.remove(cutter)
            bpy.data.meshes.remove(piece)
            bpy.data.meshes.remove(mesh)
            mesh = cut
    # Age it: even tessellation, then the breaks round over and soften, then Key Studio's weathering
    # (warp, nicked and chipped edges, small bites) at the rail's own wear strength on top.
    aged = remesh(mesh, look["voxel"])
    bpy.data.meshes.remove(mesh)
    mesh = aged
    wear_breaks(mesh, chunks, look)
    _wear_shape[0] = shape
    ks.weather_mesh(mesh, (0.0, 0.0, 0.0), breaks, look["wear"])
    while len(mesh.uv_layers) > 1:
        mesh.uv_layers.remove(mesh.uv_layers[-1])
    if mesh.attributes.get("ks_uv_base") is not None:
        mesh.attributes.remove(mesh.attributes["ks_uv_base"])
    ks.bake_uv_base(mesh, top)
    obj = link(bpy.data.objects.new(item["name"], mesh))
    obj["ks_w"], obj["ks_h"], obj["ks_top"] = w, h, top
    tile = dress(obj, index, rng, item.get("texture", look["texture"]), item)
    return obj, shape, tile, len(chunks), len(mesh.polygons)


def aim(distance, face_w, face_h, top_z, margins, scale):
    """Frames the object's top face with fixed margins; the face's real position in the image is measured after."""
    left, top_margin, right, bottom = margins
    res_x = int(round((face_w + left + right) * scale))
    res_y = int(round((face_h + top_margin + bottom) * scale))
    frame_w, frame_h = res_x / scale, res_y / scale
    data = camera.data
    data.type = "PERSP"
    data.sensor_fit = "HORIZONTAL"
    data.sensor_width = 36.0
    data.lens = distance * 36.0 / frame_w
    data.clip_start = 1.0
    data.clip_end = max(100.0, distance * U * 2.0)
    data.shift_x = 0.0
    scene.render.resolution_x, scene.render.resolution_y = res_x, res_y
    camera.location = ((-face_w / 2 - left + frame_w / 2) * U, -SKEW * distance * U, distance * U)
    camera.rotation_euler = (0.0, 0.0, 0.0)
    target = Vector((0.0, face_h / 2 * U, top_z * U))

    def height_at(shift):
        data.shift_y = shift
        bpy.context.view_layer.update()
        return world_to_camera_view(scene, camera, target).y

    low, high = height_at(0.0), height_at(1.0)
    data.shift_y = (1.0 - top_margin / frame_h - low) / (high - low)
    bpy.context.view_layer.update()
    return res_x, res_y


def face_rect(obj, w, h, top_z):
    """Where the (untilted) top face lands in the image, in image px from the top left."""
    res_x, res_y = scene.render.resolution_x, scene.render.resolution_y
    bpy.context.view_layer.update()
    z = obj.location.z + top_z * U
    points = [world_to_camera_view(scene, camera, Vector((x * U, y * U, z)))
              for x, y in ((-w / 2, h / 2), (w / 2, h / 2), (w / 2, -h / 2), (-w / 2, -h / 2))]
    xs = [p.x * res_x for p in points]
    ys = [(1 - p.y) * res_y for p in points]
    return {"left": min(xs), "top": min(ys), "right": max(xs), "bottom": max(ys)}


def load_pixels(path):
    image = bpy.data.images.load(path)
    width, height = image.size
    pixels = np.array(image.pixels[:], np.float32).reshape(height, width, 4)
    bpy.data.images.remove(image)
    return pixels


def save_pixels(pixels, path, file_format, quality):
    height, width = pixels.shape[:2]
    image = bpy.data.images.new(os.path.basename(path), width, height, alpha=True)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(np.ascontiguousarray(pixels).ravel())
    image.filepath_raw = path
    image.file_format = file_format
    image.save(filepath=path, quality=quality)
    bpy.data.images.remove(image)


SS = max(1, int(spec.get("supersample", 1)))


def shrink(pixels, ss, a=3):
    """Integer downsample by `ss` with a separable Lanczos-`a` filter on premultiplied alpha (the filter that made the
    reference spheres). Texture maps are never touched: only the finished picture is shrunk."""
    if ss <= 1:
        return pixels
    p = pixels.astype(np.float32).copy()
    p[..., :3] *= p[..., 3:4]
    d = np.arange(-a * ss + 1, a * ss + 1)
    x = (d + 0.5 - ss / 2) / ss
    w = np.sinc(x) * np.sinc(x / a)
    w = w / w.sum()
    for axis in (0, 1):
        n_out = p.shape[axis] // ss
        pad = [(0, 0)] * p.ndim
        pad[axis] = (a * ss, a * ss)
        q = np.pad(p, pad, mode="edge")
        out = np.zeros_like(np.take(q, np.arange(n_out), axis=axis))
        for weight, off in zip(w, d):
            out += weight * np.take(q, a * ss + off + ss * np.arange(n_out), axis=axis)
        p = out
    alpha = np.clip(p[..., 3:4], 0.0, 1.0)
    rgb = np.where(alpha > 1e-5, np.clip(p[..., :3], 0.0, None) / np.maximum(alpha, 1e-5), 0.0)
    return np.concatenate([np.clip(rgb, 0.0, 1.0), alpha], -1).astype(np.float32)


def render_still(path, samples):
    """One still at SS x the resolution (same framing) and samples / SS^2 per pixel, written back at 1x."""
    scene.render.resolution_percentage = 100 * SS
    scene.cycles.samples = max(16, int(round(samples / (SS * SS))))
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    scene.render.resolution_percentage = 100
    if SS > 1:
        save_pixels(shrink(load_pixels(path), SS), path, "PNG", 100)


def dehaze(pixels):
    pixels[:, :, 3] = np.clip((pixels[:, :, 3] - HAZE) / (1 - HAZE), 0, 1)
    return pixels


def on_grey(pixels):
    alpha = pixels[:, :, 3:4]
    over = pixels[:, :, :3] * alpha + 0.36 * (1 - alpha)
    return np.concatenate([over, np.ones_like(alpha)], axis=2)


def clear(*objects):
    for obj in objects:
        if obj is None:
            continue
        data = obj.data
        bpy.data.objects.remove(obj)
        if data is not None and data.users == 0:
            bpy.data.meshes.remove(data)


key_look = spec.get("key")
for index, item in enumerate(spec.get("keys", [])):
    tick = time.time()
    folder = os.path.join(out_dir, "keys", item["name"])
    os.makedirs(folder, exist_ok=True)
    scene.cycles.samples = key_look["samples"]
    obj, shape, tile = build_key(index, item, key_look)
    plain = ks.cube_mesh(scene, item["name"] + " Well", shape) if key_look.get("well") == "plain" else None
    if key_look.get("well") == "remesh":
        # The well hugs the worn key like the Chipped Concrete wells, cut from a remeshed copy of the key so the
        # boolean always gets a clean closed surface (the worn edges can fold where they meet a tight corner).
        plain = remesh(obj.data.copy(), key_look.get("well_voxel", 0.35))
    floor, well = catcher(obj, key_look.get("well_solver", "MANIFOLD"), plain)
    res = aim(900.0, shape["w"], shape["h"], shape["height"], key_look["margins"], key_look["scale"])
    reach = min(settings.travel, shape["height"] - 1.0)
    faces, paths = [], []
    tone = item.get("tone", key_look["tone"])
    set_tone(tone)
    apply_material_look(dict(spec, **item.get("look", {})))
    # The live Chipped Concrete keys' 12-frame motion (chipped-concrete-motion-20261104/render_keys.py): the 8 eased
    # press frames plus half a full press (hover), flush with the surface, half a pixel under it and a full press one
    # pixel under it. The well stops one pixel under the surface so the opening stays above the face.
    top = shape["height"]
    full_press = top + 1
    depths = sorted([travel * reach for travel in key_look["travels"]] + [full_press / 2, top, top + 0.5, full_press])
    frames = len(depths)
    for frame, depth in enumerate(depths[:1] if item.get("rest_only") else depths):
        if "only_frames" in item and frame not in item["only_frames"]:
            continue
        obj.location.z = -depth * U
        well.location.z = -min(depth, top - 1) * U
        faces.append(face_rect(obj, shape["w"], shape["h"], top))
        path = os.path.join(folder, f"frame_{frame:02d}.png")
        render_still(path, key_look["samples"])
        paths.append(path)
    if item.get("rest_only"):
        frames = 1
    else:
      json.dump({"depths": depths, "faces": faces, "width": shape["w"], "height": shape["h"], "image": {"w": res[0], "h": res[1]},
               "hover": depths.index(full_press / 2), "flush": depths.index(top), "press": depths.index(full_press)},
              open(os.path.join(folder, "motion.json"), "w"), indent=1)
    strip = dehaze(np.concatenate([load_pixels(p) for p in paths], axis=1))
    save_pixels(strip, os.path.join(folder, "strip.webp"), "WEBP", key_look["quality"])
    save_pixels(on_grey(strip), os.path.join(folder, "preview.png"), "PNG", 100)
    json.dump({"name": item["name"], "w": shape["w"], "h": shape["h"], "height": shape["height"], "reach": reach,
               "frames": frames, "rendered": list(range(frames)), "scale": key_look["scale"], "travels": key_look.get("travels"),
               "image": {"w": res[0], "h": res[1]}, "faces": faces, "tile_px": tile, "seed": item["seed"], "tone": tone,
               "samples": key_look["samples"]}, open(os.path.join(folder, "shot.json"), "w"), indent=1)
    print("KEY", item["name"], f"{shape['w']:g}x{shape['h']:g}", "| image", res, "| face", {k: round(v, 1) for k, v in faces[0].items()},
          "| tile", tile, "| in", round(time.time() - tick, 1), "s", flush=True)
    clear(floor, well, obj)

rail_look = spec.get("rail")
for index, item in enumerate(spec.get("rails", [])):
    tick = time.time()
    folder = os.path.join(out_dir, "rails")
    os.makedirs(folder, exist_ok=True)
    scene.cycles.samples = rail_look["samples"]
    obj, shape, tile, chunk_count, faces_count = build_rail(index, item, rail_look)
    floor, _ = catcher(None)
    set_tone(item.get("tone", rail_look["tone"]))
    margins = rail_look["margins"]
    frame_w = shape["w"] + margins[0] + margins[2]
    res = aim(19.0 * frame_w, shape["w"], shape["h"], shape["height"], margins, rail_look["scale"])
    face = face_rect(obj, shape["w"], shape["h"], shape["height"])
    apply_material_look(dict(spec, **item.get("look", {})))
    for value in item.get("sweep", []):
        set_tone(value)
        render_still(os.path.join(folder, f"{item['name']}-sweep_{value:g}.png"), rail_look["samples"])
    set_tone(item.get("tone", rail_look["tone"]))
    path = os.path.join(folder, f"{item['name']}.png")
    render_still(path, rail_look["samples"])
    pixels = dehaze(load_pixels(path))
    save_pixels(pixels, os.path.join(folder, f"{item['name']}.webp"), "WEBP", rail_look["quality"])
    save_pixels(on_grey(pixels), os.path.join(folder, f"{item['name']}-preview.png"), "PNG", 100)
    json.dump({"name": item["name"], "w": shape["w"], "h": shape["h"], "height": shape["height"], "scale": rail_look["scale"],
               "image": {"w": res[0], "h": res[1]}, "face": face, "tile_px": tile, "chunks": chunk_count, "faces": faces_count,
               "seed": item["seed"], "samples": rail_look["samples"]}, open(os.path.join(folder, f"{item['name']}.json"), "w"), indent=1)
    print("RAIL", item["name"], "| image", res, "| face", {k: round(v, 1) for k, v in face.items()}, "| tile", tile,
          "| chunks", chunk_count, "| faces", faces_count, "| in", round(time.time() - tick, 1), "s", flush=True)
    clear(floor, obj)
def interior_mean(pixels, face, factor, inset):
    """Mean sRGB value (0-255) of the fully opaque top face, `inset` px in from its edges; pixels are top row first."""
    l, t = int(face["left"] * factor) + inset, int(face["top"] * factor) + inset
    r, b = int(face["right"] * factor) - inset, int(face["bottom"] * factor) - inset
    part = pixels[t:b, l:r]
    solid = part[:, :, 3] > 0.99
    return float(part[:, :, :3][solid].mean() * 255.0)


base = spec.get("base")
if base:
    # The Main page's own level: one page-sized slab under the rails and header Buttons, built like a rail.
    tick = time.time()
    folder = os.path.join(out_dir, "base")
    os.makedirs(folder, exist_ok=True)
    # Every rail was rendered at the origin, so each got the softbox's light at its own middle. The page base is
    # far wider than the softbox, so the softbox moves `softbox_far` times farther out (and grows and brightens to
    # match): the same light at the middle, spread evenly over the page instead of falling off toward the right.
    soft = scene.objects.get("Studio Softbox")
    far = float(base.get("softbox_far", 1.0))
    if soft is not None and far != 1.0:
        soft.location = soft.location * far
        soft.data.size *= far
        soft.data.size_y *= far
        soft.data.energy *= far * far
        print("SOFTBOX", [round(v, 2) for v in soft.location], round(soft.data.size, 2), round(soft.data.size_y, 2),
              round(soft.data.energy, 1), flush=True)
    obj, shape, tile, chunk_count, faces_count = build_rail(0, base, base)
    floor, _ = catcher(None)
    margins = base["margins"]
    frame_w = shape["w"] + margins[0] + margins[2]
    res = aim(19.0 * frame_w, shape["w"], shape["h"], shape["height"], margins, base["scale"])
    face = face_rect(obj, shape["w"], shape["h"], shape["height"])
    print("BASE built | image", res, "| face", {k: round(v, 1) for k, v in face.items()}, "| tile", tile,
          "| chunks", chunk_count, "| faces", faces_count, "| in", round(time.time() - tick, 1), "s", flush=True)
    # Tone: quarter-size probes, then the value whose top face matches the flat page it replaces
    # (a spec that already knows its tone gives "tone" and skips the probes).
    scene.render.resolution_percentage = 25
    scene.cycles.samples = 48
    probes = []
    for value in ([] if "tone" in base else base["tone_probe"]):
        set_tone(value)
        path = os.path.join(folder, f"probe_{value:g}.png")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        probes.append((value, interior_mean(load_pixels(path)[::-1], face, 0.25, 12)))
    probes.sort()
    target = float(base["tone_target"])
    tone = float(base["tone"]) if "tone" in base else probes[0][0]
    for (v0, m0), (v1, m1) in zip(probes, probes[1:]):
        tone = v0 + (target - m0) * (v1 - v0) / (m1 - m0)
        if target <= m1:
            break
    print("TONE probes", [(v, round(m, 1)) for v, m in probes], "| target", target, "-> tone", round(tone, 4), flush=True)
    scene.render.resolution_percentage = 100
    scene.cycles.samples = base["samples"]
    set_tone(tone)
    final_path = os.path.join(folder, f"{base['name']}.png")
    render_still(final_path, base["samples"])
    # Coverage: the slab alone. The floor turns holdout, so it still hides the slab's skirt but catches nothing.
    floor.is_shadow_catcher = False
    floor.is_holdout = True
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    cover_path = os.path.join(folder, f"{base['name']}-coverage.png")
    render_still(cover_path, 32 * SS * SS)
    scene.cycles.use_denoising = DENOISE
    pixels = dehaze(load_pixels(final_path))[::-1].copy()           # top row first
    cover = np.clip(load_pixels(cover_path)[::-1][:, :, 3], 0.0, 1.0)
    alpha = pixels[:, :, 3]
    shadow = np.clip((alpha - cover) / np.maximum(1.0 - cover, 1e-4), 0.0, 1.0)
    # The window ends where the picture ends: the slab's own shadow on the floor fades out over the last `fade`
    # px of the right and bottom edges instead of being cut there.
    scale = base["scale"]
    height_px, width_px = alpha.shape
    to_right = (width_px - 0.5 - np.arange(width_px)) / scale
    to_bottom = (height_px - 0.5 - np.arange(height_px)) / scale
    fade = ks.smooth(0.0, base["fade"], to_bottom)[:, None] * ks.smooth(0.0, base["fade"], to_right)[None, :]
    new_alpha = cover + (1.0 - cover) * shadow * fade
    premultiplied = pixels[:, :, :3] * alpha[:, :, None]           # the shadow adds no colour, so this stays
    pixels[:, :, :3] = np.where(new_alpha[:, :, None] > 1e-4,
                                np.clip(premultiplied / np.maximum(new_alpha, 1e-4)[:, :, None], 0.0, 1.0), 0.0)
    pixels[:, :, 3] = new_alpha
    final = pixels[::-1].copy()
    save_pixels(final, os.path.join(folder, f"{base['name']}.webp"), "WEBP", base["quality"])
    save_pixels(on_grey(final.copy()), os.path.join(folder, f"{base['name']}-preview.png"), "PNG", 100)
    mean = interior_mean(pixels, face, 1.0, 48)
    json.dump({"name": base["name"], "w": shape["w"], "h": shape["h"], "height": shape["height"], "scale": scale,
               "image": {"w": res[0], "h": res[1]}, "face": face, "tile_px": tile, "chunks": chunk_count,
               "faces": faces_count, "seed": base["seed"], "samples": base["samples"], "tone": tone,
               "probes": probes, "target": target, "face_mean": mean, "radii": base.get("radii"),
               "softbox_far": far, "fade": base["fade"]},
              open(os.path.join(folder, f"{base['name']}.json"), "w"), indent=1)
    print("BASE", base["name"], "| image", res, "| face mean", round(mean, 1), "target", target, "| tone", round(tone, 4),
          "| in", round(time.time() - tick, 1), "s", flush=True)
    clear(floor, obj)
print("DONE", flush=True)
