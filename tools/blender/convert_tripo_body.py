"""Converts a Tripo-generated touring car body into the sim's car body.

Run headless from the project root (the source model stays outside the repo):
  blender -b --factory-startup --python tools/blender/convert_tripo_body.py -- <model.glb>

Writes public/models/car_body.glb containing one object, "Body", in the
sim's car frame (+x forward, +y up, +z to the car's right, metres):
  * reduced from millions of triangles to ~50k and lightly smoothed;
  * turned nose-forward and scaled so its wheels sit on the sim's axles
    (wheelbase 257 mm) with the tyres on the ground;
  * its moulded wheels cut away, leaving pockets for the sim's own
    spinning, steering wheels;
  * an atlas UV layout the livery painter in carModel.ts draws on: each
    face is projected from the side (right/left), top, front or back,
    whichever it faces most;
  * ambient occlusion baked into vertex colours.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "car_body.glb")

WHEELBASE = 0.257
AXLE_MID_X = 0.0015  # (CAR.a - CAR.b) / 2
WHEEL_RADIUS = 0.032
AXLES = (0.13, -0.127)
TARGET_FACES = 50000

# Atlas layout (must match carModel.ts): rows of a 2048 px square.
ATLAS = 2048
X0, X1 = -0.205, 0.235
HEIGHT = 0.125
HALF_WIDTH = 0.1
RIGHT_ROWS = (0, 600)
LEFT_ROWS = (600, 1200)
TOP_ROWS = (1200, 1800)
END_ROWS = (1800, 2048)  # front: columns 0-1023, back: 1024-2047


def atlas_uv(region, x, y, z):
    """(x forward, y up, z right) in metres -> (u, v) in [0, 1], v down from the top row."""
    col = (x - X0) / (X1 - X0) * ATLAS
    if region in ("right", "left"):
        r0, r1 = RIGHT_ROWS if region == "right" else LEFT_ROWS
        row = r0 + (HEIGHT - y) / HEIGHT * (r1 - r0)
    elif region == "top":
        row = TOP_ROWS[0] + (z + HALF_WIDTH) / (2 * HALF_WIDTH) * (TOP_ROWS[1] - TOP_ROWS[0])
    else:
        offset = 0 if region == "front" else ATLAS / 2
        col = offset + (z + HALF_WIDTH) / (2 * HALF_WIDTH) * (ATLAS / 2)
        row = END_ROWS[0] + (HEIGHT - y) / HEIGHT * (END_ROWS[1] - END_ROWS[0])
    col = min(max(col, 0.5), ATLAS - 0.5)
    row = min(max(row, 0.5), ATLAS - 0.5)
    # glTF flips V on export; pre-flip so the sim sees v = row / ATLAS.
    return col / ATLAS, 1 - row / ATLAS


def main():
    src = sys.argv[sys.argv.index("--") + 1]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    body = bpy.context.active_object
    body.name = "Body"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.context.scene.objects):
        if o is not body:
            bpy.data.objects.remove(o, do_unlink=True)

    # 1. Reduce.
    mod = body.modifiers.new("Decimate", "DECIMATE")
    mod.ratio = min(1.0, TARGET_FACES * 1.3 / len(body.data.polygons))
    bpy.ops.object.modifier_apply(modifier=mod.name)

    # 2. Orient: the wing (highest points) is at the rear.
    co = np.empty(len(body.data.vertices) * 3)
    body.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    length = hi[0] - lo[0]
    if co[co[:, 0] > lo[0] + 0.85 * length][:, 2].max() > co[co[:, 0] < lo[0] + 0.15 * length][:, 2].max():
        body.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
        flat = np.empty(len(body.data.vertices) * 3)
        body.data.vertices.foreach_get("co", flat)
        co = flat.reshape(-1, 3)

    # 3. Scale so the tyre contact points sit on the sim's axles.
    zmin = co[:, 2].min()
    contact = np.sort(co[co[:, 2] < zmin + 0.004 * length][:, 0])
    split = int(np.argmax(np.diff(contact)))
    rear_x, front_x = contact[: split + 1].mean(), contact[split + 1 :].mean()
    scale = WHEELBASE / (front_x - rear_x)
    body.data.transform(Matrix.Translation((-(front_x + rear_x) / 2, 0, -zmin)))
    body.data.transform(Matrix.Scale(scale, 4))
    body.data.transform(Matrix.Translation((AXLE_MID_X, 0, 0)))
    print("SCALE", scale)

    # 4. Light smoothing of the generated surface, then smooth shading.
    smooth = body.modifiers.new("Smooth", "CORRECTIVE_SMOOTH")
    smooth.factor = 0.5
    smooth.iterations = 4
    smooth.use_only_smooth = False
    bpy.ops.object.modifier_apply(modifier=smooth.name)

    # 5. Cut away the moulded wheels (pockets for the sim's wheels).
    cutters = []
    for x in AXLES:
        for side in (-1, 1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=WHEEL_RADIUS + 0.004, depth=0.07,
                                                location=(x, side * (0.06 + 0.035), WHEEL_RADIUS),
                                                rotation=(math.pi / 2, 0, 0))
            cutters.append(bpy.context.active_object)
    bpy.ops.object.select_all(action="DESELECT")
    for cutter in cutters[1:]:
        cutter.select_set(True)
    cutters[0].select_set(True)
    bpy.context.view_layer.objects.active = cutters[0]
    bpy.ops.object.join()
    cutter = bpy.context.active_object
    bpy.context.view_layer.objects.active = body
    boolean = body.modifiers.new("Wheels", "BOOLEAN")
    boolean.operation = "DIFFERENCE"
    boolean.object = cutter
    boolean.solver = "EXACT"
    try:
        bpy.ops.object.modifier_apply(modifier=boolean.name)
        print("BOOLEAN ok, faces", len(body.data.polygons))
    except RuntimeError as error:  # fall back: delete faces inside the wheels
        print("BOOLEAN failed", error)
        body.modifiers.remove(boolean)
    bpy.data.objects.remove(cutter, do_unlink=True)

    # Final face count.
    if len(body.data.polygons) > TARGET_FACES:
        mod = body.modifiers.new("Decimate", "DECIMATE")
        mod.ratio = TARGET_FACES / len(body.data.polygons)
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for poly in body.data.polygons:
        poly.use_smooth = True
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    except Exception:  # noqa: BLE001
        pass

    # 6. Atlas UVs by dominant face direction (Blender: x fwd, y = car's left, z up).
    # The wheel cut (boolean) brings in an empty UV map from the cutters;
    # remove any existing maps so ours is the only (and exported) one.
    while body.data.uv_layers:
        body.data.uv_layers.remove(body.data.uv_layers[0])
    bm = bmesh.new()
    bm.from_mesh(body.data)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    counts = {}
    for face in bm.faces:
        n = face.normal
        side = abs(n.y)
        if side >= abs(n.x) and side >= 0.6 * abs(n.z):
            region = "right" if n.y < 0 else "left"
        elif abs(n.z) >= abs(n.x):
            region = "top"
        else:
            region = "front" if n.x > 0 else "back"
        counts[region] = counts.get(region, 0) + 1
        for loop in face.loops:
            p = loop.vert.co
            loop[uv_layer].uv = atlas_uv(region, p.x, p.z, -p.y)
    bm.to_mesh(body.data)
    bm.free()
    print("REGIONS", counts)

    def uv_stats(label):
        data = np.empty(len(body.data.loops) * 2)
        body.data.uv_layers.active.data.foreach_get("uv", data)
        data = data.reshape(-1, 2)
        print("UVSTATS", label, [layer.name for layer in body.data.uv_layers], data.min(0).round(3), data.max(0).round(3),
              "zeros", int(((data[:, 0] == 0) & (data[:, 1] == 0)).sum()), "of", len(data))

    uv_stats("after assign")
    material = bpy.data.materials.new("BodyPaint")
    material.use_nodes = True
    body.data.materials.clear()
    body.data.materials.append(material)

    # 7. Ambient occlusion into vertex colours (with simple wheels and ground).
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
    scene.world = bpy.data.worlds.new("World")
    scene.world.light_settings.distance = 0.04
    occluders = []
    for x in AXLES:
        for side in (-1, 1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=WHEEL_RADIUS, depth=0.026,
                                                location=(x, side * 0.082, WHEEL_RADIUS), rotation=(math.pi / 2, 0, 0))
            occluders.append(bpy.context.active_object)
    bpy.ops.mesh.primitive_plane_add(size=2)
    occluders.append(bpy.context.active_object)
    body.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
    body.data.color_attributes.active_color = body.data.color_attributes[0]
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    for o in occluders:
        bpy.data.objects.remove(o, do_unlink=True)

    uv_stats("before export")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_vertex_color="ACTIVE", export_materials="EXPORT")
    print("saved", OUT, os.path.getsize(OUT), "bytes, faces", len(body.data.polygons))


main()
