"""
SEKTÖR-7 — Özgün 1. Şahıs Pompalı Tüfek, Anatomik Eldivenli Eller ve İskelet Üretici (v2)
Blender 5.2+ için tekrarlanabilir BMesh + Armature + PBR (disk+pack) + GLB dışa aktarım betiği.

Eksen kuralı (Blender -> Three.js glTF export_yup=True):
  Blender +X (sağ)   -> Three.js +X (sağ)
  Blender +Y (ileri) -> Three.js -Z (namlu ileri)
  Blender +Z (yukarı)-> Three.js +Y (yukarı)
"""
import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

PROJECT_ROOT = r"C:\KARANTİNA 03\SEKTOR-7"
BLEND_DIR = os.path.join(PROJECT_ROOT, "assets-source", "blender")
TEX_DIR = os.path.join(BLEND_DIR, "textures")
BLEND_OUT = os.path.join(BLEND_DIR, "S7_Shotgun_FPS.blend")
GLB_OUT = os.path.join(PROJECT_ROOT, "public", "models", "fps", "s7-shotgun.glb")
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)

# 1) Kullanıcının mevcut sahnesini (Cube, Light, Camera) koru; eski S7_* nesnelerini temizleyip S7_FPS_Scene oluştur
SCENE_NAME = "S7_FPS_Scene"
if SCENE_NAME in bpy.data.scenes:
    bpy.data.scenes.remove(bpy.data.scenes[SCENE_NAME], do_unlink=True)
for col_old in list(bpy.data.collections):
    if col_old.name.startswith("S7_FPS"):
        bpy.data.collections.remove(col_old)
for obj_old in list(bpy.data.objects):
    if obj_old.name.startswith("S7_"):
        bpy.data.objects.remove(obj_old, do_unlink=True)
for m_old in list(bpy.data.meshes):
    if m_old.users == 0 and m_old.name.startswith("S7_"):
        bpy.data.meshes.remove(m_old)
for a_old in list(bpy.data.armatures):
    if a_old.users == 0 and a_old.name.startswith("S7_"):
        bpy.data.armatures.remove(a_old)
for c_old in list(bpy.data.cameras):
    if c_old.users == 0 and c_old.name.startswith("S7_"):
        bpy.data.cameras.remove(c_old)

scene = bpy.data.scenes.new(SCENE_NAME)
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
bpy.context.window.scene = scene

col = bpy.data.collections.new("S7_FPS")
scene.collection.children.link(col)

