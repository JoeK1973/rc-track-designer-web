# Converts the Tripo-made touring car (the blue and white #22) for both sims:
# decimates it, takes out its wheels (the sims fit their own wheel model at
# the WheelFR/FL/RR/RL pivots this leaves), scales it so the axles match the
# physics wheelbase, turns it to +x forward / +y up / +z right (glTF), shrinks
# the textures and bakes hue-shifted base colours for the other liveries.
#   blender -b --python tools/blender/convert_touring_car.py -- source.glb out_dir [faces]
# Writes out_dir/touring_car.glb (-> public/models/, the game's assets/models/)
# and out_dir/livery/touring_<id>.jpg (-> public/models/livery/, the game's
# assets/textures/livery/). The source GLB (~150 MB) is not in the repo.
import bpy, bmesh, sys, math, os
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
src, out = args[0], args[1]
TARGET_FACES = int(args[2]) if len(args) > 2 else 120000
TEX = 2048
CAR_A, CAR_B = 0.13, 0.127

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
obj = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

faces0 = len(obj.data.polygons)
mod = obj.modifiers.new("dec", "DECIMATE")
mod.ratio = TARGET_FACES / faces0
mod.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier=mod.name)
print("FACES", faces0, "->", len(obj.data.polygons))

# --- find the wheels (Blender frame: front -Y, up +Z) ----------------------------
co = np.empty(len(obj.data.vertices) * 3)
obj.data.vertices.foreach_get("co", co)
co = co.reshape(-1, 3)
wheels = {}
for name, sx, yg in [("FR", -1, -0.236), ("FL", 1, -0.236), ("RR", -1, 0.333), ("RL", 1, 0.333)]:
    # The car faces -Y, so its right is -X.
    # Only the tyres reach the floor: fit the circle from chords near the bottom.
    m = (sx * co[:, 0] > 0.15) & (np.abs(co[:, 1] - yg) < 0.12)
    p = co[m]
    zmin_w = p[:, 2].min()
    rs = []
    for h in (0.004, 0.008, 0.012, 0.016):
        band = p[p[:, 2] < zmin_w + h]
        c = (band[:, 1].max() - band[:, 1].min()) / 2
        rs.append((c * c + h * h) / (2 * h))
        if h == 0.008:
            yc = (band[:, 1].max() + band[:, 1].min()) / 2
    r = float(np.median(rs))
    zc = zmin_w + r
    p = p[np.hypot(p[:, 1] - yc, p[:, 2] - zc) < r * 1.03]
    print("  radii", ["%.4f" % v for v in rs])
    outer = (sx * p[:, 0]).max()
    d = np.hypot(co[:, 1] - yc, co[:, 2] - zc)
    inside = (d < r * 1.03) & (sx * co[:, 0] > outer - 0.09) & (sx * co[:, 0] <= outer + 0.001)
    q = co[inside]
    inner = (sx * q[:, 0]).min()
    wheels[name] = dict(sx=sx, yc=yc, zc=zc, r=r, outer=outer, inner=inner, mask=inside)
    print("WHEEL", name, "y=%.4f z=%.4f r=%.4f x=%.4f..%.4f verts=%d" % (yc, zc, r, inner, outer, inside.sum()))

# --- take them out: the sims fit their own wheel model at these pivots ------
bpy.context.view_layer.objects.active = obj
bpy.ops.object.mode_set(mode="EDIT")
bm = bmesh.from_edit_mesh(obj.data)
for name, w in wheels.items():
    sx, yc, zc, r, outer = w["sx"], w["yc"], w["zc"], w["r"], w["outer"]
    def cyl(v):
        x, y, z = v.co
        return math.hypot(y - yc, z - zc) < r * 1.05 and outer - 0.15 < sx * x <= outer + 0.001
    junk = [f for f in bm.faces if any(cyl(v) for v in f.verts)]
    bmesh.ops.delete(bm, geom=junk, context="FACES")
    print("REMOVED", name, len(junk))
# loose scraps left behind
bm.verts.ensure_lookup_table()
bmesh.update_edit_mesh(obj.data)
bpy.ops.mesh.select_all(action="DESELECT")
bpy.ops.mesh.select_loose()
bpy.ops.mesh.delete(type="VERT")
bpy.ops.object.mode_set(mode="OBJECT")
obj.name = "Body"
parts = {}
for name in wheels:
    e = bpy.data.objects.new("Wheel" + name, None)
    bpy.context.scene.collection.objects.link(e)
    parts[name] = e

# --- scale, turn, place ------------------------------------------------------------
wb = ((wheels["RL"]["yc"] + wheels["RR"]["yc"]) - (wheels["FL"]["yc"] + wheels["FR"]["yc"])) / 2
s = (CAR_A + CAR_B) / wb
yf = (wheels["FL"]["yc"] + wheels["FR"]["yc"]) / 2
zmin = min(w["zc"] - w["r"] for w in wheels.values())
# B'x = -by (forward), B'y = bx; glTF export: x = B'x, y = B'z, z = -B'y = -bx (right).
M = Matrix.Translation((CAR_A, 0, -zmin * s)) @ Matrix.Rotation(math.radians(90), 4, "Z") @ Matrix.Translation((0, -yf * s, 0)) @ Matrix.Scale(s, 4)
for o in [obj]:
    o.matrix_world = M @ o.matrix_world
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
print("SCALE", s, "length", obj.dimensions)

