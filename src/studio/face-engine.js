import { Vec3, Quat, Mat4, Biometrics } from './math-kernel.js';
import { state, EXPRESSIONS, studioRefs } from './state.js';
import {
  scene, perspCamera, orthoCamera, camTargetY, camLerp, CAM_VIEWS,
  renderer, charRoot, allMeshes
} from './viewport.js';
import { rebuildCharacter } from './character-builder.js';
import { ikHandleMeshes, syncIKHandlesToRig, JOINT_KEYS_16 } from './skeleton-ik.js';
import { computeWorldState, buildCharacterJSON, applyCharacterJSON, exportGLB, exportModel, buildBlenderPython } from './exporters.js';
import { btnToggleFaceStudio, refImgEl, refState, syncBuiltinRefImage, updateRefOverlay } from './controls.js';
import { HandEngineAPI } from './hand-engine.js';
import { PianoEngineAPI, pianoRoot, stopAllPianoNotes, syncPianoDrawerUI } from './piano-engine.js';

// 7.5 HEADLESS FACE ENGINE & PORTRAIT ZOOM CAMERA
// =========================================================
export { camLerp };

export const FACE_OPTIONS = {
  headShape: ['Roblox', 'Cube'],
  eyeStyle: ['Roblox', 'Anime', 'Sharp', 'Cute', 'Sleepy', 'Starry', 'Minimal'],
  browStyle: ['Normal', 'Thick', 'Thin', 'Arched', 'Short'],
  noseStyle: ['Blocky', 'Button', 'Sharp', 'None'],
  mouthStyle: ['Line', 'Smile', 'Blep', 'Smirk', 'Open', 'Pout'],
  blushStyle: ['Soft', 'Lines', 'Full', 'None'],
  accessory: ['None', 'Glasses', 'RoundGlasses', 'EyePatch', 'Bandaid', 'Scar']
};

export const FACE_PRESETS = {
  Default: { headShape: 'Roblox', eyeStyle: 'Roblox', eyeSpacing: 1.0, eyeScale: 1.0, eyeY: 0.0, pupilScale: 1.0, browStyle: 'Arched', noseStyle: 'None', mouthStyle: 'Blep', mouthScale: 1.0, blushStyle: 'Soft', accessory: 'None', oddEye: true, leftEyeColor: '#10b981', rightEyeColor: '#f59e0b' },
  Kawaii:  { headShape: 'Roblox', eyeStyle: 'Cute', eyeSpacing: 1.04, eyeScale: 1.12, eyeY: -0.005, pupilScale: 1.15, browStyle: 'Short', noseStyle: 'None', mouthStyle: 'Blep', mouthScale: 1.05, blushStyle: 'Lines', accessory: 'Bandaid', oddEye: false, leftEyeColor: '#7bb8e8', rightEyeColor: '#7bb8e8' },
  Cool:    { headShape: 'Roblox', eyeStyle: 'Sharp', eyeSpacing: 1.06, eyeScale: 0.94, eyeY: 0.005, pupilScale: 0.85, browStyle: 'Thin', noseStyle: 'Sharp', mouthStyle: 'Smirk', mouthScale: 1.0, blushStyle: 'None', accessory: 'None', oddEye: false, leftEyeColor: '#38bdf8', rightEyeColor: '#38bdf8' },
  Battle:  { headShape: 'Cube', eyeStyle: 'Sharp', eyeSpacing: 1.04, eyeScale: 0.96, eyeY: 0.005, pupilScale: 0.80, browStyle: 'Thick', noseStyle: 'Sharp', mouthStyle: 'Smirk', mouthScale: 1.05, blushStyle: 'None', accessory: 'Scar', oddEye: true, leftEyeColor: '#ef4444', rightEyeColor: '#f59e0b' },
  Scholar: { headShape: 'Roblox', eyeStyle: 'Starry', eyeSpacing: 1.02, eyeScale: 1.02, eyeY: 0.0, pupilScale: 1.0, browStyle: 'Arched', noseStyle: 'None', mouthStyle: 'Smile', mouthScale: 1.0, blushStyle: 'Soft', accessory: 'RoundGlasses', oddEye: false, leftEyeColor: '#6366f1', rightEyeColor: '#6366f1' }
};

