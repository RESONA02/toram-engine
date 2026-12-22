"""
Hero Heavy Quad-Topology Base Mannequin Builder + Model M9 GLB-Safe Rig (V4)
============================================================================
Builds a production AAA heavy-build adult male base mannequin (Tank / Paladin /
Barbarian / Berserker base) inside Blender 5.2+ calibrated quantitatively and
anatomically to:
  - wireframe_blueprint.json (1.884 m height, 7.0 heads, 1.96:1 V-taper,
    1.00:1 bull-neck, 27.1 deg trap slope, 27.3 deg forward elbow pre-bend,
    14.4x16.0 cm heavy brachioradialis forearm, 21.3 cm warrior hands,
    20.0 cm heavy thighs, 15.8 cm asymmetrical calves, 10.7 deg toe-out feet)
  - 4-view clay wireframe, HD front/side/back wireframe close-ups, and 4-view
    OpenGL normal-map planar muscle sculpting:
      * 18-col heroic torso: curved clavicle ridge, deep sternum cleft, heroic
        pec undercut, inverted-V costal ribcage arch, forward-stepped 6-pack
        rectus shield, crisp waist/oblique notch, diagonal Adonis V-line belt,
        diamond trapezius hood, scapula spine planes, flaring V-lat wings with
        razor-sharp horizontal lumbar shelf, rounded-faceted 2-ring glutes with
        arched diagonal gluteal fold
      * 14-col chiseled head: overhanging brow, planar recessed eye sockets,
        angled zygomatic cheekbones, tapered masculine jaw with horizontal
        chin underside, rounded cranium dome
      * 10-col muscular arms & 1:1 10-vert wrist/palm: 3-plane rounded deltoid
        dome, deltoid-bicep/tricep insertion notch, bicep peak & tricep horseshoe,
        Model M9 2-col planar olecranon elbow base (zero needle spike at 123 deg),
        high-origin brachioradialis sweep, zero-warp 10-vert palm & opposable thumb
      * 10-col heavy legs & widened feet: VMO teardrop & VL quad sweep, sculpted
        diamond patella bevel, smooth asymmetric dual-head gastrocnemius curve
        (zero spiky diamond), 10.7 deg toe-out flat-planted foot with 3x2 grid toe
  - Strict quad-quality gates: 100% quads (0 tris, 0 ngons), 0 non-manifold,
    0 boundary, 0 zero-area, 0 concave quads, low quad warp, 0 UV overlaps,
    0 zero-area/flipped UVs, 0.0 mm symmetry error
  - Bulletproof Model M9 biomechanical rigging (65 bones, <= 4 deform weights):
      * YXZ-ordered 2-bone distributed forearm twist (0.0 deg gimbal error under
        combined pronation + flexion + deviation)
      * Pure POSE-space Quaternion SLERP COR_Wrist
      * Strictly posterior-only COR_Elbow (distributed across 2-col olecranon),
        strictly anterior-only COR_Knee, COR_Glute
      * Properly oriented finger & opposable thumb curl axes
      * Mirror-symmetric LOC_DIFF driven 2-stage Elbow_Flex_90 / Elbow_Flex_130
        + smooth seamless Hero_Bulk_Berserker shape key

Coordinate convention (Blender native -> glTF +Y Up export compatible):
  - Front  = -Y   |   Back = +Y   |   Up = +Z (Sole=0.000, Crown=1.884)
  - Left   = +X (.L)   |   Right = -X (.R)
"""

import json
import math
import os
import struct

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.kdtree import KDTree

# =============================================================================
# 0. CONFIGURATION & PATHS
# =============================================================================
BRAIN_REF_DIR = (
    r"C:\Users\XRAY\.gemini\antigravity\brain"
    r"\240f96bb-f09b-46c1-8c28-38050a046109\scratch\wireframe_analysis"
)
REPO_ROOT = r"C:\Users\XRAY\.gemini\antigravity\scratch\toram-engine"
EXPORT_DIR = os.path.join(REPO_ROOT, "assets", "models", "hero_heavy")

TARGET_HEIGHT = 1.884
MESH_NAME = "Hero_Heavy_QuadBase"
RIG_NAME = "Hero_Heavy_Rig"

# Semantic region tags stored in a bmesh int layer before mirror-weld
# so weighting & UV seams are 100% topology-isolated (ZERO bleed!).
REG_TORSO = 1
REG_NECK = 2
REG_HEAD = 3
REG_ARM = 4
REG_PALM = 5
REG_THUMB = 6
REG_INDEX = 7
REG_MIDDLE = 8
REG_RING = 9
REG_PINKY = 10
REG_LEG = 11
REG_FOOT = 12


def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    return col


def move_obj_to_collection(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def set_collection_hidden(col_name, hidden=True):
    col = bpy.data.collections.get(col_name)
    if col:
        col.hide_viewport = hidden
        col.hide_render = hidden

        def _recurse(lc):
            if lc.collection == col:
                lc.hide_viewport = hidden
            for ch in lc.children:
                _recurse(ch)

        _recurse(bpy.context.view_layer.layer_collection)


def smoothstep(e0, e1, x):
    if abs(e1 - e0) < 1e-8:
        return 1.0 if x >= e1 else 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def extrude_clean_manifold(bm, faces):
    """
    Extrude a contiguous set of faces cleanly WITHOUT leaving internal diaphragm
    faces or orphaned edges behind (100% watertight manifold!).
    Returns (new_cap_faces, new_verts, all_new_faces).
    """
    orig_faces = list(faces)
    orig_edges = list({e for f in orig_faces for e in f.edges})
    ret = bmesh.ops.extrude_face_region(bm, geom=orig_faces)
    new_verts = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMVert)]
    new_faces = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMFace)]
    new_vset = set(new_verts)
    cap_faces = [f for f in new_faces if all(v in new_vset for v in f.verts)]
    bmesh.ops.delete(bm, geom=orig_faces, context="FACES_ONLY")
    loose_edges = [e for e in orig_edges if e.is_valid and len(e.link_faces) == 0]
    if loose_edges:
        bmesh.ops.delete(bm, geom=loose_edges, context="EDGES_FACES")
    return cap_faces, new_verts, new_faces


# =============================================================================
# 1. BACKUP PREVIOUS BLOCKOUT & CALIBRATED 4-VIEW WIREFRAME REFERENCE CARDS
# =============================================================================
def backup_previous_models():
    backup_col = ensure_collection("Mannequin_Blockout_Backup")
    base_col = ensure_collection("Mannequin_Base")

    for old_name, new_name in [
        ("Hero_Heavy_Unified", "Hero_Heavy_Unified_Prev"),
        ("Joint_Band_Guides", "Joint_Band_Guides_Prev"),
    ]:
        obj = bpy.data.objects.get(old_name)
        if obj is not None:
            if bpy.data.objects.get(new_name) is None:
                obj.name = new_name
            move_obj_to_collection(obj, backup_col)
            obj.hide_viewport = True
            obj.hide_render = True

    for stale_name in [MESH_NAME, RIG_NAME, "Hero_Heavy_Cage_Debug"]:
        obj = bpy.data.objects.get(stale_name)
        if obj is not None:
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if data and data.users == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
                elif isinstance(data, bpy.types.Armature):
                    bpy.data.armatures.remove(data)

    set_collection_hidden("Mannequin_Blockout_Backup", True)
    return base_col, backup_col


def setup_reference_cards():
    ref_col = ensure_collection("Reference_Images")
    backup_col = ensure_collection("Mannequin_Blockout_Backup")
    for old_ref in ["Ref_Front_Card", "Ref_Side_Card", "Ref_Back_SideBySide"]:
        o = bpy.data.objects.get(old_ref)
        if o is not None:
            o.name = old_ref + "_Old"
            move_obj_to_collection(o, backup_col)
            o.hide_viewport = True
            o.hide_render = True

    for nm in ["Ref_Wire_Front", "Ref_Wire_Side", "Ref_Wire_Back", "Ref_Wire_3Q"]:
        o = bpy.data.objects.get(nm)
        if o is not None:
            bpy.data.objects.remove(o, do_unlink=True)

    # Side.png faces RIGHT (+X_img). In Left Ortho (camera at -X looking +X),
    # screen RIGHT = -Y_world (Front), so rot=(90,0,-90) aligns +X_img -> -Y_world.
    cards = [
        ("Front.png", "Ref_Wire_Front", 301, 562, 16, 554, 152.0,
         (0.0, 0.65, 0.0), (90.0, 0.0, 0.0), 0.30),
        ("Side.png", "Ref_Wire_Side", 150, 557, 16, 546, 68.0,
         (0.68, 0.0, 0.0), (90.0, 0.0, -90.0), 0.30),
        ("Back.png", "Ref_Wire_Back", 282, 541, 16, 525, 148.0,
         (1.15, 0.65, 0.0), (90.0, 0.0, 0.0), 0.30),
        ("ThreeQuarter.png", "Ref_Wire_3Q", 318, 556, 16, 542, 138.0,
         (-1.15, 0.65, 0.0), (90.0, 0.0, 0.0), 0.28),
    ]

    for fname, obj_name, w_px, h_px, y_top, y_bot, cx_px, loc, rot_deg, alpha in cards:
        fpath = os.path.join(BRAIN_REF_DIR, fname)
        if not os.path.exists(fpath):
            continue
        img_name = f"Img_{obj_name}"
        img = bpy.data.images.get(img_name)
        if img is None:
            img = bpy.data.images.load(fpath)
            img.name = img_name
        else:
            img.filepath = fpath
            img.reload()

        fig_h = float(y_bot - y_top)
        img_h_m = TARGET_HEIGHT * (h_px / fig_h)
        bot_margin_frac = (h_px - y_bot) / float(h_px)

        emp = bpy.data.objects.new(obj_name, None)
        emp.empty_display_type = "IMAGE"
        emp.data = img
        emp.empty_display_size = img_h_m
        emp.empty_image_offset = (-cx_px / float(w_px), -bot_margin_frac)
        emp.location = loc
        emp.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        emp.use_empty_image_alpha = True
        emp.color = (1.0, 1.0, 1.0, alpha)
        emp.show_empty_image_orthographic = True
        emp.show_empty_image_perspective = True
        emp.hide_select = True
        ref_col.objects.link(emp)

    return ref_col


# =============================================================================
# 2. 100% ALL-QUAD ANATOMICAL MESH BUILDER WITH SEMANTIC VERTEX LAYERS
# =============================================================================
def add_quad(bm, v0, v1, v2, v3):
    return bm.faces.new((v0, v1, v2, v3))


def tag_v(v, l_reg, l_ring, l_col, reg, ring_i=-1, col_i=-1):
    v[l_reg] = reg
    v[l_ring] = ring_i
    v[l_col] = col_i
    return v


