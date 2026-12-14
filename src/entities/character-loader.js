import { appState, charRefs } from '../core/state.js';
import { modelBadgeEl, showToast } from '../ui/hud.js';
import { scene } from '../core/scene.js';
import { Biometrics, state, charRoot, allMeshes, makeAnimeMat, inkShaderMat, hairKinState } from '../engine/toram-core.js';
import { buildR16BlockyCharacter } from '../engine/r16-builder.js';
import { createRobloxFaceBaseTexture } from '../engine/r16-textures.js';

// 6. CHARACTER MOUNTING, EXACT BUILT-IN BUILDER & GLB/JSON IMPORTER
// =========================================================================
charRefs.leftArmChains = null;

export function clearCharRoot() {
  charRoot.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => { if (m && m !== inkShaderMat && m.dispose) m.dispose(); });
    }
  });
  while (charRoot.children.length) charRoot.remove(charRoot.children[0]);
  allMeshes.length = 0;
  charRefs.r16EyeGroups = [];
  charRefs.r16BrowGroups = [];
  charRefs.r16HairSprings = [];
  charRefs.handRig = { L: null, R: null };
  hairKinState.initialized = false;
  charRefs.combatSword = null;
  charRefs.leftChainHook = null;
  charRefs.leftArmChains = null;
  faceExprCtrl.mesh = null;
  faceExprCtrl.currentKey = 'relaxed';
}

export const faceExprCtrl = {
  mesh: null,
  textures: { relaxed: null, run: null, combat: null },
  currentKey: 'relaxed'
};

function initDynamicFaceExpressions() {
  let fMesh = null;
  charRoot.traverse((node) => {
    if (node.isMesh && node.name === 'FaceBase_Curved') fMesh = node;
  });
  if (!fMesh) return;
  const feCur = state.faceEngine || {};
  const common = {
    browStyle: feCur.browStyle || 'Arched',
    blushStyle: feCur.blushStyle || 'Soft',
    expression: 'Neutral',
    eyeSpacing: feCur.eyeSpacing || 1.0,
    eyeY: feCur.eyeY || 0
  };
  faceExprCtrl.mesh = fMesh;
  faceExprCtrl.textures.relaxed = fMesh.material.map;
  faceExprCtrl.textures.run = createRobloxFaceBaseTexture({ ...common, mouthStyle: 'Flat', mouthScale: 0.78 });
  faceExprCtrl.textures.combat = createRobloxFaceBaseTexture({ ...common, mouthStyle: 'Pout', mouthScale: 0.92 });
  faceExprCtrl.currentKey = 'relaxed';
}

export function attachCombatSword(handNode) {
  if (!handNode) return;
  const sword = new THREE.Group();
  sword.name = 'CombatSword';
  sword.position.set(0.014, -0.048, 0.030);
  sword.rotation.x = Math.PI * 0.46;

  const bladeMat = makeAnimeMat('#e2f2ff');
  const hiltMat = makeAnimeMat('#334155');
  const guardMat = makeAnimeMat('#e5b94c');

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 0.28, 6), hiltMat);
  grip.position.y = -0.05;
  sword.add(grip);
  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.035, 6), guardMat);
  pommel.position.y = -0.195;
  sword.add(pommel);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.024, 0.036), guardMat);
  guard.position.y = 0.085;
  sword.add(guard);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.64, 0.014), bladeMat);
  blade.position.y = 0.41;
  const bOut = new THREE.Mesh(blade.geometry, inkShaderMat);
  bOut.userData.isOutline = true;
  blade.add(bOut);
  sword.add(blade);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.030, 0.12, 4), bladeMat);
  tip.position.y = 0.79;
  tip.rotation.y = Math.PI / 4;
  sword.add(tip);

  // Exact world-space markers glued to the sword blade for 1:1 seamless anime ribbon slash trail!
  const baseMarker = new THREE.Object3D();
  baseMarker.position.set(0, 0.12, 0);
  sword.add(baseMarker);
  const tipMarker = new THREE.Object3D();
  tipMarker.position.set(0, 1.18, 0);
  sword.add(tipMarker);
  sword.userData.baseMarker = baseMarker;
  sword.userData.tipMarker = tipMarker;

  sword.visible = false; // Appears cleanly during attack!
  handNode.add(sword);
  charRefs.combatSword = sword;
}

