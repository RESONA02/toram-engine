# -*- coding: utf-8 -*-
"""
Convert `planar_puppet_frame_v2.blend` (PF_Rig 52 bones, 225 separate meshes,
1.70 m, no UVs) into a WebGPU game-ready `Hero_PlanarPuppet_C` asset mapped 1:1
to `toram-engine`'s R16 rig (`Planar_Puppet_Rig`, 54 bones / 53 deform,
1.6000 m grounded at Z=0.0000, zero n-gons, UVs + 1024x1024 AO/Cavity bake).

Usage:
  blender --background <input.blend> --python tools/blender/convert_pf_v2_to_r16.py
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
EXPORT_DIR = os.path.join(REPO_ROOT, "assets", "models", "planar_puppet_c")
TARGET_HEIGHT_M = 1.6000

# PF_Rig bone -> R16 deform bone mapping (100% rigid per-part weight)
BONE_MAP = {
    "root": "mHips",
    "pelvis": "mHips",
    "spine": "mSpine",
    "chest": "mChest",
    "neck": "mNeck",
    "head": "mHead",
    # In toram-engine R16, mShoulderL/R is the upper arm (shoulder joint -> elbow).
    # PF_Rig's clavicle socket `shoulder.*` rides rigidly with mChest.
    "shoulder.L": "mChest",
    "shoulder.R": "mChest",
    "upper_arm.L": "mShoulderL",
    "upper_arm.R": "mShoulderR",
    "forearm.L": "mElbowL",
    "forearm.R": "mElbowR",
    "hand.L": "mHandL",
    "hand.R": "mHandR",
    "thigh.L": "mHipL",
    "thigh.R": "mHipR",
    "shin.L": "mKneeL",
    "shin.R": "mKneeR",
    "kneecap.L": "COR_KneeCap.L",
    "kneecap.R": "COR_KneeCap.R",
    "foot.L": "mFootL",
    "foot.R": "mFootR",
}
for _f_pf, _f_r16 in (
    ("index", "Index"),
    ("middle", "Middle"),
    ("ring", "Ring"),
    ("pinky", "Pinky"),
    ("thumb", "Thumb"),
):
    for _idx in (1, 2, 3):
        for _sfx in (".L", ".R"):
            BONE_MAP[f"{_f_pf}{_idx}{_sfx}"] = f"{_f_r16}_0{_idx}{_sfx}"

# Material rename map so `16g_glb_hero_renderer.js` picks matching AO/rim presets
MAT_RENAME_MAP = {
    "PF_Armor_White": "Mat_Puppet_Shell",
    "PF_Finger_Grey": "Mat_Puppet_Finger",
    "PF_Mech_Mid": "Mat_Puppet_Core_Mid",
    "PF_Mech_Dark": "Mat_Puppet_Core_Dark",
    "PF_Copper": "Mat_Puppet_Copper",
}


def _get_or_create_gltf_output_group():
    grp_name = "glTF Material Output"
    grp = bpy.data.node_groups.get(grp_name)
    if grp is None:
        grp = bpy.data.node_groups.new(grp_name, "ShaderNodeTree")
    if hasattr(grp, "interface"):
        has_occ = any(
            it.item_type == "SOCKET" and it.in_out == "INPUT" and it.name == "Occlusion"
            for it in grp.interface.items_tree
        )
        if not has_occ:
            grp.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return grp


def _strip_studio_and_lines(pf_rig):
    # Remove PF_Studio (floor, labels, duplicate empties, studio lights/cam)
    studio = bpy.data.collections.get("PF_Studio")
    if studio is not None:
        for ob in list(studio.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(studio)

    # Remove panel line / raycast seam meshes
    children = [o for o in bpy.data.objects if o.type == "MESH" and o.parent == pf_rig]
    kept = []
    removed_lines = 0
    removed_line_verts = 0
    for ob in children:
        uses_panel_line = any(s.material and s.material.name == "PF_Panel_Line" for s in ob.material_slots)
        if "Seam" in ob.name or "Line" in ob.name or "Belt_Split" in ob.name or uses_panel_line:
            removed_lines += 1
            removed_line_verts += len(ob.data.vertices)
            me = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            if me and me.users == 0:
                bpy.data.meshes.remove(me)
        else:
            kept.append(ob)

    for mat_name in ("PF_Panel_Line", "PF_Floor", "PF_Label"):
        mat = bpy.data.materials.get(mat_name)
        if mat and mat.users == 0:
            bpy.data.materials.remove(mat)

    print(f"[CONVERT] Removed {removed_lines} seam/line meshes ({removed_line_verts} verts); kept {len(kept)} body meshes.")
    return kept


def _clean_materials(mesh_obj):
    mats = []
    for slot in mesh_obj.material_slots:
        m = slot.material
        if m is None:
            continue
        new_name = MAT_RENAME_MAP.get(m.name, m.name)
        m.name = new_name
        if not m.node_tree:
            m.use_nodes = True
        nt = m.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is not None:
            # Disconnect procedural bump/noise so glTF exports clean planar shading
            normal_inp = bsdf.inputs.get("Normal")
            if normal_inp is not None and normal_inp.is_linked:
                for lk in list(normal_inp.links):
                    nt.links.remove(lk)
        for nd in list(nt.nodes):
            if nd.type in ("NEW_GEOMETRY", "TEX_NOISE", "BUMP"):
                nt.nodes.remove(nd)
        if m not in mats:
            mats.append(m)
    return mats


def _build_r16_armature_from_pf(pf_rig, scale, z_shift):
    def _pt(bone_name, end="head"):
        b = pf_rig.data.bones[bone_name]
        v = pf_rig.matrix_world @ (b.head_local if end == "head" else b.tail_local)
        return Vector((v.x * scale, v.y * scale, (v.z + z_shift) * scale))

    # Build new armature at origin
    arm_data = bpy.data.armatures.new("Planar_Puppet_Armature")
    arm_obj = bpy.data.objects.new("Planar_Puppet_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    def _add(name, head, tail, parent=None, deform=True):
        eb = arm_data.edit_bones.new(name)
        eb.head = head.copy()
        eb.tail = tail.copy()
        if (eb.tail - eb.head).length < 1e-4:
            eb.tail = eb.head + Vector((0.0, 0.0, 0.02))
        eb.use_deform = deform
        if parent is not None:
            eb.parent = arm_data.edit_bones[parent]
        return eb

    # Core spine & head
    _add("mHips", _pt("pelvis", "head"), _pt("pelvis", "tail"), None)
    _add("mSpine", _pt("spine", "head"), _pt("spine", "tail"), "mHips")
    _add("mChest", _pt("chest", "head"), _pt("chest", "tail"), "mSpine")
    _add("mNeck", _pt("neck", "head"), _pt("neck", "tail"), "mChest")
    _add("mHead", _pt("head", "head"), _pt("head", "tail"), "mNeck")

    for sfx in ("L", "R"):
        dot = f".{sfx}"
        # Arms
        sh_h, sh_t = _pt(f"upper_arm{dot}", "head"), _pt(f"upper_arm{dot}", "tail")
        el_h, el_t = _pt(f"forearm{dot}", "head"), _pt(f"forearm{dot}", "tail")
        ha_h, ha_t = _pt(f"hand{dot}", "head"), _pt(f"hand{dot}", "tail")
        tw_mid = el_h.lerp(el_t, 0.50)

        _add(f"mShoulder{sfx}", sh_h, sh_t, "mChest")
        # COR_ShoulderCap shares EXACT rest head->tail direction as mShoulder
        _add(f"COR_ShoulderCap.{sfx}", sh_h, sh_t, f"mShoulder{sfx}")
        _add(f"mElbow{sfx}", el_h, el_t, f"mShoulder{sfx}")
        eb_tw = _add(f"mForearmTwist{sfx}", tw_mid, el_t, f"mElbow{sfx}")
        _add(f"mHand{sfx}", ha_h, ha_t, f"mElbow{sfx}")

        # Fingers
        for f_pf, f_r16 in (
            ("index", "Index"),
            ("middle", "Middle"),
            ("ring", "Ring"),
            ("pinky", "Pinky"),
            ("thumb", "Thumb"),
        ):
            par = f"mHand{sfx}"
            for idx in (1, 2, 3):
                bn = f"{f_r16}_0{idx}.{sfx}"
                _add(bn, _pt(f"{f_pf}{idx}{dot}", "head"), _pt(f"{f_pf}{idx}{dot}", "tail"), par)
                par = bn

        # Legs
        hp_h, hp_t = _pt(f"thigh{dot}", "head"), _pt(f"thigh{dot}", "tail")
        kn_h, kn_t = _pt(f"shin{dot}", "head"), _pt(f"shin{dot}", "tail")
        ft_h, ft_t = _pt(f"foot{dot}", "head"), _pt(f"foot{dot}", "tail")

        _add(f"mHip{sfx}", hp_h, hp_t, "mHips")
        _add(f"mKnee{sfx}", kn_h, kn_t, f"mHip{sfx}")
        # COR_KneeCap shares EXACT rest head->tail direction as mKnee
        _add(f"COR_KneeCap.{sfx}", kn_h, kn_t, f"mHip{sfx}")
        _add(f"mFoot{sfx}", ft_h, ft_t, f"mKnee{sfx}")

    # Weapon socket (non-deform, excluded from glTF skin joints under export_def_bones=True)
    hr_h = _pt("hand.R", "head")
    hr_t = _pt("hand.R", "tail")
    _add("Weapon_Socket_R", hr_t, hr_t + (hr_t - hr_h).normalized() * 0.12, "mHandR", deform=False)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Add runtime-mirror constraints in Blender (informational for Blender posing)
    for sfx in ("L", "R"):
        c_sh = arm_obj.pose.bones[f"COR_ShoulderCap.{sfx}"].constraints.new("COPY_ROTATION")
        c_sh.target = arm_obj
        c_sh.subtarget = f"mShoulder{sfx}"
        c_sh.owner_space = c_sh.target_space = "LOCAL"
        c_sh.influence = 0.50

        c_kn = arm_obj.pose.bones[f"COR_KneeCap.{sfx}"].constraints.new("COPY_ROTATION")
        c_kn.target = arm_obj
        c_kn.subtarget = f"mKnee{sfx}"
        c_kn.owner_space = c_kn.target_space = "LOCAL"
        c_kn.influence = 0.50

        c_tw = arm_obj.pose.bones[f"mForearmTwist{sfx}"].constraints.new("COPY_ROTATION")
        c_tw.target = arm_obj
        c_tw.subtarget = f"mHand{sfx}"
        c_tw.euler_order = "YXZ"
        c_tw.use_x = False
        c_tw.use_y = True
        c_tw.use_z = False
        c_tw.owner_space = c_tw.target_space = "LOCAL"
        c_tw.influence = 0.50

    return arm_obj


def _convert_meshes_to_single_skinned(body_objs, pf_rig, arm_obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    converted = []

    # Compute raw bounding Z before scaling
    raw_min_z = 999.0
    raw_max_z = -999.0
    for ob in body_objs:
        ev = ob.evaluated_get(depsgraph)
        me = ev.to_mesh()
        for v in me.vertices:
            z = (ob.matrix_world @ v.co).z
            if z < raw_min_z:
                raw_min_z = z
            if z > raw_max_z:
                raw_max_z = z
        ev.to_mesh_clear()

    raw_h = raw_max_z - raw_min_z
    scale = TARGET_HEIGHT_M / raw_h
    z_shift = -raw_min_z
    print(f"[CONVERT] Raw Z=[{raw_min_z:.4f}, {raw_max_z:.4f}] (h={raw_h:.4f}m) -> scale={scale:.6f}, z_shift={z_shift:.6f}")

    # Convert each evaluated body part into a standalone mesh in world space (scaled to 1.60m, grounded Z=0.0)
    # with an explicit 100%-weight vertex group matching its R16 bone.
    target_col = bpy.context.scene.collection
    for ob in body_objs:
        r16_bone = BONE_MAP.get(ob.parent_bone, "mHips")
        ev = ob.evaluated_get(depsgraph)
        me = bpy.data.meshes.new_from_object(ev)
        # Bake world transform + scale + ground shift straight into vertex coords
        mw = ob.matrix_world.copy()
        for v in me.vertices:
            wv = mw @ v.co
            v.co = Vector((wv.x * scale, wv.y * scale, (wv.z + z_shift) * scale))
        me.update()

        cp = bpy.data.objects.new(ob.name + "_cv", me)
        target_col.objects.link(cp)
        vg = cp.vertex_groups.new(name=r16_bone)
        vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
        converted.append(cp)

    # Remove old PF_Model objects and collection
    pf_rig_name = pf_rig.name
    old_col = bpy.data.collections.get("PF_Model")
    if old_col is not None:
        for ob in list(old_col.objects):
            me = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            if isinstance(me, bpy.types.Mesh) and me.users == 0:
                bpy.data.meshes.remove(me)
        bpy.data.collections.remove(old_col)
    old_rig = bpy.data.objects.get(pf_rig_name)
    if old_rig is not None:
        bpy.data.objects.remove(old_rig, do_unlink=True)

    # Join all converted body parts into a single game-ready mesh
    bpy.ops.object.select_all(action="DESELECT")
    for cp in converted:
        cp.select_set(True)
    bpy.context.view_layer.objects.active = converted[0]
    bpy.ops.object.join()

    mesh_obj = bpy.context.view_layer.objects.active
    mesh_obj.name = "Hero_PlanarPuppet_C"
    mesh_obj.data.name = "Hero_PlanarPuppet_C_Mesh"

    # Clean topology: triangulate n-gons (BEAUTY) and split any concave quads (SHORT_EDGE)
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    ngon_faces = [f for f in bm.faces if len(f.verts) > 4]
    if ngon_faces:
        bmesh.ops.triangulate(bm, faces=ngon_faces, ngon_method="BEAUTY")
    concave_faces = []
    for f in bm.faces:
        if len(f.verts) == 4:
            vs = [v.co for v in f.verts]
            n = f.normal
            if n.length < 1e-8:
                continue
            for i in range(4):
                e1 = vs[i] - vs[(i - 1) % 4]
                e2 = vs[(i + 1) % 4] - vs[i]
                if e1.cross(e2).dot(n) < -1e-7:
                    concave_faces.append(f)
                    break
    if concave_faces:
        bmesh.ops.triangulate(bm, faces=concave_faces, quad_method="SHORT_EDGE")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh_obj.data)
    bm.free()

    # Preserve crisp planar facets cleanly via WeightedNormal (no 4x flat-shading blowup)
    if mesh_obj.data.has_custom_normals:
        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for p in mesh_obj.data.polygons:
        p.use_smooth = True
    wn = mesh_obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"
    wn.weight = 50
    wn.keep_sharp = False
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.modifier_apply(modifier="WeightedNormal")

    # Ground exact z_min = 0.0000
    min_z = min(v.co.z for v in mesh_obj.data.vertices)
    if abs(min_z) > 1e-6:
        for v in mesh_obj.data.vertices:
            v.co.z -= min_z
        mesh_obj.data.update()

    # Parent to new R16 armature
    mesh_obj.parent = arm_obj
    arm_mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = arm_obj

    return mesh_obj, scale, z_shift


def _unwrap_uvs(mesh_obj):
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    if not mesh_obj.data.uv_layers:
        mesh_obj.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(45.0), island_margin=0.012, area_weight=0.0)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.012)
    bpy.ops.object.mode_set(mode="OBJECT")


def _bake_ao_cavity(mesh_obj, mats, res=1024, ao_samples=24):
    import numpy as np

    os.makedirs(EXPORT_DIR, exist_ok=True)
    ao_path = os.path.join(EXPORT_DIR, "planar_puppet_c_ao_cavity.png")

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = ao_samples
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 12
    if hasattr(scene.render.bake, "margin_type"):
        scene.render.bake.margin_type = "ADJACENT_FACES"
    scene.render.bake.use_clear = True
    if scene.world is not None and hasattr(scene.world, "light_settings"):
        scene.world.light_settings.distance = 0.22

    img_ao = bpy.data.images.new("_pf_bake_ao", width=res, height=res, alpha=True, float_buffer=True)
    img_cav = bpy.data.images.new("_pf_bake_cav", width=res, height=res, alpha=True, float_buffer=True)
    img_ao.colorspace_settings.name = "Non-Color"
    img_cav.colorspace_settings.name = "Non-Color"

    orig_mats = [s.material for s in mesh_obj.material_slots]
    bake_mat = bpy.data.materials.new("_Mat_PF_BakeTmp")
    bake_mat.use_nodes = True
    bn = bake_mat.node_tree.nodes
    bl = bake_mat.node_tree.links
    bn.clear()
    n_out = bn.new("ShaderNodeOutputMaterial")
    n_emit = bn.new("ShaderNodeEmission")
    n_geom = bn.new("ShaderNodeNewGeometry")
    n_ramp = bn.new("ShaderNodeValToRGB")
    n_ramp.color_ramp.elements[0].position = 0.455
    n_ramp.color_ramp.elements[0].color = (0.52, 0.52, 0.52, 1.0)
    n_ramp.color_ramp.elements[1].position = 0.545
    n_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    n_tex = bn.new("ShaderNodeTexImage")
    n_tex.image = img_ao
    bn.active = n_tex
    bl.new(n_geom.outputs["Pointiness"], n_ramp.inputs["Fac"])
    bl.new(n_ramp.outputs["Color"], n_emit.inputs["Color"])
    bl.new(n_emit.outputs["Emission"], n_out.inputs["Surface"])

    for s in mesh_obj.material_slots:
        s.material = bake_mat

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj

    print(f"[BAKE] Baking {res}x{res} Cycles AO ({ao_samples} samples)...")
    bpy.ops.object.bake(type="AO")
    print(f"[BAKE] Baking {res}x{res} Edge Cavity (Pointiness)...")
    scene.cycles.samples = 4
    n_tex.image = img_cav
    bn.active = n_tex
    bpy.ops.object.bake(type="EMIT")

    ao_px = np.empty(res * res * 4, dtype=np.float32)
    cav_px = np.empty(res * res * 4, dtype=np.float32)
    img_ao.pixels.foreach_get(ao_px)
    img_cav.pixels.foreach_get(cav_px)
    ao_r = ao_px[0::4]
    cav_r = cav_px[0::4]

    ao_shaped = np.clip(0.22 + 0.78 * np.power(np.clip(ao_r, 0.0, 1.0), 1.10), 0.0, 1.0)
    cav_shaped = np.clip(0.72 + 0.28 * np.clip(cav_r, 0.0, 1.0), 0.0, 1.0)
    comb_raw = np.clip(ao_shaped * cav_shaped, 0.0, 1.0)
    bg_pad = 0.86
    mapped_mask = (cav_r > 0.05) | (ao_r > 0.001)
    comb = np.where(mapped_mask, comb_raw, bg_pad).astype(np.float32)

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

    for s, m in zip(mesh_obj.material_slots, orig_mats):
        s.material = m
    bpy.data.materials.remove(bake_mat)
    bpy.data.images.remove(img_ao)
    bpy.data.images.remove(img_cav)

    gltf_grp = _get_or_create_gltf_output_group()
    for m in mats:
        nt = m.node_tree
        tex_nd = nt.nodes.new("ShaderNodeTexImage")
        tex_nd.name = "Puppet_AO_Tex"
        tex_nd.image = out_img
        tex_nd.location = (-360, -260)
        gltf_nd = nt.nodes.new("ShaderNodeGroup")
        gltf_nd.name = "Puppet_glTF_Out"
        gltf_nd.node_tree = gltf_grp
        gltf_nd.location = (120, -260)
        nt.links.new(tex_nd.outputs["Color"], gltf_nd.inputs["Occlusion"])

    stats = {
        "min": round(float(comb.min()), 4),
        "mean": round(float(comb.mean()), 4),
        "max": round(float(comb.max()), 4),
        "bg_pad": bg_pad,
        "mapped_pct": round(float(mapped_mask.mean()) * 100.0, 2),
    }
    print(f"[BAKE] Saved & packed {ao_path} {stats}")
    return ao_path, stats


def _audit(mesh_obj, arm_obj):
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bm.faces.ensure_lookup_table()
    quads = sum(1 for f in bm.faces if len(f.verts) == 4)
    tris = sum(1 for f in bm.faces if len(f.verts) == 3)
    ngons = sum(1 for f in bm.faces if len(f.verts) > 4)
    non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
    concave_quads = 0
    for f in bm.faces:
        if len(f.verts) == 4:
            vs = [v.co for v in f.verts]
            n = f.normal
            if n.length < 1e-8:
                continue
            for i in range(4):
                if (vs[i] - vs[(i - 1) % 4]).cross(vs[(i + 1) % 4] - vs[i]).dot(n) < -1e-7:
                    concave_quads += 1
                    break

    uv_layer = bm.loops.layers.uv.active
    uv_zero = 0
    uv_flipped = 0
    if uv_layer is not None:
        for f in bm.faces:
            uvs = [lp[uv_layer].uv for lp in f.loops]
            area2 = 0.0
            for i in range(len(uvs)):
                x0, y0 = uvs[i].x, uvs[i].y
                x1, y1 = uvs[(i + 1) % len(uvs)].x, uvs[(i + 1) % len(uvs)].y
                area2 += x0 * y1 - x1 * y0
            if abs(area2) < 1e-10:
                uv_zero += 1
            elif area2 < 0.0:
                uv_flipped += 1
    zs = [v.co.z for v in bm.verts]
    bm.free()

    deform_names = [b.name for b in arm_obj.data.bones if b.use_deform]
    max_w = 0
    max_w_err = 0.0
    for v in mesh_obj.data.vertices:
        ws = [g.weight for g in v.groups if g.weight > 1e-6]
        if len(ws) > max_w:
            max_w = len(ws)
        err = abs(sum(ws) - 1.0)
        if err > max_w_err:
            max_w_err = err

    report = {
        "source": "planar_puppet_frame_v2.blend",
        "mesh_name": mesh_obj.name,
        "rig_name": arm_obj.name,
        "target_height_m": TARGET_HEIGHT_M,
        "verts": len(mesh_obj.data.vertices),
        "polys": len(mesh_obj.data.polygons),
        "quads": quads,
        "tris": tris,
        "ngons": ngons,
        "non_manifold_edges": non_manifold,
        "concave_quads": concave_quads,
        "uv_zero_area_faces": uv_zero,
        "uv_flipped_faces": uv_flipped,
        "total_bones": len(arm_obj.data.bones),
        "deform_bones": len(deform_names),
        "max_deform_weights_per_vert": max_w,
        "max_weight_norm_err": round(max_w_err, 6),
        "z_min_m": round(min(zs), 4),
        "z_max_m": round(max(zs), 4),
    }
    print("=== PF_V2 -> R16 AUDIT ===")
    for k, v in report.items():
        print(f"  {k}: {v}")

    assert report["ngons"] == 0, f"ngons={ngons}"
    assert report["concave_quads"] == 0, f"concave_quads={concave_quads}"
    assert report["deform_bones"] == 53, f"deform_bones={len(deform_names)}"
    assert report["max_deform_weights_per_vert"] <= 4, f"max_w={max_w}"
    assert report["max_weight_norm_err"] <= 1e-4, f"max_w_err={max_w_err}"
    assert abs(report["z_min_m"]) <= 1e-4, f"z_min={report['z_min_m']}"
    assert abs(report["z_max_m"] - TARGET_HEIGHT_M) <= 2e-3, f"z_max={report['z_max_m']}"
    print("[PASS] ALL HARD ASSERTIONS PASSED!")
    return report


def main():
    os.makedirs(EXPORT_DIR, exist_ok=True)
    pf_rig = bpy.data.objects.get("PF_Rig")
    if pf_rig is None:
        raise RuntimeError("PF_Rig not found in input .blend")

    body_objs = _strip_studio_and_lines(pf_rig)
    # Pre-compute raw bounding Z for armature matching
    depsgraph = bpy.context.evaluated_depsgraph_get()
    raw_min_z = 999.0
    raw_max_z = -999.0
    for ob in body_objs:
        ev = ob.evaluated_get(depsgraph)
        me = ev.to_mesh()
        for v in me.vertices:
            z = (ob.matrix_world @ v.co).z
            if z < raw_min_z:
                raw_min_z = z
            if z > raw_max_z:
                raw_max_z = z
        ev.to_mesh_clear()
    scale = TARGET_HEIGHT_M / (raw_max_z - raw_min_z)
    z_shift = -raw_min_z

    # Build R16 armature while PF_Rig still exists
    arm_obj = _build_r16_armature_from_pf(pf_rig, scale, z_shift)
    # Convert all body meshes into single skinned Hero_PlanarPuppet_C
    mesh_obj, _, _ = _convert_meshes_to_single_skinned(body_objs, pf_rig, arm_obj)
    mats = _clean_materials(mesh_obj)
    _unwrap_uvs(mesh_obj)

    report = _audit(mesh_obj, arm_obj)
    ao_path, ao_stats = _bake_ao_cavity(mesh_obj, mats, res=1024, ao_samples=24)
    report["ao_cavity_map_path"] = ao_path
    report["ao_cavity_res"] = [1024, 1024]
    report["ao_cavity_stats"] = ao_stats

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
        export_def_bones=True,
        export_skins=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    report["glb_bytes"] = os.path.getsize(glb_path)
    report["glb_path"] = glb_path
    report["blend_path"] = blend_path

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    with open(audit_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(report, f, indent=2)
        f.write("\n")

    print("[EXPORT] Saved:")
    print(f"  {blend_path}")
    print(f"  {glb_path} ({report['glb_bytes']} bytes)")
    print(f"  {audit_path}")


if __name__ == "__main__":
    main()