export function focusFaceCamera(enabled, toggleDrawer = true) {
  state.faceFocus = !!enabled;
  const btn = document.getElementById('btnToggleFaceStudio');
  const drawer = document.getElementById('faceStudioDrawer');
  const gizmoWrap = document.getElementById('axisGizmoWrap');
  if (state.faceFocus && state.handFocus) {
    state.handFocus = false;
    const handBtn = document.getElementById('btnToggleHandStudio');
    const handDrawer = document.getElementById('handStudioDrawer');
    if (handBtn) handBtn.classList.remove('is-active');
    if (handDrawer) handDrawer.classList.add('hidden');
  }
  if (state.faceFocus && state.pianoFocus) {
    state.pianoFocus = false;
    state.pianoEngine.enabled = false;
    state.pianoEngine.playing = false;
    stopAllPianoNotes();
    pianoRoot.visible = false;
    const pianoBtn = document.getElementById('btnTogglePianoStudio');
    const pianoDrawer = document.getElementById('pianoStudioDrawer');
    if (pianoBtn) pianoBtn.classList.remove('is-active');
    if (pianoDrawer) pianoDrawer.classList.add('hidden');
  }
  if (btn) btn.classList.toggle('is-active', state.faceFocus);
  if (drawer && toggleDrawer) {
    drawer.classList.toggle('hidden', !state.faceFocus);
    if (gizmoWrap) gizmoWrap.classList.toggle('is-shifted', state.faceFocus || state.handFocus || state.pianoFocus);
  }

  if (state.faceFocus) {
    if (state.camView !== 'Persp') window.TORAM_ENGINE.setCameraView('Persp');
    if (!studioRefs.savedBodyCam) {
      studioRefs.savedBodyCam = {
        theta: studioRefs.camTheta,
        phi: studioRefs.camPhi,
        dist: studioRefs.camDist,
        target: camLerp.curTarget.clone()
      };
    }
    charRoot.updateMatrixWorld(true);
    const headPos = new THREE.Vector3(0, 1.38, 0);
    if (studioRefs.boneRigRef && studioRefs.boneRigRef.head) {
      studioRefs.boneRigRef.head.getWorldPosition(headPos);
      headPos.y += 0.125;
    }
    camLerp.target.copy(headPos);
    camLerp.theta = 0.10;
    camLerp.phi = 1.54;
    camLerp.dist = 0.86;
    camLerp.active = true;
    if (typeof syncFaceDrawerUI === 'function') syncFaceDrawerUI();
  } else if (studioRefs.savedBodyCam) {
    camLerp.theta = studioRefs.savedBodyCam.theta;
    camLerp.phi = studioRefs.savedBodyCam.phi;
    camLerp.dist = studioRefs.savedBodyCam.dist;
    camLerp.target.copy(studioRefs.savedBodyCam.target);
    camLerp.active = true;
    studioRefs.savedBodyCam = null;
  }
  return state.faceFocus;
}

export function getFaceSpec() {
  return Object.assign({}, state.faceEngine, {
    oddEye: state.oddEye,
    leftEyeColor: state.leftEyeColor,
    rightEyeColor: state.rightEyeColor,
    skinColor: state.skinColor,
    expression: state.expression
  });
}

export function setFaceSpec(partial = {}) {
  if (!partial || typeof partial !== 'object') return getFaceSpec();
  Object.keys(state.faceEngine).forEach((k) => {
    if (partial[k] !== undefined) state.faceEngine[k] = partial[k];
  });
  if (typeof partial.oddEye === 'boolean') state.oddEye = partial.oddEye;
  if (partial.leftEyeColor) state.leftEyeColor = partial.leftEyeColor;
  if (partial.rightEyeColor) state.rightEyeColor = partial.rightEyeColor;
  if (partial.skinColor) state.skinColor = partial.skinColor;
  if (partial.expression && EXPRESSIONS.includes(partial.expression)) state.expression = partial.expression;
  rebuildCharacter();
  if (typeof syncFaceDrawerUI === 'function') syncFaceDrawerUI();
  return getFaceSpec();
}

