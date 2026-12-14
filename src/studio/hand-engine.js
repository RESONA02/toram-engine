import { state, studioRefs } from './state.js';
import { camLerp, charRoot } from './viewport.js';
import { rebuildCharacter } from './character-builder.js';
import { HAND_POSES, HAND_POSE_GROUPS, GLOVE_STYLES, HAND_POSE_SPECS } from '../shared/hand-builder.js';
import { pianoRoot, stopAllPianoNotes } from './piano-engine.js';

// =========================================================
// HEADLESS HAND ENGINE & CLOSE-UP HAND FOCUS CAMERA
// =========================================================

export const HAND_OPTIONS = {
  focusSide: ['Right', 'Left', 'Both'],
  editHand: ['Right', 'Left'],
  pose: [...HAND_POSES, 'Custom'],
  gloveStyle: [...GLOVE_STYLES]
};

export const HAND_PRESETS = {
  Default: {
    mirror: true,
    poseR: 'Auto',
    poseL: 'Auto',
    gloveStyle: 'Fingerless',
    gloveColor: '#2c221c',
    gloveTrimColor: '#4a3222',
    gauntletColor: '#7b8494',
    showWristband: true,
    handScale: 1.0,
    palmWidth: 1.0,
    fingerLength: 1.0,
    fingerThickness: 1.0,
    wristPitch: 0.0,
    wristTwist: 0.0
  },
  SwordGrip: {
    mirror: false,
    poseR: 'Grip',
    poseL: 'Relaxed',
    gloveStyle: 'Tactical',
    gloveColor: '#242933',
    gloveTrimColor: '#5b677a',
    gauntletColor: '#7b8494',
    showWristband: true,
    handScale: 1.04,
    palmWidth: 1.02,
    fingerLength: 1.0,
    fingerThickness: 1.04,
    wristPitch: 0.12,
    wristTwist: 0.0
  },
  Brawler: {
    mirror: true,
    poseR: 'Fist',
    poseL: 'Fist',
    gloveStyle: 'Fingerless',
    gloveColor: '#4a201c',
    gloveTrimColor: '#b88a44',
    gauntletColor: '#7b8494',
    showWristband: true,
    handScale: 1.10,
    palmWidth: 1.12,
    fingerLength: 0.96,
    fingerThickness: 1.14,
    wristPitch: 0.06,
    wristTwist: 0.0
  },
  Knight: {
    mirror: true,
    poseR: 'Grip',
    poseL: 'Grip',
    gloveStyle: 'Gauntlet',
    gloveColor: '#272c36',
    gloveTrimColor: '#b58d3d',
    gauntletColor: '#8a94a6',
    showWristband: false,
    handScale: 1.08,
    palmWidth: 1.08,
    fingerLength: 1.02,
    fingerThickness: 1.08,
    wristPitch: 0.0,
    wristTwist: 0.0
  },
  Spellcaster: {
    mirror: false,
    poseR: 'Open',
    poseL: 'Point',
    gloveStyle: 'None',
    gloveColor: '#2c221c',
    gloveTrimColor: '#4a3222',
    gauntletColor: '#7b8494',
    showWristband: false,
    handScale: 1.0,
    palmWidth: 0.94,
    fingerLength: 1.12,
    fingerThickness: 0.90,
    wristPitch: 0.18,
    wristTwist: 0.0
  },
  PeaceSign: {
    mirror: false,
    poseR: 'Peace',
    poseL: 'Relaxed',
    gloveStyle: 'Fingerless',
    gloveColor: '#2c221c',
    gloveTrimColor: '#7c5334',
    gauntletColor: '#7b8494',
    showWristband: true,
    handScale: 1.0,
    palmWidth: 1.0,
    fingerLength: 1.04,
    fingerThickness: 0.98,
    wristPitch: 0.16,
    wristTwist: 0.20
  },
  MagicOrb: {
    mirror: true,
    poseR: 'Sphere',
    poseL: 'Sphere',
    gloveStyle: 'None',
    gloveColor: '#2c221c',
    gloveTrimColor: '#4a3222',
    gauntletColor: '#7b8494',
    showWristband: false,
    handScale: 1.0,
    palmWidth: 0.96,
    fingerLength: 1.10,
    fingerThickness: 0.92,
    wristPitch: 0.22,
    wristTwist: 0.0
  },
  NinjaSeal: {
    mirror: false,
    poseR: 'SpellSeal',
    poseL: 'Flat',
    gloveStyle: 'Tactical',
    gloveColor: '#1d222b',
    gloveTrimColor: '#475569',
    gauntletColor: '#7b8494',
    showWristband: true,
    handScale: 1.0,
    palmWidth: 0.98,
    fingerLength: 1.06,
    fingerThickness: 0.96,
    wristPitch: 0.10,
    wristTwist: 0.0
  },
  RockStar: {
    mirror: true,
    poseR: 'Rock',
    poseL: 'Rock',
    gloveStyle: 'Fingerless',
    gloveColor: '#18181b',
    gloveTrimColor: '#b91c1c',
    gauntletColor: '#7b8494',
    showWristband: true,
    handScale: 1.04,
    palmWidth: 1.02,
    fingerLength: 1.04,
    fingerThickness: 1.0,
    wristPitch: 0.18,
    wristTwist: 0.12
  },
  KawaiiHeart: {
    mirror: false,
    poseR: 'FingerHeart',
    poseL: 'OK',
    gloveStyle: 'None',
    gloveColor: '#2c221c',
    gloveTrimColor: '#4a3222',
    gauntletColor: '#7b8494',
    showWristband: false,
    handScale: 0.96,
    palmWidth: 0.94,
    fingerLength: 1.04,
    fingerThickness: 0.92,
    wristPitch: 0.14,
    wristTwist: 0.16
  }
};

