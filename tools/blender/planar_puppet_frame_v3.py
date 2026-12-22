# -*- coding: utf-8 -*-
"""
OPTION C : PLANAR PUPPET FRAME v3 —  procedural builder for Blender 4.2+
วิธีรัน: แท็บ Scripting > Open > เลือกไฟล์นี้ > Run Script (Alt+P)
                กด Numpad 0 ดูผ่านกล้อง, กด Z เลือก Rendered
จัดท่า: คลิก PF_Rig > สลับเป็น Pose Mode > หมุนกระดูก (R)

พิกัดทุกจุดวัดจากภาพ turnaround (1344x756):
    u = พิกเซลแนวนอนในมุม FRONT   -> แกน X
    w = พิกเซลแนวนอนในมุม SIDE    -> แกน Y  (หน้าตัวละครหันไป -Y)
    v = พิกเซลแนวตั้ง             -> แกน Z  (พื้นอยู่ที่ v=698)
"""
import bpy
import bmesh
import math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

# =============================================================================
# ตั้งค่า
# =============================================================================
HEIGHT       = 1.70     # ความสูงรวม (เมตร)
BUILD_RIG    = True     # สร้างโครงกระดูกให้จัดท่าได้
BUILD_STUDIO = True     # ไฟ กล้อง พื้น ฉากหลัง
TURNAROUND   = True     # เรียง FRONT / SIDE / 3-4 แบบภาพต้นฉบับ
ADD_BEVEL    = True     # ลบคมขอบให้รับแสงเป็นเส้น
BEVEL_PX     = 0.9      # ความกว้าง bevel (หน่วยพิกเซลอ้างอิง)
CRISP_FACETS = True     # ให้แต่ละหน้าโพลิกอนเรียบเป็นระนาบเดียว (ปิดถ้าจะแก้ mesh ต่อ)

# =============================================================================
# ระบบพิกัด
# =============================================================================
U0, V0, W0 = 302.75, 698.0, 688.0
S = HEIGHT / (V0 - 63.5)

def P(u, v, w=W0):
    return Vector(((u - U0) * S, (w - W0) * S, (V0 - v) * S))

def mu(u):
    """สะท้อนค่า u ข้ามเส้นกลางตัว"""
    return 2 * U0 - u

def sym(points):
    return list(points) + [(mu(u), v, w) for u, v, w in points]

def interp(x, table):
    if x <= table[0][0]:
        return table[0][1]
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return table[-1][1]

# =============================================================================
# เตรียมซีน (ลบเฉพาะของที่สคริปต์นี้สร้าง + ของเริ่มต้นของ Blender)
# =============================================================================
def cleanup():
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for cname in ("PF_Model", "PF_Studio"):
        col = bpy.data.collections.get(cname)
        if col:
            for ob in list(col.objects):
                bpy.data.objects.remove(ob, do_unlink=True)
            bpy.data.collections.remove(col)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.lights,
                       bpy.data.cameras, bpy.data.curves, bpy.data.materials):
        for d in list(datablocks):
            if d.name.startswith("PF_") and d.users == 0:
                datablocks.remove(d)
    cube = bpy.data.objects.get("Cube")
    if (cube and cube.type == 'MESH' and len(cube.data.vertices) == 8
            and cube.location.length < 1e-4
            and abs(cube.dimensions.x - 2) < 1e-4):
        bpy.data.objects.remove(cube, do_unlink=True)
    lamp = bpy.data.objects.get("Light")
    if (lamp and lamp.type == 'LIGHT'
            and (lamp.location - Vector((4.0762, 1.0055, 5.9039))).length < 0.01):
        bpy.data.objects.remove(lamp, do_unlink=True)

def new_collection(name):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col

# =============================================================================
# วัสดุ
# =============================================================================
def srgb(c):
    f = lambda x: x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    return tuple(f(v / 255.0) for v in c) + (1.0,)

def material(name, rgb, rough=0.5, metal=0.0, emit=False):
    m = bpy.data.materials.new("PF_" + name)
    if not m.node_tree:
        m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs["Base Color"].default_value = srgb(rgb)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = srgb(rgb)
        nt.links.new(em.outputs[0], out.inputs["Surface"])
    m.diffuse_color = srgb(rgb)
    m.roughness = rough
    m.metallic = metal
    return m

MAT = {}

def build_materials():
    MAT["white"]  = material("Armor_White",  (186, 188, 189), 0.55)
    MAT["finger"] = material("Finger_Grey",  (162, 163, 165), 0.50, 0.10)
    MAT["mid"]    = material("Mech_Mid",     (100, 102, 107), 0.45, 0.20)
    MAT["dark"]   = material("Mech_Dark",    ( 72,  74,  79), 0.42, 0.35)
    MAT["line"]   = material("Panel_Line",   ( 62,  63,  66), 0.70)
    MAT["copper"] = material("Copper",       (112,  83,  68), 0.45, 0.80)
    for key in ("white", "finger", "mid", "dark"):
        nt = MAT[key].node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 420
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.25
        bump.inputs["Distance"].default_value = 0.0012
        nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

# =============================================================================
# ตัวสร้างรูปทรง
# =============================================================================
MODEL = None          # collection
PARTS = []            # (object, bone)

def finish(name, bm, mat, bone, bevel=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("PF_" + name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MAT[mat])
    ob = bpy.data.objects.new("PF_" + name, me)
    MODEL.objects.link(ob)
    width = BEVEL_PX if bevel is None else bevel
    if ADD_BEVEL and width > 0:
        md = ob.modifiers.new("Bevel", 'BEVEL')
        md.width = width * S
        md.segments = 1
        md.limit_method = 'ANGLE'
        md.angle_limit = math.radians(17)
        md.use_clamp_overlap = True
    PARTS.append((ob, bone))
    return ob

def hull(name, pts, mat, bone, bevel=None):
    """ชิ้นเกราะเหลี่ยมจากจุดมุม (u, v, w)"""
    bm = bmesh.new()
    for u, v, w in pts:
        bm.verts.new(P(u, v, w))
    res = bmesh.ops.convex_hull(bm, input=bm.verts)
    junk = {e for e in res["geom_interior"] + res["geom_unused"]
            if isinstance(e, bmesh.types.BMVert) and e.is_valid and not e.link_faces}
    if junk:
        bmesh.ops.delete(bm, geom=list(junk), context='VERTS')
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(2.5),
                             verts=bm.verts, edges=bm.edges)
    return finish(name, bm, mat, bone, bevel)

def flatten(bm, iterations=8):
    """ดัดหน้าสี่เหลี่ยมให้เป็นระนาบ เงาจะคมสะอาดไม่แตกเป็นสามเหลี่ยม"""
    quads = [f for f in bm.faces if len(f.verts) >= 4]
    if quads:
        bmesh.ops.planar_faces(bm, faces=quads, iterations=iterations, factor=0.45)

