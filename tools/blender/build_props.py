"""Builds the pit area and rostrum props for the driving simulator's hall.

Run headless from the project root:
  blender -b --factory-startup --python tools/blender/build_props.py

Writes public/models/props.glb with these objects (sim frame: +y up,
metres; each centred on its own origin, standing on y = 0):
  PitA, PitB    - folding pit table with kit on it and a chair. The table
                  runs along x; the chair side is +z.
  RostrumBay    - 1.3 m deep (x, +x faces the track) by 1.5 m long (z)
                  section of aluminium staging, deck 1.0 m up, with handrails.
  RostrumSteps  - staircase up to the deck, rising towards -z.
Ambient occlusion is baked into vertex colours.
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "props.glb")

DECK = 1.0  # rostrum deck height
RAIL = 1.0  # handrail height above the deck
BAY_LEN = 1.5
BAY_DEPTH = 1.3


def sim(x, y, z):
    return Vector((x, -z, y))


# Start from an empty scene before any materials are created.
bpy.ops.wm.read_factory_settings(use_empty=True)
_materials = {}


def mat(name, colour, roughness, metallic=0.0, emission=None):
    if name in _materials:
        return _materials[name]
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    _materials[name] = material
    return material


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def box(size, centre, material, bevel=0.004, rot_x=0.0):
    mesh = bpy.data.meshes.new("Box")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))
    bm.to_mesh(mesh)
    bm.free()
    obj = link(bpy.data.objects.new("Box", mesh))
    obj.location = sim(*centre)
    obj.rotation_euler = (0, 0, 0)
    if rot_x:
        # Tilt about the sim x axis (positive = top towards -z).
        obj.rotation_euler = (rot_x, 0, 0)
    obj.data.materials.append(material)
    if bevel:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
    return obj


def tube(radius, a, b, material, vertices=12):
    pa, pb = sim(*a), sim(*b)
    direction = pb - pa
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=direction.length, location=(pa + pb) / 2)
    obj = bpy.context.active_object
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(direction.normalized())
    obj.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return obj


def torus(major, minor, centre, material, axis="y"):
    rotation = {"y": (0, 0, 0), "x": (0, math.pi / 2, 0), "z": (math.pi / 2, 0, 0)}[axis]
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, location=sim(*centre), rotation=rotation,
                                     major_segments=24, minor_segments=8)
    obj = bpy.context.active_object
    obj.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return obj


def curve(points, radius, material):
    data = bpy.data.curves.new("Lead", "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = radius
    data.bevel_resolution = 2
    spline = data.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for point, co in zip(spline.bezier_points, points):
        point.co = sim(*co)
        point.handle_left_type = point.handle_right_type = "AUTO"
    obj = link(bpy.data.objects.new("Lead", data))
    obj.data.materials.append(material)
    return obj


def join(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        if obj.type == "CURVE":
            bpy.ops.object.convert(target="MESH")
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    return joined


# --------------------------------------------------------------------------
# Materials
# --------------------------------------------------------------------------

LAMINATE = mat("Laminate", (0.72, 0.72, 0.68), 0.45)
EDGE = mat("TableEdge", (0.08, 0.08, 0.09), 0.5)
STEEL = mat("Steel", (0.7, 0.72, 0.75), 0.35, 1.0)
ALU = mat("Aluminium", (0.9, 0.91, 0.93), 0.32, 1.0)
BLACK = mat("BlackPlastic", (0.025, 0.025, 0.028), 0.55)
MAT = mat("PitMat", (0.06, 0.07, 0.08), 0.9)
RUBBER = mat("Rubber", (0.02, 0.02, 0.02), 0.8)
WHITE = mat("WhitePlastic", (0.8, 0.8, 0.78), 0.4)
SCREEN = mat("Screen", (0.02, 0.05, 0.1), 0.15, emission=(0.05, 0.22, 0.45))
DECKBOARD = mat("Deck", (0.07, 0.07, 0.075), 0.92)
TOEBOARD = mat("ToeBoard", (0.85, 0.72, 0.1), 0.6)
CHAIR_BLUE = mat("ChairBlue", (0.05, 0.12, 0.35), 0.5)
CHAIR_GREY = mat("ChairGrey", (0.25, 0.27, 0.3), 0.5)
TOOLBOX = [mat("ToolboxRed", (0.6, 0.05, 0.05), 0.4), mat("ToolboxBlue", (0.04, 0.15, 0.55), 0.4),
           mat("ToolboxOrange", (0.85, 0.32, 0.02), 0.4), mat("ToolboxGreen", (0.05, 0.4, 0.12), 0.45)]
HANDLE_COLOURS = [mat("Handle1", (0.75, 0.05, 0.05), 0.4), mat("Handle2", (0.05, 0.35, 0.8), 0.4),
                  mat("Handle3", (0.9, 0.6, 0.05), 0.4), mat("Handle4", (0.1, 0.6, 0.2), 0.4)]


# --------------------------------------------------------------------------
# Pit set-ups
# --------------------------------------------------------------------------

TOP_Y = 0.74


def table(parts):
    parts.append(box((1.8, 0.03, 0.75), (0, TOP_Y - 0.015, 0), LAMINATE, bevel=0.006))
    parts.append(box((1.81, 0.012, 0.76), (0, TOP_Y - 0.034, 0), EDGE, bevel=0.002))
    for x in (-0.72, 0.72):
        for z in (-0.3, 0.3):
            parts.append(tube(0.013, (x, 0.012, z), (x, TOP_Y - 0.04, z), STEEL))
            parts.append(box((0.03, 0.012, 0.03), (x, 0.006, z), RUBBER, bevel=0.003))
        parts.append(tube(0.009, (x, 0.12, -0.3), (x, 0.12, 0.3), STEEL))
        parts.append(tube(0.009, (x, TOP_Y - 0.06, -0.3), (x, TOP_Y - 0.06, 0.3), STEEL))
    parts.append(tube(0.008, (-0.72, TOP_Y - 0.06, -0.28), (0.72, TOP_Y - 0.06, -0.28), STEEL))
    # Pit mat on the working area.
    parts.append(box((0.9, 0.004, 0.5), (0.25, TOP_Y + 0.002, 0.08), MAT, bevel=0.002))


def toolbox(parts, x, z, colour, width=0.42, height=0.2, depth=0.26, angle=0.0):
    y0 = TOP_Y
    parts.append(box((width, height * 0.72, depth), (x, y0 + height * 0.36, z), BLACK, bevel=0.01))
    parts.append(box((width + 0.006, height * 0.3, depth + 0.006), (x, y0 + height * 0.86, z), colour, bevel=0.012))
    # Handle and latches.
    parts.append(tube(0.007, (x - width * 0.22, y0 + height + 0.002, z), (x - width * 0.22, y0 + height + 0.03, z), BLACK))
    parts.append(tube(0.007, (x + width * 0.22, y0 + height + 0.002, z), (x + width * 0.22, y0 + height + 0.03, z), BLACK))
    parts.append(tube(0.009, (x - width * 0.23, y0 + height + 0.03, z), (x + width * 0.23, y0 + height + 0.03, z), BLACK))
    for lx in (-width * 0.3, width * 0.3):
        parts.append(box((0.03, 0.025, 0.006), (x + lx, y0 + height * 0.72, z + depth / 2 + 0.004), STEEL, bevel=0.002))


def driver_stand(parts, x, z):
    parts.append(box((0.16, 0.035, 0.07), (x, TOP_Y + 0.0175, z), ALU, bevel=0.004))
    for i in range(6):
        hx = x - 0.065 + i * 0.026
        colour = HANDLE_COLOURS[i % len(HANDLE_COLOURS)]
        parts.append(tube(0.009, (hx, TOP_Y + 0.035, z), (hx, TOP_Y + 0.1, z), colour, vertices=8))
        parts.append(tube(0.0025, (hx, TOP_Y + 0.1, z), (hx, TOP_Y + 0.16, z), STEEL, vertices=6))


def charger(parts, x, z):
    parts.append(box((0.17, 0.075, 0.13), (x, TOP_Y + 0.0375, z), BLACK, bevel=0.006))
    parts.append(box((0.08, 0.04, 0.004), (x - 0.025, TOP_Y + 0.045, z + 0.066), SCREEN, bevel=0.0))
    for i, colour in enumerate((mat("LeadRed", (0.7, 0.02, 0.02), 0.5), BLACK)):
        parts.append(curve([(x + 0.05 + i * 0.012, TOP_Y + 0.03, z + 0.065), (x + 0.1, TOP_Y + 0.01, z + 0.14),
                            (x + 0.22, TOP_Y + 0.006, z + 0.12)], 0.0025, colour))
    # Battery on the end of the leads.
    parts.append(box((0.138, 0.024, 0.047), (x + 0.27, TOP_Y + 0.012, z + 0.12), mat("BatteryCase", (0.05, 0.05, 0.06), 0.3), bevel=0.003))


def laptop(parts, x, z):
    parts.append(box((0.33, 0.018, 0.23), (x, TOP_Y + 0.009, z), CHAIR_GREY, bevel=0.004))
    lid = box((0.33, 0.22, 0.008), (x, TOP_Y + 0.11, z - 0.13), CHAIR_GREY, bevel=0.003, rot_x=-0.25)
    parts.append(lid)
    screen = box((0.3, 0.19, 0.002), (x, TOP_Y + 0.11, z - 0.125), SCREEN, bevel=0.0, rot_x=-0.25)
    parts.append(screen)


def car_stand(parts, x, z):
    parts.append(tube(0.06, (x, TOP_Y, z), (x, TOP_Y + 0.006, z), BLACK, vertices=24))
    parts.append(tube(0.012, (x, TOP_Y + 0.006, z), (x, TOP_Y + 0.07, z), ALU))
    parts.append(box((0.36, 0.004, 0.15), (x, TOP_Y + 0.072, z), mat("ChassisCarbon", (0.02, 0.02, 0.024), 0.35, 0.2), bevel=0.001))
    for wx in (-0.13, 0.13):
        for wz in (-0.075, 0.075):
            parts.append(tube(0.032, (x + wx, TOP_Y + 0.08, z + wz - 0.013), (x + wx, TOP_Y + 0.08, z + wz + 0.013), RUBBER, vertices=20))
            parts.append(tube(0.024, (x + wx, TOP_Y + 0.08, z + wz + 0.012 * (1 if wz > 0 else -1)),
                              (x + wx, TOP_Y + 0.08, z + wz + 0.0135 * (1 if wz > 0 else -1)), WHITE, vertices=20))


def chair(parts, x, z, colour, facing=1):
    seat_y = 0.45
    parts.append(box((0.44, 0.03, 0.42), (x, seat_y, z), colour, bevel=0.012))
    back_z = z + facing * 0.2
    parts.append(box((0.44, 0.3, 0.025), (x, seat_y + 0.25, back_z + facing * 0.02), colour, bevel=0.01, rot_x=0.12 * facing))
    for lx in (-0.19, 0.19):
        parts.append(tube(0.009, (lx + x, 0.0, z - facing * 0.18), (lx + x, seat_y - 0.015, z - facing * 0.16), STEEL))
        parts.append(tube(0.009, (lx + x, 0.0, z + facing * 0.2), (lx + x, seat_y + 0.38, back_z + facing * 0.04), STEEL))


def pit(name, colour_index, layout):
    parts = []
    table(parts)
    colour = TOOLBOX[colour_index % len(TOOLBOX)]
    if layout == 0:
        toolbox(parts, -0.6, -0.12, colour)
        driver_stand(parts, -0.15, -0.22)
        charger(parts, 0.05, -0.2)
        car_stand(parts, 0.45, 0.12)
        chair(parts, 0.1, 0.62, CHAIR_BLUE)
    else:
        toolbox(parts, 0.55, -0.15, colour, width=0.5, height=0.26, depth=0.3)
        laptop(parts, -0.45, 0.0)
        charger(parts, -0.05, -0.22)
        driver_stand(parts, 0.15, 0.15)
        chair(parts, -0.2, 0.62, CHAIR_GREY)
    return join(name, [p for p in parts if p is not None])


# --------------------------------------------------------------------------
# Rostrum
# --------------------------------------------------------------------------

def rostrum_bay():
    parts = []
    hx, hz = BAY_DEPTH / 2 - 0.05, BAY_LEN / 2
    # Deck board with aluminium edge trim.
    parts.append(box((BAY_DEPTH, 0.03, BAY_LEN - 0.01), (0, DECK - 0.015, 0), DECKBOARD, bevel=0.003))
    for x in (-BAY_DEPTH / 2, BAY_DEPTH / 2):
        parts.append(box((0.03, 0.05, BAY_LEN), (x, DECK - 0.025, 0), ALU, bevel=0.003))
    # Legs with base plates and couplers.
    for x in (-hx, hx):
        for z in (-hz + 0.03, hz - 0.03):
            parts.append(tube(0.024, (x, 0.01, z), (x, DECK - 0.05, z), ALU, vertices=16))
            parts.append(box((0.12, 0.01, 0.12), (x, 0.005, z), STEEL, bevel=0.002))
            for y in (0.2, DECK - 0.12):
                parts.append(tube(0.032, (x, y - 0.03, z), (x, y + 0.03, z), STEEL, vertices=12))
        # Ledgers and a diagonal brace along each long side.
        parts.append(tube(0.02, (x, 0.2, -hz + 0.03), (x, 0.2, hz - 0.03), ALU))
        parts.append(tube(0.02, (x, DECK - 0.12, -hz + 0.03), (x, DECK - 0.12, hz - 0.03), ALU))
        parts.append(tube(0.018, (x, 0.2, -hz + 0.03), (x, DECK - 0.12, hz - 0.03), ALU))
    # Cross ledger at one end of the bay.
    parts.append(tube(0.02, (-hx, 0.2, -hz + 0.03), (hx, 0.2, -hz + 0.03), ALU))
    parts.append(tube(0.018, (-hx, 0.2, -hz + 0.03), (hx, DECK - 0.12, -hz + 0.03), ALU))
    # Handrails: front (track side, +x) and back.
    for x in (BAY_DEPTH / 2 - 0.02, -BAY_DEPTH / 2 + 0.02):
        for z in (-hz + 0.03, hz - 0.03):
            parts.append(tube(0.022, (x, DECK, z), (x, DECK + RAIL, z), ALU, vertices=14))
        for h in (0.5, RAIL):
            parts.append(tube(0.022, (x, DECK + h, -hz), (x, DECK + h, hz), ALU, vertices=14))
        # Toe board.
        parts.append(box((0.02, 0.15, BAY_LEN), (x - 0.02 * (1 if x > 0 else -1), DECK + 0.075, 0), TOEBOARD, bevel=0.002))
    return join("RostrumBay", parts)


def rostrum_steps():
    parts = []
    steps = 5
    run = 1.2
    width = 0.8
    rise = DECK / steps
    for i in range(steps):
        y = (i + 1) * rise
        z = -(run - (i + 0.5) * run / steps)
        parts.append(box((width, 0.03, run / steps + 0.03), (0, y - 0.015, z), DECKBOARD, bevel=0.003))
        parts.append(box((width + 0.01, 0.02, 0.02), (0, y - 0.01, z + run / steps / 2), ALU, bevel=0.002))
    for x in (-width / 2 - 0.02, width / 2 + 0.02):
        # Stringers.
        parts.append(tube(0.02, (x, 0.0, -run), (x, DECK, 0.0), ALU))
        parts.append(tube(0.022, (x, 0.0, -run), (x, 0.9, -run), ALU))
        parts.append(tube(0.022, (x, 0.9, -run), (x, DECK + 0.9, 0.0), ALU))
    return join("RostrumSteps", parts)


# --------------------------------------------------------------------------
# AO bake into vertex colours
# --------------------------------------------------------------------------

def bake_ao(target, distance, ground):
    scene = bpy.context.scene
    scene.world.light_settings.distance = distance
    if not target.data.color_attributes:
        target.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
    target.data.color_attributes.active_color = target.data.color_attributes[0]
    for obj in scene.objects:
        obj.hide_render = obj not in (target, ground)
    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    for obj in scene.objects:
        obj.hide_render = False


def main():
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
    scene.cycles.samples = 64
    scene.world = bpy.data.worlds.new("World")
    random.seed(3)

    objects = [pit("PitA", 0, 0), pit("PitB", 1, 1), rostrum_bay(), rostrum_steps()]
    ground = link(bpy.data.objects.new("Ground", bpy.data.meshes.new("Ground")))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=4.0)
    bm.to_mesh(ground.data)
    bm.free()
    # Short AO distance: contact shading only, so thin tubes under the deck
    # don't go black.
    for obj in objects:
        bake_ao(obj, 0.06 if obj.name.startswith("Rostrum") else 0.1, ground)
    bpy.data.objects.remove(ground, do_unlink=True)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_vertex_color="ACTIVE",
        export_materials="EXPORT",
    )
    print("saved", OUT, os.path.getsize(OUT), "bytes")


main()