def build_half_torso_and_head(bm, l_reg, l_ring, l_col):
    """
    13-ring x 18-column heroic torso+pelvis (u=0..9 on +X half) + 14-column
    chiseled neck & head matching HD Front/Side/Back wireframe & 4 normal views:
      - Curved clavicle + deep sternum cleft + 3-band heroic pecs + crisp undercut
      - Bold inverted-V costal ribcage arch + forward-stepped 6-pack rectus shield
      - Sharp waist/oblique notch + external oblique bulge + diagonal Adonis V-line
      - Diamond trapezius hood + scapula spine planes + flaring V-lat wings
      - Razor-sharp horizontal lumbar shelf + 2-ring rounded glutes + arched glute fold
      - 10-vert vertical-oval arm socket (zero armpit warp!) & 10-vert leg socket
      - 14-col chiseled head: horizontal chin underside, tapered jaw, zygoma, brow
    """
    # Columns u=0..9 on +X half:
    #   u0: Front midline (X=0)        u1: Rectus shield outer / Inner pec peak
    #   u2: Linea semilunaris / Pec    u3: Oblique-serratus / Arm socket front
    #   u4: Lateral flank / Socket ctr u5: Lat wing outer / Arm socket back
    #   u6: Outer scapula / Outer glute u7: Scapula ridge / Glute peak
    #   u8: Inner trap / Paraspinal    u9: Back spine midline (X=0)
    torso_spec = [
        # r0: Groin Bottom / Diagonal Inguinal V-Line & Dramatic Arched Gluteal Fold Undercut
        [
            (0.000, -0.096, 0.844),  # u0: groin apex
            (0.044, -0.130, 0.862),  # u1: steep diagonal V-line inner
            (0.106, -0.146, 0.892),  # u2: steep diagonal V-line outer rising into hip (low warp!)
            (0.168, -0.120, 0.904),  # u3: front-outer hip
            (0.202, -0.046, 0.898),  # u4: trochanter outer hip
            (0.188,  0.028, 0.900),  # u5: rear-outer hip (arches UP crisply from glute fold!)
            (0.144,  0.056, 0.884),  # u6: diagonal arched gluteal fold outer
            (0.092,  0.064, 0.862),  # u7: gluteal fold mid-inner nadir
            (0.042,  0.062, 0.858),  # u8: inner glute fold nadir
            (0.000,  0.050, 0.866),  # u9: gluteal cleft arch
        ],
        # r1: Lower Pelvis / Adonis Belt Ridge & Lower Glute Fullness (2-ring rounded glute!)
        [
            (0.000, -0.134, 0.898),  # u0: pubic symphysis
            (0.048, -0.152, 0.914),  # u1: lower inguinal V-ridge
            (0.112, -0.154, 0.946),  # u2: bold diagonal Adonis belt sweeping up-outward!
            (0.174, -0.104, 0.946),  # u3: hip flexor outer bevel
            (0.203, -0.024, 0.930),  # u4: widest hip (W = 40.6 cm!)
            (0.188,  0.054, 0.924),  # u5: outer glute curve
            (0.146,  0.098, 0.918),  # u6: outer-mid glute dome
            (0.096,  0.112, 0.916),  # u7: rounded glute lower-mid face (NO spike!)
            (0.044,  0.110, 0.914),  # u8: inner glute cheek
            (0.000,  0.084, 0.912),  # u9: gluteal cleft
        ],
        # r2: Upper Pelvis / Lower Abs Shield & Upper-Mid Glute Curve (vertical-ish rounded arc!)
        [
            (0.000, -0.166, 0.962),  # u0: lower linea alba
            (0.052, -0.174, 0.964),  # u1: lower rectus shield outer edge (proud!)
            (0.104, -0.158, 0.992),  # u2: Adonis belt ASIS recess stepping back cleanly!
            (0.166, -0.096, 0.994),  # u3: anterior iliac bevel
            (0.188, -0.018, 0.986),  # u4: upper hip taper
            (0.174,  0.056, 0.982),  # u5: upper outer glute
            (0.136,  0.098, 0.976),  # u6: upper-mid glute outer
            (0.090,  0.110, 0.972),  # u7: upper-mid glute face (matches r1 Y -> rounded!)
            (0.042,  0.108, 0.970),  # u8: upper inner glute
            (0.000,  0.084, 0.968),  # u9: sacral cleft
        ],
        # r3: Iliac Crest / External Oblique Pad Swell & Upper Glute-to-Sacrum Curve
        [
            (0.000, -0.184, 1.044),  # u0: navel / lower-mid abs
            (0.056, -0.194, 1.044),  # u1: PROUD lower 6-pack rectus shield corner!
            (0.096, -0.168, 1.046),  # u2: SHARP linea semilunaris step-back (+2.6 cm!)
            (0.158, -0.106, 1.048),  # u3: muscular external oblique front swell!
            (0.178, -0.020, 1.048),  # u4: oblique pad bulge (matches HD Front!)
            (0.160,  0.048, 1.046),  # u5: rear oblique
            (0.124,  0.082, 1.040),  # u6: upper glute-to-lumbar curve
            (0.082,  0.092, 1.036),  # u7: gentle glute top bevel (smooth sacrum!)
            (0.038,  0.090, 1.036),  # u8: sacrum plate
            (0.000,  0.070, 1.036),  # u9: sacral furrow
        ],
        # r4: Mid-Waist / Mid 6-Pack Block & External Oblique Peak (matches HD Front!)
        [
            (0.000, -0.196, 1.124),  # u0: mid linea alba groove
            (0.056, -0.208, 1.124),  # u1: PROUD mid 6-pack block (+20.8 cm, subtle muscle swell!)
            (0.094, -0.174, 1.124),  # u2: SHARP step-back into dark oblique bevel (+3.4 cm!)
            (0.154, -0.106, 1.126),  # u3: oblique swell front-side
            (0.175, -0.018, 1.126),  # u4: waist/oblique pad
            (0.154,  0.044, 1.124),  # u5: lumbar side
            (0.118,  0.072, 1.122),  # u6: outer lumbar block
            (0.078,  0.078, 1.122),  # u7: erector spinae column
            (0.036,  0.076, 1.122),  # u8: paraspinal ridge
            (0.000,  0.056, 1.122),  # u9: lumbar spinal furrow
        ],
        # r5: RAZOR-SHARP HORIZONTAL WAIST-TO-LAT CUTOFF & Crisp Oblique Pinch Notch (Z = 1.196!)
        [
            (0.000, -0.192, 1.198),  # u0: upper ab tendinous groove
            (0.056, -0.200, 1.198),  # u1: subtle horizontal 6-pack indentation!
            (0.096, -0.170, 1.198),  # u2: sharp rectus-to-oblique step-back
            (0.140, -0.102, 1.196),  # u3: CRISP waist pinch-in notch matching HD Front!
            (0.164, -0.016, 1.196),  # u4: narrowest waist notch (W = 32.8 cm!)
            (0.152,  0.048, 1.196),  # u5: crisp horizontal lumbar top corner!
            (0.118,  0.078, 1.196),  # u6: RAZOR-SHARP horizontal back shelf!
            (0.078,  0.084, 1.196),  # u7: sharp lumbar-to-lat horizontal line!
            (0.038,  0.082, 1.196),  # u8: paraspinal shelf
            (0.000,  0.060, 1.196),  # u9: spine furrow
        ],
        # r6: BOLD INVERTED-V COSTAL RIBCAGE ARCH (/ \) & Dramatic Lower Lat Wing Flare!
        [
            (0.000, -0.212, 1.290),  # u0: xiphoid costal arch HIGH proud apex!
            (0.060, -0.220, 1.284),  # u1: PROUD costal arch crest (bright top-lit plane!)
            (0.122, -0.180, 1.250),  # u2: steep diagonal costal ribcage sloping DOWN-OUTWARD!
            (0.178, -0.114, 1.236),  # u3: lower serratus / diagonal ribcage bevel!
            (0.204, -0.010, 1.242),  # u4: dramatic step-out from waist notch into lat!
            (0.202,  0.078, 1.250),  # u5: flaring triangular lat wing lower edge!
            (0.160,  0.132, 1.258),  # u6: bold downward-facing under-lat shadow shelf!
            (0.104,  0.138, 1.262),  # u7: lat belly back fullness
            (0.046,  0.130, 1.264),  # u8: inner lat/erector ridge
            (0.000,  0.094, 1.264),  # u9: deep spinal furrow
        ],
        # r7: Deep Under-Pec Undercut Shelf & PEAK V-Shaped Latissimus Wings (W = 43.4 cm!)
        [
            (0.000, -0.178, 1.336),  # u0: lower sternum recess
            (0.068, -0.184, 1.324),  # u1: DEEP under-pec recess (vivid shadow/magenta shelf!)
            (0.144, -0.168, 1.328),  # u2: outer under-pec sweeping up toward axilla!
            (0.198, -0.102, 1.336),  # u3: anterior axillary fold / serratus upper
            (0.217, -0.008, 1.324),  # u4: widest torso lat wing!
            (0.216,  0.092, 1.326),  # u5: PEAK flaring triangular V-lat wing!
            (0.172,  0.150, 1.332),  # u6: bold lat-to-teres back bevel
            (0.108,  0.158, 1.336),  # u7: full mid-back matching HD Side!
            (0.044,  0.146, 1.338),  # u8: converging toward lower trap V!
            (0.000,  0.106, 1.338),  # u9: deep 4.0 cm spinal furrow!
        ],
        # r8: Arm Socket Bottom (u3,u4,u5) + Heroic Lower Pec Peak & LOWER TRAP DIAMOND V-APEX!
        [
            (0.000, -0.186, 1.376),  # u0: deep sternum cleft
            (0.078, -0.220, 1.366),  # u1: HEROIC PEC RIDGE PEAK (+22.0 cm!)
            (0.158, -0.200, 1.374),  # u2: bold outer pec sweeping up-outward!
            (0.208, -0.112, 1.390),  # u3: arm_socket[4]: anterior-bottom axilla (low warp!)
            (0.216, -0.018, 1.376),  # u4: arm_socket[5]: bottom armpit
            (0.208,  0.078, 1.390),  # u5: arm_socket[6]: posterior-bottom lat/teres (low warp!)
            (0.172,  0.156, 1.386),  # u6: outer scapula/teres major bevel
            (0.094,  0.156, 1.386),  # u7: recessed lower-scapula hollow below spine crest!
            (0.036,  0.150, 1.384),  # u8: CRISP lower diamond trapezius V-apex!
            (0.000,  0.116, 1.384),  # u9: deep thoracic spine furrow
        ],
        # r9: Arm Socket Lower-Mid (u4 omitted!) + Mid Pec Curve & Lower-Mid Scapula Diamond
        [
            (0.000, -0.176, 1.418),  # u0: mid sternum cleft
            (0.080, -0.206, 1.416),  # u1: broad sculpted mid-pec plate
            (0.160, -0.184, 1.420),  # u2: pec-anterior-deltoid sweep
            (0.218, -0.106, 1.428),  # u3: arm_socket[3]: ant-lower socket (coplanar with a0!)
            (0.224, -0.018, 1.426),  # u4: (OMITTED inside 10-vert arm socket!)
            (0.218,  0.074, 1.428),  # u5: arm_socket[7]: post-lower socket (coplanar with a0!)
            (0.174,  0.160, 1.426),  # u6: infraspinatus outer plane
            (0.116,  0.168, 1.430),  # u7: BOLD scapula diamond ridge flaring OUT & BACK!
            (0.056,  0.160, 1.432),  # u8: mid-trapezius diamond plate widening!
            (0.000,  0.130, 1.432),  # u9: spinal furrow
        ],
        # r10: Arm Socket Upper-Mid (u4 omitted!) + Upper Pec & SCAPULA SPINE CREST!
        [
            (0.000, -0.156, 1.460),  # u0: upper sternum cleft
            (0.076, -0.180, 1.462),  # u1: upward-facing upper pec plate
            (0.154, -0.158, 1.468),  # u2: clavicular pec-deltoid groove
            (0.218, -0.094, 1.470),  # u3: arm_socket[2]: ant-upper socket
            (0.228, -0.018, 1.470),  # u4: (OMITTED inside 10-vert arm socket!)
            (0.218,  0.064, 1.470),  # u5: arm_socket[8]: post-upper socket
            (0.170,  0.158, 1.472),  # u6: rear deltoid-scapula crest
            (0.118,  0.170, 1.478),  # u7: PEAK scapula spine / upper diamond crest (matches HD Side!)
            (0.056,  0.162, 1.482),  # u8: upper-mid trapezius diamond!
            (0.000,  0.138, 1.482),  # u9: upper thoracic spine
        ],
        # r11: Arm Socket Top (u3,u4,u5) + CURVED Muscular Clavicle & Upper Trap Diamond!
        [
            (0.000, -0.118, 1.494),  # u0: crisp sternal notch DIP!
            (0.064, -0.142, 1.516),  # u1: curved medial clavicle prominence rising up!
            (0.142, -0.126, 1.524),  # u2: sweeping lateral clavicle arch!
            (0.208, -0.080, 1.512),  # u3: arm_socket[1]: ant-top acromion
            (0.240, -0.018, 1.518),  # u4: arm_socket[0]: smooth rounded acromion crest!
            (0.208,  0.050, 1.512),  # u5: arm_socket[9]: post-top acromion
            (0.162,  0.136, 1.524),  # u6: upper scapula arch
            (0.104,  0.152, 1.532),  # u7: upper trapezius diamond slope
            (0.048,  0.148, 1.536),  # u8: upper trap paraspinal
            (0.000,  0.134, 1.536),  # u9: C7 spine base
        ],
        # r12: 27.1 deg Trapezius Hood Mid-Slope
        [
            (0.000, -0.102, 1.532),  # u0: sternal notch collar
            (0.052, -0.110, 1.542),  # u1: SCM clavicular origin
            (0.112, -0.094, 1.552),  # u2: anterior trap/clavicle sweep
            (0.164, -0.062, 1.552),  # u3: front-outer trap slope
            (0.192, -0.016, 1.556),  # u4: outer-mid trap ridge (exact 27.1 deg slope!)
            (0.172,  0.036, 1.560),  # u5: rear-outer trap slope
            (0.134,  0.090, 1.568),  # u6: rear trap diamond edge
            (0.086,  0.116, 1.576),  # u7: upper back trap hood
            (0.042,  0.118, 1.580),  # u8: upper trap crest
            (0.000,  0.110, 1.582),  # u9: neck back base
        ],
    ]

    t_rings = []
    for r_idx, ring in enumerate(torso_spec):
        row = []
        for u_idx, (x, y, z) in enumerate(ring):
            if r_idx in (9, 10) and u_idx == 4:
                row.append(None)
            else:
                v = bm.verts.new((x, y, z))
                tag_v(v, l_reg, l_ring, l_col, REG_TORSO, r_idx, u_idx)
                row.append(v)
        t_rings.append(row)

    for r in range(len(t_rings) - 1):
        for u in range(9):
            if r in (8, 9, 10) and u in (3, 4):
                continue
            add_quad(
                bm,
                t_rings[r][u],
                t_rings[r][u + 1],
                t_rings[r + 1][u + 1],
                t_rings[r + 1][u],
            )

    # Crotch Bridge (3 clean flat convex quads -> 10-vert leg socket!)
    v_cr_m0 = tag_v(bm.verts.new((0.000, -0.048, 0.838)), l_reg, l_ring, l_col, REG_TORSO, -1, 0)
    v_cr_s0 = tag_v(bm.verts.new((0.026, -0.056, 0.854)), l_reg, l_ring, l_col, REG_TORSO, -1, 1)
    v_cr_m1 = tag_v(bm.verts.new((0.000,  0.008, 0.842)), l_reg, l_ring, l_col, REG_TORSO, -1, 0)
    v_cr_s1 = tag_v(bm.verts.new((0.026,  0.006, 0.858)), l_reg, l_ring, l_col, REG_TORSO, -1, 1)

    add_quad(bm, t_rings[0][0], t_rings[0][1], v_cr_s0, v_cr_m0)
    add_quad(bm, v_cr_m0, v_cr_s0, v_cr_s1, v_cr_m1)
    add_quad(bm, v_cr_m1, v_cr_s1, t_rings[0][8], t_rings[0][9])

    # 10-vertex Leg Socket matching 10-col leg 1:1
    leg_socket = [
        t_rings[0][1], t_rings[0][2], t_rings[0][3], t_rings[0][4],
        t_rings[0][5], t_rings[0][6], t_rings[0][7], t_rings[0][8],
        v_cr_s1, v_cr_s0,
    ]
    # 10-vertex Vertical-Oval Arm Socket matching 10-col arm 1:1 (ZERO armpit warp!)
    arm_socket = [
        t_rings[11][4], t_rings[11][3], t_rings[10][3], t_rings[9][3],
        t_rings[8][3],  t_rings[8][4],  t_rings[8][5],  t_rings[9][5],
        t_rings[10][5], t_rings[11][5],
    ]

    # Bull-Neck (14 radial cols -> 8 half-verts n=0..7, exact 17.2 x 16.8 cm!)
    neck_spec = [
        # nk0: Neck Root / Trapezius Collar (SCM V-front + muscular nape!)
        [
            (0.000, -0.098, 1.564),  # n0: throat base
            (0.036, -0.096, 1.568),  # n1: SCM sternal head ridge
            (0.072, -0.072, 1.578),  # n2: SCM lateral edge
            (0.086, -0.032, 1.588),  # n3: anterior-lateral neck
            (0.080,  0.008, 1.598),  # n4: supraclavicular hollow (strictly medial -> 100% convex!)
            (0.082,  0.048, 1.604),  # n5: posterior-lateral trap
            (0.044,  0.084, 1.610),  # n6: posterior neck
            (0.000,  0.088, 1.612),  # n7: nape base
        ],
        # nk1: Neck Mid (W = 17.0 cm x D = 16.8 cm, smooth low-warp!)
        [
            (0.000, -0.096, 1.596),
            (0.034, -0.092, 1.598),
            (0.066, -0.068, 1.606),
            (0.085, -0.030, 1.614),
            (0.083,  0.006, 1.618),
            (0.076,  0.044, 1.624),
            (0.042,  0.072, 1.628),
            (0.000,  0.074, 1.630),
        ],
        # nk2: Upper Neck / Sub-Jaw Transition
        [
            (0.000, -0.106, 1.620),  # tucked cleanly under horizontal chin floor!
            (0.030, -0.100, 1.624),
            (0.060, -0.076, 1.638),
            (0.078, -0.040, 1.652),
            (0.080, -0.010, 1.660),
            (0.072,  0.036, 1.666),
            (0.040,  0.064, 1.670),
            (0.000,  0.068, 1.672),
        ],
    ]
    nk_rings = []
    for r_idx, ring in enumerate(neck_spec):
        nk_rings.append([
            tag_v(bm.verts.new(p), l_reg, l_ring, l_col, REG_NECK, r_idx, n_idx)
            for n_idx, p in enumerate(ring)
        ])

    # Convex Low-Warp Trapezius-to-Neck Hood (18->14 col reduction, <20 deg warp!)
    add_quad(bm, t_rings[12][0], t_rings[12][1], nk_rings[0][1], nk_rings[0][0])
    add_quad(bm, t_rings[12][1], t_rings[12][2], nk_rings[0][2], nk_rings[0][1])
    add_quad(bm, t_rings[12][2], t_rings[12][3], nk_rings[0][3], nk_rings[0][2])
    add_quad(bm, t_rings[12][7], t_rings[12][8], nk_rings[0][6], nk_rings[0][5])
    add_quad(bm, t_rings[12][8], t_rings[12][9], nk_rings[0][7], nk_rings[0][6])

    # Place v_trap_mid strictly coplanar with B(u4), C(u5), D(u6) on the 27.1 deg slope!
    v_trap_mid = tag_v(bm.verts.new((0.146, 0.010, 1.582)), l_reg, l_ring, l_col, REG_TORSO, 12, 4)
    A, B, C, D, E = (
        t_rings[12][3], t_rings[12][4], t_rings[12][5], t_rings[12][6], t_rings[12][7]
    )
    Ap, Cp, Ep = nk_rings[0][3], nk_rings[0][4], nk_rings[0][5]
    add_quad(bm, A, B, v_trap_mid, Ap)
    add_quad(bm, B, C, D, v_trap_mid)
    add_quad(bm, D, E, Ep, v_trap_mid)
    add_quad(bm, Ap, v_trap_mid, Ep, Cp)

    for r in range(len(nk_rings) - 1):
        for n in range(7):
            add_quad(
                bm,
                nk_rings[r][n],
                nk_rings[r][n + 1],
                nk_rings[r + 1][n + 1],
                nk_rings[r + 1][n],
            )

    # 14-Column Chiseled Heroic Planar Head (HD Front/Side/Back calibrated!)
    #   n0: Centerline (X=0)        n1: Chin corner / Nose side / Inner eye
    #   n2: Tapered jaw / Zygoma    n3: Gonion / Outer cheek / Temple
    #   n4: Ear / Parietal          n5: Mastoid / Rear parietal
    #   n6: Occiput outer           n7: Occiput midline (X=0)
    head_spec = [
        # hd0: FLAT HORIZONTAL CHIN UNDERSIDE & Ascending Sub-Jawline (ZERO pointy wedge!)
        [
            (0.000, -0.144, 1.622),  # n0: horizontal underside behind chin!
            (0.024, -0.140, 1.624),  # n1: horizontal chin floor corner
            (0.048, -0.116, 1.644),  # n2: clean straight ascending underside
            (0.070, -0.076, 1.668),  # n3: gonion jaw angle below ear!
            (0.078, -0.042, 1.680),  # n4: sub-ear front
            (0.074, -0.008, 1.686),  # n5: mastoid (narrower 3.4 cm ear width!)
            (0.046,  0.052, 1.690),  # n6: occiput base
            (0.000,  0.060, 1.692),  # n7: occiput midline
        ],
        # hd1: Crisp Squared Masculine Chin Front Bottom & Tapered Chiseled Jawline
        [
            (0.000, -0.171, 1.624),  # n0: square chin bottom front (horizontal with hd0!)
            (0.023, -0.167, 1.625),  # n1: narrow squared masculine chin corner!
            (0.050, -0.140, 1.648),  # n2: tapered masculine jaw plane!
            (0.076, -0.082, 1.678),  # n3: chiseled jaw angle
            (0.082, -0.044, 1.694),  # n4: below ear front
            (0.078, -0.010, 1.702),  # n5: below ear back
            (0.052,  0.054, 1.708),  # n6: lower occiput
            (0.000,  0.062, 1.710),  # n7: occiput
        ],
        # hd2: Vertical Mouth Plate / Sculpted Cheek-to-Jaw Bevel
        [
            (0.000, -0.174, 1.664),  # n0: mouth center
            (0.025, -0.168, 1.664),  # n1: mouth corner (crisp vertical chin-mouth shield!)
            (0.056, -0.148, 1.676),  # n2: angled cheek-to-jaw plane
            (0.081, -0.090, 1.696),  # n3: masseter / jaw side (W=16.2 cm!)
            (0.084, -0.044, 1.710),  # n4: ear base front
            (0.082, -0.010, 1.716),  # n5: ear base back
            (0.056,  0.056, 1.724),  # n6: occiput mid-lower
            (0.000,  0.064, 1.726),  # n7: occiput mid-lower
        ],
        # hd3: Nose Base & PROMINENT ANGLED ZYGOMATIC CHEEKBONES!
        [
            (0.000, -0.173, 1.704),  # n0: subnasale
            (0.019, -0.170, 1.706),  # n1: alar nose base
            (0.064, -0.160, 1.718),  # n2: PROMINENT angled zygomatic cheekbone peak!
            (0.084, -0.100, 1.724),  # n3: angled zygomatic arch!
            (0.086, -0.044, 1.730),  # n4: ear lower-front (tall anatomical ear!)
            (0.084, -0.010, 1.736),  # n5: ear lower-back (3.4 cm wide!)
            (0.060,  0.056, 1.746),  # n6: occiput peak
            (0.000,  0.064, 1.748),  # n7: occiput peak
        ],
        # hd4: Lower Orbital Rim / Mid Nose / Ear Mid
        [
            (0.000, -0.174, 1.744),  # n0: nose mid-bridge
            (0.017, -0.170, 1.744),  # n1: inner eye rim
            (0.058, -0.160, 1.750),  # n2: angled outer eye rim rising subtly toward temple!
            (0.083, -0.102, 1.752),  # n3: lateral orbital / temple
            (0.086, -0.044, 1.756),  # n4: ear mid-front
            (0.085, -0.010, 1.762),  # n5: ear mid-back
            (0.062,  0.056, 1.770),  # n6: upper occiput
            (0.000,  0.064, 1.772),  # n7: upper occiput
        ],
        # hd5: Upper Orbital Rim (Eye Socket Top)
        [
            (0.000, -0.176, 1.770),  # n0: nasion
            (0.018, -0.176, 1.771),  # n1: inner brow corner
            (0.058, -0.162, 1.777),  # n2: angled outer brow arch!
            (0.083, -0.104, 1.779),  # n3: temporal crest
            (0.086, -0.044, 1.782),  # n4: ear top-front
            (0.084, -0.010, 1.788),  # n5: ear top-back
            (0.062,  0.052, 1.796),  # n6: upper occiput
            (0.000,  0.060, 1.798),  # n7: upper occiput
        ],
        # hd6: BOLD OVERHANGING BROW RIDGE (arches cleanly across forehead!)
        [
            (0.000, -0.186, 1.790),  # n0: glabella overhang!
            (0.028, -0.184, 1.792),  # n1: medial brow crest
            (0.062, -0.164, 1.797),  # n2: lateral brow arch!
            (0.084, -0.104, 1.800),  # n3: temporal ridge
            (0.086, -0.044, 1.806),  # n4: cranium side
            (0.083, -0.008, 1.812),  # n5: cranium back-side
            (0.058,  0.048, 1.818),  # n6: cranium back
            (0.000,  0.056, 1.820),  # n7: cranium back
        ],
        # hd7: Heroic Forehead / Cranium Widest (smooth rounded dome!)
        [
            (0.000, -0.172, 1.826),
            (0.030, -0.166, 1.827),
            (0.060, -0.146, 1.830),
            (0.080, -0.094, 1.836),
            (0.083, -0.040, 1.840),
            (0.078,  0.004, 1.844),
            (0.052,  0.042, 1.848),
            (0.000,  0.046, 1.849),
        ],
        # hd8: Upper Cranium Dome (rounded silhouette matching HD Side!)
        [
            (0.000, -0.138, 1.858),
            (0.026, -0.134, 1.859),
            (0.048, -0.114, 1.862),
            (0.062, -0.074, 1.865),
            (0.064, -0.028, 1.867),
            (0.056,  0.006, 1.867),
            (0.038,  0.026, 1.867),
            (0.000,  0.030, 1.867),
        ],
        # hd9: Crown Rim
        [
            (0.000, -0.096, 1.877),
            (0.018, -0.092, 1.877),
            (0.030, -0.078, 1.878),
            (0.036, -0.052, 1.879),
            (0.036, -0.024, 1.879),
            (0.030, -0.002, 1.878),
            (0.018,  0.010, 1.877),
            (0.000,  0.012, 1.877),
        ],
    ]
    hd_rings = []
    for r_idx, ring in enumerate(head_spec):
        hd_rings.append([
            tag_v(bm.verts.new(p), l_reg, l_ring, l_col, REG_HEAD, r_idx, n_idx)
            for n_idx, p in enumerate(ring)
        ])

    for n in range(7):
        add_quad(bm, nk_rings[2][n], nk_rings[2][n + 1], hd_rings[0][n + 1], hd_rings[0][n])

    nose_faces, eye_faces, ear_faces = [], [], []
    for r in range(len(hd_rings) - 1):
        for n in range(7):
            f = add_quad(
                bm,
                hd_rings[r][n],
                hd_rings[r][n + 1],
                hd_rings[r + 1][n + 1],
                hd_rings[r + 1][n],
            )
            if r in (3, 4) and n == 0:
                nose_faces.append(f)
            elif r == 4 and n == 1:
                eye_faces.append(f)
            elif r in (3, 4) and n == 4:
                ear_faces.append(f)

    # Smooth Rounded 10-Quad Crown Cap (5 quads on +X half, EXACT Z = 1.8840 m!)
    c1 = tag_v(bm.verts.new((0.000, -0.076, 1.8824)), l_reg, l_ring, l_col, REG_HEAD, 10, 0)
    c2 = tag_v(bm.verts.new((0.000, -0.052, 1.8838)), l_reg, l_ring, l_col, REG_HEAD, 10, 1)
    c3 = tag_v(bm.verts.new((0.000, -0.028, 1.8840)), l_reg, l_ring, l_col, REG_HEAD, 10, 2)
    c4 = tag_v(bm.verts.new((0.000, -0.006, 1.8824)), l_reg, l_ring, l_col, REG_HEAD, 10, 3)
    cr = hd_rings[9]
    add_quad(bm, cr[0], cr[1], cr[2], c1)
    add_quad(bm, c1, cr[2], cr[3], c2)
    add_quad(bm, c2, cr[3], cr[4], c3)
    add_quad(bm, c3, cr[4], cr[5], c4)
    add_quad(bm, c4, cr[5], cr[6], cr[7])

    # Chiseled Planar Recessed Eye Sockets (deep upper brow overhang, angled cheek lower rim!)
    bmesh.ops.inset_individual(bm, faces=eye_faces, thickness=0.0022, depth=-0.0015)
    for f in eye_faces:
        for v in f.verts:
            tag_v(v, l_reg, l_ring, l_col, REG_HEAD, 4, 1)
            if v.co.z > 1.758:
                # Deep under-brow orbital roof shadow!
                v.co.y += 0.017
                v.co.z -= 0.003
            else:
                # Softer angled lower orbital rim flowing into cheekbone (not a robot slit!)
                v.co.y += 0.011
                v.co.z += 0.002

    # Clean Manifold 3D Chiseled Nose Prism (tip Y = -0.195, crisp flat underside!)
    _, nose_verts, nose_all_faces = extrude_clean_manifold(bm, nose_faces)
    for f in list(nose_all_faces):
        if f.is_valid and all(abs(v.co.x) < 1e-5 for v in f.verts):
            bm.faces.remove(f)
    for v in nose_verts:
        tag_v(v, l_reg, l_ring, l_col, REG_HEAD, 4, 0)
        if v.co.z < 1.725:
            v.co.y -= 0.022
            v.co.z += 0.007
            if v.co.x > 1e-4:
                v.co.x = 0.013
        elif v.co.z < 1.760:
            v.co.y -= 0.015
            if v.co.x > 1e-4:
                v.co.x = 0.010
        else:
            v.co.y -= 0.005
            if v.co.x > 1e-4:
                v.co.x = 0.010

    # Clean Manifold 3D Sculpted Anatomical Ear (tall narrow oval, tapered lower lobe, W = 19.6 cm!)
    _, ear_verts, _ = extrude_clean_manifold(bm, ear_faces)
    for v in ear_verts:
        tag_v(v, l_reg, l_ring, l_col, REG_HEAD, 4, 4)
        t_h = max(0.0, min(1.0, (v.co.z - 1.730) / 0.056))
        is_back = v.co.y > -0.026
        out_x = (0.010 + 0.003 * t_h) if is_back else (0.003 + 0.0015 * t_h)
        v.co.x += out_x
        v.co.y += 0.004 if is_back else -0.001
        if t_h < 0.25:
            # Taper lower ear lobe inward & forward cleanly (ZERO flat rectangular tab!)
            v.co.x -= 0.005
            v.co.y -= 0.004 if is_back else 0.000

    return arm_socket, leg_socket, t_rings, nk_rings, hd_rings


