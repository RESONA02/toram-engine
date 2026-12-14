import { hudState, charRefs } from '../core/state.js';
import {
  hurtVignetteEl, impactFlashEl, cdDashEl, cdCastEl, kataReadoutEl,
  combatHudEl, touchControlsEl
} from '../ui/hud.js';
import { charRoot } from '../engine/toram-core.js';
import { menuState } from '../world/menu-scene.js';
import { enemies } from '../entities/enemies.js';
import { player, rushState, grabState, counterSeq } from '../entities/player-state.js';

// =========================================================================
// PLAYER FEEDBACK (HURT FLASH, VIGNETTE, SHAKE) & DYNAMIC COMBAT HUD
// =========================================================================
const flashRed = new THREE.Color(0xff2a3c);

export function updatePlayerFeedbackAndHud(dt, rawDt) {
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
}
