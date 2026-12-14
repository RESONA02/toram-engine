import { SFX } from '../core/audio.js';
import { appState, combatState } from '../core/state.js';
import { koCountEl, kataReadoutEl, showToast } from '../ui/hud.js';
import { resolveObstacles } from '../world/graveyard.js';
import { swordTrail, spawnStylizedSlashMesh, spawnSlashArc, spawnMagicBurst, spawnDustPuff, spawnRunDust, spawnFloatingText } from '../vfx/vfx.js';
import { spawnImpactBurst, spawnBoneShards, spawnGroundDecal, severEnemyLimb } from '../vfx/gore-vfx.js';
import { getLeftHandWorldPos, updateChainHookVfx } from '../vfx/combat-props.js';
import { enemies } from '../entities/enemies.js';
import { triggerQuickBlink } from '../entities/animation.js';
import { player, rushState, grabState, counterSeq, triggerSlowMo, addCameraPunch } from '../entities/player-state.js';
import { startCounterSequence, mashGrabEscape } from './clash-counter.js';

// =========================================================================
// KENJUTSU COMBO KATA, LAUNCHER, AIR COMBO, CHAIN HOOK & ACTIVE SKILLS
// =========================================================================
export function dealAreaDamage(origin, range, forwardDir, minDot, dmgMin, dmgMax, knockForce) {
  let hitCount = 0;
  const isHeavy = knockForce >= 6.0 || player.comboStep === 5 || player.castTimer > 0;
  enemies.forEach((e) => {
    if (e.dead) return;
    const dx = e.group.position.x - origin.x;
    const dz = e.group.position.z - origin.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + e.radius) return;
    if (forwardDir && dist > 0.25) {
      const dot = (dx / dist) * forwardDir.x + (dz / dist) * forwardDir.z;
      if (dot < minDot) return;
    }
    const dmg = Math.round(dmgMin + Math.random() * (dmgMax - dmgMin));
    e.hp = Math.max(0, e.hp - dmg);
    e.hitFlash = 1.0;
    e.staggerTimer = isHeavy ? 0.44 : 0.28;
    const isBoss = e.type === 'deathknight';
    e.shakeAmp = (isHeavy ? 0.22 : 0.14) * (isBoss ? 0.85 : 1.0);
    e.shakePhase = Math.random() * 12;
    e.hitSquash = isHeavy ? 1.0 : 0.72;
    e.hitTilt = (isHeavy ? 0.48 : 0.30) * (isBoss ? 0.72 : 1.0);
    e.hitVy = (isHeavy ? 4.4 : 2.8) * (isBoss ? 0.55 : 1.0);

    const invD = dist > 0.001 ? 1 / dist : 1;
    const kMult = isBoss ? 1.08 : 1.48;
    e.vx += dx * invD * knockForce * kMult;
    e.vz += dz * invD * knockForce * kMult;
    // Face toward the impact briefly so recoil tilt bends backward away from the player
    e.group.rotation.y = Math.atan2(-dx, -dz);
    hitCount++;

    spawnImpactBurst(e.group.position, isHeavy ? 0xff4d5a : 0xfef08a, isHeavy ? 8 : 5);
    if (isHeavy) spawnDustPuff(e.group.position, 0xe4e4e7);

    spawnFloatingText(
      new THREE.Vector3(e.group.position.x, e.group.position.y + 1.25, e.group.position.z),
      '-' + dmg,
      dmg >= dmgMax - 4 ? '#fbbf24' : '#ffffff',
      dmg >= dmgMax - 4 ? 21 : 17
    );

    const lowHpExecute = !counterSeq.active && !grabState.active && (
      e.hp <= 0 || (isHeavy && e.hp <= e.maxHp * 0.26)
    );
    if (lowHpExecute && (isBoss || isHeavy || Math.random() < 0.58)) {
      // Seamless Combat Finish Kill! Lock player onto target and launch full Slow-Mo Semi-Side-View Execution!
      e.hp = Math.max(1, e.hp);
      player.yaw = Math.atan2(dx, dz);
      startCounterSequence(e, true);
    } else if (e.hp <= 0) {
      const dirX = dx * invD, dirZ = dz * invD;
      if (isHeavy) {
        severEnemyLimb(e, 'head', dirX * 6.5, 7.2, dirZ * 6.5);
        severEnemyLimb(e, Math.random() < 0.5 ? 'armL' : 'armR', -dirZ * 5.2 + dirX * 3.0, 5.4, dirX * 5.2 + dirZ * 3.0);
      }
      spawnGroundDecal(e.group.position, e.type !== 'zombie');
      if (e.type !== 'zombie') spawnBoneShards(new THREE.Vector3(e.group.position.x, 0.9, e.group.position.z), 10);
      e.dead = true;
      e.respawnTimer = 6.0;
      e.group.visible = false;
      e.barEl.style.display = 'none';
      appState.kos++;
      koCountEl.textContent = 'KO ' + appState.kos;
      spawnDustPuff(e.group.position, 0xfde047);
      spawnDustPuff(e.group.position, 0xff2a44);
    }
  });
  if (hitCount > 0) {
    SFX.hit(isHeavy);
    combatState.hitstopTimer = Math.max(combatState.hitstopTimer, isHeavy ? 0.072 : 0.042);
    addCameraPunch(isHeavy ? 0.19 : 0.095);
  }
}