def plate(name, pts, faces, depth, mat, bone, bevel=None):
    """แผ่นเกราะสมมาตรซ้ายขวา รูปร่างเว้าได้  pts={ชื่อ:(ระยะจากกลาง, v, w)}"""
    bm = bmesh.new()
    cache = {}
    def vert(n, sx, back):
        off, v, w = pts[n]
        key = (n, sx if off else 0, back)
        if key not in cache:
            cache[key] = bm.verts.new(P(U0 + sx * off, v, w + (depth if back else 0)))
        return cache[key]
    edges = {}
    for face in faces:
        names = face.split()
        for sx in (-1, 1):
            loop = [(n, sx if pts[n][0] else 0) for n in names]
            for a, b in zip(loop, loop[1:] + loop[:1]):
                edges.setdefault(frozenset((a, b)), []).append((a, b))
            for back in (False, True):
                vs = [vert(n, sx, back) for n in names]
                if bm.faces.get(vs) is None:
                    bm.faces.new(vs)
    for use in edges.values():
        if len(use) == 1:                       # ขอบนอก -> ปิดผนังด้านข้าง
            (a, sa), (b, sb) = use[0]
            q = [vert(a, sa, False), vert(b, sb, False), vert(b, sb, True), vert(a, sa, True)]
            if bm.faces.get(q) is None:
                bm.faces.new(q)
    return finish(name, bm, mat, bone, bevel)