def link_obj(obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj

def smooth_mesh(obj):
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()

def add_bevel_and_normals(obj, width=0.0020, segs=2):
    bev = obj.modifiers.new("Bevel", 'BEVEL')
    bev.width = width
    bev.segments = segs
    bev.limit_method = 'ANGLE'
    bev.angle_limit = math.radians(32)
    bev.harden_normals = False
    wn = obj.modifiers.new("WeightedNormal", 'WEIGHTED_NORMAL')
    wn.keep_sharp = False
    smooth_mesh(obj)

def auto_uv_box(obj, scale=2.5):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for l in f.loops:
            co = l.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            l[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()

# 2) Gerçek Disk PNG + Paketli PBR Dokuları (GLB'ye ve .blend'e eksiksiz aktarılır)
def make_image(name, size, pixel_fn, is_data=False):
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    img = bpy.data.images.new(name, width=size, height=size, alpha=False, float_buffer=False)
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            r, g, b = pixel_fn(u, v)
            i = (y * size + x) * 4
            pixels[i] = max(0.0, min(1.0, r))
            pixels[i + 1] = max(0.0, min(1.0, g))
            pixels[i + 2] = max(0.0, min(1.0, b))
            pixels[i + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.update()
    tex_path = os.path.join(TEX_DIR, f"{name}.png")
    img.filepath_raw = tex_path
    img.file_format = 'PNG'
    img.save()
    img.reload()
    if is_data:
        try:
            img.colorspace_settings.name = 'Non-Color'
        except Exception:
            pass
    img.pack()
    return img

def hnoise(u, v, s=1.0):
    return math.sin(u * 37.3 * s + math.cos(v * 29.1 * s) * 1.7) * 0.5 + 0.5

def make_pbr_mat(name, base_img, rough_img, normal_img, base_color=(0.3, 0.3, 0.3, 1.0), metallic=0.0, rough_val=0.5, norm_str=0.35):
    if name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[name])
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = base_color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = rough_val

    if base_img:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = base_img
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if rough_img:
        rtex = nt.nodes.new('ShaderNodeTexImage')
        rtex.image = rough_img
        nt.links.new(rtex.outputs['Color'], bsdf.inputs['Roughness'])
    if normal_img:
        ntex = nt.nodes.new('ShaderNodeTexImage')
        ntex.image = normal_img
        nmap = nt.nodes.new('ShaderNodeNormalMap')
        nmap.inputs['Strength'].default_value = norm_str
        nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    return mat

# Fırçalanmış koyu grafit işlenmiş çelik + kontrollü kenar aşınması (ızgarasız ince yönlü fırça izi, 256px)
def brush_grain(u, v):
    return (
        math.sin(v * 340.0 + math.sin(u * 11.0) * 0.4) * 0.45 +
        math.sin(v * 790.0 + u * 3.0) * 0.30 +
        math.sin(u * 13.0 + v * 7.0) * 0.25
    )

steel_col = make_image("S7_Steel_Col", 256, lambda u, v: (
    lambda b, w: (b * 0.94 + w, b * 0.98 + w, b * 1.03 + w)
)(
    0.16 + brush_grain(u, v) * 0.016,
    (0.08 if (min(u, 1 - u) < 0.025 or min(v, 1 - v) < 0.025) and (math.sin(u * 23.0 + v * 31.0) > 0.2) else 0.0)
))
steel_rou = make_image("S7_Steel_Rough", 256, lambda u, v: (
    (0.38 + brush_grain(u, v) * 0.06 - (0.08 if (min(u, 1 - u) < 0.025 or min(v, 1 - v) < 0.025) else 0.0),) * 3
), is_data=True)
steel_nor = make_image("S7_Steel_Nor", 256, lambda u, v: (
    0.5 + math.sin(u * 17.0 + v * 9.0) * 0.015,
    0.5 + math.sin(v * 340.0) * 0.035,
    1.0
), is_data=True)

# Antrasit mat polimer + mikro pütür (128px)
poly_col = make_image("S7_Poly_Col", 128, lambda u, v: (
    (0.105 + (hnoise(u, v, 9.0) - 0.5) * 0.022,) * 3
))
poly_rou = make_image("S7_Poly_Rough", 128, lambda u, v: (
    (0.78 + (hnoise(u, v, 11.0) - 0.5) * 0.08,) * 3
), is_data=True)
poly_nor = make_image("S7_Poly_Nor", 128, lambda u, v: (
    0.5 + (hnoise(u, v, 14.0) - 0.5) * 0.10,
    0.5 + (hnoise(v, u, 14.0) - 0.5) * 0.10,
    1.0
), is_data=True)

# Eldiven kumaşı (koyu zeytin/füme örgü, mat roughness 0.88)
glove_col = make_image("S7_Glove_Col", 256, lambda u, v: (
    lambda w, m: (0.145 * w + m, 0.158 * w + m, 0.132 * w + m)
)(
    0.93 + (math.sin(u * 120.0) * math.sin(v * 120.0)) * 0.06,
    (hnoise(u, v, 3.5) - 0.5) * 0.022
))
glove_rou = make_image("S7_Glove_Rough", 256, lambda u, v: (
    (0.89 + (hnoise(u, v, 5.0) - 0.5) * 0.06,) * 3
), is_data=True)
glove_nor = make_image("S7_Glove_Nor", 256, lambda u, v: (
    0.5 + math.sin(u * 120.0) * 0.07,
    0.5 + math.sin(v * 120.0) * 0.07,
    1.0
), is_data=True)

# Kumaş ön kol (koyu füme-zeytin taktik ceket kumaşı, çok mat)
sleeve_col = make_image("S7_Sleeve_Col", 256, lambda u, v: (
    lambda w: (0.115 * w, 0.132 * w, 0.125 * w)
)(0.92 + (math.sin(u * 85.0) * math.sin(v * 85.0)) * 0.05 + (hnoise(u, v, 2.5) - 0.5) * 0.09))

# S7 envanter işaretli yan plaka dokusu (128px)
def s7_badge_px(u, v):
    bg = (0.13, 0.14, 0.15)
    amb = (0.88, 0.52, 0.10)
    if u < 0.06 or u > 0.94 or v < 0.12 or v > 0.88:
        return (0.22, 0.24, 0.26)
    in_s = (
        (0.18 <= u <= 0.45 and (0.68 <= v <= 0.76 or 0.46 <= v <= 0.54 or 0.24 <= v <= 0.32)) or
        (0.18 <= u <= 0.25 and 0.46 <= v <= 0.76) or
        (0.38 <= u <= 0.45 and 0.24 <= v <= 0.54)
    )
    in_7 = (
        (0.54 <= u <= 0.82 and 0.68 <= v <= 0.76) or
        (0.24 <= v <= 0.76 and abs(u - (0.58 + (v - 0.24) * 0.42)) < 0.045)
    )
    return amb if (in_s or in_7) else bg

s7_col = make_image("S7_Mark_Col", 128, s7_badge_px)

mat_steel = make_pbr_mat("Mat_S7_Steel", steel_col, steel_rou, steel_nor, metallic=0.82, rough_val=0.38, norm_str=0.25)
mat_alloy = make_pbr_mat("Mat_S7_Alloy", steel_col, steel_rou, steel_nor, base_color=(0.14, 0.16, 0.18, 1.0), metallic=0.64, rough_val=0.46, norm_str=0.22)
mat_poly = make_pbr_mat("Mat_S7_Polymer", poly_col, poly_rou, poly_nor, metallic=0.04, rough_val=0.78, norm_str=0.28)
mat_rubber = make_pbr_mat("Mat_S7_Rubber", None, poly_rou, poly_nor, base_color=(0.016, 0.018, 0.020, 1.0), metallic=0.0, rough_val=0.88, norm_str=0.30)
mat_glove = make_pbr_mat("Mat_S7_Glove", glove_col, glove_rou, glove_nor, metallic=0.0, rough_val=0.89, norm_str=0.32)
mat_glove_pad = make_pbr_mat("Mat_S7_GlovePad", None, poly_rou, poly_nor, base_color=(0.024, 0.026, 0.028, 1.0), metallic=0.04, rough_val=0.76, norm_str=0.24)
mat_sleeve = make_pbr_mat("Mat_S7_Sleeve", sleeve_col, glove_rou, glove_nor, metallic=0.0, rough_val=0.92, norm_str=0.30)
mat_shell_red = make_pbr_mat("Mat_S7_ShellBurgundy", None, None, None, base_color=(0.24, 0.032, 0.036, 1.0), metallic=0.04, rough_val=0.48)
mat_brass = make_pbr_mat("Mat_S7_Brass", None, steel_rou, None, base_color=(0.56, 0.43, 0.18, 1.0), metallic=0.85, rough_val=0.40)
mat_amber = make_pbr_mat("Mat_S7_Amber", None, None, None, base_color=(0.95, 0.45, 0.06, 1.0), metallic=0.0, rough_val=0.25)
bsdf_amb = next(n for n in mat_amber.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
if 'Emission Color' in bsdf_amb.inputs:
    bsdf_amb.inputs['Emission Color'].default_value = (1.0, 0.42, 0.05, 1.0)
    bsdf_amb.inputs['Emission Strength'].default_value = 2.4
mat_s7_mark = make_pbr_mat("Mat_S7_Mark", s7_col, steel_rou, None, metallic=0.45, rough_val=0.44)

# 3) Kök hiyerarşi
root = bpy.data.objects.new("S7_Shotgun_Root", None)
link_obj(root)

# ---- 3A. Ana Alıcı Gövde ----
def build_receiver():
    mesh = bpy.data.meshes.new("S7_Receiver_Mesh")
    obj = bpy.data.objects.new("S7_Receiver", mesh)
    link_obj(obj)
    obj.parent = root

    bm = bmesh.new()
    profile = [
        (-0.017, -0.020), (0.017, -0.020),
        (0.023, -0.008), (0.0245, 0.026),
        (0.020, 0.044), (0.013, 0.049),
        (-0.013, 0.049), (-0.020, 0.044),
        (-0.0245, 0.026), (-0.023, -0.008),
    ]
    ys = [-0.095, -0.070, -0.020, 0.065, 0.125, 0.145]
    rings = []
    for yi, y in enumerate(ys):
        sx = 0.88 if yi == 0 else (0.96 if yi == 5 else 1.0)
        sz_top = -0.004 if yi == 0 else 0.0
        ring = []
        for px, pz in profile:
            z_adj = pz + (sz_top if pz > 0.03 else 0.0)
            ring.append(bm.verts.new((px * sx, y, z_adj)))
        rings.append(ring)
    n = len(profile)
    for r in range(len(rings) - 1):
        for i in range(n):
            ni = (i + 1) % n
            bm.faces.new((rings[r][i], rings[r][ni], rings[r + 1][ni], rings[r + 1][i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj.data.materials.append(mat_alloy)
    auto_uv_box(obj, 4.0)
    add_bevel_and_normals(obj, 0.0018, 2)

    def sub_box(name, loc, dim, mat, rot=(0, 0, 0), bev=0.0012):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = dim
        bpy.ops.object.transform_apply(scale=True)
        link_obj(o); o.parent = obj
        o.data.materials.append(mat)
        auto_uv_box(o, 6.0)
        if bev > 0:
            add_bevel_and_normals(o, bev, 2)
        return o

    sub_box("S7_EjectPortRecess", (0.0242, 0.028, 0.022), (0.004, 0.072, 0.022), mat_rubber, bev=0.0006)
    sub_box("S7_BoltFace", (0.0228, 0.028, 0.022), (0.004, 0.056, 0.017), mat_steel, bev=0.0008)
    sub_box("S7_TopRailBase", (0.0, 0.025, 0.0515), (0.021, 0.165, 0.0055), mat_steel, bev=0.0008)
    for k in range(8):
        sub_box(f"S7_RailTooth_{k}", (0.0, -0.042 + k * 0.019, 0.055), (0.020, 0.008, 0.0026), mat_steel, bev=0.0004)

    # S7 envanter plakası (arka-sol yüz)
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(-0.0248, -0.048, 0.024), rotation=(math.pi / 2, 0, -math.pi / 2))
    badge = bpy.context.active_object
    badge.name = "S7_InventoryBadge"
    badge.scale = (0.036, 0.018, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    link_obj(badge); badge.parent = obj
    badge.data.materials.append(mat_s7_mark)

    sub_box("S7_SafetyAmber", (-0.016, -0.088, 0.038), (0.005, 0.006, 0.004), mat_amber, bev=0.0005)
    for pi, py in enumerate([-0.022, 0.032]):
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.0032, depth=0.052, location=(0, py, 0.004), rotation=(0, math.pi / 2, 0))
        pin = bpy.context.active_object
        pin.name = f"S7_Pin_{pi}"
        link_obj(pin); pin.parent = obj
        pin.data.materials.append(mat_steel)
        smooth_mesh(pin)
    return obj

receiver = build_receiver()

# ---- 3B. Namlu, Soğutma Kalkanı, Fişek Tüpü, Kelepçe ve Nişangâhlar ----
def build_barrel_assembly():
    def cyl(name, r, length, loc, mat, verts=20):
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=length, location=loc, rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object
        o.name = name
        link_obj(o); o.parent = receiver
        o.data.materials.append(mat)
        auto_uv_box(o, 4.0)
        smooth_mesh(o)
        return o

    cyl("S7_Barrel", 0.0152, 0.56, (0, 0.40, 0.034), mat_steel, 24)
    cyl("S7_MuzzleChoke", 0.0182, 0.042, (0, 0.675, 0.034), mat_alloy, 24)
    cyl("S7_MagTube", 0.0132, 0.44, (0, 0.34, -0.002), mat_alloy, 20)
    cyl("S7_TubeCap", 0.0152, 0.028, (0, 0.565, -0.002), mat_steel, 20)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0.505, 0.016))
    cl = bpy.context.active_object; cl.name = "S7_BarrelClamp"; cl.scale = (0.034, 0.024, 0.062)
    bpy.ops.object.transform_apply(scale=True); link_obj(cl); cl.parent = receiver
    cl.data.materials.append(mat_steel); auto_uv_box(cl, 6.0); add_bevel_and_normals(cl, 0.002, 2)

    # Kavisli üst soğutma kalkanı
    hm = bpy.data.meshes.new("S7_HeatShield_Mesh")
    hs = bpy.data.objects.new("S7_HeatShield", hm)
    link_obj(hs); hs.parent = receiver
    bm = bmesh.new()
    segs = 12
    for y in [0.155, 0.495]:
        ring_out, ring_in = [], []
        for s in range(segs + 1):
            ang = math.radians(-15 + 210 * (s / segs))
            cx, cz = math.cos(ang), math.sin(ang)
            ring_out.append(bm.verts.new((cx * 0.0202, y, 0.034 + cz * 0.0202)))
            ring_in.append(bm.verts.new((cx * 0.0176, y, 0.034 + cz * 0.0176)))
        if y == 0.155:
            r0o, r0i = ring_out, ring_in
        else:
            r1o, r1i = ring_out, ring_in
    for s in range(segs):
        bm.faces.new((r0o[s], r0o[s + 1], r1o[s + 1], r1o[s]))
        bm.faces.new((r1i[s], r1i[s + 1], r0i[s + 1], r0i[s]))
        bm.faces.new((r0o[s], r0i[s], r0i[s + 1], r0o[s + 1]))
        bm.faces.new((r1o[s + 1], r1i[s + 1], r1i[s], r1o[s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(hm); bm.free()
    hs.data.materials.append(mat_steel); auto_uv_box(hs, 5.0); smooth_mesh(hs)

    # Ghost-ring arka nişangâh (Z = 0.068m) + koruyucu kulaklar
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -0.064, 0.055))
    rb = bpy.context.active_object; rb.name = "S7_RearSightBase"; rb.scale = (0.028, 0.030, 0.008)
    bpy.ops.object.transform_apply(scale=True); link_obj(rb); rb.parent = receiver
    rb.data.materials.append(mat_alloy); add_bevel_and_normals(rb, 0.001, 2)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.0108, minor_radius=0.0015, major_segments=24, minor_segments=10,
                                     location=(0, -0.064, 0.068), rotation=(math.pi / 2, 0, 0))
    ring = bpy.context.active_object; ring.name = "S7_GhostRing"; link_obj(ring); ring.parent = receiver
    ring.data.materials.append(mat_steel); smooth_mesh(ring)

    for sx in [-0.0148, 0.0148]:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, -0.064, 0.066), rotation=(0, sx * 7.0, 0))
        ear = bpy.context.active_object; ear.name = f"S7_RearEar_{'L' if sx < 0 else 'R'}"; ear.scale = (0.0030, 0.020, 0.019)
        bpy.ops.object.transform_apply(scale=True); link_obj(ear); ear.parent = receiver
        ear.data.materials.append(mat_alloy); add_bevel_and_normals(ear, 0.0008, 2)

    # Ön nişangâh + parlak amber fiber arpacık (Z = 0.068m)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0.638, 0.056))
    fp = bpy.context.active_object; fp.name = "S7_FrontPost"; fp.scale = (0.0055, 0.016, 0.020)
    bpy.ops.object.transform_apply(scale=True); link_obj(fp); fp.parent = receiver
    fp.data.materials.append(mat_steel); add_bevel_and_normals(fp, 0.0008, 2)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.0032, location=(0, 0.638, 0.068))
    bead = bpy.context.active_object; bead.name = "S7_FrontBead"; link_obj(bead); bead.parent = receiver
    bead.data.materials.append(mat_amber); smooth_mesh(bead)

