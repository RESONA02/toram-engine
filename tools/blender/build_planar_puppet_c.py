"""
Hero Planar Puppet Frame Builder (Option C) + toram-engine 1:1 Rig
=================================================================
Builds the audit-verified segmented Planar Puppet Frame (`Hero_PlanarPuppet_C`)
inside live Blender 5.2+ directly from `option_c_blueprint.json` (schema
`v2.1-second-audit-verified`), rigs it 1:1 for `toram-engine`'s R16 character
system (`src/game/16_hero_character.js`), runs hard topology/UV/weight/symmetry
gates, exports `.blend` + `.glb` (`export_yup=True`), and writes a JSON audit.

Coordinate convention (Blender native -> glTF +Y Up export):
  - Front = -Y  |  Back = +Y  |  Up = +Z (Sole = 0.0000, Crown = TARGET_HEIGHT)
  - Left  = +X (.L)  |  Right = -X (.R)

Blueprint `s_curve_cm_cog = [back_cm, front_cm]` where front is + and back is -:
  - y_blender = -y_cog_m  (so y_front = -front_m, y_back = -back_m)
"""

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

# =============================================================================
# 0. CONFIGURATION & PATHS
# =============================================================================
REPO_ROOT = r"C:\Users\XRAY\.gemini\antigravity\scratch\toram-engine"
BLUEPRINT_PATH = (
    r"C:\Users\XRAY\.gemini\antigravity\brain"
    r"\240f96bb-f09b-46c1-8c28-38050a046109\scratch\option_c_analysis"
    r"\option_c_blueprint.json"
)
EXPORT_DIR = os.path.join(REPO_ROOT, "assets", "models", "planar_puppet_c")
RENDER_DIR = (
    r"C:\Users\XRAY\.gemini\antigravity\brain"
    r"\473114f8-f343-4dcf-a758-33d63e05e39d\scratch\option_c_renders"
)

COLLECTION_NAME = "Planar_Puppet_C"
MESH_NAME = "Hero_PlanarPuppet_C"
RIG_NAME = "Planar_Puppet_Rig"

# Allow height override via env var or CLI `--height <val>`
TARGET_HEIGHT = float(os.environ.get("PUPPET_HEIGHT_M", "1.60"))
if "--height" in sys.argv:
    _hi = sys.argv.index("--height")
    if _hi + 1 < len(sys.argv):
        TARGET_HEIGHT = float(sys.argv[_hi + 1])

# Material indices
MAT_SHELL = 0
MAT_CORE = 1
MAT_COPPER = 2


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def load_blueprint():
    with open(BLUEPRINT_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    return col


def clear_collection(col):
    for obj in list(col.objects):
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Armature):
                bpy.data.armatures.remove(data)


