import { SFX } from '../core/audio.js';
import { appState, combatState } from '../core/state.js';
import { grabHudEl, grabFillEl, grabTimeFillEl, hpFillEl } from '../ui/hud.js';
import { player, rushState, grabState, counterSeq, addCameraPunch } from '../entities/player-state.js';
import { spawnFloatingText } from '../vfx/vfx.js';
import { spawnImpactBurst, spawnBladeClashSparks } from '../vfx/gore-vfx.js';

// =========================================================================
// PLAYER DAMAGE, SWORD CLASH, ZOMBIE GRAB QTE & COUNTER EXECUTION
// =========================================================================
export function applyPlayerDamage(attacker, dmg, kbForce, customLabel) {
  player.invulnTimer = 0.78;
  player.combatMoodTimer = 2.2;
  player.hurtTimer = 0.28;
  player.hurtFlash = 1.0;
  player.hurtShake = 0.14;
  player.hurtShakePhase = Math.random() * 10;
  player.attackTimer = 0;
  rushState.active = false;
  const dxP = player.pos.x - attacker.group.position.x;
  const dzP = player.pos.z - attacker.group.position.z;
  const distP = Math.hypot(dxP, dzP);
  const pInv = distP > 0.001 ? 1 / distP : 1;
  player.velX = dxP * pInv * kbForce;
  player.velZ = dzP * pInv * kbForce;
  player.squashY = 0.86;
  player.squashVel = -1.5;

  appState.hp = Math.max(10, appState.hp - dmg);
  hpFillEl.style.width = (appState.hp / appState.maxHp * 100) + '%';
  combatState.hitstopTimer = Math.max(combatState.hitstopTimer, 0.065);
  addCameraPunch(attacker.type === 'deathknight' ? 0.20 : 0.15);
  SFX.hurt();
  spawnImpactBurst(player.pos, 0xff4d5a, 7);
  spawnFloatingText(
    new THREE.Vector3(player.pos.x, player.pos.y + 1.58, player.pos.z),
    customLabel || ('-' + dmg),
    '#fb7185',
    18
  );
}

export function startSwordClash(e) {
  if (grabState.active || counterSeq.active || grabState.cooldown > 0 || e.dead) return;
  grabState.active = true;
  grabState.mode = 'sword_clash';
  grabState.enemy = e;
  grabState.progress = 0.42;
  grabState.timer = 3.10;
  grabState.maxTime = 3.10;
  grabState.pushPulse = 0;
  grabState.sparkTimer = 0;
  grabState.originX = player.pos.x;
  grabState.originZ = player.pos.z;
  player.attackTimer = 0;
  player.dashTimer = 0;
  rushState.active = false;
  player.velX = 0;
  player.velZ = 0;
  player.combatMoodTimer = 3.5;
  combatState.lockedEnemy = e;

  const dx = e.group.position.x - player.pos.x;
  const dz = e.group.position.z - player.pos.z;
  const ang = Math.atan2(dx, dz);
  player.yaw = ang;
  e.group.rotation.y = ang + Math.PI;
  e.attackAnimTimer = 0;
  e.eyeStreakTimer = 0.34;
  e.eyeStreakDir = 1;

  if (grabHudEl) {
    grabHudEl.classList.remove('hidden');
    grabFillEl.style.width = '42%';
    grabTimeFillEl.style.width = '100%';
  }
  const midPos = new THREE.Vector3(
    player.pos.x + Math.sin(ang) * 0.48,
    1.02,
    player.pos.z + Math.cos(ang) * 0.48
  );
  spawnBladeClashSparks(midPos, 14, 1.3);
  addCameraPunch(0.14);
  SFX.clash(true);
}

