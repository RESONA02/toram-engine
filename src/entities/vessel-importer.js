import { SFX } from '../core/audio.js';
import { charRefs } from '../core/state.js';
import { modelBadgeEl, showToast } from '../ui/hud.js';
import { state, charRoot } from '../engine/toram-core.js';
import {
  clearCharRoot,
  attachCombatSword,
  attachLeftChainHook,
  snapshotRestTransforms,
  prepareMaterialsForToggle,
  cachePlayerHitMaterials,
  applyShaderAndOutlineVisibility,
  buildExactToramCharacter
} from './character-loader.js';

// =========================================================================
// GLB / GLTF / TORAM ENGINE JSON CHARACTER IMPORTER
// =========================================================================
const gltfLoader = new THREE.GLTFLoader();

export function initVesselImporter() {
  const glbInput = document.getElementById('glb-input');
  if (!glbInput) return;

  glbInput.addEventListener('change', (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    SFX.unlock();

    // Support Toram Engine .json character preset import for 100% exact rebuild!
    if (/\.json$/i.test(file.name)) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          if (data.identity && data.identity.name) state.name = data.identity.name;
          if (data.appearance) {
            Object.assign(state, {
              skinColor: data.appearance.skinColor || state.skinColor,
              hairColor: data.appearance.hairColor || state.hairColor,
              hairHighlight: data.appearance.hairHighlight || state.hairHighlight,
              hairStyle: data.appearance.hairStyle || state.hairStyle,
              outfitPrimary: data.appearance.outfitPrimary || state.outfitPrimary,
              outfitSecondary: data.appearance.outfitSecondary || state.outfitSecondary,
              outfitAccent: data.appearance.outfitAccent || state.outfitAccent,
              leftEyeColor: data.appearance.leftEyeColor || state.leftEyeColor,
              rightEyeColor: data.appearance.rightEyeColor || state.rightEyeColor,
              oddEye: data.appearance.oddEye !== undefined ? data.appearance.oddEye : state.oddEye
            });
          }
          if (data.outfit && data.outfit.gloveStyle) state.gloveStyle = data.outfit.gloveStyle;
          if (data.appearance && data.appearance.gloveStyle) state.gloveStyle = data.appearance.gloveStyle;
          if (data.rig && data.rig.handPose) state.handPose = data.rig.handPose;
          if (data.faceEngine) Object.assign(state.faceEngine, data.faceEngine);
          if (data.biometrics) {
            if (data.biometrics.heightCm) state.heightCm = data.biometrics.heightCm;
            if (data.biometrics.weightKg) state.weightKg = data.biometrics.weightKg;
            if (data.biometrics.headUnitsTall) state.headUnitsTall = data.biometrics.headUnitsTall;
            if (data.biometrics.bodyType) state.bodyType = data.biometrics.bodyType;
          }
          buildExactToramCharacter(file.name.replace(/\.json$/i, '').slice(0, 12));
          showToast('โหลดไฟล์ Toram JSON ตรงรุ่น 100% แล้ว');
        } catch (err) {
          showToast('อ่านไฟล์ JSON ไม่สำเร็จ');
        }
      };
      reader.readAsText(file);
      glbInput.value = '';
      return;
    }

    // GLB / GLTF import
    showToast('กำลังโหลด ' + file.name + '...', 3000);
    const url = URL.createObjectURL(file);
    gltfLoader.load(
      url,
      (gltf) => {
        URL.revokeObjectURL(url);
        const sceneRoot = gltf.scene || (gltf.scenes && gltf.scenes[0]);
        if (!sceneRoot) {
          showToast('ไม่พบโมเดลในไฟล์นี้');
          return;
        }
        clearCharRoot();
        charRefs.isImportedGLB = true;
        charRoot.position.set(0, 0, 0);
        charRoot.add(sceneRoot);

        // Normalize scale only if outside normal humanoid range, always ground feet to y = 0
        sceneRoot.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(sceneRoot);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        if (size.y > 0.001) {
          if (size.y < 0.85 || size.y > 2.2) {
            sceneRoot.scale.multiplyScalar(1.42 / size.y);
            sceneRoot.updateMatrixWorld(true);
          }
          const b2 = new THREE.Box3().setFromObject(sceneRoot);
          const c2 = new THREE.Vector3();
          b2.getCenter(c2);
          sceneRoot.position.x -= c2.x;
          sceneRoot.position.z -= c2.z;
          sceneRoot.position.y -= b2.min.y;
        }

        prepareMaterialsForToggle(sceneRoot, true);
        cachePlayerHitMaterials();
        charRefs.rig = snapshotRestTransforms(sceneRoot);
        charRefs.boneRigRef = { head: charRefs.rig.Rig_Head || null };

        // Bind EyeUnit nodes on imported GLB for blinking
        sceneRoot.traverse((node) => {
          if (node.name && /EyeUnit/i.test(node.name)) {
            charRefs.r16EyeGroups.push(node);
          }
        });
        // Bind HairLayer_* nodes on imported GLB to spring physics
        const hairConfigs = [
          { key: 'Back', stiffness: 46, damping: 8.5, linGain: 1.0, angGain: 0.9, gravGain: 0.25, breeze: 0.015, minRx: -0.25, maxRx: 0.55, maxRz: 0.28 },
          { key: 'Sideburns', stiffness: 58, damping: 9.5, linGain: 0.7, angGain: 0.7, gravGain: 0.16, breeze: 0.01, minRx: -0.18, maxRx: 0.35, maxRz: 0.2 },
          { key: 'Bangs', stiffness: 75, damping: 11, linGain: 0.45, angGain: 0.45, gravGain: 0.08, breeze: 0.008, minRx: -0.12, maxRx: 0.2, maxRz: 0.12 },
          { key: 'EdgeTips', stiffness: 52, damping: 8.8, linGain: 0.85, angGain: 0.8, gravGain: 0.2, breeze: 0.014, minRx: -0.2, maxRx: 0.45, maxRz: 0.24 },
          { key: 'Ahoge', stiffness: 42, damping: 6.5, linGain: 1.2, angGain: 1.1, gravGain: 0.12, breeze: 0.025, minRx: -0.35, maxRx: 0.45, maxRz: 0.35 }
        ];
        sceneRoot.traverse((node) => {
          if (!node.name || node.name.indexOf('HairLayer_') !== 0) return;
          const cfg = hairConfigs.find((c) => node.name.indexOf(c.key) >= 0) || hairConfigs[0];
          charRefs.r16HairSprings.push({
            grp: node,
            rx: 0, rz: 0, vx: 0, vz: 0,
            stiffness: cfg.stiffness, damping: cfg.damping,
            linGain: cfg.linGain, angGain: cfg.angGain, gravGain: cfg.gravGain,
            breeze: cfg.breeze, minRx: cfg.minRx, maxRx: cfg.maxRx, maxRz: cfg.maxRz
          });
        });

        attachCombatSword(charRefs.rig.Rig_Hand_R || null);
        attachLeftChainHook(charRefs.rig.Rig_Elbow_L || null, charRefs.rig.Rig_Hand_L || null);
        applyShaderAndOutlineVisibility();

        const hasR16 = !!(charRefs.rig.Rig_Leg_L && charRefs.rig.Rig_Leg_R && charRefs.rig.Rig_Arm_L && charRefs.rig.Rig_Arm_R);
        const shortName = file.name.replace(/\.(glb|gltf)$/i, '').slice(0, 12);
        modelBadgeEl.textContent = shortName;
        showToast(hasR16
          ? 'นำเข้า .GLB + ผูกกระดูก R16 และใส่ Toram Cel-Shader แล้ว'
          : 'นำเข้า .GLB และใส่ Toram Cel-Shader แล้ว');
      },
      undefined,
      () => {
        URL.revokeObjectURL(url);
        showToast('โหลดไฟล์ .GLB/.GLTF ไม่สำเร็จ');
      }
    );
    glbInput.value = '';
  });
}