build_barrel_assembly()

# ---- 3C. Yan Fişeklik (Gerçek Taşıyıcı Klipsli, Havada Asılı DEĞİL!) ----
def build_side_saddle():
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.0265, 0.022, 0.014))
    plate = bpy.context.active_object; plate.name = "S7_SaddlePlate"; plate.scale = (0.007, 0.118, 0.036)
    bpy.ops.object.transform_apply(scale=True); link_obj(plate); plate.parent = receiver
    plate.data.materials.append(mat_poly); add_bevel_and_normals(plate, 0.0014, 2)

    for i in range(4):
        sy = -0.022 + i * 0.028
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.0102, depth=0.024, location=(-0.0355, sy, 0.014))
        clip = bpy.context.active_object; clip.name = f"S7_ShellClip_{i}"; link_obj(clip); clip.parent = plate
        clip.data.materials.append(mat_poly); smooth_mesh(clip)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.030, sy, 0.014))
        bridge = bpy.context.active_object; bridge.name = f"S7_ClipBridge_{i}"; bridge.scale = (0.010, 0.012, 0.024)
        bpy.ops.object.transform_apply(scale=True); link_obj(bridge); bridge.parent = plate
        bridge.data.materials.append(mat_poly)

        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.0086, depth=0.044, location=(-0.0355, sy, 0.008))
        hull = bpy.context.active_object; hull.name = f"S7_SaddleShell_{i}"; link_obj(hull); hull.parent = plate
        hull.data.materials.append(mat_shell_red); smooth_mesh(hull)
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.0090, depth=0.014, location=(-0.0355, sy, 0.034))
        brass = bpy.context.active_object; brass.name = f"S7_SaddleBrass_{i}"; link_obj(brass); brass.parent = plate
        brass.data.materials.append(mat_brass); smooth_mesh(brass)

