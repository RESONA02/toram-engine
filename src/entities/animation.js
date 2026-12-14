import { charRefs, combatState } from '../core/state.js';
import { clock } from '../core/scene.js';
import { charRoot } from '../engine/toram-core.js';
import { updateHairKinematics } from '../engine/r16-hair.js';
import { faceExprCtrl } from './character-loader.js';
import { menuState, playerCrimsonEyes } from '../world/menu-scene.js';
import { updateSwordBladeTrail } from '../vfx/vfx.js';
import { player, rushState, grabState, counterSeq } from './player-state.js';
import { applyHandPose, resolveGameHandPoses } from '../shared/hand-builder.js';

// 11. PROCEDURAL R16 ANIMATION + TORAM ENGINE HAIR KINEMATICS
// =========================================================================
let nextBlinkTime = 1.6;
let blinkStartTime = 0;
let blinkQueuedDouble = false;

export function triggerQuickBlink() {
  if (!charRefs.isBlinking && charRefs.r16EyeGroups.length > 0) {
    charRefs.isBlinking = true;
    blinkStartTime = clock.elapsedTime;
  }
}

export function dampRot(node, tx, ty, tz, dt, speed) {
  if (!node) return;
  const a = 1 - Math.exp(-(speed || 16) * dt);
  node.rotation.x += (tx - node.rotation.x) * a;
  node.rotation.y += (ty - node.rotation.y) * a;
  node.rotation.z += (tz - node.rotation.z) * a;
}

export function dampVal(cur, target, dt, speed) {
  return cur + (target - cur) * (1 - Math.exp(-(speed || 16) * dt));
}