def build_arm_and_hand(bm, arm_socket, l_reg, l_ring, l_col):
    """
    Build 10-Column Muscular +X Arm (15 rings a0..a14) + 1:1 10-Vert Warrior Hand:
      - 3-plane rounded muscular deltoid cap (a0..a2) filling Front/Side/Back fully!
      - Crisp deltoid-to-bicep/tricep insertion notch (a3)
      - Full bicep dome + tricep horseshoe (a4) -> flat distal tricep tendon (a5)
      - High-origin brachioradialis (a6) + Model M9 3-loop elbow with 2-col planar
        olecranon base (a7 cols 7,8 -> ZERO needle spike at 123 deg!)
      - Massive brachioradialis flare (a8..a9, 14.6x16.2 cm) + continuous oval taper
      - Progressive 10-vert wrist alignment (a10..a14) mapping 1:1 to 5 dorsal +
        5 palmar palm verts -> ZERO thumb-base warp (was 81.5 deg in Round 1!)
      - 4 full-length curved warrior fingers + stout opposable thumb!
    """
    p_sh = Vector((0.238, -0.020, 1.466))
    p_el = Vector((0.320, -0.018, 1.191))
    p_wr = Vector((0.428, -0.146, 0.958))

    u_dir = (p_el - p_sh).normalized()
    f_dir = (p_wr - p_el).normalized()

    def arm_frame(axis_dir):
        d = axis_dir.normalized()
        fwd_hint = Vector((0.0, -1.0, 0.0))
        out = fwd_hint.cross(d)
        if out.length < 1e-5:
            out = Vector((1.0, 0.0, 0.0))
        out.normalize()
        fwd = d.cross(out).normalized()
        return out, fwd, d

    u_out, u_fwd, u_ax = arm_frame(u_dir)
    f_out, f_fwd, f_ax = arm_frame(f_dir)
    m_out, m_fwd, m_ax = arm_frame((u_dir + f_dir).normalized())

    # 10 columns around arm:
    #   0: Lateral outer (0 deg)        1: Ant-lat (36 deg)
    #   2: Ant-outer (72 deg)           3: Ant-inner (108 deg)
    #   4: Ant-medial (144 deg)         5: Medial inner (180 deg)
    #   6: Post-medial (216 deg)        7: Post-inner / Olecranon-ulna (252 deg)
    #   8: Post-outer / Olecranon (288) 9: Post-lat (324 deg)
    base_angles = [0.0, 36.0, 72.0, 108.0, 144.0, 180.0, 216.0, 252.0, 288.0, 324.0]
    # Smoothly align 5 dorsal (2,1,0,9,8) + 5 palmar (3,4,5,6,7) toward flat wrist oval:
    palm_angles = [0.0, 34.0, 68.0, 112.0, 146.0, 180.0, 214.0, 248.0, 292.0, 326.0]

    def make_arm_ring(ring_idx, center, frame, r_out, r_in, r_fwd, r_bck, mods=None, phase=0.0):
        out, fwd, ax = frame
        mods = mods or {}
        t_p = max(0.0, min(1.0, phase))
        verts = []
        for i in range(10):
            ang = math.radians(base_angles[i] * (1.0 - t_p) + palm_angles[i] * t_p)
            ca, sa = math.cos(ang), math.sin(ang)
            co_o = (r_out if ca >= 0 else r_in) * ca
            co_f = (r_fwd if sa >= 0 else r_bck) * sa
            do, df, da = mods.get(i, (0.0, 0.0, 0.0))
            pos = center + out * (co_o + do) + fwd * (co_f + df) + ax * da
            v = bm.verts.new(pos)
            tag_v(v, l_reg, l_ring, l_col, REG_ARM, ring_idx, i)
            verts.append(v)
        return verts

    arm_rings = []
    # a0: ROUNDED UPPER DELTOID DOME CAP (NO pointy epaulet spike, <28 deg armpit warp!)
    arm_rings.append(make_arm_ring(
        0, Vector((0.250, -0.018, 1.448)), (u_out, u_fwd, u_ax),
        r_out=0.056, r_in=0.044, r_fwd=0.090, r_bck=0.092,
        mods={
            0: ( 0.002,  0.000, -0.022),  # smooth rounded upper-outer deltoid arc (X~0.304, Z~1.484!)
            1: ( 0.003,  0.003, -0.015),  # ant-upper deltoid fullness
            9: ( 0.003, -0.003, -0.015),  # post-upper deltoid fullness
            2: ( 0.002,  0.002, -0.003),  # coplanar with r10 ant-upper socket
            8: ( 0.002, -0.002, -0.003),  # coplanar with r10 post-upper socket
            3: ( 0.003,  0.002,  0.014),  # coplanar with r9 ant-lower socket
            7: ( 0.003, -0.002,  0.014),  # coplanar with r9 post-lower socket
            4: ( 0.005,  0.003,  0.028),  # coplanar with r8 ant-bottom axilla!
            5: ( 0.004,  0.000,  0.032),  # coplanar with r8 armpit bottom!
            6: ( 0.005, -0.003,  0.028),  # coplanar with r8 post-bottom lat!
        }
    ))
    # a1: MID-UPPER DELTOID WIDEST PEAK (Bi-Deltoid W = 67.0 cm, smooth rounded 3-plane cap!)
    arm_rings.append(make_arm_ring(
        1, Vector((0.268, -0.018, 1.422)), (u_out, u_fwd, u_ax),
        r_out=0.068, r_in=0.054, r_fwd=0.094, r_bck=0.095,
        mods={
            0: ( 0.002,  0.000, -0.008),  # broad rounded lateral deltoid peak (X~0.334!)
            1: ( 0.004,  0.004, -0.005),
            9: ( 0.004, -0.004, -0.005),
            3: ( 0.002,  0.001,  0.007),
            7: ( 0.002, -0.001,  0.007),
            4: ( 0.004,  0.002,  0.016),
            5: ( 0.003,  0.000,  0.020),
            6: ( 0.004, -0.002,  0.016),
        }
    ))
    # a2: LOWER DELTOID BELLY (full muscular cap before insertion shadow shelf!)
    arm_rings.append(make_arm_ring(
        2, Vector((0.281, -0.018, 1.388)), (u_out, u_fwd, u_ax),
        r_out=0.066, r_in=0.058, r_fwd=0.088, r_bck=0.092,
        mods={
            0: ( 0.002,  0.000, -0.002),
            1: ( 0.004,  0.004, -0.001),
            9: ( 0.004, -0.004, -0.001),
        }
    ))
    # a3: CRISP DELTOID INSERTION NOTCH (anatomical separation from bicep/tricep!)
    arm_rings.append(make_arm_ring(
        3, Vector((0.288, -0.018, 1.356)), (u_out, u_fwd, u_ax),
        r_out=0.058, r_in=0.057, r_fwd=0.084, r_bck=0.090,
        mods={
            0: (-0.005,  0.000,  0.004),  # crisp V-insertion tuck matching HD Front!
            2: ( 0.000,  0.005,  0.000),  # bicep head rising right out of groove
            3: ( 0.000,  0.005,  0.000),
            7: ( 0.000, -0.007,  0.000),  # tricep long head bulging out of rear groove
            8: ( 0.000, -0.007,  0.000),
        }
    ))
    # a4: HEROIC BICEP PEAK & TRICEP HORSESHOE PEAK (fills HD Front/Side/Back completely!)
    arm_rings.append(make_arm_ring(
        4, Vector((0.296, -0.018, 1.308)), (u_out, u_fwd, u_ax),
        r_out=0.070, r_in=0.064, r_fwd=0.088, r_bck=0.098,
        mods={
            0: ( 0.003,  0.000,  0.000),  # brachialis lateral sweep
            2: ( 0.002,  0.009,  0.000),  # convex anterior bicep peak!
            3: (-0.002,  0.009,  0.000),
            7: ( 0.000, -0.012, -0.002),  # full tricep horseshoe rear belly matching HD Side!
            8: ( 0.004, -0.012, -0.002),
            9: ( 0.006, -0.007, -0.002),  # lateral tricep head diamond!
        }
    ))
    # a5: LOWER BICEP & FLAT DISTAL TRICEP TENDON (per SKILL.md Section 1B!)
    arm_rings.append(make_arm_ring(
        5, Vector((0.305, -0.018, 1.258)), (u_out, u_fwd, u_ax),
        r_out=0.065, r_in=0.060, r_fwd=0.080, r_bck=0.074,
        mods={
            0: ( 0.005,  0.003,  0.000),  # high brachioradialis ridge emerging!
            1: ( 0.005,  0.004,  0.000),
            7: ( 0.000,  0.004,  0.000),  # flat distal tricep tendon above olecranon!
            8: ( 0.000,  0.004,  0.000),
        }
    ))
    # a6: UPPER ELBOW LOOP (1 of 3) — High Brachioradialis Origin!
    arm_rings.append(make_arm_ring(
        6, Vector((0.313, -0.018, 1.222)), (m_out, m_fwd, m_ax),
        r_out=0.068, r_in=0.059, r_fwd=0.072, r_bck=0.068,
        mods={
            0: ( 0.008,  0.005,  0.002),  # high brachioradialis crest!
            1: ( 0.008,  0.006,  0.002),
            2: ( 0.000, -0.003,  0.000),
            3: ( 0.000, -0.003,  0.000),
        }
    ))
    # a7: ELBOW CENTER LOOP (2 of 3) — Model M9 3-Point Bone Triangle + 2-Col Planar Olecranon!
    arm_rings.append(make_arm_ring(
        7, Vector((0.322, -0.022, 1.191)), (m_out, m_fwd, m_ax),
        r_out=0.071, r_in=0.062, r_fwd=0.068, r_bck=0.073,
        mods={
            0: ( 0.009,  0.005,  0.000),  # lateral epicondyle + brachioradialis sweep
            1: ( 0.009,  0.006,  0.000),
            2: ( 0.000, -0.006, -0.002),  # smooth anterior cubital crease
            3: ( 0.000, -0.006, -0.002),
            5: (-0.005, -0.002,  0.000),  # medial epicondyle landmark
            7: ( 0.000, -0.005,  0.003),  # 2-col planar olecranon base (ZERO needle beak!)
            8: ( 0.000, -0.005,  0.003),
        }
    ))
    # a8: LOWER ELBOW LOOP (3 of 3) / Upper Forearm Flare
    arm_rings.append(make_arm_ring(
        8, Vector((0.340, -0.042, 1.158)), (f_out, f_fwd, f_ax),
        r_out=0.076, r_in=0.066, r_fwd=0.080, r_bck=0.078,
        mods={
            0: ( 0.010,  0.006, -0.002),  # strong brachioradialis outer crest!
            1: ( 0.011,  0.007, -0.002),
            7: ( 0.000, -0.004,  0.002),  # straight ulna ridge descending cleanly!
            8: ( 0.000, -0.003,  0.002),
        }
    ))
    # a9: MASSIVE BRACHIORADIALIS FOREARM PEAK (14.6 x 16.2 cm — wider than bicep!)
    arm_rings.append(make_arm_ring(
        9, Vector((0.358, -0.064, 1.124)), (f_out, f_fwd, f_ax),
        r_out=0.078, r_in=0.069, r_fwd=0.084, r_bck=0.080,
        mods={
            0: ( 0.008,  0.005,  0.000),
            1: ( 0.010,  0.007,  0.000),  # proud anterior-lateral brachioradialis sweep!
            5: (-0.004, -0.003,  0.000),  # flexor carpi ulnaris inner belly
            7: ( 0.000, -0.004,  0.000),  # crisp posterior ulna ridge!
            8: ( 0.000, -0.003,  0.000),
        },
        phase=0.0
    ))
    # a10: Mid Forearm (long continuous oval taper per SKILL.md Section 1B!)
    arm_rings.append(make_arm_ring(
        10, Vector((0.376, -0.088, 1.078)), (f_out, f_fwd, f_ax),
        r_out=0.065, r_in=0.059, r_fwd=0.074, r_bck=0.069,
        mods={
            1: ( 0.006,  0.005,  0.000),
            7: ( 0.000, -0.003,  0.000),
        },
        phase=0.25
    ))
    # a11: Lower-Mid Forearm (continuous oval taper, phase=0.55)
    arm_rings.append(make_arm_ring(
        11, Vector((0.395, -0.113, 1.033)), (f_out, f_fwd, f_ax),
        r_out=0.051, r_in=0.048, r_fwd=0.061, r_bck=0.058,
        phase=0.55
    ))

    # Hand local frame (natural ready posture matching HD Front & Side)
    h_ax_raw = Vector((0.14, -0.14, -0.98)).normalized()
    h_out, h_fwd, h_ax = arm_frame(h_ax_raw)
    rot_pr = Matrix.Rotation(math.radians(-8.0), 3, h_ax)
    h_out = (rot_pr @ h_out).normalized()
    h_fwd = (rot_pr @ h_fwd).normalized()

    def blend_frame(t_h):
        bo = (f_out * (1.0 - t_h) + h_out * t_h).normalized()
        bf = (f_fwd * (1.0 - t_h) + h_fwd * t_h).normalized()
        ba = bo.cross(bf).normalized()
        bf = ba.cross(bo).normalized()
        return bo, bf, ba

    # a12: Distal Forearm / Pre-Wrist (smooth wrist oval blend -> <25 deg warp!)
    arm_rings.append(make_arm_ring(
        12, Vector((0.411, -0.131, 0.996)), blend_frame(0.38),
        r_out=0.038, r_in=0.037, r_fwd=0.050, r_bck=0.049,
        phase=0.92
    ))

    # 10-Vert Wrist Oval aligned 1:1 with 5 Dorsal (2,1,0,9,8) + 5 Palmar (3,4,5,6,7)!
    def make_wrist_oval_10(ring_idx, center, frame, half_t, half_w):
        out, fwd, ax = frame
        # Exact radial-to-ulnar spacing matching 5 dorsal + 5 palmar palm columns!
        pts = [
            ( half_t,         0.000),          # 0: dorsal center (d2)
            ( half_t * 0.96,  half_w * 0.50),  # 1: dorsal rad-mid (d1)
            ( half_t * 0.78,  half_w * 0.98),  # 2: dorsal radial (d0)
            (-half_t * 0.78,  half_w * 0.98),  # 3: palmar radial (p0)
            (-half_t * 0.96,  half_w * 0.50),  # 4: palmar rad-mid (p1)
            (-half_t,         0.000),          # 5: palmar center (p2)
            (-half_t * 0.96, -half_w * 0.50),  # 6: palmar uln-mid (p3)
            (-half_t * 0.78, -half_w * 0.98),  # 7: palmar ulnar (p4)
            ( half_t * 0.78, -half_w * 0.98),  # 8: dorsal ulnar (d4)
            ( half_t * 0.96, -half_w * 0.50),  # 9: dorsal uln-mid (d3)
        ]
        res = []
        for i, (o, f) in enumerate(pts):
            v = bm.verts.new(center + out * o + fwd * f)
            tag_v(v, l_reg, l_ring, l_col, REG_ARM, ring_idx, i)
            res.append(v)
        return res

    arm_rings.append(make_wrist_oval_10(
        13, Vector((0.421, -0.140, 0.976)), blend_frame(0.66), 0.035, 0.048
    ))
    arm_rings.append(make_wrist_oval_10(
        14, Vector((0.428, -0.146, 0.956)), (h_out, h_fwd, h_ax), 0.032, 0.047
    ))

    all_arm_loops = [arm_socket] + arm_rings
    for r in range(len(all_arm_loops) - 1):
        loop0, loop1 = all_arm_loops[r], all_arm_loops[r + 1]
        for i in range(10):
            j = (i + 1) % 10
            add_quad(bm, loop0[i], loop0[j], loop1[j], loop1[i])

    # -------------------------------------------------------------------------
    # HEROIC WARRIOR HAND (1:1 10-vert wrist -> 10-vert palm -> 5 sculpted fingers!)
    # ZERO 8->10 fan distortion -> eliminates Round 1's 81.5 deg thumb-base warp!
    # -------------------------------------------------------------------------
    wr = arm_rings[-1]
    # 5 dorsal verts (radial -> ulnar): d0..d4
    d_row = [wr[2], wr[1], wr[0], wr[9], wr[8]]
    # 5 palmar verts (radial -> ulnar): p0..p4
    p_row = [wr[3], wr[4], wr[5], wr[6], wr[7]]

    h_orig = Vector((0.428, -0.146, 0.956))

    def hpt(o, f, s):
        return h_orig + h_out * o + h_fwd * f + h_ax * s

    # Broad heroic palm: width ~10.8 cm across knuckles, length ~10.6 cm!
    kn_f = [0.056, 0.028, 0.000, -0.027, -0.053]
    kn_s_mid = [0.044, 0.058, 0.058, 0.056, 0.052]
    kn_s_end = [0.104, 0.110, 0.108, 0.101, 0.092]

    MD = [
        tag_v(
            bm.verts.new(hpt(0.024 + (0.004 if i in (1, 2) else 0.0), kn_f[i], kn_s_mid[i])),
            l_reg, l_ring, l_col, REG_PALM, 0, i
        )
        for i in range(5)
    ]
    MP = [
        tag_v(
            bm.verts.new(
                hpt(-0.023 + (0.004 if i == 2 else -0.004 if i == 0 else 0.0), kn_f[i], kn_s_mid[i])
            ),
            l_reg, l_ring, l_col, REG_PALM, 0, 5 + i
        )
        for i in range(5)
    ]

    # Clean 1:1 rectangular quads from 10-vert wrist to 10-vert mid-palm!
    for i in range(4):
        add_quad(bm, d_row[i + 1], d_row[i], MD[i], MD[i + 1])
        add_quad(bm, p_row[i], p_row[i + 1], MP[i + 1], MP[i])
    # Ulnar edge quad (pinky side)
    add_quad(bm, p_row[4], d_row[4], MD[4], MP[4])
    # Radial edge quad = PLANAR ZERO-WARP THUMB BASE!
    f_thumb_base = add_quad(bm, d_row[0], p_row[0], MP[0], MD[0])

    # Knuckle row (substantial ~4.0 cm thickness for heavy greatsword grip!)
    KD = [
        tag_v(
            bm.verts.new(hpt(0.021 + (0.004 if i in (1, 2) else 0.0), kn_f[i] * 0.98, kn_s_end[i])),
            l_reg, l_ring, l_col, REG_PALM, 1, i
        )
        for i in range(5)
    ]
    KP = [
        tag_v(
            bm.verts.new(hpt(-0.019, kn_f[i] * 0.98, kn_s_end[i] - 0.005)),
            l_reg, l_ring, l_col, REG_PALM, 1, 5 + i
        )
        for i in range(5)
    ]

    for i in range(4):
        add_quad(bm, MD[i + 1], MD[i], KD[i], KD[i + 1])
        add_quad(bm, MP[i], MP[i + 1], KP[i + 1], KP[i])
    add_quad(bm, MD[0], MP[0], KP[0], KD[0])
    add_quad(bm, MP[4], MD[4], KD[4], KP[4])

    knuckle_faces = [add_quad(bm, KD[i], KP[i], KP[i + 1], KD[i + 1]) for i in range(4)]
    bmesh.ops.inset_individual(bm, faces=knuckle_faces, thickness=0.0024, depth=0.0025)

    finger_specs = [
        ("index",  REG_INDEX,  0.043, 0.033, 0.026, 10.0, 18.0, 18.0,  0.006, 0.78),
        ("middle", REG_MIDDLE, 0.047, 0.036, 0.028, 12.0, 20.0, 20.0,  0.001, 0.78),
        ("ring",   REG_RING,   0.044, 0.033, 0.026, 14.0, 22.0, 20.0, -0.004, 0.76),
        ("pinky",  REG_PINKY,  0.036, 0.027, 0.022, 18.0, 24.0, 22.0, -0.009, 0.72),
    ]

    finger_joints = {}
    curl_axis = -h_fwd  # Right-hand rotation around -h_fwd curls +h_ax toward -h_out (palmar!)

    for f_kn, (fname, freg, l1, l2, l3, c1, c2, c3, fan_f, tip_s) in zip(knuckle_faces, finger_specs):
        base_c = sum((v.co for v in f_kn.verts), Vector()) / 4.0
        for ci, v in enumerate(f_kn.verts):
            tag_v(v, l_reg, l_ring, l_col, freg, 0, ci)
        pts = [base_c.copy()]

        cur_face = f_kn
        cum_curl = 0.0
        for s_idx, (slen, cdeg, taper) in enumerate(zip((l1, l2, l3), (c1, c2, c3), (0.94, 0.89, tip_s))):
            cum_curl += cdeg
            rot = Matrix.Rotation(math.radians(cum_curl), 3, curl_axis)
            step_dir = (rot @ h_ax).normalized() + (h_fwd * fan_f) * (0.25 if s_idx == 0 else 0.05)
            step_dir.normalize()

            cap_faces, new_verts, _ = extrude_clean_manifold(bm, [cur_face])
            center = sum((v.co for v in new_verts), Vector()) / len(new_verts)
            for ci, v in enumerate(new_verts):
                rel = v.co - center
                rel = Matrix.Rotation(math.radians(cdeg * 0.55), 3, curl_axis) @ rel
                v.co = center + rel * taper + step_dir * slen
                tag_v(v, l_reg, l_ring, l_col, freg, s_idx + 1, ci)
            cur_face = cap_faces[0]
            pts.append(sum((v.co for v in cur_face.verts), Vector()) / 4.0)
        finger_joints[fname] = pts

    # Stout Opposable Warrior Thumb (extruded from planar zero-warp f_thumb_base!)
    bmesh.ops.inset_individual(bm, faces=[f_thumb_base], thickness=0.0020, depth=0.004)
    f_thumb_base.normal_update()
    thumb_dir = (h_fwd * 0.56 + h_ax * 0.76 - h_out * 0.33).normalized()
    # Thumb dorsal faces outward-and-forward so curling around local -X opposes straight into fingers!
    t_dorsal = (h_out * 0.78 + h_fwd * 0.62)
    t_dorsal = (t_dorsal - thumb_dir * t_dorsal.dot(thumb_dir)).normalized()
    t_curl_ax = thumb_dir.cross(t_dorsal).normalized()

    tb_center = sum((v.co for v in f_thumb_base.verts), Vector()) / 4.0
    for ci, v in enumerate(f_thumb_base.verts):
        tag_v(v, l_reg, l_ring, l_col, REG_THUMB, 0, ci)
    thumb_pts = [tb_center.copy()]

    # Gentle progressive alignment across seg 0 & seg 1 -> ZERO twist warp (<25 deg vs 83.6 deg!)
    n0 = f_thumb_base.normal.copy()
    if n0.dot(h_fwd) < 0:
        n0 = -n0
    q_align0 = n0.rotation_difference(thumb_dir)
    q_s0 = Quaternion().slerp(q_align0, 0.32)
    q_s1 = Quaternion().slerp(q_align0, 0.40)

    cur_tface = f_thumb_base
    t_segs = [
        (0.036, 0.74, 0.76, 4.0),
        (0.031, 0.86, 0.86, 18.0),
        (0.025, 0.78, 0.78, 22.0),
    ]
    cum_tcurl = 0.0
    for s_idx, (slen, scale_o, scale_s, cdeg) in enumerate(t_segs):
        cum_tcurl += cdeg
        rot_t = Matrix.Rotation(math.radians(-cum_tcurl), 3, t_curl_ax)
        step_d = (rot_t @ thumb_dir).normalized()

        cap_faces, new_verts, _ = extrude_clean_manifold(bm, [cur_tface])
        cap = cap_faces[0]
        center = sum((v.co for v in new_verts), Vector()) / len(new_verts)
        if s_idx == 0:
            rot_step = q_s0.to_matrix()
        elif s_idx == 1:
            rot_step = (q_s1 @ Matrix.Rotation(math.radians(-cdeg * 0.5), 3, t_curl_ax).to_quaternion()).to_matrix()
        else:
            rot_step = Matrix.Rotation(math.radians(-cdeg * 0.65), 3, t_curl_ax)
        for ci, v in enumerate(new_verts):
            rel = v.co - center
            if s_idx == 0:
                c_o = rel.dot(h_out)
                c_s = rel.dot(h_ax)
                c_f = rel.dot(h_fwd)
                rel = h_out * (c_o * scale_o) + h_ax * (c_s * scale_s) + h_fwd * (c_f * 0.92)
                rel = rot_step @ rel
            else:
                rel = (rot_step @ rel) * scale_o
            v.co = center + rel + step_d * slen
            tag_v(v, l_reg, l_ring, l_col, REG_THUMB, s_idx + 1, ci)
        cur_tface = cap
        thumb_pts.append(sum((v.co for v in cap.verts), Vector()) / 4.0)
    finger_joints["thumb"] = thumb_pts

    hand_meta = {
        "wrist": h_orig.copy(),
        "knuckle_mid": hpt(0.0, 0.0, 0.106),
        "h_out": h_out.copy(),
        "h_fwd": h_fwd.copy(),
        "h_ax": h_ax.copy(),
        "thumb_dorsal": t_dorsal.copy(),
        "fingers": finger_joints,
    }
    return arm_rings, hand_meta


