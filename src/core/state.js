// =========================================================================
// 2. UI REFS & GAME STATE
// =========================================================================
export const toastEl = document.getElementById('toast');
export const hurtVignetteEl = document.getElementById('hurt-vignette');
export const impactFlashEl = document.getElementById('impact-flash');
export const hudState = {
  impactFlashTimer: 0,
  hudCombatTimer: 0.0,
  touchWakeTimer: 0.0,
  isDesktopInput: !('ontouchstart' in window) && (navigator.maxTouchPoints || 0) === 0
};
export function triggerImpactFlash(intensity) {
  hudState.impactFlashTimer = Math.max(impactFlashTimer, intensity || 0.92);
  if (impactFlashEl) impactFlashEl.style.opacity = Math.min(0.95, impactFlashTimer).toFixed(2);
}
export const grabHudEl = document.getElementById('grab-hud');
export const grabFillEl = document.getElementById('grab-fill');
export const grabTimeFillEl = document.getElementById('grab-time-fill');
export const worldUiLayer = document.getElementById('world-ui-layer');
export const hpFillEl = document.getElementById('hp-fill');
export const crystalCountEl = document.getElementById('crystal-count');
export const koCountEl = document.getElementById('ko-count');
export const modelBadgeEl = document.getElementById('model-badge');
export const cdDashEl = document.getElementById('cd-dash');
export const cdCastEl = document.getElementById('cd-cast');
export const kataReadoutEl = document.getElementById('kata-readout');
export const combatHudEl = document.getElementById('combat-hud');
export const touchControlsEl = document.getElementById('touch-controls');
if (touchControlsEl) {
  touchControlsEl.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch') hudState.isDesktopInput = false;
    hudState.touchWakeTimer = 2.6;
  }, { passive: true });
  touchControlsEl.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch' && ev.buttons > 0) {
      hudState.isDesktopInput = false;
      hudState.touchWakeTimer = 2.6;
    }
  }, { passive: true });
}

let toastTimer = null;
export function showToast(msg, ms) {
  toastEl.textContent = msg;
  toastEl.style.opacity = '1';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms || 2400);
}

export const LIGHT_PRESETS = [
  {
    name: 'Moonlit',
    sky: 0x1a2032,
    zenith: '#111524',
    horizon: '#262e47',
    groundReflect: '#181a26',
    sunColor: 0xcbd8ff,
    sunIntensity: 1.05,
    fillColor: 0x6366f1,
    fillIntensity: 0.34,
    hemiIntensity: 0.40,
    exposure: 0.96,
    fog: 0x1d2336,
    moonColor: 0xe6ecff,
    dir: new THREE.Vector3(0.52, 0.84, 0.56).normalize(),
    shadowTint: new THREE.Color(0.56, 0.60, 0.78),
    rim: new THREE.Color(0xa5b4fc),
    hemiSky: 0x7c8db8,
    hemiGround: 0x181924
  },
  {
    name: 'Blood Moon',
    sky: 0x1e0e16,
    zenith: '#12070c',
    horizon: '#3c1624',
    groundReflect: '#241219',
    sunColor: 0xff9494,
    sunIntensity: 1.10,
    fillColor: 0x9f1239,
    fillIntensity: 0.36,
    hemiIntensity: 0.38,
    exposure: 0.96,
    fog: 0x2a121d,
    moonColor: 0xf43f5e,
    dir: new THREE.Vector3(-0.62, 0.72, 0.48).normalize(),
    shadowTint: new THREE.Color(0.62, 0.44, 0.54),
    rim: new THREE.Color(0xfca5a5),
    hemiSky: 0xb86b7e,
    hemiGround: 0x211118
  },
  {
    name: 'Ashen Fog',
    sky: 0x242731,
    zenith: '#1a1c24',
    horizon: '#383d4c',
    groundReflect: '#232630',
    sunColor: 0xe2e8f0,
    sunIntensity: 1.02,
    fillColor: 0x94a3b8,
    fillIntensity: 0.38,
    hemiIntensity: 0.44,
    exposure: 0.95,
    fog: 0x2e3240,
    moonColor: 0xdbe2ef,
    dir: new THREE.Vector3(0.45, 0.86, 0.62).normalize(),
    shadowTint: new THREE.Color(0.62, 0.64, 0.72),
    rim: new THREE.Color(0xe2e8f0),
    hemiSky: 0x94a3b8,
    hemiGround: 0x222530
  }
];

export const appState = {
  useCelShader: true,
  showOutlines: true,
  crystals: 0,
  kos: 0,
  hp: 100,
  maxHp: 100
};

// Shared mutable references across character/combat modules (avoids ES module read-only let bindings)
export const charRefs = {
  isBlinking: false,
  faceMeshRef: null,
  r16EyeGroups: [],
  r16BrowGroups: [],
  r16HairSprings: [],
  boneRigRef: null,
  rig: {},
  isImportedGLB: false,
  combatSword: null,
  leftChainHook: null,
  leftArmChains: [],
  playerHitMats: []
};

export const combatState = {
  hitstopTimer: 0,
  slowMoTimer: 0,
  slowMoDur: 0.35,
  slowMoScale: 0.25,
  lockedEnemy: null
};