export function syncFaceDrawerUI() {
  const fe = state.faceEngine;

  // Sync Godot Enum Dropdowns
  document.querySelectorAll('#faceStudioDrawer [data-gd-enum]').forEach((wrap) => {
    const key = wrap.getAttribute('data-gd-enum');
    const sel = wrap.querySelector('select');
    if (!sel) return;
    const val = key === 'expression' ? state.expression : fe[key];
    if (val !== undefined && sel.value !== String(val)) sel.value = String(val);
  });

  // Sync Active Preset Dropdown (matches exact preset or shows Custom)
  const presetSel = document.getElementById('selFacePreset');
  if (presetSel) {
    let matched = 'Custom';
    for (const [name, p] of Object.entries(FACE_PRESETS)) {
      const same = Object.keys(p).every((k) => {
        const cur = k in fe ? fe[k] : state[k];
        return typeof p[k] === 'number' ? Math.abs(Number(cur) - p[k]) < 0.001 : cur === p[k];
      });
      if (same) { matched = name; break; }
    }
    presetSel.value = matched;
  }

  // Sync Godot SpinSliders (value readout + fill percentage + revert arrow state)
  document.querySelectorAll('#faceStudioDrawer [data-gd-slider]').forEach((wrap) => {
    const key = wrap.getAttribute('data-gd-slider');
    const digits = parseInt(wrap.getAttribute('data-digits') || '2', 10);
    const defVal = parseFloat(wrap.getAttribute('data-default') || '0');
    const inp = wrap.querySelector('input[type="range"]');
    const valEl = wrap.querySelector('.gd-slider-val');
    const fillEl = wrap.querySelector('.gd-slider-fill');
    const revBtn = wrap.querySelector('[data-revert]');
    const num = Number(fe[key]);
    if (!Number.isFinite(num) || !inp) return;
    inp.value = String(num);
    if (valEl) valEl.textContent = num.toFixed(digits);
    const min = parseFloat(inp.min);
    const max = parseFloat(inp.max);
    const pct = max > min ? Math.max(0, Math.min(100, ((num - min) / (max - min)) * 100)) : 0;
    if (fillEl) fillEl.style.setProperty('--pct', `${pct.toFixed(1)}%`);
    if (revBtn) revBtn.classList.toggle('is-default', Math.abs(num - defVal) < 0.0005);
  });

  // Sync Color Pickers & Hex Readouts
  const syncColor = (inputId, hexId, val) => {
    const inp = document.getElementById(inputId);
    const hex = document.getElementById(hexId);
    if (inp && val) inp.value = val;
    if (hex && val) hex.textContent = String(val).toUpperCase();
  };
  syncColor('faceLeftEyeCol', 'hexFaceLeftEye', state.leftEyeColor);
  syncColor('faceRightEyeCol', 'hexFaceRightEye', state.rightEyeColor);
  syncColor('faceSkinCol', 'hexFaceSkin', state.skinColor);

  const oddChk = document.getElementById('faceOddEyeChk');
  const oddLbl = document.getElementById('lblFaceOddEye');
  const rightRow = document.getElementById('rowFaceRightEye');
  if (oddChk) oddChk.checked = !!state.oddEye;
  if (oddLbl) oddLbl.textContent = state.oddEye ? 'On' : 'Off';
  if (rightRow) rightRow.classList.toggle('is-dimmed', !state.oddEye);
}

export const FaceEngineAPI = {
  getSpec: getFaceSpec,
  setSpec: setFaceSpec,
  applyPreset: (name) => {
    const p = FACE_PRESETS[name] || FACE_PRESETS.Default;
    return setFaceSpec(p);
  },
  randomize: () => {
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const eyePalette = ['#10b981', '#f59e0b', '#38bdf8', '#ec4899', '#a855f7', '#ef4444', '#6366f1', '#14b8a6'];
    const c1 = pick(eyePalette);
    const c2 = Math.random() > 0.45 ? pick(eyePalette) : c1;
    return setFaceSpec({
      eyeStyle: pick(FACE_OPTIONS.eyeStyle),
      eyeSpacing: Number((0.92 + Math.random() * 0.24).toFixed(2)),
      eyeScale: Number((0.88 + Math.random() * 0.28).toFixed(2)),
      eyeY: Number((-0.015 + Math.random() * 0.03).toFixed(3)),
      pupilScale: Number((0.80 + Math.random() * 0.40).toFixed(2)),
      browStyle: pick(FACE_OPTIONS.browStyle),
      noseStyle: pick(FACE_OPTIONS.noseStyle),
      mouthStyle: pick(FACE_OPTIONS.mouthStyle),
      mouthScale: Number((0.85 + Math.random() * 0.30).toFixed(2)),
      blushStyle: pick(FACE_OPTIONS.blushStyle),
      accessory: Math.random() > 0.4 ? pick(FACE_OPTIONS.accessory) : 'None',
      oddEye: c1 !== c2,
      leftEyeColor: c1,
      rightEyeColor: c2
    });
  },
  focusCamera: (enabled) => focusFaceCamera(enabled, false),
  listOptions: () => ({
    presets: Object.keys(FACE_PRESETS),
    options: FACE_OPTIONS,
    ranges: { eyeSpacing: [0.80, 1.28], eyeScale: [0.75, 1.28], eyeY: [-0.04, 0.04], pupilScale: [0.60, 1.35], mouthScale: [0.70, 1.40] }
  })
};