def build_leg_and_foot(bm, leg_socket, l_reg, l_ring, l_col):
    """
    10-Column Heavy Tank Legs + Sculpted Diamond Patella + Smooth Asymmetric
    Dual-Head Gastrocnemius Calves + Widened 10.7 deg Toe-Out Feet (3x2 grid toe):
      - Upper Thigh W=20.0 cm x D=24.9 cm (sweeping VL + VMO teardrop above knee!)
      - Crisp sculpted diamond patella bevel (cols 0,1,2 across l3..l5, NO beak!)
      - Smooth muscular asymmetric gastrocnemius curve (l6..l9, outer high / inner
        low with central calf cleft, ZERO spiky diamond in Front/Back!)
      - Widened forefoot & toe-box matching Front.png overlay, flat Z=0.0000 sole!
    """
    # 10 columns around leg matching leg_socket 1:1:
    #   0: front-inner (VMO / medial patella)   1: front center (quad / patella / shin)
    #   2: front-outer (VL / lateral patella)   3: outer (IT band / lateral gastroc)
    #   4: back-outer (hamstring / lat gastroc) 5: back-mid-outer (lat gastroc belly)
    #   6: back center (popliteal / Achilles)   7: back-inner (medial gastroc belly)
    #   8: inner-back (gracilis / med calf)     9: inner-front (adductor / sartorius)
    leg_angles = [
        -132.0,  # 0: front-inner
         -90.0,  # 1: front center (-Y)
         -48.0,  # 2: front-outer
          -6.0,  # 3: outer (+X)
          34.0,  # 4: back-outer
          66.0,  # 5: back-mid-outer
          90.0,  # 6: back center (+Y)
         116.0,  # 7: back-inner
         154.0,  # 8: inner-back (-X)
         192.0,  # 9: inner-front
    ]

    def make_leg_ring(ring_idx, cx, cy, z, r_out, r_in, r_fwd, r_bck, mods=None):
        mods = mods or {}
        verts = []
        for i, deg in enumerate(leg_angles):
            rad = math.radians(deg)
            ca, sa = math.cos(rad), math.sin(rad)
            bx = (r_out if ca >= 0 else r_in) * ca
            by = (r_bck if sa >= 0 else r_fwd) * sa
            dx, dy, dz = mods.get(i, (0.0, 0.0, 0.0))
            v = bm.verts.new((cx + bx + dx, cy + by + dy, z + dz))
            tag_v(v, l_reg, l_ring, l_col, REG_LEG, ring_idx, i)
            verts.append(v)
        return verts

    leg_rings = []
    # l0: Upper Thigh (W=20.2 cm, D=24.9 cm)
    leg_rings.append(make_leg_ring(
        0, cx=0.114, cy=-0.060, z=0.792,
        r_out=0.102, r_in=0.098, r_fwd=0.125, r_bck=0.124,
        mods={
            1: ( 0.000, -0.003, 0.000),
            2: ( 0.007, -0.004, 0.000),  # bold vastus lateralis sweep!
            3: ( 0.003, -0.004, 0.000),
            8: (-0.002,  0.000, 0.006),
            9: (-0.002,  0.000, 0.008),  # clean 1.4 cm thigh clearance
        }
    ))
    # l1: Mid Thigh (W=19.4 cm, D=23.6 cm)
    leg_rings.append(make_leg_ring(
        1, cx=0.126, cy=-0.054, z=0.700,
        r_out=0.099, r_in=0.095, r_fwd=0.118, r_bck=0.117,
        mods={
            1: ( 0.000, -0.003, 0.000),
            2: ( 0.008, -0.005, 0.000),  # sweeping vastus lateralis crest!
            3: ( 0.004, -0.003, 0.000),
            6: ( 0.000,  0.001, 0.000),
        }
    ))
    # l2: Lower Thigh / VMO Teardrop & VL Sweep above Knee!
    leg_rings.append(make_leg_ring(
        2, cx=0.141, cy=-0.048, z=0.608,
        r_out=0.086, r_in=0.085, r_fwd=0.104, r_bck=0.098,
        mods={
            0: (-0.007, -0.011, -0.012),  # iconic VMO teardrop dropping low above inner knee!
            1: ( 0.000, -0.005,  0.002),
            2: ( 0.007, -0.005,  0.006),  # VL sweep sitting slightly higher than VMO!
            3: ( 0.004, -0.002,  0.006),
            9: (-0.004, -0.003, -0.006),
        }
    ))
    # l3: UPPER KNEE LOOP (1 of 3) — Top Bevel of Sculpted Diamond Patella!
    leg_rings.append(make_leg_ring(
        3, cx=0.152, cy=-0.044, z=0.562,
        r_out=0.066, r_in=0.066, r_fwd=0.090, r_bck=0.089,
        mods={
            0: ( 0.003, -0.004, -0.005),  # medial patella top bevel
            1: ( 0.000, -0.007,  0.008),  # crisp top apex of patella diamond!
            2: (-0.003, -0.004, -0.005),  # lateral patella top bevel
            6: ( 0.000, -0.004,  0.000),
        }
    ))
    # l4: KNEE CENTER LOOP (2 of 3) — Chiseled Diamond Patella Shield (NO beak!)
    leg_rings.append(make_leg_ring(
        4, cx=0.1565, cy=-0.044, z=0.529,
        r_out=0.063, r_in=0.063, r_fwd=0.090, r_bck=0.092,
        mods={
            0: ( 0.006, -0.008,  0.000),  # crisp angled medial patella diamond facet!
            1: ( 0.000, -0.009,  0.000),  # patella center front (D=18.8 cm, no beak!)
            2: (-0.006, -0.008,  0.000),  # crisp angled lateral patella diamond facet!
            6: ( 0.000, -0.006,  0.000),  # popliteal hollow
        }
    ))
    # l5: LOWER KNEE LOOP (3 of 3) — Infrapatellar Undercut Shadow!
    leg_rings.append(make_leg_ring(
        5, cx=0.161, cy=-0.032, z=0.494,
        r_out=0.063, r_in=0.060, r_fwd=0.080, r_bck=0.085,
        mods={
            0: ( 0.002,  0.002, -0.003),
            1: ( 0.000,  0.006, -0.007),  # crisp downward-facing patella undercut!
            2: (-0.002,  0.002, -0.003),
            3: ( 0.004,  0.002,  0.000),
            6: ( 0.000,  0.003,  0.000),
        }
    ))
    # l6: UPPER CALF TRANSITION (smooth gradual curve -> ZERO spiky arrowhead!)
    leg_rings.append(make_leg_ring(
        6, cx=0.165, cy=-0.015, z=0.456,
        r_out=0.075, r_in=0.066, r_fwd=0.082, r_bck=0.082,
        mods={
            1: ( 0.000, -0.004,  0.000),  # crisp anterior tibial crest
            3: ( 0.005,  0.002,  0.004),  # smooth upper lateral gastroc flare
            4: ( 0.004,  0.005,  0.004),
            5: ( 0.002,  0.006,  0.002),
            6: ( 0.000,  0.003,  0.000),  # subtle dual-head cleft
            7: (-0.002,  0.004, -0.002),
        }
    ))
    # l7: UPPER-MID CALF — Smooth Lateral Gastrocnemius Peak (outer head higher, hugs Side.png!)
    leg_rings.append(make_leg_ring(
        7, cx=0.169, cy=-0.002, z=0.416,
        r_out=0.081, r_in=0.075, r_fwd=0.084, r_bck=0.090,
        mods={
            1: ( 0.000, -0.005,  0.000),  # anterior shin crest
            3: ( 0.004,  0.003,  0.005),  # broad smooth outer calf curve (NO spike!)
            4: ( 0.004,  0.008,  0.004),
            5: ( 0.002,  0.010,  0.002),  # lateral gastroc rear peak matching Side.png!
            6: ( 0.000,  0.006,  0.000),  # central gastrocnemius groove!
            7: (-0.003,  0.009, -0.003),  # medial head rising cleanly
            8: (-0.003,  0.004, -0.004),
        }
    ))
    # l8: MID-LOWER CALF — Smooth Medial Gastrocnemius Peak (inner head lower, hugs Side.png!)
    leg_rings.append(make_leg_ring(
        8, cx=0.173, cy=0.001, z=0.370,
        r_out=0.074, r_in=0.079, r_fwd=0.081, r_bck=0.087,
        mods={
            1: ( 0.000, -0.005,  0.000),
            3: ( 0.002,  0.002,  0.002),  # smooth rounding down on outer calf
            5: ( 0.001,  0.008,  0.000),
            6: ( 0.000,  0.006,  0.000),  # flowing into Achilles tendon
            7: (-0.004,  0.010, -0.004),  # full muscular lower medial gastroc curve!
            8: (-0.004,  0.005, -0.005),
        }
    ))
    # l9: Lower Calf / Soleus Taper into Achilles
    leg_rings.append(make_leg_ring(
        9, cx=0.176, cy=0.002, z=0.312,
        r_out=0.060, r_in=0.062, r_fwd=0.070, r_bck=0.071,
        mods={
            1: ( 0.000, -0.004, 0.000),
            6: ( 0.000,  0.005, 0.000),  # crisp Achilles tendon ridge!
            7: (-0.002,  0.003, 0.000),
        }
    ))
    # l10: Upper Ankle / Achilles Tendon
    leg_rings.append(make_leg_ring(
        10, cx=0.179, cy=0.004, z=0.244,
        r_out=0.049, r_in=0.049, r_fwd=0.062, r_bck=0.064,
        mods={1: (0.000, -0.003, 0.000), 6: (0.000, 0.004, 0.000)}
    ))
    # l11: Supramalleolar Ankle
    leg_rings.append(make_leg_ring(
        11, cx=0.181, cy=0.004, z=0.198,
        r_out=0.048, r_in=0.048, r_fwd=0.060, r_bck=0.062,
    ))
    # l12: Ankle Joint / Malleoli (W=9.8 cm, D=12.8 cm, Z=0.175)
    leg_rings.append(make_leg_ring(
        12, cx=0.182, cy=0.004, z=0.175,
        r_out=0.049, r_in=0.049, r_fwd=0.064, r_bck=0.064,
        mods={3: (0.003, 0.003, -0.006), 8: (-0.003, -0.003, 0.004)}
    ))

    # l13: Ankle Collar (pre-rotated 5.35 deg toward 10.7 deg foot axis -> ZERO ankle warp!)
    toe_rad = math.radians(10.7)
    foot_pivot = Vector((0.182, 0.004, 0.0))
    rz_half = Matrix.Rotation(toe_rad * 0.5, 3, "Z")
    rz_foot = Matrix.Rotation(toe_rad, 3, "Z")

    def fpt(lx, ly, z, rot_m=rz_foot):
        v = rot_m @ Vector((lx, ly, 0.0))
        return Vector((foot_pivot.x + v.x, foot_pivot.y + v.y, z))

    # 10-vert ankle collar ordered cleanly matching leg cols 0..9:
    l13_spec = [
        (-0.032, -0.050, 0.122),  # 0: front-inner
        ( 0.000, -0.068, 0.120),  # 1: front center
        ( 0.032, -0.050, 0.122),  # 2: front-outer
        ( 0.048, -0.006, 0.118),  # 3: outer
        ( 0.042,  0.036, 0.116),  # 4: back-outer
        ( 0.022,  0.060, 0.116),  # 5: back-mid-outer
        ( 0.000,  0.068, 0.116),  # 6: back center (Achilles)
        (-0.022,  0.060, 0.116),  # 7: back-inner
        (-0.044,  0.024, 0.117),  # 8: inner-back
        (-0.046, -0.018, 0.119),  # 9: inner-front
    ]
    leg_rings.append([
        tag_v(bm.verts.new(fpt(lx, ly, z, rz_half)), l_reg, l_ring, l_col, REG_LEG, 13, i)
        for i, (lx, ly, z) in enumerate(l13_spec)
    ])

    # 10-Vert Widened Heroic Wedge Foot (matches Front.png forefoot width, flat Z=0.0000!)
    # Column order: 0,1,2 top-instep; 3 outer-upper; 4 outer-sole; 5,6,7 bottom-sole;
    #               8 inner-sole; 9 inner-upper!
    foot_ring_specs = [
        # f0: Instep Top & Heel Upper (smooth low-warp descent from l13!)
        [
            (-0.034, -0.074, 0.094),  # 0: instep inner
            ( 0.000, -0.088, 0.098),  # 1: instep ridge
            ( 0.036, -0.072, 0.090),  # 2: instep outer
            ( 0.052, -0.012, 0.060),  # 3: outer ankle-side
            ( 0.046,  0.038, 0.040),  # 4: outer heel upper
            ( 0.024,  0.062, 0.038),  # 5: rear-outer heel
            ( 0.000,  0.070, 0.038),  # 6: heel back center
            (-0.024,  0.062, 0.038),  # 7: rear-inner heel
            (-0.044,  0.026, 0.044),  # 8: inner heel upper
            (-0.048, -0.024, 0.064),  # 9: inner arch upper
        ],
        # f1: Midfoot Arch & Heel Sole Planted Flat at Z = 0.0000
        [
            (-0.040, -0.120, 0.074),  # 0: midfoot inner top
            ( 0.000, -0.130, 0.080),  # 1: midfoot top crest
            ( 0.044, -0.114, 0.066),  # 2: midfoot outer top
            ( 0.062, -0.056, 0.026),  # 3: outer midfoot edge
            ( 0.050,  0.026, 0.000),  # 4: outer heel sole
            ( 0.026,  0.054, 0.000),  # 5: back-outer heel sole
            ( 0.000,  0.062, 0.000),  # 6: back-center heel sole
            (-0.024,  0.054, 0.000),  # 7: back-inner heel sole
            (-0.044,  0.018, 0.000),  # 8: inner heel sole
            (-0.052, -0.054, 0.028),  # 9: inner arch side
        ],
        # f2: WIDENED Ball of Foot / Metatarsal Pad (W = 14.6 cm matching Front.png!)
        [
            (-0.044, -0.176, 0.048),  # 0: inner forefoot top
            (-0.004, -0.184, 0.054),  # 1: center forefoot top
            ( 0.048, -0.166, 0.042),  # 2: outer forefoot top
            ( 0.075, -0.150, 0.022),  # 3: widened lateral ball edge!
            ( 0.068, -0.146, 0.000),  # 4: lateral ball sole
            ( 0.026, -0.152, 0.000),  # 5: mid-outer sole
            (-0.004, -0.156, 0.000),  # 6: center ball sole
            (-0.042, -0.156, 0.000),  # 7: mid-inner sole
            (-0.062, -0.156, 0.006),  # 8: smooth transition toward inner toe-mid (low warp!)
            (-0.068, -0.156, 0.024),  # 9: widened medial ball edge!
        ],
        # f3: WIDENED Squared Heroic Toe-Box (Length = 30.2 cm, planar 3x2 cap, flat Z = 0.0000!)
        [
            (-0.042, -0.228, 0.030),  # 0: big-toe top
            (-0.004, -0.233, 0.032),  # 1: mid-toe top
            ( 0.042, -0.220, 0.026),  # 2: outer-toe top
            ( 0.061, -0.212, 0.013),  # 3: outer-toe mid-front
            ( 0.055, -0.211, 0.000),  # 4: outer-toe sole
            ( 0.022, -0.223, 0.000),  # 5: sole outer-mid
            (-0.006, -0.233, 0.000),  # 6: sole center
            (-0.042, -0.228, 0.000),  # 7: inner-toe sole
            (-0.054, -0.224, 0.011),  # 8: inner-toe mid-front (keeps 3x2 cap <18 deg warp!)
            (-0.052, -0.224, 0.023),  # 9: inner-toe upper corner
        ],
    ]
    foot_rings = []
    for fr_idx, ring in enumerate(foot_ring_specs):
        foot_rings.append([
            tag_v(bm.verts.new(fpt(lx, ly, z)), l_reg, l_ring, l_col, REG_FOOT, fr_idx, i)
            for i, (lx, ly, z) in enumerate(ring)
        ])

    all_leg_loops = [leg_socket] + leg_rings + foot_rings
    for r in range(len(all_leg_loops) - 1):
        loop0, loop1 = all_leg_loops[r], all_leg_loops[r + 1]
        for i in range(10):
            j = (i + 1) % 10
            add_quad(bm, loop0[i], loop0[j], loop1[j], loop1[i])

    # Ultra-Clean 3x2 Quad Grid Cap for 10-Vert Squared Toe-Box (6 planar quads, <15 deg warp!)
    # Grid boundary:
    #   Top (3 edges):    tr[9] - tr[0] - tr[1] - tr[2]
    #   Outer (2 edges):  tr[2] - tr[3] - tr[4]
    #   Bottom (3 edges): tr[4] - tr[5] - tr[6] - tr[7]
    #   Inner (2 edges):  tr[7] - tr[8] - tr[9]
    #   Interior (2 verts): tm_in, tm_out
    tr = foot_rings[-1]
    tm_in = tag_v(bm.verts.new(fpt(-0.024, -0.232, 0.015)), l_reg, l_ring, l_col, REG_FOOT, 4, 0)
    tm_out = tag_v(bm.verts.new(fpt(0.018, -0.225, 0.014)), l_reg, l_ring, l_col, REG_FOOT, 4, 1)

    add_quad(bm, tr[9], tr[0], tm_in, tr[8])
    add_quad(bm, tr[0], tr[1], tm_out, tm_in)
    add_quad(bm, tr[1], tr[2], tr[3], tm_out)
    add_quad(bm, tr[8], tm_in, tr[6], tr[7])
    add_quad(bm, tm_in, tm_out, tr[5], tr[6])
    add_quad(bm, tm_out, tr[3], tr[4], tr[5])

    foot_meta = {
        "ankle": Vector((0.182, 0.004, 0.175)),
        "ball": fpt(0.0, -0.154, 0.032),
        "toe": fpt(-0.004, -0.234, 0.018),
    }
    return leg_rings, foot_rings, foot_meta