def link_only_to_collection(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def get_or_create_materials(bp):
    specs = [
        ("Mat_Puppet_Shell", bp["materials"]["shell"]),
        ("Mat_Puppet_Core", bp["materials"]["graphite"]),
        ("Mat_Puppet_Copper", bp["materials"]["copper"]),
    ]
    mats = []
    for mat_name, info in specs:
        mat = bpy.data.materials.get(mat_name)
        if mat is None:
            mat = bpy.data.materials.new(mat_name)
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        bsdf = nodes.get("Principled BSDF")
        if bsdf is None:
            nodes.clear()
            out = nodes.new("ShaderNodeOutputMaterial")
            bsdf = nodes.new("ShaderNodeBsdfPrincipled")
            mat.node_tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        rgba = hex_to_linear_rgba(info["hex"])
        if mat_name == "Mat_Puppet_Copper":
            # Subtle recessed matte bronze so pivot rings never pop overly bright orange
            rgba = (rgba[0] * 0.62, rgba[1] * 0.56, rgba[2] * 0.52, rgba[3])
            roughness_val = max(float(info["roughness"]), 0.42)
        else:
            roughness_val = float(info["roughness"])
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = float(info["metallic"])
        bsdf.inputs["Roughness"].default_value = roughness_val
        # Viewport solid-mode preview color
        mat.diffuse_color = rgba
        mat.metallic = float(info["metallic"])
        mat.roughness = roughness_val
        mats.append(mat)
    return mats


# =============================================================================
# 1. PURE-QUAD GEOMETRY PRIMITIVE HELPERS
# =============================================================================
class PartBuilder:
    """Collects tagged pure-quad sub-meshes into a single BMesh."""

    def __init__(self):
        self.bm = bmesh.new()
        self.part_layer = self.bm.faces.layers.int.new("part_id")
        self.part_names = []
        self.part_bones = []
        self.part_mats = []

    def register_part(self, name, bone_name, mat_idx):
        pid = len(self.part_names)
        self.part_names.append(name)
        self.part_bones.append(bone_name)
        self.part_mats.append(mat_idx)
        return pid

    def _tag_faces(self, faces, pid, mat_idx):
        for f in faces:
            f[self.part_layer] = pid
            f.material_index = mat_idx
            f.smooth = True

    def add_quad_loft(self, rings, pid, mat_idx, cap_bottom=True, cap_top=True):
        """
        Loft a closed stack of planar/quasi-planar vertex rings (same len N).
        Automatically chooses outward winding via signed volume.
        Caps even-length rings (N=4, 6, 8, 10, 12) purely with QUADS (0 tris!).
        """
        n = len(rings[0])
        assert n >= 4 and n % 2 == 0, f"Ring count must be even >=4, got {n}"
        bm = self.bm
        vrings = [[bm.verts.new(Vector(p)) for p in r] for r in rings]
        created = []
        for r_i in range(len(vrings) - 1):
            r0 = vrings[r_i]
            r1 = vrings[r_i + 1]
            for i in range(n):
                j = (i + 1) % n
                created.append(bm.faces.new((r0[i], r0[j], r1[j], r1[i])))

        def _cap_ring_quads(ring, reverse=False):
            m = len(ring)
            # Pair opposite chords into pure quads!
            if m == 4:
                vs = list(reversed(ring)) if reverse else list(ring)
                created.append(bm.faces.new(vs))
            elif m == 6:
                # 2 quads sharing chord (0, 3)
                created.append(
                    bm.faces.new(
                        (ring[3], ring[2], ring[1], ring[0])
                        if reverse
                        else (ring[0], ring[1], ring[2], ring[3])
                    )
                )
                created.append(
                    bm.faces.new(
                        (ring[0], ring[5], ring[4], ring[3])
                        if reverse
                        else (ring[3], ring[4], ring[5], ring[0])
                    )
                )
            elif m == 8:
                # 3 quads: (0,1,2,7), (7,2,3,6), (6,3,4,5)
                quads = [
                    (ring[0], ring[1], ring[2], ring[7]),
                    (ring[7], ring[2], ring[3], ring[6]),
                    (ring[6], ring[3], ring[4], ring[5]),
                ]
                for q in quads:
                    created.append(bm.faces.new(tuple(reversed(q)) if reverse else q))
            elif m == 10:
                # Use strictly X-symmetric 5-poly cap when both centerline tips have clean depth (>2mm),
                # preventing asymmetric bevel chords on tilted caps (e.g. Head_Shell) while avoiding
                # near-collinear sliver tris on flat-front rings (e.g. Waist_BronzeBand / Abdomen_Core).
                if abs(ring[0].co.y - ring[1].co.y) > 0.002 and abs(ring[5].co.y - ring[4].co.y) > 0.002:
                    polys = [
                        (ring[0], ring[1], ring[9]),
                        (ring[1], ring[2], ring[8], ring[9]),
                        (ring[2], ring[3], ring[7], ring[8]),
                        (ring[3], ring[4], ring[6], ring[7]),
                        (ring[4], ring[5], ring[6]),
                    ]
                else:
                    polys = [
                        (ring[0], ring[1], ring[2], ring[9]),
                        (ring[9], ring[2], ring[3], ring[8]),
                        (ring[8], ring[3], ring[4], ring[7]),
                        (ring[7], ring[4], ring[5], ring[6]),
                    ]
                for p in polys:
                    created.append(bm.faces.new(tuple(reversed(p)) if reverse else p))
            elif m == 12:
                quads = [
                    (ring[0], ring[1], ring[2], ring[11]),
                    (ring[11], ring[2], ring[3], ring[10]),
                    (ring[10], ring[3], ring[4], ring[9]),
                    (ring[9], ring[4], ring[5], ring[8]),
                    (ring[8], ring[5], ring[6], ring[7]),
                ]
                for q in quads:
                    created.append(bm.faces.new(tuple(reversed(q)) if reverse else q))
            else:
                # General even polygon strip triangulation -> quads
                half = m // 2
                for k in range(half - 1):
                    q = (ring[k], ring[k + 1], ring[m - 2 - k], ring[m - 1 - k])
                    created.append(bm.faces.new(tuple(reversed(q)) if reverse else q))

        if cap_bottom:
            _cap_ring_quads(vrings[0], reverse=True)
        if cap_top:
            _cap_ring_quads(vrings[-1], reverse=False)

        # Ensure outward normals via signed volume
        bm.normal_update()
        vol = 0.0
        for f in created:
            vs = [v.co for v in f.verts]
            for i in range(1, len(vs) - 1):
                vol += vs[0].dot(vs[i].cross(vs[i + 1])) / 6.0
        if vol < 0.0:
            bmesh.ops.reverse_faces(bm, faces=created)
        self._tag_faces(created, pid, mat_idx)
        return created

    def add_quad_sphere(self, center, rx, ry, rz, pid, mat_idx, subdiv=2):
        """
        Pure-quad cube-projected ellipsoid (zero poles, zero tris).
        subdiv=2 -> 96 quads; subdiv=1 -> 24 quads.
        """
        bm = self.bm
        temp = bmesh.new()
        bmesh.ops.create_cube(temp, size=2.0)
        bmesh.ops.subdivide_edges(
            temp,
            edges=temp.edges[:],
            cuts=subdiv,
            use_grid_fill=True,
        )
        c = Vector(center)
        vmap = {}
        for v in temp.verts:
            d = v.co.normalized()
            p = Vector((c.x + d.x * rx, c.y + d.y * ry, c.z + d.z * rz))
            vmap[v.index] = bm.verts.new(p)
        created = []
        for f in temp.faces:
            created.append(bm.faces.new([vmap[v.index] for v in f.verts]))
        temp.free()
        # Outward check
        vol = 0.0
        for f in created:
            vs = [v.co - c for v in f.verts]
            for i in range(1, len(vs) - 1):
                vol += vs[0].dot(vs[i].cross(vs[i + 1])) / 6.0
        if vol < 0.0:
            bmesh.ops.reverse_faces(bm, faces=created)
        self._tag_faces(created, pid, mat_idx)
        return created

    def add_hinge_disc(self, center, radius, width, pid, mat_idx, axis="X", segs=12, rot_z=0.0):
        """
        Pure-quad chamfered mechanical hinge disc aligned along `axis`.
        `segs` must be even >= 6 (12 gives a super crisp circular/faceted disc).
        """
        c = Vector(center)
        half_w = width * 0.5
        rim_w = width * 0.36
        rim_r = radius * 0.86
        profile = [
            (-half_w, rim_r),
            (-rim_w, radius),
            (rim_w, radius),
            (half_w, rim_r),
        ]
        rings = []
        rot_m = Matrix.Rotation(rot_z, 3, "Z")
        for offset, r in profile:
            ring = []
            for i in range(segs):
                a = (2.0 * math.pi * i) / segs
                u = math.cos(a) * r
                v = math.sin(a) * r
                if axis == "X":
                    local = Vector((offset, u, v))
                elif axis == "Y":
                    local = Vector((u, offset, v))
                else:
                    local = Vector((u, v, offset))
                ring.append(c + (rot_m @ local))
            rings.append(ring)
        return self.add_quad_loft(rings, pid, mat_idx, cap_bottom=True, cap_top=True)

    def add_box_oriented(self, center, size_xyz, rot_matrix, pid, mat_idx):
        """Pure-quad oriented rectangular box (6 quads)."""
        cx, cy, cz = size_xyz[0] * 0.5, size_xyz[1] * 0.5, size_xyz[2] * 0.5
        c = Vector(center)
        corners = [
            (-cx, -cy, -cz),
            (cx, -cy, -cz),
            (cx, cy, -cz),
            (-cx, cy, -cz),
            (-cx, -cy, cz),
            (cx, -cy, cz),
            (cx, cy, cz),
            (-cx, cy, cz),
        ]
        r0 = [c + (rot_matrix @ Vector(p)) for p in corners[:4]]
        r1 = [c + (rot_matrix @ Vector(p)) for p in corners[4:]]
        return self.add_quad_loft([r0, r1], pid, mat_idx, cap_bottom=True, cap_top=True)


def oct_ring(cx, cy_center, z, rx, ry_front, ry_back, front_sharp=0.0, back_sharp=0.0, x_bias=0.0, rot_mat=None):
    """
    8-vertex symmetric anatomical ring (ordered counter-clockwise from +Y back -> -Y front).
    Index layout (perfectly X-symmetric!):
      0: (0, +ry_back + back_sharp)       [center back]
      1: (+0.72*rx, +0.68*ry_back)        [back-left]
      2: (+rx + x_bias, 0)                [side-left]
      3: (+0.70*rx, -0.70*ry_front)       [front-left]
      4: (0, -ry_front - front_sharp)     [center front]
      5: (-0.70*rx, -0.70*ry_front)       [front-right]
      6: (-rx - x_bias, 0)                [side-right]
      7: (-0.72*rx, +0.68*ry_back)        [back-right]
    """
    pts = [
        Vector((0.0, ry_back + back_sharp, 0.0)),
        Vector((0.72 * rx, 0.68 * ry_back, 0.0)),
        Vector((rx + x_bias, 0.0, 0.0)),
        Vector((0.70 * rx, -0.70 * ry_front, 0.0)),
        Vector((0.0, -ry_front - front_sharp, 0.0)),
        Vector((-0.70 * rx, -0.70 * ry_front, 0.0)),
        Vector((-rx - x_bias, 0.0, 0.0)),
        Vector((-0.72 * rx, 0.68 * ry_back, 0.0)),
    ]
    base = Vector((cx, cy_center, z))
    if rot_mat is not None:
        return [base + (rot_mat @ p) for p in pts]
    return [base + p for p in pts]


def mirror_x_rings(rings):
    """Mirror a list of rings across X=0 preserving outward order AND cap chord index 0."""
    out = []
    for r in rings:
        mir = [Vector((-p.x, p.y, p.z)) for p in r]
        out.append([mir[0]] + list(reversed(mir[1:])))
    return out


# =============================================================================
# 2. BUILD ALL 21 PLANAR PUPPET PARTS (1.60m MASTER, LINEARLY SCALABLE)
# =============================================================================
def build_puppet_geometry(bp, S):
    """
    Returns (pb: PartBuilder, pivots: dict[str, Vector], finger_data: dict).
    All coordinates scaled by S = TARGET_HEIGHT / 1.60.
    """
    pb = PartBuilder()
    H = 1.60 * S

    # Key joint pivot centers from blueprint (Blender Z-up, -Y forward, +X left)
    p_neck = Vector((0.0, 0.030 * S, 0.812 * H))
    p_waist = Vector((0.0, -0.002 * S, 0.610 * H))
    p_hips = Vector((0.0, 0.002 * S, 0.490 * H))
    p_chest = Vector((0.0, 0.000 * S, 0.675 * H))
    p_head = Vector((0.0, 0.008 * S, 0.836 * H))

    # Bilateral pivots (left = +X)
    p_shoulder_L = Vector((0.152 * S, 0.006 * S, 0.756 * H))
    p_elbow_L = Vector((0.218 * S, 0.012 * S, 0.626 * H))
    p_wrist_L = Vector((0.268 * S, -0.008 * S, 0.502 * H))

    p_hip_L = Vector((0.094 * S, 0.002 * S, 0.490 * H))
    p_knee_L = Vector((0.114 * S, -0.008 * S, 0.282 * H))
    p_ankle_L = Vector((0.128 * S, 0.044 * S, 0.048 * H))

    # Helper to build an exact X-mirrored loft pair from an L-side ring list
    def add_mirrored_loft(rings_L, name_prefix, bone_name, mat_idx, cap_bottom=True, cap_top=True):
        pid_L = pb.register_part(f"{name_prefix}_L", bone_name.replace("{sfx}", "L"), mat_idx)
        pb.add_quad_loft(rings_L, pid_L, mat_idx, cap_bottom=cap_bottom, cap_top=cap_top)
        pid_R = pb.register_part(f"{name_prefix}_R", bone_name.replace("{sfx}", "R"), mat_idx)
        pb.add_quad_loft(mirror_x_rings(rings_L), pid_R, mat_idx, cap_bottom=cap_bottom, cap_top=cap_top)

    # Helper to build an exact X-mirrored oriented box pair from L-side params
    def add_mirrored_box(center_L, size_xyz, rot_mat_L, name_prefix, bone_name, mat_idx):
        pid_L = pb.register_part(f"{name_prefix}_L", bone_name.replace("{sfx}", "L"), mat_idx)
        pb.add_box_oriented(center_L, size_xyz, rot_mat_L, pid_L, mat_idx)
        pid_R = pb.register_part(f"{name_prefix}_R", bone_name.replace("{sfx}", "R"), mat_idx)
        mir = Matrix.Diagonal((-1.0, 1.0, 1.0))
        pb.add_box_oriented(
            Vector((-center_L.x, center_L.y, center_L.z)),
            size_xyz,
            mir @ rot_mat_L,
            pid_R,
            mat_idx,
        )

    # Helper for thin side copper pivot rings (left/right faces of dark housing)
    def add_side_pivot_rings(center, r_ring, w_ring, x_span, pid, mat_idx, segs=12):
        # Places two thin rings centered at center.x ± (x_span*0.5 - w_ring*0.5)
        off = (x_span * 0.5) - (w_ring * 0.45)
        for sx in (-1.0, 1.0):
            pb.add_hinge_disc(
                Vector((center.x + sx * off, center.y, center.z)),
                r_ring,
                w_ring,
                pid,
                mat_idx,
                axis="X",
                segs=segs,
            )

    # -------------------------------------------------------------------------
    # PART 1: Head_Shell (Loomis/Asaro planar puppet head matched closely to the
    #         3 uploaded close-up normal map refs: shorter/wider cranium crown,
    #         sharp vertical nose/face centerline ridge, crisp flat side temple
    #         & cheek planes, distinct brow/cheekbone horizontal breaks, pointed
    #         V-chin, and stepped jawline corner/gonion overhanging neck)
    # -------------------------------------------------------------------------
    pid_head = pb.register_part("Head_Shell", "mHead", MAT_SHELL)

    def head_planar_ring(
        z_pct,
        x_front_edge,
        x_side,
        x_back_edge,
        y_front_center,
        y_front_edge,
        y_side_front,
        y_side_back,
        y_back_edge,
        y_back_center,
        z_back_lift=0.0,
        z_side_back_lift=0.0,
        z_side_front_lift=0.0,
        z_front_edge_lift=0.0,
    ):
        """
        10-vertex exact X-symmetric planar head ring (counter-clockwise from +Y back -> -Y front).
        Separate anterior/posterior side verts (2/3 and 7/8) create a TRUE FLAT Loomis side plane!
        """
        z = z_pct * H
        zbl = z_back_lift * S
        zsbl = z_side_back_lift * S
        zsfl = z_side_front_lift * S
        zfel = z_front_edge_lift * S
        return [
            Vector((0.0,               y_back_center * S,  z + zbl)),         # 0: occiput center
            Vector((x_back_edge * S,   y_back_edge * S,    z + zbl * 0.945)), # 1: back-left (coplanar in Y)
            Vector((x_side * S,        y_side_back * S,    z + zsbl)),        # 2: side-left back (ear/jaw corner)
            Vector((x_side * S,        y_side_front * S,   z + zsfl)),        # 3: side-left front (gonion lift)
            Vector((x_front_edge * S,  y_front_edge * S,   z + zfel)),        # 4: front-left cheek/brow crease
            Vector((0.0,               y_front_center * S, z)),               # 5: sharp vertical centerline ridge
            Vector((-x_front_edge * S, y_front_edge * S,   z + zfel)),        # 6: front-right cheek/brow crease
            Vector((-x_side * S,       y_side_front * S,   z + zsfl)),        # 7: side-right front (gonion lift)
            Vector((-x_side * S,       y_side_back * S,    z + zsbl)),        # 8: side-right back (ear/jaw corner)
            Vector((-x_back_edge * S,  y_back_edge * S,    z + zbl * 0.945)), # 9: back-right (coplanar in Y)
        ]

    # Tuned proportions (1.60m master): head height = 0.162 * H (chin 0.838 -> crown 1.000)
    # Side-view lower jaw angles cleanly upward on a strictly coplanar plane from chin -> gonion -> ear.
    head_specs = [
        # (z_pct, x_fe,  x_side, x_be,  y_fc,   y_fe,   y_sf,   y_sb,   y_be,   y_bc,   z_bl,   z_sbl,  z_sfl,  z_fel)
        # 0: Crisp pointed V-chin tip with coplanar upward-angled jawline toward gonion/ear
        (0.838, 0.009, 0.032, 0.024, -0.104, -0.090, -0.032,  0.024,  0.064,  0.074,  0.0440, 0.0320, 0.0180, 0.0040),
        # 1: Lower jaw / gonion corner break angled upward toward ear
        (0.864, 0.044, 0.074, 0.056, -0.106, -0.082, -0.028,  0.048,  0.091,  0.106,  0.0240, 0.0175, 0.0095, 0.0022),
        # 2: Cheekbone / midface horizontal plane break
        (0.892, 0.054, 0.094, 0.072, -0.109, -0.086, -0.030,  0.058,  0.114,  0.130,  0.000, 0.000, 0.000, 0.000),
        # 3: Temple / brow horizontal plane break (razor vertical Loomis face plane + balanced occiput)
        (0.938, 0.060, 0.100, 0.078, -0.109, -0.084, -0.028,  0.062,  0.118,  0.130,  0.000, 0.000, 0.000, 0.000),
        # 4: Upper forehead bevel (fuller anime mannequin cranium)
        (0.968, 0.054, 0.091, 0.070, -0.094, -0.072, -0.024,  0.056,  0.108,  0.119,  0.000, 0.000, 0.000, 0.000),
        # 5: Rounded-facet crown rim
        (0.989, 0.036, 0.064, 0.050, -0.064, -0.050, -0.016,  0.044,  0.082,  0.094,  0.000, 0.000, 0.000, 0.000),
        # 6: Clean flat top crown cap (hits exact Z = 1.600m!)
        (1.000, 0.016, 0.030, 0.024, -0.030, -0.022, -0.008,  0.022,  0.040,  0.048,  0.000, 0.000, 0.000, 0.000),
    ]
    head_rings = [head_planar_ring(*sp) for sp in head_specs]
    pb.add_quad_loft(head_rings, pid_head, MAT_SHELL, cap_bottom=True, cap_top=True)

    # -------------------------------------------------------------------------
    # PART 2: Neck_Core (centered cleanly under skull base with angled mechanical
    #         collar groove sloping subtly down toward the front, matching side ref)
    # -------------------------------------------------------------------------
    pid_neck = pb.register_part("Neck_Core", "mNeck", MAT_CORE)
    neck_specs = [
        # (z_pct, cy, rx, ryf, ryb, front_drop)
        (0.784, 0.020, 0.046, 0.042, 0.046, 0.004),  # lower collar base tucked into chest deck
        (0.806, 0.020, 0.039, 0.035, 0.039, 0.006),  # lower collar lip below seam
        (0.812, 0.020, 0.034, 0.031, 0.035, 0.006),  # crisp angled mechanical collar groove
        (0.818, 0.020, 0.038, 0.035, 0.038, 0.006),  # upper neck cylinder
        (0.844, 0.018, 0.038, 0.034, 0.038, 0.003),
        (0.864, 0.016, 0.040, 0.035, 0.039, 0.000),  # tucked cleanly inside skull cavity
    ]
    neck_rings = []
    for z_pct, cy, rx, ryf, ryb, f_drop in neck_specs:
        r = oct_ring(0.0, cy * S, z_pct * H, rx * S, ryf * S, ryb * S)
        # Slope seam slightly down toward front (-Y) as seen in side reference
        fd = f_drop * S
        r[4].z -= fd
        r[3].z -= fd * 0.72
        r[5].z -= fd * 0.72
        r[2].z -= fd * 0.30
        r[6].z -= fd * 0.30
        neck_rings.append(r)
    pb.add_quad_loft(neck_rings, pid_neck, MAT_CORE, cap_bottom=True, cap_top=True)

    # -------------------------------------------------------------------------
    # PART 3: Neck_Struts (slim matte-bronze SCM cylinders seated inside Sternal_Notch_Plate)
    # -------------------------------------------------------------------------
    p0_ns = Vector((0.018 * S, -0.024 * S, 0.788 * H))
    p1_ns = Vector((0.035 * S,  0.004 * S, 0.866 * H))
    up_ns = (p1_ns - p0_ns).normalized()
    right_ns = up_ns.cross(Vector((0.0, 1.0, 0.0))).normalized()
    fwd_ns = right_ns.cross(up_ns).normalized()
    rm_ns = Matrix((right_ns, fwd_ns, up_ns)).transposed()
    ns_rings_L = []
    for t, rad in [(0.0, 0.0080), (0.5, 0.0074), (1.0, 0.0084)]:
        c_ns = p0_ns.lerp(p1_ns, t)
        ns_rings_L.append([
            p + c_ns
            for p in oct_ring(0.0, 0.0, 0.0, rad * S, rad * S, rad * S, rot_mat=rm_ns)
        ])
    add_mirrored_loft(ns_rings_L, "Neck_Strut", "mNeck", MAT_COPPER, cap_bottom=True, cap_top=True)

    # Posterior Nape Collar (clean curved shell wrapping the back half of Neck_Core
    # with an angled seam matching the side ref — NO thin shark-fin wedge!)
    pid_nape_lo = pb.register_part("Neck_Nape_Lower", "mNeck", MAT_SHELL)
    pid_nape_hi = pb.register_part("Neck_Nape_Upper", "mNeck", MAT_SHELL)

    def nape_wrap_ring(z_pct, cy, rx, y_front_side, y_back, f_drop=0.0):
        z = z_pct * H
        fd = f_drop * S
        # Strictly convex 6-vertex symmetric D-ring (zero collinear cap verts!)
        return [
            Vector((0.0,            (cy + y_back) * S,           z)),
            Vector((0.72 * rx * S,  (cy + y_back * 0.74) * S,    z - fd * 0.15)),
            Vector((rx * S,         (cy + y_front_side) * S,     z - fd * 0.55)),
            Vector((0.0,            (cy + y_front_side - 0.008) * S, z - fd * 0.55)),
            Vector((-rx * S,        (cy + y_front_side) * S,     z - fd * 0.55)),
            Vector((-0.72 * rx * S, (cy + y_back * 0.74) * S,    z - fd * 0.15)),
        ]

    nape_lo_rings = [
        nape_wrap_ring(0.790, 0.020, 0.050, 0.004, 0.049, 0.006),
        nape_wrap_ring(0.812, 0.020, 0.044, 0.004, 0.043, 0.008),
    ]
    nape_hi_rings = [
        nape_wrap_ring(0.818, 0.020, 0.042, 0.004, 0.041, 0.008),
        nape_wrap_ring(0.844, 0.018, 0.040, 0.004, 0.039, 0.004),
        nape_wrap_ring(0.864, 0.016, 0.041, 0.004, 0.038, 0.000),
    ]
    pb.add_quad_loft(nape_lo_rings, pid_nape_lo, MAT_SHELL, cap_bottom=True, cap_top=True)
    pb.add_quad_loft(nape_hi_rings, pid_nape_hi, MAT_SHELL, cap_bottom=True, cap_top=True)

    # -------------------------------------------------------------------------
    # PART 4: Chest_Shell (STAGE 1 1:1: inverted-U lower ribcage arch, 3-plane
    #         bust/sternum wedge with sharp horizontal crease at Z 73.6%,
    #         clean collarbone/trapezius deck, recessed sternal notch yoke,
    #         spine trench + scapula wings)
    # -------------------------------------------------------------------------
    pid_chest = pb.register_part("Chest_Shell", "mChest", MAT_SHELL)

    def chest_ring(
        z_pct, cy, rx, ryf, ryb, spine_inset, f_flat,
        front_z_lift=0.0, side_z_drop=0.0, back_z_lift=0.0, clav_z_lift=0.0,
        f_ratio=0.72
    ):
        z = z_pct * H
        cym = cy * S
        rxm = rx * S
        ryfm = ryf * S
        rybm = ryb * S
        sp_in = spine_inset * S
        fl = front_z_lift * H
        sd = side_z_drop * H
        bl = back_z_lift * H
        cl = clav_z_lift * H
        # 10-vertex ring: trapezius slope (+bl), sternal notch (fl), clavicle lift (+cl), spine trench
        pts = [
            Vector((0.0,          rybm - sp_in,         bl * 0.92)),          # 0: recessed center spine / trapezius base
            Vector((0.44 * rxm,   rybm,                 bl)),                 # 1: left scapula / trapezius hood
            Vector((0.92 * rxm,   0.50 * rybm,          bl * 0.42)),          # 2: back-left trapezius slope
            Vector((1.00 * rxm,  -0.08 * ryfm,         -sd)),                 # 3: outer shoulder / lower side-rib left
            Vector((f_ratio * rxm, -1.00 * ryfm,        fl * 0.78 + cl)),     # 4: front-left clavicle / pec arch
            Vector((0.0,         -ryfm - f_flat * S,    fl)),                 # 5: sternal notch / sternum apex
            Vector((-f_ratio * rxm, -1.00 * ryfm,       fl * 0.78 + cl)),     # 6: front-right clavicle / pec arch
            Vector((-1.00 * rxm, -0.08 * ryfm,         -sd)),                 # 7: outer shoulder / lower side-rib right
            Vector((-0.92 * rxm,  0.50 * rybm,          bl * 0.42)),          # 8: back-right trapezius slope
            Vector((-0.44 * rxm,  rybm,                 bl)),                 # 9: right scapula / trapezius hood
        ]
        return [Vector((p.x, cym + p.y, z + p.z)) for p in pts]

    chest_specs = [
        # (z_pct, cy, rx, ryf, ryb, spine_inset, f_flat, front_z_lift, side_z_drop, back_z_lift, clav_z_lift, f_ratio)
        (0.680,  0.000, 0.095, 0.084, 0.090, 0.015,  0.004,  0.014, 0.015, 0.000, 0.000, 0.70),  # under-bust cap (>2mm depth -> exact sym cap)
        (0.694, -0.002, 0.106, 0.104, 0.098, 0.016, -0.002,  0.006, 0.005, 0.000, 0.000, 0.66),  # lower bust curve swell
        (0.710, -0.004, 0.115, 0.119, 0.104, 0.017, -0.004,  0.001, 0.001, 0.000, 0.000, 0.63),  # lower-mid rounded bust fullness
        (0.726, -0.005, 0.119, 0.123, 0.106, 0.018, -0.004,  0.000, 0.000, 0.000, 0.000, 0.61),  # smooth rounded bust apex (no sharp wedge!)
        (0.744, -0.003, 0.118, 0.114, 0.104, 0.018, -0.003, -0.001, 0.002, 0.002, 0.002, 0.63),  # upper bust soft curved roll-off
        (0.764,  0.000, 0.115, 0.098, 0.100, 0.017, -0.001, -0.002, 0.005, 0.006, 0.005, 0.68),  # smooth curved upper chest slope
        (0.786,  0.004, 0.112, 0.079, 0.094, 0.016,  0.002, -0.004, 0.009, 0.010, 0.009, 0.72),  # collarbone / clavicle deck
        (0.800,  0.016, 0.080, 0.056, 0.072, 0.014,  0.004, -0.010, 0.003, 0.018, 0.000, 0.72),  # trapezius hood cap (>2mm depth -> exact sym cap)
    ]
    chest_rings = [chest_ring(*sp) for sp in chest_specs]
    pb.add_quad_loft(chest_rings, pid_chest, MAT_SHELL, cap_bottom=True, cap_top=True)

    # Distinct beveled inverted-U Lower Ribcage Arch Frame (1:1 front & side ref)
    # Tightened flat center bridge hugging Abs_Upper_Plate with smoothly tapered rib wings.
    pid_ribarch = pb.register_part("Chest_RibArch", "mChest", MAT_SHELL)

    def rib_arch_ring(z_pct, cy, rx, ryf, ryb, f_w, f_drop_corner, side_drop, spine_in):
        z = z_pct * H
        cym = cy * S
        rxm = rx * S
        ryfm = ryf * S
        rybm = ryb * S
        fw = f_w * S
        fc = f_drop_corner * H
        sd = side_drop * H
        si = spine_in * S
        pts = [
            Vector((0.0,          rybm - si,     -0.004 * H)),    # 0: spine center
            Vector((0.46 * rxm,   rybm,          -0.006 * H)),    # 1: back-left
            Vector((0.92 * rxm,   0.46 * rybm,   -sd * 0.65)),    # 2: back-left flank
            Vector((1.00 * rxm,  -0.06 * ryfm,   -sd)),           # 3: outer lower rib wing left
            Vector((fw,          -ryfm,          -fc)),           # 4: arch corner left (inverted-U shoulder!)
            Vector((0.0,         -ryfm - 0.002 * S, 0.0)),        # 5: arch center front (crisp flat top bridge)
            Vector((-fw,         -ryfm,          -fc)),           # 6: arch corner right
            Vector((-1.00 * rxm, -0.06 * ryfm,   -sd)),           # 7: outer lower rib wing right
            Vector((-0.92 * rxm,  0.46 * rybm,   -sd * 0.65)),    # 8: back-right flank
            Vector((-0.46 * rxm,  rybm,          -0.006 * H)),    # 9: back-right
        ]
        return [Vector((p.x, cym + p.y, z + p.z)) for p in pts]

    ribarch_specs = [
        # (z_pct, cy, rx, ryf, ryb, f_w, f_drop_corner, side_drop, spine_in)
        (0.678,  0.002, 0.097, 0.079, 0.090, 0.046, 0.006, 0.019, 0.012),  # fuller lower rib wings framing widened waist
        (0.690, -0.001, 0.105, 0.087, 0.097, 0.051, 0.007, 0.021, 0.013),  # proud beveled rib frame
        (0.700, -0.002, 0.103, 0.084, 0.095, 0.049, 0.005, 0.016, 0.013),  # tucks cleanly into chest bust undercut
    ]
    pb.add_quad_loft(
        [rib_arch_ring(*sp) for sp in ribarch_specs],
        pid_ribarch,
        MAT_SHELL,
        cap_bottom=True,
        cap_top=True,
    )

    # Crisp visible U/Trapezoid Sternal Notch Bezel seated cleanly on the front
    # clavicle deck flanking the SCM strut landings (matching front/3Q refs)
    pid_snotch = pb.register_part("Sternal_Notch_Plate", "mChest", MAT_SHELL)
    sn_rings = []
    for z_pct, hw_b, hw_f, y_front, y_back in [
        (0.785, 0.038, 0.029, -0.052, -0.016),
        (0.790, 0.039, 0.029, -0.050, -0.014),
        (0.796, 0.034, 0.024, -0.048, -0.014),
    ]:
        z = z_pct * H
        sn_rings.append([
            Vector((-hw_b * S, y_back * S,  z + 0.002 * S)),
            Vector(( hw_b * S, y_back * S,  z + 0.002 * S)),
            Vector(( hw_f * S, y_front * S, z - 0.002 * S)),
            Vector((-hw_f * S, y_front * S, z - 0.002 * S)),
        ])
    pb.add_quad_loft(sn_rings, pid_snotch, MAT_SHELL, cap_bottom=True, cap_top=True)

    # Flush-integrated subtle trapezius/clavicle shoulder bevel plates flanking
    # the neck deck, flowing directly into the recessed shoulder socket rim
    clav_L_rings = []
    for t_z, x_in, x_out, y_f, y_b, z_in, z_out in [
        (0.0, 0.036, 0.104, -0.046, 0.052, 0.795, 0.781),
        (1.0, 0.040, 0.100, -0.040, 0.046, 0.801, 0.785),
    ]:
        clav_L_rings.append([
            Vector((x_in * S,  y_b * S, z_in * H)),
            Vector((x_out * S, y_b * S - 0.006 * S, z_out * H)),
            Vector((x_out * S, y_f * S + 0.006 * S, z_out * H - 0.007 * S)),
            Vector((x_in * S,  y_f * S + 0.002 * S, z_in * H - 0.006 * S)),
        ])
    add_mirrored_loft(clav_L_rings, "Clavicle_BevelPlate", "mChest", MAT_SHELL)

    # Split 2-panel beveled scapula wing plates enlarged to match reference back silhouette (flush with ribcage)
    scw_L_rings = []
    for z_pct, y_in, y_out, x_in, x_out in [
        (0.676, 0.078, 0.090, 0.028, 0.089),
        (0.716, 0.086, 0.106, 0.022, 0.107),
        (0.758, 0.086, 0.109, 0.022, 0.111),
        (0.788, 0.078, 0.094, 0.028, 0.093),
    ]:
        z = z_pct * H
        scw_L_rings.append([
            Vector((x_in * S,  y_in * S,  z)),
            Vector((x_out * S, y_in * S,  z)),
            Vector((x_out * S, y_out * S - 0.006 * S, z)),
            Vector(((x_in + x_out) * 0.55 * S, y_out * S, z)),
            Vector((x_in * S,  y_out * S - 0.004 * S, z)),
            Vector((x_in * S,  (y_in + y_out) * 0.5 * S, z)),
        ])
    add_mirrored_loft(scw_L_rings, "Scapula_Wing", "mChest", MAT_SHELL)

    # Dorsal graphite spine channel filler recessed crisply inside spine trench
    pid_spine_ch = pb.register_part("Spine_Channel_Core", "mChest", MAT_CORE)
    sp_specs = [
        (0.668, 0.076, 0.012, 0.014, 0.018),
        (0.734, 0.090, 0.012, 0.014, 0.018),
        (0.792, 0.078, 0.012, 0.014, 0.016),
    ]
    sp_rings = [
        oct_ring(0.0, cy * S, z_pct * H, rx * S, ryf * S, ryb * S)
        for z_pct, cy, rx, ryf, ryb in sp_specs
    ]
    pb.add_quad_loft(sp_rings, pid_spine_ch, MAT_CORE, cap_bottom=True, cap_top=True)

    # -------------------------------------------------------------------------
    # PART 5: Abdomen_Core + 2-Tier Sculpted Shell Armor Plates (1:1 front/side)
    #   - Recessed dark graphite inner core (`Abdomen_Core`) fills seams cleanly
    #   - Tier 1: `Abs_Upper_Plate` (trapezoid tucked inside inverted-U rib arch)
    #           + `Abs_Oblique_L/R` (angled flank panels under rib wings)
    #   - Tier 2: `Abs_Lower_Plate` (iconic shield with upper M/V-notch!)
    #           + `Abs_LowerFlank_L/R` (tapered flanks flaring into pelvis V-belt)
    # -------------------------------------------------------------------------
    pid_abs = pb.register_part("Abdomen_Core", "mSpine", MAT_CORE)

    def abs_ring(z_pct, cy, rx, ryf, ryb, f_panel_w, seam_in, front_z_lift=0.0):
        z = z_pct * H
        cym = cy * S
        rxm = rx * S
        ryfm = ryf * S
        rybm = ryb * S
        sm = seam_in * S
        fl = front_z_lift * H
        fw = f_panel_w * S
        pts = [
            Vector((0.0,         rybm - sm,          0.0)),           # 0: center spine seam
            Vector((0.46 * rxm,  rybm,               0.0)),           # 1: back-left
            Vector((0.92 * rxm,  0.46 * rybm,        0.0)),           # 2: back-left flank
            Vector((1.00 * rxm, -0.04 * ryfm,        0.0)),           # 3: outer waist-left
            Vector((fw,         -0.98 * ryfm,        fl * 0.65)),     # 4: anterior flat panel left edge
            Vector((0.0,        -ryfm + sm,          fl)),            # 5: anterior center seam
            Vector((-fw,        -0.98 * ryfm,        fl * 0.65)),     # 6: anterior flat panel right edge
            Vector((-1.00 * rxm, -0.04 * ryfm,       0.0)),           # 7: outer waist-right
            Vector((-0.92 * rxm,  0.46 * rybm,       0.0)),           # 8: back-right flank
            Vector((-0.46 * rxm,  rybm,              0.0)),           # 9: back-right
        ]
        return [Vector((p.x, cym + p.y, z + p.z)) for p in pts]

    abs_specs = [
        # (z_pct, cy, rx, ryf, ryb, f_panel_w, seam_in, front_z_lift)
        # Widened athletic waist core matching reference waist-to-chest ratio (~0.68-0.72)
        (0.548,  0.004, 0.090, 0.075, 0.080, 0.036, 0.001, -0.006),
        (0.586,  0.002, 0.084, 0.073, 0.076, 0.034, 0.001, -0.002),
        (0.614,  0.002, 0.075, 0.065, 0.070, 0.030, 0.001,  0.000),  # balanced athletic waist pinch
        (0.630,  0.002, 0.079, 0.068, 0.073, 0.032, 0.001,  0.002),
        (0.654,  0.002, 0.087, 0.075, 0.079, 0.036, 0.001,  0.006),
        (0.680,  0.002, 0.092, 0.076, 0.081, 0.037, 0.001,  0.010),
    ]
    abs_rings = [abs_ring(*sp) for sp in abs_specs]
    pb.add_quad_loft(abs_rings, pid_abs, MAT_CORE, cap_bottom=True, cap_top=True)

    # Tier 1 Front Plate: Upper Abs Trapezoid (MAT_SHELL)
    # Widened crisp flat-front trapezoid filling Chest_RibArch seamlessly
    pid_abs_up = pb.register_part("Abs_Upper_Plate", "mSpine", MAT_SHELL)
    abs_up_rings = []
    for z_pct, hw_f, hw_b, y_front, y_back in [
        (0.616, 0.044, 0.037, -0.082, -0.046),  # bottom lip tucked neatly into lower V-notch!
        (0.625, 0.050, 0.043, -0.090, -0.050),  # crisp lower bevel
        (0.664, 0.056, 0.046, -0.092, -0.052),  # wide flat-front upper trapezoid (coplanar!)
        (0.678, 0.048, 0.039, -0.085, -0.048),  # angled top tuck cleanly under rib arch
    ]:
        z = z_pct * H
        abs_up_rings.append([
            Vector((hw_b * S,         y_back * S,            z)),
            Vector((hw_f * S,         (y_front + 0.009) * S, z)),
            Vector((hw_f * 0.68 * S,  y_front * S,           z)),
            Vector((-hw_f * 0.68 * S, y_front * S,           z)),
            Vector((-hw_f * S,        (y_front + 0.009) * S, z)),
            Vector((-hw_b * S,        y_back * S,            z)),
        ])
    pb.add_quad_loft(abs_up_rings, pid_abs_up, MAT_SHELL, cap_bottom=True, cap_top=True)

    # Tier 1 Oblique Flank Panels (MAT_SHELL, mirrored L/R)
    # Contoured 6-vert beveled wrap-around rings eliminating the boxy 3/4 overhang
    ob_L_rings = []
    for z_pct, x_in, x_out, y_f_in, y_f_out, y_b_in, y_b_out, z_out_drop in [
        (0.616, 0.044, 0.078, -0.068, -0.040, 0.056, 0.043, 0.000),
        (0.638, 0.048, 0.085, -0.072, -0.043, 0.062, 0.048, 0.004),
        (0.666, 0.048, 0.091, -0.070, -0.043, 0.068, 0.051, 0.013),
    ]:
        z = z_pct * H
        zod = z_out_drop * H
        x_mid = (x_in + x_out) * 0.56
        ring_xy = [
            (x_in,  y_b_in),
            (x_mid, y_b_in + 0.002),
            (x_out, y_b_out),
            (x_out, y_f_out),
            (x_mid, y_f_in + 0.006),
            (x_in,  y_f_in),
        ]
        # Strictly planar linear Z-tilt in X (zero cap twist -> exact L/R symmetry)
        ob_L_rings.append([
            Vector((vx * S, vy * S, z - ((vx - x_in) / (x_out - x_in)) * zod))
            for vx, vy in ring_xy
        ])
    add_mirrored_loft(ob_L_rings, "Abs_Oblique", "mSpine", MAT_SHELL)

    # Tier 2 Front Plate: Lower Abs V-Notch Shield (MAT_SHELL)
    # Widened shield with crisp M/V crest cupping Abs_Upper_Plate + flush Side continuity
    pid_abs_lo = pb.register_part("Abs_Lower_Plate", "mSpine", MAT_SHELL)
    abs_lo_rings = []
    for z_pct, hw_f, hw_b, y_front, y_back, center_dip, side_lift in [
        # (z_pct, hw_f, hw_b, y_front, y_back, center_dip_H, side_lift_H)
        (0.548, 0.042, 0.037, -0.090, -0.048, 0.000, 0.000),  # flush top of groin shield
        (0.560, 0.050, 0.045, -0.098, -0.050, 0.000, 0.000),  # crisp lower bevel
        (0.602, 0.054, 0.049, -0.092, -0.048, 0.000, 0.002),  # flat angled front plane (coplanar!)
        (0.618, 0.056, 0.051, -0.085, -0.046, 0.009, 0.010),  # crisp deepened M/V-notch cupping upper abs!
    ]:
        z = z_pct * H
        cd = center_dip * H
        sl = side_lift * H
        # Strictly X-symmetric 6-vert ring (zero non-planar cap twist, 0.000mm bevel sym!)
        abs_lo_rings.append([
            Vector((0.0,       y_back * S,            z)),
            Vector((hw_b * S,  y_back * S,            z + sl * 0.4)),
            Vector((hw_f * S,  (y_front + 0.009) * S, z + sl)),
            Vector((0.0,       (y_front - 0.001) * S, z - cd)),
            Vector((-hw_f * S, (y_front + 0.009) * S, z + sl)),
            Vector((-hw_b * S, y_back * S,            z + sl * 0.4)),
        ])
    pb.add_quad_loft(abs_lo_rings, pid_abs_lo, MAT_SHELL, cap_bottom=True, cap_top=True)

    # Tier 2 Lower Flank Panels (MAT_SHELL, mirrored L/R)
    # Contoured 6-vert hourglass flare flowing cleanly into Pelvis_Wing (zero stair-step)
    lf_L_rings = []
    for z_pct, x_in, x_out, y_f_in, y_f_out, y_b_in, y_b_out, z_out_drop in [
        (0.548, 0.047, 0.120, -0.080, -0.048, 0.072, 0.060, 0.008),  # meets Pelvis_Wing top seamlessly!
        (0.578, 0.049, 0.098, -0.074, -0.046, 0.066, 0.054, 0.004),
        (0.612, 0.049, 0.079, -0.068, -0.042, 0.056, 0.046, 0.001),
    ]:
        z = z_pct * H
        zod = z_out_drop * H
        x_mid = (x_in + x_out) * 0.56
        ring_xy = [
            (x_in,  y_b_in),
            (x_mid, y_b_in + 0.002),
            (x_out, y_b_out),
            (x_out, y_f_out),
            (x_mid, y_f_in + 0.006),
            (x_in,  y_f_in),
        ]
        # Strictly planar linear Z-tilt in X (zero cap twist -> exact L/R symmetry)
        lf_L_rings.append([
            Vector((vx * S, vy * S, z - ((vx - x_in) / (x_out - x_in)) * zod))
            for vx, vy in ring_xy
        ])
    add_mirrored_loft(lf_L_rings, "Abs_LowerFlank", "mSpine", MAT_SHELL)

    # -------------------------------------------------------------------------
    # PART 6: Waist_BronzeBand (deeply RECESSED inside the dark graphite waist
    #         pinch crease so no orange speck peeks through the front V-notch)
    # -------------------------------------------------------------------------
    pid_wb = pb.register_part("Waist_BronzeBand", "mSpine", MAT_COPPER)
    wb_specs = [
        (0.612, 0.002, 0.071, 0.059, 0.065, 0.028, 0.000, -0.002),
        (0.616, 0.002, 0.072, 0.060, 0.066, 0.028, 0.000, -0.002),
        (0.620, 0.002, 0.071, 0.059, 0.065, 0.028, 0.000, -0.002),
    ]
    pb.add_quad_loft([abs_ring(*sp) for sp in wb_specs], pid_wb, MAT_COPPER, cap_bottom=True, cap_top=True)

    # Small flush dorsal copper pin recessed at Z 61.2%
    pid_dpin = pb.register_part("Waist_DorsalPin", "mSpine", MAT_COPPER)
    pb.add_box_oriented(
        Vector((0.0, 0.064 * S, 0.612 * H)),
        (0.010 * S, 0.006 * S, 0.008 * S),
        Matrix.Identity(3),
        pid_dpin,
        MAT_COPPER,
    )

    # -------------------------------------------------------------------------
    # PART 7: 3-Piece Pelvis (1:1 front & side ref)
    #   - Recessed dark `Pelvis_InnerCore`
    #   - Center pentagonal `Pelvis_Groin_Shield` meeting `Abs_Lower_Plate`
    #   - Left/Right angled `Pelvis_Wing_L/R` V-belt panels with hip cutouts
    #   - Smooth rounded-bevel `Pelvis_Glute_L/R` wrapping seamlessly in side view
    # -------------------------------------------------------------------------
    pid_pelvis_core = pb.register_part("Pelvis_InnerCore", "mHips", MAT_CORE)
    pc_specs = [
        (0.456, 0.004, 0.054, 0.064, 0.066),
        (0.494, 0.004, 0.090, 0.074, 0.078),
        (0.538, 0.002, 0.094, 0.074, 0.080),
        (0.558, 0.002, 0.084, 0.070, 0.076),
    ]
    pb.add_quad_loft(
        [oct_ring(0.0, cy * S, zp * H, rx * S, ryf * S, ryb * S) for zp, cy, rx, ryf, ryb in pc_specs],
        pid_pelvis_core,
        MAT_CORE,
        cap_bottom=True,
        cap_top=True,
    )

    # Center Pentagonal Groin Shield (flat-fronted clean planar face, crisp angled
    # hip bevels, meeting Abs_Lower_Plate seamlessly at Z=0.548!)
    pid_groin = pb.register_part("Pelvis_Groin_Shield", "mHips", MAT_SHELL)
    groin_specs = [
        # (z_pct, half_w_front, half_w_back, y_front, y_back)
        (0.440, 0.024, 0.022, -0.058,  0.024),  # clean flat-front bottom tip
        (0.478, 0.038, 0.037, -0.088,  0.014),  # crisp diagonal sides flanking hip balls
        (0.520, 0.053, 0.049, -0.103, -0.034),  # balanced wide flat-front upper shield
        (0.548, 0.052, 0.044, -0.097, -0.042),  # top bevel meeting widened Abs_Lower_Plate!
    ]
    groin_rings = []
    for zp, hwf, hwb, yf, yb in groin_specs:
        z = zp * H
        groin_rings.append([
            Vector((hwb * S,         yb * S,            z)),
            Vector((hwf * S,         (yf + 0.009) * S,  z)),
            Vector((hwf * 0.62 * S,  yf * S,            z)),
            Vector((-hwf * 0.62 * S, yf * S,            z)),
            Vector((-hwf * S,        (yf + 0.009) * S,  z)),
            Vector((-hwb * S,        yb * S,            z)),
        ])
    pb.add_quad_loft(groin_rings, pid_groin, MAT_SHELL, cap_bottom=True, cap_top=True)

    # Left & Right Sculpted Pelvis V-Belt Side Wings (exact X-mirror)
    # Sleek angled V-belt chevron hugging the hip & arching cleanly over Hip_Ball_LR
    pwing_L_rings = []
    for z_pct, x_in, x_out, y_f_in, y_f_out, y_b_in, y_b_out, z_out_drop in [
        # (z_pct, x_in, x_out, y_f_in, y_f_out, y_b_in, y_b_out, z_out_drop_H)
        (0.515, 0.050, 0.142, -0.090, -0.048, 0.054, 0.074, 0.020),  # sleek raised arch opening Hip_Ball_LR
        (0.532, 0.049, 0.144, -0.092, -0.050, 0.060, 0.080, 0.018),  # crisp V-belt chevron outer crest
        (0.550, 0.048, 0.124, -0.084, -0.046, 0.060, 0.074, 0.012),  # flush with Abs_LowerFlank!
    ]:
        z = z_pct * H
        zd = z_out_drop * H
        x_mid = (x_in + x_out) * 0.54
        ring_xy = [
            (x_in,  y_b_in),
            (x_mid, y_b_out),
            (x_out, y_b_out - 0.018),
            (x_out, y_f_out),
            (x_mid, y_f_in + 0.008),
            (x_in,  y_f_in),
        ]
        # Strictly planar linear Z-tilt in X (zero cap twist -> exact L/R symmetry & razor plane!)
        pwing_L_rings.append([
            Vector((vx * S, vy * S, z - ((vx - x_in) / (x_out - x_in)) * zd))
            for vx, vy in ring_xy
        ])
    add_mirrored_loft(pwing_L_rings, "Pelvis_Wing", "mHips", MAT_SHELL)

    # Back Glutes (widened +6mm to flow continuously from Pelvis_Wing into trimmed thigh top)
    glute_L_rings = []
    for zp, x_in, x_out, y_in, y_out in [
        (0.456, 0.014, 0.062, 0.022, 0.072),
        (0.480, 0.011, 0.102, 0.022, 0.094),
        (0.504, 0.011, 0.114, 0.024, 0.102),
        (0.524, 0.012, 0.112, 0.026, 0.102),
        (0.542, 0.016, 0.092, 0.030, 0.088),
    ]:
        z = zp * H
        glute_L_rings.append([
            Vector((x_in * S,  y_in * S, z)),
            Vector((x_out * S, y_in * S + 0.010 * S, z)),
            Vector((x_out * S, y_out * S - 0.018 * S, z)),
            Vector(((x_in + x_out) * 0.52 * S, y_out * S, z)),
            Vector((x_in * S,  y_out * S - 0.014 * S, z)),
            Vector((x_in * S,  (y_in + y_out) * 0.5 * S, z)),
        ])
    add_mirrored_loft(glute_L_rings, "Pelvis_Glute", "mHips", MAT_SHELL)

    # -------------------------------------------------------------------------
    # BILATERAL PARTS (EXACT X-MIRRORED .L -> .R)
    # -------------------------------------------------------------------------
    def build_arm_chain(side):
        sfx = "L" if side > 0 else "R"
        s_ball = Vector((side * p_shoulder_L.x, p_shoulder_L.y, p_shoulder_L.z))
        elbow = Vector((side * p_elbow_L.x, p_elbow_L.y, p_elbow_L.z))
        wrist = Vector((side * p_wrist_L.x, p_wrist_L.y, p_wrist_L.z))

        # Axis frames for upper arm & forearm
        ua_dir = (elbow - s_ball).normalized()  # pointing down-out
        fa_dir = (wrist - elbow).normalized()

        # PART 8: Shoulder_Ball_LR (graphite quad-sphere, 6.2cm dia tucked cleanly inside cap)
        pid_sb = pb.register_part(f"Shoulder_Ball_{sfx}", "mChest", MAT_CORE)
        pb.add_quad_sphere(s_ball, 0.031 * S, 0.031 * S, 0.031 * S, pid_sb, MAT_CORE, subdiv=2)

        # PART 8b: Shoulder Socket Housing (crisp flanged circular collar disc visible in front/3Q/side)
        pid_ss = pb.register_part(f"Shoulder_Socket_{sfx}", "mChest", MAT_CORE)
        ss_center = Vector((side * 0.130 * S, s_ball.y, s_ball.z - 0.003 * S))
        pb.add_hinge_disc(ss_center, 0.042 * S, 0.016 * S, pid_ss, MAT_CORE, axis="X", segs=12)

        # PART 9: Shoulder_Cap_LR (shifted -3mm inward to close socket notch cleanly)
        pid_sc = pb.register_part(f"Shoulder_Cap_{sfx}", f"COR_ShoulderCap.{sfx}", MAT_SHELL)
        sc_cx = 0.143 * S
        sc_cy = 0.006 * S
        sc_specs = [
            # (z_pct, x_shift, rx, ryf, ryb, f_sh, b_sh, tilt_slope_z)
            (0.710,  0.018, 0.038, 0.043, 0.043, 0.003, 0.003,  0.003),  # snug lower deltoid rim close to UpperArm
            (0.750,  0.020, 0.048, 0.056, 0.056, 0.007, 0.006,  0.008),  # crisp diamond lateral facet break
            (0.779,  0.005, 0.043, 0.048, 0.048, 0.006, 0.005,  0.010),  # sloped deltoid flowing off clavicle
            (0.792, -0.016, 0.025, 0.030, 0.030, 0.003, 0.003,  0.012),  # tightened inner ridge meeting deck
        ]
        sc_rings_L = []
        for z_pct, xs, rx, ryf, ryb, fs, bs, tilt_z in sc_specs:
            r = oct_ring(sc_cx + xs * S, sc_cy, z_pct * H, rx * S, ryf * S, ryb * S, fs * S, bs * S)
            # Tilt each ring so inner (-X on L-side) sits higher and outer (+X) slopes down cleanly
            cx_ring = sc_cx + xs * S
            half_w = max(rx * S, 1e-5)
            for v in r:
                # normalized position across width: -1 inner, +1 outer
                u = (v.x - cx_ring) / half_w
                v.z -= u * tilt_z * S
            sc_rings_L.append(r)
        pb.add_quad_loft(sc_rings_L if side > 0 else mirror_x_rings(sc_rings_L), pid_sc, MAT_SHELL, cap_bottom=True, cap_top=True)

        # PART 10: UpperArm_LR (tucked cleanly under deltoid cap & snug against elbow hinge)
        pid_ua = pb.register_part(f"UpperArm_{sfx}", f"mShoulder{sfx}", MAT_SHELL)
        ua_up = -ua_dir
        ua_fwd = Vector((0.0, -1.0, 0.0))
        ua_right = ua_fwd.cross(ua_up).normalized()
        ua_fwd = ua_up.cross(ua_right).normalized()
        ua_rot = Matrix((ua_right, ua_fwd, ua_up)).transposed()
        ua_specs = [
            # (t from elbow->shoulder, rx, ryf, ryb, f_sh)
            (0.050, 0.032, 0.034, 0.033, 0.002),  # snug right onto double-clevis elbow housing!
            (0.320, 0.037, 0.039, 0.037, 0.002),  # sleek crisp flat-sided sleeve
            (0.620, 0.042, 0.045, 0.040, 0.003),  # fuller bicep/outer plane
            (0.895, 0.039, 0.042, 0.040, 0.002),  # tucked deeper under deltoid cap (zero gap)
        ]
        ua_rings = []
        for t, rx, ryf, ryb, fs in ua_specs:
            c_pt = elbow + (s_ball - elbow) * t
            r = oct_ring(0.0, 0.0, 0.0, rx * S, ryf * S, ryb * S, fs * S, 0.002 * S, rot_mat=ua_rot)
            r = [p + c_pt for p in r]
            if side < 0:
                r = list(reversed(r))
            ua_rings.append(r)
        pb.add_quad_loft(ua_rings, pid_ua, MAT_SHELL, cap_bottom=True, cap_top=True)

        # PART 11: Double-Clevis Circular Elbow Hinge (crisp Front/3Q double-clevis silhouette)
        pid_ec = pb.register_part(f"Elbow_Core_{sfx}", f"mElbow{sfx}", MAT_CORE)
        pb.add_hinge_disc(elbow, 0.026 * S, 0.025 * S, pid_ec, MAT_CORE, axis="X", segs=12)
        pid_eh = pb.register_part(f"Elbow_Housing_{sfx}", f"mElbow{sfx}", MAT_CORE)
        for sx_c in (-1.0, 1.0):
            pb.add_hinge_disc(
                Vector((elbow.x + sx_c * 0.0135 * S, elbow.y, elbow.z)),
                0.028 * S,
                0.011 * S,
                pid_eh,
                MAT_CORE,
                axis="X",
                segs=12,
            )
        pid_er = pb.register_part(f"Elbow_PivotRing_{sfx}", f"mElbow{sfx}", MAT_COPPER)
        add_side_pivot_rings(elbow, 0.022 * S, 0.0045 * S, 0.045 * S, pid_er, MAT_COPPER, segs=12)
        pid_ep = pb.register_part(f"Elbow_AxleCap_{sfx}", f"mElbow{sfx}", MAT_CORE)
        pb.add_hinge_disc(elbow, 0.0135 * S, 0.048 * S, pid_ep, MAT_CORE, axis="X", segs=10)

        # PART 12: Forearm_LR (sharpened brachioradialis peak -> slender wrist cuff)
        pid_fa = pb.register_part(f"Forearm_{sfx}", f"mForearmTwist{sfx}", MAT_SHELL)
        fa_up = -fa_dir
        fa_fwd = Vector((0.0, -1.0, 0.0))
        fa_right = fa_fwd.cross(fa_up).normalized()
        fa_fwd = fa_up.cross(fa_right).normalized()
        fa_rot = Matrix((fa_right, fa_fwd, fa_up)).transposed()
        fa_specs = [
            # (t from wrist->elbow, rx, ryf, ryb, f_sh, b_sh, x_bias)
            (0.050, 0.022, 0.023, 0.021, 0.003, 0.003, 0.001),  # crisp slender wrist cuff
            (0.360, 0.029, 0.032, 0.031, 0.004, 0.004, 0.002),  # straight crisp taper
            (0.720, 0.042, 0.046, 0.044, 0.007, 0.006, 0.005),  # sharpened brachioradialis peak!
            (0.952, 0.037, 0.039, 0.039, 0.004, 0.004, 0.002),  # snug elbow hinge cradle
        ]
        fa_rings = []
        for t, rx, ryf, ryb, fs, bs, xb in fa_specs:
            c_pt = wrist + (elbow - wrist) * t
            r = oct_ring(
                0.0, 0.0, 0.0, rx * S, ryf * S, ryb * S,
                fs * S, bs * S, x_bias=xb * S, rot_mat=fa_rot,
            )
            r = [p + c_pt for p in r]
            if side < 0:
                r = list(reversed(r))
            fa_rings.append(r)
        pb.add_quad_loft(fa_rings, pid_fa, MAT_SHELL, cap_bottom=True, cap_top=True)

        # PART 13: Wrist Joint (dark graphite ball + crisp thin matte-bronze cuff ring)
        pid_wb = pb.register_part(f"Wrist_Ball_{sfx}", f"mHand{sfx}", MAT_CORE)
        pb.add_quad_sphere(wrist, 0.021 * S, 0.021 * S, 0.021 * S, pid_wb, MAT_CORE, subdiv=1)
        pid_wr = pb.register_part(f"Wrist_CuffRing_{sfx}", f"mHand{sfx}", MAT_COPPER)
        pb.add_hinge_disc(wrist, 0.0235 * S, 0.0075 * S, pid_wr, MAT_COPPER, axis="Z", segs=12)

        # PART 14: Hand_5F_LR (palm tucked snug under wrist band + dorsal plate + knuckle pins)
        pid_palm = pb.register_part(f"Hand_Palm_{sfx}", f"mHand{sfx}", MAT_SHELL)
        palm_center = wrist + Vector((side * 0.004 * S, -0.006 * S, -0.042 * S))
        palm_specs = [
            (0.036, 0.025, 0.014, 0.014),  # wrist base
            (0.004, 0.033, 0.017, 0.016),  # mid palm
            (-0.032, 0.035, 0.016, 0.015), # knuckle bar
        ]
        palm_rings = []
        p_rot_L = Matrix.Rotation(math.radians(12.0), 3, "Y")
        palm_center_L = Vector((abs(palm_center.x), palm_center.y, palm_center.z))
        for dz, rx, ryf, ryb in palm_specs:
            raw = [
                Vector((0.0, ryf * S, dz * S)),
                Vector((ryf * 0.65 * S, ryb * 0.72 * S, dz * S)),
                Vector((ryf * S, 0.0, dz * S)),
                Vector((ryf * 0.70 * S, -rx * 0.72 * S, dz * S)),
                Vector((0.0, -rx * S, dz * S)),
                Vector((-ryb * 0.70 * S, -rx * 0.72 * S, dz * S)),
                Vector((-ryb * S, 0.0, dz * S)),
                Vector((-ryb * 0.65 * S, ryb * 0.72 * S, dz * S)),
            ]
            r = [palm_center_L + (p_rot_L @ p) for p in raw]
            if side < 0:
                r = [Vector((-p.x, p.y, p.z)) for p in reversed(r)]
            palm_rings.append(r)
        pb.add_quad_loft(palm_rings, pid_palm, MAT_SHELL, cap_bottom=True, cap_top=True)

        # Dorsal hand armor plate (beveled trapezoid shell over back of palm, 3.5mm thick)
        pid_dp = pb.register_part(f"Hand_DorsalPlate_{sfx}", f"mHand{sfx}", MAT_SHELL)
        dp_rings = []
        for dz, x_in, x_out, y_f, y_b in [
            (-0.032, 0.013, 0.0190, -0.028, 0.026),
            ( 0.002, 0.014, 0.0205, -0.027, 0.025),
            ( 0.032, 0.012, 0.0170, -0.021, 0.019),
        ]:
            raw = [
                Vector((x_in * S,  y_b * S, dz * S)),
                Vector((x_out * S, y_b * S - 0.003 * S, dz * S)),
                Vector((x_out * S, y_f * S + 0.003 * S, dz * S)),
                Vector((x_in * S,  y_f * S, dz * S)),
            ]
            r = [palm_center_L + (p_rot_L @ p) for p in raw]
            if side < 0:
                r = [Vector((-p.x, p.y, p.z)) for p in reversed(r)]
            dp_rings.append(r)
        pb.add_quad_loft(dp_rings, pid_dp, MAT_SHELL, cap_bottom=True, cap_top=True)

        # Articulated 4 fingers (Index, Middle, Ring, Pinky) + opposable Thumb
        # Tucked slightly closer laterally with natural inward curl
        finger_defs = [
            ("Index",  Vector((0.000, -0.022, -0.034)), [0.030, 0.022, 0.017], 0.0070, [18, 24, 20]),
            ("Middle", Vector((0.000, -0.007, -0.036)), [0.033, 0.024, 0.018], 0.0073, [22, 26, 22]),
            ("Ring",   Vector((0.000,  0.008, -0.035)), [0.031, 0.022, 0.017], 0.0068, [26, 28, 22]),
            ("Pinky",  Vector((0.000,  0.022, -0.032)), [0.024, 0.018, 0.014], 0.0060, [30, 32, 24]),
        ]
        finger_bones = {}
        # Curl gracefully INWARD toward the thigh (left hand curls toward -X, right toward +X)
        curl_axis = Vector((0.0, 1.0, 0.0)) if side > 0 else Vector((0.0, -1.0, 0.0))
        for fname, koff, lens, rad, curls in finger_defs:
            cur_pt = palm_center + Vector((side * koff.x * S, koff.y * S, koff.z * S))
            cur_dir = Vector((0.0, 0.0, -1.0))
            pts = [cur_pt.copy()]
            # Recessed dark graphite MCP knuckle pin
            pid_mcp = pb.register_part(f"Hand_Knuckle_{fname}MCP_{sfx}", f"mHand{sfx}", MAT_CORE)
            pb.add_quad_sphere(cur_pt, 0.0044 * S, 0.0044 * S, 0.0044 * S, pid_mcp, MAT_CORE, subdiv=1)
            for si, (slen, cdeg) in enumerate(zip(lens, curls), start=1):
                cur_dir = (Quaternion(curl_axis, math.radians(cdeg)) @ cur_dir).normalized()
                nxt_pt = cur_pt + cur_dir * (slen * S)
                bname = f"{fname}_0{si}.{sfx}"
                pid_f = pb.register_part(f"Hand_{fname}0{si}_{sfx}", bname, MAT_SHELL)
                up_f = (nxt_pt - cur_pt).normalized()
                side_f = curl_axis.normalized()
                fwd_f = up_f.cross(side_f).normalized()
                rm_f = Matrix((side_f, fwd_f, up_f)).transposed()
                taper = 1.0 - 0.14 * (si - 1)
                pb.add_box_oriented(
                    (cur_pt + nxt_pt) * 0.5,
                    (rad * 1.65 * taper * S, rad * 1.75 * taper * S, slen * 0.84 * S),
                    rm_f,
                    pid_f,
                    MAT_SHELL,
                )
                # Recessed inter-phalangeal dark graphite pin
                if si < 3:
                    pid_ip = pb.register_part(f"Hand_Knuckle_{fname}0{si}_{sfx}", bname, MAT_CORE)
                    pb.add_quad_sphere(nxt_pt, 0.0036 * taper * S, 0.0036 * taper * S, 0.0036 * taper * S, pid_ip, MAT_CORE, subdiv=1)
                cur_pt = nxt_pt
                pts.append(cur_pt.copy())
            finger_bones[f"{fname}.{sfx}"] = {"pts": pts, "curl_axis": curl_axis.copy()}

        # Opposable Thumb (exact mirror from L -> 0.000mm symmetry!)
        t_start_L = palm_center_L + Vector((-0.006 * S, -0.028 * S, 0.008 * S))
        t_dir_L = Vector((-0.42, -0.62, -0.66)).normalized()
        t_lens = [0.026, 0.022, 0.018]
        t_curls = [10, 18, 16]
        t_dorsal_L = Vector((-0.35, -0.88, 0.32)).normalized()
        t_curl_axis_L = t_dir_L.cross(t_dorsal_L).normalized()
        t_pts_L = [t_start_L.copy()]
        cur_pt = t_start_L.copy()
        cur_dir = t_dir_L.copy()
        # Thumb MCP graphite pin
        pid_tmcp = pb.register_part(f"Hand_Knuckle_ThumbMCP_{sfx}", f"mHand{sfx}", MAT_CORE)
        mcp_pos = t_start_L if side > 0 else Vector((-t_start_L.x, t_start_L.y, t_start_L.z))
        pb.add_quad_sphere(mcp_pos, 0.0044 * S, 0.0044 * S, 0.0044 * S, pid_tmcp, MAT_CORE, subdiv=1)
        for si, (slen, cdeg) in enumerate(zip(t_lens, t_curls), start=1):
            cur_dir = (Quaternion(t_curl_axis_L, math.radians(cdeg)) @ cur_dir).normalized()
            nxt_pt = cur_pt + cur_dir * (slen * S)
            bname = f"Thumb_0{si}.{sfx}"
            pid_t = pb.register_part(f"Hand_Thumb0{si}_{sfx}", bname, MAT_SHELL)
            up_t = (nxt_pt - cur_pt).normalized()
            d_t = (t_dorsal_L - up_t * t_dorsal_L.dot(up_t)).normalized()
            s_t = up_t.cross(d_t).normalized()
            rm_t = Matrix((s_t, d_t, up_t)).transposed()
            taper = 1.0 - 0.14 * (si - 1)
            c_box = (cur_pt + nxt_pt) * 0.5
            if side > 0:
                pb.add_box_oriented(
                    c_box,
                    (0.0145 * taper * S, 0.0155 * taper * S, slen * 0.84 * S),
                    rm_t,
                    pid_t,
                    MAT_SHELL,
                )
            else:
                mir_m = Matrix.Diagonal((-1.0, 1.0, 1.0))
                pb.add_box_oriented(
                    Vector((-c_box.x, c_box.y, c_box.z)),
                    (0.0145 * taper * S, 0.0155 * taper * S, slen * 0.84 * S),
                    mir_m @ rm_t,
                    pid_t,
                    MAT_SHELL,
                )
            if si < 3:
                pid_tip = pb.register_part(f"Hand_Knuckle_Thumb0{si}_{sfx}", bname, MAT_CORE)
                ip_pos = nxt_pt if side > 0 else Vector((-nxt_pt.x, nxt_pt.y, nxt_pt.z))
                pb.add_quad_sphere(ip_pos, 0.0036 * taper * S, 0.0036 * taper * S, 0.0036 * taper * S, pid_tip, MAT_CORE, subdiv=1)
            cur_pt = nxt_pt
            t_pts_L.append(cur_pt.copy())
        if side > 0:
            finger_bones["Thumb.L"] = {"pts": t_pts_L, "dorsal": t_dorsal_L.copy()}
        else:
            finger_bones["Thumb.R"] = {
                "pts": [Vector((-p.x, p.y, p.z)) for p in t_pts_L],
                "dorsal": Vector((-t_dorsal_L.x, t_dorsal_L.y, t_dorsal_L.z)).normalized(),
            }

        return finger_bones, palm_center

    def build_leg_chain(side):
        sfx = "L" if side > 0 else "R"
        hip = Vector((side * p_hip_L.x, p_hip_L.y, p_hip_L.z))
        knee = Vector((side * p_knee_L.x, p_knee_L.y, p_knee_L.z))
        ankle = Vector((side * p_ankle_L.x, p_ankle_L.y, p_ankle_L.z))

        # PART 15: Hip_Ball_LR (graphite quad-sphere, r=5.5cm, shifted forward/up under raised V-belt arch)
        pid_hb = pb.register_part(f"Hip_Ball_{sfx}", "mHips", MAT_CORE)
        hb_center = hip + Vector((0.0, -0.018 * S, 0.005 * H))
        pb.add_quad_sphere(hb_center, 0.055 * S, 0.055 * S, 0.055 * S, pid_hb, MAT_CORE, subdiv=2)

        # PART 16: Thigh_Shell_LR (slightly wider hip flare + bold diagonal top rim
        #          sweeping up flush under Pelvis_Wing V-line, framing Hip_Ball_LR cleanly)
        pid_th = pb.register_part(f"Thigh_Shell_{sfx}", f"mHip{sfx}", MAT_SHELL)
        th_specs = [
            # (z_pct, cx, cy, rx, ryf, ryb, f_sh, b_sh)
            (0.298, 0.106, -0.008, 0.040, 0.048, 0.044, 0.008, 0.002),  # crisp narrow knee collar
            (0.360, 0.104, -0.009, 0.056, 0.068, 0.063, 0.014, 0.004),  # trimmed anterior quad crest
            (0.422, 0.102, -0.009, 0.066, 0.074, 0.070, 0.014, 0.005),  # trimmed outer silhouette (~16.8cm)
            (0.464, 0.098, -0.004, 0.067, 0.070, 0.067, 0.010, 0.004),  # fuller hip flare
            (0.484, 0.096,  0.002, 0.061, 0.058, 0.056, 0.006, 0.002),  # diagonal hip rim base
        ]

        def _build_thigh_rings_L():
            rings = []
            for z_pct, cx, cy, rx, ryf, ryb, fs, bs in th_specs:
                r = oct_ring(cx * S, cy * S, z_pct * H, rx * S, ryf * S, ryb * S, fs * S, bs * S)
                # Bold diagonal inner-hip bevel aligned flush under raised Pelvis_Wing V-line
                if z_pct >= 0.460:
                    t_rim = 1.0 if z_pct >= 0.480 else 0.42
                    r[2].z += 0.030 * t_rim * S   # outer left (+X) sweeping up flush under Pelvis_Wing
                    r[6].z -= 0.024 * t_rim * S   # inner groin (-X) framing Hip_Ball_LR & Groin_Shield
                    r[1].z += 0.015 * t_rim * S
                    r[3].z += 0.015 * t_rim * S
                    r[5].z -= 0.012 * t_rim * S
                    r[7].z -= 0.012 * t_rim * S
                rings.append(r)
            return rings

        th_rings_L = _build_thigh_rings_L()
        th_rings = th_rings_L if side > 0 else mirror_x_rings(th_rings_L)
        pb.add_quad_loft(th_rings, pid_th, MAT_SHELL, cap_bottom=True, cap_top=True)

        # PART 17: Knee Joint (snug circular side hinge flush behind patella)
        pid_kh = pb.register_part(f"Knee_Housing_{sfx}", f"mKnee{sfx}", MAT_CORE)
        pb.add_hinge_disc(knee, 0.036 * S, 0.064 * S, pid_kh, MAT_CORE, axis="X", segs=12)
        pid_kr = pb.register_part(f"Knee_PivotRing_{sfx}", f"mKnee{sfx}", MAT_COPPER)
        add_side_pivot_rings(knee, 0.028 * S, 0.0045 * S, 0.066 * S, pid_kr, MAT_COPPER, segs=12)
        pid_kp = pb.register_part(f"Knee_AxleCap_{sfx}", f"mKnee{sfx}", MAT_CORE)
        pb.add_hinge_disc(knee, 0.014 * S, 0.068 * S, pid_kp, MAT_CORE, axis="X", segs=8)

        # PART 18: Knee_Cap_LR (aligned straight under trimmed R3-A thigh, zero outward kink)
        pid_kc = pb.register_part(f"Knee_Cap_{sfx}", f"COR_KneeCap.{sfx}", MAT_SHELL)
        kc_cx = side * 0.109 * S
        kc_specs = [
            # (z_pct, cy, rx, ryf, ryb, fs) -> front_y = cy - ryf - fs
            (0.256, -0.024, 0.016, 0.016, 0.018, 0.007),  # sharpened bottom tip tucked to tibia crest
            (0.274, -0.034, 0.038, 0.022, 0.026, 0.008),  # trimmed crisp hexagonal patella shield
            (0.292, -0.036, 0.040, 0.022, 0.028, 0.008),  # aligned upper corners seated to housing
            (0.308, -0.026, 0.032, 0.018, 0.022, 0.006),  # tucked closer into thigh bottom
        ]
        kc_rings = []
        for z_pct, cy, rx, ryf, ryb, fs in kc_specs:
            r = oct_ring(kc_cx, cy * S, z_pct * H, rx * S, ryf * S, ryb * S, fs * S, 0.0)
            if side < 0:
                r = list(reversed(r))
            kc_rings.append(r)
        pb.add_quad_loft(kc_rings, pid_kc, MAT_SHELL, cap_bottom=True, cap_top=True)

        # PART 19: Shin_Calf_LR (aligned straight under R3-A thigh + crisp diamond calf)
        pid_sh = pb.register_part(f"Shin_Calf_{sfx}", f"mKnee{sfx}", MAT_SHELL)
        sh_specs = [
            # (z_pct, cx, cy, rx, ryf, ryb, f_sh, b_sh)
            (0.048, 0.128, 0.044, 0.030, 0.036, 0.032, 0.006, 0.003),  # snug ankle collar hugging ball
            (0.056, 0.128, 0.044, 0.034, 0.041, 0.035, 0.008, 0.004),  # beveled ankle lip
            (0.112, 0.126, 0.040, 0.041, 0.046, 0.044, 0.015, 0.004),  # sharpened tibia blade
            (0.168, 0.124, 0.030, 0.054, 0.051, 0.058, 0.016, 0.005),  # crisp ascending diamond arc
            (0.218, 0.123, 0.022, 0.062, 0.054, 0.067, 0.016, 0.007),  # aligned diamond calf peak, NO kink!
            (0.242, 0.117, 0.012, 0.057, 0.048, 0.050, 0.013, 0.003),  # aligned upper lateral flare
            (0.264, 0.110, 0.005, 0.044, 0.040, 0.028, 0.010, -0.006), # forward bevel below Knee_Cap
        ]
        sh_rings_L = [
            oct_ring(cx * S, cy * S, z_pct * H, rx * S, ryf * S, ryb * S, fs * S, bs * S)
            for z_pct, cx, cy, rx, ryf, ryb, fs, bs in sh_specs
        ]
        sh_rings = sh_rings_L if side > 0 else mirror_x_rings(sh_rings_L)
        pb.add_quad_loft(sh_rings, pid_sh, MAT_SHELL, cap_bottom=True, cap_top=True)

        # PART 20: Ankle Joint (compact dark graphite ball + subtle matte-bronze side rings)
        pid_ab = pb.register_part(f"Ankle_Housing_{sfx}", f"mFoot{sfx}", MAT_CORE)
        pb.add_quad_sphere(ankle, 0.023 * S, 0.024 * S, 0.023 * S, pid_ab, MAT_CORE, subdiv=1)
        pid_ar = pb.register_part(f"Ankle_PivotRing_{sfx}", f"mFoot{sfx}", MAT_COPPER)
        add_side_pivot_rings(ankle, 0.020 * S, 0.0042 * S, 0.048 * S, pid_ar, MAT_COPPER, segs=12)

        # PART 21: 2-Piece Arch-Notched Puppet Foot (STAGE 2 1:1, flat grounded Z=0.0000)
        fx_L = 0.132 * S

        def _mirror_ft_rings(rings_L):
            if side > 0:
                return rings_L
            return mirror_x_rings(rings_L)

        # 21a. Beveled Heel Cup (MAT_SHELL): sleek angled rear bevel cradling ankle
        heel_rings_L = []
        for zm, yb, yf, wh, wf in [
            (0.0000, 0.110, 0.042, 0.035, 0.040),
            (0.0150, 0.108, 0.042, 0.037, 0.042),
            (0.0380, 0.098, 0.042, 0.035, 0.039),
            (0.0610, 0.088, 0.044, 0.031, 0.035),
        ]:
            ym = (yb + yf) * 0.5
            heel_rings_L.append([
                Vector((fx_L,            yb * S, zm * S)),
                Vector((fx_L + wh * S,   (yb - 0.014) * S, zm * S)),
                Vector((fx_L + wf * S,   ym * S, zm * S)),
                Vector((fx_L + wf * S,   yf * S, zm * S)),
                Vector((fx_L,            yf * S, zm * S)),
                Vector((fx_L - wf * S,   yf * S, zm * S)),
                Vector((fx_L - wf * S,   ym * S, zm * S)),
                Vector((fx_L - wh * S,   (yb - 0.014) * S, zm * S)),
            ])
        pid_heel = pb.register_part(f"Foot_Heel_{sfx}", f"mFoot{sfx}", MAT_SHELL)
        pb.add_quad_loft(_mirror_ft_rings(heel_rings_L), pid_heel, MAT_SHELL, cap_bottom=True, cap_top=True)

        # 21b. Recessed Dark Arch Notch (MAT_CORE): tucked strictly UNDERNEATH midfoot
        arch_rings_L = []
        for zm, yb, yf, w in [
            (0.0120, 0.046, -0.024, 0.026),
            (0.0260, 0.046, -0.024, 0.028),
            (0.0340, 0.044, -0.020, 0.027),
        ]:
            arch_rings_L.append([
                Vector((fx_L - w * S, yb * S, zm * S)),
                Vector((fx_L + w * S, yb * S, zm * S)),
                Vector((fx_L + w * S, yf * S, zm * S)),
                Vector((fx_L - w * S, yf * S, zm * S)),
            ])
        pid_arch = pb.register_part(f"Foot_Arch_{sfx}", f"mFoot{sfx}", MAT_CORE)
        pb.add_quad_loft(_mirror_ft_rings(arch_rings_L), pid_arch, MAT_CORE, cap_bottom=True, cap_top=True)

        # 21c. Upper Instep Bridge (MAT_SHELL): connects heel & forefoot continuously along top/sides
        instep_rings_L = []
        for zm, yb, yf, wb, wm, wt in [
            (0.0255, 0.048, -0.028, 0.038, 0.041, 0.041),
            (0.0440, 0.048, -0.030, 0.038, 0.039, 0.038),
            (0.0640, 0.046, -0.024, 0.034, 0.034, 0.032),
        ]:
            ym = (yb + yf) * 0.5
            instep_rings_L.append([
                Vector((fx_L,            yb * S, zm * S)),
                Vector((fx_L + wb * S,   yb * S, zm * S)),
                Vector((fx_L + wm * S,   ym * S, zm * S)),
                Vector((fx_L + wt * S,   yf * S, zm * S)),
                Vector((fx_L,            yf * S, zm * S)),
                Vector((fx_L - wt * S,   yf * S, zm * S)),
                Vector((fx_L - wm * S,   ym * S, zm * S)),
                Vector((fx_L - wb * S,   yb * S, zm * S)),
            ])
        pid_instep = pb.register_part(f"Foot_Instep_{sfx}", f"mFoot{sfx}", MAT_SHELL)
        pb.add_quad_loft(_mirror_ft_rings(instep_rings_L), pid_instep, MAT_SHELL, cap_bottom=True, cap_top=True)

        # 21d. Beveled Forefoot/Toe Cap (MAT_SHELL): flat grounded Z=0.0000 + fuller side-view
        #      toe-cap thickness & sleek wedge instep slope matching reference
        toe_rings_L = []
        for zm, yb, yf, wb, wm, wt in [
            (0.0000, -0.020, -0.136, 0.044, 0.046, 0.028),  # flat grounded sole Z=0.0000
            (0.0215, -0.020, -0.133, 0.045, 0.046, 0.027),  # fuller front toe bevel lip
            (0.0400, -0.018, -0.088, 0.042, 0.041, 0.024),  # crisp horizontal toe-cap break!
            (0.0620, -0.016, -0.048, 0.036, 0.033, 0.020),  # fuller instep bridge up to ankle
        ]:
            ym = (yb + yf) * 0.5
            toe_rings_L.append([
                Vector((fx_L,            (yb + 0.003) * S, zm * S)),
                Vector((fx_L + wb * S,   yb * S, zm * S)),
                Vector((fx_L + wm * S,   ym * S, zm * S)),
                Vector((fx_L + wt * S,   (yf + 0.016) * S, zm * S)),
                Vector((fx_L,            yf * S, zm * S)),
                Vector((fx_L - wt * S,   (yf + 0.016) * S, zm * S)),
                Vector((fx_L - wm * S,   ym * S, zm * S)),
                Vector((fx_L - wb * S,   yb * S, zm * S)),
            ])
        pid_toe = pb.register_part(f"Foot_Toe_{sfx}", f"mFoot{sfx}", MAT_SHELL)
        pb.add_quad_loft(_mirror_ft_rings(toe_rings_L), pid_toe, MAT_SHELL, cap_bottom=True, cap_top=True)

    f_L, palm_L = build_arm_chain(1.0)
    f_R, palm_R = build_arm_chain(-1.0)
    build_leg_chain(1.0)
    build_leg_chain(-1.0)

    pivots = {
        "hips": p_hips,
        "waist": p_waist,
        "chest": p_chest,
        "neck": p_neck,
        "head": p_head,
        "shoulder_L": p_shoulder_L,
        "elbow_L": p_elbow_L,
        "wrist_L": p_wrist_L,
        "hip_L": p_hip_L,
        "knee_L": p_knee_L,
        "ankle_L": p_ankle_L,
        "palm_L": palm_L,
        "palm_R": palm_R,
    }
    finger_data = {}
    finger_data.update(f_L)
    finger_data.update(f_R)
    return pb, pivots, finger_data


# =============================================================================
# 3. BUILD MESH, STRICT ORDER: BEVEL -> UV UNWRAP -> WEIGHTED NORMAL
# =============================================================================
def finalize_mesh(pb, mats, col, S):
    me = bpy.data.meshes.new(MESH_NAME)
    pb.bm.normal_update()
    pb.bm.to_mesh(me)
    pb.bm.free()

    obj = bpy.data.objects.new(MESH_NAME, me)
    link_only_to_collection(obj, col)
    for m in mats:
        obj.data.materials.append(m)

    # Create vertex groups for every unique bone referenced by parts
    unique_bones = sorted(set(pb.part_bones))
    vg_map = {bn: obj.vertex_groups.new(name=bn) for bn in unique_bones}

    # Record initial part_id per vertex via face layer BEFORE bevel
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    part_layer = bm.faces.layers.int.get("part_id")

    # Bevel each part independently so one tight corner never clamps the entire body to 0!
    edges_by_part = {}
    for e in bm.edges:
        if len(e.link_faces) == 2:
            if e.calc_length() < 0.004 * S:
                continue
            f0 = e.link_faces[0]
            pid = f0[part_layer] if part_layer else -1
            p0 = pb.part_names[pid] if 0 <= pid < len(pb.part_names) else ""
            if p0.startswith("Hand_Knuckle_") or "_PivotRing_" in p0 or p0.startswith("Foot_Toe_"):
                continue
            if round(e.calc_face_angle(0.0), 4) >= round(math.radians(30.0), 4):
                edges_by_part.setdefault(pid, []).append(e)

    for pid, pedges in edges_by_part.items():
        live = [e for e in pedges if e.is_valid]
        if live:
            pname = pb.part_names[pid] if 0 <= pid < len(pb.part_names) else ""
            # Use compact bevel on small foot toe caps so clamp_overlap never creates asymmetric slivers
            bev_off = (0.0010 * S) if pname.startswith("Foot_Toe_") else (0.0018 * S)
            bmesh.ops.bevel(
                bm,
                geom=live,
                offset=bev_off,
                segments=2,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
                loop_slide=False,
                miter_outer="SHARP",
                harden_normals=False,
            )

    # Convert any bevel-corner n-gons cleanly into tris/quads so ngons == 0
    ngon_faces = [f for f in bm.faces if len(f.verts) > 4]
    if ngon_faces:
        res_tri = bmesh.ops.triangulate(
            bm,
            faces=ngon_faces,
            quad_method="SHORT_EDGE",
            ngon_method="BEAUTY",
        )
        tri_faces = [f for f in res_tri.get("faces", []) if f.is_valid]
        if tri_faces:
            bmesh.ops.join_triangles(
                bm,
                faces=tri_faces,
                angle_face_threshold=math.radians(40.0),
                angle_shape_threshold=math.radians(40.0),
            )

    # Split any remaining concave quads into clean convex triangles
    bm.normal_update()
    concave_faces = []
    for f in bm.faces:
        if len(f.verts) == 4:
            vs = [v.co for v in f.verts]
            n = f.normal
            for i in range(4):
                e1 = vs[(i + 1) % 4] - vs[i]
                e2 = vs[(i + 2) % 4] - vs[(i + 1) % 4]
                if e1.cross(e2).dot(n) < -1e-6:
                    concave_faces.append(f)
                    break
    if concave_faces:
        bmesh.ops.triangulate(bm, faces=concave_faces, quad_method="SHORT_EDGE")

    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    for f in bm.faces:
        f.smooth = True

    bm.normal_update()
    # Snap tiny sub-mm bevel float drift to exact 0.0000 mm X-symmetry
    from mathutils.kdtree import KDTree as _KDTree
    _kd = _KDTree(len(bm.verts))
    for _i, _v in enumerate(bm.verts):
        _kd.insert(_v.co, _i)
    _kd.balance()
    bm.verts.ensure_lookup_table()
    _done = set()
    # Match center-line vertices first, then strictly nearest X-mirror pairs (<=0.002m)
    _candidates = []
    for _i, _v in enumerate(bm.verts):
        if abs(_v.co.x) <= 1e-5:
            _v.co.x = 0.0
            _done.add(_i)
            continue
        if _v.co.x < 0.0:
            continue
        for _co, _j, _dist in _kd.find_n(Vector((-_v.co.x, _v.co.y, _v.co.z)), 8):
            if _j != _i and bm.verts[_j].co.x < 0.0 and _dist < 0.0020:
                _candidates.append((_dist, _i, _j))
    _candidates.sort(key=lambda t: t[0])
    for _dist, _i, _j in _candidates:
        if _i in _done or _j in _done:
            continue
        _v = bm.verts[_i]
        _vj = bm.verts[_j]
        _ax = (_v.co.x - _vj.co.x) * 0.5
        _ay = (_v.co.y + _vj.co.y) * 0.5
        _az = (_v.co.z + _vj.co.z) * 0.5
        _v.co = Vector((_ax, _ay, _az))
        _vj.co = Vector((-_ax, _ay, _az))
        _done.add(_i)
        _done.add(_j)
    # Also check unmatched verts from the same KDTree pass if any tiny bevel corner slipped >0.15mm
    for _i, _v in enumerate(bm.verts):
        if _i in _done or _v.co.x < 0.0:
            continue
        _co, _j, _dist = _kd.find(Vector((-_v.co.x, _v.co.y, _v.co.z)))
        if _j != _i and bm.verts[_j].co.x < 0.0 and _dist < 0.0020:
            _vj = bm.verts[_j]
            _ax = (_v.co.x - _vj.co.x) * 0.5
            _ay = (_v.co.y + _vj.co.y) * 0.5
            _az = (_v.co.z + _vj.co.z) * 0.5
            _v.co = Vector((_ax, _ay, _az))
            _vj.co = Vector((-_ax, _ay, _az))
            _done.add(_i)
            _done.add(_j)
    # Re-check concave quads AFTER symmetry snap so concave_quads == 0 is guaranteed
    bm.normal_update()
    post_concave = []
    for f in bm.faces:
        if len(f.verts) == 4:
            vs = [v.co for v in f.verts]
            n = f.normal
            for i in range(4):
                e1 = vs[(i + 1) % 4] - vs[i]
                e2 = vs[(i + 2) % 4] - vs[(i + 1) % 4]
                if e1.cross(e2).dot(n) < -1e-6:
                    post_concave.append(f)
                    break
    if post_concave:
        bmesh.ops.triangulate(bm, faces=post_concave, quad_method="SHORT_EDGE")
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()

    # Exact rigid weight assignment from preserved `part_id` int face layer
    # (bmesh bevel automatically inherits face attributes onto chamfer quads!)
    part_attr = me.attributes.get("part_id")
    vert_part = {}
    if part_attr is not None:
        for poly in me.polygons:
            pid = part_attr.data[poly.index].value
            for vi in poly.vertices:
                if vi not in vert_part:
                    vert_part[vi] = pid
    for vi in range(len(me.vertices)):
        pid = vert_part.get(vi, 0)
        bname = pb.part_bones[pid] if 0 <= pid < len(pb.part_bones) else "mChest"
        vg_map[bname].add([vi], 1.0, "REPLACE")

    # Ground exact minimum Z to 0.0000
    min_z = min(v.co.z for v in me.vertices)
    if abs(min_z) > 1e-6:
        for v in me.vertices:
            v.co.z -= min_z
    me.update()

    # Ensure strictly UV unwrap AFTER bevel!
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(45.0),
        island_margin=0.012,
        scale_to_bounds=False,
        correct_aspect=True,
    )
    # Break any concave-notch bevel foldovers cleanly without crushing islands
    bpy.ops.uv.select_overlap(extend=False)
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(28.0),
        island_margin=0.008,
        scale_to_bounds=False,
        correct_aspect=True,
    )
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.008, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Weighted Normal modifier for crisp planar highlights WITHOUT flat-shading 4x GLB split
    wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"
    wn.weight = 50
    wn.keep_sharp = False
    bpy.ops.object.modifier_apply(modifier=wn.name)

    return obj


