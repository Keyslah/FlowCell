"""main-texture-sample: one Blender material per texture set, saved alone in a .blend for render_pieces.py.

Built like the Nordic Moss / Green Marble materials: every map is sampled twice (the second sample shifted and 13%
larger, never turned, so the normal map's light stays right) and the two are blended by a soft UV noise mask, so the
tiny texture never shows a stamped repeat. The scan's AO map (when the set has one) multiplies the base colour
("AO Gamma" / "AO Mix"), the cavity map can too ("Cavity Mix", off until a spec turns it on), and the normal map goes
through "Moss Normal". render_pieces.py finds those nodes by name and sets them from the spec.

FULL RESOLUTION ONLY. Every map is used exactly as downloaded, linked by absolute path, never shrunk, never packed.
A map under 8192 px is refused, unless --largest=<px> says the source's own largest download is that size (for
example Mossy Rock exists only at 4K); then every map must be exactly that size. Folders or files whose names say
mip/1k/2k/512/256 are refused outright: pre-shrunk copies are what the user rejected.

Run: blender -b --factory-startup --python build_materials.py -- <out_dir> [--largest=4096] "<Material Name>=<folder>" ...
Prints one MATERIAL line per set with the map sizes, then DONE.
"""
import os
import re
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
largest = next((int(a.split("=", 1)[1]) for a in args if a.startswith("--largest=")), None)
args = [a for a in args if not a.startswith("--largest=")]
out_dir, pairs = args[0], args[1:]
if not pairs:
    raise SystemExit("usage: -- <out_dir> [--largest=<px>] \"Name=folder\" ...")
os.makedirs(out_dir, exist_ok=True)
MIN_PX = largest or 8192
SHRUNK = re.compile(r"(?:^|[^a-z0-9])(?:mip\w*|1k|2k|512|256|128)(?:[^a-z0-9]|$)", re.I)
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".tif", ".tiff", ".exr")
# Stem endings per map kind, most specific first (Megascans, Poly Haven, ambientCG, plain names).
KINDS = {
    "basecolor": ["basecolor", "base_color", "albedo", "diffuse", "diff", "color", "col"],
    "roughness": ["roughness", "rough"],
    "normal": ["normalgl", "normal_gl", "nor_gl", "normal"],
    "normal_dx": ["normaldx", "normal_dx", "nor_dx"],
    "ao": ["ambientocclusion", "ambient_occlusion", "occlusion", "ao"],
    "cavity": ["cavity"],
}


def sock(sockets, identifier):
    return next(s for s in sockets if s.identifier == identifier)


def maps_in(name, folder):
    if SHRUNK.search(os.path.basename(os.path.normpath(folder))):
        raise SystemExit(f"{name}: '{folder}' is a pre-shrunk copy. Use the full-resolution download.")
    files = [f for f in os.listdir(folder) if f.lower().endswith(IMAGE_EXT)
             and not re.search(r"preview|thumb|sphere|render", f, re.I)]
    found = {}
    for kind, endings in KINDS.items():
        for ending in endings:
            # The kind word ends the stem, or is followed only by a resolution tag (Poly Haven: _diff_8k).
            pattern = re.compile(rf"(?:^|[_\-. ]){ending}(?:[_\-. ]\d+k)?$", re.I)
            hits = sorted(f for f in files if pattern.search(os.path.splitext(f)[0]))
            if hits:
                found[kind] = os.path.join(folder, hits[0])
                break
    if "normal" not in found and "normal_dx" in found:
        found["normal"] = found["normal_dx"]
        found["flip_green"] = True
    for kind in ("basecolor", "roughness", "normal"):
        if kind not in found:
            raise SystemExit(f"{name}: no {kind} map in {folder} (files: {files})")
    return found


def check_size(name, path, image):
    w, h = image.size
    if SHRUNK.search(os.path.basename(path)):
        raise SystemExit(f"{name}: {os.path.basename(path)} is a pre-shrunk copy. Use the full-resolution download.")
    if max(w, h) < MIN_PX or (largest and max(w, h) != largest):
        raise SystemExit(f"{name}: {os.path.basename(path)} is {w}x{h}. Full resolution only: get the 8K set "
                         f"(or pass --largest=<px> when the source's own largest download is smaller).")