def mirror_and_weld_bmesh(bm, l_side):
    """
    Mirror +X half across X=0 cleanly.
    l_side: +1 for Left (+X), -1 for Right (-X), 0 for Centerline (X=0).
    """
    for v in bm.verts:
        if abs(v.co.x) < 1e-4:
            v.co.x = 0.0
            v[l_side] = 0
        else:
            v[l_side] = 1

    sym_faces = [f for f in bm.faces if all(abs(v.co.x) < 1e-4 for v in f.verts)]
    if sym_faces:
        bmesh.ops.delete(bm, geom=sym_faces, context="FACES_ONLY")
    loose_e = [e for e in bm.edges if len(e.link_faces) == 0]
    if loose_e:
        bmesh.ops.delete(bm, geom=loose_e, context="EDGES_FACES")
    loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")

    geom_orig = list(bm.verts) + list(bm.edges) + list(bm.faces)
    ret = bmesh.ops.duplicate(bm, geom=geom_orig)
    dup_verts = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMVert)]
    for v in dup_verts:
        v.co.x = -v.co.x
        if abs(v.co.x) < 1e-4:
            v[l_side] = 0
        else:
            v[l_side] = -1

    dup_faces = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMFace)]
    bmesh.ops.reverse_faces(bm, faces=dup_faces)

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0005)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))