export function attachLeftChainHook(elbowNode, handNode) {
  const darkSteelMat = makeAnimeMat('#3f3f46');
  const linkSteelMat = makeAnimeMat('#52525b');
  const bladeSteelMat = makeAnimeMat('#e2e8f0');
  const wrapCrimsonMat = makeAnimeMat('#be123c');

  // 1. Tightly Spiraled Gothic Steel Chains Wrapped Around the Left Forearm!
  if (elbowNode) {
    const armChainGrp = new THREE.Group();
    armChainGrp.name = 'LeftArmChains';

    // Crimson under-wrap band near wrist
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.11, 10), wrapCrimsonMat);
    band.position.set(0, -0.115, 0);
    armChainGrp.add(band);

    // 6 diagonal overlapping dark-steel chain coils spiraling from elbow down to wrist!
    for (let i = 0; i < 6; i++) {
      const yPos = -0.025 - i * 0.026;
      const rad = 0.062 - i * 0.0018;
      const coil = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.0115, 6, 14), i % 2 === 0 ? darkSteelMat : linkSteelMat);
      coil.position.set(0, yPos, 0);
      coil.rotation.x = Math.PI * 0.5 + (i % 2 === 0 ? 0.24 : -0.22);
      coil.rotation.y = i * 0.55;
      armChainGrp.add(coil);

      // Interlocking vertical chain studs around the wrap for crisp silhouette detail
      const studAng = i * 1.15;
      const stud = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.006, 5, 8), linkSteelMat);
      stud.position.set(Math.cos(studAng) * rad, yPos, Math.sin(studAng) * rad);
      stud.rotation.y = studAng + Math.PI * 0.5;
      armChainGrp.add(stud);
    }

    // Glowing crimson-magenta rune clasp on the outer wrist cuff
    const clasp = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.022, 0),
      new THREE.MeshBasicMaterial({ color: 0xff2ea6 })
    );
    clasp.position.set(0.058, -0.145, 0.022);
    armChainGrp.add(clasp);

    // Short hanging slack chain tail (3 links) draping off the outer forearm
    for (let j = 0; j < 3; j++) {
      const tailLink = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0055, 5, 8), darkSteelMat);
      tailLink.position.set(0.062 + j * 0.008, -0.17 - j * 0.024, -0.012);
      tailLink.rotation.y = (j % 2) * (Math.PI * 0.5);
      armChainGrp.add(tailLink);
    }

    armChainGrp.visible = true;
    elbowNode.add(armChainGrp);
    charRefs.leftArmChains = armChainGrp;
  }

  // 2. Freely Dangling Barbed Grappling Hook Hanging from a 4-Link Chain Below the Left Wrist!
  const mountNode = handNode || elbowNode;
  if (mountNode) {
    const hookGrp = new THREE.Group();
    hookGrp.name = 'LeftChainHook';
    // Pivots cleanly off the underside/outer rim of the left wrist so the hand stays 100% free to grip the sword!
    hookGrp.position.set(0.042, -0.025, -0.01);

    // 4 dangling steel chain links hanging downward from the wrist cuff
    for (let k = 0; k < 4; k++) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0055, 5, 8), k % 2 === 0 ? darkSteelMat : linkSteelMat);
      link.position.set(0, -0.024 - k * 0.028, 0);
      link.rotation.y = (k % 2) * (Math.PI * 0.5);
      hookGrp.add(link);
    }

    // Hanging gothic barbed grappling hook pointing downward at the end of the dangling chain
    const headY = -0.145;
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.025, 0.045, 8), darkSteelMat);
    socket.position.y = headY;
    hookGrp.add(socket);

    const coreGlow = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.020, 0),
      new THREE.MeshBasicMaterial({ color: 0xff2ea6 })
    );
    coreGlow.position.y = headY - 0.03;
    hookGrp.add(coreGlow);
    hookGrp.userData.coreMat = coreGlow.material;

    const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.135, 4), bladeSteelMat);
    spearTip.position.y = headY - 0.105;
    spearTip.rotation.x = Math.PI;
    spearTip.rotation.y = Math.PI / 4;
    hookGrp.add(spearTip);

    for (const side of [-1, 1]) {
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.115, 4), bladeSteelMat);
      prong.position.set(side * 0.056, headY - 0.045, 0);
      prong.rotation.z = side * 0.88;
      hookGrp.add(prong);
    }

    hookGrp.visible = true;
    mountNode.add(hookGrp);
    charRefs.leftChainHook = hookGrp;
  }
}

