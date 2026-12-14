import { Vec3, Quat, Mat4, Biometrics } from './math-kernel.js';
import { state, studioRefs } from './state.js';
import { scene, charRoot, allMeshes } from './viewport.js';
import { rebuildCharacter } from './character-builder.js';
import { showToast, downloadJson, downloadPy } from './controls.js';

// 4. HEADLESS JSON, GLB EXPORTER & BLENDER .PY ENGINE
// =========================================================
export function computeWorldState() {
  charRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(charRoot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const boneNodes = {};
  Object.entries(studioRefs.boneRigRef).forEach(([key, obj]) => {
    if (!obj) return;
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    obj.getWorldPosition(wp);
    obj.getWorldQuaternion(wq);
    const yUp = [Number(wp.x.toFixed(4)), Number(wp.y.toFixed(4)), Number(wp.z.toFixed(4))];
    boneNodes[key] = {
      worldPosYUp: yUp,
      blenderPosZUp: Vec3.toBlenderZUp(yUp),
      quatXYZW: [Number(wq.x.toFixed(4)), Number(wq.y.toFixed(4)), Number(wq.z.toFixed(4)), Number(wq.w.toFixed(4))],
      blenderQuatWXYZ: Quat.toBlenderWXYZ([wq.x, wq.y, wq.z, wq.w])
    };
  });

  const partsAABB = {};
  const safeNorm = (v, minV, span) => span > 1e-5 ? Number(((v - minV) / span).toFixed(4)) : 0.5;
  const partMap = {
    head: studioRefs.boneRigRef.head,
    torso: studioRefs.boneRigRef.chest,
    hips: studioRefs.boneRigRef.hips,
    arm_L: studioRefs.boneRigRef.lArm,
    arm_R: studioRefs.boneRigRef.rArm,
    leg_L: studioRefs.boneRigRef.lLeg,
    leg_R: studioRefs.boneRigRef.rLeg
  };
  Object.entries(partMap).forEach(([pName, pObj]) => {
    if (!pObj) return;
    const pb = new THREE.Box3().setFromObject(pObj);
    if (!isFinite(pb.min.y)) return;
    const ps = new THREE.Vector3();
    const pc = new THREE.Vector3();
    pb.getSize(ps);
    pb.getCenter(pc);
    partsAABB[pName] = {
      min: [Number(pb.min.x.toFixed(4)), Number(pb.min.y.toFixed(4)), Number(pb.min.z.toFixed(4))],
      max: [Number(pb.max.x.toFixed(4)), Number(pb.max.y.toFixed(4)), Number(pb.max.z.toFixed(4))],
      size: [Number(ps.x.toFixed(4)), Number(ps.y.toFixed(4)), Number(ps.z.toFixed(4))],
      center: [Number(pc.x.toFixed(4)), Number(pc.y.toFixed(4)), Number(pc.z.toFixed(4))],
      normalizedCenter: [
        safeNorm(pc.x, box.min.x, size.x),
        safeNorm(pc.y, box.min.y, size.y),
        safeNorm(pc.z, box.min.z, size.z)
      ]
    };
  });

  return {
    cameraView: state.camView,
    boundingBoxYUp: {
      min: [Number(box.min.x.toFixed(4)), Number(box.min.y.toFixed(4)), Number(box.min.z.toFixed(4))],
      max: [Number(box.max.x.toFixed(4)), Number(box.max.y.toFixed(4)), Number(box.max.z.toFixed(4))],
      size: [Number(size.x.toFixed(4)), Number(size.y.toFixed(4)), Number(size.z.toFixed(4))],
      center: [Number(center.x.toFixed(4)), Number(center.y.toFixed(4)), Number(center.z.toFixed(4))]
    },
    partsAABB,
    bones: boneNodes
  };
}

export function buildCharacterJSON() {
  const h = state.heightScale;
  const bw = state.bodyWidth;
  return {
    schema: "toram_iruna_3d_spec_v2",
    characterName: state.name,
    style: {
      genre: "anime_mmorpg_lowpoly",
      shading: "anime_cel_inverted_hull",
      outlineEnabled: state.outline,
      targetPolyBudget: 2500
    },
    proportions: {
      bodyType: state.bodyType,
      heightCm: Number(state.heightCm.toFixed(1)),
      maxAnimeHeightCm: 165,
      weightKg: Number(state.weightKg.toFixed(1)),
      headUnitsTall: Number(state.headUnitsTall.toFixed(2)),
      bmi: Number((state.weightKg / Math.pow(state.heightCm / 100, 2)).toFixed(2)),
      heightScale: Number(h.toFixed(3)),
      headScale: Number(state.headScale.toFixed(2)),
      bodyWidthScale: Number(bw.toFixed(3))
    },
    face: {
      faceStyle: state.faceStyle,
      eyeStyle: state.eyeStyle,
      expression: state.expression,
      faceEngine: Object.assign({}, state.faceEngine),
      oddEye: state.oddEye,
      leftEyeColor: state.leftEyeColor,
      rightEyeColor: state.oddEye ? state.rightEyeColor : state.leftEyeColor,
      skinColor: state.skinColor
    },
    hair: {
      style: state.hairStyle,
      ahoge: state.ahoge,
      primaryColor: state.hairColor,
      highlightColor: state.hairHighlight
    },
    outfit: {
      style: state.outfitStyle,
      gloveStyle: state.gloveStyle,
      primaryColor: state.outfitPrimary,
      secondaryColor: state.outfitSecondary,
      accentColor: state.outfitAccent
    },
    equipment: {
      backSlot: state.backSlot,
      weaponColor: state.weaponColor
    },
    customParts: state.customParts || [],
    rig: {
      pose: state.pose,
      handPose: state.handPose,
      handEngine: {
        ...state.handEngine,
        customR: { ...state.handEngine.customR },
        customL: { ...state.handEngine.customL }
      },
      pianoEngine: {
        ...state.pianoEngine,
        playing: false
      },
      groundSnap: state.groundSnap,
      ikTarget: state.ikTarget,
      coordinateSystem: "Y_UP_SOURCE_CONVERT_TO_BLENDER_Z_UP",
      bones_blender_z_up: {
        hips: [0, 0, Number((0.82 * h).toFixed(3))],
        chest: [0, 0, Number((1.08 * h).toFixed(3))],
        head: [0, 0, Number((1.36 * h).toFixed(3))],
        shoulder_L: [Number((0.20 * bw * h).toFixed(3)), 0, Number((1.26 * h).toFixed(3))],
        shoulder_R: [Number((-0.20 * bw * h).toFixed(3)), 0, Number((1.26 * h).toFixed(3))],
        foot_L: [Number((0.10 * bw * h).toFixed(3)), 0, 0.05],
        foot_R: [Number((-0.10 * bw * h).toFixed(3)), 0, 0.05]
      }
    },
    skeletonPlan: Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType),
    worldMath: computeWorldState()
  };
}