export function findNearestEnemy(maxRange) {
  let best = null;
  let bestDist = maxRange || 14.5;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead) continue;
    const d = Math.hypot(e.group.position.x - player.pos.x, e.group.position.z - player.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

// Authentic 6-Form Classical Kenjutsu Kata Sequence (Happo-giri + 5 Kamae Transitions)
export const KENJUTSU_KATA = [
  { label: '1/6 KESA-GIRI',  dur: 0.44, lunge: 0.38, range: 2.60, minDot: -0.25, dmg: 18, knock: 4.4 },
  { label: '2/6 GYAKU-KESA', dur: 0.44, lunge: 0.34, range: 2.60, minDot: -0.25, dmg: 20, knock: 4.6 },
  { label: '3/6 YOKO-GIRI',  dur: 0.50, lunge: 0.42, range: 2.85, minDot: -0.95, dmg: 24, knock: 6.0 },
  { label: '4/6 TSUKI',      dur: 0.40, lunge: 0.68, range: 3.05, minDot:  0.30, dmg: 26, knock: 6.4 },
  { label: '5/6 KIRI-AGE',   dur: 0.44, lunge: 0.36, range: 2.60, minDot: -0.10, dmg: 24, knock: 5.2 },
  { label: '6/6 MAKKO-GIRI', dur: 0.56, lunge: 0.52, range: 2.90, minDot: -0.20, dmg: 38, knock: 9.2 }
];

export function executeSwordSlash() {
  player.isAirAttack = false;
  player.comboStep = player.comboWindow > 0 ? (player.comboStep + 1) % KENJUTSU_KATA.length : 0;
  const move = KENJUTSU_KATA[player.comboStep];
  player.attackDuration = move.dur;
  player.attackTimer = move.dur;
  player.comboWindow = 1.15;
  player.combatMoodTimer = 2.4;
  player.squashY = player.comboStep === 5 ? 1.05 : 0.94;
  player.squashVel = player.comboStep === 5 ? 0.5 : -0.45;

  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  }

  const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  player.pos.x += fwd.x * move.lunge;
  player.pos.z += fwd.z * move.lunge;
  resolveObstacles(player.pos, 0.36);

  if (kataReadoutEl) {
    kataReadoutEl.textContent = move.label;
    kataReadoutEl.style.opacity = '1';
  }

  SFX.slash(player.comboStep % 3);
  spawnSlashArc(player.pos, player.yaw, player.comboStep);
  if (player.comboStep === 3 || player.comboStep === 5) {
    spawnRunDust(player.pos, player.yaw, player.comboStep === 5 ? 4 : 2);
  }
  dealAreaDamage(player.pos, move.range, fwd, move.minDot, move.dmg, move.dmg + 8, move.knock);
}