def loft(name, rings, mat, bone, bevel=None):
    """เชื่อมหน้าตัดหลายชั้นเข้าด้วยกันแล้วปิดหัวท้าย"""
    bm = bmesh.new()
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(vr, vr[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(vr[0])))
    bm.faces.new(vr[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    flatten(bm, 5)
    return finish(name, bm, mat, bone, bevel)

# หน้าตัดมาตรฐาน (px: ซ้าย→ขวา, py: หน้า -1 → หลัง +1)
OCT   = [(-.55, -1), (.55, -1), (1, -.55), (1, .55), (.55, 1), (-.55, 1), (-1, .55), (-1, -.55)]
THIGH = [(-.55, -1), (.35, -1), (.78, -.70), (1, 0), (.72, .75), (.30, 1), (-.30, 1), (-.72, .75), (-1, 0), (-.85, -.65)]
SHIN  = [(-.45, -1), (.45, -1), (.82, -.60), (1, .05), (.70, .75), (.25, 1), (-.25, 1), (-.70, .75), (-1, .05), (-.82, -.60)]
HEX   = [(-.5, -1), (.5, -1), (1, 0), (.5, 1), (-.5, 1), (-1, 0)]

def ring(v, u0, u1, wf, wb, prof=OCT, vfn=None):
    cu, hu = (u0 + u1) / 2, (u1 - u0) / 2
    cw, hw = (wf + wb) / 2, (wb - wf) / 2
    out = []
    for px, py in prof:
        u, w = cu + px * hu, cw + py * hw
        out.append(P(u, vfn(u, py) if vfn else v, w))
    return out

def loft_axis(name, a, b, stations, mat, bone, prof=OCT, notch=None, bevel=None):
    """ท่อเหลี่ยมตามแนวแกน a→b  stations=[(t, ครึ่งกว้าง, ครึ่งลึก), ...]"""
    p0, p1 = P(*a), P(*b)
    d = (p1 - p0).normalized()
    side = Vector((1, 0, 0)) - d * d.x
    side.normalize()
    depth = side.cross(d).normalized()
    rings = []
    for k, (t, hu, hw) in enumerate(stations):
        r = []
        for i, (px, py) in enumerate(prof):
            q = p0.lerp(p1, t) + side * (px * hu * S) + depth * (py * hw * S)
            if notch and (k, i) in notch:
                q += d * (notch[(k, i)] * S)
            r.append(q)
        rings.append(r)
    return loft(name, rings, mat, bone, bevel)

def basis_from(axis):
    a = axis.normalized()
    t = Vector((0, 0, 1)) if abs(a.z) < .9 else Vector((1, 0, 0))
    x = a.cross(t).normalized()
    y = a.cross(x).normalized()
    return a, x, y

def circle(c, x, y, r, n):
    return [c + (x * math.cos(2 * math.pi * i / n) + y * math.sin(2 * math.pi * i / n)) * r
            for i in range(n)]

def cyl(name, c, axis, r, length, mat, bone, n=20, chamfer=None, bevel=0):
    """ทรงกระบอกลบมุม  c=(u,v,w)  r,length เป็นพิกเซล"""
    a, x, y = basis_from(Vector(axis))
    c = P(*c)
    r, length = r * S, length * S
    ch = min(r * .18, length * .22) if chamfer is None else chamfer * S
    h = length / 2
    rings = [circle(c - a * h, x, y, r - ch, n),
             circle(c - a * (h - ch), x, y, r, n),
             circle(c + a * (h - ch), x, y, r, n),
             circle(c + a * h, x, y, r - ch, n)]
    return loft(name, rings, mat, bone, bevel)

def torus(name, c, axis, R, r, mat, bone, n=24, m=8):
    a, x, y = basis_from(Vector(axis))
    c = P(*c)
    bm = bmesh.new()
    vr = []
    for i in range(n):
        ang = 2 * math.pi * i / n
        radial = x * math.cos(ang) + y * math.sin(ang)
        cc = c + radial * R * S
        vr.append([bm.verts.new(cc + radial * (math.cos(2 * math.pi * j / m) * r * S)
                                + a * (math.sin(2 * math.pi * j / m) * r * S))
                   for j in range(m)])
    for i in range(n):
        for j in range(m):
            A, B = vr[i], vr[(i + 1) % n]
            bm.faces.new((A[j], B[j], B[(j + 1) % m], A[(j + 1) % m]))
    return finish(name, bm, mat, bone, 0)

def tube(name, pts, r, mat, bone, n=10):
    """สายเคเบิลโค้ง (Catmull-Rom ผ่านจุดควบคุม)"""
    ctrl = [P(*p) for p in pts]
    ext = [ctrl[0] * 2 - ctrl[1]] + ctrl + [ctrl[-1] * 2 - ctrl[-2]]
    path = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1:i + 3]
        for k in range(8):
            t = k / 8
            path.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    path.append(ctrl[-1])
    rings = []
    for i, p in enumerate(path):
        d = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        _, x, y = basis_from(d)
        rings.append(circle(p, x, y, r * S, n))
    return loft(name, rings, mat, bone, 0)

def ball(name, c, r, mat, bone, seg=16, rng=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rng, radius=r * S,
                              matrix=Matrix.Translation(P(*c)))
    return finish(name, bm, mat, bone, 0)

def groove(name, target, pts, view, bone, width=.8):
    """ร่องแบ่งแผ่นเกราะ: ยิง ray ลงบนผิวชิ้นงานแล้วปูแถบเข้มบาง ๆ
       view='front' จุดเป็น (u,v) | view='side' จุดเป็น (w,v) ด้าน -X"""
    me = target.data
    tree = BVHTree.FromPolygons([v.co.copy() for v in me.vertices],
                                [tuple(p.vertices) for p in me.polygons])
    def cast(a, v):
        if view == 'front':
            o, d = P(a, v, 450), Vector((0, 1, 0))
        else:
            o, d = P(U0, v, a), Vector((1, 0, 0))
            o.x = -1.5
            if view == 'side+':
                o.x, d = 1.5, Vector((-1, 0, 0))
        loc, nor, _, _ = tree.ray_cast(o, d)
        if loc is None:
            return None
        return loc - d * (.45 * S)
    bm = bmesh.new()
    prev = None
    for (a0, v0), (a1, v1) in zip(pts, pts[1:]):
        length = math.hypot(a1 - a0, v1 - v0)
        na, nv = -(v1 - v0) / length * width / 2, (a1 - a0) / length * width / 2
        steps = max(2, int(length * 3))
        for k in range(steps + 1):
            a = a0 + (a1 - a0) * k / steps
            v = v0 + (v1 - v0) * k / steps
            left, right = cast(a + na, v + nv), cast(a - na, v - nv)
            if left is None or right is None:
                prev = None
                continue
            cur = (bm.verts.new(left), bm.verts.new(right))
            if prev and (cur[0].co - prev[0].co).length < 8 * S:
                bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
            prev = cur
    return finish(name, bm, "line", bone, 0)

def crisp_facets(ob):
    """กำหนด normal ต่อหน้าโพลิกอน กันเส้นสามเหลี่ยมโผล่บนหน้าเกราะ"""
    me = ob.data
    if hasattr(me, "use_auto_smooth"):      # Blender รุ่นก่อน 4.1
        me.use_auto_smooth = True
    me.update()
    face_normals = [p.normal.copy() for p in me.polygons]
    loop_normals = []
    for p in me.polygons:
        p.use_smooth = True
        loop_normals += [face_normals[p.index]] * p.loop_total
    me.normals_split_custom_set(loop_normals)

def soft_face(ob):
    """หน้ากาก: ไล่เงาเนียนแนวตั้ง แต่คงสันแนวตั้งให้คม (แบบในภาพ)"""
    me = ob.data
    me.update()
    faces_of = {}
    for p in me.polygons:
        p.use_smooth = True
        for k in p.edge_keys:
            faces_of.setdefault(k, []).append(p)
    for e in me.edges:
        fs = faces_of.get(e.key, [])
        if len(fs) != 2:
            continue
        d = (me.vertices[e.vertices[0]].co - me.vertices[e.vertices[1]].co).normalized()
        ang = fs[0].normal.angle(fs[1].normal, 0.0)
        front = fs[0].normal.y < -.35 and fs[1].normal.y < -.35
        soft = front and abs(d.z) < .55 and ang < math.radians(40)
        e.use_edge_sharp = not soft and ang > math.radians(4)

def mirror_side(start):
    """คัดลอกชิ้นฝั่ง .R ที่สร้างตั้งแต่ index start ไปเป็นฝั่ง .L"""
    for ob, bone in list(PARTS[start:]):
        me = ob.data.copy()
        me.name = ob.data.name.replace(".R", ".L")
        bm = bmesh.new()
        bm.from_mesh(me)
        for v in bm.verts:
            v.co.x = -v.co.x
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        new = ob.copy()
        new.data = me
        new.name = ob.name.replace(".R", ".L")
        MODEL.objects.link(new)
        PARTS.append((new, bone.replace(".R", ".L")))

# =============================================================================
# 1) หัว  (เปลือกหน้า + แผ่นข้างหกเหลี่ยม + ท้ายทอย + ใต้คาง)
# =============================================================================
def build_head():
    # ชื่อจุด: (ระยะจากเส้นกลางเป็นพิกเซล, v, w)
    V = {
        # เส้นกลางด้านหน้า
        "C0": (0, 63.5, 682), "C1": (0, 70.5, 651), "C2": (0, 89, 631.5), "C3": (0, 115, 627),
        "C4": (0, 142, 629), "C5": (0, 163, 633.5), "C6": (0, 175.5, 640),
        # เส้นกลางด้านหลัง
        "B1": (0, 69.5, 709), "B2": (0, 87, 724), "B3": (0, 115, 728.5),
        "B4": (0, 137, 722), "B5": (0, 148, 711),
        # ขอบระนาบหน้า
        "F1": (16, 72, 655), "F2": (21.5, 87, 641),
        "F4": (20, 143, 640), "F5": (15.5, 162, 643), "F6": (8.5, 172.5, 646),
        # ขอบข้างใบหน้า
        "E1": (24, 74, 665), "E2": (35.5, 86, 650), "E3": (40.5, 115, 646),
        "E4": (37, 142, 648), "E5": (29, 156, 653), "E6": (18.5, 166.5, 660),
        # แผ่นข้างหกเหลี่ยม
        "P0": (41.6, 115, 648.5), "PC": (42.2, 115, 682),
        "P1": (40.3, 96, 650), "P2": (39.2, 84, 666), "P3": (39.2, 80, 683), "P4": (38.3, 83, 700),
        "P5": (39.5, 92, 710), "P6": (40.5, 115, 712.5), "P7": (38.5, 135, 702),
        "P8": (37.5, 140, 678), "P9": (38, 136, 651),
        # กระหม่อม
        "T2": (15, 66, 668), "T3": (21, 65.5, 685), "T4": (17, 67, 702),
        # ท้ายทอย
        "K2": (27, 85, 720), "K3": (30, 115, 724), "K4": (27, 135, 717),
        # ใต้หัว
        "J": (28, 146, 677), "J2": (21, 157, 669), "U5": (30, 146.5, 686), "U6": (26, 149, 698), "U7": (17, 149, 707),
        "M1": (0, 156, 674), "M2": (0, 169.5, 658),
    }
    F = """
        C0 C1 F1 T2 | T2 F1 E1 | C1 C2 F2 F1 | C2 C3 C4 F4 F2 | C4 C5 F5 F4 | C5 C6 F6 F5
        F1 F2 E2 E1 | F2 F4 E4 E3 E2 | F4 F5 E5 E4 | F5 F6 E6 E5
        PC P3 P2 P1 P0 | P3 PC P6 P5 P4 | PC P8 P7 P6 | PC P0 P9 P8
        E1 P2 E2 | E2 P2 P1 | E2 P1 P0 E3 | E3 P0 P9 | E3 P9 E4 | E4 P9 J | J P9 P8 | E4 J E5 | E5 J J2 | E5 J2 E6
        J P8 U5 | U5 P8 U6 | U6 P8 P7 | U6 P7 K4 U7 | K4 P7 P6 K3 | K3 P6 P5 K2 | K2 P5 P4 T4
        T4 P4 P3 T3 | T3 P3 P2 T2 | T2 P2 E1
        C0 T2 T3 | C0 T3 T4 | C0 T4 B1 | B1 T4 K2 B2 | B2 K2 K3 B3 | B3 K3 K4 B4 | B4 K4 U7 B5
        C6 M2 E6 F6 | M2 J2 E6 | M2 M1 J2 | M1 J J2 | M1 U5 J | M1 U6 U5 | M1 U7 U6 | M1 B5 U7
    """
    bm = bmesh.new()
    cache = {}
    def vert(name, sx):
        u_off, v, w = V[name]
        key = (name, sx if u_off else 0)
        if key not in cache:
            cache[key] = bm.verts.new(P(U0 + sx * u_off, v, w))
        return cache[key]
    for face in F.replace("\n", "|").split("|"):
        names = face.split()
        if len(names) < 3:
            continue
        for sx in (-1, 1):
            vs = [vert(n, sx) for n in names]
            if bm.faces.get(vs) is None:
                bm.faces.new(vs)
    flatten(bm, 30)
    finish("Head_Shell", bm, "white", "head", 0)

# =============================================================================
# 2) คอ + สายเคเบิล
# =============================================================================
def build_neck():
    loft("Neck_Core", [
        ring(145, U0-13, U0+13, 679, 701),
        ring(165.5, U0-14, U0+14, 675, 702),
        ring(167, U0-12, U0+12, 677, 699),
        ring(169, U0-15, U0+15, 671, 703),
        ring(183, U0-16, U0+16, 668, 704),
        ring(200, U0-18, U0+18, 665, 706),
    ], "dark", "neck")
    for s, tag in ((1, ".R"), (-1, ".L")):
        f = lambda u: U0 - s * (U0 - u)
        tube("Neck_Cable" + tag, [(f(284), 148, 682), (f(286), 165, 675),
                                  (f(290), 182, 668), (f(296), 201, 663)], 2.4, "copper", "neck")
        tube("Neck_Rod" + tag, [(f(292), 147, 701), (f(291), 162, 705), (f(290), 184, 707)],
             2.0, "mid", "neck")

# =============================================================================
# 3) อก / หลัง
# =============================================================================
def build_chest():
    loft("Chest_Core", [
        ring(188, 272, mu(272), 674, 704),
        ring(212, 260, mu(260), 663, 710),
        ring(252, 263, mu(263), 657, 708),
        ring(276, 274, mu(274), 660, 698),
        ring(292, 282, mu(282), 666, 694),
    ], "dark", "chest")

    hull("Chest_Plate", sym([
        (284,197,662), (273,204,655), (264,201,668), (257,229,655), (254,250,658),
        (270,242,628), (273,262,638), (258,256,661),
        (266,203,664), (260,247,662), (271,262,676), (285,196,690),
    ]), "white", "chest", 1.0)

    plate("UnderBust", {
        "a": (46.5, 255, 667), "b": (31, 262, 641), "c": (0, 262, 639), "d": (0, 278, 640),
        "e": (12.5, 275, 641), "f": (23.5, 284.5, 651), "g": (36, 284, 658), "h": (45.5, 263, 661),
    }, ["a b g h", "b e f g", "b c d e"], 40, "white", "chest")

    start = len(PARTS)
    collar = hull("Collar.R", [
        (287,197.5,665), (263,203,667), (259.5,192,677), (279,182.5,678), (284,189,669),
        (282,181,704), (262,188,704), (263,201,713), (284,197,712),
    ], "white", "chest")
    groove("CollarLine.R", collar, [(261,199), (272,195), (284,193)], 'front', "chest")
    mirror_side(start)
    hull("Neck_Notch", sym([
        (291,196.5,661), (296,204,658), (291,196.5,670), (296,204,670),
    ]), "white", "chest")

    back = loft("Back_Plate", [
        ring(183, U0-20, U0+20, 694, 708),
        ring(196, U0-36, U0+36, 697, 716),
        ring(215, U0-42, U0+42, 701, 722.5),
        ring(240, U0-40, U0+40, 701, 723),
        ring(261, U0-32, U0+32, 697, 716),
        ring(277, U0-20, U0+20, 693, 706),
    ], "white", "chest")
    groove("Back_Line", back, [(698,206), (723,206)], 'side', "chest")

# =============================================================================
# 4) หน้าท้อง / เอว
# =============================================================================
def build_abdomen():
    loft("Spine_Core", [
        ring(266, U0-14, U0+14, 664, 696),
        ring(320, U0-12, U0+12, 662, 700),
        ring(362, U0-17, U0+17, 660, 700),
    ], "dark", "spine")

    hull("Ab_Upper", sym([
        (283,273,646), (278.5,283,641), (281,293,640), (287,301,645),
        (275,279,668), (274.5,292,668), (283,301.5,668),
        (282,274,692), (278,290,698), (286,301,692),
    ]), "mid", "spine")

    loft("Waist_Band", [
        ring(301.5, U0-22, U0+22, 659, 686),
        ring(303.5, U0-24.5, U0+24.5, 656, 690),
        ring(306.5, U0-22, U0+22, 659, 686),
    ], "copper", "spine", 0.4)

    hull("Ab_Lower", sym([
        (283,308,647), (281,320,643), (286,340,643), (291,346,648),
        (279.5,312,664), (283,342,664),
        (283,307,690), (288,345,692),
    ]), "mid", "spine")

    start = len(PARTS)
    hull("Ab_Flank_Up.R", [
        (269.5,283,663), (277,282,655), (282,298,654), (278,303,661), (270.5,297,667),
        (272,284,690), (277,301,690),
    ], "mid", "spine")
    hull("Ab_Flank_Low.R", [
        (272,307,662), (279,309,652), (280,325,648), (284,343,653), (267,333,662), (268.5,315,668),
        (272,310,690), (280,341,690), (269,331,688),
    ], "mid", "spine")
    mirror_side(start)

    hull("Lower_Back", sym([
        (285,285,704), (279,297,714), (283,320,712), (291,331,702),
        (285,285,694), (281,300,696), (285,322,696), (291,331,694),
    ]), "white", "spine")

# =============================================================================
# 5) สะโพก
# =============================================================================
def build_pelvis():
    loft("Pelvis_Core", [
        ring(338, U0-30, U0+30, 657, 698),
        ring(360, U0-37, U0+37, 653, 707),
        ring(385, U0-18, U0+18, 661, 700),
        ring(398, U0-7,  U0+7,  668, 690),
    ], "dark", "pelvis")

    plate("Pelvis_Front", {
        "A": (43.75, 320, 665), "B": (52.75, 342.5, 661), "C": (22.75, 362, 640),
        "D": (13.75, 377, 638.5), "E": (7.75, 397, 652), "F": (17, 342.5, 640),
        "G": (0, 344, 637), "H": (0, 363, 634), "I": (0, 397.5, 650),
    }, ["A B C F", "F C H G", "C D H", "D E I H"], 21, "white", "pelvis")
    for tag, f in ((".R", lambda u: u), (".L", mu)):
        target = next(o for o, _ in PARTS if o.name == "PF_Pelvis_Front")
        groove("Belt_Split" + tag, target, [(f(286.2),343), (f(280),361.5)], 'front', "pelvis")

    start = len(PARTS)
    hull("Belt_Side.R", [
        (258.5,321,676), (249.5,342,674), (253,346,692), (256,343,706), (265,325,708),
        (268,322,680), (263,343,678), (268,340,704),
    ], "white", "pelvis")
    loft("Buttock.R", [
        ring(325, 267, 301.5, 690, 705),
        ring(340, 258, 302,   693, 716),
        ring(362, 256, 302,   697, 723),
        ring(379, 260, 301,   696, 718),
        ring(392, 266, 298,   690, 704),
    ], "white", "pelvis")
    ball("Hip_Ball.R", (271,374,683), 19, "dark", "thigh.R", 12, 8)
    cyl("Hip_Cap.R", (271.5,376,667), (-.15,-1,-.05), 11.5, 7, "dark", "thigh.R", 14)
    cyl("Hip_Pin.R", (254,374,685), (1,0,0), 9, 8, "dark", "thigh.R", 16)
    mirror_side(start)

# =============================================================================
# 6) ขา + เท้า
# =============================================================================
def build_leg():
    top_cut = lambda u: interp(u, [(232,377), (243.5,358.5), (251,372), (277,386.5), (283,400), (298,409)])
    bot_cut = lambda u: interp(u, [(242,501), (251,486), (272,486), (281,501)])

    thigh = loft("Thigh.R", [
        ring(0, 240, 295, 660, 702, THIGH, lambda u, py: top_cut(u)),
        ring(0, 232.5, 295, 645, 709, THIGH, lambda u, py: max(403 + (u-232)*.07, top_cut(u) + 3)),
        ring(0, 233.5, 291, 647, 713, THIGH, lambda u, py: 440 + (u-233)*.05),
        ring(0, 239.5, 284.5, 655, 704, THIGH, lambda u, py: 479),
        ring(0, 242, 281, 663, 697, THIGH, lambda u, py: bot_cut(u)),
    ], "white", "thigh.R", 1.0)
    groove("Thigh_Line.R", thigh, [(277,441), (286,458)], 'front', "thigh.R")
    groove("Thigh_SideLine.R", thigh, [(711,437), (698,456)], 'side', "thigh.R")

    # ---- เข่า ----
    cyl("Knee_Joint.R", (260,508,689), (1,0,0), 14.5, 25, "dark", "shin.R")
    for u, sx in ((246.8, -1), (273.2, 1)):
        torus("Knee_Ring%s.R" % ("Out" if sx < 0 else "In"), (u,508,689), (1,0,0), 9, 2.0, "copper", "shin.R")
        cyl("Knee_Hub%s.R" % ("Out" if sx < 0 else "In"), (u,508,689), (1,0,0), 6.3, 2.4, "mid", "shin.R")
    cyl("Knee_Link.R", (260,508,692), (0,0,1), 8.5, 58, "dark", "shin.R")
    cyl("Knee_Piston.R", (261,494,670), (1,0,0), 3, 15, "copper", "thigh.R", 14)
    hull("Knee_Cap.R", [
        # สันหน้า: ระนาบบน -> เส้นหัก v=515 -> ระนาบล่าง
        (254.5,494,657), (268.5,495,657), (250.5,514,652), (266,515,652), (251,533,664), (264,534,664),
        # ขอบข้างด้านหน้า
        (249.8,495,662), (270,495,662), (244,506,661), (275,510,661),
        (243.5,518,663), (274,520,663), (249.8,535,668), (265,535,668),
        # ด้านหลังแผ่น
        (251,496,670), (269,496,670), (245,508,676), (274,510,676),
        (245,519,675), (273,520,675), (251,533,673), (264,534,673),
    ], "white", "kneecap.R", .7)

    # ---- หน้าแข้ง ----
    def shin_top(u, py):
        front = interp(u, [(231,527), (241,518), (249,537.5), (268,537.5), (276.5,520), (282,528)])
        return front + (521 - front) * max(0.0, py)

    shin = loft("Shin.R", [
        ring(0, 241, 277, 671, 706, SHIN, shin_top),
        ring(0, 233, 281, 668, 720, SHIN, lambda u, py: 549),
        ring(0, 231.5, 281.5, 669.5, 723.5, SHIN, lambda u, py: 560),
        ring(0, 236, 272, 674.5, 716, SHIN, lambda u, py: 592),
        ring(0, 238, 266.5, 678, 710.5, SHIN, lambda u, py: 627),
        ring(0, 235, 269, 673.5, 712, SHIN, lambda u, py: 641),
        ring(0, 238, 266, 677, 708, SHIN, lambda u, py: 648 if py > -.5 else 645),
    ], "white", "shin.R", 1.0)
    groove("Shin_LineIn.R", shin, [(265.5,572), (273,591)], 'front', "shin.R")
    groove("Shin_SideLine.R", shin, [(670.5,573), (697,596.5), (720,585)], 'side', "shin.R")

    # ---- ข้อเท้า ----
    cyl("Ankle_Joint.R", (253,659,694), (1,0,0), 13.5, 21, "dark", "foot.R")
    for u, tag in ((242.2, "Out"), (263.8, "In")):
        torus("Ankle_Ring%s.R" % tag, (u,659,694), (1,0,0), 9.2, 2.0, "copper", "foot.R")
        cyl("Ankle_Hub%s.R" % tag, (u,659,694), (1,0,0), 6.2, 2.2, "mid", "foot.R")
    cyl("Ankle_Link.R", (253,651,693), (0,0,1), 8, 20, "mid", "foot.R")

    # ---- เท้า (บิดปลายออก 4°) ----
    CU = 250.0
    pivot = P(CU, 659, 694)
    rot = Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(-4), 4, 'Z') @ Matrix.Translation(-pivot)
    first = len(PARTS)

    def foot_part(name, half, mat="white"):
        pts = []
        for du, v, w in half:
            pts += [(CU - du, v, w), (CU + du, v, w)]
        return hull(name, pts, mat, "foot.R")

    foot_part("Foot_Toe.R", [
        (8.5,688.5,621), (13,687,624), (12.5,697,623.5), (12.5,681,640), (12,677.5,652),
        (19.5,688,657), (19,697.5,662), (18,697.5,642),
    ])
    foot_part("Foot_Instep.R", [
        (9,654.5,678), (9.5,658,689), (15,674.5,657), (18,688,661),
        (17.5,697.5,667), (16.5,697.5,678), (17.5,687,690), (16,671,692),
    ])
    foot_part("Foot_Heel.R", [
        (13,669,700), (12,667,713), (16.5,687,721), (16,697.5,719),
        (15,698,699), (14,688,695),
    ])
    foot_part("Foot_AnkleGuard.R", [
        (10,651,704), (9,654,714), (12,671,716), (9,669,705),
    ])
    foot_part("Foot_Arch.R", [
        (11,672,676), (11,694,674), (11,694,700), (10,670,699),
    ], "dark")

    for ob, _ in PARTS[first:]:
        ob.data.transform(rot)