export function snapshotRestTransforms(rootObj) {
  const found = {};
  const rigNames = [
    'Rig_Root', 'Rig_Hips', 'Rig_Chest', 'Rig_Neck', 'Rig_Head',
    'Rig_Arm_L', 'Rig_Elbow_L', 'Rig_Hand_L',
    'Rig_Arm_R', 'Rig_Elbow_R', 'Rig_Hand_R',
    'Rig_Leg_L', 'Rig_Knee_L', 'Rig_Foot_L',
    'Rig_Leg_R', 'Rig_Knee_R', 'Rig_Foot_R'
  ];
  rootObj.traverse((node) => {
    if (!node.name) return;
    for (const rName of rigNames) {
      if (node.name === rName || node.name.indexOf(rName) === 0) {
        found[rName] = node;
        if (!node.userData.restPos) {
          node.userData.restPos = node.position.clone();
          node.userData.restRot = node.rotation.clone();
        }
      }
    }
  });
  return found;
}

export function prepareMaterialsForToggle(rootObj, isGLB) {
  rootObj.traverse((node) => {
    if (!node.isMesh || node.userData.isOutline) return;
    if (node.userData.shaderPrepared) return;

    const lowerName = (node.name || '').toLowerCase();
    const origMats = Array.isArray(node.material) ? node.material : [node.material];

    const celMats = [];
    const pbrMats = [];

    origMats.forEach((m) => {
      if (!m) {
        const c = makeAnimeMat('#cccccc');
        celMats.push(c);
        pbrMats.push(new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.82 }));
        return;
      }

      // Preserve transparent / alpha-cutout decals (eyes, brows, blush, mouth) untouched!
      const isDecal = m.transparent || (m.alphaTest && m.alphaTest > 0) || /eye|brow|mouth|blush|decal|pupil|iris/.test(lowerName);
      if (isDecal) {
        if (isGLB && m.map) {
          m.map.encoding = THREE.sRGBEncoding;
          m.needsUpdate = true;
        }
        const cleanDecal = isGLB
          ? new THREE.MeshBasicMaterial({
              map: m.map || null,
              color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
              transparent: true,
              alphaTest: m.alphaTest || 0.04,
              side: m.side || THREE.FrontSide,
              depthWrite: false
            })
          : m;
        celMats.push(cleanDecal);
        pbrMats.push(cleanDecal);
        return;
      }

      const isSkinPart = /head|face|skin|neck|hand|arm|forearm/.test(lowerName) && !/hair|sleeve|shirt|tunic|wrist|belt|pant|boot|shoe|buckle|gold|glove|gauntlet|knuckle|cloth_|armor_/.test(lowerName);
      const isHairPart = /hair|ahoge|bang|sideburn/.test(lowerName);

      if (m.isShaderMaterial && m.uniforms && m.uniforms.uColor) {
        const texMap = (m.uniforms.uUseMap && m.uniforms.uUseMap.value > 0.5 && m.uniforms.uMap) ? m.uniforms.uMap.value : null;
        const pbr = new THREE.MeshStandardMaterial({
          color: texMap ? new THREE.Color(0xffffff) : m.uniforms.uColor.value.clone(),
          map: texMap,
          roughness: 0.82,
          metalness: 0.05
        });
        celMats.push(m);
        pbrMats.push(pbr);
      } else {
        const hex = m.color ? ('#' + m.color.getHexString()) : '#ffffff';
        if (m.map) {
          m.map.encoding = THREE.sRGBEncoding;
          m.map.needsUpdate = true;
        }
        const cel = makeAnimeMat(hex, {
          isFace: isSkinPart,
          isHair: isHairPart,
          map: m.map || null
        });
        celMats.push(cel);
        pbrMats.push(m);
      }
    });

    node.userData.celMaterial = Array.isArray(node.material) ? celMats : celMats[0];
    node.userData.origMaterial = Array.isArray(node.material) ? pbrMats : pbrMats[0];
    node.userData.shaderPrepared = true;
    node.material = appState.useCelShader ? node.userData.celMaterial : node.userData.origMaterial;
    const isDecalMesh = /eye|brow|mouth|blush|decal|shadow|outline|pupil|iris|facebase/.test(lowerName)
      || (origMats[0] && (origMats[0].transparent || (origMats[0].alphaTest && origMats[0].alphaTest > 0)));
    if (!isDecalMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }

    // Add screen-space ink outline to opaque imported GLB meshes (skipping decals/eyes/brows)
    if (isGLB) {
      const skipOutline = /eye|brow|mouth|blush|decal|shadow|outline|pupil|iris/.test(lowerName)
        || (origMats[0] && (origMats[0].transparent || (origMats[0].alphaTest && origMats[0].alphaTest > 0)));
      const hasOutline = node.children.some((c) => c.userData && c.userData.isOutline);
      if (!skipOutline && !hasOutline && node.geometry) {
        const outMesh = new THREE.Mesh(node.geometry, inkShaderMat);
        outMesh.userData.isOutline = true;
        outMesh.visible = appState.showOutlines;
        node.add(outMesh);
      }
    }
  });
}

