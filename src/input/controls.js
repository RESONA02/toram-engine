import { SFX } from '../core/audio.js';
import { LIGHT_PRESETS, appState, hudState, charRefs, combatState } from '../core/state.js';
import { hpFillEl, showToast } from '../ui/hud.js';
import { viewportEl, camera } from '../core/scene.js';
import { state } from '../engine/toram-core.js';
import { applyShaderAndOutlineVisibility, buildExactToramCharacter } from '../entities/character-loader.js';
import { syncAllLightUniforms } from '../world/lighting.js';
import { enemies } from '../entities/enemies.js';
import { player, camState, rushState, grabState } from '../entities/player-state.js';
import { lockReticleGrp, updateChainHookVfx } from '../vfx/combat-props.js';
import { mashGrabEscape } from '../combat/clash-counter.js';
import { executeLauncherSlash, triggerAttack, triggerJump, triggerDash, triggerCast } from '../combat/skills.js';

// 10. MULTI-TOUCH MOBILE CONTROLS + DESKTOP INPUT
// =========================================================================
const joyZone = document.getElementById('joystick-zone');
const joyNub = document.getElementById('joy-nub');
export const joyState = { pointerId: null, originX: 0, originY: 0, dx: 0, dy: 0, maxR: 42 };

joyZone.addEventListener('pointerdown', (e) => {
  SFX.unlock();
  if (joyState.pointerId !== null) return;
  joyState.pointerId = e.pointerId;
  joyZone.setPointerCapture(e.pointerId);
  const rect = joyZone.getBoundingClientRect();
  joyState.originX = rect.left + rect.width * 0.5;
  joyState.originY = rect.top + rect.height * 0.5;
  updateJoyFromEvent(e);
});

export function updateJoyFromEvent(e) {
  const rx = e.clientX - joyState.originX;
  const ry = e.clientY - joyState.originY;
  const dist = Math.hypot(rx, ry);
  const clamped = Math.min(dist, joyState.maxR);
  const ang = Math.atan2(ry, rx);
  const nx = Math.cos(ang) * clamped;
  const ny = Math.sin(ang) * clamped;
  joyNub.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
  joyState.dx = nx / joyState.maxR;
  joyState.dy = ny / joyState.maxR;
}

joyZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyState.pointerId) return;
  updateJoyFromEvent(e);
});
export function releaseJoy(e) {
  if (e.pointerId !== joyState.pointerId) return;
  joyState.pointerId = null;
  joyState.dx = 0;
  joyState.dy = 0;
  joyNub.style.transform = 'translate(0px, 0px)';
}
joyZone.addEventListener('pointerup', releaseJoy);
joyZone.addEventListener('pointercancel', releaseJoy);

// Shared Attack Hold Helper (supports Touch Button, PC Left-Click, and Keyboard J!)
export const atkHold = { down: false, elapsed: 0, fired: false };
export function beginAttackInput() {
  SFX.unlock();
  if (grabState.active) {
    mashGrabEscape();
    atkHold.down = false;
    atkHold.fired = true;
    return;
  }
  atkHold.down = true;
  atkHold.elapsed = 0;
  atkHold.fired = false;
}
export function endAttackInput() {
  if (atkHold.down && !atkHold.fired) {
    triggerAttack();
  }
  atkHold.down = false;
}

// Lock-On / Cycle Target Helper for PC (Tab / Q / Middle-Click)
export function cycleTargetLock() {
  SFX.unlock();
  const alive = enemies.filter((e) => !e.dead);
  if (alive.length === 0) { combatState.lockedEnemy = null; return; }
  alive.sort((a, b) => {
    const da = Math.hypot(a.group.position.x - player.pos.x, a.group.position.z - player.pos.z);
    const db = Math.hypot(b.group.position.x - player.pos.x, b.group.position.z - player.pos.z);
    return da - db;
  });
  if (!combatState.lockedEnemy || combatState.lockedEnemy.dead) {
    combatState.lockedEnemy = alive[0];
  } else {
    const idx = alive.indexOf(combatState.lockedEnemy);
    combatState.lockedEnemy = alive[(idx + 1) % alive.length];
  }
  if (combatState.lockedEnemy) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
    player.combatMoodTimer = Math.max(player.combatMoodTimer, 2.0);
    SFX.lock();
  }
}

// Camera Orbit: Touch-Drag + Pinch Zoom + Full PC Mouse (Pointer Lock + Click/Drag + Wheel)
export const activeCamPointers = new Map();
let prevPinchDist = null;
let pcMouseDown = { active: false, button: 0, moved: 0 };