for name, o in parts.items():
    w = wheels[name]
    c = M @ Vector((w["sx"] * (w["outer"] - 0.03), w["yc"], w["zc"]))
    o.location = c
    print("PIVOT", name, "gltf x=%.4f y=%.4f z=%.4f r=%.4f" % (c.x, c.z, -c.y, w["r"] * s))

# --- textures -----------------------------------------------------------------------
for img in bpy.data.images:
    if img.size[0] > TEX:
        img.scale(TEX, TEX)
base = [i for i in bpy.data.images if "basecolor" in i.name][0]
px = np.array(base.pixels[:], dtype=np.float32).reshape(-1, 4)

def hue_shift(rgb, deg, sat_scale=1.0, val_scale=1.0):
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    mx = rgb.max(1); mn = rgb.min(1); d = mx - mn
    h = np.zeros_like(mx)
    nz = d > 1e-6
    rm = nz & (mx == r); gm = nz & (mx == g) & ~rm; bm = nz & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    h = h * 60
    sat = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    # only the paint: saturated blue-ish pixels move
    w = np.clip((sat - 0.18) / 0.2, 0, 1) * np.clip(1 - np.abs(((h - 215 + 180) % 360) - 180) / 60, 0, 1)
    h2 = (h + deg * w) % 360
    s2 = np.clip(sat * (1 + (sat_scale - 1) * w), 0, 1)
    v2 = np.clip(mx * (1 + (val_scale - 1) * w), 0, 1)
    c = v2 * s2
    hp = h2 / 60
    x = c * (1 - np.abs(hp % 2 - 1))
    z = np.zeros_like(c)
    i = np.floor(hp).astype(int) % 6
    out_ = np.stack([np.select([i == k for k in range(6)], v) for v in (
        [c, x, z, z, x, c], [x, c, c, x, z, z], [z, z, x, c, c, x])], 1)
    return out_ + (v2 - c)[:, None]

def strip_icc_bytes(b):
    """Drops a JPEG's ICC profile (APP2): Godot's JPEG loader rejects it."""
    import struct
    out_ = bytearray(b[:2])
    i = 2
    while i < len(b):
        marker = b[i + 1]
        if marker == 0xDA: # start of scan: the rest is image data
            out_ += b[i:]
            break
        length = struct.unpack(">H", b[i + 2:i + 4])[0]
        if marker != 0xE2:
            out_ += b[i:i + 2 + length]
        i += 2 + length
    return bytes(out_)


def strip_icc(path):
    b = open(path, "rb").read()
    open(path, "wb").write(strip_icc_bytes(b))


def strip_glb_icc(path):
    """The same for the JPEGs inside a GLB (rebuilds its binary chunk)."""
    import json, struct
    b = open(path, "rb").read()
    jlen = struct.unpack("<I", b[12:16])[0]
    doc = json.loads(b[20:20 + jlen])
    blen = struct.unpack("<I", b[20 + jlen:24 + jlen])[0]
    binary = b[28 + jlen:28 + jlen + blen]
    images = {img["bufferView"] for img in doc.get("images", []) if img.get("mimeType") == "image/jpeg"}
    out_ = bytearray()
    for i, view in enumerate(doc["bufferViews"]):
        data = binary[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]
        if i in images:
            data = strip_icc_bytes(data)
        while len(out_) % 4:
            out_ += b"\x00"
        view["byteOffset"] = len(out_)
        view["byteLength"] = len(data)
        out_ += data
    while len(out_) % 4:
        out_ += b"\x00"
    doc["buffers"][0]["byteLength"] = len(out_)
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out_))
    glb += struct.pack("<I", len(js)) + b"JSON" + js + struct.pack("<I", len(out_)) + b"BIN\x00" + bytes(out_)
    open(path, "wb").write(glb)


liveries = {"venom": (125 - 215, 1.0, 1.0), "scarlet": (358 - 215, 1.05, 1.0), "sunburst": (46 - 215, 1.2, 1.75), "silver": (0, 0.08, 1.45)}
os.makedirs(out + "/livery", exist_ok=True)
for lid, (deg, ss, vs) in liveries.items():
    # Blender stores linear pixels for sRGB images? base.pixels are in the image's colour space values
    rgb = hue_shift(px[:, :3].copy(), deg, ss, vs)
    img = bpy.data.images.new("touring_" + lid, TEX, TEX)
    img.pixels = np.concatenate([rgb, px[:, 3:4]], 1).ravel().tolist()
    img.filepath_raw = out + "/livery/touring_%s.jpg" % lid
    img.file_format = "JPEG"
    img.save(quality=85)
    strip_icc(img.filepath_raw)
    print("LIVERY", lid)

for img in bpy.data.images:
    for key, short in (("basecolor", "touring_body"), ("_rm", "touring_rm"), ("normal", "touring_normal")):
        if key in img.name:
            img.name = short
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=out + "/touring_car.glb", export_format="GLB", use_selection=True,
    export_image_format="JPEG", export_jpeg_quality=88, export_apply=True, export_yup=True)
strip_glb_icc(out + "/touring_car.glb")
bpy.ops.wm.save_as_mainfile(filepath=out + "/touring_car.blend")