# =============================================================================
# 7) แขน + มือ
# =============================================================================
def build_arm():
    # ---- ไหล่ ----
    cyl("Shoulder_Joint.R", (254,219,690), (1,0,0), 21.5, 15, "dark", "shoulder.R", 20)
    cyl("Shoulder_Socket.R", (259.5,223,688), (1,0,0), 28, 6, "dark", "shoulder.R", 24)
    cyl("Shoulder_Boss.R", (247.5,219,669), (0,-1,0), 8.4, 8, "dark", "shoulder.R", 18)
    cyl("Shoulder_Button.R", (247.5,219,664.5), (0,-1,0), 5.4, 3, "mid", "shoulder.R", 18)
    cyl("Shoulder_Axle.R", (241,230,692), (-.5,0,-1), 8.5, 24, "dark", "upper_arm.R")

    hull("Shoulder_Cap.R", [
        (219,211,676), (219,211,704), (219,226,672), (219,226,708), (219,237,678), (219,237,702),
        (226,201,674), (226,201,706),
        (233,196,679), (233,196,701), (233,207,668), (233,207,712),
        (232,227,668), (232,227,712), (229,234,672), (229,234,708),
        (222,241,682), (222,241,698),
    ], "white", "upper_arm.R", 1.0)
    hull("Shoulder_Top.R", [
        (227,199,674), (251,190,679), (252.5,204,677), (238,212,670), (228,214,670),
        (227,199,708), (251,190,704), (252.5,204,706), (238,212,710), (228,214,710),
    ], "white", "upper_arm.R")

    # ---- ต้นแขน ----
    loft_axis("UpperArm.R", (240.5,237,693), (221.5,288,694), [
        (0.00, 9, 13), (0.10, 11.5, 17), (0.62, 11.5, 16.5), (0.90, 11.8, 14.5), (1.00, 10.5, 11.5),
    ], "white", "upper_arm.R", notch={(4,0): -7, (4,1): -7, (4,4): -7, (4,5): -7})

    # ---- ข้อศอก ----
    c = (221,297,694)
    for du, tag in ((-4.6, "A"), (4.6, "B")):
        cyl("Elbow_Disc%s.R" % tag, (c[0]+du, c[1], c[2]), (1,0,0), 12.5, 5, "dark", "forearm.R")
    cyl("Elbow_Core.R", c, (1,0,0), 8, 12, "dark", "forearm.R")
    cyl("Elbow_Pin.R", c, (1,0,0), 6.2, 22, "copper", "forearm.R")
    torus("Elbow_Ring.R", (c[0]-11.4, c[1], c[2]), (1,0,0), 7.2, 1.9, "copper", "forearm.R")
    cyl("Elbow_Cap.R", (c[0]-11.6, c[1], c[2]), (1,0,0), 5.6, 2.2, "mid", "forearm.R")
    loft_axis("Elbow_Tongue.R", (222,292,694), (216.5,314,692), [
        (0, 5.5, 8), (1, 5, 9),
    ], "dark", "forearm.R")

    # ---- ปลายแขน ----
    loft_axis("Forearm.R", (219.5,303,693.5), (201.5,373,678), [
        (0.00, 11, 11), (0.07, 13, 14), (0.29, 15.5, 16.5), (0.47, 13.5, 15),
        (0.90, 10.8, 11.2), (1.00, 12, 12.5),
    ], "white", "forearm.R", notch={(0,0): 10, (0,1): 10, (0,4): 7, (0,5): 7})

    loft_axis("Wrist.R", (201,371,678), (198.5,385,676.5), [
        (0, 7.2, 8), (.25, 8.6, 9.6), (.75, 8.6, 9.6), (1, 7.2, 8),
    ], "copper", "hand.R", bevel=.5)

    # ---- ฝ่ามือ ----
    hull("Palm.R", [
        (190,382.5,669), (200,383.5,669), (189,382.5,687), (199,383.5,688),
        (185.5,397,665), (200.5,397,666), (185,397,690), (199,397,691),
        (185,410,661.5), (196.5,411,663), (185.5,411,691), (195.5,412,690),
        (182.8,398,672), (182.8,398,684),
    ], "white", "hand.R", 0.8)
    hull("Thumb_Base.R", [
        (196,383,668), (207,385,664), (210,396,661), (201,401,664),
        (196,383,678), (207,385,674), (209,396,670), (200,401,672),
    ], "white", "hand.R", 0.6)

    # ---- นิ้ว ----
    def finger(label, joints, radii):
        for i in range(3):
            a, b = joints[i], joints[i + 1]
            r = radii[i]
            bone = "%s%d.R" % (label, i + 1)
            loft_axis("%s_%d.R" % (label, i + 1), a, b, [
                (0.05, r*.75, r*.78), (0.20, r, r), (0.80, r*.90, r*.92),
                (0.97 if i < 2 else 1.05, r*.62, r*.68),
            ], "finger", bone, prof=HEX, bevel=.3)
            cyl("%s_Knuckle%d.R" % (label, i + 1), a, (1,0,0), r*.72, r*1.7, "mid", bone, 10)

    for label, spec in FINGERS.items():
        finger(label, spec[0], spec[1])