viewportEl.addEventListener('contextmenu', (e) => e.preventDefault());

viewportEl.addEventListener('pointerdown', (e) => {
  SFX.unlock();
  if (e.pointerType === 'touch') {
    hudState.isDesktopInput = false;
    activeCamPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewportEl.setPointerCapture(e.pointerId);
    if (activeCamPointers.size === 2) {
      const pts = Array.from(activeCamPointers.values());
      prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
    return;
  }

  // PC Mouse Input
  hudState.isDesktopInput = true;
  if (document.pointerLockElement === viewportEl) {
    if (e.button === 0) beginAttackInput();
    else if (e.button === 2) triggerDash();
    else if (e.button === 1) { e.preventDefault(); cycleTargetLock(); }
    return;
  }

  // Pointer Lock not yet active: allow seamless drag-orbit OR click-to-attack/lock!
  if (e.button === 1) { e.preventDefault(); cycleTargetLock(); return; }
  if (e.button === 2) { triggerDash(); return; }
  if (e.button === 0) {
    pcMouseDown.active = true;
    pcMouseDown.button = 0;
    pcMouseDown.moved = 0;
    activeCamPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewportEl.setPointerCapture(e.pointerId);
    beginAttackInput();
  }
});

viewportEl.addEventListener('pointermove', (e) => {
  // Pointer-Locked Free Mouse Look on PC
  if (document.pointerLockElement === viewportEl) {
    camState.targetYaw -= (e.movementX || 0) * 0.0026;
    camState.manualDragTimer = 2.2;
    camState.targetPitch = Math.max(0.06, Math.min(1.12, camState.targetPitch + (e.movementY || 0) * 0.0022));
    return;
  }

  if (!activeCamPointers.has(e.pointerId)) return;
  const prev = activeCamPointers.get(e.pointerId);
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  activeCamPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (e.pointerType !== 'touch' && pcMouseDown.active) {
    pcMouseDown.moved += Math.hypot(dx, dy);
    if (pcMouseDown.moved > 6 && atkHold.down) {
      atkHold.down = false; // User is dragging camera, cancel pending click attack
    }
  }

  if (activeCamPointers.size === 1) {
    camState.targetYaw -= dx * 0.0068;
    camState.manualDragTimer = 2.2;
    camState.targetPitch = Math.max(0.06, Math.min(1.12, camState.targetPitch + dy * 0.0055));
  } else if (activeCamPointers.size === 2) {
    const pts = Array.from(activeCamPointers.values());
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (prevPinchDist !== null) {
      camState.targetDist = Math.max(2.2, Math.min(9.5, camState.targetDist - (d - prevPinchDist) * 0.015));
    }
    prevPinchDist = d;
  }
});

export function releaseCamPointer(e) {
  if (e.pointerType !== 'touch' && pcMouseDown.active && e.button === 0) {
    const wasClick = pcMouseDown.moved <= 6;
    pcMouseDown.active = false;
    if (document.pointerLockElement !== viewportEl) {
      if (wasClick) {
        endAttackInput();
        // Engage smooth Pointer Lock camera on desktop click if allowed by browser
        if (viewportEl.requestPointerLock) {
          try {
            const p = viewportEl.requestPointerLock();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch (_) {}
        }
      } else {
        atkHold.down = false;
      }
    } else {
      endAttackInput();
    }
  }
  activeCamPointers.delete(e.pointerId);
  if (activeCamPointers.size < 2) prevPinchDist = null;
}
viewportEl.addEventListener('pointerup', releaseCamPointer);
viewportEl.addEventListener('pointercancel', releaseCamPointer);

viewportEl.addEventListener('wheel', (e) => {
  camState.targetDist = Math.max(2.2, Math.min(9.5, camState.targetDist + e.deltaY * 0.004));
}, { passive: true });

export function bindActionBtn(id, fn) {
  const btn = document.getElementById(id);
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.classList.add('pressed');
    fn();
  });
  const unpress = () => btn.classList.remove('pressed');
  btn.addEventListener('pointerup', unpress);
  btn.addEventListener('pointercancel', unpress);
  btn.addEventListener('pointerleave', unpress);
}
(() => {
  const atkBtn = document.getElementById('btn-attack');
  if (!atkBtn) return;
  atkBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    atkBtn.classList.add('pressed');
    beginAttackInput();
  });
  const releaseAtk = () => {
    atkBtn.classList.remove('pressed');
    endAttackInput();
  };
  atkBtn.addEventListener('pointerup', releaseAtk);
  atkBtn.addEventListener('pointercancel', () => { atkBtn.classList.remove('pressed'); atkHold.down = false; });
  atkBtn.addEventListener('pointerleave', () => { atkBtn.classList.remove('pressed'); });
})();
bindActionBtn('btn-jump', triggerJump);
bindActionBtn('btn-dash', triggerDash);
bindActionBtn('btn-cast', triggerCast);