export function executeLauncherSlash() {
  SFX.unlock();
  if (grabState.active || counterSeq.active || rushState.active) return;
  if (!combatState.lockedEnemy || combatState.lockedEnemy.dead) {
    const near = findNearestEnemy(5.5);
    if (near) combatState.lockedEnemy = near;
  }
  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  }
  // Rising Dragon Uppercut Launcher (soaring Kiri-age animation + gold-magenta arc!)
  player.isAirAttack = false;
  player.comboStep = 4;
  player.attackDuration = 0.44;
  player.attackTimer = 0.44;
  player.comboWindow = 1.4;
  player.combatMoodTimer = 2.8;
  player.squashY = 1.07;
  player.squashVel = 0.65;
  swordTrail.hasLast = false;

  const fwdX = Math.sin(player.yaw);
  const fwdZ = Math.cos(player.yaw);
  SFX.slash(4);
  spawnRunDust(player.pos, player.yaw, 4);
  spawnStylizedSlashMesh(
    new THREE.Vector3(player.pos.x + fwdX * 0.55, player.pos.y + 1.05, player.pos.z + fwdZ * 0.55),
    player.yaw + Math.PI / 2, 0.08, 0.52, 1.92, 0xfbbf24, 0xff1e56, 0.34, -5.2, true, 12
  );

  let launchedCount = 0;
  enemies.forEach((e) => {
    if (e.dead) return;
    const dx = e.group.position.x - player.pos.x;
    const dz = e.group.position.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 3.25) return;
    const dot = d > 0.001 ? (dx / d) * fwdX + (dz / d) * fwdZ : 1;
    if (dot < -0.15) return;

    // Launch enemy to an ideal mid-air juggle height (~1.6m-2.0m) without bouncing too high!
    e.hp = Math.max(1, e.hp - 22);
    e.airY = Math.max(e.airY, 0.10);
    e.airVy = e.type === 'deathknight' ? 5.6 : 6.2;
    e.airFloatTimer = 0.85;
    e.slamPending = false;
    e.hitFlash = 1.0;
    e.shakeAmp = 0.22;
    e.staggerTimer = 1.85;
    e.vx = fwdX * 2.2;
    e.vz = fwdZ * 2.2;
    combatState.lockedEnemy = e;
    launchedCount++;
    spawnImpactBurst(new THREE.Vector3(e.group.position.x, e.airY + 0.9, e.group.position.z), 0xfbbf24, 12);
    spawnDustPuff(e.group.position, 0xe4e4e7);
  });
  if (launchedCount > 0) {
    SFX.hit(true);
    combatState.hitstopTimer = 0.062;
    addCameraPunch(0.18);
  }
}

