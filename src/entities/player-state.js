import { combatState } from '../core/state.js';

// =========================================================================
// PLAYER, CAMERA, RUSH, GRAB & COUNTER RUNTIME STATE (Zero Circular Deps)
// =========================================================================
export const player = {
  pos: new THREE.Vector3(0, 0, 2.2),
  yaw: 0, // Facing toward camera initially so user immediately sees their exact face & eyes!
  vy: 0,
  grounded: true,
  speed: 0,
  walkCycle: 0,
  stepTimer: 0,
  dustTimer: 0,
  attackTimer: 0,
  attackDuration: 0.30,
  comboStep: 0,
  comboWindow: 0,
  airHangTimer: 0,
  airComboStep: 0,
  isAirAttack: false,
  airAnimStep: 0,
  dashTimer: 0,
  dashCooldown: 0,
  castTimer: 0,
  castCooldown: 0,
  invulnTimer: 0,
  velX: 0,
  velZ: 0,
  animSpeed: 0,
  turnRate: 0,
  landTimer: 0,
  squashY: 1.0,
  squashVel: 0.0,
  spinOffset: 0.0,
  smoothDt: 0.016,
  combatMoodTimer: 0.0,
  seriousness: 0.0,
  hurtTimer: 0.0,
  hurtFlash: 0.0,
  hurtShake: 0.0,
  hurtShakePhase: 0.0
};
combatState.hitstopTimer = 0.0;
combatState.slowMoTimer = 0.0;
combatState.slowMoDur = 0.45;
combatState.slowMoScale = 0.24;
export function triggerSlowMo(dur, scale) {
  combatState.slowMoDur = Math.max(0.15, dur || 0.42);
  combatState.slowMoTimer = Math.max(combatState.slowMoTimer, combatState.slowMoDur);
  combatState.slowMoScale = scale || 0.24;
}

export const camState = {
  yaw: 0,
  pitch: 0.22,
  distance: 5.8,
  targetYaw: 0,
  targetPitch: 0.22,
  targetDist: 5.8,
  dynDist: 0,
  roll: 0,
  shoulderOffset: 0,
  leadX: 0,
  leadZ: 0,
  shakeAmp: 0,
  shakePhase: 0,
  manualDragTimer: 0,
  lookPos: new THREE.Vector3(0, 0.94, 2.2)
};

export function addCameraPunch(amount) {
  camState.shakeAmp = Math.min(0.28, Math.max(camState.shakeAmp, amount));
  camState.shakePhase = Math.random() * 10;
}

export const rushState = {
  active: false,
  phase: 'shoot', // 'shoot' | 'latch' | 'zip'
  timer: 0,
  cooldown: 0,
  isAir: false,
  phaseDur: 0.13,
  hookPos: new THREE.Vector3(),
  startPos: new THREE.Vector3(),
  targetPos: new THREE.Vector3()
};

export const grabState = {
  active: false,
  mode: 'zombie_grab', // 'zombie_grab' | 'sword_clash'
  enemy: null,
  progress: 0,
  timer: 0,
  maxTime: 2.85,
  cooldown: 0,
  pushPulse: 0,
  sparkTimer: 0,
  originX: 0,
  originZ: 0
};

export const counterSeq = {
  active: false,
  type: 'arm_spin_head', // 'arm_spin_head' | 'leg_sweep_stab'
  enemy: null,
  timer: 0,
  dur: 1.08,
  hit1Done: false,
  hit2Done: false,
  originX: 0,
  originZ: 0,
  yaw: 0
};