// Full PC Keyboard Controls (WASD / Arrows + Mouse/J Attack & Hold Launcher + Space Jump + Shift/Right-Click Dash + E/K Cast + Q/Tab Lock + F Launcher + V Rec)
export const keys = {};
window.addEventListener('keydown', (e) => {
  hudState.isDesktopInput = true;
  const firstPress = !e.repeat;
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'Tab' || e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
  }
  if (!firstPress) return;
  if (e.code === 'AltLeft' || e.code === 'AltRight') {
    if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
      combatState.lockedEnemy = null;
      lockReticleGrp.visible = false;
      if (rushState.active) {
        rushState.active = false;
        rushState.isAir = false;
        updateChainHookVfx(false);
      }
      showToast('ยกเลิกล็อกเป้ามอนสเตอร์', 1100);
    } else {
      cycleTargetLock();
      if (combatState.lockedEnemy) {
        showToast('ล็อกเป้ามอนสเตอร์', 1100);
      }
    }
    return;
  }
  if (e.code === 'Space') triggerJump();
  if (e.code === 'KeyJ') beginAttackInput();
  if (e.code === 'KeyF') executeLauncherSlash();
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') triggerDash();
  if (e.code === 'KeyK' || e.code === 'KeyE') triggerCast();
  if (e.code === 'KeyQ' || e.code === 'Tab') cycleTargetLock();
  if (e.code === 'KeyV') {
    const bRec = document.getElementById('btn-rec');
    if (bRec) bRec.click();
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'KeyJ') endAttackInput();
});
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  atkHold.down = false;
  pcMouseDown.active = false;
});

// Top Bar & Collapsible Drawer
const settingsDrawer = document.getElementById('settings-drawer');
const btnDrawer = document.getElementById('btn-drawer');
btnDrawer.addEventListener('click', () => {
  SFX.unlock();
  const hidden = settingsDrawer.classList.toggle('hidden');
  btnDrawer.classList.toggle('active', !hidden);
});

const btnShader = document.getElementById('btn-shader');
btnShader.addEventListener('click', () => {
  SFX.unlock();
  appState.useCelShader = !appState.useCelShader;
  btnShader.textContent = appState.useCelShader ? 'Cel' : 'PBR';
  btnShader.classList.toggle('active', appState.useCelShader);
  applyShaderAndOutlineVisibility();
  showToast(appState.useCelShader ? 'เปิด Anime Cel-Shader + เงาจริงคมชัด' : 'สลับเป็น Original PBR');
});

const btnOutline = document.getElementById('btn-outline');
btnOutline.addEventListener('click', () => {
  SFX.unlock();
  appState.showOutlines = !appState.showOutlines;
  btnOutline.classList.toggle('active', appState.showOutlines);
  applyShaderAndOutlineVisibility();
});

const btnLight = document.getElementById('btn-light');
btnLight.addEventListener('click', () => {
  SFX.unlock();
  state.lightMode = (state.lightMode + 1) % LIGHT_PRESETS.length;
  btnLight.textContent = LIGHT_PRESETS[state.lightMode].name;
  syncAllLightUniforms();
  showToast('บรรยากาศแสง: ' + LIGHT_PRESETS[state.lightMode].name, 1400);
});

const btnMute = document.getElementById('btn-mute');
btnMute.addEventListener('click', () => {
  SFX.unlock();
  SFX.muted = !SFX.muted;
  btnMute.textContent = SFX.muted ? 'Mute' : 'SFX';
  btnMute.classList.toggle('active', !SFX.muted);
});

document.getElementById('btn-reset').addEventListener('click', () => {
  SFX.unlock();
  player.pos.set(0, 0, 2.2);
  player.yaw = 0;
  player.vy = 0;
  player.grounded = true;
  appState.hp = appState.maxHp;
  hpFillEl.style.width = '100%';
  if (charRefs.isImportedGLB) {
    buildExactToramCharacter('');
    showToast('รีเซ็ตกลับเป็นตัวละคร Toram R16 แล้ว', 1600);
  } else {
    showToast('รีเซ็ตตำแหน่งกลับจุดเริ่มต้นแล้ว', 1400);
  }
});