export function applyCharacterJSON(input) {
  const obj = typeof input === 'string' ? JSON.parse(input) : input;
  if (obj.characterName) state.name = obj.characterName;
  if (obj.style && typeof obj.style.outlineEnabled === 'boolean') state.outline = obj.style.outlineEnabled;
  if (obj.proportions) {
    const pr = obj.proportions;
    if (pr.bodyType === 'Male' || pr.bodyType === 'Female') {
      state.bodyType = pr.bodyType;
      const bLbl = document.getElementById('bodyTypeLabel');
      if (bLbl) bLbl.textContent = state.bodyType;
    }
    if (typeof pr.headUnitsTall === 'number') state.headUnitsTall = pr.headUnitsTall;
    if (typeof pr.heightCm === 'number' || typeof pr.weightKg === 'number') {
      const solved = Biometrics.solveBodyFromWeight(
        typeof pr.heightCm === 'number' ? pr.heightCm : state.heightCm,
        typeof pr.weightKg === 'number' ? pr.weightKg : state.weightKg
      );
      state.heightCm = solved.heightCm;
      state.weightKg = solved.weightKg;
      state.heightScale = solved.heightScale;
      state.bodyWidth = solved.bodyWidth;
    } else {
      if (typeof pr.heightScale === 'number') state.heightScale = pr.heightScale;
      if (typeof pr.bodyWidthScale === 'number') state.bodyWidth = pr.bodyWidthScale;
      const wSolved = Biometrics.solveWeightFromScale(state.heightScale, state.bodyWidth);
      state.heightCm = wSolved.heightCm;
      state.weightKg = wSolved.weightKg;
    }
    if (typeof pr.headScale === 'number') state.headScale = pr.headScale;
  }
  if (obj.face) {
    if (obj.face.faceStyle) state.faceStyle = obj.face.faceStyle;
    if (obj.face.eyeStyle) state.eyeStyle = obj.face.eyeStyle;
    if (obj.face.expression) state.expression = obj.face.expression;
    if (typeof obj.face.oddEye === 'boolean') state.oddEye = obj.face.oddEye;
    if (obj.face.leftEyeColor) state.leftEyeColor = obj.face.leftEyeColor;
    if (obj.face.rightEyeColor) state.rightEyeColor = obj.face.rightEyeColor;
    if (obj.face.skinColor) state.skinColor = obj.face.skinColor;
    if (obj.face.faceEngine && typeof obj.face.faceEngine === 'object') {
      Object.assign(state.faceEngine, obj.face.faceEngine);
    }
  }
  if (obj.hair) {
    if (obj.hair.style) state.hairStyle = obj.hair.style;
    if (typeof obj.hair.ahoge === 'boolean') state.ahoge = obj.hair.ahoge;
    if (obj.hair.primaryColor) state.hairColor = obj.hair.primaryColor;
    if (obj.hair.highlightColor) state.hairHighlight = obj.hair.highlightColor;
  }
  if (obj.outfit) {
    if (obj.outfit.style) state.outfitStyle = obj.outfit.style;
    if (obj.outfit.gloveStyle) {
      state.gloveStyle = obj.outfit.gloveStyle;
      const gLbl = document.getElementById('gloveStyleLabel');
      if (gLbl) gLbl.textContent = state.gloveStyle;
    }
    if (obj.outfit.primaryColor) state.outfitPrimary = obj.outfit.primaryColor;
    if (obj.outfit.secondaryColor) state.outfitSecondary = obj.outfit.secondaryColor;
    if (obj.outfit.accentColor) state.outfitAccent = obj.outfit.accentColor;
  }
  if (obj.equipment) {
    if (obj.equipment.backSlot) state.backSlot = obj.equipment.backSlot;
    if (obj.equipment.weaponColor) state.weaponColor = obj.equipment.weaponColor;
  }
  if (Array.isArray(obj.customParts)) state.customParts = obj.customParts;
  if (obj.rig) {
    if (obj.rig.pose) state.pose = obj.rig.pose;
    if (obj.rig.handPose) {
      state.handPose = obj.rig.handPose;
      state.handEngine.poseR = obj.rig.handPose;
      if (state.handEngine.mirror) state.handEngine.poseL = obj.rig.handPose;
      const hLbl = document.getElementById('handPoseLabel');
      if (hLbl) hLbl.textContent = state.handPose;
    }
    if (obj.rig.handEngine && typeof obj.rig.handEngine === 'object') {
      const heIn = obj.rig.handEngine;
      const { customR, customL, ...rest } = heIn;
      Object.assign(state.handEngine, rest);
      if (customR && typeof customR === 'object') Object.assign(state.handEngine.customR, customR);
      if (customL && typeof customL === 'object') Object.assign(state.handEngine.customL, customL);
    }
    if (obj.rig.pianoEngine && typeof obj.rig.pianoEngine === 'object') {
      Object.assign(state.pianoEngine, obj.rig.pianoEngine, { playing: false });
    }
    if (typeof obj.rig.groundSnap === 'boolean') state.groundSnap = obj.rig.groundSnap;
    if (obj.rig.ikTarget) state.ikTarget = Object.assign({}, state.ikTarget, obj.rig.ikTarget);
  }
  rebuildCharacter();
  if (window.TORAM_ENGINE && window.TORAM_ENGINE.hand && window.TORAM_ENGINE.hand.syncUI) {
    window.TORAM_ENGINE.hand.syncUI();
  }
  if (window.TORAM_ENGINE && window.TORAM_ENGINE.piano && window.TORAM_ENGINE.piano.syncUI) {
    window.TORAM_ENGINE.piano.syncUI();
  }
  return buildCharacterJSON();
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function prepareExportScene() {
  charRoot.updateMatrixWorld(true);
  const exportGroup = charRoot.clone(true);
  const toRemove = [];
  exportGroup.traverse((child) => {
    if (child.userData && child.userData.isOutline) {
      toRemove.push(child);
    } else if (child.isMesh && child.material) {
      const m = child.material;
      if (m.userData && m.userData.baseColor) {
        const texMap = (m.uniforms && m.uniforms.uUseMap && m.uniforms.uUseMap.value > 0.5 && m.uniforms.uMap) ? m.uniforms.uMap.value : null;
        child.material = new THREE.MeshStandardMaterial({
          color: texMap ? new THREE.Color('#ffffff') : new THREE.Color(m.userData.baseColor),
          map: texMap || null,
          roughness: 0.82,
          metalness: 0.05
        });
      }
    }
  });
  toRemove.forEach((n) => n.parent && n.parent.remove(n));
  exportGroup.updateMatrixWorld(true);
  return exportGroup;
}

function collectExportMeshes(exportGroup) {
  const items = [];
  exportGroup.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    if (child.material && child.material.transparent && child.material.opacity < 0.7) return; // skip semi-transparent AO overlays for clean manifold meshes
    const geo = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    geo.applyMatrix4(child.matrixWorld);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const col = (child.material && child.material.color) ? child.material.color : new THREE.Color('#cccccc');
    items.push({ name: (child.name || 'Mesh').replace(/[^a-zA-Z0-9_]/g, '_'), geo, color: col });
  });
  return items;
}

