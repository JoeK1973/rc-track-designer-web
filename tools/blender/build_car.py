"""Builds the 1/10 touring car model for the driving simulator.

Run headless from the project root:
  blender -b --factory-startup --python tools/blender/build_car.py

Writes public/models/car.glb with these objects (in the sim's car frame:
+x forward, +y up, +z to the car's right, metres):
  Body     - Lexan shell. UVs match the livery painter in carModel.ts, so the
             sim paints the chosen livery onto it. Baked AO in vertex colours.
  Wing     - clear Lexan rear wing.
  Chassis  - chassis plate, bumper, suspension arms, hubs, shocks, body posts.
  Wheel    - one wheel (tyre, dish rim, nut), centred on its axle, outer face
             towards +z. The sim places four copies.

Blender is Z-up; the glTF exporter converts to Y-up, so a point (x, y, z) in
the sim is built at (x, -z, y) here.
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "car.glb")

# Must match carPhysics.ts / carModel.ts.
CAR_A = 0.13
CAR_B = 0.127
WHEEL_RADIUS = 0.032
WHEEL_TRACK = 0.082
ARCHES = [CAR_A, -CAR_B]

KEYS = [
    (-0.208, 0.066, 0.068, 0.084, 0.068),
    (-0.199, 0.079, 0.081, 0.091, 0.074),
    (-0.18, 0.083, 0.085, 0.093, 0.072),
    (-0.15, 0.085, 0.09, 0.093, 0.066),
    (-0.105, 0.085, 0.103, 0.092, 0.058),
    (-0.06, 0.084, 0.113, 0.091, 0.051),
    (-0.025, 0.083, 0.116, 0.091, 0.049),
    (0.005, 0.082, 0.113, 0.091, 0.05),
    (0.035, 0.08, 0.102, 0.091, 0.054),
    (0.065, 0.078, 0.086, 0.092, 0.06),
    (0.1, 0.076, 0.071, 0.093, 0.065),
    (0.14, 0.074, 0.063, 0.094, 0.065),
    (0.17, 0.067, 0.057, 0.094, 0.065),
    (0.195, 0.053, 0.047, 0.09, 0.061),
    (0.212, 0.033, 0.031, 0.082, 0.055),
]
X0 = KEYS[0][0]
X1 = KEYS[-1][0]
LENGTH = X1 - X0


def sim(x, y, z):
    """Sim coordinates → Blender coordinates."""
    return Vector((x, -z, y))


# --------------------------------------------------------------------------
# Body shape (port of carModel.ts)
# --------------------------------------------------------------------------

def catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


def station_at(x):
    i = 0
    while i < len(KEYS) - 2 and x > KEYS[i + 1][0]:
        i += 1
    k0, k1, k2, k3 = KEYS[max(0, i - 1)], KEYS[i], KEYS[i + 1], KEYS[min(len(KEYS) - 1, i + 2)]
    t = min(1.0, max(0.0, (x - k1[0]) / (k2[0] - k1[0])))
    f = [catmull(k0[j], k1[j], k2[j], k3[j], t) for j in range(5)]
    flare = 0.0
    for ax in ARCHES:
        d = abs(x - ax) / 0.07
        if d < 1:
            flare = max(flare, 0.5 + 0.5 * math.cos(d * math.pi))
    return {"ys": f[1], "yr": f[2], "wb": f[3] + flare * 0.0055, "wr": f[4]}


def bottom_at(x):
    y = 0.013
    if x > 0.19:
        y -= ((x - 0.19) / (X1 - 0.19)) * 0.004
    arch_r = 0.04
    for ax in ARCHES:
        dx = x - ax
        if abs(dx) < arch_r:
            y = max(y, 0.028 + math.sqrt(arch_r * arch_r - dx * dx))
    return y


def section(x, side_n, top_n):
    s = station_at(x)
    yb = bottom_at(x)
    side = []
    for i in range(side_n + 1):
        t = i / side_n
        p0 = (s["wb"] - 0.009, yb)
        c = (s["wb"] + 0.002, yb + (s["ys"] - yb) * 0.62)
        p1 = (s["wb"], s["ys"])
        u = 1 - t
        side.append((u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1], t))
    top = []
    p1 = (s["wb"], s["ys"])
    c1 = (s["wb"] - 0.006, s["ys"] + max(0.004, 0.55 * (s["yr"] - s["ys"])))
    c2 = (s["wr"], s["yr"])
    p3 = (0.0, s["yr"])
    for i in range(1, top_n + 1):
        t = i / top_n
        u = 1 - t
        b0, b1, b2, b3 = u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3
        top.append((b0 * p1[0] + b1 * c1[0] + b2 * c2[0] + b3 * p3[0], b0 * p1[1] + b1 * c1[1] + b2 * c2[1] + b3 * p3[1], t))
    return side, top


def ring_at(x, side_n=10, top_n=30):
    """(z, y, v) points round the section, right sill → over the top → left sill."""
    side, top = section(x, side_n, top_n)
    ring = [(z, y, 0.25 * t) for z, y, t in side]
    ring += [(z, y, 0.25 + 0.25 * t) for z, y, t in top]
    ring += [(-z, y, 0.75 - 0.25 * t) for z, y, t in reversed(top[:-1])]
    ring.append((-side[-1][0], side[-1][1], 0.75))
    ring += [(-z, y, 1 - 0.25 * t) for z, y, t in reversed(side[:-1])]
    return ring


def build_body():
    stations = 260
    rows = []  # list of (x, [(z, y, v)], u)
    for i in range(stations + 1):
        x = X0 + LENGTH * i / stations
        rows.append((x, ring_at(x), (x - X0) / LENGTH))

    # Round off the nose and tail: shrink the end sections towards their centre.
    def rounded(end_x, ring, u, direction):
        cz = 0.0
        # Round towards the sill line so the bottom edge stays put.
        cy = min(p[1] for p in ring)
        extra = []
        for d, scale in [(0.0018, 0.86), (0.0034, 0.66), (0.0046, 0.42), (0.0053, 0.16)]:
            extra.append((end_x + direction * d, [(cz + (z - cz) * scale, cy + (y - cy) * scale, v) for z, y, v in ring], u))
        return extra

    tail = rounded(rows[0][0], rows[0][1], 0.0, -1)
    nose = rounded(rows[-1][0], rows[-1][1], 1.0, 1)
    rows = list(reversed(tail)) + rows + nose

    mesh = bpy.data.meshes.new("Body")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []
    for x, ring, u in rows:
        grid.append([(bm.verts.new(sim(x, y, z)), u, v) for z, y, v in ring])
    ring_size = len(grid[0])
    for i in range(len(grid) - 1):
        for k in range(ring_size - 1):
            a, b = grid[i][k], grid[i][k + 1]
            c, d = grid[i + 1][k + 1], grid[i + 1][k]
            face = bm.faces.new((a[0], d[0], c[0], b[0]))
            for loop, src in zip(face.loops, (a, d, c, b)):
                # glTF stores V flipped (origin top-left); pre-flip so the sim
                # sees the same v as its own livery layout.
                loop[uv_layer].uv = (src[1], 1 - src[2])
    # Close the tiny remaining holes at each end.
    for row, flip in ((grid[0], True), (grid[-1], False)):
        centre = sum((p[0].co for p in row), Vector()) / ring_size
        hub = bm.verts.new(centre)
        for k in range(ring_size - 1):
            verts = (hub, row[k][0], row[k + 1][0]) if flip else (hub, row[k + 1][0], row[k][0])
            face = bm.faces.new(verts)
            for loop in face.loops:
                loop[uv_layer].uv = (row[0][1], 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new("Body", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(principled("BodyPaint", (0.9, 0.9, 0.9), 0.3))
    return obj


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

def principled(name, colour, roughness, metallic=0.0, alpha=1.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
    return material


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def lathe(name, profile, segments, material=None):
    """Revolves (radius, axial) points round the sim z axis (outer face at +z)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for k in range(segments):
        angle = 2 * math.pi * k / segments
        rings.append([bm.verts.new(sim(r * math.cos(angle), r * math.sin(angle), a)) for r, a in profile])
    for k in range(segments):
        ring_a, ring_b = rings[k], rings[(k + 1) % segments]
        for j in range(len(profile) - 1):
            try:
                bm.faces.new((ring_a[j], ring_a[j + 1], ring_b[j + 1], ring_b[j]))
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = link(bpy.data.objects.new(name, mesh))
    if material:
        obj.data.materials.append(material)
    return obj