export function updateCharacterAnimation(dt, time) {
  const hasR16 = !!(charRefs.rig.Rig_Leg_L && charRefs.rig.Rig_Leg_R && charRefs.rig.Rig_Arm_L && charRefs.rig.Rig_Arm_R);
  const normSpd = Math.min(1, player.speed / 6.2);
  const runFactor = Math.max(0, Math.min(1, (normSpd - 0.35) / 0.65));
  if (player.landTimer > 0) player.landTimer = Math.max(0, player.landTimer - dt);

  if (player.combatMoodTimer > 0) player.combatMoodTimer = Math.max(0, player.combatMoodTimer - dt);

  // Smoothly compute facial seriousness: 0 = relaxed Idle/Walk, ~0.48 = Running focus, 1.0 = Combat intense!
  const inCombatMood = player.attackTimer > 0 || player.castTimer > 0 || player.combatMoodTimer > 0;
  const targetSerious = inCombatMood ? 1.0 : (runFactor > 0.25 ? 0.48 * Math.min(1, (runFactor - 0.25) / 0.55) : 0.0);
  player.seriousness = dampVal(player.seriousness, targetSerious, dt, inCombatMood ? 12.0 : 6.5);
  const ser = player.seriousness;

  // Swap mouth/face texture cleanly between Relaxed -> Run Focus -> Combat Fierce
  if (faceExprCtrl.mesh) {
    const nextKey = ser >= 0.70 ? 'combat' : (ser >= 0.26 ? 'run' : 'relaxed');
    if (nextKey !== faceExprCtrl.currentKey && faceExprCtrl.textures[nextKey]) {
      faceExprCtrl.currentKey = nextKey;
      faceExprCtrl.mesh.material.map = faceExprCtrl.textures[nextKey];
      faceExprCtrl.mesh.material.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------------
  // A. EXPRESSIVE ANIME AUTO-BLINK + DYNAMIC RUN/COMBAT EXPRESSION
  // ---------------------------------------------------------------------
  const eyeFocusY = 1.0 - ser * 0.14;
  const eyeFocusX = 1.0 + ser * 0.035;
  let blinkCloseAmt = 0.0;

  if (charRefs.r16EyeGroups.length > 0) {
    if (!charRefs.isBlinking && time > nextBlinkTime) {
      charRefs.isBlinking = true;
      blinkStartTime = time;
      blinkQueuedDouble = Math.random() < 0.28;
    }
    if (charRefs.isBlinking) {
      const dur = 0.19;
      const p = (time - blinkStartTime) / dur;
      if (p >= 1.0) {
        charRefs.isBlinking = false;
        if (blinkQueuedDouble) {
          blinkQueuedDouble = false;
          nextBlinkTime = time + 0.14;
        } else {
          nextBlinkTime = time + 2.2 + Math.random() * 2.1;
        }
      } else {
        if (p < 0.32) blinkCloseAmt = Math.sin((p / 0.32) * (Math.PI * 0.5));
        else if (p < 0.52) blinkCloseAmt = 1.0;
        else blinkCloseAmt = Math.cos(((p - 0.52) / 0.48) * (Math.PI * 0.5));
      }
    }
    const sy = Math.max(0.04, (1.0 - blinkCloseAmt * 0.96) * eyeFocusY);
    const sx = (1.0 + blinkCloseAmt * 0.08) * eyeFocusX;
    charRefs.r16EyeGroups.forEach((g) => { g.scale.set(sx, sy, 1.0); });
  }

  if (charRefs.r16BrowGroups.length > 0) {
    const browFloat = Math.sin(time * 2.4 - 0.4) * 0.0014 * (1 - ser * 0.5) + (player.grounded ? 0 : 0.0024);
    const browFurrowY = -ser * 0.0046 - blinkCloseAmt * 0.0044;
    const browFurrowTilt = ser * 0.23; // sgn * +tilt => inward V furrow (\ /)
    charRefs.r16BrowGroups.forEach((b) => {
      b.grp.position.y = b.baseY + browFloat + browFurrowY;
      b.grp.rotation.z = dampVal(b.grp.rotation.z, b.sgn * browFurrowTilt, dt, 14.0);
    });
  }

  // Smooth normalized speed for silky Idle <-> Walk <-> Run blending
  player.animSpeed = dampVal(player.animSpeed, normSpd, dt, 9.5);
  const smoothSpd = player.animSpeed;
  const smoothRun = Math.max(0, Math.min(1, (smoothSpd - 0.30) / 0.70));

  // ---------------------------------------------------------------------
  // B. PLUSH C2-SMOOTH CARTOON SQUASH & STRETCH SPRING ("เด้งดึ๋งแบบนุ่มลื่น")
  // ---------------------------------------------------------------------
  const smoothBounce = 0.5 - 0.5 * Math.cos(player.walkCycle * 2.0);
  let targetSquashY = 1.0;
  if (!player.grounded) {
    targetSquashY = 1.0 + Math.max(-0.025, Math.min(0.04, player.vy * 0.005));
  } else if (player.dashTimer > 0 || rushState.active) {
    targetSquashY = 0.90;
  } else if (smoothSpd > 0.03) {
    targetSquashY = 1.0 + (smoothBounce - 0.48) * (0.095 + 0.055 * smoothRun) * smoothSpd;
  } else {
    targetSquashY = 1.0 + Math.sin(time * 2.2) * 0.012;
  }

  const springK = 135.0;
  const springDamp = 15.5;
  const accY = (targetSquashY - player.squashY) * springK - player.squashVel * springDamp;
  player.squashVel += accY * dt;
  player.squashY = Math.max(0.80, Math.min(1.20, player.squashY + player.squashVel * dt));

  // Volume-preserving inverse XZ scale (squash wider when shorter, slimmer when stretched!)
  const invXZ = 1.0 / Math.sqrt(Math.max(0.5, player.squashY));
  charRoot.scale.set(invXZ, player.squashY, invXZ);

  if (charRefs.combatSword) {
    charRefs.combatSword.visible = counterSeq.active || (grabState.active && grabState.mode === 'sword_clash') || player.attackTimer > 0 || player.comboWindow > 0 || !!(combatState.lockedEnemy && !combatState.lockedEnemy.dead) || player.combatMoodTimer > 0.15;
  }
  if (charRefs.leftChainHook) {
    // Hide dangling wrist hook ONLY when actually launched out on the chain (stays visible during step_dash!)
    const hookLaunched = rushState.active && rushState.phase !== 'step_dash';
    charRefs.leftChainHook.visible = !hookLaunched && !grabState.active;
  }
  if (charRefs.leftArmChains) {
    // Forearm spiral chains remain wrapped tightly around the left arm at all times!
    charRefs.leftArmChains.visible = true;
  }

  // ---------------------------------------------------------------------
  // C. FLUID MULTI-LAYERED ANIME LOCOMOTION & COMBAT RIG ANIMATION
  // ---------------------------------------------------------------------
  if (hasR16) {
    const hips = charRefs.rig.Rig_Hips;
    const chest = charRefs.rig.Rig_Chest;
    const neck = charRefs.rig.Rig_Neck;
    const head = charRefs.rig.Rig_Head;
    const armL = charRefs.rig.Rig_Arm_L;
    const armR = charRefs.rig.Rig_Arm_R;
    const elbowL = charRefs.rig.Rig_Elbow_L;
    const elbowR = charRefs.rig.Rig_Elbow_R;
    const handL = charRefs.rig.Rig_Hand_L;
    const handR = charRefs.rig.Rig_Hand_R;
    const legL = charRefs.rig.Rig_Leg_L;
    const legR = charRefs.rig.Rig_Leg_R;
    const kneeL = charRefs.rig.Rig_Knee_L;
    const kneeR = charRefs.rig.Rig_Knee_R;
    const footL = charRefs.rig.Rig_Foot_L;
    const footR = charRefs.rig.Rig_Foot_R;

    const w = player.walkCycle;
    const sinW = Math.sin(w);
    const cosW = Math.cos(w);
    const bounce = 0.5 - 0.5 * Math.cos(w * 2.0);
    const bounceLag = 0.5 - 0.5 * Math.cos((w - 0.36) * 2.0);
    const breath = Math.sin(time * 2.1);
    const breathLag = Math.sin(time * 2.1 - 0.65);
    const idleSway = Math.sin(time * 0.95);
    const idleMix = 1 - smoothSpd;
    const bank = player.turnRate * (0.14 + 0.08 * smoothRun);

    // Target pose accumulators
    let hipX = 0, hipY = hips && hips.userData.restPos ? hips.userData.restPos.y : 0.60, hipZ = 0;
    let hipRx = 0, hipRy = 0, hipRz = 0;
    let chRx = 0, chRy = 0, chRz = 0;
    let nkRx = 0, nkRy = 0, nkRz = 0;
    let hdRx = 0, hdRy = 0, hdRz = 0;
    let aLRx = 0, aLRy = 0, aLRz = 0.15;
    let aRRx = 0, aRRy = 0, aRRz = -0.15;
    let eLRx = -0.15, eRRx = -0.15;
    let hLRx = 0, hLRz = 0, hRRx = 0, hRRz = 0;
    let lLRx = 0, lLRz = 0.015, lRRx = 0, lRRz = -0.015;
    let kLRx = 0.02, kRRx = 0.02;
    let fLRx = 0, fRRx = 0;
    let targetSpin = 0;

    if (!player.grounded) {
      // --- AIRBORNE: Jump rise vs graceful fall ---
      const rising = player.vy > 0;
      const airBlend = Math.max(-1, Math.min(1, player.vy / 6.5));
      hipY += rising ? 0.035 : -0.02;
      hipRx = rising ? -0.10 : 0.08;
      chRx = rising ? -0.06 : 0.14;
      chRz = -bank * 0.5;
      hdRx = rising ? -0.14 : 0.18;
      hdRz = bank * 0.35;

      // Asymmetric tucked anime jump legs
      lLRx = rising ? -0.68 : -0.32;
      lRRx = rising ? 0.32 : -0.08;
      lLRz = 0.07;
      lRRz = -0.07;
      kLRx = rising ? 1.05 : 0.62;
      kRRx = rising ? 0.45 : 0.38;
      fLRx = 0.35;
      fRRx = 0.25;

      // Expressive arms-out anime jump / fall
      aLRx = rising ? -0.95 : -0.45 - airBlend * 0.3;
      aRRx = rising ? -0.75 : -0.45 - airBlend * 0.3;
      aLRz = rising ? 0.48 : 0.68;
      aRRz = rising ? -0.48 : -0.68;
      eLRx = -0.42;
      eRRx = -0.42;
    } else if (rushState.active && rushState.phase !== 'step_dash') {
      // --- CHAIN HOOK SHOOT / LATCH / HIGH-SPEED GRAPPLE ZIP POSE! ---
      if (rushState.phase === 'shoot' || rushState.phase === 'latch') {
        // Planted athletic aim: left arm thrust straight forward firing the chain hook, right sword cocked back!
        hipY -= 0.08;
        hipRx = 0.14;
        hipRy = 0.42;
        chRx = 0.12;
        chRy = 0.34;
        hdRy = -0.58;
        aLRx = -1.52; aLRy = 0.12; aLRz = 0.10; eLRx = -0.10;
        aRRx = 0.55; aRRy = -0.35; aRRz = -0.58; eRRx = -0.75;
        lLRx = -0.45; kLRx = 0.58; lRRx = 0.36; kRRx = 0.42;
      } else {
        // High-speed ODM-style Grapple Zip: body pulled taut forward behind outstretched left chain arm!
        hipY += 0.06;
        hipRx = 0.38;
        hipRy = 0.28;
        chRx = 0.32;
        chRy = 0.22;
        hdRx = -0.42;
        hdRy = -0.36;
        aLRx = -1.68; aLRy = 0.06; aLRz = 0.06; eLRx = -0.06;
        aRRx = 0.92; aRRy = -0.40; aRRz = -0.68; eRRx = -0.35;
        lLRx = 0.48; kLRx = 0.62; lRRx = 0.72; kRRx = 0.88;
      }
    } else if (player.dashTimer > 0 || (rushState.active && rushState.phase === 'step_dash')) {
      // --- ANIME DASH: Deep aerodynamic forward lean + swept-back arms ---
      hipY -= 0.07;
      hipRx = 0.16;
      chRx = 0.38;
      chRz = -bank * 0.7;
      hdRx = -0.36;
      hdRy = bank * 0.4;
      aLRx = 0.92;
      aRRx = 0.92;
      aLRz = 0.42;
      aRRz = -0.42;
      eLRx = -0.22;
      eRRx = -0.22;
      lLRx = -0.58;
      lRRx = 0.66;
      kLRx = 0.72;
      kRRx = 0.85;
    } else {
      // --- GROUNDED: Seamless Idle <-> Bouncy Cartoon Walk <-> Energetic Anime Run ---
      const landDip = player.landTimer > 0 ? Math.sin((player.landTimer / 0.22) * Math.PI) : 0;

      // Silky cartoon vertical hop + lateral weight transfer
      const hopHeight = (0.046 + 0.036 * smoothRun) * smoothSpd;
      hipY += (bounce * hopHeight - 0.018 * smoothSpd) + breath * 0.009 * idleMix - landDip * 0.060;
      hipX = sinW * (0.006 + 0.003 * smoothRun) * smoothSpd + idleSway * 0.006 * idleMix;

      // Pelvis 3-axis roll + twist + slight forward tilt
      hipRx = (0.05 + 0.09 * smoothRun) * smoothSpd + landDip * 0.11;
      hipRy = sinW * (0.045 + 0.025 * smoothRun) * smoothSpd + idleSway * 0.020 * idleMix;
      hipRz = -sinW * (0.016 + 0.008 * smoothRun) * smoothSpd + idleSway * 0.012 * idleMix - bank * 0.28;

      // Chest counter-twists smoothly against hips + leans forward when running
      chRx = (0.08 + 0.15 * smoothRun) * smoothSpd + breathLag * 0.030 * idleMix + landDip * 0.14;
      chRy = -sinW * (0.055 + 0.030 * smoothRun) * smoothSpd + Math.sin(time * 0.65) * 0.025 * idleMix;
      chRz = sinW * 0.012 * smoothSpd - idleSway * 0.016 * idleMix - bank * 0.24;

      // Head counter-stabilizes + playful anime tilt & bouncy nod + turn look-ahead
      const headBobNod = (bounceLag - 0.5) * 0.10 * smoothSpd;
      nkRx = (-0.04 - 0.06 * smoothRun) * smoothSpd + headBobNod * 0.35;
      nkRy = bank * 0.22;
      hdRx = (-0.04 - 0.05 * smoothRun) * smoothSpd + headBobNod * 0.65 + (0.015 + Math.sin(time * 2.1 - 0.8) * 0.022) * idleMix;
      hdRy = bank * 0.48 + Math.sin(time * 0.60) * 0.080 * idleMix;
      hdRz = sinW * 0.016 * smoothSpd + Math.sin(time * 0.80) * 0.024 * idleMix + bank * 0.14;

      // Legs: C2-smooth raised-cosine knee bend (zero kink/pop at zero crossing!)
      const strideAmp = (0.56 + 0.32 * smoothRun) * smoothSpd;
      const kFlexIdle = (0.022 + (0.5 - 0.5 * breath) * 0.022) * idleMix + landDip * 0.42;
      lLRx = sinW * strideAmp - kFlexIdle * 0.48;
      lRRx = -sinW * strideAmp - kFlexIdle * 0.48;
      lLRz = 0.016 + 0.028 * smoothSpd + landDip * 0.055;
      lRRz = -0.016 - 0.028 * smoothSpd - landDip * 0.055;

      const kneeWaveL = Math.pow(0.5 + 0.5 * Math.sin(w - 0.72), 2.2) * (0.76 + 0.50 * smoothRun) * smoothSpd;
      const kneeWaveR = Math.pow(0.5 - 0.5 * Math.sin(w - 0.72), 2.2) * (0.76 + 0.50 * smoothRun) * smoothSpd;
      kLRx = kFlexIdle + kneeWaveL;
      kRRx = kFlexIdle + kneeWaveR;

      // Smooth foot roll: plantarflex on toe-off, dorsiflex before landing
      const toeOffL = Math.pow(0.5 - 0.5 * sinW, 1.8);
      const toeOffR = Math.pow(0.5 + 0.5 * sinW, 1.8);
      fLRx = (-cosW * 0.24 + toeOffL * 0.22) * smoothSpd - kFlexIdle * 0.45;
      fRRx = (cosW * 0.24 + toeOffR * 0.22) * smoothSpd - kFlexIdle * 0.45;

      // Arms: Energetic bent-elbow anime swing with silky cross-body arc & trailing wrist flick
      const armSwingAmp = (0.60 + 0.34 * smoothRun) * smoothSpd;
      const armOut = 0.16 + 0.055 * smoothSpd + Math.sin(time * 2.1 - 0.35) * 0.026 * idleMix + landDip * 0.26;
      aLRx = -sinW * armSwingAmp + 0.045 * idleMix;
      aRRx = sinW * armSwingAmp + 0.045 * idleMix;
      aLRy = Math.pow(0.5 - 0.5 * sinW, 1.6) * 0.22 * smoothSpd;
      aRRy = -Math.pow(0.5 + 0.5 * sinW, 1.6) * 0.22 * smoothSpd;
      aLRz = armOut + bounce * 0.045 * smoothSpd;
      aRRz = -armOut - bounce * 0.045 * smoothSpd;

      // Smoothly curved elbow pump
      eLRx = -0.15 * idleMix - (0.46 + 0.46 * smoothRun + Math.pow(0.5 - 0.5 * sinW, 1.6) * 0.36) * smoothSpd;
      eRRx = -0.15 * idleMix - (0.46 + 0.46 * smoothRun + Math.pow(0.5 + 0.5 * sinW, 1.6) * 0.36) * smoothSpd;

      // Delayed trailing wrist flick
      hLRx = Math.sin(w - 0.85) * 0.18 * smoothSpd + Math.sin(time * 2.1 - 1.2) * 0.04 * idleMix;
      hRRx = -Math.sin(w - 0.85) * 0.18 * smoothSpd + Math.sin(time * 2.1 - 1.2) * 0.04 * idleMix;
      hLRz = 0.05;
      hRRz = -0.05;
    }

    // --- MENU IMPALED-ON-WALL POSE & CRIMSON-EYE AWAKENING SEQUENCE ---
    if (menuState.mode === 'menu' || menuState.mode === 'awakening') {
      const ap = menuState.mode === 'awakening' ? Math.min(1, menuState.awakeTimer / menuState.awakeDur) : 0;
      const wakeLift = ap > 0 ? Math.min(1, ap / 0.45) : 0;
      const surge = ap > 0.45 ? Math.min(1, (ap - 0.45) / 0.50) : 0;
      hipY += -0.14 * (1 - surge) + surge * 0.04;
      hipRx = 0.20 * (1 - wakeLift) + 0.08 * wakeLift - surge * 0.16;
      chRx = 0.24 * (1 - wakeLift) - 0.10 * wakeLift + surge * 0.18;
      hdRx = 0.58 * (1 - wakeLift) - 0.14 * wakeLift;
      hdRy = 0.18 * (1 - wakeLift) + 0.08 * wakeLift;
      aLRx = 0.16 * (1 - wakeLift) - 0.65 * wakeLift;
      aRRx = 0.16 * (1 - wakeLift) - 0.65 * wakeLift;
      aLRz = 0.14 + wakeLift * 0.22;
      aRRz = -0.14 - wakeLift * 0.22;
      eLRx = -0.22 - wakeLift * 0.68;
      eRRx = -0.22 - wakeLift * 0.68;
      lLRx = -0.22 * (1 - surge); lRRx = -0.14 * (1 - surge);
      kLRx = 0.42 * (1 - surge); kRRx = 0.32 * (1 - surge);
      if (charRefs.r16EyeGroups.length > 0) {
        const openAmt = menuState.mode === 'menu' ? 0.08 : Math.min(1, ap / 0.18);
        charRefs.r16EyeGroups.forEach((g) => { g.scale.set(1.0, Math.max(0.06, openAmt), 1.0); });
      }
      if (typeof playerCrimsonEyes !== 'undefined') {
        const glowAlpha = menuState.mode === 'awakening' ? Math.min(1, ap / 0.22) * (1 - Math.max(0, (ap - 0.85) / 0.15)) : 0;
        playerCrimsonEyes.grp.visible = glowAlpha > 0.01;
        playerCrimsonEyes.coreMat.opacity = glowAlpha;
        playerCrimsonEyes.auraMat.opacity = glowAlpha * 0.92;
      }
      if (charRefs.combatSword) charRefs.combatSword.visible = false;
    } else {
      if (charRefs.combatSword) charRefs.combatSword.visible = true;
      if (typeof playerCrimsonEyes !== 'undefined' && playerCrimsonEyes.grp.visible) {
        playerCrimsonEyes.grp.visible = false;
      }
    }

    // --- FULL-BODY COMBAT STANCE (Kenjutsu Guard + Athletic Footwork when Locked-On / Ready) ---
    const inCombatStance = player.grounded && player.dashTimer <= 0 && !rushState.active && player.attackTimer <= 0 && player.castTimer <= 0
      && (!!(combatState.lockedEnemy && !combatState.lockedEnemy.dead) || player.combatMoodTimer > 0.15);
    let targetSwordPitch = Math.PI * 0.46;

    if (inCombatStance && smoothSpd < 0.22) {
      const stMix = 1.0 - Math.min(1, smoothSpd / 0.22);
      const readyBreath = Math.sin(time * 3.1);
      // Lower athletic stance & 3/4 sideways torso guard with counter-turned head eyeing target
      hipY -= 0.045 * stMix;
      hipRx = 0.08 * stMix;
      hipRy = -0.34 * stMix;
      hipRz = 0.03 * stMix;
      chRx = (0.11 + readyBreath * 0.022) * stMix;
      chRy = -0.18 * stMix;
      chRz = -0.03 * stMix;
      nkRy = 0.18 * stMix;
      hdRx = -0.06 * stMix;
      hdRy = 0.34 * stMix;
      hdRz = 0.02 * stMix;

      // Grounded Fencing / Kenjutsu Footwork: left foot forward, right foot braced back
      lLRx = -0.30 * stMix;
      lLRz = 0.10 * stMix;
      kLRx = (0.36 + readyBreath * 0.03) * stMix;
      fLRx = -0.08 * stMix;

      lRRx = 0.26 * stMix;
      lRRz = -0.14 * stMix;
      kRRx = (0.28 + readyBreath * 0.03) * stMix;
      fRRx = 0.10 * stMix;

      // Authentic Forward Two-Handed Chudan-no-kamae Guard (arms extended cleanly forward, blade clear of head!)
      aRRx = (-0.48 + readyBreath * 0.028) * stMix;
      aRRy = 0.20 * stMix;
      aRRz = -0.26 * stMix;
      eRRx = (-0.42 - readyBreath * 0.030) * stMix;
      hRRx = 0.16 * stMix;
      hRRz = -0.06 * stMix;

      // Left arm reaches across to lock cleanly onto lower hilt below the right hand
      aLRx = (-0.54 + readyBreath * 0.026) * stMix;
      aLRy = -0.46 * stMix;
      aLRz = 0.16 * stMix;
      eLRx = (-0.48 - readyBreath * 0.030) * stMix;
      hLRx = 0.12 * stMix;
      hLRz = 0.10 * stMix;
      targetSwordPitch = Math.PI * 0.56;
    } else if (inCombatStance) {
      // Clean low-forward two-handed carry while moving in combat (zero head/body clipping!)
      const m = 0.68;
      aRRx = aRRx * (1 - m) + (-0.36) * m;
      aRRy = 0.16 * m;
      aRRz = -0.30 * m;
      eRRx = -0.38 * m;
      aLRx = aLRx * (1 - m) + (-0.44) * m;
      aLRy = -0.44 * m;
      aLRz = 0.18 * m;
      eLRx = -0.46 * m;
      targetSwordPitch = Math.PI * 0.60;
    }

    // --- FULL-BODY 6-FORM REAL-WORLD KENJUTSU KATA + DEDICATED 4-HIT ACROBATIC AIR COMBO ---
    if (player.attackTimer > 0) {
      const p = 1 - player.attackTimer / player.attackDuration;
      const smoothStep = (a, b, x) => {
        const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return u * u * (3 - 2 * u);
      };

      if (player.isAirAttack) {
        if (player.airAnimStep === 0) {
          // AIR 1/4: AERIAL CROSS-REAP — Zero-G banking body roll with tucked left knee & wide diagonal reap!
          const ch = smoothStep(0.0, 0.22, p);
          const cut = smoothStep(0.20, 0.72, p);
          const pk = Math.sin(cut * Math.PI);

          hipY += (0.04 * ch + pk * 0.07);
          hipRx = 0.16 + pk * 0.14;
          hipRy = -0.82 * ch + cut * 1.72;
          hipRz = -0.28 * ch + cut * 0.46;
          chRx = 0.12 + cut * 0.22;
          chRy = -0.92 * ch + cut * 2.08;
          chRz = -0.22 * ch + cut * 0.38;
          nkRy = -(hipRy + chRy) * 0.30;
          hdRy = -(hipRy + chRy) * 0.58;
          hdRx = -0.08;

          // Acrobatic mid-air tucked left leg + trailing right leg
          lLRx = -0.68 - pk * 0.16; lLRz = 0.20; kLRx = 1.24; fLRx = 0.28;
          lRRx = 0.32 - cut * 0.26; lRRz = -0.18; kRRx = 0.68 + cut * 0.24; fRRx = 0.22;

          aRRx = -2.48 * ch + cut * 3.52;
          aRRy = -0.64 * ch + cut * 1.48;
          aRRz = -0.82 * ch - pk * 0.86 + cut * 0.56;
          eRRx = -0.68 * ch + cut * 0.54;
          hRRx = -0.42 * ch + cut * 0.90;
          targetSwordPitch = Math.PI * (0.22 + cut * 0.54);
        } else if (player.airAnimStep === 1) {
          // AIR 2/4: INVERTED SKY-CRESCENT — Dramatic mid-air back-arch with swept-forward legs & soaring upward crescent!
          const ch = smoothStep(0.0, 0.22, p);
          const cut = smoothStep(0.20, 0.74, p);
          const pk = Math.sin(cut * Math.PI);

          hipY += (-0.04 * ch + 0.10 * cut + pk * 0.05);
          hipRx = 0.22 * ch - cut * 0.52;
          hipRy = 0.86 * ch - cut * 1.78;
          hipRz = 0.26 * ch - cut * 0.48;
          chRx = 0.26 * ch - cut * 0.58;
          chRy = 0.96 * ch - cut * 2.10;
          chRz = 0.24 * ch - cut * 0.44;
          nkRy = -(hipRy + chRy) * 0.28;
          hdRy = -(hipRy + chRy) * 0.56;
          hdRx = -0.14 * cut;

          // Zero-G swept-forward twin knees during back-arch slash
          lLRx = -0.46 - cut * 0.34; lLRz = 0.22; kLRx = 0.96 + cut * 0.20; fLRx = 0.30;
          lRRx = -0.22 - cut * 0.46; lRRz = -0.20; kRRx = 1.14; fRRx = 0.26;

          aRRx = 1.12 * ch - cut * 3.72;
          aRRy = 0.86 * ch - cut * 1.64;
          aRRz = -0.32 - pk * 1.04 - cut * 0.54;
          eRRx = -0.44 * ch + cut * 0.30;
          hRRx = 0.48 * ch - cut * 0.92;
          targetSwordPitch = Math.PI * (0.74 - cut * 0.50);
        } else if (player.airAnimStep === 2) {
          // AIR 3/4: AERIAL HURRICANE 360° — Tilted full-360° mid-air tornado spin with tight tucked knees!
          const ch = smoothStep(0.0, 0.18, p);
          const sp = smoothStep(0.14, 0.82, p);
          const pk = Math.sin(sp * Math.PI);
          targetSpin = sp * Math.PI * 2;

          hipY += (pk * 0.10);
          hipRx = 0.34 + pk * 0.16;
          hipRy = -0.72 * ch + sp * 1.05;
          hipRz = 0.30 * pk;
          chRx = 0.30 + pk * 0.14;
          chRy = -0.80 * ch + sp * 1.25;
          chRz = 0.22 * pk;
          hdRx = -0.16;

          // Tightly tucked aerodynamic spin posture
          lLRx = -0.76; lLRz = 0.24; kLRx = 1.40; fLRx = 0.35;
          lRRx = -0.48; lRRz = -0.24; kRRx = 1.24; fRRx = 0.32;

          aRRx = -0.32 * ch - pk * 1.12 + sp * 0.16;
          aRRy = -0.92 * ch + sp * 1.85;
          aRRz = -1.10 * ch - pk * 0.58 + sp * 0.50;
          eRRx = -0.26 * ch + sp * 0.16;
          hRRz = -0.72;
          targetSwordPitch = Math.PI * 0.52;
        } else {
          // AIR 4/4: SKY-SPLITTER HELM-BREAKER SLAM — High-arch overhead coil -> Diving meteor vertical cleave!
          const coil = smoothStep(0.0, 0.24, p);
          const slam = smoothStep(0.22, 0.68, p);

          hipY += (0.08 * coil - slam * 0.14);
          hipRx = -0.42 * coil + slam * 0.96;
          hipRy = -0.24 * coil + slam * 0.34;
          chRx = -0.48 * coil + slam * 1.08;
          chRy = -0.26 * coil + slam * 0.36;
          hdRx = -0.30 * coil + slam * 0.28;

          // Legs coil up then whip straight behind during meteor plunge!
          lLRx = -0.42 * coil + slam * 1.06; lLRz = 0.16; kLRx = 1.12 * coil - slam * 0.56; fLRx = 0.32;
          lRRx = -0.28 * coil + slam * 0.92; lRRz = -0.16; kRRx = 1.26 * coil - slam * 0.66; fRRx = 0.30;

          aRRx = -3.18 * coil + slam * 4.18;
          aRRy = -0.16 * coil + slam * 0.26;
          aRRz = -0.18 + slam * 0.12;
          eRRx = -0.54 * coil + slam * 0.44;
          hRRx = -0.48 * coil + slam * 1.02;
          targetSwordPitch = Math.PI * (0.14 + slam * 0.66);
        }
      } else if (player.comboStep === 0) {
        // 1/6 MIGI KESA-GIRI (Wide Blade-Dance): Deep right-back coil -> Heavy 210° flowing diagonal sweep!
        const ch = smoothStep(0.0, 0.26, p);
        const cut = smoothStep(0.24, 0.72, p);
        const pk = Math.sin(cut * Math.PI);

        hipY += (-0.06 * ch - 0.055 * cut + pk * 0.04);
        hipRx = 0.10 + cut * 0.18;
        hipRy = -0.72 * ch + cut * 1.56;
        hipRz = -0.10 * ch + cut * 0.18;
        chRx = 0.06 + cut * 0.28;
        chRy = -0.88 * ch + cut * 1.98;
        chRz = -0.14 * ch + cut * 0.24;
        nkRy = -(hipRy + chRy) * 0.32;
        hdRy = -(hipRy + chRy) * 0.62;
        hdRx = -0.10;

        lRRx = 0.32 * ch - cut * 0.96; lRRz = -0.16; kRRx = 0.34 + cut * 0.48; fRRx = 0.10 - cut * 0.24;
        lLRx = -0.34 * ch + cut * 0.88; lLRz = 0.18; kLRx = 0.42 - cut * 0.14; fLRx = cut * 0.26;

        // Huge wide-arc two-handed diagonal whip with expressive follow-through!
        aRRx = -2.72 * ch + cut * 3.68;
        aRRy = -0.48 * ch + cut * 1.24;
        aRRz = -0.68 * ch - pk * 0.78 + cut * 0.42;
        eRRx = -0.78 * ch + cut * 0.62;
        hRRx = -0.48 * ch + cut * 0.96;
        targetSwordPitch = Math.PI * (0.20 + cut * 0.54);
      } else if (player.comboStep === 1) {
        // 2/6 GYAKU KESA-GIRI (Wide Rising Dance): Deep low-left coil -> Soaring 220° rising diagonal flourish!
        const ch = smoothStep(0.0, 0.24, p);
        const cut = smoothStep(0.22, 0.72, p);
        const pk = Math.sin(cut * Math.PI);

        hipY += (-0.095 * ch + 0.085 * cut + pk * 0.04);
        hipRx = 0.24 * ch - cut * 0.22;
        hipRy = 0.78 * ch - cut * 1.62;
        hipRz = 0.14 * ch - cut * 0.24;
        chRx = 0.30 * ch - cut * 0.38;
        chRy = 0.94 * ch - cut * 2.02;
        chRz = 0.16 * ch - cut * 0.26;
        nkRy = -(hipRy + chRy) * 0.32;
        hdRy = -(hipRy + chRy) * 0.62;
        hdRx = -0.06;

        lLRx = 0.38 * ch - cut * 0.94; lLRz = 0.18; kLRx = 0.56 + cut * 0.18; fLRx = -0.18;
        lRRx = -0.40 * ch + cut * 0.88; lRRz = -0.18; kRRx = 0.58 - cut * 0.30; fRRx = cut * 0.28;

        aRRx = 0.96 * ch - cut * 3.45;
        aRRy = 0.76 * ch - cut * 1.48;
        aRRz = -0.22 - pk * 0.96 - cut * 0.56;
        eRRx = -0.45 * ch + cut * 0.28;
        hRRx = 0.48 * ch - cut * 0.88;
        targetSwordPitch = Math.PI * (0.72 - cut * 0.46);
      } else if (player.comboStep === 2) {
        // 3/6 YOKO-GIRI KENBU SPIN: Graceful 360° Blade-Dance Horizontal Spin-Cleave!
        const ch = smoothStep(0.0, 0.20, p);
        const sp = smoothStep(0.16, 0.80, p);
        const pk = Math.sin(sp * Math.PI);
        targetSpin = sp * Math.PI * 2;

        hipY += (-0.06 * ch + pk * 0.12 - (1 - pk) * 0.03);
        hipRx = 0.16 + pk * 0.10;
        hipRy = -0.65 * ch + sp * 0.95;
        hipRz = -0.12 * pk;
        chRx = 0.16 + pk * 0.14;
        chRy = -0.72 * ch + sp * 1.15;
        hdRx = -0.10;

        lLRx = -0.44 * pk; lLRz = 0.24; kLRx = 0.52;
        lRRx = 0.42 * pk; lRRz = -0.24; kRRx = 0.48;

        // Wide outstretched horizontal blade sweep carving a full 360° glowing halo!
        aRRx = -0.42 * ch - pk * 1.08 + sp * 0.15;
        aRRy = -0.78 * ch + sp * 1.62;
        aRRz = -0.95 * ch - pk * 0.62 + sp * 0.45;
        eRRx = -0.32 * ch + sp * 0.16;
        hRRz = -0.62;
        targetSwordPitch = Math.PI * 0.52;
      } else if (player.comboStep === 3) {
        // 4/6 TSUKI: Deep coiled draw -> Explosive Fumi-komi Piercing Lunge!
        const ch = smoothStep(0.0, 0.24, p);
        const thr = smoothStep(0.22, 0.62, p);
        const rec = smoothStep(0.74, 1.0, p);

        hipY += (-0.05 * ch - 0.08 * thr + 0.04 * rec);
        hipRx = 0.12 + thr * 0.22;
        hipRy = -0.62 * ch + thr * 0.78;
        chRx = 0.14 + thr * 0.28;
        chRy = -0.58 * ch + thr * 0.92;
        nkRy = -(hipRy + chRy) * 0.34;
        hdRy = -(hipRy + chRy) * 0.64;
        hdRx = -0.24 * thr;

        lRRx = -0.28 * ch - thr * 0.78; lRRz = -0.14; kRRx = 0.34 + thr * 0.68; fRRx = -0.22 * thr;
        lLRx = 0.30 * ch + thr * 0.76; lLRz = 0.16; kLRx = 0.30 - thr * 0.24; fLRx = thr * 0.38;

        aRRx = 0.45 * ch - thr * 2.02 + rec * 0.42;
        aRRy = -0.14;
        aRRz = -0.22;
        eRRx = -1.28 * ch + thr * 1.22;
        hRRx = 0.20 * ch - thr * 0.22;
        targetSwordPitch = Math.PI * 0.54;
      } else if (player.comboStep === 4) {
        // 5/6 KIRI-AGE (Soaring Rising Dance): Low sweeping drop -> Towering 220° rising arc!
        const ch = smoothStep(0.0, 0.24, p);
        const rise = smoothStep(0.22, 0.74, p);
        const pk = Math.sin(rise * Math.PI);

        hipY += (-0.11 * ch + 0.13 * rise + pk * 0.05);
        hipRx = 0.26 * ch - rise * 0.34;
        hipRy = 0.42 * ch - rise * 0.68;
        chRx = 0.34 * ch - rise * 0.50;
        chRy = 0.52 * ch - rise * 0.84;
        hdRx = -0.20 * rise;

        lLRx = -0.50 * ch + rise * 0.24; lLRz = 0.16; kLRx = 0.74 * ch - rise * 0.50;
        lRRx = 0.44 * ch - rise * 0.74; lRRz = -0.16; kRRx = 0.64 * ch - rise * 0.36;

        aRRx = 1.05 * ch - rise * 3.72;
        aRRy = 0.38 * ch - rise * 0.52;
        aRRz = -0.26 - pk * 0.48 - rise * 0.24;
        eRRx = -0.30 * ch - rise * 0.12;
        hRRx = 0.42 * ch - rise * 0.78;
        targetSwordPitch = Math.PI * (0.74 - rise * 0.50);
      } else {
        // 6/6 MAKKO-GIRI (Heavy Aerial Vault Cleave): Towering Jodan -> Soaring Leap -> 235° Thunderous Cleave -> Zanshin!
        const jodan = smoothStep(0.0, 0.28, p);
        const leap = Math.sin(smoothStep(0.20, 0.66, p) * Math.PI);
        const cleave = smoothStep(0.32, 0.72, p);

        hipY += (0.05 * jodan + leap * 0.26 - cleave * 0.16);
        hipRx = -0.18 * jodan + cleave * 0.42;
        hipRy = -0.34 * jodan + cleave * 0.52;
        chRx = -0.30 * jodan + cleave * 0.66;
        chRy = -0.32 * jodan + cleave * 0.54;
        hdRx = -0.26 * jodan + cleave * 0.16;

        lRRx = 0.42 * jodan - cleave * 1.12; lRRz = -0.18; kRRx = 0.36 + cleave * 0.62; fRRx = -0.20 * cleave;
        lLRx = -0.46 * jodan + cleave * 1.06; lLRz = 0.18; kLRx = 0.46 - cleave * 0.16; fLRx = cleave * 0.34;

        aRRx = -3.05 * jodan + cleave * 3.92;
        aRRy = -0.18 * jodan + cleave * 0.34;
        aRRz = -0.24 + cleave * 0.16;
        eRRx = -0.58 * jodan + cleave * 0.46;
        hRRx = -0.45 * jodan + cleave * 0.95;
        targetSwordPitch = Math.PI * (0.18 + cleave * 0.58);
      }
    } else if (player.castTimer > 0) {
      // Levitating Astra Nova cast: gather inward -> burst wide open!
      const p = 1 - player.castTimer / 0.52;
      const hover = Math.sin(p * Math.PI);
      const burst = p > 0.42 ? Math.sin(((p - 0.42) / 0.58) * Math.PI) : 0;
      hipY += hover * 0.22;
      chRx = -0.14 * hover;
      hdRx = -0.18 * hover;
      aLRx = p < 0.42 ? -1.35 : -0.85;
      aRRx = p < 0.42 ? -1.35 : -0.85;
      aLRz = p < 0.42 ? 0.22 : 0.95 * burst + 0.35;
      aRRz = p < 0.42 ? -0.22 : -0.95 * burst - 0.35;
      eLRx = p < 0.42 ? -0.85 : -0.22;
      eRRx = p < 0.42 ? -0.85 : -0.22;
      lLRx = 0.18 * hover;
      lRRx = 0.36 * hover;
      kLRx = 0.38 * hover;
      kRRx = 0.58 * hover;
    }

    // Two-Handed Kenjutsu Coupling: lock left hand seamlessly onto the lower sword hilt throughout every attack!
    if (player.attackTimer > 0 && !counterSeq.active && !grabState.active) {
      aLRx = aRRx * 0.94 + 0.06;
      aLRy = -0.62 + aRRy * 0.58;
      aLRz = Math.max(-0.14, 0.14 - Math.abs(aRRz) * 0.32);
      eLRx = Math.min(-0.18, eRRx * 0.92 - 0.10);
      hLRx = hRRx * 0.85;
      hLRz = 0.12;
    }

    if (charRefs.combatSword) {
      charRefs.combatSword.rotation.x = dampVal(charRefs.combatSword.rotation.x, targetSwordPitch, dt, 18);
    }

    // --- CINEMATIC RANDOMIZED ZOMBIE COUNTER EXECUTION CHOREOGRAPHY ---
    if (counterSeq.active) {
      const cp = 1 - counterSeq.timer / counterSeq.dur;
      const ss = (a, b, x) => {
        const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return u * u * (3 - 2 * u);
      };
      if (counterSeq.type === 'boss_parry_break') {
        // BOSS GUARD-BREAK COUNTER (Non-Fatal): Deflect Greatsword (0..0.36) -> Spinning Armor-Breaker Cleave (0.36..0.78) -> Zanshin
        if (cp < 0.36) {
          const s = ss(0.04, 0.28, cp);
          hipY -= 0.08;
          hipRx = 0.14;
          hipRy = 0.45 - 1.10 * s;
          chRy = 0.32 - 0.88 * s;
          aRRx = -0.60 - 1.10 * s; aRRy = 0.78 - 1.60 * s; aRRz = -0.45; eRRx = -0.32;
          aLRx = -0.58; aLRz = 0.52; eLRx = -0.82;
          lLRx = -0.36; kLRx = 0.46; lRRx = 0.30; kRRx = 0.36;
          targetSwordPitch = Math.PI * 0.48;
        } else if (cp < 0.78) {
          const sp = ss(0.36, 0.72, cp);
          targetSpin = sp * Math.PI * 2;
          const arcPeak = Math.sin(sp * Math.PI);
          hipY += 0.14 * arcPeak;
          hipRx = 0.20 * arcPeak;
          chRy = 0.58;
          aRRx = -1.52; aRRy = 0.46; aRRz = -0.92; eRRx = -0.14;
          aLRx = -0.46; aLRz = 0.82; eLRx = -0.62;
          lLRx = -0.26 * arcPeak; kLRx = 0.44 * arcPeak;
          lRRx = 0.24 * arcPeak; kRRx = 0.38 * arcPeak;
          targetSwordPitch = Math.PI * 0.50;
        } else {
          const r = 1 - ss(0.78, 1.0, cp);
          hipY -= 0.08 * r;
          hipRy = 0.45 * r;
          aRRx = -0.42 * r; aRRy = 0.55 * r;
          targetSwordPitch = Math.PI * 0.44;
        }
      } else if (counterSeq.type === 'clash_sever_bisect') {
        // SKELETON CLASH COUNTER: Deflect & Upward-Diagonal Sword-Hand Sever (0..0.38) -> High Hasso Windup & 45° Diagonal Kesa-giri Torso Bisection (0.38..0.84) -> Zanshin
        if (cp < 0.38) {
          const s = ss(0.05, 0.28, cp);
          hipY -= 0.06;
          hipRx = 0.12;
          hipRy = 0.42 - 1.05 * s;
          chRy = 0.30 - 0.85 * s;
          // Crisp upward-right Gyaku-kesa cut right across skeleton's sword wrist!
          aRRx = -0.45 - 1.15 * s; aRRy = 0.72 - 1.55 * s; aRRz = -0.45; eRRx = -0.35;
          aLRx = -0.55; aLRz = 0.48; eLRx = -0.82;
          lLRx = -0.34; kLRx = 0.44; lRRx = 0.28; kRRx = 0.34;
          targetSwordPitch = Math.PI * 0.48;
        } else if (cp < 0.56) {
          // High Jodan / Hasso wind-up over right shoulder preparing diagonal bisection!
          const u = ss(0.38, 0.55, cp);
          hipY += 0.05 * u;
          hipRx = -0.10 * u;
          hipRy = -0.63 - 0.28 * u;
          chRy = -0.42 * u;
          aRRx = -1.60 - 1.05 * u; aRRy = -0.83 + 0.55 * u; aRRz = -0.42; eRRx = -0.65 * u;
          aLRx = -1.85 * u; aLRy = -0.25 * u; aLRz = 0.18; eLRx = -0.75 * u;
          targetSwordPitch = Math.PI * 0.44;
        } else if (cp < 0.84) {
          // Explosive 45° Diagonal Kesa-giri Torso Bisection Cleave!
          const c = ss(0.56, 0.66, cp);
          hipY -= 0.14 * c;
          hipRx = 0.26 * c;
          hipRy = -0.90 + 1.85 * c;
          chRx = 0.24 * c;
          chRy = -0.42 + 1.25 * c;
          aRRx = -2.65 + 2.95 * c; aRRy = -0.28 + 1.35 * c; aRRz = -0.42 + 0.22 * c; eRRx = -0.22;
          aLRx = -1.85 + 2.10 * c; aLRz = 0.35 * c; eLRx = -0.55;
          lLRx = -0.52 * c; kLRx = 0.68 * c; lRRx = 0.36 * c; kRRx = 0.42 * c;
          targetSwordPitch = Math.PI * 0.52;
        } else {
          // Grounded Zanshin finish
          const r = 1 - ss(0.84, 1.0, cp);
          hipY -= 0.10 * r;
          hipRy = 0.65 * r;
          aRRx = 0.25 * r; aRRy = 0.80 * r;
          targetSwordPitch = Math.PI * 0.46;
        }
      } else if (counterSeq.type === 'arm_spin_head') {
        // VARIANT A: Slice Zombie's Arms (0..0.34) -> 360° Spinning Head Decapitation Slash (0.34..0.78) -> Zanshin (0.78..1)
        if (cp < 0.34) {
          const s = ss(0.04, 0.28, cp);
          hipY -= 0.08 * s;
          hipRx = 0.14;
          hipRy = -0.55 + 1.25 * s;
          chRy = -0.35 + 0.95 * s;
          hdRy = -hipRy * 0.45;
          // Crisp horizontal arm-severing slash across chest height
          aRRx = -0.95 + 0.20 * s; aRRy = -1.25 + 2.45 * s; aRRz = -0.55; eRRx = -0.32;
          aLRx = -0.55; aLRz = 0.52; eLRx = -0.85;
          lLRx = -0.35; kLRx = 0.48; lRRx = 0.28; kRRx = 0.36;
          targetSwordPitch = Math.PI * 0.50;
        } else if (cp < 0.78) {
          const sp = ss(0.34, 0.74, cp);
          targetSpin = sp * Math.PI * 2;
          const arcPeak = Math.sin(sp * Math.PI);
          hipY += 0.12 * arcPeak;
          hipRx = 0.18 * arcPeak;
          chRx = 0.14 * arcPeak;
          chRy = 0.55;
          // Extended horizontal head-height spinning cleave!
          aRRx = -1.48; aRRy = 0.42; aRRz = -0.95; eRRx = -0.14;
          aLRx = -0.45; aLRz = 0.85; eLRx = -0.65;
          lLRx = -0.25 * arcPeak; kLRx = 0.45 * arcPeak;
          lRRx = 0.22 * arcPeak; kRRx = 0.38 * arcPeak;
          targetSwordPitch = Math.PI * 0.50;
        } else {
          // Grounded Zanshin finish
          const r = 1 - ss(0.78, 1.0, cp);
          hipY -= 0.06 * r;
          hipRy = 0.32 * r;
          aRRx = -0.58 * r; aRRz = -0.28 * r; eRRx = -0.75 * r;
          aLRx = -0.42 * r; aLRz = 0.38 * r; eLRx = -0.85 * r;
          targetSwordPitch = Math.PI * 0.42;
        }
      } else {
        // VARIANT B: Low Crouching Leg Sweep (0..0.36) -> Overhead Inverted Plunge Stab into Fallen Zombie's Head (0.36..0.84) -> Pull Out
        if (cp < 0.36) {
          const s = ss(0.05, 0.28, cp);
          // Deep crouching Kenjutsu ankle sweep!
          hipY -= 0.26;
          hipRx = 0.28;
          hipRy = -0.75 + 1.55 * s;
          chRx = 0.22;
          chRy = -0.45 + 1.15 * s;
          aRRx = -0.52; aRRy = -1.35 + 2.60 * s; aRRz = -0.68; eRRx = -0.24;
          aLRx = -0.48; aLRz = 0.72; eLRx = -0.75;
          lLRx = -0.72; kLRx = 1.08; lRRx = 0.35; kRRx = 0.65;
          targetSwordPitch = Math.PI * 0.56;
        } else if (cp < 0.56) {
          // Rise up stepping over fallen zombie, raising sword high overhead pointing DOWNWARD!
          const u = ss(0.36, 0.55, cp);
          hipY += -0.26 * (1 - u) + 0.06 * u;
          hipRx = -0.10 * u;
          chRx = -0.18 * u;
          aRRx = -2.75 * u; aRRy = 0.12 * u; aRRz = -0.15 * u; eRRx = -0.35 * u;
          aLRx = -2.45 * u; aLRy = -0.28 * u; aLRz = 0.18 * u; eLRx = -0.55 * u;
          lLRx = -0.22; kLRx = 0.32; lRRx = 0.20; kRRx = 0.26;
          targetSwordPitch = Math.PI * (0.56 + 0.38 * u); // Invert blade downward!
        } else if (cp < 0.84) {
          // Explosive vertical plunge drive STRAIGHT DOWN into the fallen zombie's head!
          const d = ss(0.56, 0.65, cp);
          hipY -= 0.24 * d;
          hipRx = 0.32 * d;
          chRx = 0.38 * d;
          hdRx = 0.34 * d;
          aRRx = -2.75 + 2.05 * d; aRRy = 0.14; aRRz = -0.08; eRRx = -0.25 + 0.15 * d;
          aLRx = -2.45 + 1.85 * d; aLRy = -0.20; aLRz = 0.08; eLRx = -0.35 + 0.20 * d;
          lLRx = -0.62 * d; kLRx = 0.95 * d; lRRx = 0.34 * d; kRRx = 0.55 * d;
          targetSwordPitch = Math.PI * 0.94; // Blade plunging vertically downward!
        } else {
          // Extract blade cleanly & stand up
          const r = 1 - ss(0.84, 1.0, cp);
          hipY -= 0.22 * r;
          chRx = 0.28 * r;
          aRRx = -0.70 * r; eRRx = -0.40 * r;
          targetSwordPitch = Math.PI * (0.46 + 0.45 * r);
        }
      }
    }

    // --- ZOMBIE GRAB STRUGGLE OR SKELETON SWORD-CLASH (TSUBAZERIAI) POSE ---
    if (grabState.active && grabState.mode === 'sword_clash') {
      const push = grabState.pushPulse;
      const adv = (grabState.progress - 0.5) * 0.45;
      const grind = Math.sin(time * 44.0) * 0.045;
      hipY -= 0.09;
      hipRx = 0.14 + adv * 0.35 + push * 0.14;
      hipRy = -0.24 + grind;
      chRx = 0.16 + adv * 0.30 + push * 0.12;
      chRy = -0.18 - grind;
      hdRx = -0.10;
      hdRy = 0.28;
      // Two-handed locked sword guard grinding tightly against skeleton's blade!
      aRRx = -1.18 - push * 0.16 + grind * 1.6; aRRy = 0.38; aRRz = -0.22; eRRx = -0.68 + push * 0.22;
      aLRx = -1.05 - push * 0.14 - grind * 1.4; aLRy = -0.52; aLRz = 0.32; eLRx = -0.78 + push * 0.18;
      lLRx = -0.44; lLRz = 0.14; kLRx = 0.58;
      lRRx = 0.38;  lRRz = -0.14; kRRx = 0.44;
      targetSwordPitch = Math.PI * 0.30 + grind * 1.8;
    } else if (grabState.active) {
      const push = grabState.pushPulse;
      const strain = Math.sin(time * 24.0) * 0.06;
      hipY -= 0.075;
      hipZ -= 0.08 - push * 0.07;
      hipRx = -0.18 + push * 0.20;
      hipRy = strain * 1.4;
      hipRz = strain;
      chRx = -0.26 + push * 0.28;
      chRy = -strain * 1.2;
      hdRx = -0.22 + strain;
      hdRy = Math.sin(time * 16.0) * 0.14;
      // Both hands braced forward pushing against the lunging zombie's chest/arms!
      aLRx = -1.28 - push * 0.22; aLRy = -0.22; aLRz = 0.26;
      aRRx = -1.24 - push * 0.22; aRRy = 0.22;  aRRz = -0.26;
      eLRx = -0.58 + push * 0.36;
      eRRx = -0.54 + push * 0.36;
      // Wide braced athletic footing
      lLRx = -0.36; lLRz = 0.16; kLRx = 0.48;
      lRRx = 0.30;  lRRz = -0.16; kRRx = 0.38;
    }

    // --- DAMAGE REACTION: FULL-BODY FLINCH / STAGGER RECOIL POSE ---
    if (player.hurtTimer > 0) {
      const hMix = Math.min(1, player.hurtTimer / 0.16);
      hipY -= 0.055 * hMix;
      hipZ -= 0.085 * hMix;
      hipRx = -0.22 * hMix;
      hipRy = 0.18 * hMix;
      hipRz = -0.10 * hMix;
      chRx = -0.34 * hMix;
      chRy = 0.24 * hMix;
      chRz = -0.08 * hMix;
      nkRx = -0.16 * hMix;
      hdRx = -0.26 * hMix;
      hdRy = -0.18 * hMix;
      hdRz = 0.14 * hMix;
      // Defensive recoil arms thrown outward
      aLRx = -0.48 * hMix; aLRy = 0.12 * hMix; aLRz = 0.72 * hMix;
      aRRx = -0.44 * hMix; aRRy = -0.12 * hMix; aRRz = -0.72 * hMix;
      eLRx = -0.76 * hMix; eRRx = -0.72 * hMix;
      // Braced knees absorbing knockback
      lLRx = -0.34 * hMix; lLRz = 0.14 * hMix; kLRx = 0.44 * hMix;
      lRRx = 0.22 * hMix;  lRRz = -0.14 * hMix; kRRx = 0.36 * hMix;
    }

    // Hierarchical follow-through damping: core leads, extremities trail like fluid anime animation!
    const kCore = (player.attackTimer > 0 || player.hurtTimer > 0) ? 24 : 14.5;
    const kSpine = player.attackTimer > 0 ? 20 : 11.5;
    const kHead = 9.5;
    const kLimb = player.attackTimer > 0 ? 24 : 13.0;
    const kExtremity = 9.0;

    if (hips) {
      hips.position.x = dampVal(hips.position.x, hipX, dt, kCore);
      hips.position.y = dampVal(hips.position.y, hipY, dt, kCore);
      hips.position.z = dampVal(hips.position.z, hipZ, dt, kCore);
      dampRot(hips, hipRx, hipRy, hipRz, dt, kCore);
    }
    dampRot(chest, chRx, chRy, chRz, dt, kSpine);
    dampRot(neck, nkRx, nkRy, nkRz, dt, kHead);
    dampRot(head, hdRx, hdRy, hdRz, dt, kHead);
    dampRot(armL, aLRx, aLRy, aLRz, dt, kLimb);
    dampRot(armR, aRRx, aRRy, aRRz, dt, kLimb);
    dampRot(elbowL, eLRx, 0, 0, dt, kLimb);
    dampRot(elbowR, eRRx, 0, 0, dt, kLimb);
    dampRot(handL, hLRx, 0, hLRz, dt, kExtremity);
    dampRot(handR, hRRx, 0, hRRz, dt, kExtremity);
    if (charRefs.handRig && (charRefs.handRig.L || charRefs.handRig.R)) {
      const swordVis = !!(charRefs.combatSword && charRefs.combatSword.visible);
      const chainPhase = (rushState.active && rushState.phase !== 'step_dash') ? rushState.phase : null;
      const gPoses = resolveGameHandPoses({
        swordVisible: swordVis,
        twoHandLocked: swordVis && (!chainPhase),
        inCombatStance: !!inCombatStance,
        isAttacking: player.attackTimer > 0 || counterSeq.active,
        chainPhase,
        isDashing: player.dashTimer > 0 || (rushState.active && rushState.phase === 'step_dash'),
        isAirborne: !player.grounded,
        isHurt: player.hurtTimer > 0,
        isClashPush: grabState.active && grabState.mode !== 'sword_clash'
      });
      if (charRefs.handRig.L) applyHandPose(charRefs.handRig.L, gPoses.L, dt);
      if (charRefs.handRig.R) applyHandPose(charRefs.handRig.R, gPoses.R, dt);
    }
    dampRot(legL, lLRx, 0, lLRz, dt, kLimb);
    dampRot(legR, lRRx, 0, lRRz, dt, kLimb);
    dampRot(kneeL, kLRx, 0, 0, dt, kLimb);
    dampRot(kneeR, kRRx, 0, 0, dt, kLimb);
    dampRot(footL, fLRx, 0, -lLRz, dt, kExtremity);
    dampRot(footR, fRRx, 0, -lRRz, dt, kExtremity);

    if (targetSpin > 0) {
      player.spinOffset = targetSpin;
    } else {
      if (player.spinOffset > Math.PI) player.spinOffset -= Math.PI * 2;
      player.spinOffset = dampVal(player.spinOffset, 0, dt, 14);
    }
    charRoot.rotation.y = player.spinOffset;
  } else if (charRoot.children.length > 0) {
    const m = charRoot.children[0];
    const bob = player.grounded ? Math.abs(Math.sin(player.walkCycle)) * 0.08 * normSpd : 0;
    m.position.y = dampVal(m.position.y, bob, dt, 16);
    m.rotation.x = dampVal(m.rotation.x, 0.12 * normSpd + (player.dashTimer > 0 ? 0.28 : 0), dt, 14);
    m.rotation.z = dampVal(m.rotation.z, Math.sin(player.walkCycle) * 0.08 * normSpd - player.turnRate * 0.22, dt, 14);
    if (player.attackTimer > 0) {
      const p = 1 - player.attackTimer / player.attackDuration;
      m.rotation.y = Math.sin(p * Math.PI * 2) * 0.65;
    } else {
      m.rotation.y = dampVal(m.rotation.y, 0, dt, 14);
    }
  }

  if (rushState.cooldown > 0) {
    rushState.cooldown = Math.max(0, rushState.cooldown - dt);
  }
  // Subtle gravity pendulum sway + diegetic cooldown glow for the dangling left-wrist Chain Hook!
  if (charRefs.leftChainHook && charRefs.leftChainHook.visible) {
    const swayX = Math.sin(time * 4.4) * 0.08 + Math.min(0.65, player.speed * 0.085) + (player.attackTimer > 0 ? 0.32 : 0);
    const swayZ = Math.cos(time * 3.6) * 0.09 - player.turnRate * 0.28;
    charRefs.leftChainHook.rotation.x = dampVal(charRefs.leftChainHook.rotation.x, swayX, dt, 10);
    charRefs.leftChainHook.rotation.z = dampVal(charRefs.leftChainHook.rotation.z, swayZ, dt, 10);
    if (charRefs.leftChainHook.userData.coreMat) {
      charRefs.leftChainHook.userData.coreMat.color.setHex(rushState.cooldown > 0 ? 0x3f3f46 : 0xff2ea6);
    }
  }
  // Run exact Toram Engine 5-layer spring-damper hair kinematics
  updateHairKinematics(time);
  // Sample & render 1:1 blade-locked seamless anime slash ribbon directly off the live 3D sword!
  updateSwordBladeTrail(dt, time);
}