export function exportGLB(binary = true) {
  if (typeof THREE.GLTFExporter === 'undefined') {
    showToast('GLTFExporter loading...');
    return;
  }
  const exportGroup = prepareExportScene();
  const exporter = new THREE.GLTFExporter();
  const ext = binary ? 'glb' : 'gltf';
  exporter.parse(
    exportGroup,
    (result) => {
      const blob = binary
        ? new Blob([result], { type: 'model/gltf-binary' })
        : new Blob([JSON.stringify(result, null, 2)], { type: 'model/gltf+json' });
      triggerBlobDownload(blob, `${state.name.toLowerCase()}.${ext}`);
      showToast(`Exported .${ext}`);
    },
    { binary }
  );
}

export function exportOBJ() {
  const items = collectExportMeshes(prepareExportScene());
  const out = ['# Toram Engine — Wavefront OBJ Export\n'];
  let vOffset = 1;
  items.forEach((it) => {
    out.push(`o ${it.name}\n`);
    const pos = it.geo.attributes.position;
    const norm = it.geo.attributes.normal;
    const uv = it.geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      out.push(`v ${pos.getX(i).toFixed(5)} ${pos.getY(i).toFixed(5)} ${pos.getZ(i).toFixed(5)}\n`);
    }
    if (uv) {
      for (let i = 0; i < uv.count; i++) {
        out.push(`vt ${uv.getX(i).toFixed(5)} ${uv.getY(i).toFixed(5)}\n`);
      }
    }
    for (let i = 0; i < norm.count; i++) {
      out.push(`vn ${norm.getX(i).toFixed(5)} ${norm.getY(i).toFixed(5)} ${norm.getZ(i).toFixed(5)}\n`);
    }
    for (let i = 0; i < pos.count; i += 3) {
      const a = vOffset + i, b = vOffset + i + 1, c = vOffset + i + 2;
      if (uv) out.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}\n`);
      else out.push(`f ${a}//${a} ${b}//${b} ${c}//${c}\n`);
    }
    vOffset += pos.count;
    it.geo.dispose();
  });
  triggerBlobDownload(new Blob(out, { type: 'text/plain;charset=utf-8' }), `${state.name.toLowerCase()}.obj`);
  showToast('Exported .obj');
}