const REBUILD_KEYS = new Set([
  'gloveStyle', 'gloveColor', 'gloveTrimColor', 'gauntletColor',
  'showWristband', 'handScale', 'palmWidth', 'fingerLength', 'fingerThickness'
]);

const FINGER_KEYS = ['thumbCurl', 'indexCurl', 'middleCurl', 'ringCurl', 'pinkyCurl', 'spread'];
const WRIST_KEYS = ['wristPitch', 'wristTwist'];

function poseSpecToCustom(poseName) {
  const spec = HAND_POSE_SPECS[poseName] || HAND_POSE_SPECS.Relaxed;
  const spread = Number((((spec.fingers[0].splay - spec.fingers[3].splay) * 0.5) - 0.04).toFixed(2));
  return {
    thumbCurl: Number(Math.max(0, Math.min(1.5, spec.thumb.baseZ / 0.88)).toFixed(2)),
    indexCurl: Number(spec.fingers[0].base.toFixed(2)),
    middleCurl: Number(spec.fingers[1].base.toFixed(2)),
    ringCurl: Number(spec.fingers[2].base.toFixed(2)),
    pinkyCurl: Number(spec.fingers[3].base.toFixed(2)),
    spread: Math.max(-0.10, Math.min(0.35, spread))
  };
}

function getActiveCustomBucket() {
  const he = state.handEngine;
  return (!he.mirror && he.editHand === 'Left') ? he.customL : he.customR;
}

export function retargetHandCamera() {
  if (!state.handFocus) return;
  charRoot.updateMatrixWorld(true);
  const side = state.handEngine.focusSide || 'Right';
  const rig = studioRefs.boneRigRef || {};
  const targetPos = new THREE.Vector3(0, 0.72, 0);

  if (side === 'Left' && rig.lHand) {
    rig.lHand.getWorldPosition(targetPos);
    targetPos.y -= 0.055;
    camLerp.theta = 0.42;
    camLerp.phi = 1.48;
    camLerp.dist = 0.56;
  } else if (side === 'Both' && rig.lHand && rig.rHand) {
    const lp = new THREE.Vector3();
    const rp = new THREE.Vector3();
    rig.lHand.getWorldPosition(lp);
    rig.rHand.getWorldPosition(rp);
    targetPos.addVectors(lp, rp).multiplyScalar(0.5);
    targetPos.y -= 0.05;
    camLerp.theta = 0.0;
    camLerp.phi = 1.46;
    camLerp.dist = 1.15;
  } else {
    if (rig.rHand) {
      rig.rHand.getWorldPosition(targetPos);
      targetPos.y -= 0.055;
    } else {
      targetPos.set(-0.22, 0.72, 0);
    }
    camLerp.theta = -0.42;
    camLerp.phi = 1.48;
    camLerp.dist = 0.56;
  }

  camLerp.target.copy(targetPos);
  camLerp.active = true;
}