build_side_saddle()

# ---- 3D. Ergonomik Kabza & Konturlu Taktik Dipçik (BMesh) ----
def build_grip_and_stock():
    # Ergonomik açılı kabza
    gm = bpy.data.meshes.new("S7_Grip_Mesh")
    grip = bpy.data.objects.new("S7_Grip", gm)
    link_obj(grip); grip.parent = receiver
    bm = bmesh.new()
    segs = 14
    levels = [
        (0.0, -0.082, -0.010, 0.016, 0.023),
        (0.0, -0.100, -0.042, 0.018, 0.026),
        (0.0, -0.120, -0.076, 0.017, 0.024),
        (0.0, -0.136, -0.108, 0.016, 0.023),
    ]
    rings = []
    for cx, cy, cz, rx, ry in levels:
        r = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            r.append(bm.verts.new((cx + math.cos(a) * rx, cy + math.sin(a) * ry, cz)))
        rings.append(r)
    for k in range(len(rings) - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rings[k][s], rings[k][ns], rings[k + 1][ns], rings[k + 1][s]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(gm); bm.free()
    grip.data.materials.append(mat_rubber); auto_uv_box(grip, 6.0); smooth_mesh(grip)

    # Tetik korkuluğu ve tetik
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -0.046, -0.036))
    tg = bpy.context.active_object; tg.name = "S7_TriggerGuard"; tg.scale = (0.013, 0.068, 0.005)
    bpy.ops.object.transform_apply(scale=True); link_obj(tg); tg.parent = receiver
    tg.data.materials.append(mat_poly); add_bevel_and_normals(tg, 0.001, 2)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -0.060, -0.022), rotation=(0.35, 0, 0))
    tr = bpy.context.active_object; tr.name = "S7_Trigger"; tr.scale = (0.005, 0.007, 0.024)
    bpy.ops.object.transform_apply(scale=True); link_obj(tr); tr.parent = receiver
    tr.data.materials.append(mat_steel); add_bevel_and_normals(tr, 0.0008, 2)

    # Konturlu taktik dipçik (alıcı arkasına kesintisiz bağlanan BMesh)
    stm = bpy.data.meshes.new("S7_Stock_Mesh")
    stock = bpy.data.objects.new("S7_Stock", stm)
    link_obj(stock); stock.parent = receiver
    bm = bmesh.new()
    # (y, half_width, z_top, z_bottom)
    st_slices = [
        (-0.088, 0.018,  0.036, -0.016),
        (-0.125, 0.017,  0.028, -0.018),
        (-0.185, 0.019,  0.024, -0.034),
        (-0.275, 0.021,  0.018, -0.072),
        (-0.340, 0.022,  0.014, -0.092),
    ]
    st_rings = []
    for y, hw, zt, zb in st_slices:
        zc = (zt + zb) * 0.5
        zh = (zt - zb) * 0.5
        pts = [
            (-hw * 0.72, y, zt), (hw * 0.72, y, zt),
            (hw, y, zc + zh * 0.35), (hw, y, zc - zh * 0.45),
            (hw * 0.72, y, zb), (-hw * 0.72, y, zb),
            (-hw, y, zc - zh * 0.45), (-hw, y, zc + zh * 0.35),
        ]
        st_rings.append([bm.verts.new(p) for p in pts])
    sn = len(st_rings[0])
    for k in range(len(st_rings) - 1):
        for s in range(sn):
            ns = (s + 1) % sn
            bm.faces.new((st_rings[k][s], st_rings[k][ns], st_rings[k + 1][ns], st_rings[k + 1][s]))
    bm.faces.new(list(reversed(st_rings[0])))
    bm.faces.new(st_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(stm); bm.free()
    stock.data.materials.append(mat_poly); auto_uv_box(stock, 4.0); add_bevel_and_normals(stock, 0.003, 2)

    # Kauçuk dipçik geri tepme pedi
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -0.352, -0.039))
    pad = bpy.context.active_object; pad.name = "S7_Buttpad"; pad.scale = (0.045, 0.022, 0.108)
    bpy.ops.object.transform_apply(scale=True); link_obj(pad); pad.parent = stock
    pad.data.materials.append(mat_rubber); add_bevel_and_normals(pad, 0.004, 2)