# =============================================================================
# 3. BULLETPROOF ANATOMICAL UV SEAMS & UNWRAPPING (0 OVERLAPS, 0 ZERO-AREA!)
# =============================================================================
def unwrap_clean_uvs(obj, v_meta, hand_meta):
    """
    Marks complete topological UV seams on EVERY closed limb/extremity so
    ANGLE_BASED unwrap unfolds EVERY island cleanly without overlap or collapse.
    """
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    h_out_L = hand_meta["h_out"]
    t_dorsal_L = hand_meta["thumb_dorsal"]
    finger_regs = {REG_THUMB, REG_INDEX, REG_MIDDLE, REG_RING, REG_PINKY}

    def is_dorsal_hand_vert(v, reg):
        p = Vector((abs(v.co.x), v.co.y, v.co.z))
        if reg == REG_THUMB:
            pts = hand_meta["fingers"]["thumb"]
            ring_i = v_meta[v.index][1]
            c = pts[min(max(ring_i, 0), len(pts) - 1)]
            return (p - c).dot(t_dorsal_L) >= 0.0
        if reg in (REG_INDEX, REG_MIDDLE, REG_RING, REG_PINKY):
            fname = {
                REG_INDEX: "index",
                REG_MIDDLE: "middle",
                REG_RING: "ring",
                REG_PINKY: "pinky",
            }[reg]
            pts = hand_meta["fingers"][fname]
            ring_i = v_meta[v.index][1]
            c = pts[min(max(ring_i, 0), len(pts) - 1)]
            return (p - c).dot(h_out_L) >= 0.0
        col_i = v_meta[v.index][2]
        return col_i in (0, 1, 2, 3, 4)

    hand_face_side = {}
    for f in bm.faces:
        regs = {v_meta[v.index][0] for v in f.verts}
        if regs & (finger_regs | {REG_PALM}):
            side_sign = 1.0 if f.calc_center_median().x >= 0 else -1.0
            n_mir = Vector((f.normal.x * side_sign, f.normal.y, f.normal.z))
            if REG_THUMB in regs:
                hand_face_side[f.index] = 1 if n_mir.dot(t_dorsal_L) >= 0.0 else -1
            else:
                d_votes = sum(
                    1 if is_dorsal_hand_vert(v, v_meta[v.index][0]) else -1 for v in f.verts
                )
                if d_votes != 0:
                    hand_face_side[f.index] = 1 if d_votes > 0 else -1
                else:
                    hand_face_side[f.index] = 1 if n_mir.dot(h_out_L) >= 0.0 else -1

    foot_face_bottom = {}
    for f in bm.faces:
        if any(v_meta[v.index][0] == REG_FOOT for v in f.verts):
            c = f.calc_center_median()
            foot_face_bottom[f.index] = (f.normal.z < -0.45) or (
                c.z < 0.008 and f.normal.z < 0.1
            )

    for e in bm.edges:
        e.seam = False
        v0, v1 = e.verts[0], e.verts[1]
        r0, ring0, col0, s0 = v_meta[v0.index]
        r1, ring1, col1, s1 = v_meta[v1.index]

        # 1) Back centerline seam along torso, neck, and head up over crown + crotch
        if s0 == 0 and s1 == 0:
            if v0.co.y > 0.01 and v1.co.y > 0.01:
                e.seam = True
            elif (
                r0 == REG_HEAD
                and r1 == REG_HEAD
                and v0.co.z > 1.845
                and v1.co.z > 1.845
                and v0.co.y > -0.045
                and v1.co.y > -0.045
            ):
                e.seam = True
            elif r0 == REG_TORSO and r1 == REG_TORSO and v0.co.z < 0.87 and v1.co.z < 0.87:
                e.seam = True

        # 2) Neck base loop seam
        if r0 == REG_NECK and r1 == REG_NECK and ring0 == 0 and ring1 == 0:
            e.seam = True

        # 3) Shoulder & wrist seam loops + inner arm seam (10-col arm: inner=col 5, wrist=ring 14)
        if r0 == REG_ARM and r1 == REG_ARM and ring0 == ring1 and ring0 in (0, 14):
            e.seam = True
        if r0 == REG_ARM and r1 == REG_ARM and col0 == 5 and col1 == 5:
            e.seam = True

        # 4) Hand & 5-Finger Clamshell Seam + thumb-base loop
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if f0.index in hand_face_side and f1.index in hand_face_side:
                if hand_face_side[f0.index] != hand_face_side[f1.index]:
                    e.seam = True
            if r0 == REG_THUMB and r1 == REG_THUMB and ring0 == 0 and ring1 == 0:
                e.seam = True

        # 5) Hip & ankle seam loops + inner leg seam (10-col leg: inner=col 8, collar=ring 13)
        if r0 == REG_LEG and r1 == REG_LEG and ring0 == ring1 and ring0 in (0, 13):
            e.seam = True
        if r0 == REG_LEG and r1 == REG_LEG and col0 == 8 and col1 == 8:
            e.seam = True

        # 6) Foot sole perimeter seam + heel back vertical seam (col 6)
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if f0.index in foot_face_bottom and f1.index in foot_face_bottom:
                if foot_face_bottom[f0.index] != foot_face_bottom[f1.index]:
                    e.seam = True
        if r0 == REG_FOOT and r1 == REG_FOOT and col0 == 6 and col1 == 6:
            e.seam = True

    bmesh.update_edit_mesh(obj.data)
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.015)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.018, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


# =============================================================================
# 4. MODEL M9 BIOMECHANICAL GLB-SAFE ARMATURE (65 BONES, ZERO GIMBAL LOCK!)
# =============================================================================
def build_armature(base_col, hand_meta, foot_meta):
    arm_data = bpy.data.armatures.new(RIG_NAME)
    arm_obj = bpy.data.objects.new(RIG_NAME, arm_data)
    base_col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, deform=True, roll_target_z=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.use_deform = deform
        if parent is not None:
            b.parent = eb[parent] if isinstance(parent, str) else parent
            b.use_connect = connect
        if roll_target_z is not None:
            b.align_roll(Vector(roll_target_z))
        return b

    # --- Core Spine ---
    add_bone("root",     (0.0,  0.000, 0.000), (0.0, -0.220, 0.000), None,       deform=False)
    add_bone("pelvis",   (0.0, -0.020, 0.915), (0.0, -0.020, 1.045), "root",     roll_target_z=(0, -1, 0))
    add_bone("spine_01", (0.0, -0.020, 1.045), (0.0, -0.020, 1.165), "pelvis",   roll_target_z=(0, -1, 0), connect=True)
    add_bone("spine_02", (0.0, -0.020, 1.165), (0.0, -0.020, 1.310), "spine_01", roll_target_z=(0, -1, 0), connect=True)
    add_bone("spine_03", (0.0, -0.020, 1.310), (0.0, -0.020, 1.505), "spine_02", roll_target_z=(0, -1, 0), connect=True)
    add_bone("neck_01",  (0.0, -0.014, 1.540), (0.0, -0.018, 1.652), "spine_03", roll_target_z=(0, -1, 0))
    add_bone("head",     (0.0, -0.018, 1.652), (0.0, -0.042, 1.884), "neck_01",  roll_target_z=(0, -1, 0), connect=True)

    def mir(v, sx):
        return Vector((v[0] * sx, v[1], v[2]))

    p_sh_L = Vector((0.238, -0.020, 1.466))
    p_el_L = Vector((0.320, -0.018, 1.191))
    p_wr_L = hand_meta["wrist"]
    p_kn_L = hand_meta["knuckle_mid"]

    p_hip_L = Vector((0.105, -0.032, 0.910))
    p_kne_L = Vector((0.1565, -0.044, 0.529))
    p_ank_L = foot_meta["ankle"]
    p_bal_L = foot_meta["ball"]
    p_toe_L = foot_meta["toe"]

    for sfx, sx in [(".L", 1.0), (".R", -1.0)]:
        p_sh = mir(p_sh_L, sx)
        p_el = mir(p_el_L, sx)
        p_wr = mir(p_wr_L, sx)
        p_kn = mir(p_kn_L, sx)

        add_bone(f"clavicle{sfx}", mir((0.042, -0.024, 1.492), sx), p_sh, "spine_03", roll_target_z=(0, -1, 0))
        add_bone(f"upperarm{sfx}", p_sh, p_el, f"clavicle{sfx}", roll_target_z=(0, -1, 0))
        add_bone(f"lowerarm{sfx}", p_el, p_wr, f"upperarm{sfx}", roll_target_z=(0, -1, 0), connect=True)

        # Model M9 2-Bone Distributed Forearm Twist (42% mid + 80% distal -> ~94.2% retention!)
        p_tw1 = p_el.lerp(p_wr, 0.34)
        p_tw2 = p_el.lerp(p_wr, 0.67)
        add_bone(f"lowerarm_twist_mid{sfx}", p_tw1, p_tw2, f"lowerarm{sfx}", roll_target_z=(0, -1, 0))
        add_bone(f"lowerarm_twist_01{sfx}",  p_tw2, p_wr,  f"lowerarm{sfx}", roll_target_z=(0, -1, 0))

        # Model M9 Posterior-Only COR_Elbow (distributed over 2-col planar olecranon!)
        add_bone(f"COR_Elbow{sfx}", p_el, p_el + Vector((0.0, 0.065, 0.0)), f"upperarm{sfx}", roll_target_z=(0, 0, -1))

        # COR_Wrist (child of lowerarm_twist_01, pure POSE-space Quaternion SLERP!)
        add_bone(
            f"COR_Wrist{sfx}", p_wr, p_wr + (p_kn - p_wr).normalized() * 0.045,
            f"lowerarm_twist_01{sfx}", roll_target_z=(0, -1, 0)
        )

        # Hand
        add_bone(f"hand{sfx}", p_wr, p_kn, f"lowerarm{sfx}", roll_target_z=(0, -1, 0))

        # 15 Finger Bones with exact anatomical curl axes (local -X curls into palm on .L & .R!)
        h_out_s = mir(hand_meta["h_out"], sx)
        t_dorsal_s = mir(hand_meta["thumb_dorsal"], sx)
        for fname, pts_L in hand_meta["fingers"].items():
            pts = [mir(p, sx) for p in pts_L]
            parent_b = f"hand{sfx}"
            roll_z = t_dorsal_s if fname == "thumb" else h_out_s
            for seg_i in range(3):
                bname = f"{fname}_0{seg_i + 1}{sfx}"
                add_bone(
                    bname, pts[seg_i], pts[seg_i + 1], parent_b,
                    roll_target_z=roll_z, connect=(seg_i > 0)
                )
                parent_b = bname

        # --- Legs ---
        p_hip = mir(p_hip_L, sx)
        p_kne = mir(p_kne_L, sx)
        p_ank = mir(p_ank_L, sx)
        p_bal = mir(p_bal_L, sx)
        p_toe = mir(p_toe_L, sx)

        add_bone(f"thigh{sfx}", p_hip, p_kne, "pelvis", roll_target_z=(0, -1, 0))
        add_bone(f"calf{sfx}",  p_kne, p_ank, f"thigh{sfx}", roll_target_z=(0, -1, 0), connect=True)
        add_bone(f"foot{sfx}",  p_ank, p_bal, f"calf{sfx}",  roll_target_z=(0, 0, 1), connect=True)
        add_bone(f"toe{sfx}",   p_bal, p_toe, f"foot{sfx}",  roll_target_z=(0, 0, 1), connect=True)

        # COR_Knee (anterior patella volume preservation)
        add_bone(f"COR_Knee{sfx}", p_kne, p_kne + Vector((0.0, -0.075, 0.0)), f"thigh{sfx}", roll_target_z=(0, 0, 1))
        # COR_Glute (posterior glute preservation across 2-ring rounded glutes!)
        p_gl = mir((0.105, 0.055, 0.942), sx)
        add_bone(f"COR_Glute{sfx}", p_gl, p_gl + Vector((0.0, 0.065, -0.020)), "pelvis", roll_target_z=(0, 0, -1))

    # --- Pose Mode Constraints (Bulletproof Gimbal-Free Model M9 Automations!) ---
    bpy.ops.object.mode_set(mode="POSE")
    pb = arm_obj.pose.bones

    for sfx in [".L", ".R"]:
        # 1) Model M9 2-Bone Forearm Twist with YXZ Euler Order (0.0 deg gimbal error!)
        for bname, infl in [(f"lowerarm_twist_mid{sfx}", 0.42), (f"lowerarm_twist_01{sfx}", 0.80)]:
            c = pb[bname].constraints.new("COPY_ROTATION")
            c.name = "M9_ForearmTwist"
            c.target = arm_obj
            c.subtarget = f"hand{sfx}"
            c.euler_order = "YXZ"
            c.use_x = False
            c.use_y = True
            c.use_z = False
            c.owner_space = "LOCAL"
            c.target_space = "LOCAL"
            c.influence = infl

        # 2) Model M9 Posterior-Only COR_Elbow (HalfRot 50% + calibrated PushOut +3.8 mm -> crisp 3-plane!)
        ce = pb[f"COR_Elbow{sfx}"]
        c_rot = ce.constraints.new("COPY_ROTATION")
        c_rot.name = "M9_Elbow_HalfRot"
        c_rot.target = arm_obj
        c_rot.subtarget = f"lowerarm{sfx}"
        c_rot.euler_order = "XYZ"
        c_rot.use_x = True
        c_rot.use_y = False
        c_rot.use_z = False
        c_rot.owner_space = "LOCAL"
        c_rot.target_space = "LOCAL"
        c_rot.influence = 0.50

        c_push = ce.constraints.new("TRANSFORM")
        c_push.name = "M9_Elbow_PostPushOut"
        c_push.target = arm_obj
        c_push.subtarget = f"lowerarm{sfx}"
        c_push.owner_space = "LOCAL"
        c_push.target_space = "LOCAL"
        c_push.map_from = "ROTATION"
        c_push.from_min_x_rot = math.radians(10.0)
        c_push.from_max_x_rot = math.radians(110.0)
        c_push.map_to = "LOCATION"
        c_push.map_to_y_from = "X"
        c_push.to_min_y = 0.0
        c_push.to_max_y = 0.0038
        c_push.use_motion_extrapolate = False

        # 3) COR_Wrist — PURE QUATERNION SLERP halfway from lowerarm_twist_01 to hand!
        cw = pb[f"COR_Wrist{sfx}"]
        c_wr = cw.constraints.new("COPY_ROTATION")
        c_wr.name = "M9_Wrist_QuatSLERP"
        c_wr.target = arm_obj
        c_wr.subtarget = f"hand{sfx}"
        c_wr.use_x = True
        c_wr.use_y = True
        c_wr.use_z = True
        c_wr.owner_space = "POSE"
        c_wr.target_space = "POSE"
        c_wr.influence = 0.50

        # 4) COR_Knee (50% knee bend + anterior patella preservation +7 mm!)
        ck = pb[f"COR_Knee{sfx}"]
        c_kr = ck.constraints.new("COPY_ROTATION")
        c_kr.name = "M9_Knee_HalfRot"
        c_kr.target = arm_obj
        c_kr.subtarget = f"calf{sfx}"
        c_kr.euler_order = "XYZ"
        c_kr.use_x = True
        c_kr.use_y = False
        c_kr.use_z = False
        c_kr.owner_space = "LOCAL"
        c_kr.target_space = "LOCAL"
        c_kr.influence = 0.50

        c_kp = ck.constraints.new("TRANSFORM")
        c_kp.name = "M9_Knee_PatellaPushOut"
        c_kp.target = arm_obj
        c_kp.subtarget = f"calf{sfx}"
        c_kp.owner_space = "LOCAL"
        c_kp.target_space = "LOCAL"
        c_kp.map_from = "ROTATION"
        c_kp.from_min_x_rot = math.radians(-125.0)
        c_kp.from_max_x_rot = math.radians(-10.0)
        c_kp.map_to = "LOCATION"
        c_kp.map_to_y_from = "X"
        c_kp.to_min_y = 0.0070
        c_kp.to_max_y = 0.0
        c_kp.use_motion_extrapolate = False

        # 5) COR_Glute (35% thigh flexion)
        cg = pb[f"COR_Glute{sfx}"]
        c_gr = cg.constraints.new("COPY_ROTATION")
        c_gr.name = "M9_Glute_Follow"
        c_gr.target = arm_obj
        c_gr.subtarget = f"thigh{sfx}"
        c_gr.euler_order = "XYZ"
        c_gr.use_x = True
        c_gr.use_y = False
        c_gr.use_z = False
        c_gr.owner_space = "LOCAL"
        c_gr.target_space = "LOCAL"
        c_gr.influence = 0.35

    bpy.ops.object.mode_set(mode="OBJECT")
    arm_obj.display_type = "WIRE"
    arm_data.display_type = "OCTAHEDRAL"
    arm_obj.show_in_front = True
    return arm_obj