export function exportSTL() {
  const items = collectExportMeshes(prepareExportScene());
  let totalTris = 0;
  items.forEach((it) => { totalTris += Math.floor(it.geo.attributes.position.count / 3); });
  const buf = new ArrayBuffer(84 + totalTris * 50);
  const dv = new DataView(buf);
  const header = 'Toram Engine Binary STL';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, totalTris, true);
  let off = 84;
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
  const cb = new THREE.Vector3(), ab = new THREE.Vector3();
  items.forEach((it) => {
    const pos = it.geo.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      vA.fromBufferAttribute(pos, i);
      vB.fromBufferAttribute(pos, i + 1);
      vC.fromBufferAttribute(pos, i + 2);
      cb.subVectors(vC, vB); ab.subVectors(vA, vB); cb.cross(ab).normalize();
      dv.setFloat32(off, cb.x, true); off += 4;
      dv.setFloat32(off, cb.y, true); off += 4;
      dv.setFloat32(off, cb.z, true); off += 4;
      [vA, vB, vC].forEach((v) => {
        dv.setFloat32(off, v.x, true); off += 4;
        dv.setFloat32(off, v.y, true); off += 4;
        dv.setFloat32(off, v.z, true); off += 4;
      });
      dv.setUint16(off, 0, true); off += 2;
    }
    it.geo.dispose();
  });
  triggerBlobDownload(new Blob([buf], { type: 'application/octet-stream' }), `${state.name.toLowerCase()}.stl`);
  showToast('Exported .stl');
}