# =============================================================================
# 4. BUILD TORAM-ENGINE 1:1 COMPATIBLE RIG (`Planar_Puppet_Rig`)
# =============================================================================
def build_rig(pivots, finger_data, mesh_obj, col, S):
    arm_data = bpy.data.armatures.new(RIG_NAME)
    arm_obj = bpy.data.objects.new(RIG_NAME, arm_data)
    link_only_to_collection(arm_obj, col)

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, deform=True, roll=0.0):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.use_deform = deform
        b.roll = roll
        if parent is not None:
            b.parent = parent
        return b

    H = 1.60 * S
    # 17 core bones
    mHips = add_bone("mHips", pivots["hips"], (0.0, 0.002 * S, 0.568 * H))
    mSpine = add_bone("mSpine", (0.0, 0.002 * S, 0.568 * H), pivots["chest"], mHips)
    mChest = add_bone("mChest", pivots["chest"], pivots["neck"], mSpine)
    mNeck = add_bone("mNeck", pivots["neck"], pivots["head"], mChest)
    add_bone("mHead", pivots["head"], (0.0, 0.006 * S, 1.000 * H), mNeck)

    for side in (1.0, -1.0):
        sfx = "L" if side > 0 else "R"
        s_pt = Vector((side * pivots["shoulder_L"].x, pivots["shoulder_L"].y, pivots["shoulder_L"].z))
        e_pt = Vector((side * pivots["elbow_L"].x, pivots["elbow_L"].y, pivots["elbow_L"].z))
        w_pt = Vector((side * pivots["wrist_L"].x, pivots["wrist_L"].y, pivots["wrist_L"].z))
        p_pt = Vector((side * pivots["palm_L"].x, pivots["palm_L"].y, pivots["palm_L"].z))

        # Core arm chain
        mSh = add_bone(f"mShoulder{sfx}", s_pt, e_pt, mChest)
        mEl = add_bone(f"mElbow{sfx}", e_pt, w_pt, mSh)
        mHa = add_bone(f"mHand{sfx}", w_pt, p_pt + Vector((0.0, 0.0, -0.04 * S)), mEl)

        # Anti-collision Shoulder Cap helper (EXACT rest orientation matching mShoulder!)
        add_bone(
            f"COR_ShoulderCap.{sfx}",
            s_pt,
            e_pt,
            mChest,
            deform=True,
        )

        # YXZ forearm twist bone
        add_bone(f"mForearmTwist{sfx}", e_pt, w_pt, mEl, deform=True)

        # 5-finger rigid-phalanx bones
        for fname in ("Index", "Middle", "Ring", "Pinky"):
            fdata = finger_data[f"{fname}.{sfx}"]
            pts = fdata["pts"]
            par = mHa
            for si in range(3):
                b = add_bone(f"{fname}_0{si+1}.{sfx}", pts[si], pts[si + 1], par, deform=True)
                b.align_roll(fdata["curl_axis"])
                par = b

        # Thumb aligned strictly to thumb_dorsal (+Z)!
        tdata = finger_data[f"Thumb.{sfx}"]
        tpts = tdata["pts"]
        par = mHa
        for si in range(3):
            b = add_bone(f"Thumb_0{si+1}.{sfx}", tpts[si], tpts[si + 1], par, deform=True)
            b.align_roll(tdata["dorsal"])
            par = b

        # Right-hand greatsword socket aligned along +Y grip axis
        if sfx == "R":
            grip_c = pivots["palm_R"] + Vector((0.014 * S, -0.010 * S, -0.012 * S))
            add_bone(
                "Weapon_Socket_R",
                grip_c,
                grip_c + Vector((0.0, -0.14 * S, 0.0)),
                mHa,
                deform=False,
            )

        # Core leg chain
        h_pt = Vector((side * pivots["hip_L"].x, pivots["hip_L"].y, pivots["hip_L"].z))
        k_pt = Vector((side * pivots["knee_L"].x, pivots["knee_L"].y, pivots["knee_L"].z))
        a_pt = Vector((side * pivots["ankle_L"].x, pivots["ankle_L"].y, pivots["ankle_L"].z))
        toe_pt = Vector((side * 0.132 * S, -0.135 * S, 0.015 * S))

        mHi = add_bone(f"mHip{sfx}", h_pt, k_pt, mHips)
        mKn = add_bone(f"mKnee{sfx}", k_pt, a_pt, mHi)
        add_bone(f"mFoot{sfx}", a_pt, toe_pt, mKn)

        # Anti-collision Knee Cap helper (EXACT rest orientation matching mKnee!)
        add_bone(
            f"COR_KneeCap.{sfx}",
            k_pt,
            a_pt,
            mHi,
            deform=True,
        )

    bpy.ops.object.mode_set(mode="POSE")
    pbones = arm_obj.pose.bones
    # Ensure quaternion/YXZ rotation orders
    for pbn in pbones:
        pbn.rotation_mode = "XYZ"

    for sfx in ("L", "R"):
        # COR_ShoulderCap HalfRot 50%
        sc_p = pbones[f"COR_ShoulderCap.{sfx}"]
        sc_p.rotation_mode = "QUATERNION"
        con = sc_p.constraints.new("COPY_ROTATION")
        con.name = "HalfRot_ShoulderCap"
        con.target = arm_obj
        con.subtarget = f"mShoulder{sfx}"
        con.mix_mode = "REPLACE"
        con.owner_space = "LOCAL"
        con.target_space = "LOCAL"
        con.influence = 0.50

        # COR_KneeCap HalfRot 50%
        kc_p = pbones[f"COR_KneeCap.{sfx}"]
        kc_p.rotation_mode = "QUATERNION"
        con = kc_p.constraints.new("COPY_ROTATION")
        con.name = "HalfRot_KneeCap"
        con.target = arm_obj
        con.subtarget = f"mKnee{sfx}"
        con.mix_mode = "REPLACE"
        con.owner_space = "LOCAL"
        con.target_space = "LOCAL"
        con.influence = 0.50

        # YXZ forearm twist (NEVER 'AUTO'!)
        ft_p = pbones[f"mForearmTwist{sfx}"]
        ft_p.rotation_mode = "YXZ"
        pbones[f"mHand{sfx}"].rotation_mode = "YXZ"
        con = ft_p.constraints.new("COPY_ROTATION")
        con.name = "Twist_YXZ_50"
        con.target = arm_obj
        con.subtarget = f"mHand{sfx}"
        con.euler_order = "YXZ"
        con.use_x = False
        con.use_y = True
        con.use_z = False
        con.mix_mode = "REPLACE"
        con.owner_space = "LOCAL"
        con.target_space = "LOCAL"
        con.influence = 0.50

    bpy.ops.object.mode_set(mode="OBJECT")

    # Parent mesh to armature cleanly
    mesh_obj.parent = arm_obj
    arm_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    return arm_obj


