import { SFX } from '../core/audio.js';
import { LIGHT_PRESETS, hudState } from '../core/state.js';
import { scene, dirLight } from '../core/scene.js';
import { triggerImpactFlash } from '../ui/hud.js';
import { updateMenuBloodCanvas } from '../ui/menu-ui.js';
import { state } from '../engine/toram-core.js';
import { menuState, menuWallGroup, impaleSwordGroup, rainLines, updateRainstorm } from '../world/menu-scene.js';
import { spawnDustPuff } from '../vfx/vfx.js';
import { spawnImpactBurst } from '../vfx/gore-vfx.js';
import { player, camState, addCameraPunch } from '../entities/player-state.js';

// =========================================================================
// MENU RAINSTORM, LIGHTNING & AWAKENING CUTSCENE LOOP
// =========================================================================
export function updateMenuAndAwakening(rawDt) {
  updateMenuBloodCanvas(rawDt);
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
}