export function exportPLY() {
  const items = collectExportMeshes(prepareExportScene());
  let totalVerts = 0, totalFaces = 0;
  items.forEach((it) => {
    totalVerts += it.geo.attributes.position.count;
    totalFaces += Math.floor(it.geo.attributes.position.count / 3);
  });
  const out = [
    'ply\nformat ascii 1.0\ncomment Toram Engine\n',
    `element vertex ${totalVerts}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\n`,
    `element face ${totalFaces}\nproperty list uchar int vertex_indices\nend_header\n`
  ];
  items.forEach((it) => {
    const pos = it.geo.attributes.position;
    const r = Math.round(it.color.r * 255), g = Math.round(it.color.g * 255), b = Math.round(it.color.b * 255);
    for (let i = 0; i < pos.count; i++) {
      out.push(`${pos.getX(i).toFixed(5)} ${pos.getY(i).toFixed(5)} ${pos.getZ(i).toFixed(5)} ${r} ${g} ${b}\n`);
    }
  });
  let vIdx = 0;
  items.forEach((it) => {
    const count = it.geo.attributes.position.count;
    for (let i = 0; i < count; i += 3) {
      out.push(`3 ${vIdx + i} ${vIdx + i + 1} ${vIdx + i + 2}\n`);
    }
    vIdx += count;
    it.geo.dispose();
  });
  triggerBlobDownload(new Blob(out, { type: 'text/plain;charset=utf-8' }), `${state.name.toLowerCase()}.ply`);
  showToast('Exported .ply');
}