# =============================================================================
# 5. AUTOMATED HARD-GATE AUDIT (TOPOLOGY, SYMMETRY, UV, WEIGHTS, YXZ TWIST)
# =============================================================================
def _uv_tri_overlap(a, b):
    """Strict interior 2D triangle-triangle overlap test via separating axis theorem."""
    def _bbox_sep(t1, t2):
        return (
            max(p[0] for p in t1) <= min(p[0] for p in t2) + 1e-7
            or max(p[0] for p in t2) <= min(p[0] for p in t1) + 1e-7
            or max(p[1] for p in t1) <= min(p[1] for p in t2) + 1e-7
            or max(p[1] for p in t2) <= min(p[1] for p in t1) + 1e-7
        )

    if _bbox_sep(a, b):
        return False

    def _sat(t1, t2):
        for tri in (t1, t2):
            for i in range(3):
                p0 = tri[i]
                p1 = tri[(i + 1) % 3]
                nx = -(p1[1] - p0[1])
                ny = p1[0] - p0[0]
                if nx * nx + ny * ny < 1e-14:
                    continue
                proj1 = [p[0] * nx + p[1] * ny for p in t1]
                proj2 = [p[0] * nx + p[1] * ny for p in t2]
                if max(proj1) <= min(proj2) + 1e-6 or max(proj2) <= min(proj1) + 1e-6:
                    return True
        return False

    return not _sat(a, b)


