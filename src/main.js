import { SFX } from './core/audio.js';
import {
  hurtVignetteEl, impactFlashEl, triggerImpactFlash, grabFillEl, grabTimeFillEl,
  hpFillEl, crystalCountEl, koCountEl, cdDashEl, cdCastEl, kataReadoutEl,
  combatHudEl, touchControlsEl, LIGHT_PRESETS, appState, hudState, charRefs, combatState
} from './core/state.js';
import { scene, camera, renderer, dirLight, clock } from './core/scene.js';
import { initGameplayRecorder } from './core/recorder.js';
import { state, playerContainer, charRoot, worldAnimeMats, inkShaderMat } from './engine/toram-core.js';
import { ARENA_RADIUS, obstacles, skyCloudGroup, soulFlames, groundMistLayers, ashCount, ashMeta, ashPtsGeo, resolveObstacles } from './world/graveyard.js';
import { menuState, menuWallGroup, impaleSwordGroup, rainLines, updateRainstorm } from './world/menu-scene.js';
import { activeVfx, spawnDustPuff, spawnRunDust, floatingTexts, spawnFloatingText } from './vfx/vfx.js';
import { crystals, enemies, updateEyeRibbon } from './entities/enemies.js';
import {
  player, triggerSlowMo, camState, addCameraPunch, spawnImpactBurst, severEnemyLimb,
  spawnBladeClashSparks, spawnBoneShards, spawnGroundDecal, bisectEnemyTorso,
  lockReticleGrp, lockRing, lockDiamond, rushState, chainHookVfx, getLeftHandWorldPos,
  updateChainHookVfx, grabState, applyPlayerDamage, startSwordClash, startZombieGrab,
  endGrabUI, counterSeq, spawnCounterSlashAt, spawnGroundPlungeVfx, failGrabBite,
  executeSwordSlash, executeLauncherSlash, executeAirComboSlash
} from './entities/player.js';
import { dampRot, dampVal, updateCharacterAnimation } from './entities/animation.js';
import { joyState, atkHold, activeCamPointers, keys } from './input/controls.js';

initGameplayRecorder();