export function exportDAE() {
  const items = collectExportMeshes(prepareExportScene());
  const geoms = [], nodes = [];
  items.forEach((it, idx) => {
    const id = `${it.name}_${idx}`;
    const pos = it.geo.attributes.position;
    const norm = it.geo.attributes.normal;
    const pArr = [], nArr = [], idxArr = [];
    for (let i = 0; i < pos.count; i++) {
      pArr.push(pos.getX(i).toFixed(5), pos.getY(i).toFixed(5), pos.getZ(i).toFixed(5));
      nArr.push(norm.getX(i).toFixed(5), norm.getY(i).toFixed(5), norm.getZ(i).toFixed(5));
      idxArr.push(i, i);
    }
    geoms.push(`<geometry id="${id}-geo" name="${id}"><mesh>
      <source id="${id}-pos"><float_array id="${id}-pos-arr" count="${pArr.length}">${pArr.join(' ')}</float_array><technique_common><accessor source="#${id}-pos-arr" count="${pos.count}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
      <source id="${id}-nrm"><float_array id="${id}-nrm-arr" count="${nArr.length}">${nArr.join(' ')}</float_array><technique_common><accessor source="#${id}-nrm-arr" count="${norm.count}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
      <vertices id="${id}-verts"><input semantic="POSITION" source="#${id}-pos"/></vertices>
      <triangles count="${Math.floor(pos.count / 3)}"><input semantic="VERTEX" source="#${id}-verts" offset="0"/><input semantic="NORMAL" source="#${id}-nrm" offset="1"/><p>${idxArr.join(' ')}</p></triangles>
    </mesh></geometry>`);
    nodes.push(`<node id="${id}-node" name="${id}" type="NODE"><instance_geometry url="#${id}-geo"/></node>`);
    it.geo.dispose();
  });
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><up_axis>Y_UP</up_axis></asset>
  <library_geometries>${geoms.join('\n')}</library_geometries>
  <library_visual_scenes><visual_scene id="Scene" name="Scene">${nodes.join('\n')}</visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>`;
  triggerBlobDownload(new Blob([xml], { type: 'model/vnd.collada+xml' }), `${state.name.toLowerCase()}.dae`);
  showToast('Exported .dae');
}

export function exportUSDA() {
  const items = collectExportMeshes(prepareExportScene());
  const out = ['#usda 1.0\n(\n    defaultPrim = "ToramCharacter"\n    metersPerUnit = 1\n    upAxis = "Y"\n)\n\ndef Xform "ToramCharacter"\n{\n'];
  items.forEach((it, idx) => {
    const name = `${it.name}_${idx}`;
    const pos = it.geo.attributes.position;
    const pts = [], counts = [], indices = [];
    for (let i = 0; i < pos.count; i++) {
      pts.push(`(${pos.getX(i).toFixed(5)}, ${pos.getY(i).toFixed(5)}, ${pos.getZ(i).toFixed(5)})`);
      indices.push(i);
      if (i % 3 === 0) counts.push(3);
    }
    out.push(`    def Mesh "${name}"\n    {\n`);
    out.push(`        int[] faceVertexCounts = [${counts.join(', ')}]\n`);
    out.push(`        int[] faceVertexIndices = [${indices.join(', ')}]\n`);
    out.push(`        point3f[] points = [${pts.join(', ')}]\n`);
    out.push(`        color3f[] primvars:displayColor = [(${it.color.r.toFixed(3)}, ${it.color.g.toFixed(3)}, ${it.color.b.toFixed(3)})]\n`);
    out.push(`    }\n`);
    it.geo.dispose();
  });
  out.push('}\n');
  triggerBlobDownload(new Blob(out, { type: 'text/plain;charset=utf-8' }), `${state.name.toLowerCase()}.usda`);
  showToast('Exported .usda');
}

export function exportModel(format) {
  const fmt = String(format || 'glb').toLowerCase();
  if (fmt === 'glb') exportGLB(true);
  else if (fmt === 'gltf') exportGLB(false);
  else if (fmt === 'obj') exportOBJ();
  else if (fmt === 'stl') exportSTL();
  else if (fmt === 'ply') exportPLY();
  else if (fmt === 'dae') exportDAE();
  else if (fmt === 'usda') exportUSDA();
  else if (fmt === 'py') downloadPy();
  else if (fmt === 'json') downloadJson();
}

export function buildAIPrompt(jsonObj) {
  return `คุณคือผู้เชี่ยวชาญ Blender Python (bpy) และ 3D Anime Character Modeling สไตล์ Toram Online / Iruna Online

ช่วยวิเคราะห์ไฟล์ JSON สเปกตัวละครด้านล่าง แล้วเขียนสคริปต์ Python (.py) สำหรับรันใน Blender 4.x เพื่อสร้างโมเดล Low-Poly Anime พร้อม:
1. Mesh ตัวละครแยกชิ้นส่วนและ customParts ตามพิกัดใน JSON
2. Armature (กระดูก) ตามพิกัดใน JSON และ Shape Keys สำหรับสีหน้า (${jsonObj.face.expression})
3. Material แบบ Cel-Shaded + Solidify Inverted-Hull Line Art

Character JSON Spec:
\`\`\`json
${JSON.stringify(jsonObj, null, 2)}
\`\`\``;
}