def run_audit(mesh_obj, arm_obj, S):
    me = mesh_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.verts.ensure_lookup_table()

    tris = sum(1 for f in bm.faces if len(f.verts) == 3)
    quads = sum(1 for f in bm.faces if len(f.verts) == 4)
    ngons = sum(1 for f in bm.faces if len(f.verts) > 4)
    non_manifold = sum(1 for e in bm.edges if not e.is_manifold)

    concave_quads = 0
    for f in bm.faces:
        if len(f.verts) == 4:
            vs = [v.co for v in f.verts]
            n = f.normal
            for i in range(4):
                e1 = vs[(i + 1) % 4] - vs[i]
                e2 = vs[(i + 2) % 4] - vs[(i + 1) % 4]
                if e1.cross(e2).dot(n) < -1e-6:
                    concave_quads += 1
                    break

    # X-symmetry check via spatial lookup
    from mathutils.kdtree import KDTree
    kd = KDTree(len(bm.verts))
    for i, v in enumerate(bm.verts):
        kd.insert(v.co, i)
    kd.balance()
    max_sym_err = 0.0
    for v in bm.verts:
        mir = Vector((-v.co.x, v.co.y, v.co.z))
        _, _, dist = kd.find(mir)
        if dist > max_sym_err:
            max_sym_err = dist

    # UV checks (zero-area, flipped, overlap)
    uv_layer = bm.loops.layers.uv.active
    uv_zero = 0
    uv_flipped = 0
    uv_tris = []
    if uv_layer is not None:
        for f in bm.faces:
            uvs = [l[uv_layer].uv.copy() for l in f.loops]
            area2 = 0.0
            for i in range(1, len(uvs) - 1):
                u1 = uvs[i] - uvs[0]
                u2 = uvs[i + 1] - uvs[0]
                area2 += u1.x * u2.y - u1.y * u2.x
            if abs(area2) < 1e-10:
                uv_zero += 1
            elif area2 < 0.0:
                uv_flipped += 1
            for i in range(1, len(uvs) - 1):
                uv_tris.append((
                    (uvs[0].x, uvs[0].y),
                    (uvs[i].x, uvs[i].y),
                    (uvs[i + 1].x, uvs[i + 1].y),
                    f.index,
                ))
    bm.free()

    # Grid-accelerated UV overlap check
    uv_overlaps = 0
    grid = {}
    cell = 0.04
    for idx, (p0, p1, p2, fidx) in enumerate(uv_tris):
        gx0 = int(math.floor(min(p0[0], p1[0], p2[0]) / cell))
        gx1 = int(math.floor(max(p0[0], p1[0], p2[0]) / cell))
        gy0 = int(math.floor(min(p0[1], p1[1], p2[1]) / cell))
        gy1 = int(math.floor(max(p0[1], p1[1], p2[1]) / cell))
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                grid.setdefault((gx, gy), []).append(idx)
    checked = set()
    for bucket in grid.values():
        nb = len(bucket)
        for i in range(nb):
            a_i = bucket[i]
            ta = uv_tris[a_i]
            for j in range(i + 1, nb):
                b_i = bucket[j]
                if ta[3] == uv_tris[b_i][3]:
                    continue
                pair = (a_i, b_i) if a_i < b_i else (b_i, a_i)
                if pair in checked:
                    continue
                checked.add(pair)
                tb = uv_tris[b_i]
                if _uv_tri_overlap(ta[:3], tb[:3]):
                    uv_overlaps += 1

    # Weight checks
    max_w = 0
    max_w_err = 0.0
    deform_names = {b.name for b in arm_obj.data.bones if b.use_deform}
    vg_idx_deform = {vg.index for vg in mesh_obj.vertex_groups if vg.name in deform_names}
    for v in me.vertices:
        ws = [g.weight for g in v.groups if g.group in vg_idx_deform and g.weight > 1e-6]
        if len(ws) > max_w:
            max_w = len(ws)
        err = abs(sum(ws) - 1.0)
        if err > max_w_err:
            max_w_err = err

    # Bounds
    zs = [v.co.z for v in me.vertices]
    z_min, z_max = min(zs), max(zs)

    # Test YXZ forearm twist error under combined 85 deg pronation + 45 deg flexion
    deps = bpy.context.evaluated_depsgraph_get()
    hand_p = arm_obj.pose.bones["mHandL"]
    tw_p = arm_obj.pose.bones["mForearmTwistL"]
    hand_p.rotation_euler = Euler((math.radians(45.0), math.radians(85.0), math.radians(15.0)), "YXZ")
    bpy.context.view_layer.update()
    tw_y_deg = math.degrees(tw_p.matrix_basis.to_euler("YXZ").y)
    # Also check evaluated constrained matrix angle
    eval_arm = arm_obj.evaluated_get(deps)
    tw_eval = eval_arm.pose.bones["mForearmTwistL"]
    el_eval = eval_arm.pose.bones["mElbowL"]
    rel_mat = el_eval.matrix.inverted() @ tw_eval.matrix
    # Convert to local-space twist relative to rest
    rest_rel = arm_obj.data.bones["mElbowL"].matrix_local.inverted() @ arm_obj.data.bones["mForearmTwistL"].matrix_local
    delta_eul = (rest_rel.inverted() @ rel_mat).to_euler("YXZ")
    twist_err_deg = abs(math.degrees(delta_eul.y) - 42.5)
    # Reset hand
    hand_p.rotation_euler = Euler((0.0, 0.0, 0.0), "YXZ")
    bpy.context.view_layer.update()

    report = {
        "mesh_name": mesh_obj.name,
        "rig_name": arm_obj.name,
        "target_height_m": round(1.60 * S, 4),
        "verts": len(me.vertices),
        "polys": len(me.polygons),
        "quads": quads,
        "tris": tris,
        "ngons": ngons,
        "non_manifold_edges": non_manifold,
        "concave_quads": concave_quads,
        "max_sym_err_mm": round(max_sym_err * 1000.0, 4),
        "uv_zero_area_faces": uv_zero,
        "uv_flipped_faces": uv_flipped,
        "uv_overlapping_tri_pairs": uv_overlaps,
        "total_bones": len(arm_obj.data.bones),
        "deform_bones": len(deform_names),
        "max_deform_weights_per_vert": max_w,
        "max_weight_norm_err": round(max_w_err, 6),
        "z_min_m": round(z_min, 5),
        "z_max_m": round(z_max, 5),
        "forearm_twist_yxz_err_deg": round(twist_err_deg, 3),
    }

    print("=== PLANAR PUPPET C AUDIT ===")
    for k, v in report.items():
        print(f"  {k}: {v}")

    # Hard assertions
    assert report["non_manifold_edges"] == 0, f"non_manifold_edges={non_manifold}"
    assert report["ngons"] == 0, f"ngons={ngons}"
    assert report["concave_quads"] == 0, f"concave_quads={concave_quads}"
    assert report["max_sym_err_mm"] <= 0.15, f"max_sym_err_mm={report['max_sym_err_mm']}"
    assert report["uv_zero_area_faces"] == 0, f"uv_zero_area={uv_zero}"
    assert report["uv_flipped_faces"] == 0, f"uv_flipped={uv_flipped}"
    assert report["uv_overlapping_tri_pairs"] == 0, f"uv_overlaps={uv_overlaps}"
    assert report["max_deform_weights_per_vert"] <= 4, f"max_w={max_w}"
    assert report["max_weight_norm_err"] <= 1e-4, f"max_w_err={max_w_err}"
    assert abs(report["z_min_m"]) <= 1e-4, f"z_min={z_min}"
    assert abs(report["z_max_m"] - 1.60 * S) <= 0.01, f"z_max={z_max}"
    assert report["forearm_twist_yxz_err_deg"] <= 0.5, f"twist_err={twist_err_deg}"
    print("[PASS] ALL HARD ASSERTIONS PASSED!")
    return report