def box(name, size, centre, material, bevel=0.0008):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1])) + sim(*centre)
    bm.to_mesh(mesh)
    bm.free()
    obj = link(bpy.data.objects.new(name, mesh))
    obj.data.materials.append(material)
    if bevel:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return obj


def cylinder(name, radius, a, b, material, vertices=16):
    """Cylinder between two sim-space points."""
    pa, pb = sim(*a), sim(*b)
    direction = pb - pa
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=direction.length, location=(pa + pb) / 2)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    obj.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return obj


def spring(name, radius, wire, a, b, turns, material):
    """Coil spring between two sim-space points."""
    pa, pb = sim(*a), sim(*b)
    length = (pb - pa).length
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = wire
    curve.bevel_resolution = 2
    poly = curve.splines.new("POLY")
    steps = int(turns * 16)
    poly.points.add(steps)
    for i in range(steps + 1):
        t = i / steps
        angle = 2 * math.pi * turns * t
        poly.points[i].co = (radius * math.cos(angle), radius * math.sin(angle), t * length, 1)
    obj = link(bpy.data.objects.new(name, curve))
    obj.data.materials.append(material)
    obj.location = pa
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference((pb - pa).normalized())
    return obj


def join(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    for obj in objects:
        if obj.type == "CURVE":
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.convert(target="MESH")
    bpy.context.view_layer.objects.active = objects[0]
    for obj in objects:
        obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for obj in objects:
        bpy.context.view_layer.objects.active = obj
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    return joined


# --------------------------------------------------------------------------
# Parts
# --------------------------------------------------------------------------

def build_wheel():
    r = WHEEL_RADIUS
    tyre = [
        (0.0236, -0.0128), (0.0275, -0.013), (0.0300, -0.0127), (r - 0.0006, -0.0117), (r, -0.0098),
        (r + 0.0001, 0.0), (r, 0.0098), (r - 0.0006, 0.0117), (0.0300, 0.0127), (0.0275, 0.013), (0.0236, 0.0128),
    ]
    rim = [
        (0.0001, -0.0095), (0.012, -0.011), (0.0205, -0.0122), (0.0236, -0.0122), (0.0236, 0.0118),
        (0.0228, 0.0126), (0.0215, 0.0127), (0.0175, 0.0115), (0.011, 0.0106), (0.0066, 0.0106),
        (0.0062, 0.0115), (0.0001, 0.0115),
    ]
    parts = [
        lathe("Tyre", tyre, 72, principled("Rubber", (0.025, 0.025, 0.025), 0.82)),
        lathe("Rim", rim, 72, principled("WheelWhite", (0.86, 0.86, 0.84), 0.38)),
    ]
    nut = cylinder("Nut", 0.0045, (0, 0, 0.0112), (0, 0, 0.0142), principled("BlueAlu", (0.08, 0.25, 0.75), 0.3, 1.0), vertices=6)
    parts.append(nut)
    sticker = cylinder("Dot", 0.0026, (0.0148, 0, 0.0118), (0.0148, 0, 0.0122), principled("PinkDot", (0.95, 0.1, 0.45), 0.5))
    parts.append(sticker)
    return join("Wheel", parts)


def build_wing():
    clear = principled("WingLexan", (0.95, 0.97, 1.0), 0.05, alpha=0.35)
    # Cambered blade: chord 50 mm, span 188 mm.
    mesh = bpy.data.meshes.new("WingBlade")
    bm = bmesh.new()
    chord_pts = 12
    span = 0.188
    rows = []
    for side in (-1, 1):
        row = []
        for i in range(chord_pts + 1):
            t = i / chord_pts
            x = 0.025 - 0.05 * t
            y = 0.0035 * math.sin(math.pi * t) + (0.006 * t * t if t > 0.75 else 0)
            row.append(bm.verts.new(sim(x, y, side * span / 2)))
        rows.append(row)
    for i in range(chord_pts):
        bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
    bm.to_mesh(mesh)
    bm.free()
    blade = link(bpy.data.objects.new("WingBlade", mesh))
    blade.data.materials.append(clear)
    solid = blade.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = 0.0012
    parts = [blade]
    # Endplates.
    for side in (-1, 1):
        plate = bpy.data.meshes.new("Endplate")
        bm = bmesh.new()
        outline = [(0.03, 0.006), (0.028, -0.024), (0.0, -0.03), (-0.028, -0.026), (-0.034, 0.012), (-0.03, 0.016), (0.02, 0.012)]
        verts = [bm.verts.new(sim(x, y, side * (span / 2 + 0.0008))) for x, y in outline]
        bm.faces.new(verts)
        bm.to_mesh(plate)
        bm.free()
        obj = link(bpy.data.objects.new("Endplate", plate))
        obj.data.materials.append(clear)
        mod = obj.modifiers.new("Solidify", "SOLIDIFY")
        mod.thickness = 0.0012
        parts.append(obj)
    # Two stands from the boot up to the wing (black plastic).
    stand_mat = principled("WingStand", (0.03, 0.03, 0.035), 0.5)
    for side in (-1, 1):
        stand = bpy.data.meshes.new("Stand")
        bm = bmesh.new()
        outline = [(0.012, -0.036), (-0.004, -0.036), (-0.008, 0.0), (0.006, 0.002)]
        verts = [bm.verts.new(sim(x, y, side * 0.045)) for x, y in outline]
        bm.faces.new(verts)
        bm.to_mesh(stand)
        bm.free()
        obj = link(bpy.data.objects.new("Stand", stand))
        obj.data.materials.append(stand_mat)
        mod = obj.modifiers.new("Solidify", "SOLIDIFY")
        mod.thickness = 0.003
        parts.append(obj)
    wing = join("Wing", parts)
    # Up on its stands at roof height, trailing edge up, overhanging the tail.
    wing.location = sim(-0.2, 0.128, 0)
    wing.rotation_euler = (0, 0.12, 0)
    bpy.ops.object.select_all(action="DESELECT")
    wing.select_set(True)
    bpy.context.view_layer.objects.active = wing
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return wing


def build_chassis():
    carbon = principled("Carbon", (0.025, 0.026, 0.03), 0.35, 0.2)
    alu = principled("Aluminium", (0.75, 0.76, 0.78), 0.3, 1.0)
    blue = principled("BlueAlu", (0.08, 0.25, 0.75), 0.3, 1.0)
    gold = principled("GoldShock", (0.85, 0.62, 0.22), 0.28, 1.0)
    black = principled("BlackPlastic", (0.02, 0.02, 0.022), 0.6)
    spring_mat = principled("Spring", (0.9, 0.35, 0.05), 0.4, 0.6)
    foam = principled("Foam", (0.03, 0.03, 0.03), 0.95)
    parts = [
        box("Plate", (0.37, 0.0032, 0.165), (0, 0.006, 0), carbon, bevel=0.001),
        box("TopDeck", (0.24, 0.0022, 0.05), (-0.01, 0.034, 0), carbon, bevel=0.0007),
        box("Splitter", (0.035, 0.0025, 0.17), (0.205, 0.011, 0), black, bevel=0.0006),
        box("Bumper", (0.03, 0.016, 0.15), (0.19, 0.016, 0), foam, bevel=0.003),
        box("Battery", (0.138, 0.024, 0.047), (-0.02, 0.0195, -0.035), black, bevel=0.002),
        cylinder("Motor", 0.0175, (-0.07, 0.026, 0.02), (-0.07, 0.026, 0.072), alu, vertices=24),
    ]
    for axle_x, front in ((CAR_A, True), (-CAR_B, False)):
        for side in (-1, 1):
            z_hub = side * (WHEEL_TRACK - 0.018)
            # Lower arm, upright/hub, camber link.
            parts.append(box("Arm", (0.03, 0.005, 0.052), (axle_x, 0.012, side * 0.05), black, bevel=0.001))
            parts.append(box("Hub", (0.014, 0.03, 0.012), (axle_x, 0.032, z_hub), blue, bevel=0.0012))
            parts.append(cylinder("Link", 0.0016, (axle_x, 0.048, side * 0.02), (axle_x, 0.046, z_hub), alu, vertices=10))
            # Shock: body, shaft and spring, leaning inwards.
            top = (axle_x + (0.012 if front else -0.012), 0.06, side * 0.042)
            bottom = (axle_x, 0.014, side * 0.066)
            mid = tuple(a + (b - a) * 0.45 for a, b in zip(top, bottom))
            parts.append(cylinder("ShockBody", 0.0052, top, mid, gold, vertices=18))
            parts.append(cylinder("ShockShaft", 0.0015, mid, bottom, alu, vertices=10))
            parts.append(spring("Spring", 0.0068, 0.0007, mid, bottom, 6, spring_mat))
            parts.append(cylinder("Axle", 0.0022, (axle_x, WHEEL_RADIUS, z_hub), (axle_x, WHEEL_RADIUS, side * WHEEL_TRACK), alu, vertices=10))
    # Body posts with clips.
    for x, top_y in ((0.142, 0.076), (-0.158, 0.096)):
        for side in (-1, 1):
            parts.append(cylinder("Post", 0.0026, (x, 0.01, side * 0.026), (x, top_y, side * 0.026), black, vertices=10))
            bpy.ops.mesh.primitive_torus_add(major_radius=0.0036, minor_radius=0.0008, location=sim(x, top_y - 0.004, side * 0.026))
            clip = bpy.context.active_object
            clip.data.materials.append(black)
            parts.append(clip)
    return join("Chassis", parts)


# --------------------------------------------------------------------------
# Ambient occlusion baked into vertex colours
# --------------------------------------------------------------------------

def bake_ao(target, occluders, distance):
    scene = bpy.context.scene
    scene.world.light_settings.distance = distance
    if not target.data.color_attributes:
        target.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
    target.data.color_attributes.active_color = target.data.color_attributes[0]
    hidden = []
    for obj in scene.objects:
        if obj is not target and obj not in occluders:
            obj.hide_render = True
            hidden.append(obj)
    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    for obj in hidden:
        obj.hide_render = False


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "HIP"
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = "GPU"
    except Exception:  # noqa: BLE001
        pass
    scene.cycles.samples = 96
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")

    body = build_body()
    wing = build_wing()
    chassis = build_chassis()
    wheel = build_wheel()

    # Four wheels for baking the body/chassis AO (not exported).
    bake_wheels = []
    for x, z in ((CAR_A, WHEEL_TRACK), (CAR_A, -WHEEL_TRACK), (-CAR_B, WHEEL_TRACK), (-CAR_B, -WHEEL_TRACK)):
        copy = wheel.copy()
        copy.data = wheel.data.copy()
        link(copy)
        if z < 0:
            copy.scale = (1, -1, 1)
        copy.location = sim(x, WHEEL_RADIUS, z)
        bake_wheels.append(copy)
    ground = link(bpy.data.objects.new("Ground", bpy.data.meshes.new("Ground")))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0)
    bm.to_mesh(ground.data)
    bm.free()

    wheel.location = (5, 5, 5)  # out of the way while baking the rest
    bake_ao(body, [chassis, wing, ground, *bake_wheels], 0.05)
    bake_ao(chassis, [body, wing, ground, *bake_wheels], 0.04)
    bake_ao(wing, [body], 0.03)
    wheel.location = (0, 0, 0)
    bake_ao(wheel, [], 0.02)

    # Lexan shell thickness (after baking, so the inside doesn't bake over the outside).
    solid = body.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = 0.0008
    solid.offset = -1

    for obj in [*bake_wheels, ground]:
        bpy.data.objects.remove(obj, do_unlink=True)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in (body, wing, chassis, wheel):
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_vertex_color="ACTIVE",
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    print("saved", OUT, os.path.getsize(OUT), "bytes")


main()