export function buildBlenderPython(jsonObj) {
  const hexToRgb = (hex) => {
    const clean = (hex || '#ffffff').replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16) / 255;
    const g = parseInt(clean.substring(2, 4), 16) / 255;
    const b = parseInt(clean.substring(4, 6), 16) / 255;
    return `(${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)}, 1.0)`;
  };
  const p = jsonObj.proportions;
  const b = jsonObj.rig.bones_blender_z_up;

  return `import bpy
import json

SPEC_JSON = r'''${JSON.stringify(jsonObj)}'''
spec = json.loads(SPEC_JSON)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

def make_toon_mat(name, rgba):
mat = bpy.data.materials.new(name=name)
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
if bsdf:
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = 0.85
return mat

mat_skin = make_toon_mat("Mat_Skin", ${hexToRgb(jsonObj.face.skinColor)})
mat_hair = make_toon_mat("Mat_Hair", ${hexToRgb(jsonObj.hair.primaryColor)})
mat_pri  = make_toon_mat("Mat_Outfit_Primary", ${hexToRgb(jsonObj.outfit.primaryColor)})
mat_sec  = make_toon_mat("Mat_Outfit_Secondary", ${hexToRgb(jsonObj.outfit.secondaryColor)})
mat_acc  = make_toon_mat("Mat_Outfit_Accent", ${hexToRgb(jsonObj.outfit.accentColor)})
mat_wpn  = make_toon_mat("Mat_Weapon", ${hexToRgb(jsonObj.equipment.weaponColor)})

mat_ink = bpy.data.materials.new(name="Mat_Ink_Outline")
mat_ink.use_nodes = True
mat_ink.use_backface_culling = True
ink_bsdf = mat_ink.node_tree.nodes.get("Principled BSDF")
if ink_bsdf:
ink_bsdf.inputs["Base Color"].default_value = (0.02, 0.02, 0.03, 1.0)
ink_bsdf.inputs["Emission Color"].default_value = (0.02, 0.02, 0.03, 1.0)
ink_bsdf.inputs["Emission Strength"].default_value = 1.0

def add_part(kind, name, loc, scale, mat, rot=(0,0,0)):
k = kind.upper()
if k == 'CUBE' or k == 'BOX':
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
elif k == 'SPHERE':
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, location=loc, rotation=rot)
elif k == 'CONE':
    bpy.ops.mesh.primitive_cone_add(vertices=8, location=loc, rotation=rot)
else:
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, location=loc, rotation=rot)
obj = bpy.context.active_object
obj.name = name
obj.scale = scale
obj.data.materials.append(mat)
if spec.get("style", {}).get("outlineEnabled", True):
    obj.data.materials.append(mat_ink)
    sol = obj.modifiers.new(name="LineArt_Outline", type='SOLIDIFY')
    sol.thickness = 0.003
    sol.offset = -1.0
    sol.use_flip_normals = True
    sol.material_offset = 1
return obj

h = ${p.heightScale}
bw = ${p.bodyWidthScale}
hs = ${p.headScale}

add_part('CYL', "Torso_${jsonObj.outfit.style}", (0, 0, 1.05 * h), (0.16 * bw * h, 0.13 * bw * h, 0.20 * h), mat_pri)
add_part('CYL', "Hips", (0, 0, 0.82 * h), (0.15 * bw * h, 0.13 * bw * h, 0.08 * h), mat_sec)
head_obj = add_part('SPHERE', "Head_${jsonObj.face.faceStyle}", (0, 0, 1.48 * h), (0.21 * hs * h, 0.20 * hs * h, 0.22 * hs * h), mat_skin)
head_obj.shape_key_add(name="Basis")
head_obj.shape_key_add(name="Expr_${jsonObj.face.expression}")
add_part('SPHERE', "HairCap_${jsonObj.hair.style}", (0, -0.015, 1.52 * h), (0.225 * hs * h, 0.215 * hs * h, 0.22 * hs * h), mat_hair)

arm_angle = 0.65 if "${jsonObj.rig.pose}" == "A-Pose" else (1.48 if "${jsonObj.rig.pose}" == "T-Pose" else 0.24)
for side, sgn in [("L", 1), ("R", -1)]:
add_part('CYL', f"Arm_{side}", (sgn * 0.24 * bw * h, 0, 1.12 * h), (0.05 * h, 0.05 * h, 0.18 * h), mat_sec, rot=(0, sgn * arm_angle, 0))
add_part('CYL', f"Leg_{side}", (sgn * 0.10 * bw * h, 0, 0.42 * h), (0.065 * h, 0.065 * h, 0.36 * h), mat_acc)

if "${jsonObj.equipment.backSlot}" != "None":
add_part('CUBE', "Back_${jsonObj.equipment.backSlot}", (0, 0.18 * bw * h, 1.05 * h), (0.05 * h, 0.04 * h, 0.48 * h), mat_wpn, rot=(0, 0.8, 0))

for idx, cp in enumerate(spec.get("customParts", [])):
pos = cp.get("pos", [0, 0, 1.0])
sc = cp.get("scale", [0.1, 0.1, 0.1])
rot = cp.get("rot", [0, 0, 0])
cmat = make_toon_mat(f"Mat_Custom_{idx}", (0.9, 0.3, 0.4, 1.0))
add_part(cp.get("shape", "CUBE"), cp.get("name", f"Custom_{idx}"), (pos[0], pos[2], pos[1] + 1.0), sc, cmat, rot=rot)

bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
arm = bpy.context.active_object
arm.name = "${jsonObj.characterName}_Rig"
eb = arm.data.edit_bones
eb.remove(eb[0])

def add_bone(name, head_co, tail_co, parent=None):
bone = eb.new(name)
bone.head = head_co
bone.tail = tail_co
if parent:
    bone.parent = parent
return bone

b_hips = add_bone("Hips", ${JSON.stringify(b.hips)}, (0, 0, ${b.hips[2] + 0.12}))
b_chest = add_bone("Chest", ${JSON.stringify(b.chest)}, (0, 0, ${b.chest[2] + 0.16}), b_hips)
add_bone("Head", ${JSON.stringify(b.head)}, (0, 0, ${b.head[2] + 0.22}), b_chest)
add_bone("Arm_L", ${JSON.stringify(b.shoulder_L)}, (${b.shoulder_L[0] + 0.22}, 0, ${b.shoulder_L[2] - 0.12}), b_chest)
add_bone("Arm_R", ${JSON.stringify(b.shoulder_R)}, (${b.shoulder_R[0] - 0.22}, 0, ${b.shoulder_R[2] - 0.12}), b_chest)
add_bone("Leg_L", (${b.foot_L[0]}, 0, ${b.hips[2]}), ${JSON.stringify(b.foot_L)}, b_hips)
add_bone("Leg_R", (${b.foot_R[0]}, 0, ${b.hips[2]}), ${JSON.stringify(b.foot_R)}, b_hips)

bpy.ops.object.mode_set(mode='OBJECT')
print("Loaded Toram/Iruna character:", spec["characterName"])
`;
}

// =========================================================