for pair in pairs:
    name, folder = pair.split("=", 1)
    maps = maps_in(name, folder)
    material = bpy.data.materials.new(name)
    tree = material.node_tree
    nodes, links = tree.nodes, tree.links
    bsdf = next(n for n in nodes if n.bl_idname == "ShaderNodeBsdfPrincipled")
    coords = nodes.new("ShaderNodeTexCoord")
    shifted = nodes.new("ShaderNodeMapping")
    shifted.name = "Detile B"
    shifted.inputs["Location"].default_value = (0.37, 0.61, 0.0)
    shifted.inputs["Scale"].default_value = (1.13, 1.13, 1.0)
    links.new(coords.outputs["UV"], shifted.inputs["Vector"])
    noise = nodes.new("ShaderNodeTexNoise")
    noise.name = "Detile Mask"
    noise.inputs["Scale"].default_value = 1.3
    noise.inputs["Detail"].default_value = 2.0
    noise.inputs["Roughness"].default_value = 0.5
    links.new(coords.outputs["UV"], noise.inputs["Vector"])
    ramp = nodes.new("ShaderNodeMapRange")
    ramp.interpolation_type = "SMOOTHSTEP"
    ramp.inputs["From Min"].default_value = 0.44
    ramp.inputs["From Max"].default_value = 0.56
    links.new(noise.outputs["Fac"], ramp.inputs["Value"])

    def mixed(path, data):
        image = bpy.data.images.load(path, check_existing=True)
        check_size(name, path, image)
        if data:
            image.colorspace_settings.name = "Non-Color"
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        links.new(ramp.outputs["Result"], sock(mix.inputs, "Factor_Float"))
        for vector, slot in ((coords.outputs["UV"], "A_Color"), (shifted.outputs["Vector"], "B_Color")):
            node = nodes.new("ShaderNodeTexImage")
            node.image = image
            node.interpolation = "Linear"
            links.new(vector, node.inputs["Vector"])
            links.new(node.outputs["Color"], sock(mix.inputs, slot))
        return sock(mix.outputs, "Result_Color")

    colour = mixed(maps["basecolor"], False)
    if "ao" in maps:
        ao_gamma = nodes.new("ShaderNodeGamma")
        ao_gamma.name = "AO Gamma"
        ao_gamma.inputs["Gamma"].default_value = 1.0
        links.new(mixed(maps["ao"], True), ao_gamma.inputs["Color"])
        ao_mix = nodes.new("ShaderNodeMix")
        ao_mix.name = "AO Mix"
        ao_mix.data_type = "RGBA"
        ao_mix.blend_type = "MULTIPLY"
        sock(ao_mix.inputs, "Factor_Float").default_value = 1.0
        links.new(colour, sock(ao_mix.inputs, "A_Color"))
        links.new(ao_gamma.outputs["Color"], sock(ao_mix.inputs, "B_Color"))
        colour = sock(ao_mix.outputs, "Result_Color")
    if "cavity" in maps:
        cavity_mix = nodes.new("ShaderNodeMix")
        cavity_mix.name = "Cavity Mix"
        cavity_mix.data_type = "RGBA"
        cavity_mix.blend_type = "MULTIPLY"
        sock(cavity_mix.inputs, "Factor_Float").default_value = 0.0
        links.new(colour, sock(cavity_mix.inputs, "A_Color"))
        links.new(mixed(maps["cavity"], True), sock(cavity_mix.inputs, "B_Color"))
        colour = sock(cavity_mix.outputs, "Result_Color")
    links.new(colour, bsdf.inputs["Base Color"])
    links.new(mixed(maps["roughness"], True), bsdf.inputs["Roughness"])
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.name = "Moss Normal"
    normal = mixed(maps["normal"], True)
    if maps.get("flip_green"):
        # DirectX normal map (green down): flip green so the light falls the right way.
        split = nodes.new("ShaderNodeSeparateColor")
        join = nodes.new("ShaderNodeCombineColor")
        flip = nodes.new("ShaderNodeMath")
        flip.operation = "SUBTRACT"
        flip.inputs[0].default_value = 1.0
        links.new(normal, split.inputs["Color"])
        links.new(split.outputs["Red"], join.inputs["Red"])
        links.new(split.outputs["Green"], flip.inputs[1])
        links.new(flip.outputs["Value"], join.inputs["Green"])
        links.new(split.outputs["Blue"], join.inputs["Blue"])
        normal = join.outputs["Color"]
    links.new(normal, normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    material["ks_name"] = name
    material["ks_source"] = "Your file"
    material.use_fake_user = True
    path = os.path.join(out_dir, re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") + ".blend")
    bpy.data.libraries.write(path, {material}, fake_user=True, path_remap="ABSOLUTE", compress=True)
    sizes = {kind: tuple(bpy.data.images.load(p, check_existing=True).size) for kind, p in maps.items() if kind not in ("flip_green", "normal_dx")}
    print("MATERIAL", name, "->", path, "| maps", {k: os.path.basename(v) for k, v in maps.items() if isinstance(v, str)},
          "| sizes", sizes, "| flipped green" if maps.get("flip_green") else "", flush=True)
print("DONE", flush=True)