export function focusHandCamera(enabled, toggleDrawer = true) {
  state.handFocus = !!enabled;
  const btn = document.getElementById('btnToggleHandStudio');
  const drawer = document.getElementById('handStudioDrawer');
  const gizmoWrap = document.getElementById('axisGizmoWrap');

  if (state.handFocus && state.faceFocus) {
    // Mutually exclusive: close Face inspector without resetting savedBodyCam
    state.faceFocus = false;
    const faceBtn = document.getElementById('btnToggleFaceStudio');
    const faceDrawer = document.getElementById('faceStudioDrawer');
    if (faceBtn) faceBtn.classList.remove('is-active');
    if (faceDrawer) faceDrawer.classList.add('hidden');
  }
  if (state.handFocus && state.pianoFocus) {
    // Mutually exclusive: close Piano inspector & hide piano without resetting savedBodyCam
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

  if (btn) btn.classList.toggle('is-active', state.handFocus);
  if (drawer && toggleDrawer) {
    drawer.classList.toggle('hidden', !state.handFocus);
    if (gizmoWrap) gizmoWrap.classList.toggle('is-shifted', state.handFocus || state.faceFocus || state.pianoFocus);
  }

  if (state.handFocus) {
    if (state.camView !== 'Persp' && window.TORAM_ENGINE && window.TORAM_ENGINE.setCameraView) {
      window.TORAM_ENGINE.setCameraView('Persp');
    }
    if (!studioRefs.savedBodyCam) {
      studioRefs.savedBodyCam = {
        theta: studioRefs.camTheta,
        phi: studioRefs.camPhi,
        dist: studioRefs.camDist,
        target: camLerp.curTarget.clone()
      };
    }
    retargetHandCamera();
    syncHandDrawerUI();
  } else if (studioRefs.savedBodyCam) {
    camLerp.theta = studioRefs.savedBodyCam.theta;
    camLerp.phi = studioRefs.savedBodyCam.phi;
    camLerp.dist = studioRefs.savedBodyCam.dist;
    camLerp.target.copy(studioRefs.savedBodyCam.target);
    camLerp.active = true;
    studioRefs.savedBodyCam = null;
  }
  return state.handFocus;
}

export function getHandSpec() {
  const he = state.handEngine;
  return {
    gloveStyle: state.gloveStyle,
    focusSide: he.focusSide,
    mirror: he.mirror,
    poseR: he.poseR,
    poseL: he.mirror ? he.poseR : he.poseL,
    gloveColor: he.gloveColor,
    gloveTrimColor: he.gloveTrimColor,
    gauntletColor: he.gauntletColor,
    showWristband: he.showWristband,
    handScale: he.handScale,
    palmWidth: he.palmWidth,
    fingerLength: he.fingerLength,
    fingerThickness: he.fingerThickness,
    editHand: he.editHand,
    customR: Object.assign({}, he.customR),
    customL: Object.assign({}, he.customL)
  };
}

export function setHandSpec(partial = {}) {
  if (!partial || typeof partial !== 'object') return getHandSpec();
  const he = state.handEngine;
  let needsRebuild = false;
  let shouldRetarget = false;

  if (partial.gloveStyle && GLOVE_STYLES.includes(partial.gloveStyle) && state.gloveStyle !== partial.gloveStyle) {
    state.gloveStyle = partial.gloveStyle;
    needsRebuild = true;
  }
  if (partial.focusSide && HAND_OPTIONS.focusSide.includes(partial.focusSide)) {
    he.focusSide = partial.focusSide;
    shouldRetarget = true;
    if (!he.mirror && (partial.focusSide === 'Left' || partial.focusSide === 'Right')) {
      he.editHand = partial.focusSide;
    }
  }
  if (typeof partial.mirror === 'boolean') {
    he.mirror = partial.mirror;
    if (he.mirror) {
      he.poseL = he.poseR;
      Object.assign(he.customL, he.customR);
    }
  }
  if (partial.editHand && HAND_OPTIONS.editHand.includes(partial.editHand)) {
    he.editHand = partial.editHand;
  }

  if (partial.poseR && HAND_OPTIONS.pose.includes(partial.poseR)) {
    he.poseR = partial.poseR;
    state.handPose = partial.poseR === 'Custom' ? 'Custom' : partial.poseR;
    if (partial.poseR !== 'Custom' && partial.poseR !== 'Auto') {
      Object.assign(he.customR, poseSpecToCustom(partial.poseR));
    }
    if (he.mirror) {
      he.poseL = he.poseR;
      Object.assign(he.customL, he.customR);
    }
  }
  if (partial.poseL && HAND_OPTIONS.pose.includes(partial.poseL)) {
    he.poseL = partial.poseL;
    if (partial.poseL !== 'Custom' && partial.poseL !== 'Auto') {
      Object.assign(he.customL, poseSpecToCustom(partial.poseL));
    }
  }

  ['gloveColor', 'gloveTrimColor', 'gauntletColor'].forEach((k) => {
    if (typeof partial[k] === 'string' && partial[k] && he[k] !== partial[k]) {
      he[k] = partial[k];
      needsRebuild = true;
    }
  });
  if (typeof partial.showWristband === 'boolean' && he.showWristband !== partial.showWristband) {
    he.showWristband = partial.showWristband;
    needsRebuild = true;
  }

  ['handScale', 'palmWidth', 'fingerLength', 'fingerThickness'].forEach((k) => {
    if (typeof partial[k] === 'number' && Number.isFinite(partial[k]) && Math.abs(he[k] - partial[k]) > 0.0001) {
      he[k] = partial[k];
      needsRebuild = true;
    }
  });

  if (partial.customR && typeof partial.customR === 'object') {
    Object.assign(he.customR, partial.customR);
  }
  if (partial.customL && typeof partial.customL === 'object') {
    Object.assign(he.customL, partial.customL);
  }

  // Handle direct per-finger curl / spread edits targeting active hand (or both when mirrored)
  let touchedFinger = false;
  const bucket = getActiveCustomBucket();
  FINGER_KEYS.forEach((k) => {
    if (typeof partial[k] === 'number' && Number.isFinite(partial[k])) {
      bucket[k] = partial[k];
      if (he.mirror) he.customL[k] = partial[k];
      touchedFinger = true;
    }
  });
  if (touchedFinger) {
    if (he.mirror) {
      he.poseR = 'Custom';
      he.poseL = 'Custom';
      state.handPose = 'Custom';
    } else if (he.editHand === 'Left') {
      he.poseL = 'Custom';
    } else {
      he.poseR = 'Custom';
      state.handPose = 'Custom';
    }
  }

  // Handle direct wrist pitch / twist edits
  WRIST_KEYS.forEach((k) => {
    if (typeof partial[k] === 'number' && Number.isFinite(partial[k])) {
      bucket[k] = partial[k];
      if (he.mirror) he.customL[k] = partial[k];
    }
  });

  // Check if any REBUILD_KEYS forced rebuild
  for (const key of Object.keys(partial)) {
    if (REBUILD_KEYS.has(key) && needsRebuild) break;
  }

  if (needsRebuild) rebuildCharacter();
  if (shouldRetarget && state.handFocus) retargetHandCamera();
  syncHandDrawerUI();
  return getHandSpec();
}

export function syncHandDrawerUI() {
  const he = state.handEngine;
  const bucket = getActiveCustomBucket();

  // Sync bottom dock drop-up labels
  const gloveLbl = document.getElementById('gloveStyleLabel');
  if (gloveLbl) gloveLbl.textContent = state.gloveStyle;
  const handPoseLbl = document.getElementById('handPoseLabel');
  if (handPoseLbl) handPoseLbl.textContent = he.poseR || state.handPose;

  // Sync Godot Enum Dropdowns inside #handStudioDrawer
  document.querySelectorAll('#handStudioDrawer [data-gd-hand-enum]').forEach((wrap) => {
    const key = wrap.getAttribute('data-gd-hand-enum');
    const sel = wrap.querySelector('select');
    if (!sel) return;
    let val;
    if (key === 'gloveStyle') val = state.gloveStyle;
    else if (key === 'poseL') val = he.mirror ? he.poseR : he.poseL;
    else val = he[key];
    if (val !== undefined && sel.value !== String(val)) sel.value = String(val);
  });

  // Sync Active Preset Dropdown
  const presetSel = document.getElementById('selHandPreset');
  if (presetSel) {
    let matched = 'Custom';
    for (const [name, p] of Object.entries(HAND_PRESETS)) {
      const same =
        p.mirror === he.mirror &&
        p.poseR === he.poseR &&
        (p.mirror || p.poseL === he.poseL) &&
        p.gloveStyle === state.gloveStyle &&
        p.gloveColor.toLowerCase() === he.gloveColor.toLowerCase() &&
        p.gloveTrimColor.toLowerCase() === he.gloveTrimColor.toLowerCase() &&
        p.showWristband === he.showWristband &&
        Math.abs(p.handScale - he.handScale) < 0.005 &&
        Math.abs(p.palmWidth - he.palmWidth) < 0.005 &&
        Math.abs(p.fingerLength - he.fingerLength) < 0.005 &&
        Math.abs(p.fingerThickness - he.fingerThickness) < 0.005;
      if (same) { matched = name; break; }
    }
    presetSel.value = matched;
  }

  // Sync Godot SpinSliders
  document.querySelectorAll('#handStudioDrawer [data-gd-hand-slider]').forEach((wrap) => {
    const key = wrap.getAttribute('data-gd-hand-slider');
    const digits = parseInt(wrap.getAttribute('data-digits') || '2', 10);
    const defVal = parseFloat(wrap.getAttribute('data-default') || '0');
    const inp = wrap.querySelector('input[type="range"]');
    const valEl = wrap.querySelector('.gd-slider-val');
    const fillEl = wrap.querySelector('.gd-slider-fill');
    const revBtn = wrap.querySelector('[data-revert]');
    const num = (key in bucket) ? Number(bucket[key]) : Number(he[key]);
    if (!Number.isFinite(num) || !inp) return;
    inp.value = String(num);
    if (valEl) valEl.textContent = num.toFixed(digits);
    const min = parseFloat(inp.min);
    const max = parseFloat(inp.max);
    const pct = max > min ? Math.max(0, Math.min(100, ((num - min) / (max - min)) * 100)) : 0;
    if (fillEl) fillEl.style.setProperty('--pct', `${pct.toFixed(1)}%`);
    if (revBtn) revBtn.classList.toggle('is-default', Math.abs(num - defVal) < 0.005);
  });

  // Sync Color Pickers & Hex Readouts
  const syncColor = (inputId, hexId, val) => {
    const inp = document.getElementById(inputId);
    const hex = document.getElementById(hexId);
    if (inp && val) inp.value = val;
    if (hex && val) hex.textContent = String(val).toUpperCase();
  };
  syncColor('handGloveCol', 'hexHandGlove', he.gloveColor);
  syncColor('handTrimCol', 'hexHandTrim', he.gloveTrimColor);
  syncColor('handGauntletCol', 'hexHandGauntlet', he.gauntletColor);

  // Sync Checkboxes & Dependent Row Dimming
  const mirrorChk = document.getElementById('handMirrorChk');
  const mirrorLbl = document.getElementById('lblHandMirror');
  if (mirrorChk) mirrorChk.checked = !!he.mirror;
  if (mirrorLbl) mirrorLbl.textContent = he.mirror ? 'On' : 'Off';

  const wristChk = document.getElementById('handWristbandChk');
  const wristLbl = document.getElementById('lblHandWristband');
  if (wristChk) wristChk.checked = !!he.showWristband;
  if (wristLbl) wristLbl.textContent = he.showWristband ? 'On' : 'Off';

  const rowPoseL = document.getElementById('rowHandPoseL');
  const rowEditHand = document.getElementById('rowHandEditTarget');
  if (rowPoseL) rowPoseL.classList.toggle('is-dimmed', !!he.mirror);
  if (rowEditHand) rowEditHand.classList.toggle('is-dimmed', !!he.mirror);

  const isBareGlove = state.gloveStyle === 'None';
  const rowGloveCol = document.getElementById('rowHandGloveCol');
  const rowTrimCol = document.getElementById('rowHandTrimCol');
  const rowGauntletCol = document.getElementById('rowHandGauntletCol');
  if (rowGloveCol) rowGloveCol.classList.toggle('is-dimmed', isBareGlove);
  if (rowTrimCol) rowTrimCol.classList.toggle('is-dimmed', isBareGlove);
  if (rowGauntletCol) rowGauntletCol.classList.toggle('is-dimmed', state.gloveStyle !== 'Gauntlet');
}

export const HandEngineAPI = {
  getSpec: getHandSpec,
  setSpec: setHandSpec,
  applyPreset: (name) => {
    const p = HAND_PRESETS[name] || HAND_PRESETS.Default;
    return setHandSpec(p);
  },
  randomize: () => {
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const glovePalette = ['#2c221c', '#1e242e', '#3d1f1f', '#24342d', '#3a2e46', '#4a3a28'];
    const trimPalette = ['#4a3222', '#8c6b3f', '#64748b', '#a85538', '#c29b48', '#334155'];
    const armorPalette = ['#7b8494', '#94a3b8', '#a38956', '#525b6b', '#6d7c8f'];
    const poses = HAND_POSES.filter((p) => p !== 'Auto');
    const mirror = Math.random() > 0.35;
    return setHandSpec({
      mirror,
      poseR: pick(poses),
      poseL: mirror ? undefined : pick(poses),
      gloveStyle: pick(GLOVE_STYLES),
      gloveColor: pick(glovePalette),
      gloveTrimColor: pick(trimPalette),
      gauntletColor: pick(armorPalette),
      showWristband: Math.random() > 0.3,
      handScale: Number((0.92 + Math.random() * 0.22).toFixed(2)),
      palmWidth: Number((0.92 + Math.random() * 0.20).toFixed(2)),
      fingerLength: Number((0.92 + Math.random() * 0.22).toFixed(2)),
      fingerThickness: Number((0.90 + Math.random() * 0.22).toFixed(2)),
      wristPitch: 0.0,
      wristTwist: 0.0
    });
  },
  focusCamera: (enabled) => focusHandCamera(enabled, false),
  retargetCamera: retargetHandCamera,
  syncUI: syncHandDrawerUI,
  listOptions: () => ({
    presets: Object.keys(HAND_PRESETS),
    poseGroups: HAND_POSE_GROUPS,
    options: HAND_OPTIONS,
    ranges: {
      handScale: [0.75, 1.35],
      palmWidth: [0.80, 1.30],
      fingerLength: [0.75, 1.35],
      fingerThickness: [0.75, 1.35],
      thumbCurl: [0.0, 1.50],
      indexCurl: [0.0, 1.60],
      middleCurl: [0.0, 1.60],
      ringCurl: [0.0, 1.60],
      pinkyCurl: [0.0, 1.60],
      spread: [-0.10, 0.35],
      wristPitch: [-0.70, 0.70],
      wristTwist: [-0.80, 0.80]
    }
  })
};