export function startZombieGrab(e) {
  if (grabState.active || counterSeq.active || grabState.cooldown > 0 || e.dead) return;
  grabState.active = true;
  grabState.mode = 'zombie_grab';
  grabState.enemy = e;
  grabState.progress = 0.22;
  grabState.maxTime = 2.85;
  grabState.timer = grabState.maxTime;
  grabState.pushPulse = 0;
  player.attackTimer = 0;
  player.dashTimer = 0;
  rushState.active = false;
  player.velX = 0;
  player.velZ = 0;
  player.combatMoodTimer = 3.0;
  combatState.lockedEnemy = e;

  // Face each other closely for dramatic neck-bite struggle
  const dx = e.group.position.x - player.pos.x;
  const dz = e.group.position.z - player.pos.z;
  const ang = Math.atan2(dx, dz);
  player.yaw = ang;
  e.group.rotation.y = ang + Math.PI;
  e.attackAnimTimer = 0;
  e.eyeStreakTimer = 0.30;
  e.eyeStreakDir = 1;

  if (grabHudEl) {
    grabHudEl.classList.remove('hidden');
    grabFillEl.style.width = '22%';
    grabTimeFillEl.style.width = '100%';
  }
  addCameraPunch(0.14);
  SFX.hurt();
  // Pure slider-only QTE (no guide toast)
}

export function endGrabUI() {
  grabState.active = false;
  grabState.enemy = null;
  grabState.cooldown = 2.2;
  if (grabHudEl) grabHudEl.classList.add('hidden');
}

export function startCounterSequence(e, forceFatal) {
  const isSkeletonLike = e.type === 'skeleton' || e.type === 'deathknight';
  const isBossAliveAfter = e.type === 'deathknight' && !forceFatal && e.hp > e.maxHp * 0.35;
  const variant = isBossAliveAfter
    ? 'boss_parry_break'
    : (isSkeletonLike
      ? 'clash_sever_bisect'
      : (Math.random() < 0.5 ? 'arm_spin_head' : 'leg_sweep_stab'));
  counterSeq.active = true;
  counterSeq.type = variant;
  counterSeq.isFatal = !isBossAliveAfter;
  counterSeq.enemy = e;
  counterSeq.dur = variant === 'boss_parry_break'
    ? 1.04
    : (variant === 'clash_sever_bisect' ? 1.24 : (variant === 'arm_spin_head' ? 1.14 : 1.24));
  counterSeq.timer = counterSeq.dur;
  counterSeq.hit1Done = false;
  counterSeq.hit2Done = false;
  counterSeq.originX = player.pos.x;
  counterSeq.originZ = player.pos.z;
  counterSeq.yaw = player.yaw;

  player.invulnTimer = counterSeq.dur + 0.55;
  player.combatMoodTimer = 3.2;
  player.attackTimer = 0;
  player.velX = 0;
  player.velZ = 0;
  e.staggerTimer = counterSeq.dur + 0.5;
  e.attackCooldown = 2.2;
  e.vx = 0; e.vz = 0;
  if (grabState.active) endGrabUI();
}

export function mashGrabEscape() {
  if (!grabState.active || !grabState.enemy) return;
  const e = grabState.enemy;
  const isClash = grabState.mode === 'sword_clash';
  grabState.progress = Math.min(1.0, grabState.progress + (isClash ? 0.17 : 0.19));
  grabState.pushPulse = 1.0;
  e.shakeAmp = Math.max(e.shakeAmp, isClash ? 0.08 : 0.09);
  e.shakePhase = Math.random() * 10;
  addCameraPunch(isClash ? 0.052 : 0.055);
  if (isClash) {
    const midX = (player.pos.x + e.group.position.x) * 0.5;
    const midZ = (player.pos.z + e.group.position.z) * 0.5;
    spawnBladeClashSparks(new THREE.Vector3(midX, 1.04, midZ), 8, 1.15);
    SFX.clash(false);
  } else {
    SFX.step();
  }
  if (grabFillEl) grabFillEl.style.width = Math.round(grabState.progress * 100) + '%';

  if (grabState.progress >= 1.0) {
    startCounterSequence(e);
  }
}

export function failGrabBite() {
  if (!grabState.active || !grabState.enemy) return;
  const e = grabState.enemy;
  const isClash = grabState.mode === 'sword_clash';
  e.attackCooldown = 2.2;
  e.eyeStreakTimer = 0.28;
  if (isClash) SFX.clash(true);
  applyPlayerDamage(e, isClash ? 15 : 18, isClash ? 10.2 : 8.8);
  player.invulnTimer = 1.15;
  endGrabUI();
}

if (grabHudEl) {
  grabHudEl.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    SFX.unlock();
    mashGrabEscape();
  });
}