export function cachePlayerHitMaterials() {
  charRefs.playerHitMats = [];
  const seen = new Set();
  charRoot.traverse((node) => {
    if (!node.isMesh || (node.userData && node.userData.isOutline)) return;
    const lowerName = (node.name || '').toLowerCase();
    if (/eye|brow|mouth|blush|decal|shadow|outline|pupil|iris|facebase/.test(lowerName)) return;
    const mats = [];
    const addM = (m) => {
      if (!m) return;
      if (Array.isArray(m)) m.forEach(addM);
      else if (!seen.has(m)) {
        seen.add(m);
        if (m.isShaderMaterial && m.uniforms && m.uniforms.uColor) {
          if (!m.userData.baseHitColor) m.userData.baseHitColor = m.uniforms.uColor.value.clone();
          mats.push(m);
        } else if (m.color && !m.transparent) {
          if (!m.userData.baseHitColor) m.userData.baseHitColor = m.color.clone();
          mats.push(m);
        }
      }
    };
    addM(node.userData.celMaterial);
    addM(node.userData.origMaterial);
    addM(node.material);
    mats.forEach((m) => charRefs.playerHitMats.push(m));
  });
}

export function applyShaderAndOutlineVisibility() {
  charRoot.traverse((node) => {
    if (node.userData && node.userData.isOutline) {
      node.visible = appState.showOutlines;
    } else if (node.isMesh && node.userData.shaderPrepared) {
      node.material = appState.useCelShader ? node.userData.celMaterial : node.userData.origMaterial;
    }
  });
  scene.traverse((node) => {
    if (node.userData && node.userData.isOutline) {
      node.visible = appState.showOutlines;
    }
  });
}

export function buildExactToramCharacter(badgeLabel) {
  clearCharRoot();
  charRefs.isImportedGLB = false;

  const skinMat = makeAnimeMat(state.skinColor, { isFace: true });
  const outPriMat = makeAnimeMat(state.outfitPrimary);
  const outSecMat = makeAnimeMat(state.outfitSecondary);
  const outAccMat = makeAnimeMat(state.outfitAccent);

  const sk = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType);
  const r16 = buildR16BlockyCharacter(sk, { skinMat, outPriMat, outSecMat, outAccMat });

  charRefs.boneRigRef = r16;
  charRefs.handRig = r16.handRig || { L: null, R: null };

  // Ground feet cleanly to y = 0
  charRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(charRoot);
  if (isFinite(box.min.y)) {
    charRoot.position.y = -box.min.y;
  }

  prepareMaterialsForToggle(charRoot, false);
  charRefs.rig = snapshotRestTransforms(charRoot);
  attachCombatSword(r16.rHand);
  attachLeftChainHook(r16.lElbow, r16.lHand);
  initDynamicFaceExpressions();
  if (r16.head && typeof charRefs.playerCrimsonEyes !== 'undefined' && charRefs.playerCrimsonEyes) {
    r16.head.add(charRefs.playerCrimsonEyes.grp);
  }
  applyShaderAndOutlineVisibility();
  cachePlayerHitMaterials();

  modelBadgeEl.textContent = badgeLabel || '';
}

// Build exact Toram Engine character immediately on startup!
buildExactToramCharacter('');