# =============================================================================
# 5. PURE-LBS-FRIENDLY TOPOLOGY-ISOLATED WEIGHTING (STRICT <= 4 WEIGHTS/VERT!)
# =============================================================================
def assign_anatomical_weights(obj, arm_obj, v_meta):
    """
    Topology-isolated analytical skin weights strictly <= 4 deform bones/vert:
      - Smooth shoulder/pec/lat/clavicle falloff across torso r7..r12 & arm a0..a2
      - Wide S-curve anterior elbow ramp (a5..a9) + strictly posterior-only
        COR_Elbow distributed over 2-col planar olecranon (a7 cols 7,8)
      - Smooth knee/popliteal ramp (l2..l6) + anterior-only COR_Knee
      - Pairwise forearm twist (lowerarm -> twist_mid -> twist_01) + COR_Wrist
      - 100% isolated per-finger & per-leg weights (0.000 cross-bleed!)
    """
    obj.vertex_groups.clear()
    vg_map = {}
    for b in arm_obj.data.bones:
        if b.use_deform:
            vg_map[b.name] = obj.vertex_groups.new(name=b.name)

    vg_crease = obj.vertex_groups.new(name="Mask_InnerCrease_Smooth")
    mesh = obj.data
    deform_names = set(vg_map.keys())

    for v in mesh.vertices:
        idx = v.index
        co = v.co
        reg, ring_i, col_i, side = v_meta[idx]
        sfx = ".L" if side >= 0 else ".R"
        ax = abs(co.x)
        w = {}
        crease_w = 0.0

        if reg == REG_HEAD:
            if ring_i == 0 and co.y > -0.10:
                t = smoothstep(1.64, 1.69, co.z)
                w["head"] = 0.35 + 0.65 * t
                w["neck_01"] = 1.0 - w["head"]
            else:
                w["head"] = 1.0

        elif reg == REG_NECK:
            t = smoothstep(1.56, 1.66, co.z)
            if t < 0.45:
                k = t / 0.45
                w["spine_03"] = 1.0 - k
                w["neck_01"] = k
            else:
                k = (t - 0.45) / 0.55
                w["neck_01"] = 1.0 - k * 0.45
                w["head"] = k * 0.45

        elif reg == REG_TORSO:
            z = co.z
            if ring_i in (-1, 0, 1, 2):
                if (ring_i == 0 and side != 0 and col_i in (1, 2, 3, 4, 5, 6, 7, 8)) or (
                    ring_i == -1 and side != 0
                ):
                    w["pelvis"] = 0.64
                    w[f"thigh{sfx}"] = 0.36
                else:
                    w["pelvis"] = 1.0
                if ring_i in (0, 1, 2) and col_i in (6, 7, 8) and side != 0:
                    gw = 0.38 if (ring_i in (1, 2) and col_i in (7, 8)) else 0.22
                    for k in list(w.keys()):
                        w[k] *= (1.0 - gw)
                    w[f"COR_Glute{sfx}"] = gw
            elif z < 1.15:
                t = smoothstep(0.99, 1.14, z)
                w["pelvis"] = 1.0 - t
                w["spine_01"] = t
            elif z < 1.29:
                t = smoothstep(1.14, 1.28, z)
                w["spine_01"] = 1.0 - t
                w["spine_02"] = t
            elif ring_i in (7, 8, 9, 10):
                t = smoothstep(1.28, 1.44, z)
                w["spine_02"] = 1.0 - t
                w["spine_03"] = t
                if side != 0:
                    if ring_i in (8, 9, 10) and col_i in (3, 4, 5):
                        if ring_i == 8 and col_i == 4:
                            w = {"spine_03": 0.45, f"clavicle{sfx}": 0.25, f"upperarm{sfx}": 0.30}
                            crease_w = 0.60
                        elif ring_i == 10:
                            w = {"spine_03": 0.24, f"clavicle{sfx}": 0.42, f"upperarm{sfx}": 0.34}
                        else:
                            w = {"spine_03": 0.34, f"clavicle{sfx}": 0.36, f"upperarm{sfx}": 0.30}
                            if ring_i == 8:
                                crease_w = 0.35
                    elif ring_i == 7 and col_i in (3, 4, 5):
                        w = {
                            "spine_02": 0.25,
                            "spine_03": 0.55,
                            f"clavicle{sfx}": 0.12,
                            f"upperarm{sfx}": 0.08,
                        }
                    elif ring_i in (8, 9, 10) and col_i in (2, 6):
                        w = {"spine_03": 0.82, f"clavicle{sfx}": 0.18}
            else:
                # Upper chest / curved clavicle / trapezius hood (r11..r12)
                if side != 0 and ax > 0.075:
                    tc = smoothstep(0.075, 0.220, ax)
                    if ring_i == 11 and col_i in (3, 4, 5):
                        w = {"spine_03": 0.16, f"clavicle{sfx}": 0.46, f"upperarm{sfx}": 0.38}
                    else:
                        w["spine_03"] = 1.0 - tc * 0.80
                        w[f"clavicle{sfx}"] = tc * 0.80
                else:
                    tn = smoothstep(1.520, 1.570, z)
                    w["spine_03"] = 1.0 - tn * 0.38
                    w["neck_01"] = tn * 0.38

        elif reg == REG_ARM:
            if ring_i == 0:
                if col_i == 5:
                    w["spine_03"] = 0.14
                    w[f"clavicle{sfx}"] = 0.26
                    w[f"upperarm{sfx}"] = 0.60
                    crease_w = 0.55
                else:
                    w[f"clavicle{sfx}"] = 0.28
                    w[f"upperarm{sfx}"] = 0.72
            elif ring_i == 1:
                w[f"clavicle{sfx}"] = 0.12
                w[f"upperarm{sfx}"] = 0.88
            elif ring_i in (2, 3, 4):
                w[f"upperarm{sfx}"] = 1.0
            elif ring_i == 5:
                # Subtle anterior pre-elbow ramp for smooth pure-LBS deep flexion
                if col_i in (1, 2, 3, 4):
                    w[f"upperarm{sfx}"] = 0.92
                    w[f"lowerarm{sfx}"] = 0.08
                    if col_i in (2, 3):
                        crease_w = 0.22
                else:
                    w[f"upperarm{sfx}"] = 1.0
            elif ring_i in (6, 7, 8):
                is_anterior = col_i in (1, 2, 3, 4)
                is_posterior = col_i in (6, 7, 8, 9)
                if ring_i == 6:
                    u_w = 0.74 if is_anterior else 0.88
                elif ring_i == 7:
                    u_w = 0.50
                else:
                    u_w = 0.26 if is_anterior else 0.12

                w[f"upperarm{sfx}"] = u_w
                w[f"lowerarm{sfx}"] = 1.0 - u_w

                # STRICTLY POSTERIOR-ONLY COR_Elbow distributed across 2-col planar olecranon!
                if is_posterior:
                    if ring_i == 7:
                        cor_w = 0.36 if col_i in (7, 8) else 0.20
                    else:
                        cor_w = 0.16 if col_i in (7, 8) else 0.10
                    w[f"upperarm{sfx}"] *= (1.0 - cor_w)
                    w[f"lowerarm{sfx}"] *= (1.0 - cor_w)
                    w[f"COR_Elbow{sfx}"] = cor_w
                if col_i in (2, 3):
                    crease_w = 0.65 if ring_i == 7 else 0.35
                elif col_i in (1, 4) and ring_i == 7:
                    crease_w = 0.30
            else:
                # Rings 9..14: Pairwise 2-Bone Forearm Twist Partitioning!
                t_fa = (ring_i - 8.5) / 5.5
                if t_fa < 0.48:
                    k = smoothstep(0.05, 0.48, t_fa)
                    w[f"lowerarm{sfx}"] = 1.0 - k
                    w[f"lowerarm_twist_mid{sfx}"] = k
                else:
                    k = smoothstep(0.48, 0.92, t_fa)
                    w[f"lowerarm_twist_mid{sfx}"] = 1.0 - k
                    w[f"lowerarm_twist_01{sfx}"] = k

                if ring_i == 9 and col_i in (1, 2, 3, 4):
                    for b in list(w.keys()):
                        w[b] *= 0.93
                    w[f"upperarm{sfx}"] = 0.07

                # Full circumferential COR_Wrist on rings 13..14 (0.0 on fingers/thumb!)
                if ring_i == 13:
                    cw = 0.28
                    for b in list(w.keys()):
                        w[b] *= (1.0 - cw)
                    w[f"COR_Wrist{sfx}"] = cw
                elif ring_i == 14:
                    w = {
                        f"lowerarm_twist_01{sfx}": 0.26,
                        f"COR_Wrist{sfx}": 0.48,
                        f"hand{sfx}": 0.26,
                    }

        elif reg == REG_PALM:
            if ring_i == 0:
                w[f"hand{sfx}"] = 0.88
                w[f"COR_Wrist{sfx}"] = 0.12
            else:
                w[f"hand{sfx}"] = 1.0

        elif reg in (REG_THUMB, REG_INDEX, REG_MIDDLE, REG_RING, REG_PINKY):
            fname = {
                REG_THUMB: "thumb",
                REG_INDEX: "index",
                REG_MIDDLE: "middle",
                REG_RING: "ring",
                REG_PINKY: "pinky",
            }[reg]
            if ring_i == 0:
                w[f"hand{sfx}"] = 0.45
                w[f"{fname}_01{sfx}"] = 0.55
            elif ring_i == 1:
                w[f"{fname}_01{sfx}"] = 0.55
                w[f"{fname}_02{sfx}"] = 0.45
            elif ring_i == 2:
                w[f"{fname}_02{sfx}"] = 0.52
                w[f"{fname}_03{sfx}"] = 0.48
            else:
                w[f"{fname}_03{sfx}"] = 1.0

        elif reg == REG_LEG:
            if ring_i == 0:
                w["pelvis"] = 0.22
                w[f"thigh{sfx}"] = 0.78
            elif ring_i == 1:
                w[f"thigh{sfx}"] = 1.0
            elif ring_i == 2:
                if col_i in (5, 6, 7):
                    w[f"thigh{sfx}"] = 0.93
                    w[f"calf{sfx}"] = 0.07
                else:
                    w[f"thigh{sfx}"] = 1.0
            elif ring_i in (3, 4, 5):
                is_patella = col_i in (0, 1, 2)
                is_popliteal = col_i in (5, 6, 7)
                if ring_i == 3:
                    tw = 0.76 if is_popliteal else 0.86
                elif ring_i == 4:
                    tw = 0.50
                else:
                    tw = 0.24 if is_popliteal else 0.14
                w[f"thigh{sfx}"] = tw
                w[f"calf{sfx}"] = 1.0 - tw
                if is_patella:
                    kw = 0.48 if (ring_i == 4 and col_i == 1) else (0.28 if ring_i == 4 else 0.16)
                    w[f"thigh{sfx}"] *= (1.0 - kw)
                    w[f"calf{sfx}"] *= (1.0 - kw)
                    w[f"COR_Knee{sfx}"] = kw
                if is_popliteal and col_i == 6:
                    crease_w = 0.60 if ring_i == 4 else 0.30
            elif ring_i == 6:
                if col_i in (5, 6, 7):
                    w[f"thigh{sfx}"] = 0.07
                    w[f"calf{sfx}"] = 0.93
                else:
                    w[f"calf{sfx}"] = 1.0
            elif ring_i in (7, 8, 9, 10, 11):
                w[f"calf{sfx}"] = 1.0
            elif ring_i == 12:
                w[f"calf{sfx}"] = 0.74
                w[f"foot{sfx}"] = 0.26
            else:  # ring 13 (ankle collar)
                w[f"calf{sfx}"] = 0.34
                w[f"foot{sfx}"] = 0.66

        elif reg == REG_FOOT:
            if ring_i == 0:
                w[f"calf{sfx}"] = 0.10
                w[f"foot{sfx}"] = 0.90
            elif ring_i == 1:
                w[f"foot{sfx}"] = 1.0
            elif ring_i == 2:
                w[f"foot{sfx}"] = 0.62
                w[f"toe{sfx}"] = 0.38
            else:
                w[f"foot{sfx}"] = 0.12
                w[f"toe{sfx}"] = 0.88

        items = sorted([(b, val) for b, val in w.items() if val > 1e-5], key=lambda kv: -kv[1])[:4]
        total = sum(val for _, val in items)
        assert total > 0.0, f"Vertex {idx} has zero total weight!"
        norm_w = {b: val / total for b, val in items}

        for b, val in norm_w.items():
            vg_map[b].add([idx], val, "REPLACE")
        if crease_w > 0.0:
            vg_crease.add([idx], crease_w, "REPLACE")

    max_inf = 0
    max_norm_err = 0.0
    for v in mesh.vertices:
        inf = [
            g.weight for g in v.groups
            if obj.vertex_groups[g.group].name in deform_names and g.weight > 1e-6
        ]
        max_inf = max(max_inf, len(inf))
        max_norm_err = max(max_norm_err, abs(sum(inf) - 1.0))

    assert max_inf <= 4, f"GLB violation: vertex has {max_inf} deform influences (>4)!"
    assert max_norm_err < 1e-4, f"Weight normalization error {max_norm_err}!"

    obj.parent = arm_obj
    amod = obj.modifiers.new(name="Armature", type="ARMATURE")
    amod.object = arm_obj
    amod.use_vertex_groups = True

    cs = obj.modifiers.new(name="M9_InnerCrease_Smooth", type="CORRECTIVE_SMOOTH")
    cs.factor = 0.65
    cs.iterations = 4
    cs.smooth_type = "LENGTH_WEIGHTED"
    cs.vertex_group = "Mask_InnerCrease_Smooth"
    cs.rest_source = "ORCO"

    return {"max_deform_weights_per_vert": max_inf, "max_weight_norm_err": round(max_norm_err, 7)}


# =============================================================================
# 6. MODEL M9 SHAPE KEYS & LOC_DIFF 3D DISTANCE DRIVERS
# =============================================================================
def build_shape_keys_and_drivers(obj, arm_obj, v_meta):
    """
    Creates mirror-symmetric Model M9 corrective Shape Keys (sym_diff < 0.05 mm):
      - Elbow_Flex_90.L / .R (balanced 2-col planar olecranon + anterior bicep/brachio!)
      - Elbow_Flex_130.L / .R (crisp 3-plane posterior elbow without pointy needle beak!)
      - Hero_Bulk_Berserker (continuous smooth expansion across all torso/arm/leg loops)
    """
    obj.shape_key_clear()
    sk_basis = obj.shape_key_add(name="Basis", from_mix=False)
    sk_basis.interpolation = "KEY_LINEAR"
    mesh = obj.data

    def add_elbow_keys(sfx, side_sign):
        sk90 = obj.shape_key_add(name=f"Elbow_Flex_90{sfx}", from_mix=False)
        sk130 = obj.shape_key_add(name=f"Elbow_Flex_130{sfx}", from_mix=False)
        sk90.value = 0.0
        sk130.value = 0.0

        for v in mesh.vertices:
            reg, ring_i, col_i, side = v_meta[v.index]
            if reg != REG_ARM or side != side_sign:
                continue
            p = sk_basis.data[v.index].co.copy()
            d90 = Vector((0.0, 0.0, 0.0))
            d130 = Vector((0.0, 0.0, 0.0))

            # 1) Anterior Bicep dome (rings 4..5, cols 1,2,3,4)
            if ring_i in (4, 5) and col_i in (1, 2, 3, 4):
                w = 1.0 if (ring_i == 4 and col_i in (2, 3)) else 0.55
                d90 += Vector((side_sign * 0.0015 * w, -0.0055 * w, 0.0020 * w))
                d130 += Vector((side_sign * 0.0025 * w, -0.0080 * w, 0.0032 * w))

            # 2) Brachioradialis cobra-ridge rise (rings 8..10, cols 0,1,2)
            if ring_i in (8, 9, 10) and col_i in (0, 1, 2):
                w = 1.0 if (ring_i == 9 and col_i in (0, 1)) else 0.55
                d90 += Vector((side_sign * 0.0045 * w, -0.0045 * w, 0.0015 * w))
                d130 += Vector((side_sign * 0.0062 * w, -0.0062 * w, 0.0022 * w))

            # 3) Model M9 Posterior 3-Bone Tight-Skin Triangle (ring 7, 2-col planar base!)
            if ring_i == 7:
                if col_i in (7, 8):
                    # Gentle balanced olecranon base (+1.8 / +2.2 mm, zero needle beak!)
                    d90 += Vector((0.0, 0.0016, -0.0010))
                    d130 += Vector((0.0, 0.0022, -0.0014))
                elif col_i in (6, 9):
                    # Tight-skin posterior flank bevel per SKILL.md Section 2.2!
                    lat_s = -side_sign if col_i == 6 else side_sign
                    d90 += Vector((lat_s * 0.0010, -0.0016, 0.0))
                    d130 += Vector((lat_s * 0.0015, -0.0021, 0.0))
                elif col_i in (2, 3):
                    # Soft anterior crease relief so deep 123 deg bend never self-intersects!
                    d130 += Vector((0.0, 0.0022, 0.0024))

            sk90.data[v.index].co = p + d90
            sk130.data[v.index].co = p + d130

        b_up = arm_obj.data.bones[f"upperarm{sfx}"]
        b_lo = arm_obj.data.bones[f"lowerarm{sfx}"]
        L1 = (b_up.tail_local - b_up.head_local).length
        L2 = (b_lo.tail_local - b_lo.head_local).length
        d_rest = (b_lo.tail_local - b_up.head_local).length
        d_90 = math.sqrt(L1 * L1 + L2 * L2)
        d_130 = math.sqrt(L1 * L1 + L2 * L2 - 2.0 * L1 * L2 * math.cos(math.radians(50.0)))

        expr90 = (
            f"max(0.0,min(1.0,({d_rest:.4f}-d)/{d_rest - d_90:.4f}))*"
            f"max(0.0,min(1.0,(d-{d_130:.4f})/{d_90 - d_130:.4f}))"
        )
        expr130 = f"max(0.0,min(1.0,({d_90:.4f}-d)/{d_90 - d_130:.4f}))"
        assert len(expr90) < 120 and len(expr130) < 120

        for sk, expr in [(sk90, expr90), (sk130, expr130)]:
            fc = sk.driver_add("value")
            drv = fc.driver
            drv.type = "SCRIPTED"
            var = drv.variables.new()
            var.name = "d"
            var.type = "LOC_DIFF"
            var.targets[0].id = arm_obj
            var.targets[0].bone_target = f"upperarm{sfx}"
            var.targets[1].id = arm_obj
            var.targets[1].bone_target = f"hand{sfx}"
            drv.expression = expr

    add_elbow_keys(".L", 1)
    add_elbow_keys(".R", -1)

    # Smooth, continuous Berserker bulk variant (radial expansion around limb axes!)
    sk_bulk = obj.shape_key_add(name="Hero_Bulk_Berserker", from_mix=False)
    sk_bulk.value = 0.0

    arm_bulk_scale = [
        0.10, 0.14, 0.13, 0.10, 0.13, 0.08, 0.04, 0.03,
        0.08, 0.12, 0.09, 0.05, 0.02, 0.00, 0.00,
    ]
    leg_bulk_scale = [
        0.09, 0.09, 0.06, 0.02, 0.01, 0.03, 0.07, 0.09,
        0.08, 0.05, 0.02, 0.00, 0.00, 0.00,
    ]

    ring_centers = {}
    for v in mesh.vertices:
        reg, ring_i, col_i, side = v_meta[v.index]
        if reg in (REG_ARM, REG_LEG) and side != 0:
            key = (reg, ring_i, side)
            if key not in ring_centers:
                ring_centers[key] = [Vector(), 0]
            ring_centers[key][0] += sk_basis.data[v.index].co
            ring_centers[key][1] += 1
    ring_centers = {k: val[0] / val[1] for k, val in ring_centers.items()}

    for v in mesh.vertices:
        reg, ring_i, col_i, side = v_meta[v.index]
        p = sk_basis.data[v.index].co.copy()
        d = Vector((0.0, 0.0, 0.0))
        if reg == REG_TORSO and 1.05 < p.z < 1.58:
            t = smoothstep(1.05, 1.38, p.z) * (1.0 - 0.35 * smoothstep(1.50, 1.58, p.z))
            d.x = p.x * 0.065 * t
            d.y = (p.y + 0.02) * 0.085 * t
            if p.z > 1.48:
                d.z = 0.010 * smoothstep(1.48, 1.56, p.z)
        elif reg == REG_NECK and ring_i in (0, 1):
            t = 1.0 - 0.45 * ring_i
            d.x = p.x * 0.06 * t
            d.y = (p.y + 0.01) * 0.06 * t
        elif reg == REG_ARM and side != 0 and 0 <= ring_i < len(arm_bulk_scale):
            sc = arm_bulk_scale[ring_i]
            c = ring_centers[(reg, ring_i, side)]
            sh_shift = (1.0 if side > 0 else -1.0) * 0.012 * (
                1.0 - smoothstep(0, 12, ring_i) * 0.5
            )
            d = (p - c) * sc + Vector((sh_shift, 0.0, 0.0))
        elif reg == REG_LEG and side != 0 and 0 <= ring_i < len(leg_bulk_scale):
            sc = leg_bulk_scale[ring_i]
            c = ring_centers[(reg, ring_i, side)]
            d = (p - c) * sc
        sk_bulk.data[v.index].co = p + d

    bpy.context.view_layer.update()
    driver_status = {}
    if obj.data.shape_keys and obj.data.shape_keys.animation_data:
        for fc in obj.data.shape_keys.animation_data.drivers:
            valid = bool(fc.driver.is_valid)
            driver_status[fc.data_path] = {
                "valid": valid,
                "expr_len": len(fc.driver.expression),
            }
            assert valid, f"Invalid driver on {fc.data_path}!"

    return driver_status