# =============================================================================
# 5B. BAKE 1024x1024 AMBIENT OCCLUSION (AO) + EDGE CAVITY MAP
# =============================================================================
def _get_or_create_gltf_output_group():
    grp_name = "glTF Material Output"
    grp = bpy.data.node_groups.get(grp_name)
    if grp is None:
        grp = bpy.data.node_groups.new(grp_name, "ShaderNodeTree")
    has_occ = any(
        getattr(item, "name", "") == "Occlusion" and getattr(item, "in_out", "") == "INPUT"
        for item in grp.interface.items_tree
    )
    if not has_occ:
        grp.interface.new_socket(
            name="Occlusion",
            in_out="INPUT",
            socket_type="NodeSocketFloat",
        )
    return grp


def bake_ao_cavity_map(mesh_obj, mats, report, res=1024, ao_samples=32):
    """
    Bakes a 1024x1024 combined Ambient Occlusion + Edge Cavity map using Cycles CPU,
    saves `planar_puppet_c_ao_cavity.png`, packs it into `.blend`, and wires it to
    `glTF Material Output -> Occlusion` on all puppet materials so `planar_puppet_c.glb`
    embeds a native glTF 2.0 `occlusionTexture` while preserving exact solid matte
    `baseColorFactor` values.
    """
    import numpy as np

    os.makedirs(EXPORT_DIR, exist_ok=True)
    ao_path = os.path.join(EXPORT_DIR, "planar_puppet_c_ao_cavity.png")

    scene = bpy.context.scene
    prev_engine = scene.render.engine
    prev_device = scene.cycles.device if hasattr(scene, "cycles") else "CPU"
    prev_samples = scene.cycles.samples if hasattr(scene, "cycles") else 32
    prev_denoise = scene.cycles.use_denoising if hasattr(scene, "cycles") else False

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = ao_samples
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 12
    if hasattr(scene.render.bake, "margin_type"):
        scene.render.bake.margin_type = "ADJACENT_FACES"
    scene.render.bake.use_clear = True

    # Ensure world AO distance is compact for 1.60m puppet crevices
    if scene.world is not None and hasattr(scene.world, "light_settings"):
        scene.world.light_settings.distance = 0.22

    # 1) Create scratch images with alpha=True so unmapped UV background texels have alpha=0
    img_ao = bpy.data.images.new("_puppet_bake_ao", width=res, height=res, alpha=True, float_buffer=True)
    img_cav = bpy.data.images.new("_puppet_bake_cav", width=res, height=res, alpha=True, float_buffer=True)
    img_ao.colorspace_settings.name = "Non-Color"
    img_cav.colorspace_settings.name = "Non-Color"

    # Backup original materials and assign temporary bake material
    orig_mats = [slot.material for slot in mesh_obj.material_slots]
    bake_mat = bpy.data.materials.new("_Mat_Puppet_BakeTmp")
    bake_mat.use_nodes = True
    bnodes = bake_mat.node_tree.nodes
    blinks = bake_mat.node_tree.links
    bnodes.clear()
    n_out = bnodes.new("ShaderNodeOutputMaterial")
    n_emit = bnodes.new("ShaderNodeEmission")
    n_geom = bnodes.new("ShaderNodeNewGeometry")
    n_ramp = bnodes.new("ShaderNodeValToRGB")
    # Pointiness is 0.5 on flat planes, <0.5 in concave creases, >0.5 on convex bevel edges
    n_ramp.color_ramp.elements[0].position = 0.455
    n_ramp.color_ramp.elements[0].color = (0.52, 0.52, 0.52, 1.0)
    n_ramp.color_ramp.elements[1].position = 0.545
    n_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    n_tex = bnodes.new("ShaderNodeTexImage")
    n_tex.image = img_ao
    bnodes.active = n_tex

    blinks.new(n_geom.outputs["Pointiness"], n_ramp.inputs["Fac"])
    blinks.new(n_ramp.outputs["Color"], n_emit.inputs["Color"])
    blinks.new(n_emit.outputs["Emission"], n_out.inputs["Surface"])

    for slot in mesh_obj.material_slots:
        slot.material = bake_mat

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj

    # Bake Pass 1: True Geometric Ambient Occlusion
    print(f"[BAKE] Baking {res}x{res} Cycles AO ({ao_samples} samples)...")
    bpy.ops.object.bake(type="AO")

    # Bake Pass 2: Edge Cavity / Pointiness (fast 4 samples)
    print(f"[BAKE] Baking {res}x{res} Edge Cavity (Pointiness)...")
    scene.cycles.samples = 4
    n_tex.image = img_cav
    bnodes.active = n_tex
    bpy.ops.object.bake(type="EMIT")

    # Combine AO + Cavity into final crisp 1024x1024 map with neutral light-grey UV background padding
    ao_px = np.empty(res * res * 4, dtype=np.float32)
    cav_px = np.empty(res * res * 4, dtype=np.float32)
    img_ao.pixels.foreach_get(ao_px)
    img_cav.pixels.foreach_get(cav_px)
    ao_r = ao_px[0::4]
    ao_a = ao_px[3::4]
    cav_r = cav_px[0::4]
    cav_a = cav_px[3::4]

    # Blend AO (crisp deep joint shadows without crushing flat planes) * subtle edge cavity
    ao_shaped = np.clip(0.18 + 0.82 * np.power(np.clip(ao_r, 0.0, 1.0), 1.15), 0.0, 1.0)
    cav_shaped = np.clip(0.68 + 0.32 * np.clip(cav_r, 0.0, 1.0), 0.0, 1.0)
    comb_raw = np.clip(ao_shaped * cav_shaped, 0.0, 1.0)

    # Fill unmapped UV background texels with neutral light grey (0.86) so WebGPU mipmaps never bleed dark seams.
    # Note: Cycles bake clears unmapped RGB to 0.0 (keeping alpha=1.0), whereas the Pointiness EMIT ramp always
    # writes >= 0.52 on every mapped + margin-dilated UV texel, giving an exact mapped_mask.
    bg_pad_val = 0.86
    mapped_mask = (cav_r > 0.05) | (ao_r > 0.001)
    comb = np.where(mapped_mask, comb_raw, bg_pad_val).astype(np.float32)
    mapped_pct = round(float(mapped_mask.mean()) * 100.0, 2)

    out_img = bpy.data.images.get("planar_puppet_c_ao_cavity.png")
    if out_img is not None:
        bpy.data.images.remove(out_img)
    out_img = bpy.data.images.new("planar_puppet_c_ao_cavity.png", width=res, height=res, alpha=False, float_buffer=False)
    out_img.colorspace_settings.name = "Non-Color"
    out_px = np.empty(res * res * 4, dtype=np.float32)
    out_px[0::4] = comb
    out_px[1::4] = comb
    out_px[2::4] = comb
    out_px[3::4] = 1.0
    out_img.pixels.foreach_set(out_px)
    out_img.filepath_raw = ao_path
    out_img.file_format = "PNG"
    out_img.save()
    out_img.pack()

    # Restore original materials & clean up temp bake assets
    for slot, mat in zip(mesh_obj.material_slots, orig_mats):
        slot.material = mat
    bpy.data.materials.remove(bake_mat)
    bpy.data.images.remove(img_ao)
    bpy.data.images.remove(img_cav)

    # Wire `planar_puppet_c_ao_cavity.png` to `glTF Material Output -> Occlusion` on all 3 materials
    gltf_grp = _get_or_create_gltf_output_group()
    for mat in mats:
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        # Clean previous AO nodes if re-running in same session
        for nd in list(nodes):
            if nd.name in ("Puppet_AO_Tex", "Puppet_glTF_Out"):
                nodes.remove(nd)
        tex_nd = nodes.new("ShaderNodeTexImage")
        tex_nd.name = "Puppet_AO_Tex"
        tex_nd.image = out_img
        tex_nd.location = (-360, -260)

        gltf_nd = nodes.new("ShaderNodeGroup")
        gltf_nd.name = "Puppet_glTF_Out"
        gltf_nd.node_tree = gltf_grp
        gltf_nd.location = (120, -260)
        links.new(tex_nd.outputs["Color"], gltf_nd.inputs["Occlusion"])

    # Restore render settings
    scene.render.engine = prev_engine
    if hasattr(scene, "cycles"):
        scene.cycles.device = prev_device
        scene.cycles.samples = prev_samples
        scene.cycles.use_denoising = prev_denoise

    report["ao_cavity_map_path"] = ao_path
    report["ao_cavity_res"] = [res, res]
    report["ao_cavity_stats"] = {
        "min": round(float(comb.min()), 4),
        "mean": round(float(comb.mean()), 4),
        "max": round(float(comb.max()), 4),
        "bg_pad": bg_pad_val,
        "mapped_pct": mapped_pct,
    }
    print(f"[BAKE] Saved & packed {ao_path} (min={report['ao_cavity_stats']['min']}, mean={report['ao_cavity_stats']['mean']}, max={report['ao_cavity_stats']['max']})")
    return out_img