export function executeAirComboSlash() {
  const step = player.airComboStep % 4;
  player.airComboStep = (player.airComboStep + 1) % 4;
  const isSlam = step === 3;
  player.isAirAttack = true;
  player.airAnimStep = step;
  player.comboStep = step === 0 ? 0 : (step === 1 ? 1 : (step === 2 ? 2 : 5));
  player.attackDuration = isSlam ? 0.48 : (step === 2 ? 0.42 : 0.35);
  player.attackTimer = player.attackDuration;
  player.comboWindow = 1.25;
  player.combatMoodTimer = 2.8;
  swordTrail.hasLast = false;

  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  }
  const fwdX = Math.sin(player.yaw);
  const fwdZ = Math.cos(player.yaw);

  // Dedicated Anime Aerial Slash VFX for each of the 4 Air Combo forms
  const airSlashOrigin = new THREE.Vector3(player.pos.x + fwdX * 0.55, player.pos.y + 1.02, player.pos.z + fwdZ * 0.55);
  if (step === 0) {
    // 1/4 Aerial Cross-Reap: slanted diagonal crimson-magenta crescent
    spawnStylizedSlashMesh(airSlashOrigin, player.yaw, -0.58, 0.24, 1.72, 0xff2ea6, 0x9d174d, 0.26, 4.6, false, 8);
  } else if (step === 1) {
    // 2/4 Inverted Sky-Crescent: reverse-diagonal soaring rose-gold crescent
    spawnStylizedSlashMesh(airSlashOrigin, player.yaw, 0.62, -0.20, 1.78, 0xf472b6, 0xfbbf24, 0.28, -4.8, true, 9);
  } else if (step === 2) {
    // 3/4 Aerial Hurricane 360°: wide full-circle glowing halo sweep
    spawnStylizedSlashMesh(new THREE.Vector3(player.pos.x, player.pos.y + 0.96, player.pos.z), player.yaw, 0.16, 0.08, 2.08, 0xff2ea6, 0xfbbf24, 0.32, 6.2, false, 12);
  } else {
    // 4/4 Sky-Splitter Helm-Breaker: towering vertical meteor cleave
    spawnStylizedSlashMesh(airSlashOrigin, player.yaw + Math.PI / 2, 0.04, 0.52, 2.05, 0xfbbf24, 0xff1e56, 0.34, 5.4, false, 12);
  }

  if (isSlam) {
    player.vy = -12.8;
    player.airHangTimer = 0;
    SFX.slash(5);
  } else {
    // Brief realistic momentum check; landing hits slows descent slightly without hovering forever
    player.vy = Math.max(player.vy, -0.35);
    player.airHangTimer = Math.max(player.airHangTimer, 0.22);
    SFX.slash(step % 3);
  }

  let hitAny = false;
  let hitAirborne = false;
  enemies.forEach((e) => {
    if (e.dead) return;
    const dx = e.group.position.x - player.pos.x;
    const dz = e.group.position.z - player.pos.z;
    const dy = Math.abs((e.airY || 0) - player.pos.y);
    const d = Math.hypot(dx, dz);
    if (d > 3.35 || dy > 2.4) return;

    const wasAirborne = (e.airY || 0) > 0.28 || (e.airFloatTimer || 0) > 0;
    const dmg = isSlam ? 42 : (step === 2 ? 28 : 22);
    e.hp = Math.max(isSlam && wasAirborne ? 1 : 0, e.hp - dmg);
    e.hitFlash = 1.0;
    e.shakeAmp = isSlam ? 0.28 : 0.18;
    e.staggerTimer = wasAirborne ? 1.15 : 0.36;
    hitAny = true;

    const hitPos = new THREE.Vector3(e.group.position.x, (e.airY || 0) + 0.95, e.group.position.z);
    spawnImpactBurst(hitPos, isSlam ? 0xff1e56 : 0xff2ea6, isSlam ? 14 : 9);

    if (wasAirborne) {
      hitAirborne = true;
      if (isSlam) {
        // Helm-Breaker Slam: smash airborne monster straight down into the graveyard floor!
        e.airVy = -19.5;
        e.airFloatTimer = 0;
        e.slamPending = true;
        e.vx = fwdX * 3.5;
        e.vz = fwdZ * 3.5;
      } else {
        // Realistic weighted air-juggle ONLY for enemies already launched into the air!
        e.airY = Math.min(2.35, Math.max(e.airY, player.pos.y + 0.02));
        e.airVy = step === 2 ? 0.65 : 0.35;
        e.airFloatTimer = 0.52;
        e.vx = fwdX * 1.05;
        e.vz = fwdZ * 1.05;
        if (e.hp <= 0) {
          severEnemyLimb(e, 'head', fwdX * 6.8, 6.2, fwdZ * 6.8);
          e.dead = true;
          e.respawnTimer = 6.0;
          e.group.visible = false;
          e.barEl.style.display = 'none';
          appState.kos++;
          koCountEl.textContent = 'KO ' + appState.kos;
          spawnDustPuff(hitPos, 0xff2ea6);
        }
      }
    } else {
      // Grounded enemy hit by a normal jump-attack: stays firmly on the ground with recoil knockback!
      e.hitSquash = isSlam ? 0.95 : 0.65;
      e.hitTilt = isSlam ? 0.45 : 0.28;
      e.vx = fwdX * (isSlam ? 5.2 : 3.2);
      e.vz = fwdZ * (isSlam ? 5.2 : 3.2);
      if (e.hp <= 0) {
        spawnGroundDecal(e.group.position, e.type !== 'zombie');
        if (e.type !== 'zombie') spawnBoneShards(new THREE.Vector3(e.group.position.x, 0.7, e.group.position.z), 10);
        severEnemyLimb(e, 'head', fwdX * 5.8, 5.5, fwdZ * 5.8);
        e.dead = true;
        e.respawnTimer = 6.0;
        e.group.visible = false;
        e.barEl.style.display = 'none';
        appState.kos++;
        koCountEl.textContent = 'KO ' + appState.kos;
        spawnDustPuff(hitPos, 0xff2ea6);
      }
    }
  });
  if (hitAny) {
    if (!isSlam && hitAirborne) {
      // Reward connected AIR-COMBO hits on airborne monsters with brief hang check (not when jump-hitting grounded enemies!)
      player.vy = Math.min(0.45, Math.max(player.vy, step === 2 ? 0.35 : 0.10));
      player.airHangTimer = 0.48;
    }
    SFX.hit(isSlam);
    combatState.hitstopTimer = isSlam ? 0.072 : 0.045;
    addCameraPunch(isSlam ? 0.20 : 0.11);
  }
}

