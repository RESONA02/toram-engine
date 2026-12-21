  // ================= engine/04_input_camera.js =================
  // ================= ENGINE: 1:1 INPUT CONTROLS, PLAYER PHYSICS & CAMERA CONTROLLER =================
  function createInputAndCamera(canvas, wallSys) {
    const cCfg = CFG.camera;
    const CAM_MIN_PITCH = 0.06;        // reference CAM_MIN_PITCH / CAM_MIN_PITCH2
    const CAM_INPUT_MAX_PITCH = 0.52;  // reference controls.js line 24192 CAM_MAX_PITCH
    const CAM_MAX_PITCH = 0.88;        // reference camera-controller.js line 24736 CAM_MAX_PITCH2
    const CAM_MIN_DIST = 2.2;
    const CAM_MAX_DIST = 9.5;
    const BASE_FOV = 38.0;

    const MAX_RUN_SPEED = 6.2;
    const JUMP_VEL = 7.6;
    const GRAVITY = 19.5;
    const MAX_JUMP_H = 2.45;
    const DASH_SPEED = 13.6;
    const DASH_DURATION = 0.24;
    const DASH_IFRAME_DURATION = 0.18;
    const PERFECT_DODGE_WINDOW = 0.10;
    const DASH_COOLDOWN = 1.4;
    const ATK_DUR = [0, 0.48, 0.52, 0.66, 2.65, 0.72, 0.48, 0.46, 0.58, 0.68, 0.64, 0.88, 0.78];
    const HEAVY_ATK_DUR = [0];
    const HEAVY_SWING_CFG = [null];
    const ATK_LUNGE = [0, 0.44, 0.48, 0.68, 0.52, 0.72, 0.90, 1.05, 0.45, 0.82, 0.85, 0.80, 1.35];
    const ATK_RANGE = [0];
    for (let _s = 1; _s <= 12; _s++) {
      const _mv = window.ATTACK_MOVES && window.ATTACK_MOVES[_s];
      HEAVY_ATK_DUR[_s] = _mv ? _mv.dur : 1.05;
      HEAVY_SWING_CFG[_s] = _mv ? {
        windupEnd: _mv.windupEnd,
        strikeEnd: _mv.strikeEnd,
        followEnd: _mv.followEnd,
        cancelMoveU: _mv.cancelMoveU || _mv.followEnd,
        stepStart: _mv.stepStart,
        stepEnd: _mv.stepEnd,
        stepDist: _mv.stepDist,
      } : { windupEnd: 0.34, strikeEnd: 0.52, followEnd: 0.76, cancelMoveU: 0.80, stepStart: 0.30, stepEnd: 0.52, stepDist: 0.50 };
      const _h0 = _mv && _mv.hits && _mv.hits[0];
      ATK_RANGE[_s] = _h0 ? _h0.range : 3.2;
    }
    const ATTACK_BUFFER_SEC = 0.38;
    const CHARGE_HOLD_TRIGGER_SEC = 0.24;
    const CHARGE_TIER1_SEC = 0.45;
    const CHARGE_TIER2_SEC = 0.95;
    const CHARGE_MAX_HOLD_SEC = 1.35;
    const DASH_RECENT_GRACE_SEC = 0.26;

    if (typeof window.__USE_HEAVY_ANIM_SOLVER__ === "undefined") {
      window.__USE_HEAVY_ANIM_SOLVER__ = true;
    }
    if (typeof window.__HIDE_SWORD__ === "undefined") {
      window.__HIDE_SWORD__ = !window.__USE_HEAVY_ANIM_SOLVER__;
    }
    function useHeavySolver() { return window.__USE_HEAVY_ANIM_SOLVER__ !== false; }
    function getMoveDef(stage) { return (window.ATTACK_MOVES && window.ATTACK_MOVES[stage]) || null; }
    function getAtkDur(stage) {
      const mv = getMoveDef(stage);
      const base = useHeavySolver() ? (mv ? mv.dur : (HEAVY_ATK_DUR[stage] || 1.0)) : (ATK_DUR[stage] || 0.55);
      if (!useHeavySolver()) return base * 1.30;
      const t = window.__HEAVY_TUNING__;
      const sc = (t && Number.isFinite(t.durScale)) ? t.durScale : 1.30;
      return Math.max(0.25, base * sc);
    }
    function stepBellProgress(u) { return u - Math.sin(2.0 * Math.PI * u) / (2.0 * Math.PI); }

    const spawnX = cCfg.playerSpawn[0];
    const spawnZ = cCfg.playerSpawn[2];
    const initGroundY = (typeof window.getWalkableSurfaceY === "function")
      ? window.getWalkableSurfaceY(spawnX, spawnZ, 0)
      : 0;

    const playerPos = {
      x: spawnX,
      y: 0, // Jump height above ground (>= 0) for u.playerPos.y (shadow & grass parting)
      z: spawnZ,
      worldY: initGroundY,
      vx: 0,
      vz: 0,
      vy: 0,
      grounded: true,
      speed: 0,
      smoothSpeed: 0,
      smoothRun: 0,
      walkCycle: 0,
      facingYaw: 0,
      targetYaw: 0,
      moving: false,
      sprinting: false,
      squashY: 1.0,
      squashV: 0.0,
      landTimer: 0.0,
      dashTimer: 0.0,
      dashCooldown: 0.0,
      dashRecentTimer: 0.0,
      dashIframeTimer: 0.0,
      perfectDodgeTimer: 0.0,
      invulnFlags: 0, // bit 1=DASH_IFRAME, 2=PLUNGE_ARMOR, 4=DEBUG_GOD
      hp: 100,
      maxHp: 100,
      hurtTimer: 0.0,
      perfectDodgeFlash: 0.0,
      zeroHpRecoverTimer: 0.0,
      dashDirX: 0.0,
      dashDirZ: 1.0,
      attackStage: 0,
      attackTimer: 0.0,
      attackDur: 0.0,
      attackMoveSeq: 0,
      comboWindow: 0.0,
      attackBufferTimer: 0.0,
      queuedMoveStage: 0, // 0=none, -1=contextual light, 1..12=explicit stage
      lockOnActive: false,
      lockedMonster: null,
      autoAttackActive: false,
      hitstopTimer: 0.0,
      attackDirX: 0.0,
      attackDirZ: 1.0,
      attackStepPrevU: 0.0,
      attackStepOverrideDist: -1.0,
      move1GapLungeReadyMs: 0.0,
      chargeActive: false,
      chargeTime: 0.0,
      chargeTier: 0,
      lastChargeTier: 0,
      chargeReleaseSeq: 0,
      plungeAirHold: false,
      swordVisible: !window.__HIDE_SWORD__,
    };

    // 1:1 Reference camState defaults (toram_morning_hq_grass.html lines 16078-16094)
    const camState = {
      yaw: 0.0,
      targetYaw: 0.0,
      pitch: 0.22,
      targetPitch: 0.22,
      distance: 5.8,
      targetDistance: 5.8,
      dynDist: 0.0,
      fov: BASE_FOV,
      roll: 0.0,
      leadX: 0.0,
      leadZ: 0.0,
      manualDragTimer: 0.0,
      lookX: playerPos.x,
      lookY: playerPos.worldY + 0.94,
      lookZ: playerPos.z,
      eye: [0, 2, 8],
      look: [0, 0.94, 2.2],
      forward: [0, 0, -1],
      shakeAmp: 0,
      shakePhase: 0,
    };

    const keys = {};
    const touchStick = { active: false, dx: 0, dy: 0 };
    const activeTouches = new Map();
    let dragging = false, lastX = 0, lastY = 0, lastPinchDist = 0;
    let tapPointerId = -1, tapDownX = 0, tapDownY = 0, tapDownTime = 0, tapButton = -1;
    let lmbDown = false, lmbDownMs = 0, lmbDownX = 0, lmbDownY = 0, lmbDragDist = 0, lmbChargeTriggered = false;
    let keyJHeld = false, keyJDownMs = 0, keyJConsumed = false;
    let touchAtkHeld = false, touchAtkDownMs = 0, touchAtkChargeTriggered = false;
    const tmpWallOut = { x: 0, z: 0 };
    const tmpMove = { x: 0, z: 0, len: 0 };

    function isTypingInGameUI(el) {
      if (!el) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    }

    function addCameraPunch(_intensity) {
      camState.shakeAmp = 0.0; // Camera hit shake disabled per user preference
    }

    function computeMoveInput(out) {
      let inX = touchStick.active ? touchStick.dx : 0;
      let inY = touchStick.active ? touchStick.dy : 0;
      if (keys["KeyA"] || keys["ArrowLeft"])  inX -= 1;
      if (keys["KeyD"] || keys["ArrowRight"]) inX += 1;
      if (keys["KeyW"] || keys["ArrowUp"])    inY -= 1;
      if (keys["KeyS"] || keys["ArrowDown"])  inY += 1;
      const inLen = (inX !== 0 || inY !== 0) ? Math.hypot(inX, inY) : 0;
      if (inLen > 1.0) {
        inX /= inLen;
        inY /= inLen;
      }
      const fwdX = -Math.sin(camState.yaw), fwdZ = -Math.cos(camState.yaw);
      const rightX = Math.cos(camState.yaw), rightZ = -Math.sin(camState.yaw);
      const mx = rightX * inX - fwdX * inY;
      const mz = rightZ * inX - fwdZ * inY;
      const len = (mx !== 0 || mz !== 0) ? Math.hypot(mx, mz) : 0;
      if (len > 0.001) {
        out.x = mx / len;
        out.z = mz / len;
        out.len = len;
      } else {
        out.x = 0;
        out.z = 0;
        out.len = 0;
      }
      return out;
    }

    function clearCombatTransientState() {
      playerPos.attackTimer = 0.0;
      playerPos.attackStage = 0;
      playerPos.comboWindow = 0.0;
      playerPos.attackBufferTimer = 0.0;
      playerPos.queuedMoveStage = 0;
      playerPos.hitstopTimer = 0.0;
      playerPos.attackStepPrevU = 0.0;
      playerPos.attackStepOverrideDist = -1.0;
      playerPos.chargeActive = false;
      playerPos.chargeTime = 0.0;
      playerPos.chargeTier = 0;
      playerPos.plungeAirHold = false;
      moonlightQueued = false;
    }

    function triggerJump() {
      if (!playerPos.grounded) return false;
      if (playerPos.plungeAirHold) return false;
      if (useHeavySolver() && playerPos.attackTimer > 0 && playerPos.attackDur > 0 && window.ATTACK_MOVES && window.ATTACK_MOVES[playerPos.attackStage]) {
        const tNorm = 1.0 - playerPos.attackTimer / playerPos.attackDur;
        const hCfg = HEAVY_SWING_CFG[playerPos.attackStage];
        if (!playerPos.chargeActive && hCfg && tNorm >= hCfg.windupEnd && tNorm <= hCfg.strikeEnd) return false;
        if (playerPos.attackStage === 10 && tNorm >= 0.16 && tNorm <= 0.64) return false;
        clearCombatTransientState();
      } else if (playerPos.chargeActive || playerPos.attackTimer > 0) {
        clearCombatTransientState();
      }
      playerPos.vy = JUMP_VEL;
      playerPos.grounded = false;
      playerPos.squashY = 1.045;
      playerPos.squashV = 0.3;
      return true;
    }

    function triggerDash() {
      if (playerPos.dashCooldown > 0) return false;
      if (playerPos.plungeAirHold) return false;
      if (useHeavySolver() && playerPos.attackTimer > 0 && playerPos.attackDur > 0 && window.ATTACK_MOVES && window.ATTACK_MOVES[playerPos.attackStage]) {
        const tNorm = 1.0 - playerPos.attackTimer / playerPos.attackDur;
        const hCfg = HEAVY_SWING_CFG[playerPos.attackStage];
        const mvDash = getMoveDef(playerPos.attackStage);
        const dashUnlockU = (mvDash && Number.isFinite(mvDash.cancelDashU)) ? mvDash.cancelDashU : (hCfg ? hCfg.strikeEnd : 0.60);
        // Block dash-cancel during active strike window up to per-move cancelDashU
        if (!playerPos.chargeActive && hCfg && tNorm >= hCfg.windupEnd && tNorm < dashUnlockU) return false;
        clearCombatTransientState();
      }
      computeMoveInput(tmpMove);
      let dx, dz;
      if (tmpMove.len > 0.07) {
        dx = tmpMove.x;
        dz = tmpMove.z;
      } else {
        dx = Math.sin(playerPos.facingYaw);
        dz = Math.cos(playerPos.facingYaw);
      }
      playerPos.dashDirX = dx;
      playerPos.dashDirZ = dz;
      playerPos.dashTimer = DASH_DURATION;
      playerPos.dashIframeTimer = DASH_IFRAME_DURATION;
      playerPos.perfectDodgeTimer = PERFECT_DODGE_WINDOW;
      playerPos.invulnFlags |= 1;
      playerPos.dashCooldown = DASH_COOLDOWN;
      playerPos.dashRecentTimer = 0.0;
      playerPos.targetYaw = Math.atan2(dx, dz);
      playerPos.squashY = 0.86;
      playerPos.squashV = -1.2;
      addCameraPunch(0.08);
      return true;
    }

    function triggerHitstop(durationSec) {
      if (!useHeavySolver()) return;
      playerPos.hitstopTimer = Math.max(playerPos.hitstopTimer, Math.max(0.0, durationSec || 0.0));
    }

    if (typeof window.__MOONLIGHT_SIDE__ !== "number") window.__MOONLIGHT_SIDE__ = 1;
    const MOONLIGHT_CHAIN_U = 0.605;
    let moonlightQueued = false;
    let lastMoonlightCallMs = 0;

    // Zero-alloc Monster Lock-On & Auto Normal-Attack helpers
    const LOCK_MAX_RANGE_SQ = 22.0 * 22.0;
    const AUTO_LOCK_ATTACK_RANGE_SQ = 18.0 * 18.0;

    function findNearestLivingMonster(maxRangeSq) {
      const fn = window.__TORAM_GET_MONSTERS__;
      if (typeof fn !== "function") return null;
      const list = fn();
      if (!list || list.length === 0) return null;
      let best = null;
      let bestD2 = maxRangeSq;
      const px = playerPos.x, pz = playerPos.z;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m || m.dead) continue;
        const dx = m.x - px;
        const dz = m.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = m;
        }
      }
      return best;
    }

    function syncLockOnUI() {
      const bl = document.getElementById("sk-btn-lock");
      const ba = document.getElementById("sk-btn-auto");
      if (bl) bl.classList.toggle("is-on", !!playerPos.lockOnActive);
      if (ba) ba.classList.toggle("is-on", !!playerPos.autoAttackActive);
    }

    function aimAtMonster(m) {
      if (!m || m.dead) return false;
      const dx = m.x - playerPos.x;
      const dz = m.z - playerPos.z;
      if (dx * dx + dz * dz > 1e-4) {
        playerPos.targetYaw = Math.atan2(dx, dz);
        return true;
      }
      return false;
    }

    function lockNearestMonster(maxRangeSq) {
      const m = findNearestLivingMonster(maxRangeSq || LOCK_MAX_RANGE_SQ);
      if (m) {
        playerPos.lockedMonster = m;
        playerPos.lockOnActive = true;
        aimAtMonster(m);
        syncLockOnUI();
        return m;
      }
      playerPos.lockedMonster = null;
      playerPos.lockOnActive = false;
      syncLockOnUI();
      return null;
    }

    function toggleLockOn() {
      if (playerPos.lockOnActive) {
        playerPos.lockOnActive = false;
        playerPos.lockedMonster = null;
        syncLockOnUI();
      } else {
        lockNearestMonster(LOCK_MAX_RANGE_SQ);
      }
    }

    function toggleAutoAttack() {
      playerPos.autoAttackActive = !playerPos.autoAttackActive;
      if (playerPos.autoAttackActive) {
        if (!playerPos.lockedMonster || playerPos.lockedMonster.dead) {
          lockNearestMonster(LOCK_MAX_RANGE_SQ);
        }
      }
      syncLockOnUI();
    }

    // Bind HUD buttons once DOM is ready
    setTimeout(() => {
      const bl = document.getElementById("sk-btn-lock");
      const ba = document.getElementById("sk-btn-auto");
      if (bl) bl.addEventListener("click", (ev) => { ev.stopPropagation(); toggleLockOn(); });
      if (ba) ba.addEventListener("click", (ev) => { ev.stopPropagation(); toggleAutoAttack(); });
      const b10 = document.getElementById("sk-btn-10");
      const b13 = document.getElementById("sk-btn-13");
      const b9 = document.getElementById("sk-btn-9");
      const b8 = document.getElementById("sk-btn-8");
      if (b10) b10.addEventListener("click", (ev) => { ev.stopPropagation(); triggerMove(10); });
      if (b13) b13.addEventListener("click", (ev) => { ev.stopPropagation(); triggerMove(13); });
      if (b9) b9.addEventListener("click", (ev) => { ev.stopPropagation(); triggerMove(9); });
      if (b8) b8.addEventListener("click", (ev) => { ev.stopPropagation(); triggerMove(8); });
      syncLockOnUI();
    }, 0);

    function resolveContextualLightStage() {
      // 1) Airborne -> Eclipse Dive (Stage 10)
      if (!playerPos.grounded && playerPos.y > 0.35 && playerPos.attackStage !== 10) {
        return 10;
      }
      // 2) Active Dash or recent Dash -> Crescent Cross Lunge (Stage 7 -> chains into Grand Horizon Stage 8!)
      if (playerPos.dashTimer > 0 || playerPos.dashRecentTimer > 0) {
        return 7;
      }
      // 3) Delay-Combo Branch Check (fresh Light press after pause inside [delayWindowStartU, delayWindowEndU])
      if (playerPos.attackTimer > 0 && playerPos.attackDur > 0 && playerPos.attackStage > 0) {
        const curM = getMoveDef(playerPos.attackStage);
        if (curM && curM.delayBranchStage > 0 && playerPos.queuedMoveStage === 0) {
          const tNorm = 1.0 - playerPos.attackTimer / playerPos.attackDur;
          if (tNorm >= curM.delayWindowStartU && tNorm <= curM.delayWindowEndU) {
            return curM.delayBranchStage;
          }
        }
      }
      // 4) Sequential Light Spine (1 -> 2 -> 3 -> 4 -> 1; 9 -> 2; 7 -> 6)
      if (playerPos.comboWindow > 0 && playerPos.attackStage > 0) {
        const curM = getMoveDef(playerPos.attackStage);
        if (curM && curM.nextLightStage) return curM.nextLightStage;
      }
      return 1;
    }

    function canStartMoveNow(stage, isExplicitArt) {
      if (playerPos.plungeAirHold) return false;
      // Allow Dash Piercing Thrust (7) or Jump Plunge (8) or Weapon Arts to cancel dash immediately
      if (playerPos.attackTimer <= 0 || playerPos.attackDur <= 0 || playerPos.attackStage <= 0) return true;
      const curU = 1.0 - playerPos.attackTimer / playerPos.attackDur;
      const curMove = getMoveDef(playerPos.attackStage);
      if (!curMove) return curU >= 0.85;
      if (isExplicitArt) {
        const artU = Number.isFinite(curMove.cancelArtU) ? curMove.cancelArtU : curMove.strikeEnd;
        return curU >= artU || curU < 0.12;
      }
      // Light Combo chain & Delay Branches: exact pose-matched followEnd gate
      return curU >= curMove.followEnd;
    }

    function startMove(stage, opts) {
      const mv = getMoveDef(stage);
      if (!mv) return false;
      const prevStage = playerPos.attackStage;
      const wasAttacking = playerPos.attackTimer > 0 && prevStage > 0;
      const wasDashing = playerPos.dashTimer > 0;

      // Dagger exact pose-matched chainStartT handoffs (0.000 delta across 1->2->3->4!)
      let startT = 0.0;
      window.__MOONLIGHT_SIDE__ = 1;
      if (wasAttacking && mv.chainStartT > 0 && mv.chainFrom && mv.chainFrom.indexOf(prevStage) >= 0) {
        startT = mv.chainStartT;
      }

      playerPos.attackMoveSeq = (playerPos.attackMoveSeq + 1) | 0;
      playerPos.attackStage = stage;
      playerPos.attackDur = getAtkDur(stage);
      playerPos.attackTimer = playerPos.attackDur * (1.0 - startT);
      playerPos.comboWindow = Math.max(1.50, playerPos.attackTimer + 0.58);
      playerPos.attackBufferTimer = 0.0;
      playerPos.queuedMoveStage = 0;
      playerPos.attackStepPrevU = 0.0;
      playerPos.attackStepOverrideDist = -1.0;
      // Move 1 Gap-Closer Opener: lunges toward any locked target beyond 2.1m (capped at 4.2m, stops 1.45m short);
      // 2.0s cooldown does NOT trigger at close range.
      if (stage === 1 && playerPos.lockedMonster && !playerPos.lockedMonster.dead) {
        const lm = playerPos.lockedMonster;
        const distM = Math.hypot(lm.x - playerPos.x, lm.z - playerPos.z);
        const nowMs = performance.now();
        if (distM > 2.1 && nowMs >= (playerPos.move1GapLungeReadyMs || 0)) {
          playerPos.attackStepOverrideDist = Math.min(4.2, Math.max(0.56, distM - 1.45));
          playerPos.move1GapLungeReadyMs = nowMs + 2000.0;
        }
      }
      playerPos.swordVisible = true;
      playerPos.inCombatStance = true;
      moonlightQueued = false;

      // Cancel dash momentum cleanly into Dash Thrust or Weapon Arts
      if (wasDashing) {
        playerPos.dashTimer = 0.0;
        playerPos.dashIframeTimer = 0.0;
        playerPos.perfectDodgeTimer = 0.0;
        playerPos.invulnFlags &= ~1;
        playerPos.dashRecentTimer = 0.0;
      } else if (stage === 9) {
        playerPos.dashRecentTimer = 0.0;
      }

      // Charge hold disabled on Dual Swords v2 (Stage 9 is Jet-Step Cross dash entry)
      const skipCharge = true;
      playerPos.chargeActive = false;
      playerPos.chargeTime = 0.0;
      playerPos.chargeTier = 0;
      playerPos.lastChargeTier = 0;
      if (false && skipCharge) {
        playerPos.lastChargeTier = (opts && typeof opts.chargeTier === "number") ? opts.chargeTier : 2;
      }

      playerPos.plungeAirHold = false;
      if (stage === 10 && !playerPos.grounded) {
        playerPos.vy = Math.min(playerPos.vy, -15.5);
      }

      // Soft/hard nearest-monster lock-on on attack start (requested by user)
      if (!playerPos.lockedMonster || playerPos.lockedMonster.dead) {
        const autoM = findNearestLivingMonster(Math.max(LOCK_MAX_RANGE_SQ, 14.0 * 14.0));
        if (autoM) {
          playerPos.lockedMonster = autoM;
          playerPos.lockOnActive = true;
          syncLockOnUI();
        }
      }
      if (playerPos.lockedMonster && !playerPos.lockedMonster.dead && aimAtMonster(playerPos.lockedMonster)) {
        // Snap facing cleanly toward nearest locked monster on every attack & combo step
      } else {
        computeMoveInput(tmpMove);
        if (tmpMove.len > 0.07) {
          playerPos.targetYaw = Math.atan2(tmpMove.x, tmpMove.z);
        } else if (wasDashing) {
          playerPos.targetYaw = Math.atan2(playerPos.dashDirX, playerPos.dashDirZ);
        }
      }
      const dirX = Math.sin(playerPos.targetYaw);
      const dirZ = Math.cos(playerPos.targetYaw);
      playerPos.attackDirX = dirX;
      playerPos.attackDirZ = dirZ;

      if (!useHeavySolver()) {
        const lungeSpeed = (ATK_LUNGE[stage] || 0.5) * 6.5;
        playerPos.vx = dirX * lungeSpeed;
        playerPos.vz = dirZ * lungeSpeed;
      } else if (stage === 10) {
        playerPos.vx *= 0.55;
        playerPos.vz *= 0.55;
      } else if (stage === 7) {
        playerPos.vx *= 0.35;
        playerPos.vz *= 0.35;
      } else {
        playerPos.vx *= 0.22;
        playerPos.vz *= 0.22;
      }

      playerPos.squashY = mv.heavyImpact ? 1.05 : 0.94;
      playerPos.squashV = mv.heavyImpact ? 0.45 : -0.42;
      if (typeof window.__WAKE_POWER_GOV__ === "function") window.__WAKE_POWER_GOV__();
      return true;
    }

    function releaseChargedCleave() {
      return false; // Charge disabled on Dual Swords v2 (Stage 9 is Jet-Step Cross)
      playerPos.lastChargeTier = playerPos.chargeTier;
      playerPos.chargeActive = false;
      playerPos.chargeReleaseSeq = (playerPos.chargeReleaseSeq + 1) | 0;
      const curU = playerPos.attackDur > 0 ? (1.0 - playerPos.attackTimer / playerPos.attackDur) : 0.42;
      if (curU < 0.38 && playerPos.attackDur > 0) {
        playerPos.attackTimer = playerPos.attackDur * (1.0 - 0.38);
      }
      if (typeof window.__WAKE_POWER_GOV__ === "function") window.__WAKE_POWER_GOV__();
      return true;
    }

    function triggerMove(stage, opts) {
      const mv = getMoveDef(stage);
      if (!mv) return false;
      const isArt = mv.category === "art";
      if (!canStartMoveNow(stage, isArt)) {
        playerPos.queuedMoveStage = stage;
        playerPos.attackBufferTimer = ATTACK_BUFFER_SEC;
        return false;
      }
      return startMove(stage, opts);
    }

    function triggerAttack() {
      // Auto-lock nearest living monster on every normal attack press!
      if (!playerPos.lockedMonster || playerPos.lockedMonster.dead) {
        const autoM = findNearestLivingMonster(AUTO_LOCK_ATTACK_RANGE_SQ);
        if (autoM) {
          playerPos.lockedMonster = autoM;
          playerPos.lockOnActive = true;
          aimAtMonster(autoM);
          syncLockOnUI();
        }
      } else {
        aimAtMonster(playerPos.lockedMonster);
      }
      const nextStage = resolveContextualLightStage();
      // Air Plunge (10) and Dash-Entry Crescent Lunge (7) fire immediately even from dash/air
      const isInstantCtx = (nextStage === 10 || nextStage === 7);
      if (!isInstantCtx && !canStartMoveNow(nextStage, false)) {
        playerPos.queuedMoveStage = -1;
        playerPos.attackBufferTimer = ATTACK_BUFFER_SEC;
        return false;
      }
      return startMove(nextStage);
    }

    function queueAttackInput() {
      if (triggerAttack()) return true;
      if (useHeavySolver()) {
        playerPos.queuedMoveStage = -1;
        playerPos.attackBufferTimer = ATTACK_BUFFER_SEC;
        return true;
      }
      return false;
    }

    function triggerMoonlightArt() {
      // Remapped to Dagger Move #5: Shadowfang Spin (RMB / K / 4)
      if (playerPos.plungeAirHold) return false;
      if (!canStartMoveNow(9, true)) {
        playerPos.queuedMoveStage = 9;
        playerPos.attackBufferTimer = ATTACK_BUFFER_SEC;
        return false;
      }
      return startMove(9);
    }

    function startTouchAttackHold() {
      if (!playerPos.grounded && playerPos.y > 0.35) {
        touchAtkHeld = false;
        touchAtkChargeTriggered = true;
        triggerAttack();
        return;
      }
      if (playerPos.dashTimer > 0 || playerPos.dashRecentTimer > 0) {
        touchAtkHeld = false;
        touchAtkChargeTriggered = true;
        triggerAttack();
        return;
      }
      touchAtkHeld = true;
      touchAtkDownMs = performance.now();
      touchAtkChargeTriggered = false;
    }

    function endTouchAttackHold() {
      if (playerPos.chargeActive) {
        releaseChargedCleave();
      } else if (touchAtkHeld && !touchAtkChargeTriggered) {
        triggerAttack();
      }
      touchAtkHeld = false;
      touchAtkChargeTriggered = false;
    }

    function isPlayerInvulnerable() {
      return (playerPos.invulnFlags !== 0 || playerPos.dashIframeTimer > 0);
    }

    function damagePlayer(amount, srcX, srcZ) {
      const dmg = Number.isFinite(amount) ? Math.max(0, amount) : 0;
      if (isPlayerInvulnerable()) {
        if (playerPos.perfectDodgeTimer > 0) {
          triggerHitstop(0.045);
          playerPos.perfectDodgeFlash = 0.28;
          playerPos.dashRecentTimer = Math.max(playerPos.dashRecentTimer, 0.40);
          if (typeof window.__PLAY_PERFECT_DODGE_SFX__ === "function") window.__PLAY_PERFECT_DODGE_SFX__();
          return "perfect_dodge";
        }
        return "evaded";
      }
      if (playerPos.hurtTimer > 0 || (playerPos.hitstopTimer || 0) > 0) return "ignored";
      playerPos.hp = Math.max(0, playerPos.hp - dmg);
      if (playerPos.hp <= 0) playerPos.zeroHpRecoverTimer = 1.6;
      playerPos.hurtTimer = 0.42;
      if (Number.isFinite(srcX) && Number.isFinite(srcZ)) {
        const kx = playerPos.x - srcX;
        const kz = playerPos.z - srcZ;
        const kl = Math.hypot(kx, kz) || 1e-4;
        playerPos.vx = (kx / kl) * 4.2;
        playerPos.vz = (kz / kl) * 4.2;
      }
      playerPos.squashY = 0.88;
      playerPos.squashV = -1.1;
      addCameraPunch(0.14);
      if (typeof window.__PLAY_PLAYER_HURT_SFX__ === "function") window.__PLAY_PLAYER_HURT_SFX__();
      return "hit";
    }

    let _hpHudRoot = null;
    let _hpHudFill = null;
    let _hpHudVal = null;
    let _hpHudLastHp = -1;
    let _hpHudLastDodge = -1;
    let _hpHudLastHurt = -1;
    function syncPlayerHpHud() {
      if (!_hpHudRoot && typeof document !== "undefined") {
        _hpHudRoot = document.getElementById("player-hp-hud");
        _hpHudFill = document.getElementById("player-hp-fill");
        _hpHudVal = document.getElementById("player-hp-val");
      }
      if (!_hpHudRoot) return;
      const qHp = Math.round(playerPos.hp);
      const dodgeOn = playerPos.perfectDodgeFlash > 0 ? 1 : 0;
      const hurtOn = playerPos.hurtTimer > 0.22 ? 1 : 0;
      if (qHp !== _hpHudLastHp) {
        _hpHudLastHp = qHp;
        const pct = Math.max(0, Math.min(100, (qHp / Math.max(1, playerPos.maxHp)) * 100));
        if (_hpHudFill) _hpHudFill.style.width = pct + "%";
        if (_hpHudVal) _hpHudVal.textContent = String(qHp);
      }
      if (dodgeOn !== _hpHudLastDodge) {
        _hpHudLastDodge = dodgeOn;
        _hpHudRoot.classList.toggle("dodge-flash", dodgeOn === 1);
      }
      if (hurtOn !== _hpHudLastHurt) {
        _hpHudLastHurt = hurtOn;
        _hpHudRoot.classList.toggle("hurt-flash", hurtOn === 1);
      }
    }

    window.triggerMove = triggerMove;
    window.triggerMoonlightArt = triggerMoonlightArt;
    window.damagePlayer = damagePlayer;

    function clearKeysOnly() {
      for (const k in keys) keys[k] = false;
    }
    function clearAllInputs() {
      clearKeysOnly();
      dragging = false;
      tapPointerId = -1;
      activeTouches.clear();
      lastPinchDist = 0;
      rmbHeld = false;
      rmbActive = false;
      rmbHoldDragDist = 0;
      rmbHoldFired = false;
      rmbReleaseHandled = true;
      rmbDownFromPointer = false;
      rmbDownFromMouse = false;
      lmbDown = false;
      lmbChargeTriggered = false;
      keyJHeld = false;
      keyJConsumed = false;
      touchAtkHeld = false;
      touchAtkChargeTriggered = false;
      if (playerPos.chargeActive) releaseChargedCleave();
    }

    window.addEventListener("keydown", (e) => {
      if (isTypingInGameUI(document.activeElement)) {
        clearKeysOnly();
        return;
      }
      // Never latch movement keys while OS/browser modifier shortcuts are held (Alt+Tab, Ctrl+S, Win+Shift+S, etc.)
      if (e.ctrlKey || e.metaKey || e.altKey) {
        clearKeysOnly();
        return;
      }
      keys[e.code] = true;
      if (
        e.code === "Space" ||
        e.code === "ArrowUp" ||
        e.code === "ArrowDown" ||
        e.code === "ArrowLeft" ||
        e.code === "ArrowRight"
      ) {
        e.preventDefault();
      }
      if (e.repeat) return;
      if (e.code === "KeyK" || e.code === "Digit4") {
        triggerMoonlightArt();
      } else if (e.code === "KeyQ" || e.code === "Digit1") {
        triggerMove(10);
      } else if (e.code === "KeyE" || e.code === "Digit2") {
        triggerMove(9);
      } else if (e.code === "KeyX" || e.code === "Digit3") {
        triggerMove(13);
      } else if (e.code === "Space") {
        triggerJump();
      } else if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
        triggerDash();
      } else if (e.code === "KeyJ") {
        if ((!playerPos.grounded && playerPos.y > 0.35) || playerPos.dashTimer > 0 || playerPos.dashRecentTimer > 0) {
          keyJHeld = false;
          keyJConsumed = true;
          triggerAttack();
        } else {
          keyJHeld = true;
          keyJDownMs = performance.now();
          keyJConsumed = false;
        }
      } else if (e.code === "Tab") {
        e.preventDefault();
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock();
        } else if (canvas.requestPointerLock) {
          try { canvas.requestPointerLock(); } catch (_) {}
        }
      } else if (e.code === "KeyF") {
        if (!document.fullscreenElement) {
          if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
          }
        } else if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } else if (e.code === "KeyR") {
        camState.targetYaw = playerPos.facingYaw + Math.PI;
        camState.targetPitch = 0.22;
      } else if (e.code === "KeyC") {
        const sb = document.getElementById("btn-sword");
        if (sb) sb.click();
      } else if (e.code === "KeyT") {
        toggleLockOn();
      } else if (e.code === "KeyV") {
        toggleAutoAttack();
      }
    });
    window.addEventListener("keyup", (e) => {
      keys[e.code] = false;
      if (e.key === "Alt" || e.key === "Meta" || e.key === "Control") {
        clearKeysOnly();
      }
      if (e.code === "KeyJ") {
        if (playerPos.chargeActive) {
          releaseChargedCleave();
        } else if (keyJHeld && !keyJConsumed) {
          triggerAttack();
        }
        keyJHeld = false;
        keyJConsumed = false;
      }
    });
    window.addEventListener("blur", clearAllInputs);
    window.addEventListener("pagehide", clearAllInputs);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearAllInputs();
    });
    document.addEventListener("pointerlockchange", clearKeysOnly);
    document.addEventListener("focusin", (e) => {
      if (isTypingInGameUI(e.target)) clearKeysOnly();
    });

    let rmbDownX = 0, rmbDownY = 0, rmbDownTime = 0, rmbActive = false, tapLockDrag = 0;
    let rmbHeld = false, rmbHoldStartMs = 0, rmbHoldDragDist = 0, rmbHoldFired = false;
    let rmbReleaseHandled = true, rmbDownFromPointer = false, rmbDownFromMouse = false;
    const RMB_HOLD_DELAY_MS = 160;
    function fireRmbMoonlight() {
      triggerMoonlightArt();
    }
    function beginRmbPress(clientX, clientY, fromPointer) {
      const now = performance.now();
      rmbActive = true;
      rmbHeld = true;
      rmbHoldStartMs = now;
      rmbHoldDragDist = 0;
      rmbHoldFired = false;
      rmbReleaseHandled = false;
      rmbDownFromPointer = !!fromPointer;
      rmbDownFromMouse = !fromPointer;
      rmbDownX = clientX;
      rmbDownY = clientY;
      rmbDownTime = now;
      tapLockDrag = 0;
    }
    function finishRmbRelease(clientX, clientY, downX, downY, downTime) {
      rmbHeld = false;
      rmbDownFromPointer = false;
      rmbDownFromMouse = false;
      if (rmbReleaseHandled) {
        rmbActive = false;
        return;
      }
      rmbReleaseHandled = true;
      const endpointDist = document.pointerLockElement === canvas
        ? tapLockDrag
        : Math.hypot(clientX - downX, clientY - downY);
      const dist = Math.max(endpointDist, rmbHoldDragDist);
      const dtMs = performance.now() - downTime;
      rmbActive = false;
      rmbHoldDragDist = 0;
      if (dist <= 12.0 && dtMs < 500 && !rmbHoldFired) {
        fireRmbMoonlight();
      }
    }

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("contextmenu", (e) => {
      if (e.target === canvas) e.preventDefault();
    }, true);

    canvas.addEventListener("mousedown", (e) => {
      if (e.button === 2 && !isTypingInGameUI(document.activeElement)) {
        e.preventDefault();
        if (rmbActive && rmbDownFromPointer) {
          // Compatibility mousedown paired with pointerdown: preserve press timestamp & peak drag
          rmbDownFromPointer = false;
        } else {
          beginRmbPress(e.clientX, e.clientY, false);
        }
      }
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 2) {
        if (rmbActive) {
          finishRmbRelease(e.clientX, e.clientY, rmbDownX, rmbDownY, rmbDownTime);
        } else {
          rmbHeld = false;
          rmbHoldDragDist = 0;
          rmbDownFromPointer = false;
          rmbDownFromMouse = false;
        }
      }
    });

    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouches.size === 2) {
          const pts = Array.from(activeTouches.values());
          lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        }
      }
      const typingUI = isTypingInGameUI(document.activeElement);
      if ((e.button === 0 || e.button === 2) && activeTouches.size <= 1 && !typingUI) {
        tapPointerId = e.pointerId;
        tapDownX = e.clientX;
        tapDownY = e.clientY;
        tapDownTime = performance.now();
        tapButton = e.button;
        if (e.button !== 2 || !rmbActive) tapLockDrag = 0;
        if (e.button === 0 && e.pointerType !== "touch") {
          if ((!playerPos.grounded && playerPos.y > 0.35) || playerPos.dashTimer > 0 || playerPos.dashRecentTimer > 0) {
            // Instant contextual Jump Plunge / Dash Thrust on LMB press (exact parity with KeyJ & Touch ATK)
            lmbDown = false;
            lmbChargeTriggered = true;
            lmbDragDist = 0;
            triggerAttack();
          } else {
            lmbDown = true;
            lmbDownMs = tapDownTime;
            lmbDownX = e.clientX;
            lmbDownY = e.clientY;
            lmbDragDist = 0;
            lmbChargeTriggered = false;
          }
        }
      } else {
        tapPointerId = -1;
        lmbDown = false;
      }
      if (e.button === 2) {
        e.preventDefault();
        if (!typingUI && activeTouches.size <= 1) {
          if (rmbActive && rmbDownFromMouse) {
            // Reversed synthetic mousedown -> pointerdown: preserve press timestamp & peak drag
            rmbDownFromMouse = false;
            tapDownX = rmbDownX;
            tapDownY = rmbDownY;
            tapDownTime = rmbDownTime;
          } else {
            beginRmbPress(e.clientX, e.clientY, true);
          }
        }
      }
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      if (e.button !== 2) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (document.pointerLockElement === canvas) {
        tapLockDrag += Math.hypot(e.movementX || 0, e.movementY || 0);
        if (rmbActive || rmbHeld) {
          if (tapLockDrag > rmbHoldDragDist) rmbHoldDragDist = tapLockDrag;
          if (rmbHeld && rmbHoldDragDist > 12.0) {
            rmbHeld = false;
          }
        }
        if (lmbDown && tapLockDrag > 16.0 && !playerPos.chargeActive) {
          lmbDragDist = tapLockDrag;
        }
        camState.targetYaw -= (e.movementX || 0) * 0.0026;
        camState.manualDragTimer = 2.2;
        camState.targetPitch = clamp(camState.targetPitch + (e.movementY || 0) * 0.0022, CAM_MIN_PITCH, CAM_INPUT_MAX_PITCH);
        return;
      }
      if (e.pointerType === "touch" && activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouches.size === 2) {
          tapPointerId = -1;
          lmbDown = false;
          const pts = Array.from(activeTouches.values());
          const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (lastPinchDist > 0) {
            camState.targetDistance = clamp(camState.targetDistance - (d - lastPinchDist) * 0.015, CAM_MIN_DIST, CAM_MAX_DIST);
          }
          lastPinchDist = d;
          return;
        }
      }
      if (rmbActive || rmbHeld) {
        const curRmbDrag = Math.hypot(e.clientX - rmbDownX, e.clientY - rmbDownY);
        if (curRmbDrag > rmbHoldDragDist) rmbHoldDragDist = curRmbDrag;
        if (rmbHeld && rmbHoldDragDist > 12.0) {
          rmbHeld = false;
        }
      }
      if (!dragging) return;
      if (lmbDown) {
        lmbDragDist = Math.hypot(e.clientX - lmbDownX, e.clientY - lmbDownY);
        // Suppress tiny mouse-jitter camera orbit while holding stationary LMB to trigger Charged Cleave
        if (!lmbChargeTriggered && lmbDragDist <= 16.0) {
          lastX = e.clientX;
          lastY = e.clientY;
          return;
        }
      }
      camState.targetYaw -= (e.clientX - lastX) * 0.0068;
      camState.manualDragTimer = 2.2;
      camState.targetPitch = clamp(camState.targetPitch + (e.clientY - lastY) * 0.0055, CAM_MIN_PITCH, CAM_INPUT_MAX_PITCH);
      lastX = e.clientX;
      lastY = e.clientY;
    });

    function onPointerEnd(e) {
      if (e.button === 0 || e.type === "pointercancel" || (e.pointerId === tapPointerId && tapButton === 0 && e.button !== 2)) {
        if (playerPos.chargeActive && lmbDown) {
          releaseChargedCleave();
          lmbChargeTriggered = true;
        }
        lmbDown = false;
      }
      if (e.type === "pointercancel") {
        rmbHeld = false;
        rmbActive = false;
        rmbHoldDragDist = 0;
        rmbHoldFired = false;
        rmbReleaseHandled = true;
        rmbDownFromPointer = false;
        rmbDownFromMouse = false;
      } else if (e.type === "pointerup" && (e.button === 2 || (e.pointerId === tapPointerId && tapButton === 2))) {
        if (rmbActive || (e.pointerId === tapPointerId && tapButton === 2)) {
          finishRmbRelease(e.clientX, e.clientY, rmbDownX, rmbDownY, rmbDownTime);
        } else {
          rmbHeld = false;
          rmbHoldDragDist = 0;
          rmbDownFromPointer = false;
          rmbDownFromMouse = false;
        }
      } else if (e.type === "pointerup" && e.pointerId === tapPointerId && tapButton === 0 && e.button !== 2) {
        const dragDist = document.pointerLockElement === canvas
          ? tapLockDrag
          : Math.hypot(e.clientX - tapDownX, e.clientY - tapDownY);
        if (!lmbChargeTriggered && dragDist <= 16.0) {
          triggerAttack();
        }
      }
      if (e.pointerId === tapPointerId && (e.type === "pointercancel" || e.pointerType === "touch" || e.button === tapButton)) {
        tapPointerId = -1;
      }
      activeTouches.delete(e.pointerId);
      if (activeTouches.size < 2) lastPinchDist = 0;
      if (activeTouches.size === 0) dragging = false;
    }
    canvas.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointerup", onPointerEnd);
    canvas.addEventListener("pointercancel", onPointerEnd);

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      camState.targetDistance = clamp(camState.targetDistance + e.deltaY * 0.004, CAM_MIN_DIST, CAM_MAX_DIST);
    }, { passive: false });

    function update(dt) {
      if (camState.manualDragTimer > 0) {
        camState.manualDragTimer = Math.max(0, camState.manualDragTimer - dt);
      }

      // Cooldowns & timers (track dashRecentTimer grace window for Dash Piercing Thrust)
      const prevDashT = playerPos.dashTimer;
      if (playerPos.dashCooldown > 0) playerPos.dashCooldown = Math.max(0, playerPos.dashCooldown - dt);
      if (playerPos.dashTimer > 0) {
        playerPos.dashTimer = Math.max(0, playerPos.dashTimer - dt);
        if (playerPos.dashTimer <= 0 && prevDashT > 0) {
          playerPos.dashRecentTimer = DASH_RECENT_GRACE_SEC;
        }
      } else if (playerPos.dashRecentTimer > 0) {
        playerPos.dashRecentTimer = Math.max(0, playerPos.dashRecentTimer - dt);
      }
      if (playerPos.dashIframeTimer > 0) {
        playerPos.dashIframeTimer = Math.max(0, playerPos.dashIframeTimer - dt);
        if (playerPos.dashIframeTimer <= 0) playerPos.invulnFlags &= ~1;
      }
      if (playerPos.perfectDodgeTimer > 0) {
        playerPos.perfectDodgeTimer = Math.max(0, playerPos.perfectDodgeTimer - dt);
      }
      if (playerPos.hurtTimer > 0) {
        playerPos.hurtTimer = Math.max(0, playerPos.hurtTimer - dt);
      }
      if (playerPos.perfectDodgeFlash > 0) {
        playerPos.perfectDodgeFlash = Math.max(0, playerPos.perfectDodgeFlash - dt);
      }
      if (playerPos.hp <= 0 && playerPos.zeroHpRecoverTimer > 0) {
        playerPos.zeroHpRecoverTimer = Math.max(0, playerPos.zeroHpRecoverTimer - dt);
        if (playerPos.zeroHpRecoverTimer <= 0) playerPos.hp = playerPos.maxHp;
      }
      syncPlayerHpHud();
      if (playerPos.landTimer > 0) playerPos.landTimer = Math.max(0, playerPos.landTimer - dt);

      const heavy = useHeavySolver();
      if (playerPos.hitstopTimer > 0) playerPos.hitstopTimer = Math.max(0, playerPos.hitstopTimer - dt);
      const inHitstop = heavy && playerPos.hitstopTimer > 0;
      if (playerPos.attackBufferTimer > 0) {
        playerPos.attackBufferTimer = Math.max(0, playerPos.attackBufferTimer - dt);
        if (playerPos.attackBufferTimer <= 0) playerPos.queuedMoveStage = 0;
      }

      // Detect LMB / J / Touch stationary hold (>= 0.24s) to enter Stage 9 Charged Colossal Cleave
      const nowMs = performance.now();
      const lmbStationaryHold = lmbDown && !lmbChargeTriggered && lmbDragDist <= 16.0 && (nowMs - lmbDownMs >= CHARGE_HOLD_TRIGGER_SEC * 1000);
      const keyJHoldTrigger = keyJHeld && !keyJConsumed && (nowMs - keyJDownMs >= CHARGE_HOLD_TRIGGER_SEC * 1000);
      const touchHoldTrigger = touchAtkHeld && !touchAtkChargeTriggered && (nowMs - touchAtkDownMs >= CHARGE_HOLD_TRIGGER_SEC * 1000);
      if (false && (lmbStationaryHold || keyJHoldTrigger || touchHoldTrigger) && !inHitstop && playerPos.grounded && playerPos.dashTimer <= 0 && !playerPos.chargeActive) {
        if (canStartMoveNow(9, false)) {
          if (lmbStationaryHold) lmbChargeTriggered = true;
          if (keyJHoldTrigger) keyJConsumed = true;
          if (touchHoldTrigger) touchAtkChargeTriggered = true;
          startMove(9);
        }
      }

      // Advance attackTimer, interactive Charge Hold (Stage 9), and Jump Plunge Air Hold (Stage 8)
      if (!inHitstop) {
        if (playerPos.chargeActive && playerPos.attackStage === 9 && playerPos.attackTimer > 0 && playerPos.attackDur > 0) {
          playerPos.chargeTime += dt;
          playerPos.chargeTier = playerPos.chargeTime >= CHARGE_TIER2_SEC ? 2 : (playerPos.chargeTime >= CHARGE_TIER1_SEC ? 1 : 0);
          const holdU = (getMoveDef(9) && getMoveDef(9).chargeHoldU) || 0.42;
          const holdTimerFloor = playerPos.attackDur * (1.0 - holdU);
          if (playerPos.attackTimer > holdTimerFloor) {
            playerPos.attackTimer = Math.max(holdTimerFloor, playerPos.attackTimer - dt);
          } else {
            playerPos.attackTimer = holdTimerFloor;
          }
          if (playerPos.chargeTime >= CHARGE_MAX_HOLD_SEC) {
            releaseChargedCleave();
          }
        } else if (playerPos.plungeAirHold && playerPos.attackStage === 10 && playerPos.attackTimer > 0 && playerPos.attackDur > 0) {
          const holdU = (getMoveDef(8) && getMoveDef(8).airHoldU) || 0.38;
          const holdTimerFloor = playerPos.attackDur * (1.0 - holdU);
          if (playerPos.attackTimer > holdTimerFloor) {
            playerPos.attackTimer = Math.max(holdTimerFloor, playerPos.attackTimer - dt);
          } else {
            playerPos.attackTimer = holdTimerFloor;
          }
        } else {
          if (!Number.isFinite(playerPos.attackTimer)) playerPos.attackTimer = 0;
          if (playerPos.attackTimer > 0) playerPos.attackTimer = Math.max(0, playerPos.attackTimer - dt);
          if (playerPos.comboWindow > 0) {
            playerPos.comboWindow = Math.max(0, playerPos.comboWindow - dt);
            if (playerPos.comboWindow <= 0 && playerPos.attackTimer <= 0) {
              playerPos.attackStage = 0;
              playerPos.attackStepPrevU = 0.0;
              playerPos.attackStepOverrideDist = -1.0;
              playerPos.lastChargeTier = 0;
            }
          }
        }
      }

      // Compute normalized attack progress & active move config across all 12 moves
      let atkPhaseT = (playerPos.attackDur > 0 && playerPos.attackTimer > 0)
        ? (1.0 - playerPos.attackTimer / playerPos.attackDur)
        : -1.0;
      let curMove = (atkPhaseT >= 0 && playerPos.attackStage >= 1)
        ? getMoveDef(playerPos.attackStage)
        : null;
      let hCfg = (heavy && curMove) ? HEAVY_SWING_CFG[playerPos.attackStage] : null;

      // Active Monster Lock-On tracking & Auto Normal-Attack 8-hit loop
      let isAttacking = playerPos.attackTimer > 0;
      if (playerPos.lockOnActive || playerPos.autoAttackActive) {
        let lm = playerPos.lockedMonster;
        if (!lm || lm.dead) {
          lm = findNearestLivingMonster(LOCK_MAX_RANGE_SQ);
          playerPos.lockedMonster = lm;
          if (!lm && playerPos.lockOnActive) {
            playerPos.lockOnActive = false;
            syncLockOnUI();
          }
        }
        if (lm && !lm.dead) {
          const ldx = lm.x - playerPos.x;
          const ldz = lm.z - playerPos.z;
          const lDistSq = ldx * ldx + ldz * ldz;
          if (lDistSq > 28.0 * 28.0) {
            playerPos.lockedMonster = null;
            playerPos.lockOnActive = false;
            syncLockOnUI();
          } else {
            // Smoothly aim toward locked target during idle, run, or early swing windup
            if (!isAttacking || atkPhaseT < 0.35) {
              playerPos.targetYaw = Math.atan2(ldx, ldz);
            }
            if (playerPos.autoAttackActive && !inHitstop && !playerPos.plungeAirHold && lDistSq <= 6.2 * 6.2) {
              const nextAuto = resolveContextualLightStage();
              if (canStartMoveNow(nextAuto, false)) {
                startMove(nextAuto);
                atkPhaseT = (playerPos.attackDur > 0 && playerPos.attackTimer > 0) ? (1.0 - playerPos.attackTimer / playerPos.attackDur) : -1.0;
                curMove = (atkPhaseT >= 0) ? getMoveDef(playerPos.attackStage) : null;
                hCfg = (heavy && curMove) ? HEAVY_SWING_CFG[playerPos.attackStage] : null;
              }
            }
          }
        }
      }

      // Consume buffered Light Combo OR Weapon Art input at exact handoff window (never during hitstop)
      if (heavy && !inHitstop && playerPos.attackBufferTimer > 0 && playerPos.queuedMoveStage !== 0) {
        const qStage = playerPos.queuedMoveStage;
        if (qStage === -1) {
          const nextLight = resolveContextualLightStage();
          if (canStartMoveNow(nextLight, false)) {
            playerPos.attackBufferTimer = 0.0;
            playerPos.queuedMoveStage = 0;
            startMove(nextLight);
            atkPhaseT = (playerPos.attackDur > 0 && playerPos.attackTimer > 0) ? (1.0 - playerPos.attackTimer / playerPos.attackDur) : -1.0;
            curMove = (atkPhaseT >= 0) ? getMoveDef(playerPos.attackStage) : null;
            hCfg = (heavy && curMove) ? HEAVY_SWING_CFG[playerPos.attackStage] : null;
          }
        } else if (qStage >= 1 && window.ATTACK_MOVES && window.ATTACK_MOVES[qStage]) {
          const qMv = getMoveDef(qStage);
          if (qMv && canStartMoveNow(qStage, qMv.category === "art")) {
            playerPos.attackBufferTimer = 0.0;
            playerPos.queuedMoveStage = 0;
            if (qStage === 9) triggerMoonlightArt();
            else startMove(qStage);
            atkPhaseT = (playerPos.attackDur > 0 && playerPos.attackTimer > 0) ? (1.0 - playerPos.attackTimer / playerPos.attackDur) : -1.0;
            curMove = (atkPhaseT >= 0) ? getMoveDef(playerPos.attackStage) : null;
            hCfg = (heavy && curMove) ? HEAVY_SWING_CFG[playerPos.attackStage] : null;
          }
        }
      }

      // Consume queued or held RMB Moonlight Art on exact t >= 0.605 (0° handoff preserved!)
      const holdMoonlightActive = rmbHeld && (nowMs - rmbHoldStartMs >= RMB_HOLD_DELAY_MS);
      if ((moonlightQueued || holdMoonlightActive) && !inHitstop && !playerPos.plungeAirHold) {
        if (canStartMoveNow(9, true)) {
          moonlightQueued = false;
          const mlStarted = triggerMoonlightArt();
          if (holdMoonlightActive && mlStarted) rmbHoldFired = true;
          atkPhaseT = (playerPos.attackDur > 0 && playerPos.attackTimer > 0) ? (1.0 - playerPos.attackTimer / playerPos.attackDur) : -1.0;
          curMove = (atkPhaseT >= 0) ? getMoveDef(playerPos.attackStage) : null;
          hCfg = (heavy && curMove) ? HEAVY_SWING_CFG[playerPos.attackStage] : null;
        }
      }

      // Movement along camera yaw (100% manual WASD control)
      computeMoveInput(tmpMove);
      const hasInput = tmpMove.len > 0.07;
      const isDashing = playerPos.dashTimer > 0;
      isAttacking = playerPos.attackTimer > 0;
      const inCleaveBurst = !!(hCfg && atkPhaseT >= hCfg.windupEnd && atkPhaseT <= hCfg.strikeEnd);
      const cancelU = hCfg ? (hCfg.cancelMoveU || hCfg.followEnd) : 0.80;
      const canCancelMove = !!(
        hCfg &&
        !inCleaveBurst &&
        !inHitstop &&
        !playerPos.chargeActive &&
        !playerPos.plungeAirHold &&
        atkPhaseT >= cancelU
      );

      // Recovery move-cancel across ALL 12 moves (including Stage 4 Moonlight Art!)
      if (heavy && hasInput && canCancelMove && !isDashing) {
        clearCombatTransientState();
        isAttacking = false;
        curMove = null;
        hCfg = null;
      }

      // 100% Manual WASD Early-Windup & Charge Steering (smooth yaw adjustment before strike commits)
      if (heavy && isAttacking && !isDashing && !inHitstop && hasInput && (atkPhaseT < 0.22 || playerPos.chargeActive)) {
        const desiredYaw = Math.atan2(tmpMove.x, tmpMove.z);
        let dSteer = desiredYaw - playerPos.targetYaw;
        while (dSteer > Math.PI) dSteer -= TAU;
        while (dSteer < -Math.PI) dSteer += TAU;
        const steerRate = playerPos.chargeActive ? 7.5 : 13.0;
        playerPos.targetYaw += dSteer * (1.0 - Math.exp(-steerRate * dt));
        playerPos.attackDirX = Math.sin(playerPos.targetYaw);
        playerPos.attackDirZ = Math.cos(playerPos.targetYaw);
      }

      let targetVx = 0, targetVz = 0;
      if (isDashing) {
        targetVx = playerPos.dashDirX * DASH_SPEED;
        targetVz = playerPos.dashDirZ * DASH_SPEED;
        playerPos.targetYaw = Math.atan2(playerPos.dashDirX, playerPos.dashDirZ);
      } else if (hasInput) {
        const shapedMag = Math.min(1.0, (tmpMove.len - 0.07) / 0.93);
        const curvedMag = shapedMag * (0.55 + 0.45 * shapedMag);
        // Spin-root vortex attacks allow light manual drift steering while spinning
        const isSpinDrift = !!(curMove && curMove.ikMode === "spin_root");
        const moveScale = isAttacking ? (heavy ? (isSpinDrift ? 0.30 : 0.0) : 0.28) : 1.0;
        targetVx = tmpMove.x * MAX_RUN_SPEED * curvedMag * moveScale;
        targetVz = tmpMove.z * MAX_RUN_SPEED * curvedMag * moveScale;
        if (!isAttacking) {
          playerPos.targetYaw = Math.atan2(tmpMove.x, tmpMove.z);
        }
      }

      const velRate = (targetVx !== 0 || targetVz !== 0) ? (isDashing ? 24.0 : 10.5) : 9.0;
      playerPos.vx = dampVal(playerPos.vx, targetVx, dt, velRate);
      playerPos.vz = dampVal(playerPos.vz, targetVz, dt, velRate);

      // Smooth shortest-angle facing yaw
      let dyaw = playerPos.targetYaw - playerPos.facingYaw;
      while (dyaw > Math.PI) dyaw -= TAU;
      while (dyaw < -Math.PI) dyaw += TAU;
      playerPos.facingYaw += dyaw * (1.0 - Math.exp(-13.5 * dt));

      // Horizontal integration & bell-curve root-motion advance across ALL 12 moves
      playerPos.speed = (playerPos.vx !== 0 || playerPos.vz !== 0) ? Math.hypot(playerPos.vx, playerPos.vz) : 0;
      playerPos.moving = playerPos.speed > 0.12 || hasInput;
      playerPos.sprinting = isDashing || playerPos.speed > 5.0;

      let rootAdv = 0.0;
      if (heavy && isAttacking && !isDashing && !inHitstop && !playerPos.chargeActive && !playerPos.plungeAirHold && hCfg && atkPhaseT >= hCfg.stepStart) {
        const curU = clamp((atkPhaseT - hCfg.stepStart) / Math.max(1e-4, hCfg.stepEnd - hCfg.stepStart), 0.0, 1.0);
        if (curU > playerPos.attackStepPrevU) {
          const _tStep = window.__HEAVY_TUNING__;
          const _stepSc = (_tStep && Number.isFinite(_tStep.stepScale)) ? _tStep.stepScale : 1.0;
          const _effStepDist = (playerPos.attackStepOverrideDist > 0) ? playerPos.attackStepOverrideDist : hCfg.stepDist;
          rootAdv = _effStepDist * _stepSc * (stepBellProgress(curU) - stepBellProgress(playerPos.attackStepPrevU));
          playerPos.attackStepPrevU = curU;
        }
      }
      if (playerPos.speed > 0.02 || rootAdv > 0.0) {
        playerPos.x += playerPos.vx * dt + playerPos.attackDirX * rootAdv;
        playerPos.z += playerPos.vz * dt + playerPos.attackDirZ * rootAdv;

        window.resolveWorldCollisions(playerPos);
        if (wallSys && wallSys.getCount() > 0) {
          wallSys.pushOutOfWalls(playerPos.x, playerPos.z, 0.54, tmpWallOut);
          playerPos.x = tmpWallOut.x;
          playerPos.z = tmpWallOut.z;
        }
        const r = Math.hypot(playerPos.x, playerPos.z);
        const maxR = ARENA_RADIUS - 1.5;
        if (r > maxR) {
          const s = maxR / r;
          playerPos.x *= s;
          playerPos.z *= s;
        }
      }

      // Vertical jump & gravity physics (with Jump Plunge fast dive & landing detonation!)
      if (!playerPos.grounded || playerPos.vy > 0 || playerPos.y > 0) {
        const grav = playerPos.plungeAirHold ? (GRAVITY * 1.65) : GRAVITY;
        playerPos.vy -= grav * dt;
        if (playerPos.plungeAirHold) {
          playerPos.vy = Math.min(playerPos.vy, -15.5);
        }
        playerPos.y = Math.min(MAX_JUMP_H, playerPos.y + playerPos.vy * dt);
        if (playerPos.y <= 0) {
          playerPos.y = 0;
          if (!playerPos.grounded) {
            playerPos.grounded = true;
            playerPos.landTimer = 0.22;
            playerPos.squashY = 0.9;
            playerPos.squashV = -0.95;
            // Jump Plunge Slam ground-contact detonation!
            if (playerPos.plungeAirHold && playerPos.attackStage === 10) {
              playerPos.plungeAirHold = false;
              if (playerPos.attackDur > 0) {
                playerPos.attackTimer = playerPos.attackDur * (1.0 - 0.39);
              }
              addCameraPunch(0.18);
            }
          }
          playerPos.vy = 0;
        }
      }
      playerPos.y = Math.max(0, playerPos.y);

      // Squash & stretch spring (K=135, damp=15.5, clamp [0.8, 1.2])
      const sqAcc = (1.0 - playerPos.squashY) * 135.0 - playerPos.squashV * 15.5;
      playerPos.squashV += sqAcc * dt;
      playerPos.squashY = clamp(playerPos.squashY + playerPos.squashV * dt, 0.8, 1.2);

      // Locomotion smoothing & walk cycle
      const normSpeed = clamp(playerPos.speed / MAX_RUN_SPEED, 0, 1.35);
      playerPos.smoothSpeed = dampVal(playerPos.smoothSpeed, normSpeed, dt, 10.0);
      playerPos.smoothRun = dampVal(playerPos.smoothRun, playerPos.speed > 4.2 ? 1.0 : 0.0, dt, 8.0);
      if (playerPos.grounded && playerPos.speed > 0.02) {
        playerPos.walkCycle += dt * (3.8 + playerPos.speed * 1.48);
      }

      playerPos.swordVisible = (!window.__HIDE_SWORD__) || (playerPos.attackTimer > 0);

      // ---- DYNAMIC ACTION CAMERA CONTROLLER (Per-Move FOV Kick, Distance Pull, Charge Zoom & Shake) ----
      const speedNorm = Math.min(1.0, playerPos.speed / MAX_RUN_SPEED);
      const inAirCombat = !playerPos.grounded && playerPos.y > 0.45;

      let targetDynDist = speedNorm * 0.42;
      let targetFov = BASE_FOV + speedNorm * 3.2;
      let overridePitch = null;
      if (inAirCombat) {
        targetDynDist = 0.85;
        targetFov = playerPos.plungeAirHold ? 44.5 : 43.0;
        overridePitch = playerPos.plungeAirHold ? 0.24 : 0.13;
      } else if (isDashing) {
        targetDynDist = 0.65;
        targetFov = 44.0;
      } else if (isAttacking && curMove) {
        if (playerPos.chargeActive) {
          const cProg = clamp(playerPos.chargeTime / CHARGE_TIER2_SEC, 0.0, 1.0);
          targetDynDist = -0.26 - cProg * 0.16;
          targetFov = BASE_FOV - 2.0 - cProg * 2.2;
        } else {
          const wE = curMove.windupEnd || 0.35;
          const fE = curMove.followEnd || 0.78;
          if (atkPhaseT < wE) {
            const wU = clamp(atkPhaseT / Math.max(0.05, wE), 0.0, 1.0);
            const pull = curMove.heavyImpact ? -0.18 : -0.06;
            targetDynDist = pull * wU;
            targetFov = BASE_FOV + (curMove.heavyImpact ? -1.4 : -0.4) * wU;
          } else if (atkPhaseT <= fE) {
            const bU = clamp((atkPhaseT - wE) / Math.max(0.05, fE - wE), 0.0, 1.0);
            const bell = Math.sin(bU * Math.PI);
            targetDynDist = (curMove.camDistOffset || 0.0) * (0.45 + 0.55 * bell);
            targetFov = BASE_FOV + (curMove.camFovOffset || 1.2) * (0.35 + 0.65 * bell);
          } else {
            const rU = 1.0 - clamp((atkPhaseT - fE) / Math.max(0.05, 1.0 - fE), 0.0, 1.0);
            targetDynDist = (curMove.camDistOffset || 0.0) * 0.35 * rU;
            targetFov = BASE_FOV + (curMove.camFovOffset || 1.0) * 0.25 * rU;
          }
        }
      }

      camState.targetPitch = clamp(camState.targetPitch, CAM_MIN_PITCH, CAM_MAX_PITCH);
      const desiredPitch = overridePitch !== null
        ? clamp(overridePitch, CAM_MIN_PITCH, CAM_MAX_PITCH)
        : camState.targetPitch;

      camState.yaw = dampVal(camState.yaw, camState.targetYaw, dt, 11.5);
      camState.pitch = clamp(dampVal(camState.pitch, desiredPitch, dt, 8.5), CAM_MIN_PITCH, CAM_MAX_PITCH);
      camState.dynDist = dampVal(camState.dynDist, targetDynDist, dt, 6.5);
      camState.distance = dampVal(camState.distance, camState.targetDistance + camState.dynDist, dt, 8.5);

      // Velocity lead (rate 4.8)
      camState.leadX = dampVal(camState.leadX, playerPos.vx * 0.13, dt, 4.8);
      camState.leadZ = dampVal(camState.leadZ, playerPos.vz * 0.13, dt, 4.8);

      // Walkable ground & look target
      const groundY = window.getWalkableSurfaceY(playerPos.x, playerPos.z, playerPos.y);
      playerPos.worldY = groundY + playerPos.y;
      const desiredLookX = playerPos.x + camState.leadX;
      const desiredLookY = groundY + (inAirCombat ? (playerPos.y + 0.98) : (playerPos.y * 0.72 + 0.96));
      const desiredLookZ = playerPos.z + camState.leadZ;

      camState.lookX = dampVal(camState.lookX, desiredLookX, dt, 9.5);
      camState.lookY = dampVal(camState.lookY, desiredLookY, dt, inAirCombat ? 13.0 : 8.0);
      camState.lookZ = dampVal(camState.lookZ, desiredLookZ, dt, 9.5);

      // Dynamic FOV (rate 7.5, synced to CFG.camera.fovDeg for engine projection)
      if (Math.abs(camState.fov - targetFov) > 0.01) {
        camState.fov = dampVal(camState.fov, targetFov, dt, 7.5);
        cCfg.fovDeg = camState.fov;
      } else if (camState.fov !== targetFov || cCfg.fovDeg !== targetFov) {
        camState.fov = targetFov;
        cCfg.fovDeg = targetFov;
      }

      // Zero roll banking
      camState.roll = 0.0;

      // Camera hit shake disabled for crisp, steady combat readability
      const shakeX = 0.0, shakeY = 0.0;
      camState.shakeAmp = 0.0;

      const camRightVecX = Math.cos(camState.yaw);
      const camRightVecZ = -Math.sin(camState.yaw);
      const horizDist = Math.cos(camState.pitch) * camState.distance;
      const vertDist = Math.sin(camState.pitch) * camState.distance;
      const ex = camState.lookX + Math.sin(camState.yaw) * horizDist + camRightVecX * shakeX;
      const ez = camState.lookZ + Math.cos(camState.yaw) * horizDist + camRightVecZ * shakeX;
      const camGroundY = getTerrainHeight(ex, ez);
      const ey = Math.max(camGroundY + 0.72, camState.lookY + vertDist + shakeY);

      camState.eye[0] = ex; camState.eye[1] = ey; camState.eye[2] = ez;
      camState.look[0] = camState.lookX; camState.look[1] = camState.lookY; camState.look[2] = camState.lookZ;

      const fx = camState.look[0] - ex, fy = camState.look[1] - ey, fz = camState.look[2] - ez;
      const fLen = Math.hypot(fx, fy, fz) || 1;
      camState.forward[0] = fx / fLen; camState.forward[1] = fy / fLen; camState.forward[2] = fz / fLen;
    }

    return {
      camState,
      playerPos,
      keys,
      touchStick,
      addCameraPunch,
      triggerJump,
      triggerDash,
      triggerAttack,
      triggerMove,
      triggerMoonlightArt,
      releaseChargedCleave,
      startTouchAttackHold,
      endTouchAttackHold,
      queueAttackInput,
      triggerHitstop,
      isPlayerInvulnerable: isPlayerInvulnerable,
      damagePlayer: damagePlayer,
      ATK_RANGE,
      HEAVY_ATK_DUR,
      HEAVY_SWING_CFG,
      update,
    };
  }