# =============================================================================
# 6. EXPORT .BLEND + .GLB + AUDIT JSON
# =============================================================================
def export_assets(mesh_obj, arm_obj, report):
    os.makedirs(EXPORT_DIR, exist_ok=True)
    os.makedirs(RENDER_DIR, exist_ok=True)

    blend_path = os.path.join(EXPORT_DIR, "planar_puppet_c.blend")
    glb_path = os.path.join(EXPORT_DIR, "planar_puppet_c.glb")
    audit_path = os.path.join(EXPORT_DIR, "planar_puppet_c_audit.json")

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_def_bones=True,
    )
    report["glb_bytes"] = os.path.getsize(glb_path)
    report["glb_path"] = glb_path
    report["blend_path"] = blend_path

    with open(audit_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(report, f, indent=2)

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[EXPORT] Saved:\n  {blend_path}\n  {glb_path} ({report['glb_bytes']} bytes)\n  {audit_path}")
    return report


def main():
    S = TARGET_HEIGHT / 1.60
    bp = load_blueprint()
    col = ensure_collection(COLLECTION_NAME)
    clear_collection(col)
    mats = get_or_create_materials(bp)

    pb, pivots, finger_data = build_puppet_geometry(bp, S)
    mesh_obj = finalize_mesh(pb, mats, col, S)
    arm_obj = build_rig(pivots, finger_data, mesh_obj, col, S)

    # Hide bones overlay on all viewports for clean visual inspection
    if bpy.context.screen is not None:
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                for sp in area.spaces:
                    if sp.type == "VIEW_3D":
                        sp.overlay.show_bones = False

    report = run_audit(mesh_obj, arm_obj, S)
    bake_ao_cavity_map(mesh_obj, mats, report, res=1024, ao_samples=32)
    # Remove default Blender startup Cube so planar_puppet_c.blend is unobstructed
    default_cube = bpy.data.objects.get("Cube")
    if default_cube is not None:
        bpy.data.objects.remove(default_cube, do_unlink=True)
    export_assets(mesh_obj, arm_obj, report)


if __name__ == "__main__":
    main()
