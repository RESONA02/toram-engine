import { SFX } from '../core/audio.js';
import { appState, combatState } from '../core/state.js';
import { triggerImpactFlash, koCountEl } from '../ui/hud.js';
import { ARENA_RADIUS, obstacles, resolveObstacles } from '../world/graveyard.js';
import { menuState } from '../world/menu-scene.js';
import { spawnDustPuff } from '../vfx/vfx.js';
import {
  spawnImpactBurst, severEnemyLimb, spawnBoneShards, spawnGroundDecal, spawnGroundPlungeVfx
} from '../vfx/gore-vfx.js';
import { enemies, updateEyeRibbon } from '../entities/enemies.js';
import { player, grabState, counterSeq, addCameraPunch } from '../entities/player-state.js';
import { applyPlayerDamage, startSwordClash, startZombieGrab } from '../combat/clash-counter.js';
import { dampRot, dampVal } from '../entities/animation.js';

// =========================================================================
// ENEMY AI, SEPARATION, PROCEDURAL COMBAT RIG ANIMATION & EYE TRAILS
// =========================================================================
const flashRed = new THREE.Color(0xff2a3c);

export function updateEnemies(dt, rawDt, elapsed) {
  // Enemies
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (menuState.mode !== 'playing') { e.group.visible = false; continue; }
    if (!e.dead && !e.group.visible) e.group.visible = true;
    if (e.dead) {
      if (e.eyeTrails) {
        for (let ti = 0; ti < e.eyeTrails.length; ti++) {
          e.eyeTrails[ti].trail.mesh.visible = false;
          e.eyeTrails[ti].trail.inited = false;
        }
      }
      e.respawnTimer -= dt;
      if (e.respawnTimer <= 0) {
        e.dead = false; e.hp = e.maxHp;
        e.group.position.set(e.homeX, 0, e.homeZ);
        e.visual.position.set(0, 0, 0);
        e.visual.rotation.set(0, 0, 0);
        e.visual.scale.set(1, 1, 1);
        for (let mi = 0; mi < e.mats.length; mi++) {
          e.mats[mi].mat.uniforms.uColor.value.copy(e.mats[mi].baseColor);
        }
        if (e.limbs) {
          Object.values(e.limbs).forEach((lb) => { if (lb) lb.visible = true; });
        }
        e.group.visible = true;
        e.vx = 0; e.vz = 0;
        e.hitFlash = 0; e.staggerTimer = 0; e.shakeAmp = 0;
        e.hitSquash = 0; e.hitTilt = 0; e.hitY = 0; e.hitVy = 0;
        e.airY = 0; e.airVy = 0; e.airFloatTimer = 0; e.slamPending = false;
      }
      continue;
    }

    if (e.hitFlash > 0) {
      e.hitFlash = Math.max(0, e.hitFlash - rawDt * 4.2);
      for (let mi = 0; mi < e.mats.length; mi++) {
        e.mats[mi].mat.uniforms.uColor.value.copy(e.mats[mi].baseColor).lerp(flashRed, e.hitFlash * 0.88);
      }
    }
    if (e.staggerTimer > 0) e.staggerTimer = Math.max(0, e.staggerTimer - dt);
    if (e.attackCooldown > 0) e.attackCooldown -= dt;

    const dxP = player.pos.x - e.group.position.x;
    const dzP = player.pos.z - e.group.position.z;
    const distP = Math.hypot(dxP, dzP);
    const isBoss = e.type === 'deathknight';
    const speed = isBoss ? 1.80 : (e.type === 'skeleton' ? 2.40 : 1.55);
    const isAggro = distP < 8.8;
    let moveFactor = 0.0;

    // Trigger sharp red eye-streak flash when spotting the player!
    if (isAggro && !e.wasAggro) {
      e.eyeStreakTimer = 0.24;
      e.eyeStreakDir = Math.random() < 0.5 ? 1 : -1;
    }
    e.wasAggro = isAggro;

    let desiredYaw = e.group.rotation.y;
    const isGrabbingMe = grabState.active && grabState.enemy === e;
    const isCounterTarget = counterSeq.active && counterSeq.enemy === e;
    if (e.attackAnimTimer > 0) {
      e.attackAnimTimer = Math.max(0, e.attackAnimTimer - dt);
    }

    if (isGrabbingMe) {
      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);
      if (grabState.mode === 'sword_clash') {
        // Lock skeleton right across crossed blades, sliding slightly as both push back-and-forth!
        const baseDist = isBoss ? 1.14 : 0.96;
        const osc = Math.sin(elapsed * 32.0) * 0.022;
        e.group.position.x = player.pos.x + fwdX * (baseDist + osc);
        e.group.position.z = player.pos.z + fwdZ * (baseDist + osc);
        e.group.rotation.y = player.yaw + Math.PI;
        desiredYaw = e.group.rotation.y;
        e.vx = 0; e.vz = 0;
        if (e.eyeStreakTimer <= 0 && Math.random() < rawDt * 4.5) {
          e.eyeStreakTimer = 0.24;
          e.eyeStreakDir = Math.random() < 0.5 ? 1 : -1;
        }
      } else {
        // Lock zombie directly onto player's front trying to bite their neck!
        const lungeOsc = Math.sin(elapsed * 18.0) * 0.055 - grabState.pushPulse * 0.14;
        e.group.position.x = player.pos.x + fwdX * (0.56 - lungeOsc);
        e.group.position.z = player.pos.z + fwdZ * (0.56 - lungeOsc);
        e.group.rotation.y = player.yaw + Math.PI;
        desiredYaw = e.group.rotation.y;
        e.vx = 0; e.vz = 0;
        // Periodic furious crimson eye-streaks during the neck-bite struggle
        if (e.eyeStreakTimer <= 0 && Math.random() < rawDt * 3.8) {
          e.eyeStreakTimer = 0.22;
          e.eyeStreakDir = Math.random() < 0.5 ? 1 : -1;
        }
      }
    } else if (isCounterTarget) {
      const cp = 1 - Math.max(0, counterSeq.timer) / counterSeq.dur;
      const fwdX = Math.sin(counterSeq.yaw);
      const fwdZ = Math.cos(counterSeq.yaw);
      if (counterSeq.type === 'boss_parry_break') {
        if (!counterSeq.hit2Done) {
          const sep = counterSeq.hit1Done ? 1.18 : 1.05;
          e.group.position.x = dampVal(e.group.position.x, counterSeq.originX + fwdX * sep, dt, 14);
          e.group.position.z = dampVal(e.group.position.z, counterSeq.originZ + fwdZ * sep, dt, 14);
          e.group.rotation.y = counterSeq.yaw + Math.PI;
        }
      } else if (counterSeq.type === 'clash_sever_bisect') {
        const sep = counterSeq.hit1Done ? 0.92 : 0.90;
        e.group.position.x = dampVal(e.group.position.x, counterSeq.originX + fwdX * sep, dt, 14);
        e.group.position.z = dampVal(e.group.position.z, counterSeq.originZ + fwdZ * sep, dt, 14);
        e.group.rotation.y = counterSeq.yaw + Math.PI;
      } else if (counterSeq.type === 'arm_spin_head') {
        if (!counterSeq.hit2Done) {
          // Step back stumbling after arm slash, right in range for 360° head cleave!
          const sep = counterSeq.hit1Done ? 0.80 : 0.64;
          e.group.position.x = dampVal(e.group.position.x, counterSeq.originX + fwdX * sep, dt, 14);
          e.group.position.z = dampVal(e.group.position.z, counterSeq.originZ + fwdZ * sep, dt, 14);
          e.group.rotation.y = counterSeq.yaw + Math.PI;
        }
      } else {
        // Swept off feet and lying flat on back right in front of player for overhead head-stab!
        const sep = counterSeq.hit1Done ? 0.86 : 0.64;
        e.group.position.x = dampVal(e.group.position.x, counterSeq.originX + fwdX * sep, dt, 12);
        e.group.position.z = dampVal(e.group.position.z, counterSeq.originZ + fwdZ * sep, dt, 12);
        e.group.rotation.y = counterSeq.yaw + Math.PI;
      }
      desiredYaw = e.group.rotation.y;
    } else if (grabState.active || counterSeq.active) {
      // Crowd Clearance: keep bystander monsters cleanly back so they never clip into or block the Semi-Side-View duel camera!
      if (distP < 3.6 && distP > 0.001) {
        const pushSpd = (3.6 - distP) * 2.4;
        e.group.position.x -= (dxP / distP) * pushSpd * dt;
        e.group.position.z -= (dzP / distP) * pushSpd * dt;
        moveFactor = 0.45;
      }
      desiredYaw = Math.atan2(dxP, dzP);
    } else if (e.staggerTimer <= 0 && e.attackAnimTimer <= 0) {
      if (isAggro && distP > e.radius + 0.55) {
        e.group.position.x += (dxP / distP) * speed * dt;
        e.group.position.z += (dzP / distP) * speed * dt;
        desiredYaw = Math.atan2(dxP, dzP);
        moveFactor = 1.0;
      } else if (isAggro) {
        desiredYaw = Math.atan2(dxP, dzP);
      } else {
        // Natural Patrol <-> Idle rhythm so monsters showcase their unique Idle & Walk animations!
        if (e.idlePause > 0) {
          e.idlePause -= dt;
          if (e.idlePause <= 0) {
            const a = Math.random() * Math.PI * 2;
            const r = 1.4 + Math.random() * 2.8;
            e.patrolX = e.homeX + Math.cos(a) * r;
            e.patrolZ = e.homeZ + Math.sin(a) * r;
          }
        } else {
          const pdx = e.patrolX - e.group.position.x;
          const pdz = e.patrolZ - e.group.position.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd > 0.25) {
            e.group.position.x += (pdx / pd) * (speed * 0.56) * dt;
            e.group.position.z += (pdz / pd) * (speed * 0.56) * dt;
            desiredYaw = Math.atan2(pdx, pdz);
            moveFactor = 0.68;
          } else {
            e.idlePause = 1.8 + Math.random() * 2.2;
          }
        }
      }
      // Smooth shortest-angle yaw rotation (no snappy robotic turns)
      let yDiff = desiredYaw - e.group.rotation.y;
      while (yDiff > Math.PI) yDiff -= Math.PI * 2;
      while (yDiff < -Math.PI) yDiff += Math.PI * 2;
      e.group.rotation.y += yDiff * (1 - Math.exp(-8.5 * dt));
    }

    // Predatory Red-Eye Left/Right Head Scanning + Quick Crimson Eye-Streak Glints!
    e.lookTimer -= dt;
    if (e.lookTimer <= 0) {
      if (isAggro) {
        // Sharp predatory glance flicks even while stalking the player
        e.targetLookYaw = (Math.random() - 0.5) * 0.42;
        e.lookTimer = 0.9 + Math.random() * 1.1;
        if (Math.random() < 0.65) {
          e.eyeStreakTimer = 0.20;
          e.eyeStreakDir = e.targetLookYaw >= 0 ? 1 : -1;
        }
      } else {
        // Distinct left <-> right head scan in Idle & Patrol
        const side = e.targetLookYaw > 0.1 ? -1 : (e.targetLookYaw < -0.1 ? 1 : (Math.random() < 0.5 ? 1 : -1));
        e.targetLookYaw = side * (0.48 + Math.random() * 0.34);
        e.lookTimer = 1.0 + Math.random() * 1.4;
        e.eyeStreakTimer = 0.22;
        e.eyeStreakDir = side;
      }
    }
    e.lookYaw = dampVal(e.lookYaw, e.targetLookYaw, dt, 11.5);

    // Animate darting crimson pupils & sharp whip-out red eye-streaks
    if (e.eyePupils) {
      const gazeShift = Math.max(-1, Math.min(1, e.lookYaw * 1.4)) * 0.017 * e.sc;
      for (let pi = 0; pi < e.eyePupils.length; pi++) {
        const p = e.eyePupils[pi];
        p.position.x = p.userData.baseX + gazeShift;
      }
    }
    let eyeBoost = isAggro ? 0.55 : 0.18;
    if (e.eyeStreakTimer > 0) {
      e.eyeStreakTimer = Math.max(0, e.eyeStreakTimer - rawDt);
      const u = 1 - e.eyeStreakTimer / 0.26;
      eyeBoost = Math.max(eyeBoost, Math.sin(Math.min(1, Math.max(0, u)) * Math.PI) * 1.25);
    }
    const pulse = 1 + Math.sin(elapsed * 12.0 + e.phase) * 0.10;
    if (e.eyeGlowSprites) {
      for (let gi = 0; gi < e.eyeGlowSprites.length; gi++) {
        const gs = e.eyeGlowSprites[gi];
        const s = (0.22 + eyeBoost * 0.14) * pulse * e.sc;
        gs.scale.set(s, s, 1);
        gs.material.opacity = Math.min(1.0, 0.82 + eyeBoost * 0.25);
      }
    }
    if (e.eyeFlareSprites) {
      for (let fi = 0; fi < e.eyeFlareSprites.length; fi++) {
        const fs = e.eyeFlareSprites[fi];
        const fw = (0.46 + eyeBoost * 0.85) * pulse * e.sc;
        const fh = (0.075 + eyeBoost * 0.055) * e.sc;
        fs.scale.set(fw, fh, 1);
        fs.material.opacity = Math.min(1.0, 0.38 + eyeBoost * 0.58);
      }
    }

    // Smooth C2-Damped Signature Idle & Walk Animations Unique to Each Monster Type!
    e.animSpeed = dampVal(e.animSpeed, e.staggerTimer > 0 ? 0 : moveFactor, dt, 8.5);
    if (e.limbs && e.limbs.legL) {
      const spd = e.animSpeed;
      const idleMix = 1 - Math.min(1, spd * 1.35);
      if (spd > 0.04) {
        const cadence = e.type === 'skeleton' ? 8.2 : (isBoss ? 5.2 : 4.6);
        e.walkPhase += dt * cadence * (0.55 + spd * 0.55);
      }
      const w = e.walkPhase;
      const sinW = Math.sin(w);
      const cosW = Math.cos(w);
      const bounce = 0.5 - 0.5 * Math.cos(2 * w); // C2 smooth vertical stride wave
      const tIdle = elapsed * (e.type === 'skeleton' ? 3.2 : (isBoss ? 1.9 : 2.2)) + e.phase;

      let torY = e.limbs.torso.userData.baseY;
      let torRx = 0, torRy = 0, torRz = 0;
      let hdRx = 0, hdRy = e.lookYaw, hdRz = 0;
      let aLRx = 0, aLRy = 0, aLRz = 0.12, eLRx = -0.25;
      let aRRx = 0, aRRy = 0, aRRz = -0.12, eRRx = -0.25;
      let lLRx = 0, kLRx = 0, lRRx = 0, kRRx = 0;

      if (isCounterTarget) {
        if (counterSeq.type === 'boss_parry_break') {
          torRx = counterSeq.hit2Done ? -0.58 : (counterSeq.hit1Done ? -0.28 : 0.14);
          torRy = counterSeq.hit1Done ? 0.48 : -0.22;
          hdRx = -0.35;
          aRRx = counterSeq.hit1Done ? -1.45 : -0.95; aRRz = -0.65; eRRx = -0.35;
          aLRx = -0.40; aLRz = 0.55; eLRx = -0.45;
        } else if (counterSeq.type === 'clash_sever_bisect') {
          // Recoil staggered after sword-hand severed -> lower legs buckle after diagonal torso bisection!
          torRx = counterSeq.hit1Done ? -0.32 : 0.16;
          torRy = counterSeq.hit1Done ? 0.42 : -0.18;
          hdRx = -0.38;
          aLRx = -0.45; aLRz = 0.85; eLRx = -0.55;
          lLRx = counterSeq.hit2Done ? -0.35 : -0.15; kLRx = counterSeq.hit2Done ? 0.72 : 0.25;
          lRRx = counterSeq.hit2Done ? 0.25 : 0.18; kRRx = counterSeq.hit2Done ? 0.68 : 0.22;
        } else if (counterSeq.type === 'arm_spin_head') {
          // Flung wide open after arm slash -> head snapped violently back on 360° spin cleave!
          torRx = counterSeq.hit2Done ? -0.68 : (counterSeq.hit1Done ? -0.35 : 0.25);
          hdRx = counterSeq.hit2Done ? -0.95 : -0.45;
          aLRx = -0.30; aLRz = counterSeq.hit1Done ? 1.25 : 0.45; eLRx = -0.25;
          aRRx = -0.30; aRRz = counterSeq.hit1Done ? -1.25 : -0.45; eRRx = -0.25;
          kLRx = 0.28; kRRx = 0.28;
        } else {
          // Legs swept out -> sprawled helplessly on its back for head-stab!
          torRx = counterSeq.hit1Done ? -0.15 : 0.20;
          hdRx = counterSeq.hit2Done ? -0.55 : -0.20;
          aLRx = -0.65; aLRz = 0.95; eLRx = -0.45;
          aRRx = -0.65; aRRz = -0.95; eRRx = -0.45;
          lLRx = -0.45; kLRx = 0.35;
          lRRx = -0.35; kRRx = 0.42;
        }
      } else if (isGrabbingMe && grabState.mode === 'sword_clash') {
        // SKELETON SWORD CLASH: Pressing rusted blade hard against player's sword with vibrating grind!
        const grind = Math.sin(elapsed * 42.0) * 0.06;
        const pushed = grabState.pushPulse;
        torY -= 0.06;
        torRx = 0.20 - pushed * 0.22;
        torRy = 0.22 + grind;
        hdRx = -0.06;
        hdRy = -0.18;
        aRRx = -1.24 + pushed * 0.20 + grind * 1.8; aRRy = -0.34; aRRz = -0.18; eRRx = -0.62;
        aLRx = -0.82; aLRy = 0.32; aLRz = 0.28; eLRx = -0.74;
        lLRx = -0.34; kLRx = 0.45;
        lRRx = 0.34;  kRRx = 0.38;
        if (e.limbs.jaw) e.limbs.jaw.rotation.x = 0.18 + Math.abs(grind) * 1.6;
      } else if (isGrabbingMe) {
        // ZOMBIE NECK-BITE STRUGGLE: Lunging torso, arms locked around player, jaws snapping at neck!
        const snap = Math.sin(elapsed * 20.0);
        const push = grabState.pushPulse;
        torY += -0.02 + Math.abs(snap) * 0.03;
        torRx = 0.34 + snap * 0.12 - push * 0.26;
        torRy = Math.sin(elapsed * 13.0) * 0.14;
        torRz = Math.cos(elapsed * 15.0) * 0.08;
        hdRx = 0.26 + snap * 0.24 - push * 0.22;
        hdRy = Math.sin(elapsed * 17.0) * 0.18;
        hdRz = Math.sin(elapsed * 11.0) * 0.20;
        // Arms gripping tightly forward around player's shoulders
        aLRx = -1.48 + push * 0.18; aLRy = -0.32; aLRz = -0.10; eLRx = -0.68;
        aRRx = -1.48 + push * 0.18; aRRy = 0.32;  aRRz = 0.10;  eRRx = -0.68;
        lLRx = -0.22; kLRx = 0.32;
        lRRx = 0.24;  kRRx = 0.28;
      } else if (e.attackAnimTimer > 0 && e.staggerTimer <= 0) {
        const p = 1 - e.attackAnimTimer / e.attackAnimDur;
        if (e.type === 'zombie') {
          // AUTHENTIC 3-STAGE ZOMBIE CLAW-LUNGE BITE ATTACK
          if (p < 0.36) {
            // Stage 1: Eerie hunched wind-up raising both crooked claw arms high!
            const u = p / 0.36;
            const ease = u * u * (3 - 2 * u);
            torY -= 0.04 * ease;
            torRx = 0.22 - 0.38 * ease;
            torRy = -0.16 * ease;
            hdRx = -0.34 * ease;
            hdRz = 0.22 * ease;
            aLRx = -1.25 - 1.18 * ease; aLRz = 0.26 * ease; eLRx = -0.78 * ease;
            aRRx = -1.15 - 1.08 * ease; aRRz = -0.26 * ease; eRRx = -0.72 * ease;
            lLRx = -0.26 * ease; kLRx = 0.36 * ease;
          } else if (p < 0.68) {
            // Stage 2: Frantic lunging double-claw rake & snapping bite!
            const u = (p - 0.36) / 0.32;
            const snap = Math.sin(u * Math.PI * 0.5);
            torY += 0.04 * snap;
            torRx = -0.16 + 0.68 * snap;
            torRy = -0.16 + 0.34 * snap;
            hdRx = -0.34 + 0.64 * snap;
            hdRz = 0.22 - 0.38 * snap;
            aLRx = -2.43 + 1.85 * snap; aLRy = -0.24 * snap; aLRz = 0.26 - 0.36 * snap; eLRx = -0.78 + 0.52 * snap;
            aRRx = -2.23 + 1.68 * snap; aRRy = 0.24 * snap;  aRRz = -0.26 + 0.36 * snap; eRRx = -0.72 + 0.46 * snap;
            lLRx = 0.36 * snap; kLRx = 0.22;
            lRRx = -0.32 * snap; kRRx = 0.34;
          } else {
            // Stage 3: Smooth recovery back to shambling stance
            const u = (p - 0.68) / 0.32;
            const rec = 1 - u * u * (3 - 2 * u);
            torRx = 0.24 + 0.28 * rec;
            hdRx = 0.30 * rec;
            aLRx = -1.25 + 0.66 * rec; eLRx = -0.32;
            aRRx = -1.15 + 0.60 * rec; eRRx = -0.36;
          }
        } else {
          // SKELETON / DEATH KNIGHT: Smooth sword wind-up & downward cleave
          if (p < 0.38) {
            const u = p / 0.38;
            const ease = u * u * (3 - 2 * u);
            torRx = -0.14 * ease; torRy = -0.45 * ease;
            aRRx = -2.25 * ease; aRRz = -0.35 * ease; eRRx = -0.45 * ease;
            aLRx = -0.35 * ease; aLRz = 0.42 * ease;
          } else {
            const u = Math.min(1, (p - 0.38) / 0.35);
            const snap = Math.sin(u * Math.PI * 0.5);
            torRx = -0.14 + 0.38 * snap; torRy = -0.45 + 0.95 * snap;
            aRRx = -2.25 + 2.55 * snap; aRRy = 0.38 * snap; eRRx = -0.25;
            aLRx = 0.32 * snap;
          }
        }
      } else if (e.staggerTimer > 0) {
        // Smooth full-body recoil flinch when struck
        const stM = Math.min(1, e.staggerTimer / 0.18);
        torY -= 0.05 * stM;
        torRx = -0.32 * stM;
        hdRx = -0.36 * stM;
        aLRx = -0.42 * stM; aLRz = 0.72 * stM; eLRx = -0.65 * stM;
        aRRx = -0.38 * stM; aRRz = -0.72 * stM; eRRx = -0.65 * stM;
        kLRx = 0.35 * stM; kRRx = 0.35 * stM;
      } else if (e.type === 'zombie') {
        // ZOMBIE: Hunched swaying creepy idle + Asymmetric dragging-limp shamble walk
        const limp = Math.max(0, sinW);
        const drag = Math.max(0, -sinW);
        torY += (-0.04 + Math.sin(tIdle) * 0.022) * idleMix + (limp * 0.065 - drag * 0.055) * spd;
        torRx = 0.24 + Math.sin(tIdle) * 0.06 * idleMix + (0.10 + bounce * 0.07) * spd;
        torRy = Math.sin(tIdle * 0.7) * 0.09 * idleMix - sinW * 0.18 * spd;
        torRz = Math.sin(tIdle * 0.85) * 0.09 * idleMix + (sinW * 0.19 + 0.06) * spd;

        hdRx = -0.12 + Math.sin(tIdle - 0.6) * 0.09 * idleMix - bounce * 0.08 * spd;
        hdRz = 0.18 + Math.cos(tIdle * 0.8) * 0.12 * idleMix - sinW * 0.16 * spd;

        // Outstretched grasping arms rising & drooping asynchronously
        aLRx = -1.28 + Math.sin(tIdle * 1.15) * 0.16 * idleMix + Math.sin(w + 0.5) * 0.24 * spd;
        aLRz = 0.14 + Math.cos(tIdle * 0.9) * 0.08 * idleMix;
        eLRx = -0.34 - Math.sin(tIdle * 1.3) * 0.14 * idleMix - 0.18 * spd;

        aRRx = -1.10 + Math.cos(tIdle * 0.95) * 0.18 * idleMix - Math.sin(w) * 0.22 * spd;
        aRRz = -0.16 - Math.sin(tIdle * 0.8) * 0.08 * idleMix;
        eRRx = -0.44 - Math.cos(tIdle * 1.1) * 0.16 * idleMix - 0.15 * spd;

        // Asymmetric limp stride: Left leg steps high, Right leg drags stiffly
        lLRx = (sinW * 0.46 - 0.08) * spd;
        kLRx = (Math.pow(0.5 - 0.5 * cosW, 1.5) * 0.62 + 0.12) * spd + 0.10 * idleMix;
        lRRx = (-sinW * 0.26 + 0.14) * spd;
        kRRx = (Math.pow(0.5 + 0.5 * cosW, 1.8) * 0.28 + 0.06) * spd + 0.06 * idleMix;
      } else if (isBoss) {
        // DEATH KNIGHT: Imposing slow heavy breath + menacing juggernaut march & cape sweep
        torY += Math.sin(tIdle) * 0.025 * idleMix + (bounce * 0.055 - 0.03) * spd;
        torRx = 0.06 + Math.sin(tIdle) * 0.03 * idleMix + (0.12 + bounce * 0.04) * spd;
        torRy = Math.sin(tIdle * 0.6) * 0.06 * idleMix - sinW * 0.16 * spd;
        torRz = -sinW * 0.06 * spd;

        hdRx = -0.04 - Math.sin(tIdle - 0.4) * 0.03 * idleMix;
        hdRz = sinW * 0.04 * spd;

        // Broad armored arms: Left fist clenched at side, Right arm hefts heavy greatsword
        aLRx = Math.sin(tIdle) * 0.06 * idleMix - sinW * 0.36 * spd;
        aLRz = 0.22 + Math.sin(tIdle) * 0.04 * idleMix;
        eLRx = -0.32 - Math.max(0, -sinW) * 0.24 * spd;

        aRRx = -0.28 + Math.sin(tIdle - 0.5) * 0.06 * idleMix + sinW * 0.22 * spd;
        aRRz = -0.24;
        eRRx = -0.42 - Math.sin(tIdle) * 0.05 * idleMix;

        lLRx = sinW * 0.44 * spd;
        kLRx = Math.pow(0.5 - 0.5 * cosW, 1.6) * 0.58 * spd + 0.06 * idleMix;
        lRRx = -sinW * 0.44 * spd;
        kRRx = Math.pow(0.5 + 0.5 * cosW, 1.6) * 0.58 * spd + 0.06 * idleMix;

        if (e.limbs.cape) {
          const targetCape = 0.14 + Math.sin(tIdle * 1.4) * 0.06 * idleMix + (0.28 + bounce * 0.14) * spd;
          e.limbs.cape.rotation.x = dampVal(e.limbs.cape.rotation.x, targetCape, dt, 6.5);
        }
        if (e.limbs.jaw) {
          e.limbs.jaw.rotation.x = dampVal(e.limbs.jaw.rotation.x, 0.04 + Math.max(0, Math.sin(tIdle * 2.0)) * 0.08, dt, 12);
        }
      } else {
        // SKELETON WARRIOR: Rattling chattering idle guard + agile bouncy skeletal stalk
        torY += Math.sin(tIdle) * 0.022 * idleMix + (bounce * 0.075 - 0.02) * spd;
        torRx = 0.08 + Math.sin(tIdle) * 0.04 * idleMix + (0.14 + bounce * 0.05) * spd;
        torRy = -0.18 * idleMix - sinW * 0.22 * spd;
        torRz = Math.sin(tIdle * 1.1) * 0.03 * idleMix + sinW * 0.05 * spd;

        hdRx = -0.05 + Math.sin(tIdle * 1.8) * 0.05 * idleMix;
        hdRz = Math.sin(tIdle * 1.4) * 0.06 * idleMix;

        // Left arm balances in guard; Right arm holds rusted blade ready to strike
        aLRx = (-0.28 + Math.sin(tIdle * 1.2) * 0.10) * idleMix - sinW * 0.55 * spd;
        aLRz = 0.20 + 0.06 * idleMix;
        eLRx = -0.68 * idleMix - (0.35 + Math.max(0, -sinW) * 0.42) * spd;

        aRRx = (-0.42 + Math.cos(tIdle * 1.1) * 0.08) * idleMix + (-0.24 + sinW * 0.34) * spd;
        aRRz = -0.18;
        eRRx = -0.62 * idleMix - (0.45 + Math.max(0, sinW) * 0.28) * spd;

        lLRx = sinW * 0.62 * spd - 0.10 * idleMix;
        kLRx = Math.pow(0.5 - 0.5 * cosW, 1.5) * 0.78 * spd + 0.14 * idleMix;
        lRRx = -sinW * 0.62 * spd + 0.10 * idleMix;
        kRRx = Math.pow(0.5 + 0.5 * cosW, 1.5) * 0.78 * spd + 0.10 * idleMix;

        // Rattling jaw chatter in idle / aggro!
        if (e.limbs.jaw) {
          const chatter = Math.max(0, Math.sin(elapsed * 14.0 + e.phase)) * (isAggro ? 0.22 : (Math.sin(tIdle * 0.5) > 0.4 ? 0.16 : 0.02));
          e.limbs.jaw.rotation.x = dampVal(e.limbs.jaw.rotation.x, chatter, dt, 22);
        }
      }

      // Hierarchical smooth damping across every enemy bone (same fluid feel as player!)
      e.limbs.torso.position.y = dampVal(e.limbs.torso.position.y, torY, dt, 13);
      dampRot(e.limbs.torso, torRx, torRy, torRz, dt, 12);
      dampRot(e.limbs.head, hdRx, hdRy, hdRz, dt, 13);
      dampRot(e.limbs.armL, aLRx, aLRy, aLRz, dt, 13);
      dampRot(e.limbs.armR, aRRx, aRRy, aRRz, dt, 13);
      if (e.limbs.elbowL) dampRot(e.limbs.elbowL, eLRx, 0, 0, dt, 13);
      if (e.limbs.elbowR) dampRot(e.limbs.elbowR, eRRx, 0, 0, dt, 13);
      dampRot(e.limbs.legL, lLRx, 0, 0, dt, 14);
      dampRot(e.limbs.legR, lRRx, 0, 0, dt, 14);
      if (e.limbs.kneeL) dampRot(e.limbs.kneeL, kLRx, 0, 0, dt, 14);
      if (e.limbs.kneeR) dampRot(e.limbs.kneeR, kRRx, 0, 0, dt, 14);
    }

    e.group.position.x += e.vx * dt;
    e.group.position.z += e.vz * dt;
    e.vx *= Math.pow(0.035, dt);
    e.vz *= Math.pow(0.035, dt);

    // Solid separation so enemies never clip through the player (except active grabbing zombie)
    const sdx = e.group.position.x - player.pos.x;
    const sdz = e.group.position.z - player.pos.z;
    const minSep = e.radius + 0.46;
    const sd2 = sdx * sdx + sdz * sdz;
    if (!isGrabbingMe && !isCounterTarget && sd2 < minSep * minSep && sd2 > 0.00001) {
      const sd = Math.sqrt(sd2);
      const push = (minSep - sd) / sd;
      e.group.position.x += sdx * push * 0.85;
      e.group.position.z += sdz * push * 0.85;
      player.pos.x -= sdx * push * 0.15;
      player.pos.z -= sdz * push * 0.15;
    }

    resolveObstacles(e.group.position, e.radius);

    // Impact hop, high-frequency hit shake, recoil tilt & squash reaction on enemy visual
    if (e.hitY > 0 || e.hitVy > 0) {
      e.hitVy -= 19.0 * dt;
      e.hitY += e.hitVy * dt;
      if (e.hitY < 0) { e.hitY = 0; e.hitVy = 0; }
    }
    if (e.shakeAmp > 0.001) {
      e.shakePhase += rawDt * 62.0;
      e.shakeAmp = Math.max(0, e.shakeAmp - rawDt * 0.72);
      e.visual.position.x = Math.sin(e.shakePhase) * e.shakeAmp;
      e.visual.position.z = Math.cos(e.shakePhase * 1.23) * e.shakeAmp * 0.8;
    } else {
      e.visual.position.x = 0;
      e.visual.position.z = 0;
    }
    e.visual.position.y = e.hitY;

    if (isCounterTarget && counterSeq.type === 'leg_sweep_stab' && counterSeq.hit1Done) {
      // Topple flat onto its back on the cobblestones!
      e.visual.rotation.x = dampVal(e.visual.rotation.x, -1.44, dt, 15.0);
      e.visual.rotation.z = dampVal(e.visual.rotation.z, 0.08, dt, 12.0);
      e.visual.position.y = dampVal(e.visual.position.y, 0.18, dt, 15.0);
    } else if (e.hitTilt > 0.001) {
      e.hitTilt = dampVal(e.hitTilt, 0, dt, 10.5);
      e.visual.rotation.x = -e.hitTilt;
      e.visual.rotation.z = Math.sin(e.shakePhase) * e.hitTilt * 0.35;
    } else {
      e.visual.rotation.x = dampVal(e.visual.rotation.x, 0, dt, 12.0);
      e.visual.rotation.z = dampVal(e.visual.rotation.z, 0, dt, 12.0);
    }

    if (e.hitSquash > 0.001) {
      e.hitSquash = dampVal(e.hitSquash, 0, dt, 12.0);
      const sy = 1 - e.hitSquash * 0.28;
      const sxz = 1 + e.hitSquash * 0.24;
      e.visual.scale.set(sxz, sy, sxz);
    } else {
      e.visual.scale.set(1, 1, 1);
    }

    if (e.airY > 0 || e.airVy > 0) {
      const isFloating = e.airFloatTimer > 0;
      const airGrav = isFloating ? (e.airVy > 0 ? 11.5 : 5.4) : 18.8;
      if (isFloating) e.airFloatTimer = Math.max(0, e.airFloatTimer - dt);
      e.airVy -= airGrav * dt;
      if (e.airY > 2.05 && e.airVy > 0) e.airVy *= Math.exp(-9.5 * dt);
      if (isFloating && e.airVy < -3.5) e.airVy = -3.5;
      e.airY = Math.min(2.45, e.airY + e.airVy * dt);
      e.staggerTimer = Math.max(e.staggerTimer, 0.20);
      e.visual.rotation.x = dampVal(e.visual.rotation.x, -0.58 - Math.sin(elapsed * 8.5 + e.phase) * 0.16, dt, 10);
      if (e.airY <= 0) {
        e.airY = 0;
        if (e.slamPending) {
          e.slamPending = false;
          e.airVy = 0;
          e.hp = Math.max(0, e.hp - 34);
          e.hitFlash = 1.0;
          e.hitSquash = 1.0;
          e.shakeAmp = 0.34;
          spawnGroundPlungeVfx(e.group.position);
          spawnDustPuff(e.group.position, 0xe4e4e7);
          spawnImpactBurst(e.group.position, 0xff1e56, 16);
          addCameraPunch(0.26);
          triggerImpactFlash(0.65);
          SFX.hit(true);
          combatState.hitstopTimer = 0.068;
          if (e.hp <= 0) {
            spawnGroundDecal(e.group.position, e.type !== 'zombie');
            if (e.type !== 'zombie') spawnBoneShards(new THREE.Vector3(e.group.position.x, 0.5, e.group.position.z), 14);
            severEnemyLimb(e, 'head', (Math.random() - 0.5) * 6, 7.5, (Math.random() - 0.5) * 6);
            e.dead = true;
            e.respawnTimer = 6.0;
            e.group.visible = false;
            e.barEl.style.display = 'none';
            appState.kos++;
            koCountEl.textContent = 'KO ' + appState.kos;
          }
        } else {
          e.airVy = 0;
          spawnDustPuff(e.group.position, 0xd4d4d8);
        }
      }
    }
    e.group.position.y = e.airY;

    // Initiate Smooth Telegraphed Melee Attack OR Rear-Ambush Event (ONLY when attacking from BEHIND the player!)
    if (!grabState.active && !counterSeq.active && e.staggerTimer <= 0 && e.attackAnimTimer <= 0 && e.attackCooldown <= 0 && distP < e.radius + 0.92 && player.pos.y < 0.75) {
      const toEx = distP > 0.001 ? -dxP / distP : 0;
      const toEz = distP > 0.001 ? -dzP / distP : 1;
      const isBehindPlayer = (Math.sin(player.yaw) * toEx + Math.cos(player.yaw) * toEz) < -0.15;
      if (isBehindPlayer && e.type === 'zombie' && grabState.cooldown <= 0 && player.invulnTimer <= 0 && Math.random() < 0.35) {
        startZombieGrab(e);
      } else if (isBehindPlayer && (e.type === 'skeleton' || e.type === 'deathknight') && grabState.cooldown <= 0 && player.invulnTimer <= 0 && Math.random() < 0.45) {
        startSwordClash(e);
      } else {
        e.attackAnimDur = e.type === 'zombie' ? 0.64 : (isBoss ? 0.56 : 0.46);
        e.attackAnimTimer = e.attackAnimDur;
        e.attackDidHit = false;
        e.attackCooldown = isBoss ? 1.65 : (e.type === 'zombie' ? 1.50 : 1.35);
        e.eyeStreakTimer = 0.26;
        e.eyeStreakDir = Math.random() < 0.5 ? 1 : -1;
        // Face player cleanly on wind-up
        e.group.rotation.y = Math.atan2(dxP, dzP);
      }
    }

    // Resolve melee strike cleanly at the animation's lunge impact frame!
    if (e.attackAnimTimer > 0 && !e.attackDidHit && e.staggerTimer <= 0 && !grabState.active) {
      const ap = 1 - e.attackAnimTimer / e.attackAnimDur;
      const hitFrame = e.type === 'zombie' ? 0.44 : 0.42;
      if (ap >= hitFrame) {
        e.attackDidHit = true;
        // Forward lunge momentum on zombie claw-lunge!
        const fX = Math.sin(e.group.rotation.y);
        const fZ = Math.cos(e.group.rotation.y);
        e.vx += fX * (e.type === 'zombie' ? 4.8 : 2.8);
        e.vz += fZ * (e.type === 'zombie' ? 4.8 : 2.8);
        if (distP < e.radius + 1.05 && player.pos.y < 0.75 && player.invulnTimer <= 0) {
          const dmg = isBoss ? 15 : (e.type === 'skeleton' ? 10 : 9);
          const kb = isBoss ? 9.4 : 6.8;
          applyPlayerDamage(e, dmg, kb);
        }
      }
    }

    // Update real-time 3D world-space Goblin-Slayer crimson eye ribbon trails after bone transforms!
    if (e.eyeTrails) {
      const headIntact = !e.dead && distP < 20.0 && (!e.limbs || ((!e.limbs.head || e.limbs.head.visible) && (!e.limbs.torso || e.limbs.torso.visible)));
      if (headIntact) {
        e.group.updateMatrixWorld(true);
        for (let ti = 0; ti < e.eyeTrails.length; ti++) {
          updateEyeRibbon(
            e.eyeTrails[ti].trail,
            e.eyeTrails[ti].anchor,
            rawDt,
            elapsed,
            e.phase + ti * 1.7,
            eyeBoost,
            true
          );
        }
      } else {
        for (let ti = 0; ti < e.eyeTrails.length; ti++) {
          e.eyeTrails[ti].trail.mesh.visible = false;
          e.eyeTrails[ti].trail.inited = false;
        }
      }
    }

    // Monster overhead HP bars hidden for clean cinematic immersion
    if (e.barEl.style.display !== 'none') e.barEl.style.display = 'none';
  }
}