window.TORAM_ENGINE = {
  math: { Vec3, Quat, Mat4, Biometrics },
  setBiometrics: (heightCm, weightKg) => {
    const solved = Biometrics.solveBodyFromWeight(heightCm, weightKg);
    state.heightCm = solved.heightCm;
    state.weightKg = solved.weightKg;
    state.heightScale = solved.heightScale;
    state.bodyWidth = solved.bodyWidth;
    rebuildCharacter();
    if (state.pianoEngine && state.pianoEngine.autoFitHeight) syncPianoDrawerUI();
    return buildCharacterJSON();
  },
  getSpec: buildCharacterJSON,
  setSpec: applyCharacterJSON,
  exportModel,
  face: FaceEngineAPI,
  hand: HandEngineAPI,
  piano: PianoEngineAPI,
  getWorldState: computeWorldState,
  setIKMode: (enabled) => {
    state.ikMode = !!enabled;
    const btn = document.getElementById('btnToggleIK');
    const hud = document.getElementById('ikHud');
    if (btn) btn.classList.toggle('is-active', state.ikMode);
    if (hud) hud.classList.toggle('hidden', !state.ikMode);
    if (state.ikMode) syncIKHandlesToRig(true);
    return state.ikMode;
  },
  solveIK: (limb, targetVec3) => {
    if (['Hand_L', 'Hand_R', 'Foot_L', 'Foot_R', 'LookAt'].includes(limb)) {
      if (!state.ikMode) window.TORAM_ENGINE.setIKMode(true);
      state.ikHandles[limb] = [targetVec3[0], targetVec3[1], targetVec3[2]];
      if (ikHandleMeshes[limb]) ikHandleMeshes[limb].position.set(targetVec3[0], targetVec3[1], targetVec3[2]);
    } else {
      state.ikTarget = { enabled: true, arm: limb === 'L' ? 'L' : 'R', target: targetVec3 };
    }
    return buildCharacterJSON();
  },
  clearIK: () => {
    state.ikTarget.enabled = false;
    window.TORAM_ENGINE.setIKMode(false);
    return buildCharacterJSON();
  },
  getBoneHierarchy: () => {
    charRoot.updateMatrixWorld(true);
    const out = {};
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    JOINT_KEYS_16.forEach((k) => {
      const b = studioRefs.boneRigRef[k];
      if (b) {
        b.getWorldPosition(wp);
        b.getWorldQuaternion(wq);
        out[k] = {
          name: b.name,
          parent: b.parent ? b.parent.name : null,
          worldPos: [Number(wp.x.toFixed(4)), Number(wp.y.toFixed(4)), Number(wp.z.toFixed(4))],
          worldQuat: [Number(wq.x.toFixed(4)), Number(wq.y.toFixed(4)), Number(wq.z.toFixed(4)), Number(wq.w.toFixed(4))]
        };
      }
    });
    return out;
  },
  setBodyType: (type) => {
    state.bodyType = type === 'Male' ? 'Male' : 'Female';
    if (state.bodyType === 'Male') {
      state.headUnitsTall = 6.0;
      if (state.heightCm < 162) {
        const solved = Biometrics.solveBodyFromWeight(165, 58, 6.0);
        state.heightCm = solved.heightCm;
        state.weightKg = solved.weightKg;
        state.heightScale = solved.heightScale;
        state.bodyWidth = solved.bodyWidth;
      }
    } else {
      state.headUnitsTall = 4.85;
      const solved = Biometrics.solveBodyFromWeight(142, 39, 4.85);
      state.heightCm = solved.heightCm;
      state.weightKg = solved.weightKg;
      state.heightScale = solved.heightScale;
      state.bodyWidth = solved.bodyWidth;
    }
    const bLbl = document.getElementById('bodyTypeLabel');
    if (bLbl) bLbl.textContent = state.bodyType;
    rebuildCharacter();
    if (state.pianoEngine && state.pianoEngine.autoFitHeight) syncPianoDrawerUI();
    return buildCharacterJSON();
  },
  setMeshStyle: (style) => {
    state.meshStyle = style === 'Sculpt' ? 'Sculpt' : 'R16';
    const lbl = document.getElementById('meshStyleLabel');
    const btn = document.getElementById('btnToggleMeshStyle');
    if (lbl) lbl.textContent = state.meshStyle;
    if (btn) btn.classList.toggle('is-active', state.meshStyle === 'R16');
    rebuildCharacter();
    return state.meshStyle;
  },
  setMannequin: (enabled) => {
    state.mannequinMode = !!enabled;
    const btn = document.getElementById('btnToggleBase');
    if (btn) btn.classList.toggle('is-active', state.mannequinMode);
    rebuildCharacter();
    return computeWorldState();
  },
  setCage: (visible) => {
    state.showCage = !!visible;
    const btn = document.getElementById('btnToggleCage');
    if (btn) btn.classList.toggle('is-active', state.showCage);
    rebuildCharacter();
    return computeWorldState();
  },
  setCameraView: (mode) => {
    if (CAM_VIEWS.includes(mode)) state.camView = mode;
    const lbl = document.getElementById('camViewLabel');
    const btn = document.getElementById('btnCycleCamView');
    if (lbl) lbl.textContent = state.camView;
    if (btn) btn.classList.toggle('is-active', state.camView !== 'Persp');
    if (typeof syncBuiltinRefImage === 'function') syncBuiltinRefImage();
    return state.camView;
  },
  getProportionAudit: () => {
    const ws = computeWorldState();
    const sk = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType);
    const headW = ws.partsAABB.head ? ws.partsAABB.head.size[0] : (sk.headRadius * 2);
    const shToHead = Number(((sk.widths.shoulderHalfW * 2) / Math.max(0.01, headW)).toFixed(3));
    const legToHeight = Number((sk.landmarksY.pelvisY / sk.totalHeightM).toFixed(3));
    const symDeltaX = ws.partsAABB.arm_L && ws.partsAABB.arm_R
      ? Number(Math.abs(ws.partsAABB.arm_L.center[0] + ws.partsAABB.arm_R.center[0]).toFixed(4))
      : 0;
    const groundOffsetY = ws.boundingBoxYUp.min[1];
    return {
      headUnitsTall: sk.headUnitsTall,
      shoulderToHeadRatio: shToHead,
      legToHeightRatio: legToHeight,
      symmetryDeltaX: symDeltaX,
      groundOffsetY,
      isGrounded: Math.abs(groundOffsetY) < 0.015,
      partCount: allMeshes.length
    };
  },
  captureViewSnapshot: (viewMode = 'Front', withCage = true) => {
    const prevView = state.camView;
    const prevCage = state.showCage;
    state.camView = CAM_VIEWS.includes(viewMode) ? viewMode : 'Front';
    state.showCage = !!withCage;
    rebuildCharacter();
    if (state.camView === 'Front') {
      orthoCamera.position.set(0, camTargetY, 5.0);
      orthoCamera.up.set(0, 1, 0);
      orthoCamera.lookAt(0, camTargetY, 0);
      renderer.render(scene, orthoCamera);
    } else if (state.camView === 'Side') {
      orthoCamera.position.set(-5.0, camTargetY, 0);
      orthoCamera.up.set(0, 1, 0);
      orthoCamera.lookAt(0, camTargetY, 0);
      renderer.render(scene, orthoCamera);
    } else if (state.camView === 'Top') {
      orthoCamera.position.set(0, 5.5, 0.001);
      orthoCamera.up.set(0, 0, -1);
      orthoCamera.lookAt(0, 0, 0);
      renderer.render(scene, orthoCamera);
    } else {
      renderer.render(scene, perspCamera);
    }
    const dataUrl = renderer.domElement.toDataURL('image/png');
    state.camView = prevView;
    state.showCage = prevCage;
    rebuildCharacter();
    return dataUrl;
  },
  setReferenceOverlay: (cfg = {}) => {
    if (typeof cfg.dataUrl === 'string') {
      refState.src = cfg.dataUrl;
      refImgEl.src = cfg.dataUrl;
      refImgEl.classList.toggle('hidden', !cfg.dataUrl);
    }
    if (typeof cfg.opacity === 'number') refState.opacity = Math.max(0.05, Math.min(1, cfg.opacity));
    if (typeof cfg.scale === 'number') refState.scale = Math.max(0.4, Math.min(2.4, cfg.scale));
    if (typeof cfg.offsetX === 'number') refState.offsetX = cfg.offsetX;
    if (typeof cfg.offsetY === 'number') refState.offsetY = cfg.offsetY;
    if (cfg.layer === 'Front' || cfg.layer === 'Back') refState.layer = cfg.layer;
    updateRefOverlay();
    return { ...refState, hasImage: !!refState.src };
  },
  exportGLB: exportGLB,
  getBlenderPy: () => buildBlenderPython(buildCharacterJSON())
};

// =========================================================