build_grip_and_stock()

# ---- 3E. Konturlu Kauçuk Ön Kabza (S7_Pump — Ayrı Hareketli Parça, Beyaz Halka YOK!) ----
def build_pump_forend():
    pm = bpy.data.meshes.new("S7_Pump_Mesh")
    pump = bpy.data.objects.new("S7_Pump", pm)
    pump.location = (0.0, 0.32, -0.006)
    link_obj(pump); pump.parent = root

    bm = bmesh.new()
    segs = 22
    slices = []
    steps = 28
    for i in range(steps + 1):
        t = i / steps
        y = -0.108 + t * 0.216
        end_flare = 0.0038 * (math.exp(-((t) * 10) ** 2) + math.exp(-((1 - t) * 10) ** 2))
        groove = -0.0018 * (0.5 + 0.5 * math.sin(t * 7.0 * 2.0 * math.pi)) if 0.12 < t < 0.88 else 0.0
        rx = 0.0255 + end_flare + groove
        rz = 0.0275 + end_flare + groove
        ring = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            z_off = -0.002 if math.sin(a) < 0 else 0.0
            ring.append(bm.verts.new((math.cos(a) * rx, y, math.sin(a) * rz + z_off)))
        slices.append(ring)
    for k in range(len(slices) - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((slices[k][s], slices[k][ns], slices[k + 1][ns], slices[k + 1][s]))
    bm.faces.new(list(reversed(slices[0])))
    bm.faces.new(slices[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(pm); bm.free()

    pump.data.materials.append(mat_rubber)
    auto_uv_box(pump, 5.0)
    smooth_mesh(pump)
    return pump

pump_obj = build_pump_forend()

# Doldurma fişeği (alıcı içine gizli başlar; oyun kodunda reload sırasında konumlanıp görünür)
def build_reload_shell():
    sh_grp = bpy.data.objects.new("S7_ReloadShell", None)
    sh_grp.location = (0.0, 0.02, 0.010)
    link_obj(sh_grp); sh_grp.parent = root
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.0086, depth=0.044, location=(0, 0.006, 0), rotation=(math.pi / 2, 0, 0))
    h = bpy.context.active_object; h.name = "S7_ReloadHull"; link_obj(h); h.parent = sh_grp
    h.data.materials.append(mat_shell_red); smooth_mesh(h)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.0090, depth=0.014, location=(0, -0.022, 0), rotation=(math.pi / 2, 0, 0))
    b = bpy.context.active_object; b.name = "S7_ReloadBrass"; link_obj(b); b.parent = sh_grp
    b.data.materials.append(mat_brass); smooth_mesh(b)
    return sh_grp

build_reload_shell()

# ---- 4. Anatomik Eldivenli Eller, Ön Kollar ve Yeniden Kullanılabilir İskelet ----
def build_anatomical_hand_and_arm(side):
    """
    side = -1: Sol el ön kabzayı alttan kavrar (4 parmak Y boyunca sıralı, sağdan yukarı sarar;
               başparmak soldan yukarı karşıt kavrama yapar!).
    side = +1: Sağ el kabzayı sağdan kavrar (işaret parmağı tetiğe uzanır, başparmak üstten sarar).
    """
    tag = "L" if side == -1 else "R"

    arm_data = bpy.data.armatures.new(f"S7_ArmRig_{tag}")
    arm_obj = bpy.data.objects.new(f"S7_HandRig_{tag}", arm_data)
    link_obj(arm_obj)
    arm_obj.parent = root

    if side == -1:
        # Sol el tam ön kabzanın (0, 0.32, -0.006) altında konumlanır
        arm_obj.location = (-0.008, 0.312, -0.040)
        arm_obj.rotation_euler = Euler((0.0, 0.0, 0.0), 'XYZ')
    else:
        # Sağ el tam kabzanın (0.024, -0.106, -0.058) sağında konumlanır
        arm_obj.location = (0.024, -0.106, -0.058)
        arm_obj.rotation_euler = Euler((0.0, 0.0, 0.0), 'XYZ')

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def mk_bone(bname, head, tail, parent=None):
        b = eb.new(bname)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = parent
        return b

    if side == -1:
        # Sol ön kol sol-alt omuzdan (-0.17, -0.30, -0.13) bileğe (-0.032, -0.058, -0.016) uzanır
        fore_head = (-0.175, -0.31, -0.135)
        wrist_pos = (-0.032, -0.054, -0.014)
        palm_tip = (0.012, 0.028, 0.006)
    else:
        # Sağ ön kol sağ-alt omuzdan (0.14, -0.28, -0.12) bileğe (0.022, -0.062, -0.014) uzanır
        fore_head = (0.145, -0.28, -0.115)
        wrist_pos = (0.020, -0.058, -0.014)
        palm_tip = (-0.006, 0.028, 0.004)

    b_fore = mk_bone(f"Forearm_{tag}", fore_head, wrist_pos)
    b_hand = mk_bone(f"Hand_{tag}", wrist_pos, palm_tip, b_fore)

    # 4 parmak (anatomik uzunluk & kalınlık farklarıyla)
    f_specs = [
        ("Index",  0.030, 0.030, 0.022, 0.016, 0.0098),
        ("Middle", 0.010, 0.032, 0.024, 0.017, 0.0102),
        ("Ring",  -0.010, 0.030, 0.022, 0.016, 0.0096),
        ("Pinky", -0.029, 0.025, 0.019, 0.014, 0.0088),
    ]
    finger_bones = []
    for fname, along, l1, l2, l3, rad in f_specs:
        if side == -1:
            # Sol el: parmaklar Y boyunca sıralı (along = Y), ön kabzanın sağından (+X) yukarı sarar!
            base = Vector((0.022, along, 0.004))
            p1 = base + Vector((0.017, 0.002, 0.018))
            p2 = p1 + Vector((0.003, 0.001, 0.024))
            p3 = p2 + Vector((-0.014, 0.000, 0.012))
        else:
            # Sağ el: parmaklar Z boyunca sıralı (along = Z), kabzayı sağdan sola (-X) sarar!
            z_row = along * 0.78
            base = Vector((-0.006, 0.024, z_row))
            if fname == "Index":
                # İşaret parmağı tetik korkuluğu boyunca ileri uzanır
                p1 = base + Vector((-0.008, 0.030, 0.006))
                p2 = p1 + Vector((-0.012, 0.024, 0.003))
                p3 = p2 + Vector((-0.010, 0.014, 0.000))
            else:
                p1 = base + Vector((-0.022, 0.018, -0.002))
                p2 = p1 + Vector((-0.022, -0.004, -0.003))
                p3 = p2 + Vector((-0.008, -0.014, -0.002))
        b1 = mk_bone(f"{fname}1_{tag}", base, p1, b_hand)
        b2 = mk_bone(f"{fname}2_{tag}", p1, p2, b1)
        b3 = mk_bone(f"{fname}3_{tag}", p2, p3, b2)
        finger_bones.append((fname, rad, (base, p1, p2, p3)))

    # Başparmak (karşıt kavrama — sol elde kameraya dönük sol yan yüzeyi kavrar!)
    if side == -1:
        t0 = Vector((-0.024, -0.012, 0.010))
        t1 = Vector((-0.030, 0.020, 0.032))
        t2 = Vector((-0.020, 0.048, 0.046))
    else:
        t0 = Vector((-0.012, -0.004, 0.022))
        t1 = Vector((-0.028, 0.018, 0.034))
        t2 = Vector((-0.036, 0.038, 0.028))
    bt1 = mk_bone(f"Thumb1_{tag}", t0, t1, b_hand)
    bt2 = mk_bone(f"Thumb2_{tag}", t1, t2, bt1)

    bpy.ops.object.mode_set(mode='OBJECT')

    def bind_to_bone(mesh_obj, bone_name):
        vg = mesh_obj.vertex_groups.new(name=bone_name)
        vg.add(list(range(len(mesh_obj.data.vertices))), 1.0, 'REPLACE')
        m = mesh_obj.modifiers.new("Armature", 'ARMATURE')
        m.object = arm_obj

    # ---- Kumaş Ön Kol (dirseğe genişleyen doğal form + bilekte 3 belirgin kumaş kıvrımı) ----
    sm = bpy.data.meshes.new(f"S7_ForearmMesh_{tag}")
    sleeve_obj = bpy.data.objects.new(f"S7_Forearm_{tag}", sm)
    link_obj(sleeve_obj); sleeve_obj.parent = arm_obj
    bm = bmesh.new()
    segs, steps = 20, 24
    v_fore = Vector(fore_head)
    v_wrist = Vector(wrist_pos)
    axis = (v_wrist - v_fore).normalized()
    up_ref = Vector((0, 0, 1))
    right_a = axis.cross(up_ref).normalized()
    up_a = right_a.cross(axis).normalized()
    rings = []
    for i in range(steps + 1):
        t = i / steps
        c = v_fore.lerp(v_wrist, t)
        # Bileğe yakın 3 organik kumaş kıvrımı (beyaz halka yok, aynı mat kumaş)
        fold = math.sin(t * 28.0) * 0.0034 * (t ** 1.6) if t > 0.50 else 0.0
        rx = 0.054 - 0.021 * t + fold
        rz = 0.050 - 0.020 * t + fold
        ring = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            p = c + right_a * (math.cos(a) * rx) + up_a * (math.sin(a) * rz)
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rings[k][s], rings[k][ns], rings[k + 1][ns], rings[k + 1][s]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(sm); bm.free()
    sleeve_obj.data.materials.append(mat_sleeve)
    auto_uv_box(sleeve_obj, 5.0); smooth_mesh(sleeve_obj)
    bind_to_bone(sleeve_obj, f"Forearm_{tag}")

    # ---- Bilek Manşeti + Mat Velcro Bandı (ön kol eksenine hizalı!) ----
    q_wrist = Vector((0, 0, 1)).rotation_difference(axis)
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.032, depth=0.044, location=v_wrist)
    cuff = bpy.context.active_object; cuff.name = f"S7_WristCuff_{tag}"
    cuff.rotation_mode = 'QUATERNION'; cuff.rotation_quaternion = q_wrist
    link_obj(cuff); cuff.parent = arm_obj
    cuff.data.materials.append(mat_glove); auto_uv_box(cuff, 6.0); smooth_mesh(cuff)
    bind_to_bone(cuff, f"Hand_{tag}")

    bpy.ops.mesh.primitive_torus_add(major_radius=0.0325, minor_radius=0.0042, major_segments=20, minor_segments=8,
                                     location=v_wrist + axis * 0.008)
    strap = bpy.context.active_object; strap.name = f"S7_WristStrap_{tag}"
    strap.rotation_mode = 'QUATERNION'; strap.rotation_quaternion = q_wrist
    link_obj(strap); strap.parent = arm_obj
    strap.data.materials.append(mat_rubber); smooth_mesh(strap)
    bind_to_bone(strap, f"Hand_{tag}")

    # ---- Anatomik Avuç + El Sırtı (ön kabzayı / kabzayı saran yumuşak form) ----
    if side == -1:
        palm_loc = (0.002, 0.002, 0.002)
        palm_dim = (0.062, 0.088, 0.030)
        pad_loc = (0.006, 0.004, 0.015)
        pad_dim = (0.052, 0.072, 0.009)
    else:
        palm_loc = (0.006, -0.004, 0.002)
        palm_dim = (0.032, 0.078, 0.076)
        pad_loc = (-0.010, 0.002, 0.002)
        pad_dim = (0.010, 0.062, 0.062)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=palm_loc)
    palm = bpy.context.active_object; palm.name = f"S7_Palm_{tag}"; palm.scale = palm_dim
    bpy.ops.object.transform_apply(scale=True); link_obj(palm); palm.parent = arm_obj
    palm.data.materials.append(mat_glove); auto_uv_box(palm, 6.0); add_bevel_and_normals(palm, 0.011, 3)
    bind_to_bone(palm, f"Hand_{tag}")

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=pad_loc)
    gpad = bpy.context.active_object; gpad.name = f"S7_PalmGripPad_{tag}"; gpad.scale = pad_dim
    bpy.ops.object.transform_apply(scale=True); link_obj(gpad); gpad.parent = arm_obj
    gpad.data.materials.append(mat_rubber); add_bevel_and_normals(gpad, 0.003, 2)
    bind_to_bone(gpad, f"Hand_{tag}")

    # Başparmak kas kökü (thenar mound)
    thenar_loc = (-0.022, -0.016, 0.006) if side == -1 else (-0.004, -0.010, 0.020)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.018, location=thenar_loc)
    th = bpy.context.active_object; th.name = f"S7_Thenar_{tag}"
    th.scale = (0.85, 1.25, 0.80)
    bpy.ops.object.transform_apply(scale=True); link_obj(th); th.parent = arm_obj
    th.data.materials.append(mat_glove); smooth_mesh(th)
    bind_to_bone(th, f"Hand_{tag}")

    # 4 ayrı kalıplı boğum koruması
    for ki, along in enumerate([0.030, 0.010, -0.010, -0.029]):
        kloc = (0.022, along, -0.011) if side == -1 else (0.020, 0.022, along * 0.78)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.0086, location=kloc)
        kn = bpy.context.active_object; kn.name = f"S7_Knuckle_{tag}_{ki}"
        kn.scale = (0.85, 1.05, 0.65)
        bpy.ops.object.transform_apply(scale=True); link_obj(kn); kn.parent = arm_obj
        kn.data.materials.append(mat_glove_pad); smooth_mesh(kn)
        bind_to_bone(kn, f"Hand_{tag}")

    # 5 parmak (dolgun eldiven silueti, kesintisiz eklemler)
    def make_seg(seg_name, a, b, rad, mat, bone_name):
        mid = (a + b) * 0.5
        vec = b - a
        length = vec.length
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=rad, depth=length, location=mid)
        seg = bpy.context.active_object; seg.name = seg_name
        seg.rotation_mode = 'QUATERNION'
        seg.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(vec.normalized())
        link_obj(seg); seg.parent = arm_obj
        seg.data.materials.append(mat); smooth_mesh(seg)
        bind_to_bone(seg, bone_name)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=rad * 1.02, location=b)
        jt = bpy.context.active_object; jt.name = f"{seg_name}_J"; link_obj(jt); jt.parent = arm_obj
        jt.data.materials.append(mat); smooth_mesh(jt)
        bind_to_bone(jt, bone_name)

    for fname, rad, (p0, p1, p2, p3) in finger_bones:
        make_seg(f"S7_{fname}1_{tag}", p0, p1, rad, mat_glove, f"{fname}1_{tag}")
        make_seg(f"S7_{fname}2_{tag}", p1, p2, rad * 0.93, mat_glove, f"{fname}2_{tag}")
        make_seg(f"S7_{fname}3_{tag}", p2, p3, rad * 0.85, mat_glove_pad, f"{fname}3_{tag}")

    make_seg(f"S7_Thumb1_{tag}", t0, t1, 0.0118, mat_glove, f"Thumb1_{tag}")
    make_seg(f"S7_Thumb2_{tag}", t1, t2, 0.0104, mat_glove_pad, f"Thumb2_{tag}")
    return arm_obj