# =============================================================================
# 7. MATERIALS, STRICT AUDIT (TOPOLOGY + QUAD QUALITY + UV + GLB)
# =============================================================================
def create_studio_clay_material(name="Clay_Planar_Heavy_V4"):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True):
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.64, 0.65, 0.68, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.62
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def audit_mesh(obj):
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    n_verts = len(bm.verts)
    n_edges = len(bm.edges)
    n_faces = len(bm.faces)
    n_quads = sum(1 for f in bm.faces if len(f.verts) == 4)
    n_tris = sum(1 for f in bm.faces if len(f.verts) == 3)
    n_ngons = sum(1 for f in bm.faces if len(f.verts) > 4)
    non_manifold_edges = sum(1 for e in bm.edges if not e.is_manifold)
    boundary_edges = sum(1 for e in bm.edges if e.is_boundary)
    zero_area_faces = sum(1 for f in bm.faces if f.calc_area() < 1e-7)

    # Quad planarity & convexity audit
    concave_quads = 0
    max_warp_deg = 0.0
    warped_gt40 = 0
    for f in bm.faces:
        vs = [v.co for v in f.verts]
        n = f.normal
        for i in range(4):
            if (vs[(i + 1) % 4] - vs[i]).cross(vs[(i + 2) % 4] - vs[(i + 1) % 4]).dot(n) < 0:
                concave_quads += 1
                break
        n1 = (vs[1] - vs[0]).cross(vs[2] - vs[0]).normalized()
        n2 = (vs[2] - vs[0]).cross(vs[3] - vs[0]).normalized()
        ang = math.degrees(math.acos(max(-1.0, min(1.0, n1.dot(n2)))))
        max_warp_deg = max(max_warp_deg, ang)
        if ang > 40.0:
            warped_gt40 += 1

    # UV quality & overlap audit
    uv_layer = bm.loops.layers.uv.active
    uv_zero = 0
    uv_neg = 0
    uv_ratios = []
    uv_tris = []
    for fi, f in enumerate(bm.faces):
        us = [l[uv_layer].uv.copy() for l in f.loops]
        a = 0.5 * sum(
            us[i].x * us[(i + 1) % 4].y - us[(i + 1) % 4].x * us[i].y for i in range(4)
        )
        if a < -1e-8:
            uv_neg += 1
        elif abs(a) < 1e-8:
            uv_zero += 1
        fa = f.calc_area()
        if fa > 1e-8 and abs(a) > 1e-9:
            uv_ratios.append(math.sqrt(abs(a) / fa))
        uv_tris.append((fi, [us[0], us[1], us[2]]))
        uv_tris.append((fi, [us[0], us[2], us[3]]))

    def tri_overlap_2d(t1, t2):
        for ax in (0, 1):
            if max(p[ax] for p in t1) <= min(p[ax] for p in t2) + 1e-5:
                return False
            if max(p[ax] for p in t2) <= min(p[ax] for p in t1) + 1e-5:
                return False

        def shrink(t):
            c = (t[0] + t[1] + t[2]) / 3.0
            return [c + (p - c) * 0.96 for p in t]

        s1, s2 = shrink(t1), shrink(t2)

        def sat(a, b):
            for i in range(3):
                e = a[(i + 1) % 3] - a[i]
                n = Vector((-e.y, e.x))
                pa = [p.dot(n) for p in a]
                pb = [p.dot(n) for p in b]
                if max(pa) <= min(pb) or max(pb) <= min(pa):
                    return False
            return True

        return sat(s1, s2) and sat(s2, s1)

    uv_overlaps = 0
    for i in range(len(uv_tris)):
        fi, t1 = uv_tris[i]
        for j in range(i + 1, len(uv_tris)):
            fj, t2 = uv_tris[j]
            if fi != fj and tri_overlap_2d(t1, t2):
                uv_overlaps += 1
    uv_ratios.sort()
    uv_density_spread = round(uv_ratios[-1] / uv_ratios[0], 2) if uv_ratios else 999.0

    kd = KDTree(n_verts)
    for i, v in enumerate(bm.verts):
        kd.insert(v.co, i)
    kd.balance()
    max_sym_err = max(kd.find(Vector((-v.co.x, v.co.y, v.co.z)))[2] for v in bm.verts)

    verts = [v.co for v in bm.verts]
    z_min = min(v.z for v in verts)
    z_max = max(v.z for v in verts)
    x_span = max(v.x for v in verts) - min(v.x for v in verts)

    def slice_wd(z_lo, z_hi, x_filter=None):
        pts = [v for v in verts if z_lo <= v.z <= z_hi and (x_filter is None or x_filter(v))]
        if not pts:
            return (0.0, 0.0, 0.0, 0.0)
        w = (max(v.x for v in pts) - min(v.x for v in pts)) * 100.0
        d = (max(v.y for v in pts) - min(v.y for v in pts)) * 100.0
        y_f = -min(v.y for v in pts) * 100.0
        y_b = -max(v.y for v in pts) * 100.0
        return (round(w, 1), round(d, 1), round(y_b, 1), round(y_f, 1))

    metrics = {
        "verts": n_verts,
        "edges": n_edges,
        "faces": n_faces,
        "quads": n_quads,
        "tris": n_tris,
        "ngons": n_ngons,
        "euler_V_minus_E_plus_F": n_verts - n_edges + n_faces,
        "tris_when_triangulated": n_quads * 2 + n_tris,
        "non_manifold_edges": non_manifold_edges,
        "boundary_edges": boundary_edges,
        "zero_area_faces": zero_area_faces,
        "concave_quads": concave_quads,
        "warped_quads_gt40deg": warped_gt40,
        "max_quad_warp_deg": round(max_warp_deg, 1),
        "uv_zero_area_faces": uv_zero,
        "uv_flipped_faces": uv_neg,
        "uv_overlapping_tri_pairs": uv_overlaps,
        "uv_texel_density_max_min_ratio": uv_density_spread,
        "max_sym_err_mm": round(max_sym_err * 1000.0, 4),
        "uv_layers": [u.name for u in me.uv_layers],
        "z_min_m": round(z_min, 5),
        "z_max_m": round(z_max, 5),
        "height_m": round(z_max - z_min, 5),
        "apose_span_cm": round(x_span * 100.0, 1),
        "slices_cm_W_D_Back_Front": {
            "Head_Cranium_1.80_1.84": slice_wd(1.80, 1.84),
            "Head_Ears_1.73_1.77": slice_wd(1.73, 1.77),
            "Jaw_1.66_1.69": slice_wd(1.66, 1.69),
            "Neck_Mid_1.59_1.62": slice_wd(1.59, 1.62, lambda v: v.y > -0.12 and abs(v.x) < 0.14),
            "Deltoid_1.41_1.45": slice_wd(1.41, 1.45),
            "Chest_Core_1.35_1.39": slice_wd(1.35, 1.39, lambda v: abs(v.x) < 0.215),
            "Lat_Core_1.30_1.34": slice_wd(1.30, 1.34, lambda v: abs(v.x) < 0.220),
            "Ribcage_1.24_1.29": slice_wd(1.24, 1.29, lambda v: abs(v.x) < 0.215),
            "Waist_Core_1.12_1.20": slice_wd(1.12, 1.20, lambda v: abs(v.x) < 0.20),
            "Iliac_1.03_1.07": slice_wd(1.03, 1.07, lambda v: abs(v.x) < 0.22),
            "Pelvis_Hip_0.89_0.98": slice_wd(0.89, 0.98, lambda v: abs(v.x) < 0.25),
            "Upper_Thigh_L_0.78_0.81": slice_wd(0.78, 0.81, lambda v: 0.01 < v.x < 0.26),
            "Mid_Thigh_L_0.68_0.72": slice_wd(0.68, 0.72, lambda v: 0.01 < v.x < 0.26),
            "Knee_L_0.51_0.55": slice_wd(0.51, 0.55, lambda v: v.x > 0.01),
            "Calf_L_0.36_0.44": slice_wd(0.36, 0.44, lambda v: v.x > 0.01),
            "Ankle_L_0.16_0.19": slice_wd(0.16, 0.19, lambda v: v.x > 0.01),
            "Foot_L_0.00_0.06": slice_wd(0.00, 0.06, lambda v: v.x > 0.01),
            "Forearm_Peak_L_1.10_1.15": slice_wd(1.10, 1.15, lambda v: v.x > 0.24),
            "Wrist_L_0.94_0.98": slice_wd(0.94, 0.98, lambda v: v.x > 0.34),
        },
    }
    bm.free()
    return metrics


def validate_glb_binary(glb_path):
    """Parse exported GLB binary from disk and verify glTF 2.0 integrity, skinning & morphs."""
    with open(glb_path, "rb") as f:
        data = f.read()
    magic, version, total_len = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF", f"Bad GLB magic: {magic}"
    assert version == 2, f"Bad glTF version: {version}"
    assert total_len == len(data), "GLB length mismatch!"

    json_len, json_type = struct.unpack_from("<II", data, 12)
    assert json_type == 0x4E4F534A, "First chunk is not JSON!"
    gltf = json.loads(data[20:20 + json_len].decode("utf-8"))

    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", data, bin_off)
    assert bin_type == 0x004E4942, "Second chunk is not BIN!"
    bin_buf = data[bin_off + 8:bin_off + 8 + bin_len]

    mesh = gltf["meshes"][0]
    prim = mesh["primitives"][0]
    attrs = prim["attributes"]
    assert "POSITION" in attrs and "NORMAL" in attrs and "TEXCOORD_0" in attrs
    assert "JOINTS_0" in attrs and "WEIGHTS_0" in attrs
    assert "JOINTS_1" not in attrs and "WEIGHTS_1" not in attrs, "GLB exceeded 4 weights/vert!"

    w_acc = gltf["accessors"][attrs["WEIGHTS_0"]]
    w_bv = gltf["bufferViews"][w_acc["bufferView"]]
    w_start = w_bv.get("byteOffset", 0) + w_acc.get("byteOffset", 0)
    w_count = w_acc["count"]
    w_ctype = w_acc["componentType"]
    max_w_err = 0.0
    for i in range(w_count):
        if w_ctype == 5126:
            vals = struct.unpack_from("<4f", bin_buf, w_start + i * 16)
        elif w_ctype == 5121:
            vals = [x / 255.0 for x in struct.unpack_from("<4B", bin_buf, w_start + i * 4)]
        elif w_ctype == 5123:
            vals = [x / 65535.0 for x in struct.unpack_from("<4H", bin_buf, w_start + i * 8)]
        else:
            vals = (1.0, 0.0, 0.0, 0.0)
        max_w_err = max(max_w_err, abs(sum(vals) - 1.0))

    pos_acc = gltf["accessors"][attrs["POSITION"]]
    idx_acc = gltf["accessors"][prim["indices"]]
    skin = gltf["skins"][0]
    morph_names = mesh.get("extras", {}).get("targetNames", [])

    report = {
        "file_bytes": len(data),
        "gltf_version": version,
        "mesh_name": mesh.get("name"),
        "vertex_count_exported": pos_acc["count"],
        "tri_count_exported": idx_acc["count"] // 3,
        "attributes": sorted(list(attrs.keys())),
        "bounds_min_y_up": [round(x, 4) for x in pos_acc["min"]],
        "bounds_max_y_up": [round(x, 4) for x in pos_acc["max"]],
        "skin_joints_count": len(skin["joints"]),
        "morph_targets_count": len(prim.get("targets", [])),
        "morph_target_names": morph_names,
        "max_glb_weight_sum_err": round(max_w_err, 5),
        "strict_4_weights_only": ("WEIGHTS_1" not in attrs),
    }
    assert max_w_err < 0.01, f"GLB weight sum error too large: {max_w_err}"
    return report


# =============================================================================
# 8. MASTER PIPELINE ENTRYPOINT
# =============================================================================
def build_all(export_files=True):
    base_col, _ = backup_previous_models()
    setup_reference_cards()

    bm = bmesh.new()
    l_reg = bm.verts.layers.int.new("reg")
    l_ring = bm.verts.layers.int.new("ring")
    l_col = bm.verts.layers.int.new("col")
    l_side = bm.verts.layers.int.new("side")

    arm_socket, leg_socket, _, _, _ = build_half_torso_and_head(bm, l_reg, l_ring, l_col)
    _, hand_meta = build_arm_and_hand(bm, arm_socket, l_reg, l_ring, l_col)
    _, _, foot_meta = build_leg_and_foot(bm, leg_socket, l_reg, l_ring, l_col)
    mirror_and_weld_bmesh(bm, l_side)

    bm.verts.ensure_lookup_table()
    v_meta = {v.index: (v[l_reg], v[l_ring], v[l_col], v[l_side]) for v in bm.verts}

    mesh = bpy.data.meshes.new(MESH_NAME)
    bm.to_mesh(mesh)
    bm.free()

    for p in mesh.polygons:
        p.use_smooth = False
    mesh.update()

    obj = bpy.data.objects.new(MESH_NAME, mesh)
    base_col.objects.link(obj)
    obj.data.materials.append(create_studio_clay_material())
    obj.show_wire = True
    obj.show_all_edges = True

    # 1) Bulletproof Anatomical UV Unwrap
    unwrap_clean_uvs(obj, v_meta, hand_meta)

    # 2) Build Gimbal-Free Model M9 Biomechanical Armature
    arm_obj = build_armature(base_col, hand_meta, foot_meta)

    # 3) Assign Strictly <= 4 Deform Weights/Vert + InnerCrease Smooth
    weight_audit = assign_anatomical_weights(obj, arm_obj, v_meta)

    # 4) Build Mirror-Symmetric Shape Keys & LOC_DIFF Drivers
    driver_audit = build_shape_keys_and_drivers(obj, arm_obj, v_meta)

    # 5) Configure clean Viewport (overlay.show_bones = False per SKILL.md! Safe in headless mode)
    screen = getattr(bpy.context, "screen", None)
    if screen is not None:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                sp = area.spaces.active
                sp.shading.type = "SOLID"
                sp.shading.light = "STUDIO"
                sp.shading.color_type = "MATERIAL"
                sp.shading.show_cavity = True
                sp.overlay.show_bones = False

    # 6) Hard Topology, Quad-Quality & UV Gates
    metrics = audit_mesh(obj)
    assert metrics["tris"] == 0, f"Found {metrics['tris']} tris!"
    assert metrics["ngons"] == 0, f"Found {metrics['ngons']} ngons!"
    assert metrics["non_manifold_edges"] == 0, f"Found {metrics['non_manifold_edges']} non-manifold edges!"
    assert metrics["boundary_edges"] == 0, f"Found {metrics['boundary_edges']} boundary edges!"
    assert metrics["zero_area_faces"] == 0, f"Found {metrics['zero_area_faces']} zero-area faces!"
    assert metrics["concave_quads"] == 0, f"Found {metrics['concave_quads']} concave quads!"
    assert metrics["uv_zero_area_faces"] == 0, f"Found {metrics['uv_zero_area_faces']} zero-area UV faces!"
    assert metrics["uv_flipped_faces"] == 0, f"Found {metrics['uv_flipped_faces']} flipped UV faces!"
    assert metrics["uv_overlapping_tri_pairs"] == 0, f"Found {metrics['uv_overlapping_tri_pairs']} UV overlaps!"
    assert metrics["max_sym_err_mm"] < 0.05, f"Symmetry error {metrics['max_sym_err_mm']} mm!"

    full_audit = {
        "mesh_audit": metrics,
        "rig_bones_total": len(arm_obj.data.bones),
        "rig_deform_bones": sum(1 for b in arm_obj.data.bones if b.use_deform),
        "weight_audit": weight_audit,
        "driver_audit": driver_audit,
    }

    # 7) Export Production .blend, .glb & Audit JSON
    if export_files:
        os.makedirs(EXPORT_DIR, exist_ok=True)
        blend_path = os.path.join(EXPORT_DIR, "hero_heavy_mannequin.blend")
        glb_path = os.path.join(EXPORT_DIR, "hero_heavy_mannequin.glb")
        audit_path = os.path.join(EXPORT_DIR, "hero_heavy_audit.json")

        bpy.ops.wm.save_as_mainfile(filepath=blend_path)

        bpy.ops.object.select_all(action="DESELECT")
        arm_obj.select_set(True)
        obj.select_set(True)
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
            export_all_influences=False,
            export_def_bones=False,
            export_morph=True,
            export_morph_normal=True,
            export_animations=False,
        )

        glb_audit = validate_glb_binary(glb_path)
        full_audit["glb_audit"] = glb_audit
        full_audit["exported_files"] = {
            "blend": blend_path,
            "glb": glb_path,
            "audit_json": audit_path,
        }
        with open(audit_path, "w", encoding="utf-8") as f:
            json.dump(full_audit, f, indent=2)

    print("=== HERO HEAVY V4 FULL BUILD + RIG + UV + GLB AUDIT ===")
    print(json.dumps(full_audit, indent=2))
    return obj, arm_obj, full_audit


if __name__ == "__main__":
    build_all(export_files=True)
