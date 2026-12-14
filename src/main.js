import { SFX } from './core/audio.js';
import { combatState } from './core/state.js';
import { scene, camera, renderer, clock } from './core/scene.js';
import { initGameplayRecorder } from './core/recorder.js';
import { inkShaderMat } from './engine/toram-core.js';
import { updateGraveyardAtmosphere } from './world/graveyard.js';
import { initGameMenuUI } from './ui/menu-ui.js';
import { initVesselImporter } from './entities/vessel-importer.js';
import { player } from './entities/player-state.js';
import { updateCharacterAnimation } from './entities/animation.js';
import { updateActiveVfxAndTexts } from './vfx/vfx.js';
import { updateLockReticle } from './vfx/combat-props.js';
import { updatePlayerFeedbackAndHud } from './systems/hud-feedback.js';
import { updateMenuAndAwakening } from './systems/menu-loop.js';
import { updateGrabAndCounterSequence } from './systems/combat-sequence.js';
import { updatePlayerMovementAndCrystals } from './systems/player-movement.js';
import { updateCinematicCamera } from './systems/camera-controller.js';
import { updateEnemies } from './systems/enemy-ai.js';
import './input/controls.js';

// =========================================================================
// BOOTSTRAP UI CONTROLLERS, IMPORTER & 60 FPS RECORDER
// =========================================================================
initGameMenuUI();
initVesselImporter();
initGameplayRecorder();

// =========================================================================
// MAIN FRAME ORCHESTRATOR
// =========================================================================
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
    const remFrac = combatState.slowMoTimer / combatState.slowMoDur;
    const easeOut = remFrac > 0.35 ? 0 : (1 - remFrac / 0.35);
    const curScale = combatState.slowMoScale + (1.0 - combatState.slowMoScale) * (easeOut * easeOut);
    dt = player.smoothDt * curScale;
  }
  const elapsed = clock.elapsedTime;

  updatePlayerFeedbackAndHud(dt, rawDt);
  updateMenuAndAwakening(rawDt);
  updateGrabAndCounterSequence(dt, rawDt, elapsed);
  updatePlayerMovementAndCrystals(dt, rawDt, elapsed);
  updateCharacterAnimation(dt, elapsed);
  updateCinematicCamera(dt, rawDt);
  updateEnemies(dt, rawDt, elapsed);
  updateGraveyardAtmosphere(dt, elapsed);
  updateLockReticle(elapsed);
  updateActiveVfxAndTexts(dt);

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

window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 120));

animate();