hand_l = build_anatomical_hand_and_arm(-1)
hand_r = build_anatomical_hand_and_arm(1)

# ---- 5. Oyuncu Kamerası + Referans Işıkları ----
cam_data = bpy.data.cameras.new("S7_PlayerCam")
cam_data.sensor_fit = 'VERTICAL'
cam_data.sensor_height = 24.0
cam_data.lens = 24.0 / (2.0 * math.tan(math.radians(78.0 / 2.0)))
cam_data.clip_start = 0.02
cam_obj = bpy.data.objects.new("S7_PlayerCam", cam_data)
cam_obj.location = (-0.185, -0.31, 0.17)
cam_obj.rotation_euler = (math.pi / 2, 0, 0)
link_obj(cam_obj)
scene.camera = cam_obj

def add_preview_light(lname, loc, energy, color):
    ld = bpy.data.lights.new(lname, type='AREA')
    ld.energy = energy
    ld.color = color
    ld.size = 1.2
    lo = bpy.data.objects.new(lname, ld)
    lo.location = loc
    direction = Vector((0, 0.12, 0)) - Vector(loc)
    lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    link_obj(lo)

add_preview_light("S7_PrevKeyCool", (-0.8, 0.6, 1.1), 45.0, (0.72, 0.88, 1.0))
add_preview_light("S7_PrevRimWarm", (0.9, -0.4, 0.5), 25.0, (1.0, 0.68, 0.35))

# Kaydet (.blend) ve optimize GLB dışa aktar
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)

bpy.ops.object.select_all(action='DESELECT')
def select_hierarchy(o):
    o.select_set(True)
    for ch in o.children:
        select_hierarchy(ch)
select_hierarchy(root)

bpy.ops.export_scene.gltf(
    filepath=GLB_OUT,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_materials='EXPORT',
    export_image_format='AUTO',
    export_cameras=False,
    export_lights=False,
)

deps = bpy.context.evaluated_depsgraph_get()
tris = 0
mesh_count = 0
def count_h(o):
    global tris, mesh_count
    if o.type == 'MESH':
        mesh_count += 1
        eo = o.evaluated_get(deps)
        em = eo.to_mesh()
        em.calc_loop_triangles()
        tris += len(em.loop_triangles)
        eo.to_mesh_clear()
    for ch in o.children:
        count_h(ch)
count_h(root)
glb_kb = os.path.getsize(GLB_OUT) / 1024.0
print(f"=== S7 SHOTGUN BLENDER BUILD v2 OK ===")
print(f"BLEND: {BLEND_OUT}")
print(f"GLB: {GLB_OUT} ({glb_kb:.1f} KB)")
print(f"Meshes: {mesh_count} | Triangles: {tris}")