FINGERS = {
    "index":  ([(191.5,411,663),   (192,424,662.5), (196,434,662),   (201,441,662)],   (4.1, 3.6, 3.0)),
    "middle": ([(191,412,671.5),   (193,427,671),   (198,438,671),   (204.5,446,671)], (4.2, 3.7, 3.1)),
    "ring":   ([(191.5,412,680),   (193.5,426,680), (198.5,436,680), (204,443,680)],   (4.0, 3.5, 3.0)),
    "pinky":  ([(192,411,688),     (193,423,688.5), (197,431,688.5), (201.5,437,688)], (3.6, 3.2, 2.7)),
    "thumb":  ([(200,388,668),     (208,395,660),   (210.5,407,655.5),(213,419,655)],  (5.4, 4.4, 3.5)),
}

# =============================================================================
# 8) โครงกระดูก
# =============================================================================
def build_rig():
    C = U0
    bones = [
        ("root",   (C,698,688), (C,650,688), None),
        ("pelvis", (C,378,684), (C,345,682), "root"),
        ("spine",  (C,345,682), (C,285,680), "pelvis"),
        ("chest",  (C,285,680), (C,196,690), "spine"),
        ("neck",   (C,196,690), (C,160,688), "chest"),
        ("head",   (C,160,688), (C,66,682),  "neck"),
    ]
    side = [
        ("shoulder",  (288,215,690), (246,222,691), "chest"),
        ("upper_arm", (246,222,691), (221,297,694), "shoulder"),
        ("forearm",   (221,297,694), (200,376,678), "upper_arm"),
        ("hand",      (200,376,678), (192,410,676), "forearm"),
        ("thigh",     (271,374,683), (260,508,695), "pelvis"),
        ("shin",      (260,508,695), (253,659,694), "thigh"),
        ("kneecap",   (260,508,695), (253,659,694), "thigh"),
        ("foot",      (253,659,694), (248,690,645), "shin"),
    ]
    for label, (j, _) in FINGERS.items():
        for i in range(3):
            side.append(("%s%d" % (label, i+1), j[i], j[i+1],
                         "hand" if i == 0 else "%s%d" % (label, i)))
    for name, h, t, par in side:
        for tag, f in ((".R", lambda p: p), (".L", lambda p: (mu(p[0]), p[1], p[2]))):
            parent = par if par in ("chest", "pelvis") else par + tag
            bones.append((name + tag, f(h), f(t), parent))

    arm = bpy.data.armatures.new("PF_Armature")
    rig = bpy.data.objects.new("PF_Rig", arm)
    MODEL.objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, h, t, par in bones:
        eb = arm.edit_bones.new(name)
        eb.head, eb.tail = P(*h), P(*t)
        if par:
            eb.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.display_type = 'STICK'
    for tag in (".R", ".L"):        # สะบ้าตามหน้าแข้ง 50% ตอนงอเข่า
        con = rig.pose.bones["kneecap" + tag].constraints.new('COPY_ROTATION')
        con.target, con.subtarget = rig, "shin" + tag
        con.owner_space = con.target_space = 'LOCAL'
        con.influence = 0.5

    for ob, bone in PARTS:
        b = arm.bones[bone]
        ob.parent = rig
        ob.parent_type = 'BONE'
        ob.parent_bone = bone
        ob.matrix_parent_inverse = (b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted()
    return rig

# =============================================================================
# 9) สตูดิโอ
# =============================================================================
def build_studio():
    scene = bpy.context.scene
    studio = new_collection("PF_Studio")

    world = bpy.data.worlds.get("PF_World") or bpy.data.worlds.new("PF_World")
    scene.world = world
    if not world.node_tree:
        world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    mix = nt.nodes.new("ShaderNodeMixShader")
    path = nt.nodes.new("ShaderNodeLightPath")
    amb = nt.nodes.new("ShaderNodeBackground")   # แสงแวดล้อม
    bg = nt.nodes.new("ShaderNodeBackground")    # สีที่กล้องเห็น
    amb.inputs["Color"].default_value = (0.55, 0.57, 0.62, 1)
    amb.inputs["Strength"].default_value = 0.38
    bg.inputs["Color"].default_value = srgb((30, 31, 34))
    nt.links.new(path.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(amb.outputs[0], mix.inputs[1])
    nt.links.new(bg.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    world.color = srgb((30, 31, 34))[:3]

    me = bpy.data.meshes.new("PF_Floor")
    me.from_pydata([(-8, -5, -.001), (10, -5, -.001), (10, 8, -.001), (-8, 8, -.001)], [], [(0, 1, 2, 3)])
    floor = material("Floor", (27, 28, 31), 0.95)
    fnt = floor.node_tree                       # พื้นค่อย ๆ จางเข้าฉากหลัง
    fout = next(n for n in fnt.nodes if n.type == 'OUTPUT_MATERIAL')
    fbsdf = next(n for n in fnt.nodes if n.type == 'BSDF_PRINCIPLED')
    geo = fnt.nodes.new("ShaderNodeNewGeometry")
    sep = fnt.nodes.new("ShaderNodeSeparateXYZ")
    rng = fnt.nodes.new("ShaderNodeMapRange")
    rng.interpolation_type = 'SMOOTHSTEP'
    rng.inputs["From Min"].default_value = -1.6
    rng.inputs["From Max"].default_value = 3.2
    fem = fnt.nodes.new("ShaderNodeEmission")
    fem.inputs["Color"].default_value = srgb((30, 31, 34))
    fmix = fnt.nodes.new("ShaderNodeMixShader")
    fnt.links.new(geo.outputs["Position"], sep.inputs[0])
    fnt.links.new(sep.outputs["Y"], rng.inputs["Value"])
    fnt.links.new(rng.outputs["Result"], fmix.inputs["Fac"])
    fnt.links.new(fbsdf.outputs[0], fmix.inputs[1])
    fnt.links.new(fem.outputs[0], fmix.inputs[2])
    fnt.links.new(fmix.outputs[0], fout.inputs["Surface"])
    me.materials.append(floor)
    studio.objects.link(bpy.data.objects.new("PF_Floor", me))

    def sun(name, rot, strength, color, angle):
        li = bpy.data.lights.new("PF_" + name, 'SUN')
        li.energy, li.color, li.angle = strength, color, math.radians(angle)
        ob = bpy.data.objects.new("PF_" + name, li)
        ob.rotation_euler = [math.radians(a) for a in rot]
        studio.objects.link(ob)

    sun("Key",  (48, 0, -34), 3.0, (1.00, 0.97, 0.93), 25)
    sun("Fill", (72, 0, 48),  0.40, (0.86, 0.90, 1.00), 60)
    sun("Rim",  (52, 0, 155), 1.6, (0.90, 0.93, 1.00), 10)

    cam = bpy.data.cameras.new("PF_Camera")
    cam.lens, cam.sensor_width = 200, 36
    cob = bpy.data.objects.new("PF_Camera", cam)
    studio.objects.link(cob)
    if TURNAROUND:
        width, cx, cz = 1344 * S, (672 - U0) * S, (V0 - 378) * S
        res = (1920, 1080)
    else:
        width, cx, cz = HEIGHT * 1.12, 0.0, HEIGHT / 2
        res = (1080, 1350)
        width *= res[0] / res[1]
    fit = width * max(1.0, res[1] / res[0])
    cob.location = (cx, -fit * cam.lens / cam.sensor_width, cz)
    cob.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cob
    scene.render.resolution_x, scene.render.resolution_y = res

    if TURNAROUND:
        for name, x, deg in (("Side", (688 - U0) * S, -90), ("ThreeQuarter", (1047 - U0) * S, -35)):
            e = bpy.data.objects.new("PF_View_" + name, None)
            e.instance_type = 'COLLECTION'
            e.instance_collection = MODEL
            e.location = (x, 0, 0)
            e.rotation_euler = (0, 0, math.radians(deg))
            e.empty_display_size = .05
            studio.objects.link(e)

        txt = material("Label", (172, 173, 176), emit=True)
        def label(body, u, v, size, align='CENTER'):
            cu = bpy.data.curves.new("PF_Text", 'FONT')
            cu.body, cu.size, cu.align_x = body, size * S, align
            ob = bpy.data.objects.new("PF_Text_" + body, cu)
            ob.location = P(u, v, W0)
            ob.rotation_euler = (math.radians(90), 0, 0)
            cu.materials.append(txt)
            studio.objects.link(ob)
        label("OPTION C: PLANAR PUPPET FRAME", 19, 32, 19, 'LEFT')
        label("FRONT", 302.75, 732, 19)
        label("SIDE", 672, 732, 19)
        label("3/4", 1036, 732, 19)

    for engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            pass
    try:
        scene.view_settings.view_transform = 'Standard'
    except TypeError:
        pass

# =============================================================================
# รายละเอียดเสริม: ร่องแผ่นเกราะ ข้อต่อ แผ่นหน้าท้อง
# =============================================================================
def part(name):
    return next(o for o, _ in PARTS if o.name == "PF_" + name)

def seam(name, pts, view='front', width=.75):
    """ปูร่องบนชิ้นงานชื่อ name (ใช้ bone เดียวกับชิ้นนั้น)"""
    ob, bone = next(p for p in PARTS if p[0].name == "PF_" + name)
    groove("Seam_%d" % len(PARTS) + (".R" if name.endswith(".R") else ""), ob, pts, view, bone, width)

def detail_center():
    # โครงรอบแผ่นข้างหัว
    outline = [(650,96), (666,84), (683,80), (700,83), (710,92), (712.5,115),
               (702,135), (678,140), (651,136), (648.5,115), (650,96)]
    for view in ('side', 'side+'):
        seam("Head_Shell", outline, view, .9)
    # ปกเสื้อเชื่อมซ้ายขวา + ลิ้นกลางอก
    plate("Yoke", {"a": (20, 188, 660), "b": (9.5, 196.5, 654), "c": (0, 197, 654),
                   "d": (0, 207, 653), "e": (10, 206, 654), "f": (23, 200, 658)},
          ["a b e f", "b c d e"], 8, "white", "chest", .7)
    for f in (lambda u: u, mu):
        seam("Chest_Plate", [(f(267),212), (f(262),233), (f(270),242)])
        seam("UnderBust", [(f(266),266), (f(281),272), (f(290),268)])
    seam("Chest_Plate", [(273,243), (mu(273),243)])
    # แผ่นหกเหลี่ยมหน้าท้อง
    hull("Ab_Core_Up", sym([(291,275,640), (287,287,636), (293,299,639),
                            (291,276,650), (288,287,650), (294,298,650)]), "mid", "spine", .8)
    hull("Ab_Core_Low", sym([(290,310,641), (289,323,637), (296,341,640),
                             (290,311,650), (289,323,650), (296,340,650)]), "mid", "spine", .8)
    for v in (171, 183):
        torus("Neck_Ring%d" % v, (U0, v, 686), (0,0,1), 14.5, 1.3, "mid", "neck")

def detail_v3():
    """v3: อุดช่องเอว + ร่องแผ่นเกราะเพิ่มตามภาพ"""
    hull("Waist_Fill", sym([(285,297,645), (286,311,645), (283,297,664), (283,311,664)]),
         "dark", "spine", .5)
    for f in (lambda u: u, mu):
        seam("Yoke", [(f(284),190), (f(295),202), (f(302.75),202)], width=.6)
        seam("UnderBust", [(f(258),259), (f(272),256), (f(290),264), (f(302.75),264)], width=.9)
        seam("Pelvis_Front", [(f(255),340), (f(286),347), (f(302.75),348)], width=.9)

def detail_limbs():
    # สะพานส้นเท้าใต้ข้อเท้า
    hull("Foot_Bridge.R", [(u, v, w) for u in (236, 264)
                           for v, w in ((677,684), (676,702), (697,690), (697,703))],
         "white", "foot.R", .6)
    seam("Foot_Instep.R", [(236,677), (250,674), (264,677)], width=.9)
    seam("Shin.R", [(236,579), (246,563), (250,540)], width=.55)
    seam("Thigh.R", [(645,405), (668,420), (690,436), (711,437)], 'side', .6)
    seam("Shoulder_Cap.R", [(682,204), (690,215), (690,232), (682,238)], 'side', .6)
    seam("Forearm.R", [(219,318), (209,341), (207,366)], width=.55)
    # รอยต่อปลายเท้า / ส้น
    seam("Foot_Toe.R", [(236,685), (250,682), (264,685)], width=1.1)
    seam("Foot_Toe.R", [(624,691), (640,684), (655,689)], 'side', 1.0)
    seam("Foot_Heel.R", [(698,682), (710,677), (720,684)], 'side', .9)
    # ปลอกยางข้อเท้าเป็นปล้อง
    for i, v in enumerate((644, 648.5, 653)):
        torus("Ankle_Bellows%d.R" % i, (253, v, 692), (0,0,1), 9.5, 1.5, "dark", "shin.R")
    # ปลอกทองแดงเหนือ/ใต้สะบ้า
    cyl("Knee_BandUp.R", (260,493,674), (0,0,1), 7, 3, "copper", "thigh.R", 16)
    cyl("Knee_BandLow.R", (260,538,682), (0,0,1), 7, 3, "dark", "shin.R", 16)
    # วงแหวนเบ้าสะโพก + หมุด
    torus("Hip_Rim.R", (271.5,376,662.5), (-.15,-1,-.05), 8, 1.3, "dark", "thigh.R")
    cyl("Hip_Screw.R", (271.5,376,662), (-.15,-1,-.05), 3.5, 3, "dark", "thigh.R", 10)

# =============================================================================
# MAIN
# =============================================================================
def main():
    global MODEL
    cleanup()
    PARTS.clear()
    build_materials()
    MODEL = new_collection("PF_Model")

    build_head()
    build_neck()
    build_chest()
    build_abdomen()
    build_pelvis()
    detail_center()
    detail_v3()

    start = len(PARTS)
    build_leg()
    build_arm()
    detail_limbs()
    mirror_side(start)

    if CRISP_FACETS:
        for ob, _ in PARTS:
            if ob.name == "PF_Head_Shell":
                soft_face(ob)
            else:
                crisp_facets(ob)

    bpy.context.view_layer.update()
    if BUILD_RIG:
        build_rig()
    if BUILD_STUDIO:
        build_studio()

    print("Planar Puppet Frame: %d parts" % len(PARTS))

main()