// 12. MAIN GAME LOOP
// =========================================================================
const projVec = new THREE.Vector3();
const flashRed = new THREE.Color(0xff2a3c);

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  if (isPortraitBlocked()) return;
  player.smoothDt = player.smoothDt * 0.72 + rawDt * 0.28;
  let dt = player.smoothDt;
  if (combatState.hitstopTimer > 0) {
    combatState.hitstopTimer = Math.max(0, combatState.hitstopTimer - rawDt);
    dt = rawDt * 0.06;
  } else if (combatState.slowMoTimer > 0) {
    combatState.slowMoTimer = Math.max(0, combatState.slowMoTimer - rawDt);
    // Smooth slow-mo plateau then silk ease back to 1.0x speed
    const remFrac = combatState.slowMoTimer / combatState.slowMoDur;
    const easeOut = remFrac > 0.35 ? 0 : (1 - remFrac / 0.35);
    const curScale = combatState.slowMoScale + (1.0 - combatState.slowMoScale) * (easeOut * easeOut);
    dt = player.smoothDt * curScale;
  }
  const elapsed = clock.elapsedTime;

  if (player.hurtTimer > 0) player.hurtTimer = Math.max(0, player.hurtTimer - dt);
  if (player.hurtFlash > 0) {
    player.hurtFlash = Math.max(0, player.hurtFlash - rawDt * 3.2);
    for (let mi = 0; mi < charRefs.playerHitMats.length; mi++) {
      const m = charRefs.playerHitMats[mi];
      const baseC = m.userData.baseHitColor;
      if (!baseC) continue;
      if (m.isShaderMaterial && m.uniforms && m.uniforms.uColor) {
        m.uniforms.uColor.value.copy(baseC).lerp(flashRed, player.hurtFlash * 0.78);
      } else if (m.color) {
        m.color.copy(baseC).lerp(flashRed, player.hurtFlash * 0.78);
      }
    }
    if (hurtVignetteEl) hurtVignetteEl.style.opacity = (player.hurtFlash * 0.85).toFixed(2);
  } else if (hurtVignetteEl && hurtVignetteEl.style.opacity !== '0') {
    hurtVignetteEl.style.opacity = '0';
  }
  if (hudState.impactFlashTimer > 0) {
    hudState.impactFlashTimer = Math.max(0, hudState.impactFlashTimer - rawDt * 8.5);
    if (impactFlashEl) impactFlashEl.style.opacity = hudState.impactFlashTimer.toFixed(2);
  } else if (impactFlashEl && impactFlashEl.style.opacity !== '0') {
    impactFlashEl.style.opacity = '0';
  }
  if (player.hurtShake > 0.001) {
    player.hurtShakePhase += rawDt * 64.0;
    player.hurtShake = Math.max(0, player.hurtShake - rawDt * 0.58);
    charRoot.position.x = Math.sin(player.hurtShakePhase) * player.hurtShake;
    charRoot.position.z = Math.cos(player.hurtShakePhase * 1.17) * player.hurtShake * 0.75;
  } else if (charRoot.position.x !== 0 || charRoot.position.z !== 0) {
    charRoot.position.x = 0;
    charRoot.position.z = 0;
  }

  if (player.attackTimer > 0) player.attackTimer = Math.max(0, player.attackTimer - dt);
  if (player.comboWindow > 0) {
    player.comboWindow = Math.max(0, player.comboWindow - dt);
    if (player.comboWindow === 0 && kataReadoutEl) kataReadoutEl.style.opacity = '0';
  }

  // Dynamic Combat-Only UI Visibility (auto-hides cleanly when out of combat)
  let inCombatNow = (
    player.combatMoodTimer > 0.05 ||
    player.attackTimer > 0 ||
    player.castTimer > 0 ||
    grabState.active ||
    counterSeq.active ||
    rushState.active
  );
  if (!inCombatNow) {
    for (let ei = 0; ei < enemies.length; ei++) {
      const en = enemies[ei];
      if (en.dead) continue;
      const ed = Math.hypot(en.group.position.x - player.pos.x, en.group.position.z - player.pos.z);
      if (ed < 4.8 || en.attackAnimTimer > 0 || en.airY > 0.08) {
        inCombatNow = true;
        break;
      }
    }
  }
  if (inCombatNow) {
    hudState.hudCombatTimer = 2.6;
  } else if (hudState.hudCombatTimer > 0) {
    hudState.hudCombatTimer = Math.max(0, hudState.hudCombatTimer - rawDt);
  }
  if (hudState.touchWakeTimer > 0) {
    hudState.touchWakeTimer = Math.max(0, hudState.touchWakeTimer - rawDt);
  }
  if (combatHudEl) {
    const wantHud = (menuState.mode === 'playing' && hudState.hudCombatTimer > 0) ? '1' : '0';
    if (combatHudEl.style.opacity !== wantHud) combatHudEl.style.opacity = wantHud;
  }
  if (touchControlsEl) {
    const wantCtrl = (menuState.mode === 'playing' && !hudState.isDesktopInput && (hudState.hudCombatTimer > 0 || hudState.touchWakeTimer > 0)) ? '1' : '0';
    if (touchControlsEl.style.opacity !== wantCtrl) touchControlsEl.style.opacity = wantCtrl;
    touchControlsEl.style.pointerEvents = hudState.isDesktopInput ? 'none' : '';
  }
  if (player.dashTimer > 0) player.dashTimer = Math.max(0, player.dashTimer - dt);
  if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  if (player.castTimer > 0) player.castTimer = Math.max(0, player.castTimer - dt);
  if (player.castCooldown > 0) player.castCooldown = Math.max(0, player.castCooldown - dt);
  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);

  if (player.dashCooldown > 0) {
    cdDashEl.style.display = 'flex';
    cdDashEl.textContent = player.dashCooldown.toFixed(1);
  } else {
    cdDashEl.style.display = 'none';
  }
  if (player.castCooldown > 0) {
    cdCastEl.style.display = 'flex';
    cdCastEl.textContent = player.castCooldown.toFixed(1);
  } else {
    cdCastEl.style.display = 'none';
  }

  let inX = joyState.dx;
  let inY = joyState.dy;
  if (keys['KeyA'] || keys['ArrowLeft']) inX -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) inX += 1;
  if (keys['KeyW'] || keys['ArrowUp']) inY -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) inY += 1;

  const inLen = Math.hypot(inX, inY);
  if (inLen > 1) { inX /= inLen; inY /= inLen; }

  // Update Menu Blood Canvas & Raging 3D Rainstorm + Lightning
  if (window._updateMenuBloodCanvas) window._updateMenuBloodCanvas(rawDt);
  updateRainstorm(rawDt, player.pos.x, player.pos.z);

  if (menuState.mode === 'menu' || menuState.mode === 'awakening') {
    menuState.nextLightning -= rawDt;
    if (menuState.nextLightning <= 0) {
      menuState.lightning = 1.0;
      menuState.nextLightning = 2.6 + Math.random() * 4.2;
    }
    if (menuState.lightning > 0) {
      menuState.lightning = Math.max(0, menuState.lightning - rawDt * 4.2);
      dirLight.intensity = 1.0 + menuState.lightning * 2.4;
      scene.background.setHex(menuState.lightning > 0.35 ? 0x344068 : LIGHT_PRESETS[state.lightMode].sky);
    } else {
      dirLight.intensity = 1.0;
    }
  }

  if (menuState.mode === 'awakening') {
    menuState.awakeTimer += rawDt;
    const ap = menuState.awakeTimer / menuState.awakeDur;
    if (ap >= 0.45 && ap - rawDt / menuState.awakeDur < 0.45) {
      spawnImpactBurst(new THREE.Vector3(player.pos.x, 1.15, player.pos.z), 0xff1e38, 16);
      addCameraPunch(0.24);
      triggerImpactFlash(0.65);
      SFX.hit(true);
    }
    if (ap > 0.55) {
      const pullT = Math.min(1, (ap - 0.55) / 0.35);
      player.pos.z = 2.15 + pullT * 0.75;
    }
    if (menuState.awakeTimer >= menuState.awakeDur) {
      menuState.mode = 'playing';
      menuWallGroup.visible = false;
      impaleSwordGroup.visible = false;
      rainLines.visible = false;
      dirLight.intensity = 1.0;
      scene.background.setHex(LIGHT_PRESETS[state.lightMode].sky);
      player.combatMoodTimer = 3.0;
      hudState.hudCombatTimer = 2.6;
      spawnDustPuff(player.pos, 0xff1e38);
      camState.targetYaw = Math.PI;
    }
  }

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

  if (grabState.cooldown > 0) grabState.cooldown = Math.max(0, grabState.cooldown - rawDt);
  if (menuState.mode !== 'playing') {
    targetVx = 0; targetVz = 0;
  } else if (grabState.active) {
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
  if (grabState.active || counterSeq.active) {
    targetVx = 0;
    targetVz = 0;
    player.velX = 0;
    player.velZ = 0;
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

  // Static shadow frustum eliminates shadow texel shimmering completely!

  updateCharacterAnimation(dt, elapsed);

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
  let targetFov = 33.0;
  const camDt = combatState.slowMoTimer > 0 ? rawDt : dt;
  let overridePitch = null;
  if (menuState.mode === 'menu' || menuState.mode === 'awakening') {
    const ap = menuState.mode === 'awakening' ? Math.min(1, menuState.awakeTimer / menuState.awakeDur) : 0;
    camState.targetYaw = -0.78 + ap * 0.18;
    overridePitch = 0.08;
    targetDynDist = -0.55 - ap * 0.55;
    targetFov = 32.0 - ap * 5.0;
  } else if (counterSeq.active) {
    const cp = 1 - Math.max(0, counterSeq.timer) / counterSeq.dur;
    // Wide, comprehensive Semi-Side-View (3/4 lateral profile) with dynamic FOV zoom on sever hits & Zanshin ease-out!
    const impactZoom = combatState.slowMoTimer > 0.05 ? 1.0 : 0.0;
    targetDynDist = 0.35 - impactZoom * 0.24;
    targetFov = cp > 0.82 ? 32.5 : (31.5 - impactZoom * 2.8);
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
    targetFov = isClash ? 31.5 : 30.0;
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
    targetFov = 39.5;
  } else if (!player.grounded && (player.pos.y > 0.45 || (rushState.active && rushState.isAir))) {
    // Heroic Aerial Combo Camera: pull slightly wider & lower pitch so sky-juggle stays dead-center!
    targetDynDist = 0.85;
    targetFov = 39.0;
    overridePitch = 0.13;
  } else if (player.dashTimer > 0 || rushState.active) {
    targetDynDist = 0.65;
    targetFov = 40.0;
  } else if (player.attackTimer > 0 && player.comboStep === 5) {
    // Dramatic focus zoom on Makko-giri overhead finisher!
    targetDynDist = -0.18;
    targetFov = 31.5;
  } else if (hasLock) {
    targetDynDist = 0.15 + speedNorm * 0.30;
    targetFov = 33.5 + speedNorm * 2.6;
  } else {
    targetDynDist = speedNorm * 0.42;
    targetFov = 33.0 + speedNorm * 3.2;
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

  // 4) Subtle Banking Roll on Turns + Decaying Combat Hit-Punch Shake
  const targetRoll = -player.turnRate * 0.022 * speedNorm;
  camState.roll = dampVal(camState.roll, targetRoll, dt, 7.0);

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
  if (Math.abs(camState.roll) > 0.0005) {
    camera.rotateZ(camState.roll);
  }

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

  // Animate Gothic Soul Brazier Flames, Lantern Halos, Ground Mist & Drifting Ash Motes
  for (let i = 0; i < soulFlames.length; i++) {
    const f = soulFlames[i];
    const flick = 1 + Math.sin(elapsed * 8.5 + f.phase) * 0.12;
    if (!f.isLantern) {
      f.mesh.rotation.y = elapsed * 2.4 + f.phase;
      f.mesh.scale.set(0.76 * flick, 1.55 * (1 + Math.cos(elapsed * 11.0 + f.phase) * 0.16), 0.76 * flick);
      f.mesh.position.y = f.baseY + Math.sin(elapsed * 6.5 + f.phase) * 0.04;
    }
    if (f.halo) {
      const hs = (f.isLantern ? 1.85 : 2.4) * (0.92 + Math.sin(elapsed * 6.0 + f.phase) * 0.12);
      f.halo.scale.set(hs, hs, 1);
      f.halo.material.opacity = (f.isLantern ? 0.58 : 0.62) + Math.sin(elapsed * 7.5 + f.phase) * 0.10;
    }
  }
  skyCloudGroup.rotation.y += dt * 0.005;
  for (let i = 0; i < groundMistLayers.length; i++) {
    const gm = groundMistLayers[i];
    gm.mesh.position.x = gm.baseX + Math.sin(elapsed * gm.driftSpd + gm.phase) * 1.45;
    gm.mesh.position.z = gm.baseZ + Math.cos(elapsed * gm.driftSpd * 0.75 + gm.phase) * 1.10;
    gm.mesh.rotation.z += dt * 0.045 * (i % 2 === 0 ? 1 : -1);
    gm.mat.opacity = gm.baseOpacity * (0.78 + 0.22 * Math.sin(elapsed * 0.65 + gm.phase));
  }
  const ashPosAttr = ashPtsGeo.attributes.position;
  for (let i = 0; i < ashCount; i++) {
    const am = ashMeta[i];
    let ay = ashPosAttr.array[i * 3 + 1] + am.spd * dt;
    if (ay > 4.8) ay = 0.25;
    ashPosAttr.array[i * 3] += Math.sin(elapsed * 0.8 + am.phase) * 0.14 * dt;
    ashPosAttr.array[i * 3 + 1] = ay;
  }
  ashPosAttr.needsUpdate = true;

  // Update Lock-On Reticle
  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const lDist = Math.hypot(combatState.lockedEnemy.group.position.x - player.pos.x, combatState.lockedEnemy.group.position.z - player.pos.z);
    if (lDist > 18) {
      combatState.lockedEnemy = null;
      lockReticleGrp.visible = false;
    } else {
      lockReticleGrp.visible = true;
      lockReticleGrp.position.set(combatState.lockedEnemy.group.position.x, 0, combatState.lockedEnemy.group.position.z);
      const rScale = combatState.lockedEnemy.type === 'deathknight' ? 1.25 : 0.92;
      lockRing.scale.setScalar(rScale * (1 + Math.sin(elapsed * 5.0) * 0.06));
      lockRing.rotation.z = elapsed * 1.4;
      lockDiamond.position.y = (combatState.lockedEnemy.type === 'deathknight' ? 2.42 : 1.86) + Math.sin(elapsed * 4.5) * 0.08;
      lockDiamond.rotation.y = elapsed * 2.6;
    }
  } else {
    combatState.lockedEnemy = null;
    lockReticleGrp.visible = false;
  }

  // Helper: recursively dispose GPU geometries & unique materials (fixes THREE.Group VFX VRAM leaks!)
  const disposeVfxNode = (rootObj, sharedGeo, sharedMat) => {
    scene.remove(rootObj);
    const disposeSingle = (node) => {
      if (node.geometry && !sharedGeo && !(node.geometry.userData && node.geometry.userData.shared)) {
        node.geometry.dispose();
      }
      if (node.material && !sharedMat) {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (let m = 0; m < mats.length; m++) {
          const mat = mats[m];
          if (mat && !(mat.userData && mat.userData.shared) && mat !== inkShaderMat && worldAnimeMats.indexOf(mat) === -1) {
            mat.dispose();
          }
        }
      }
    };
    if (rootObj.isGroup || (rootObj.children && rootObj.children.length > 0)) {
      rootObj.traverse(disposeSingle);
    } else {
      disposeSingle(rootObj);
    }
  };

  // Cap active VFX count so multi-enemy AoE combos never spike draw calls or VRAM
  while (activeVfx.length > 110) {
    const oldest = activeVfx.shift();
    disposeVfxNode(oldest.mesh, oldest.sharedGeo, oldest.sharedMat);
  }

  // VFX & Damage Numbers
  for (let i = activeVfx.length - 1; i >= 0; i--) {
    const v = activeVfx[i];
    v.life += dt;
    const t = v.life / v.maxLife;
    if (t >= 1) {
      disposeVfxNode(v.mesh, v.sharedGeo, v.sharedMat);
      activeVfx.splice(i, 1);
    } else {
      v.update(dt, t);
    }
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const f = floatingTexts[i];
    f.life += dt;
    const t = f.life / f.maxLife;
    if (t >= 1) {
      f.el.remove();
      floatingTexts.splice(i, 1);
      continue;
    }
    f.pos.y += dt * 1.1;
    projVec.copy(f.pos).project(camera);
    if (projVec.z < 1) {
      f.el.style.left = ((projVec.x * 0.5 + 0.5) * window.innerWidth) + 'px';
      f.el.style.top = ((-projVec.y * 0.5 + 0.5) * window.innerHeight) + 'px';
      f.el.style.opacity = String(1 - t * t);
    } else {
      f.el.style.opacity = '0';
    }
  }

  renderer.render(scene, camera);
}

const btnLockLandscape = document.getElementById('btn-lock-landscape');
if (btnLockLandscape) {
  btnLockLandscape.addEventListener('click', () => {
    SFX.unlock();
    try {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        Promise.resolve(req.call(el)).then(() => {
          if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        }).catch(() => {});
      } else if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    } catch (_) {}
  });
}

function isPortraitBlocked() {
  return window.innerHeight > window.innerWidth;
}

function handleViewportResize() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  inkShaderMat.uniforms.uAspect.value = aspect;
}
window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 120));

animate();
