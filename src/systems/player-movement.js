import { SFX } from '../core/audio.js';
import { appState, combatState } from '../core/state.js';
import { hpFillEl, crystalCountEl } from '../ui/hud.js';
import { playerContainer } from '../engine/toram-core.js';
import { resolveObstacles } from '../world/graveyard.js';
import { menuState } from '../world/menu-scene.js';
import { spawnDustPuff, spawnRunDust, spawnFloatingText } from '../vfx/vfx.js';
import { spawnImpactBurst, spawnBladeClashSparks } from '../vfx/gore-vfx.js';
import { chainHookVfx, getLeftHandWorldPos, updateChainHookVfx } from '../vfx/combat-props.js';
import { crystals } from '../entities/enemies.js';
import { player, camState, rushState, grabState, counterSeq, addCameraPunch } from '../entities/player-state.js';
import { executeSwordSlash, executeLauncherSlash, executeAirComboSlash } from '../combat/skills.js';
import { dampVal } from '../entities/animation.js';
import { joyState, atkHold, keys } from '../input/controls.js';

// =========================================================================
// PLAYER LOCOMOTION, CHAIN-HOOK RUSH PHYSICS, JUMP & COLLECTIBLES
// =========================================================================
export function updatePlayerMovementAndCrystals(dt, rawDt, elapsed) {
  let inX = joyState.dx;
  let inY = joyState.dy;
  if (keys['KeyA'] || keys['ArrowLeft']) inX -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) inX += 1;
  if (keys['KeyW'] || keys['ArrowUp']) inY -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) inY += 1;

  const inLen = Math.hypot(inX, inY);
  if (inLen > 1) { inX /= inLen; inY /= inLen; }

  const camFwdX = -Math.sin(camState.yaw);
  const camFwdZ = -Math.cos(camState.yaw);
  const camRightX = Math.cos(camState.yaw);
  const camRightZ = -Math.sin(camState.yaw);

  let moveX = camRightX * inX - camFwdX * inY;
  let moveZ = camRightZ * inX - camFwdZ * inY;
  const moveMag = Math.hypot(moveX, moveZ);

  // Smooth analog deadzone + gentle acceleration/deceleration velocity (zero start/stop jerk!)
  const maxSpeed = player.dashTimer > 0 ? 13.6 : 6.2;
  let targetVx = 0, targetVz = 0;


  if (atkHold.down && !atkHold.fired) {
    atkHold.elapsed += rawDt;
    if (atkHold.elapsed >= 0.26) {
      atkHold.fired = true;
      executeLauncherSlash();
    }
  }
  if (!rushState.active && chainHookVfx.grp.visible) {
    updateChainHookVfx(false);
  }
  if (menuState.mode !== 'playing' || grabState.active || counterSeq.active) {
    targetVx = 0;
    targetVz = 0;
    if (grabState.active || counterSeq.active) {
      player.velX = 0;
      player.velZ = 0;
    }
  } else if (player.hurtTimer > 0.06) {
    // Brief damage stagger: let knockback velocity glide naturally without overriding
    targetVx = 0;
    targetVz = 0;
  } else if (rushState.active) {
    if (!combatState.lockedEnemy || combatState.lockedEnemy.dead) {
      rushState.active = false;
      updateChainHookVfx(false);
    } else {
      const rdx = combatState.lockedEnemy.group.position.x - player.pos.x;
      const rdz = combatState.lockedEnemy.group.position.z - player.pos.z;
      const rDist = Math.hypot(rdx, rdz);
      const strikeDist = combatState.lockedEnemy.radius + 1.34;
      const nx = rDist > 0.001 ? rdx / rDist : Math.sin(player.yaw);
      const nz = rDist > 0.001 ? rdz / rDist : Math.cos(player.yaw);
      player.yaw = Math.atan2(nx, nz);
      getLeftHandWorldPos(rushState.startPos);
      const eAirH = combatState.lockedEnemy.airY || 0;
      rushState.targetPos.set(combatState.lockedEnemy.group.position.x, eAirH + 0.96, combatState.lockedEnemy.group.position.z);

      if (rushState.phase === 'step_dash') {
        rushState.timer -= dt;
        updateChainHookVfx(false);
        if (rDist <= strikeDist || rushState.timer <= 0) {
          rushState.active = false;
          executeSwordSlash();
        } else {
          targetVx = nx * 13.5;
          targetVz = nz * 13.5;
        }
      } else if (rushState.phase === 'shoot') {
        rushState.timer -= dt;
        const p = 1 - Math.max(0, rushState.timer) / Math.max(0.01, rushState.phaseDur);
        const eased = 1 - Math.pow(1 - p, 2.2);
        rushState.hookPos.copy(rushState.startPos).lerp(rushState.targetPos, eased);
        updateChainHookVfx(true, rushState.startPos, rushState.hookPos, 0.16 * (1 - eased));
        targetVx = 0; targetVz = 0;
        if (rushState.timer <= 0) {
          rushState.phase = 'latch';
          rushState.timer = 0.055;
          // Impact latch on enemy chest!
          SFX.chainLatch();
          addCameraPunch(0.095);
          combatState.lockedEnemy.hitFlash = 0.78;
          combatState.lockedEnemy.shakeAmp = Math.max(combatState.lockedEnemy.shakeAmp, 0.16);
          combatState.lockedEnemy.shakePhase = Math.random() * 10;
          combatState.lockedEnemy.staggerTimer = Math.max(combatState.lockedEnemy.staggerTimer, 0.55);
          spawnBladeClashSparks(rushState.targetPos, 10, 1.15);
          spawnImpactBurst(rushState.targetPos, 0xff2ea6, 7);
        }
      } else if (rushState.phase === 'latch') {
        rushState.timer -= dt;
        rushState.hookPos.copy(rushState.targetPos);
        updateChainHookVfx(true, rushState.startPos, rushState.hookPos, 0.04);
        targetVx = 0; targetVz = 0;
        if (rushState.timer <= 0) {
          rushState.phase = 'zip';
          rushState.timer = 0.45;
          if (rushState.isAir) {
            player.grounded = false;
            combatState.lockedEnemy.airFloatTimer = Math.max(combatState.lockedEnemy.airFloatTimer, 0.55);
            combatState.lockedEnemy.airVy = Math.min(0.85, Math.max(0.20, combatState.lockedEnemy.airVy));
          }
          SFX.dash();
          spawnRunDust(player.pos, player.yaw, 4);
        }
      } else {
        // Phase 3: High-speed grapple pull straight to enemy (ground OR diagonally up into mid-air!)
        rushState.timer -= dt;
        rushState.hookPos.copy(rushState.targetPos);
        updateChainHookVfx(true, rushState.startPos, rushState.hookPos, 0.02);
        if (rushState.isAir) {
          const targetY = Math.min(2.35, Math.max(0.6, eAirH - 0.08));
          player.pos.y = dampVal(player.pos.y, targetY, dt, 16.0);
          player.vy = 0;
          player.grounded = false;
          const dist3D = Math.hypot(rDist, targetY - player.pos.y);
          if (dist3D <= strikeDist + 0.35 || rushState.timer <= 0) {
            rushState.active = false;
            rushState.isAir = false;
            updateChainHookVfx(false);
            player.airComboStep = 0;
            player.airHangTimer = 0.34;
            executeAirComboSlash();
          } else {
            targetVx = nx * 24.5;
            targetVz = nz * 24.5;
          }
        } else if (rDist <= strikeDist || rushState.timer <= 0) {
          rushState.active = false;
          updateChainHookVfx(false);
          executeSwordSlash();
        } else {
          targetVx = nx * 23.5;
          targetVz = nz * 23.5;
          if (Math.random() < dt * 16) spawnRunDust(player.pos, player.yaw, 1);
        }
      }
    }
  } else if (player.dashTimer > 0) {
    targetVx = Math.sin(player.yaw) * maxSpeed;
    targetVz = Math.cos(player.yaw) * maxSpeed;
  } else if (moveMag > 0.07) {
    const shapedMag = Math.min(1, (moveMag - 0.07) / 0.93);
    const curvedMag = shapedMag * (0.55 + 0.45 * shapedMag);
    const nx = moveX / moveMag;
    const nz = moveZ / moveMag;
    targetVx = nx * maxSpeed * curvedMag;
    targetVz = nz * maxSpeed * curvedMag;

    const targetYaw = Math.atan2(nx, nz);
    let diff = targetYaw - player.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnAlpha = 1 - Math.exp(-12.5 * dt);
    player.yaw += diff * turnAlpha;
    player.turnRate = dampVal(player.turnRate, Math.max(-1.3, Math.min(1.3, diff * 1.4)), dt, 9.0);
  } else {
    player.turnRate = dampVal(player.turnRate, 0, dt, 8.5);
  }

  const velRate = (targetVx !== 0 || targetVz !== 0) ? ((player.dashTimer > 0 || rushState.active) ? 24.0 : 10.5) : 9.0;
  player.velX = dampVal(player.velX, targetVx, dt, velRate);
  player.velZ = dampVal(player.velZ, targetVz, dt, velRate);
  player.speed = Math.hypot(player.velX, player.velZ);

  if (player.speed > 0.02) {
    player.pos.x += player.velX * dt;
    player.pos.z += player.velZ * dt;
    resolveObstacles(player.pos, 0.36);

    if (player.grounded) {
      player.walkCycle += dt * (3.8 + player.speed * 1.48);
      player.stepTimer -= dt;
      if (player.stepTimer <= 0 && player.speed > 1.7) {
        SFX.step();
        player.stepTimer = Math.max(0.22, 0.40 - player.speed * 0.024);
      }
      // Billowing white footstep dust clouds when running or dashing!
      player.dustTimer -= dt;
      if (player.dustTimer <= 0 && player.speed > 2.6) {
        const isFast = player.speed > 4.6 || player.dashTimer > 0;
        spawnRunDust(player.pos, player.yaw, isFast ? 2 : 1);
        player.dustTimer = isFast ? 0.095 : 0.16;
      }
    }
  }

  if (!player.grounded && !(rushState.active && rushState.isAir && rushState.phase === 'zip')) {
    if (player.airHangTimer > 0) {
      player.airHangTimer = Math.max(0, player.airHangTimer - dt);
      player.vy -= (player.vy > 0 ? 11.0 : 4.8) * dt;
      if (player.vy < -3.2) player.vy = -3.2;
    } else {
      player.vy -= 19.5 * dt;
    }
    player.pos.y = Math.min(2.45, player.pos.y + player.vy * dt);
    if (player.pos.y <= 0) {
      player.pos.y = 0;
      player.vy = 0;
      player.grounded = true;
      player.airHangTimer = 0;
      player.airComboStep = 0;
      player.isAirAttack = false;
      player.landTimer = 0.22;
      player.squashY = 0.90;
      player.squashVel = -0.95;
      spawnRunDust(player.pos, player.yaw, 3);
      spawnDustPuff(player.pos, 0xd4d4d8);
      spawnDustPuff(player.pos, 0xf4f4f5);
    }
  }

  playerContainer.position.copy(player.pos);
  playerContainer.rotation.y = player.yaw;


  // Collectible Crystals
  for (let i = 0; i < crystals.length; i++) {
    const c = crystals[i];
    if (!c.active) {
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) { c.active = true; c.mesh.visible = true; }
      continue;
    }
    c.mesh.rotation.y += dt * 2.1;
    c.mesh.position.y = 0.85 + Math.sin(elapsed * 2.8 + c.phase) * 0.16;
    if (Math.hypot(player.pos.x - c.baseX, player.pos.z - c.baseZ) < 1.05) {
      c.active = false;
      c.mesh.visible = false;
      c.respawnTimer = 11.0;
      appState.crystals++;
      crystalCountEl.textContent = 'MANA ' + appState.crystals;
      appState.hp = Math.min(appState.maxHp, appState.hp + 12);
      hpFillEl.style.width = (appState.hp / appState.maxHp * 100) + '%';
      SFX.crystal();
      spawnFloatingText(new THREE.Vector3(c.baseX, 1.3, c.baseZ), '+1 Mana', '#7dd3fc', 16);
    }
  }
}