export function triggerAttack() {
  SFX.unlock();
  if (grabState.active) { mashGrabEscape(); return; }
  if (player.attackTimer > 0.08 || rushState.active) return;

  // If player is ALREADY airborne, unleash 3-Hit Air Combo directly!
  if (!player.grounded && player.pos.y > 0.38) {
    executeAirComboSlash();
    return;
  }

  // Clear stale lock if enemy died or wandered too far
  if (combatState.lockedEnemy && (combatState.lockedEnemy.dead || Math.hypot(combatState.lockedEnemy.group.position.x - player.pos.x, combatState.lockedEnemy.group.position.z - player.pos.z) > 18)) {
    combatState.lockedEnemy = null;
  }

  // STEP 1: No target locked -> Lock onto nearest enemy within 14.5m!
  if (!combatState.lockedEnemy) {
    const target = findNearestEnemy(14.5);
    if (target) {
      combatState.lockedEnemy = target;
      const dx = target.group.position.x - player.pos.x;
      const dz = target.group.position.z - player.pos.z;
      player.yaw = Math.atan2(dx, dz);
      player.combatMoodTimer = 2.2;
      SFX.lock();
      return;
    }
    // No enemy nearby -> allow normal free sword swing
    executeSwordSlash();
    return;
  }

  // STEP 2: Target already locked -> Rush-Dash straight in & strike!
  const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
  const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
  const dist = Math.hypot(dx, dz);
  const strikeDist = combatState.lockedEnemy.radius + 1.35;

  player.yaw = Math.atan2(dx, dz);
  player.combatMoodTimer = 2.2;

  const isTargetAirborne = (combatState.lockedEnemy.airY || 0) > 0.45;
  if (isTargetAirborne) {
    // AERIAL CHAIN HOOK PURSUIT! Shoots hook diagonally upward to latch onto floating monster & zip up for Air Combo!
    rushState.active = true;
    rushState.isAir = true;
    rushState.phase = 'shoot';
    rushState.phaseDur = Math.max(0.08, Math.min(0.14, dist * 0.014));
    rushState.timer = rushState.phaseDur;
    getLeftHandWorldPos(rushState.startPos);
    rushState.hookPos.copy(rushState.startPos);
    rushState.targetPos.set(combatState.lockedEnemy.group.position.x, combatState.lockedEnemy.airY + 0.95, combatState.lockedEnemy.group.position.z);
    SFX.chainThrow();
    spawnRunDust(player.pos, player.yaw, 2);
  } else if (dist > strikeDist && rushState.cooldown <= 0) {
    rushState.active = true;
    rushState.isAir = false;
    rushState.cooldown = 4.0;
    rushState.phase = 'shoot';
    rushState.phaseDur = Math.max(0.09, Math.min(0.16, dist * 0.015));
    rushState.timer = rushState.phaseDur;
    getLeftHandWorldPos(rushState.startPos);
    rushState.hookPos.copy(rushState.startPos);
    rushState.targetPos.set(combatState.lockedEnemy.group.position.x, 0.96, combatState.lockedEnemy.group.position.z);
    SFX.chainThrow();
    spawnRunDust(player.pos, player.yaw, 2);
  } else if (dist > strikeDist) {
    // Hook on cooldown: short forward anime step-dash closing a bit of distance toward target!
    rushState.active = true;
    rushState.isAir = false;
    rushState.phase = 'step_dash';
    rushState.phaseDur = 0.15;
    rushState.timer = 0.15;
    SFX.dash();
    spawnRunDust(player.pos, player.yaw, 2);
  } else {
    executeSwordSlash();
  }
}

export function triggerJump() {
  SFX.unlock();
  if (grabState.active) { mashGrabEscape(); return; }
  if (!player.grounded) return;
  player.vy = 7.6;
  player.grounded = false;
  player.squashY = 1.045;
  player.squashVel = 0.30;
  triggerQuickBlink();
  SFX.jump();
  spawnDustPuff(player.pos, 0xe4e4e7);
}

export function triggerDash() {
  SFX.unlock();
  if (grabState.active) { mashGrabEscape(); return; }
  if (player.dashCooldown > 0) return;
  player.dashTimer = 0.24;
  player.dashCooldown = 1.4;
  player.invulnTimer = 0.35;
  player.combatMoodTimer = Math.max(player.combatMoodTimer, 1.1);
  player.squashY = 0.86;
  player.squashVel = -1.2;
  SFX.dash();
  spawnDustPuff(player.pos, 0x7dd3fc);
  spawnDustPuff(player.pos, 0xffffff);
}

export function triggerCast() {
  SFX.unlock();
  if (player.castCooldown > 0) return;
  player.castTimer = 0.52;
  player.combatMoodTimer = 2.0;
  player.castCooldown = 4.0;
  player.squashY = 1.15;
  player.squashVel = 1.2;
  triggerQuickBlink();
  SFX.cast();
  spawnMagicBurst(player.pos);
  dealAreaDamage(player.pos, 4.4, null, -1, 34, 48, 8.5);
  addCameraPunch(0.18);
  showToast('Astra Nova!', 900);
}

