import { hudState } from '../core/state.js';

// =========================================================================
// UI / HUD DOM REFERENCES & FEEDBACK HELPERS
// =========================================================================
export const toastEl = document.getElementById('toast');
export const hurtVignetteEl = document.getElementById('hurt-vignette');
export const impactFlashEl = document.getElementById('impact-flash');
export const grabHudEl = document.getElementById('grab-hud');
export const grabFillEl = document.getElementById('grab-fill');
export const grabTimeFillEl = document.getElementById('grab-time-fill');
export const worldUiLayer = document.getElementById('world-ui-layer');
export const hpFillEl = document.getElementById('hp-fill');
export const crystalCountEl = document.getElementById('crystal-count');
export const koCountEl = document.getElementById('ko-count');
export const modelBadgeEl = document.getElementById('model-badge');
export const cdDashEl = document.getElementById('cd-dash');
export const cdCastEl = document.getElementById('cd-cast');
export const kataReadoutEl = document.getElementById('kata-readout');
export const combatHudEl = document.getElementById('combat-hud');
export const touchControlsEl = document.getElementById('touch-controls');

if (touchControlsEl) {
  touchControlsEl.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch') hudState.isDesktopInput = false;
    hudState.touchWakeTimer = 2.6;
  }, { passive: true });
  touchControlsEl.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch' && ev.buttons > 0) {
      hudState.isDesktopInput = false;
      hudState.touchWakeTimer = 2.6;
    }
  }, { passive: true });
}

export function triggerImpactFlash(intensity) {
  hudState.impactFlashTimer = Math.max(hudState.impactFlashTimer, intensity || 0.92);
  if (impactFlashEl) {
    impactFlashEl.style.opacity = Math.min(0.95, hudState.impactFlashTimer).toFixed(2);
  }
}

let toastTimer = null;
export function showToast(msg, ms) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.style.opacity = '1';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms || 2400);
}
