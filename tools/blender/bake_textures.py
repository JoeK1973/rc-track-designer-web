"""Bakes the tileable PBR textures used by the driving simulator's hall.

Run headless from the project root:
  blender -b --factory-startup --python tools/blender/bake_textures.py

Outputs JPGs to public/textures/{carpet,wall,foil}/. Everything is
procedural, so the textures can be re-generated and tweaked here.

Seamless tiling: noise is sampled on a 4D torus (cos/sin of u and v), so
the left/right and top/bottom edges of each texture match exactly.
"""

import math
import os
import random

import bmesh
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "textures")
TAU = 2 * math.pi


# --------------------------------------------------------------------------
# Scene / render setup
# --------------------------------------------------------------------------

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "HIP"
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = "GPU"
    except Exception:  # noqa: BLE001 - fall back to CPU
        scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.render.bake.margin = 0
    return scene


def new_image(name, size, non_color=False):
    image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    if non_color:
        image.colorspace_settings.name = "Non-Color"
    return image


def save_jpeg(image, path, quality=90):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene = bpy.context.scene
    settings = scene.render.image_settings
    settings.file_format = "JPEG"
    settings.quality = quality
    settings.color_mode = "RGB"
    image.save_render(path, scene=scene)
    print("saved", path)


def plane(name, size_x, size_y, z=0.0):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts = [
        bm.verts.new((-size_x / 2, -size_y / 2, z)),
        bm.verts.new((size_x / 2, -size_y / 2, z)),
        bm.verts.new((size_x / 2, size_y / 2, z)),
        bm.verts.new((-size_x / 2, size_y / 2, z)),
    ]
    face = bm.faces.new(verts)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(face.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# --------------------------------------------------------------------------
# Node helpers
# --------------------------------------------------------------------------

class Nodes:
    def __init__(self, material):
        material.use_nodes = True
        self.tree = material.node_tree
        self.nodes = self.tree.nodes
        self.links = self.tree.links
        self.nodes.clear()

    def add(self, kind, **props):
        node = self.nodes.new(kind)
        for key, value in props.items():
            setattr(node, key, value)
        return node

    def link(self, a, b):
        self.links.new(a, b)

    def math(self, op, a, b=None, clamp=False):
        node = self.add("ShaderNodeMath", operation=op, use_clamp=clamp)
        for index, value in enumerate((a, b)):
            if value is None:
                continue
            if isinstance(value, (int, float)):
                node.inputs[index].default_value = value
            else:
                self.link(value, node.inputs[index])
        return node.outputs[0]

    def torus(self, tile_m, repeats_u=1.0, repeats_v=1.0):
        """4D torus coordinates for seamless noise. Returns (vector, w)."""
        coord = self.add("ShaderNodeTexCoord")
        sep = self.add("ShaderNodeSeparateXYZ")
        self.link(coord.outputs["UV"], sep.inputs[0])
        radius = tile_m / TAU
        au = self.math("MULTIPLY", sep.outputs["X"], TAU * repeats_u)
        av = self.math("MULTIPLY", sep.outputs["Y"], TAU * repeats_v)
        cu = self.math("MULTIPLY", self.math("COSINE", au), radius)
        su = self.math("MULTIPLY", self.math("SINE", au), radius)
        cv = self.math("MULTIPLY", self.math("COSINE", av), radius)
        sv = self.math("MULTIPLY", self.math("SINE", av), radius)
        comb = self.add("ShaderNodeCombineXYZ")
        self.link(cu, comb.inputs[0])
        self.link(su, comb.inputs[1])
        self.link(cv, comb.inputs[2])
        return comb.outputs[0], sv, sep

    def noise(self, vector, w, scale, detail=2.0, roughness=0.5, distortion=0.0):
        node = self.add("ShaderNodeTexNoise", noise_dimensions="4D")
        self.link(vector, node.inputs["Vector"])
        self.link(w, node.inputs["W"])
        node.inputs["Scale"].default_value = scale
        node.inputs["Detail"].default_value = detail
        node.inputs["Roughness"].default_value = roughness
        node.inputs["Distortion"].default_value = distortion
        return node.outputs["Fac"]

    def voronoi(self, vector, w, scale, feature="F1", output="Distance", randomness=1.0):
        node = self.add("ShaderNodeTexVoronoi", voronoi_dimensions="4D", feature=feature)
        self.link(vector, node.inputs["Vector"])
        self.link(w, node.inputs["W"])
        node.inputs["Scale"].default_value = scale
        node.inputs["Randomness"].default_value = randomness
        return node.outputs[output]

    def ramp(self, value, stops):
        node = self.add("ShaderNodeValToRGB")
        self.link(value, node.inputs[0])
        elements = node.color_ramp.elements
        while len(elements) < len(stops):
            elements.new(0.5)
        for element, (pos, colour) in zip(elements, stops):
            element.position = pos
            element.color = (*colour, 1.0)
        return node.outputs["Color"]

    def principled(self, base_colour, roughness, height=None, strength=0.5, distance=0.001):
        bsdf = self.add("ShaderNodeBsdfPrincipled")
        out = self.add("ShaderNodeOutputMaterial")
        self.link(bsdf.outputs[0], out.inputs["Surface"])
        self.link(base_colour, bsdf.inputs["Base Color"])
        if isinstance(roughness, (int, float)):
            bsdf.inputs["Roughness"].default_value = roughness
        else:
            self.link(roughness, bsdf.inputs["Roughness"])
        if height is not None:
            bump = self.add("ShaderNodeBump")
            bump.inputs["Strength"].default_value = strength
            bump.inputs["Distance"].default_value = distance
            self.link(height, bump.inputs["Height"])
            self.link(bump.outputs["Normal"], bsdf.inputs["Normal"])
        return bsdf


def bake(obj, material, image, kind, selected=None):
    """Bakes one map of `obj` into `image` (optionally from `selected` high-poly objects)."""
    tree = material.node_tree
    target = tree.nodes.new("ShaderNodeTexImage")
    target.image = image
    for node in tree.nodes:
        node.select = False
    target.select = True
    tree.nodes.active = target

    bpy.ops.object.select_all(action="DESELECT")
    if selected:
        for other in selected:
            other.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    kwargs = dict(type=kind, margin=0, use_clear=True)
    if kind == "DIFFUSE":
        kwargs["pass_filter"] = {"COLOR"}
    if kind == "NORMAL":
        kwargs["normal_space"] = "TANGENT"
    if selected:
        kwargs.update(use_selected_to_active=True, cage_extrusion=0.03, max_ray_distance=0.06)
    bpy.ops.object.bake(**kwargs)
    tree.nodes.remove(target)


# --------------------------------------------------------------------------
# Race carpet: dark needle-punch carpet, 2 m tile
# --------------------------------------------------------------------------

def carpet():
    scene = reset_scene()
    scene.cycles.samples = 8
    tile = 2.0
    obj = plane("Carpet", tile, tile)
    material = bpy.data.materials.new("CarpetMat")
    obj.data.materials.append(material)
    n = Nodes(material)
    vec, w, _ = n.torus(tile)
    mottle = n.noise(vec, w, 1.2, detail=3, roughness=0.55)          # large soft patches
    fibre = n.noise(vec, w, 260.0, detail=4, roughness=0.7, distortion=0.6)  # fibre texture
    fleck = n.voronoi(vec, w, 900.0)                                 # individual flecks
    pale = n.math("LESS_THAN", fleck, 0.07)                          # sparse light fibres
    dark = n.math("LESS_THAN", n.voronoi(vec, w, 700.0), 0.12)

    value = n.math("ADD", n.math("MULTIPLY", mottle, 0.25), n.math("MULTIPLY", fibre, 0.6))
    value = n.math("ADD", value, n.math("MULTIPLY", pale, 0.35))
    value = n.math("SUBTRACT", value, n.math("MULTIPLY", dark, 0.15), clamp=True)
    colour = n.ramp(value, [(0.0, (0.008, 0.009, 0.010)), (0.45, (0.022, 0.023, 0.026)), (1.0, (0.10, 0.10, 0.11))])
    height = n.math("ADD", fibre, n.math("MULTIPLY", pale, 0.5))
    n.principled(colour, 0.92, height=height, strength=0.35, distance=0.0008)

    size = 2048
    albedo = new_image("carpet_diff", size)
    bake(obj, material, albedo, "DIFFUSE")
    save_jpeg(albedo, os.path.join(OUT, "carpet", "carpet_diff.jpg"))
    normal = new_image("carpet_nor", size, non_color=True)
    bake(obj, material, normal, "NORMAL")
    save_jpeg(normal, os.path.join(OUT, "carpet", "carpet_nor_gl.jpg"))


# --------------------------------------------------------------------------
# Painted blockwork wall: 10 × 20 blocks (440 × 215 mm), baked from geometry
# --------------------------------------------------------------------------

BLOCK_W = 0.44
BLOCK_H = 0.215
JOINT = 0.01


def wall():
    scene = reset_scene()
    scene.cycles.samples = 32
    cols, rows = 10, 20
    tile_w, tile_h = cols * BLOCK_W, rows * BLOCK_H
    random.seed(4)

    # High-poly blocks (with a ring of extras so the tile edges bake cleanly).
    mesh = bpy.data.meshes.new("Blocks")
    bm = bmesh.new()
    depth = 0.1
    for row in range(-1, rows + 1):
        offset = 0 if row % 2 == 0 else BLOCK_W / 2
        for col in range(-2, cols + 2):
            x0 = -tile_w / 2 + col * BLOCK_W + offset + JOINT / 2
            y0 = -tile_h / 2 + row * BLOCK_H + JOINT / 2
            w, h = BLOCK_W - JOINT, BLOCK_H - JOINT
            # Each block face bows very slightly (hand-laid).
            lift = random.uniform(-0.0012, 0.0012)
            result = bmesh.ops.create_cube(bm, size=1.0)
            for v in result["verts"]:
                v.co.x = x0 + (v.co.x + 0.5) * w
                v.co.y = y0 + (v.co.y + 0.5) * h
                v.co.z = (v.co.z + 0.5) * depth + (lift if v.co.z > 0 else 0)
    bm.to_mesh(mesh)
    bm.free()
    blocks = bpy.data.objects.new("Blocks", mesh)
    scene.collection.objects.link(blocks)
    bevel = blocks.modifiers.new("Bevel", "BEVEL")
    bevel.width = 0.004
    bevel.segments = 3
    bevel.limit_method = "ANGLE"

    mortar = plane("Mortar", tile_w + 2, tile_h + 2, z=depth - 0.007)

    # Materials: painted block with porous bumps; mortar slightly darker.
    def painted(name, base_value):
        material = bpy.data.materials.new(name)
        n = Nodes(material)
        coord = n.add("ShaderNodeTexCoord")
        pores = n.add("ShaderNodeTexNoise")
        n.link(coord.outputs["Object"], pores.inputs["Vector"])
        pores.inputs["Scale"].default_value = 160.0
        pores.inputs["Detail"].default_value = 6.0
        pits = n.add("ShaderNodeTexVoronoi", feature="F1")
        n.link(coord.outputs["Object"], pits.inputs["Vector"])
        pits.inputs["Scale"].default_value = 90.0
        pit = n.math("LESS_THAN", pits.outputs["Distance"], 0.08)
        height = n.math("SUBTRACT", pores.outputs["Fac"], n.math("MULTIPLY", pit, 0.6))
        stain = n.add("ShaderNodeTexNoise")
        n.link(coord.outputs["Object"], stain.inputs["Vector"])
        stain.inputs["Scale"].default_value = 2.0
        value = n.math("ADD", n.math("MULTIPLY", stain.outputs["Fac"], 0.25), base_value)
        colour = n.ramp(value, [(0.0, (0.33, 0.27, 0.18)), (0.5, (0.46, 0.39, 0.27)), (1.0, (0.56, 0.49, 0.36))])
        n.principled(colour, 0.85, height=height, strength=0.25, distance=0.0015)
        return material

    blocks.data.materials.append(painted("BlockPaint", 0.42))
    mortar.data.materials.append(painted("MortarPaint", 0.18))

    low = plane("WallTile", tile_w, tile_h, z=depth + 0.002)
    target_material = bpy.data.materials.new("WallTarget")
    target_material.use_nodes = True
    low.data.materials.append(target_material)

    size = 2048
    albedo = new_image("wall_diff", size)
    bake(low, target_material, albedo, "DIFFUSE", selected=[blocks, mortar])
    save_jpeg(albedo, os.path.join(OUT, "wall", "wall_diff.jpg"))
    normal = new_image("wall_nor", size, non_color=True)
    bake(low, target_material, normal, "NORMAL", selected=[blocks, mortar])
    save_jpeg(normal, os.path.join(OUT, "wall", "wall_nor_gl.jpg"))
    ao = new_image("wall_ao", size, non_color=True)
    scene.cycles.samples = 64
    bake(low, target_material, ao, "AO", selected=[blocks, mortar])
    save_jpeg(ao, os.path.join(OUT, "wall", "wall_ao.jpg"))


# --------------------------------------------------------------------------
# Foil tape on the barrier pipes: u = around the pipe, v = 0.3 m along it
# --------------------------------------------------------------------------

def foil():
    scene = reset_scene()
    scene.cycles.samples = 8
    tile = 0.3
    obj = plane("Foil", tile, tile)
    material = bpy.data.materials.new("FoilMat")
    obj.data.materials.append(material)
    n = Nodes(material)
    vec, w, sep = n.torus(tile)
    # Crinkles: cell edges of a distorted voronoi.
    crinkle = n.voronoi(vec, w, 70.0, feature="DISTANCE_TO_EDGE")
    facets = n.voronoi(vec, w, 45.0, feature="F1", output="Distance")
    wobble = n.noise(vec, w, 30.0, detail=3)
    # Overlapping tape wraps: diagonal bands that tile (3 wraps per tile).
    band = n.math("FRACT", n.math("ADD", n.math("MULTIPLY", sep.outputs["Y"], 3.0), sep.outputs["X"]))
    edge = n.math("LESS_THAN", band, 0.04)
    height = n.math("ADD", n.math("MULTIPLY", n.math("MINIMUM", crinkle, 0.06), 6.0), n.math("MULTIPLY", wobble, 0.4))
    height = n.math("ADD", height, n.math("MULTIPLY", band, 0.6))
    # Facets tilt different ways, like crumpled foil.
    height = n.math("ADD", height, n.math("MULTIPLY", facets, 1.2))
    value = n.math("ADD", n.math("MULTIPLY", facets, 0.5), n.math("MULTIPLY", edge, -0.35))
    colour = n.ramp(value, [(0.0, (0.42, 0.43, 0.45)), (0.4, (0.66, 0.67, 0.69)), (1.0, (0.82, 0.83, 0.85))])
    rough = n.math("ADD", n.math("MULTIPLY", facets, 0.25), 0.22)
    n.principled(colour, rough, height=height, strength=0.8, distance=0.0008)

    size = 1024
    albedo = new_image("foil_diff", size)
    bake(obj, material, albedo, "DIFFUSE")
    save_jpeg(albedo, os.path.join(OUT, "foil", "foil_diff.jpg"))
    normal = new_image("foil_nor", size, non_color=True)
    bake(obj, material, normal, "NORMAL")
    save_jpeg(normal, os.path.join(OUT, "foil", "foil_nor_gl.jpg"))
    roughness = new_image("foil_rough", size, non_color=True)
    bake(obj, material, roughness, "ROUGHNESS")
    save_jpeg(roughness, os.path.join(OUT, "foil", "foil_rough.jpg"))


# --------------------------------------------------------------------------
# Filament tape on the square foam barrier beams.
# u (columns) = once round the beam, v (rows) = 0.3 m along it. Drawn with
# numpy (wrap-around, so it tiles): off-white tape, glass fibres running
# mostly along the beam with some crossing, dark scuffs and grime.
# --------------------------------------------------------------------------

def tape():
    import numpy as np

    reset_scene()
    size = 1024
    rng = np.random.default_rng(12)
    h = w = size
    colour = np.empty((h, w, 3), np.float32)
    colour[:] = (0.86, 0.85, 0.81)
    height = np.zeros((h, w), np.float32)

    # Soft tonal variation (tileable: sum of wrapped sinusoids).
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    tone = np.zeros((h, w), np.float32)
    for _ in range(10):
        fx, fy = rng.integers(1, 5), rng.integers(1, 7)
        phase = rng.uniform(0, 2 * np.pi)
        tone += np.sin(2 * np.pi * (fx * xx / w + fy * yy / h) + phase) * rng.uniform(0.01, 0.025)
    colour *= (1 + tone)[..., None]

    def stroke(x0, y0, angle, length, rgb, alpha, raise_by, width=1):
        steps = int(length * 2)
        t = np.linspace(0, length, steps)
        xs = (x0 + np.sin(angle) * t).astype(int)
        ys = (y0 + np.cos(angle) * t).astype(int)
        for ox in range(width):
            px = (xs + ox) % w
            py = ys % h
            colour[py, px] = colour[py, px] * (1 - alpha) + np.array(rgb, np.float32) * alpha
            height[py, px] += raise_by

    # Glass fibres: mostly along the beam (rows), some at an angle.
    for _ in range(1400):
        along = rng.random() < 0.7
        angle = rng.normal(0, 0.12) if along else rng.uniform(-1.2, 1.2)
        light = rng.random() < 0.72
        rgb = (0.95, 0.94, 0.91) if light else (0.58, 0.55, 0.5)
        stroke(rng.uniform(0, w), rng.uniform(0, h), angle, rng.uniform(40, 420), rgb,
               rng.uniform(0.2, 0.45), 0.6 if light else 0.3)
    # Scuffs: short dark scratches.
    for _ in range(110):
        stroke(rng.uniform(0, w), rng.uniform(0, h), rng.uniform(-1.5, 1.5), rng.uniform(8, 50),
               (0.3, 0.28, 0.25), rng.uniform(0.15, 0.4), -0.4)
    # Grime: soft smudges, elongated along the beam.
    for _ in range(26):
        cx, cy = rng.uniform(0, w), rng.uniform(0, h)
        sx, sy = rng.uniform(8, 40), rng.uniform(30, 160)
        dx = (xx - cx + w / 2) % w - w / 2
        dy = (yy - cy + h / 2) % h - h / 2
        blob = np.exp(-((dx / sx) ** 2 + (dy / sy) ** 2)) * rng.uniform(0.1, 0.3)
        colour = colour * (1 - blob[..., None]) + np.array((0.36, 0.33, 0.29), np.float32) * blob[..., None]

    colour = np.clip(colour, 0, 1)
    # Normal map from the height (wrapped differences), slightly blurred.
    height = (height + np.roll(height, 1, 0) + np.roll(height, -1, 0) + np.roll(height, 1, 1) + np.roll(height, -1, 1)) / 5
    strength = 2.5
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    normal = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    normal = normal * 0.5 + 0.5

    def save(array, name, non_color):
        image = new_image(name, size, non_color=non_color)
        rgba = np.ones((h, w, 4), np.float32)
        rgba[..., :3] = array
        if not non_color:
            # Blender stores image pixels linear for sRGB images.
            rgba[..., :3] = np.where(array <= 0.04045, array / 12.92, ((array + 0.055) / 1.055) ** 2.4)
        image.pixels.foreach_set(rgba.ravel())
        image.update()
        save_jpeg(image, os.path.join(OUT, "tape", f"{name}.jpg"))

    save(colour, "tape_diff", False)
    save(normal, "tape_nor_gl", True)


if __name__ == "__main__":
    import sys

    which = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["carpet", "wall", "foil", "tape"]
    for name in which:
        print("== baking", name)
        {"carpet": carpet, "wall": wall, "foil": foil, "tape": tape}[name]()
