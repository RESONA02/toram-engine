import { SFX } from '../core/audio.js';
import { appState, combatState } from '../core/state.js';
import { triggerImpactFlash, grabFillEl, grabTimeFillEl, koCountEl } from '../ui/hud.js';
import { charRoot } from '../engine/toram-core.js';
import { resolveObstacles } from '../world/graveyard.js';
import { menuState } from '../world/menu-scene.js';
import { spawnDustPuff, spawnFloatingText } from '../vfx/vfx.js';
import {
  spawnImpactBurst, severEnemyLimb, spawnBladeClashSparks, spawnBoneShards, spawnGroundDecal,
  bisectEnemyTorso, spawnCounterSlashAt, spawnGroundPlungeVfx
} from '../vfx/gore-vfx.js';
import { player, camState, grabState, counterSeq, triggerSlowMo, addCameraPunch } from '../entities/player-state.js';
import { endGrabUI, failGrabBite } from '../combat/clash-counter.js';
import { dampVal } from '../entities/animation.js';

// =========================================================================
// SWORD CLASH / ZOMBIE GRAB QTE & COUNTER FINISHER CHOREOGRAPHY
// =========================================================================
export function updateGrabAndCounterSequence(dt, rawDt, elapsed) {
  if (grabState.cooldown > 0) grabState.cooldown = Math.max(0, grabState.cooldown - rawDt);
  if (menuState.mode === 'playing' && grabState.active) {
    if (!grabState.enemy || grabState.enemy.dead) {
      endGrabUI();
    } else {
      grabState.timer -= rawDt;
      grabState.progress = Math.max(0.05, grabState.progress - rawDt * 0.22);
      grabState.pushPulse = Math.max(0, grabState.pushPulse - rawDt * 5.0);
      if (grabFillEl) grabFillEl.style.width = Math.round(grabState.progress * 100) + '%';
      if (grabTimeFillEl) grabTimeFillEl.style.width = Math.max(0, Math.round((grabState.timer / grabState.maxTime) * 100)) + '%';
      if (grabState.mode === 'sword_clash') {
        // Dynamic push back-and-forth along the clash axis + continuous grinding blade sparks + subtle screen rumble!
        const fwdX = Math.sin(player.yaw);
        const fwdZ = Math.cos(player.yaw);
        const clashShift = (grabState.progress - 0.45) * 0.55 + grabState.pushPulse * 0.12;
        player.pos.x = dampVal(player.pos.x, grabState.originX + fwdX * clashShift, rawDt, 14);
        player.pos.z = dampVal(player.pos.z, grabState.originZ + fwdZ * clashShift, rawDt, 14);
        camState.shakeAmp = Math.max(camState.shakeAmp, 0.026 + grabState.pushPulse * 0.032);
        charRoot.position.x = Math.sin(elapsed * 52.0) * 0.018;
        grabState.sparkTimer -= rawDt;
        if (grabState.sparkTimer <= 0) {
          grabState.sparkTimer = 0.055 + Math.random() * 0.045;
          const midX = (player.pos.x + grabState.enemy.group.position.x) * 0.5;
          const midZ = (player.pos.z + grabState.enemy.group.position.z) * 0.5;
          spawnBladeClashSparks(new THREE.Vector3(midX, 1.02 + (Math.random() - 0.5) * 0.14, midZ), 3, 0.95);
        }
      } else {
        // Tension shudder on player during zombie grab struggle
        charRoot.position.x = Math.sin(elapsed * 42.0) * 0.028;
      }
      if (grabState.timer <= 0) failGrabBite();
    }
  }

  if (counterSeq.active) {
    const ce = counterSeq.enemy;
    if (!ce || ce.dead) {
      counterSeq.active = false;
    } else {
      counterSeq.timer -= dt;
      const cp = 1 - Math.max(0, counterSeq.timer) / counterSeq.dur;
      const fwdX = Math.sin(counterSeq.yaw);
      const fwdZ = Math.cos(counterSeq.yaw);
      player.yaw = counterSeq.yaw;

      const rightX = Math.cos(counterSeq.yaw);
      const rightZ = -Math.sin(counterSeq.yaw);

      if (counterSeq.type === 'boss_parry_break') {
        // Non-Fatal Boss Counter: Heavy Guard Deflect + Spinning Armor-Breaker Cleave (keeps boss intact until fatal HP!)
        if (!counterSeq.hit1Done && cp >= 0.22) {
          counterSeq.hit1Done = true;
          ce.hp = Math.max(1, ce.hp - 36);
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.24;
          ce.hitSquash = 0.82;
          ce.hitTilt = 0.38;
          combatState.hitstopTimer = 0.060;
          triggerImpactFlash(0.55);
          triggerSlowMo(0.32, 0.30);
          addCameraPunch(0.18);
          SFX.clash(true); SFX.slash(3); SFX.hit(true);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 1.15, 0xfde047, Math.PI / 2 - 0.45, 1.65);
          spawnBladeClashSparks(new THREE.Vector3(ce.group.position.x, 1.15, ce.group.position.z), 18, 1.45);
        }
        if (!counterSeq.hit2Done && cp >= 0.56) {
          counterSeq.hit2Done = true;
          ce.hp = Math.max(1, ce.hp - 58);
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.34;
          ce.hitSquash = 1.0;
          ce.hitTilt = 0.65;
          ce.vx = fwdX * 14.5;
          ce.vz = fwdZ * 14.5;
          ce.staggerTimer = 1.35;
          combatState.hitstopTimer = 0.088;
          triggerImpactFlash(0.82);
          triggerSlowMo(0.46, 0.24);
          addCameraPunch(0.24);
          SFX.slash(5); SFX.hit(true);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 1.18, 0xff1e3c, Math.PI / 2 + 0.18, 2.05);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 1.18, 0xfbbf24, Math.PI / 2 + 0.18, 1.75);
          spawnBladeClashSparks(new THREE.Vector3(ce.group.position.x, 1.15, ce.group.position.z), 20, 1.55);
          spawnBoneShards(new THREE.Vector3(ce.group.position.x, 1.15, ce.group.position.z), 10);
          spawnDustPuff(ce.group.position, 0xe4e4e7);
        }
      } else if (counterSeq.type === 'clash_sever_bisect') {
        // Hit 1: Sever Skeleton's Sword-Holding Right Arm + Blade flying into the air at p = 0.24!
        if (!counterSeq.hit1Done && cp >= 0.24) {
          counterSeq.hit1Done = true;
          const d1 = 24;
          ce.hp = Math.max(1, ce.hp - d1);
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.22;
          ce.hitSquash = 0.85;
          ce.hitTilt = 0.34;
          combatState.hitstopTimer = 0.062;
          triggerImpactFlash(0.58);
          triggerSlowMo(0.38, 0.25);
          addCameraPunch(0.16);
          SFX.clash(true); SFX.slash(3); SFX.hit(true);
          // Physically sever skeleton's sword-holding right arm WITH sword clutched in it!
          severEnemyLimb(ce, 'armR', -rightX * 6.8 + fwdX * 2.6, 6.8, -rightZ * 6.8 + fwdZ * 2.6);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 1.02, 0xfde047, Math.PI / 2 - 0.52, 1.55);
          spawnBladeClashSparks(new THREE.Vector3(ce.group.position.x, 1.02, ce.group.position.z), 16, 1.40);
          spawnBoneShards(new THREE.Vector3(ce.group.position.x, 1.02, ce.group.position.z), 9);
        }
        // Hit 2: 45° Diagonal Kesa-giri Torso Bisection slicing skeleton cleanly in half diagonally at p = 0.60!
        if (!counterSeq.hit2Done && cp >= 0.60) {
          counterSeq.hit2Done = true;
          ce.hp = 0; // Fatal Finish Kill: never leave a bisected skeleton alive!
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.32;
          ce.vx = fwdX * 4.5;
          ce.vz = fwdZ * 4.5;
          ce.staggerTimer = 1.2;
          combatState.hitstopTimer = 0.098;
          triggerImpactFlash(0.95);
          triggerSlowMo(0.66, 0.17);
          addCameraPunch(0.28);
          SFX.slash(5); SFX.hit(true);
          bisectEnemyTorso(ce, fwdX, fwdZ, rightX, rightZ);
          // Razor-bright 45° diagonal crimson & gold bisection slash rings!
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 0.96, 0xff1e3c, Math.PI / 2 + 0.72, 2.05);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 0.96, 0xfbbf24, Math.PI / 2 + 0.72, 1.72);
        }
      } else if (counterSeq.type === 'arm_spin_head') {
        // Hit 1: Precision Double-Arm Sever Slash at p = 0.24
        if (!counterSeq.hit1Done && cp >= 0.24) {
          counterSeq.hit1Done = true;
          const d1 = 22;
          ce.hp = Math.max(1, ce.hp - d1); // Keep alive at 1 HP for decapitation finisher!
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.20;
          ce.hitSquash = 0.88;
          ce.hitTilt = 0.36;
          combatState.hitstopTimer = 0.055;
          triggerSlowMo(0.36, 0.26);
          addCameraPunch(0.14);
          SFX.slash(2); SFX.hit(true);
          // Physically sever BOTH zombie arms flying left & right!
          severEnemyLimb(ce, 'armL', rightX * 6.2 + fwdX * 2.4, 5.4, rightZ * 6.2 + fwdZ * 2.4);
          severEnemyLimb(ce, 'armR', -rightX * 6.2 + fwdX * 2.4, 5.8, -rightZ * 6.2 + fwdZ * 2.4);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 0.96, 0xff2a44, Math.PI / 2 - 0.14, 1.45);
          spawnImpactBurst(new THREE.Vector3(ce.group.position.x, 0.96, ce.group.position.z), 0xfbbf24, 9);
          spawnFloatingText(new THREE.Vector3(ce.group.position.x, 1.45, ce.group.position.z), '-' + d1, '#ffffff', 18);
        }
        // Hit 2: Pinpoint 360° Spinning Decapitation Slash at p = 0.56
        if (!counterSeq.hit2Done && cp >= 0.56) {
          counterSeq.hit2Done = true;
          const d2 = 56;
          ce.hp = Math.max(0, ce.hp - d2);
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.30;
          ce.hitSquash = 1.0;
          ce.hitTilt = 0.78;
          ce.hitVy = 4.6;
          ce.vx = fwdX * 15.8;
          ce.vz = fwdZ * 15.8;
          ce.staggerTimer = 1.05;
          ce.hp = 0; // Fatal Finish Kill: decapitation always finishes the target!
          combatState.hitstopTimer = 0.092;
          triggerImpactFlash(0.92);
          triggerSlowMo(0.60, 0.18);
          addCameraPunch(0.26);
          SFX.slash(5); SFX.hit(true);
          // Physically sever the zombie's HEAD rocketing spinning across the graveyard!
          severEnemyLimb(ce, 'head', fwdX * 7.8 + rightX * 3.8, 8.6, fwdZ * 7.8 + rightZ * 3.8);
          spawnGroundDecal(ce.group.position, false);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 1.24, 0xff1e3c, Math.PI / 2 + 0.06, 1.85);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 1.24, 0xfbbf24, Math.PI / 2 + 0.06, 1.55);
          spawnImpactBurst(new THREE.Vector3(ce.group.position.x, 1.24, ce.group.position.z), 0xff2a44, 14);
          spawnImpactBurst(new THREE.Vector3(ce.group.position.x, 1.24, ce.group.position.z), 0xfbbf24, 8);
          spawnFloatingText(new THREE.Vector3(ce.group.position.x, 1.80, ce.group.position.z), 'SEVER! -' + d2, '#fbbf24', 24);
        }
      } else {
        // Variant B: Precision Shin-Sever Sweep -> Zombie Collapses Flat -> Overhead Plunge Head-Execution!
        if (cp >= 0.36 && cp < 0.80) {
          // Step directly over the fallen zombie so inverted blade aligns straight over its head!
          const stepU = Math.min(1, (cp - 0.36) / 0.20);
          player.pos.x = counterSeq.originX + fwdX * (0.48 * stepU);
          player.pos.z = counterSeq.originZ + fwdZ * (0.48 * stepU);
          resolveObstacles(player.pos, 0.36);
        }
        // Hit 1: Low Shin-Sever Sweep cutting BOTH legs clean off at p = 0.24
        if (!counterSeq.hit1Done && cp >= 0.24) {
          counterSeq.hit1Done = true;
          const d1 = 20;
          ce.hp = Math.max(1, ce.hp - d1);
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.18;
          combatState.hitstopTimer = 0.055;
          triggerSlowMo(0.36, 0.26);
          addCameraPunch(0.13);
          SFX.slash(1); SFX.hit(true);
          // Physically sever BOTH legs flying sideways off the zombie!
          severEnemyLimb(ce, 'legL', rightX * 5.8 + fwdX * 1.8, 4.6, rightZ * 5.8 + fwdZ * 1.8);
          severEnemyLimb(ce, 'legR', -rightX * 5.8 + fwdX * 1.8, 4.9, -rightZ * 5.8 + fwdZ * 1.8);
          spawnCounterSlashAt(new THREE.Vector3(ce.group.position.x, 0, ce.group.position.z), counterSeq.yaw, 0.30, 0xff2a44, Math.PI / 2, 1.48);
          spawnDustPuff(ce.group.position, 0xd4d4d8);
          spawnImpactBurst(new THREE.Vector3(ce.group.position.x, 0.30, ce.group.position.z), 0xfef08a, 8);
          spawnFloatingText(new THREE.Vector3(ce.group.position.x, 1.15, ce.group.position.z), '-' + d1, '#ffffff', 18);
        }
        // Hit 2: Overhead Vertical Plunge Stab piercing & blasting the fallen zombie's head off at p = 0.64
        if (!counterSeq.hit2Done && cp >= 0.64) {
          counterSeq.hit2Done = true;
          const d2 = 60;
          ce.hp = Math.max(0, ce.hp - d2);
          ce.hitFlash = 1.0;
          ce.shakeAmp = 0.30;
          ce.staggerTimer = 1.1;
          ce.hp = 0; // Fatal Finish Kill: head plunge always finishes the target!
          combatState.hitstopTimer = 0.092;
          triggerImpactFlash(0.92);
          triggerSlowMo(0.62, 0.18);
          addCameraPunch(0.26);
          SFX.slash(4); SFX.hit(true);
          const headSpot = new THREE.Vector3(ce.group.position.x + fwdX * 0.42, 0.20, ce.group.position.z + fwdZ * 0.42);
          severEnemyLimb(ce, 'head', fwdX * 8.2, 7.6, fwdZ * 8.2);
          spawnGroundDecal(headSpot, false);
          spawnGroundPlungeVfx(headSpot);
          spawnImpactBurst(headSpot, 0xff2a44, 16);
          spawnImpactBurst(headSpot, 0xfbbf24, 10);
          spawnDustPuff(headSpot, 0xe4e4e7);
          spawnFloatingText(new THREE.Vector3(headSpot.x, 1.48, headSpot.z), 'EXECUTE! -' + d2, '#fbbf24', 24);
        }
      }

      if (counterSeq.timer <= 0) {
        if (ce.hp <= 0) {
          ce.dead = true;
          ce.respawnTimer = 6.0;
          ce.group.visible = false;
          ce.barEl.style.display = 'none';
          appState.kos++;
          koCountEl.textContent = 'KO ' + appState.kos;
          spawnDustPuff(ce.group.position, 0xfde047);
          spawnDustPuff(ce.group.position, 0xff2a44);
        } else {
          ce.visual.rotation.set(0, 0, 0);
          ce.visual.position.set(0, 0, 0);
        }
        counterSeq.active = false;
        counterSeq.enemy = null;
      }
    }
  }
}
