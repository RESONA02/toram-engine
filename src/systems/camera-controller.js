import { combatState } from '../core/state.js';
import { camera } from '../core/scene.js';
import { menuState } from '../world/menu-scene.js';
import { player, camState, rushState, grabState, counterSeq } from '../entities/player-state.js';
import { dampVal } from '../entities/animation.js';
import { activeCamPointers } from '../input/controls.js';

// =========================================================================
// DYNAMIC CINEMATIC 3RD-PERSON CAMERA CONTROLLER
// =========================================================================
export function updateCinematicCamera(dt, rawDt) {
  // Smooth Dynamic Cinematic 3rd-Person Camera (Lock-On Framing + Lead-Ahead + Dynamic Zoom/FOV + Banking + Hit Punch!)
  if (camState.manualDragTimer > 0) camState.manualDragTimer = Math.max(0, camState.manualDragTimer - dt);

  const hasLock = !!(combatState.lockedEnemy && !combatState.lockedEnemy.dead);
  const speedNorm = Math.min(1, player.speed / 6.2);

  // 1) Gentle Lock-On Over-The-Shoulder Framing Assist (never fights manual touch drag!)
  if (hasLock && camState.manualDragTimer <= 0 && activeCamPointers.size === 0) {
    const toEx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const toEz = combatState.lockedEnemy.group.position.z - player.pos.z;
    // Position camera smoothly behind player with a cinematic ~18° side angle toward enemy
    const desiredCamYaw = Math.atan2(-toEx, -toEz) + 0.30;
    let dyaw = desiredCamYaw - camState.targetYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    camState.targetYaw += dyaw * (1 - Math.exp(-3.2 * dt));
  }

  // 2) Dynamic Distance & FOV Breathing (zooms in dramatically on Zombie Grab, subtly for Lock-On/Finisher, pulls back on Sprint/Dash/Cast!)
  let targetDynDist = 0;
  let targetFov = 38.0;
  const camDt = combatState.slowMoTimer > 0 ? rawDt : dt;
  let overridePitch = null;
  if (menuState.mode === 'menu' || menuState.mode === 'awakening') {
    const ap = menuState.mode === 'awakening' ? Math.min(1, menuState.awakeTimer / menuState.awakeDur) : 0;
    camState.targetYaw = -0.78 + ap * 0.18;
    overridePitch = 0.08;
    targetDynDist = -0.55 - ap * 0.55;
    targetFov = 36.0 - ap * 5.0;
  } else if (counterSeq.active) {
    const cp = 1 - Math.max(0, counterSeq.timer) / counterSeq.dur;
    // Wide, comprehensive Semi-Side-View (3/4 lateral profile) with dynamic FOV zoom on sever hits & Zanshin ease-out!
    const impactZoom = combatState.slowMoTimer > 0.05 ? 1.0 : 0.0;
    targetDynDist = 0.35 - impactZoom * 0.24;
    targetFov = cp > 0.82 ? 37.5 : (36.5 - impactZoom * 2.8);
    if (counterSeq.type === 'clash_sever_bisect' || counterSeq.type === 'boss_parry_break') {
      overridePitch = cp < 0.45 ? 0.18 : 0.22;
      if (activeCamPointers.size === 0) {
        const desiredYaw = counterSeq.yaw + (1.42 - cp * 0.30);
        let cDy = desiredYaw - camState.targetYaw;
        while (cDy > Math.PI) cDy -= Math.PI * 2;
        while (cDy < -Math.PI) cDy += Math.PI * 2;
        camState.targetYaw += cDy * (1 - Math.exp(-8.5 * camDt));
      }
    } else if (counterSeq.type === 'arm_spin_head') {
      overridePitch = cp < 0.45 ? 0.17 : 0.21;
      if (activeCamPointers.size === 0) {
        // Smooth semi-side-view glide (~80° -> ~66° lateral profile)
        const desiredYaw = counterSeq.yaw + (1.40 - cp * 0.26);
        let cDy = desiredYaw - camState.targetYaw;
        while (cDy > Math.PI) cDy -= Math.PI * 2;
        while (cDy < -Math.PI) cDy += Math.PI * 2;
        camState.targetYaw += cDy * (1 - Math.exp(-8.5 * camDt));
      }
    } else {
      overridePitch = cp < 0.42 ? 0.16 : 0.28;
      if (activeCamPointers.size === 0) {
        // Smooth opposite semi-side-view glide (~-80° -> ~-65° lateral profile)
        const desiredYaw = counterSeq.yaw - (1.40 - cp * 0.26);
        let cDy = desiredYaw - camState.targetYaw;
        while (cDy > Math.PI) cDy -= Math.PI * 2;
        while (cDy < -Math.PI) cDy += Math.PI * 2;
        camState.targetYaw += cDy * (1 - Math.exp(-8.5 * camDt));
      }
    }
  } else if (grabState.active) {
    const isClash = grabState.mode === 'sword_clash';
    targetDynDist = isClash ? -0.15 : -0.75;
    targetFov = isClash ? 36.5 : 35.0;
    // Frame Sword Clash in heroic semi-side-view or Zombie Grab in close side-angle!
    if (activeCamPointers.size === 0) {
      const sideCamYaw = player.yaw + (isClash ? 1.38 : 1.15);
      let gDy = sideCamYaw - camState.targetYaw;
      while (gDy > Math.PI) gDy -= Math.PI * 2;
      while (gDy < -Math.PI) gDy += Math.PI * 2;
      camState.targetYaw += gDy * (1 - Math.exp(-7.0 * camDt));
    }
  } else if (player.castTimer > 0) {
    targetDynDist = 0.85;
    targetFov = 43.5;
  } else if (!player.grounded && (player.pos.y > 0.45 || (rushState.active && rushState.isAir))) {
    // Heroic Aerial Combo Camera: pull slightly wider & lower pitch so sky-juggle stays dead-center!
    targetDynDist = 0.85;
    targetFov = 43.0;
    overridePitch = 0.13;
  } else if (player.dashTimer > 0 || rushState.active) {
    targetDynDist = 0.65;
    targetFov = 44.0;
  } else if (player.attackTimer > 0 && player.comboStep === 5) {
    // Dramatic focus zoom on Makko-giri overhead finisher!
    targetDynDist = -0.18;
    targetFov = 36.5;
  } else if (hasLock) {
    targetDynDist = 0.15 + speedNorm * 0.30;
    targetFov = 38.5 + speedNorm * 2.6;
  } else {
    targetDynDist = speedNorm * 0.42;
    targetFov = 38.0 + speedNorm * 3.2;
  }

  camState.yaw = dampVal(camState.yaw, camState.targetYaw, camDt, 11.5);
  camState.pitch = dampVal(camState.pitch, overridePitch !== null ? overridePitch : camState.targetPitch, camDt, 8.5);
  camState.dynDist = dampVal(camState.dynDist, targetDynDist, camDt, 5.5);
  camState.distance = dampVal(camState.distance, camState.targetDist + camState.dynDist, camDt, 8.0);

  // 3) Movement Lead-Ahead + Lock-On Midpoint Framing + Semi-Side-View Counter Centering
  const inCounter = counterSeq.active && counterSeq.enemy;
  const targetLeadX = inCounter
    ? (counterSeq.enemy.group.position.x - player.pos.x) * 0.52
    : (hasLock ? (combatState.lockedEnemy.group.position.x - player.pos.x) * 0.24 : player.velX * 0.13);
  const targetLeadZ = inCounter
    ? (counterSeq.enemy.group.position.z - player.pos.z) * 0.52
    : (hasLock ? (combatState.lockedEnemy.group.position.z - player.pos.z) * 0.24 : player.velZ * 0.13);
  camState.leadX = dampVal(camState.leadX, targetLeadX, camDt, inCounter ? 8.5 : 4.8);
  camState.leadZ = dampVal(camState.leadZ, targetLeadZ, camDt, inCounter ? 8.5 : 4.8);

  const targetShoulder = (menuState.mode === 'menu' || menuState.mode === 'awakening') ? -0.72 : (inCounter ? 0.0 : (hasLock ? 0.32 : 0.0));
  camState.shoulderOffset = dampVal(camState.shoulderOffset, targetShoulder, camDt, 5.0);

  const camRightVecX = Math.cos(camState.yaw);
  const camRightVecZ = -Math.sin(camState.yaw);

  const enemyAirY = hasLock ? (combatState.lockedEnemy.airY || 0) : 0;
  const inAirCombat = !player.grounded && (player.pos.y > 0.40 || (rushState.active && rushState.isAir));
  const desiredLookX = player.pos.x + camState.leadX + camRightVecX * camState.shoulderOffset;
  const desiredLookY = inCounter
    ? (counterSeq.type === 'leg_sweep_stab' && counterSeq.hit1Done ? 0.64 : 0.90)
    : (inAirCombat
      ? (Math.max(player.pos.y, (player.pos.y + enemyAirY) * 0.52) + 0.98)
      : (player.pos.y * 0.72 + enemyAirY * 0.36 + 0.96));
  const desiredLookZ = player.pos.z + camState.leadZ + camRightVecZ * camState.shoulderOffset;

  camState.lookPos.x = dampVal(camState.lookPos.x, desiredLookX, camDt, 9.5);
  camState.lookPos.y = dampVal(camState.lookPos.y, desiredLookY, camDt, inAirCombat ? 13.0 : 8.0);
  camState.lookPos.z = dampVal(camState.lookPos.z, desiredLookZ, camDt, 9.5);

  if (Math.abs(camera.fov - targetFov) > 0.04) {
    camera.fov = dampVal(camera.fov, targetFov, dt, 6.5);
    camera.updateProjectionMatrix();
  }

  // 4) Decaying Combat Hit-Punch Shake (Level horizon — no banking roll tilt)
  camState.roll = 0;

  let shakeX = 0, shakeY = 0;
  if (camState.shakeAmp > 0.002) {
    camState.shakePhase += dt * 52.0;
    shakeX = Math.sin(camState.shakePhase) * camState.shakeAmp;
    shakeY = Math.cos(camState.shakePhase * 1.37) * camState.shakeAmp * 0.7;
    camState.shakeAmp *= Math.exp(-14.0 * dt);
  } else {
    camState.shakeAmp = 0;
  }

  const horizDist = Math.cos(camState.pitch) * camState.distance;
  const vertDist = Math.sin(camState.pitch) * camState.distance;
  camera.position.set(
    camState.lookPos.x + Math.sin(camState.yaw) * horizDist + camRightVecX * shakeX,
    Math.max(0.45, camState.lookPos.y + vertDist + shakeY),
    camState.lookPos.z + Math.cos(camState.yaw) * horizDist + camRightVecZ * shakeX
  );
  camera.lookAt(camState.lookPos);
}
