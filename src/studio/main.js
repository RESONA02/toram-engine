import { Biometrics } from './math-kernel.js';
import { state, studioRefs } from './state.js';
import {
  container, scene, perspCamera, orthoCamera, camTargetY, camLerp, renderer,
  studioGrid, floorShadowMat, floorShadowMesh, charRoot, createFaceTexture, clock
} from './viewport.js';
import { rebuildCharacter } from './character-builder.js';
import { updateLiveSkeletonOverlay, solveTwoBoneIK, applyKinematicsIK, updateHairKinematics } from './skeleton-ik.js';
import { syncFaceDrawerUI } from './face-engine.js';
import { syncHandDrawerUI } from './hand-engine.js';
import { updatePianoPerformance, syncPianoDrawerUI } from './piano-engine.js';
import { refState, refBarEl, syncBuiltinRefImage, resizeViewport } from './controls.js';
import { initAxisGizmo, updateAxisGizmo } from './axis-gizmo.js';
import { applyHandPose, resolveStudioHandPoses } from '../shared/hand-builder.js';

let prevFrameTime = 0;

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  const dt = prevFrameTime > 0 ? Math.min(0.05, Math.max(0.001, t - prevFrameTime)) : 0.016;
  prevFrameTime = t;

  if (state.autoSpin && !studioRefs.isDragging) studioRefs.camTheta += 0.008;

  // Free Camera Keyboard Controls: WASD move horizontally relative to camera, Shift+W fly up, Shift+S fly down
  const k = studioRefs.keys;
  if (k && (k.KeyW || k.KeyA || k.KeyS || k.KeyD)) {
    const shift = !!(k.shift || k.ShiftLeft || k.ShiftRight);
    const moveSpeed = Math.max(0.55, studioRefs.camDist * 0.55) * dt;
    const sinT = Math.sin(studioRefs.camTheta);
    const cosT = Math.cos(studioRefs.camTheta);
    const fwdX = -sinT;
    const fwdZ = -cosT;
    const rightX = cosT;
    const rightZ = -sinT;

    let dx = 0;
    let dy = 0;
    let dz = 0;

    if (k.KeyA) { dx -= rightX; dz -= rightZ; }
    if (k.KeyD) { dx += rightX; dz += rightZ; }

    if (shift) {
      if (k.KeyW) dy += 1;
      if (k.KeyS) dy -= 1;
    } else {
      if (k.KeyW) { dx += fwdX; dz += fwdZ; }
      if (k.KeyS) { dx -= fwdX; dz -= fwdZ; }
    }

    const horizLen = Math.hypot(dx, dz);
    if (horizLen > 0.0001) {
      dx = (dx / horizLen) * moveSpeed;
      dz = (dz / horizLen) * moveSpeed;
    }
    dy *= moveSpeed;

    if (dx !== 0 || dy !== 0 || dz !== 0) {
      camLerp.active = false;
      camLerp.curTarget.x += dx;
      camLerp.curTarget.y = Math.max(-2.0, Math.min(10.0, camLerp.curTarget.y + dy));
      camLerp.curTarget.z += dz;
    }
  }

  // Smooth Auto-Blink every ~2.8-4.4s (supports both 3D R16 Eyes & 2D Sculpt Face)
  if (!state.mannequinMode && state.pose !== 'A-Pose' && state.pose !== 'T-Pose') {
    if (studioRefs.r16EyeGroups.length > 0) {
      const blinkDur = 0.16;
      if (!studioRefs.isBlinking && t >= studioRefs.nextBlinkTime) {
        studioRefs.isBlinking = true;
        window._blinkStart = t;
      }
      if (studioRefs.isBlinking) {
        const p = (t - (window._blinkStart || t)) / blinkDur;
        if (p >= 1.0) {
          studioRefs.isBlinking = false;
          studioRefs.r16EyeGroups.forEach(g => { g.scale.y = 1.0; });
          studioRefs.nextBlinkTime = t + 2.6 + Math.random() * 1.8;
        } else {
          // Smooth sine-bell squeeze (1.0 -> 0.08 -> 1.0)
          const closeAmt = Math.sin(p * Math.PI);
          const sy = Math.max(0.08, 1.0 - closeAmt * 0.92);
          studioRefs.r16EyeGroups.forEach(g => { g.scale.y = sy; });
          studioRefs.r16BrowGroups.forEach(b => { b.grp.position.y = b.baseY - closeAmt * 0.0022; });
        }
      } else if (studioRefs.r16BrowGroups.length > 0) {
        const browFloat = Math.sin(t * 2.0 - 0.4) * 0.0012;
        studioRefs.r16BrowGroups.forEach(b => { b.grp.position.y = b.baseY + browFloat; });
      }
    } else if (studioRefs.faceMeshRef) {
      if (!studioRefs.isBlinking && t > studioRefs.nextBlinkTime) {
        studioRefs.isBlinking = true;
        studioRefs.faceMeshRef.material.map = createFaceTexture(true);
        studioRefs.faceMeshRef.material.needsUpdate = true;
        studioRefs.nextBlinkTime = t + 0.14;
      } else if (studioRefs.isBlinking && t > studioRefs.nextBlinkTime) {
        studioRefs.isBlinking = false;
        studioRefs.faceMeshRef.material.map = createFaceTexture(false);
        studioRefs.faceMeshRef.material.needsUpdate = true;
        studioRefs.nextBlinkTime = t + 2.8 + Math.random() * 1.6;
      }
    }
  }

  // Procedural Motion Clips
  const r = studioRefs.boneRigRef;
  if (r.hips) {
    const poseBaseY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
    // Clean baseline reset each frame so switching poses or exiting IK never leaves stale rotations
    r.hips.position.set(0, poseBaseY, 0);
    r.hips.rotation.set(0, 0, 0);
    if (r.chest) r.chest.rotation.set(0, 0, 0);
    if (r.neck) r.neck.rotation.set(0, 0, 0);
    if (r.head) r.head.rotation.set(0, 0, 0);
    if (r.lElbow) r.lElbow.rotation.set(0, 0, 0);
    if (r.rElbow) r.rElbow.rotation.set(0, 0, 0);
    if (r.lHand) r.lHand.rotation.set(0, 0, 0);
    if (r.rHand) r.rHand.rotation.set(0, 0, 0);
    if (r.lKnee) r.lKnee.rotation.set(0, 0, 0);
    if (r.rKnee) r.rKnee.rotation.set(0, 0, 0);
    if (r.lFoot) r.lFoot.rotation.set(0, 0, 0);
    if (r.rFoot) r.rFoot.rotation.set(0, 0, 0);

    if (state.pose === 'Idle') {
      const baseY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
      const isM = state.bodyType === 'Male';
      const isR16 = state.meshStyle === 'R16';
      const breath = Math.sin(t * 2.0);
      const breathLag = Math.sin(t * 2.0 - 0.55);
      const sway = Math.sin(t * 0.95);
      const armBase = isR16 ? (isM ? 0.10 : 0.15) : (isM ? 0.16 : 0.26);
      const legBase = isR16 ? (isM ? 0.025 : 0.012) : (isM ? 0.04 : 0.015);

      // Grounded weight shift + gentle breathing bounce
      r.hips.position.set(sway * 0.009, baseY + breath * 0.007, 0);
      r.hips.rotation.set(0, sway * 0.025, sway * 0.016);

      // Delayed ribcage breathing + counter-sway
      r.chest.rotation.set(breathLag * 0.028, Math.sin(t * 0.65) * 0.035, -sway * 0.022);

      // Expressive head glance split naturally across Rig_Neck (35%) & Rig_Head (65%)
      const faceDamp = state.faceFocus ? 0.10 : 1.0;
      const hPitch = (0.015 + Math.sin(t * 2.0 - 0.8) * 0.022) * faceDamp;
      const hYaw = (Math.sin(t * 0.62) * 0.095 + Math.sin(t * 0.29) * 0.045) * faceDamp;
      const hRoll = Math.sin(t * 0.82) * 0.038 * faceDamp;
      if (r.neck) r.neck.rotation.set(hPitch * 0.35, hYaw * 0.35, hRoll * 0.35);
      if (r.head) r.head.rotation.set(hPitch * 0.65, hYaw * 0.65, hRoll * 0.65);
      const handDamp = state.handFocus ? 0.12 : 1.0;
      if (r.lHand) r.lHand.rotation.set(Math.sin(t * 2.0 - 1.2) * 0.04 * handDamp, 0, 0.04 * handDamp);
      if (r.rHand) r.rHand.rotation.set(Math.sin(t * 2.0 - 1.2) * 0.04 * handDamp, 0, -0.04 * handDamp);

      // Relaxed arms with follow-through elbow bend
      r.lArm.rotation.set(0.04 + breathLag * 0.028 * handDamp, 0, armBase + Math.sin(t * 2.0 - 0.35) * 0.024 * handDamp);
      r.rArm.rotation.set(0.04 + breathLag * 0.028 * handDamp, 0, -armBase - Math.sin(t * 2.0 - 0.35) * 0.024 * handDamp);
      if (r.lElbow) r.lElbow.rotation.x = -0.15 + Math.sin(t * 2.0 - 0.95) * 0.038 * handDamp;
      if (r.rElbow) r.rElbow.rotation.x = -0.15 + Math.sin(t * 2.0 - 0.95) * 0.038 * handDamp;

      // Subtle knee flex countering hip shift
      const kFlex = 0.025 + Math.max(0, -breath) * 0.022;
      r.lLeg.rotation.set(-kFlex * 0.45, 0, legBase - sway * 0.012);
      r.rLeg.rotation.set(-kFlex * 0.45, 0, -legBase - sway * 0.012);
      if (r.lKnee) r.lKnee.rotation.x = kFlex;
      if (r.rKnee) r.rKnee.rotation.x = kFlex;
      if (r.lFoot) r.lFoot.rotation.set(-kFlex * 0.55, 0, -legBase + sway * 0.012);
      if (r.rFoot) r.rFoot.rotation.set(-kFlex * 0.55, 0, legBase + sway * 0.012);
    } else if (state.pose === 'Static') {
      const baseY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
      const isM = state.bodyType === 'Male';
      const isR16 = state.meshStyle === 'R16';
      const armAng = isR16 ? (isM ? 0.08 : 0.14) : (isM ? 0.165 : 0.285);
      const legAng = isR16 ? (isM ? 0.020 : 0.005) : (isM ? 0.038 : 0.008);
      r.hips.position.set(0, baseY, 0);
      r.hips.rotation.set(0, 0, 0);
      r.chest.rotation.set(0, 0, 0);
      if (r.neck) r.neck.rotation.set(0, 0, 0);
      if (r.head) r.head.rotation.set(0, 0, 0);
      if (r.lHand) r.lHand.rotation.set(0, 0, 0);
      if (r.rHand) r.rHand.rotation.set(0, 0, 0);
      if (r.lFoot) r.lFoot.rotation.set(0, 0, 0);
      if (r.rFoot) r.rFoot.rotation.set(0, 0, 0);
      r.lArm.rotation.set(0, 0, armAng);
      r.rArm.rotation.set(0, 0, -armAng);
      if (r.lElbow) r.lElbow.rotation.x = -0.03;
      if (r.rElbow) r.rElbow.rotation.x = -0.03;
      r.lLeg.rotation.set(0, 0, legAng);
      r.rLeg.rotation.set(0, 0, -legAng);
      if (r.lKnee) r.lKnee.rotation.x = 0;
      if (r.rKnee) r.rKnee.rotation.x = 0;
    } else if (state.pose === 'Walk') {
      const w = t * 5.2;
      const baseY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
      r.hips.position.y = baseY + Math.abs(Math.sin(w)) * 0.032;
      r.chest.rotation.set(0.08, Math.sin(w) * 0.08, 0);
      r.lArm.rotation.set(-Math.sin(w) * 0.52, 0, 0.18);
      r.rArm.rotation.set(Math.sin(w) * 0.52, 0, -0.18);
      if (r.lElbow) r.lElbow.rotation.x = -0.30 - Math.max(0, -Math.sin(w)) * 0.25;
      if (r.rElbow) r.rElbow.rotation.x = -0.30 - Math.max(0, Math.sin(w)) * 0.25;
      r.lLeg.rotation.set(Math.sin(w) * 0.50, 0, 0.04);
      r.rLeg.rotation.set(-Math.sin(w) * 0.50, 0, -0.04);
      if (r.lKnee) r.lKnee.rotation.x = Math.max(0, -Math.sin(w)) * 0.65;
      if (r.rKnee) r.rKnee.rotation.x = Math.max(0, Math.sin(w)) * 0.65;
    } else if (state.pose === 'Attack') {
      const s = Math.sin(t * 4.5);
      const baseY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
      r.hips.position.y = baseY - 0.04 + Math.abs(s) * 0.03;
      r.chest.rotation.set(0.18, s * 0.35, 0);
      r.rArm.rotation.set(-1.1 + s * 0.9, 0, -0.35);
      r.lArm.rotation.set(-0.35, 0, 0.45);
      if (r.rElbow) r.rElbow.rotation.x = -0.45;
      if (r.lElbow) r.lElbow.rotation.x = -0.65;
      r.lLeg.rotation.set(-0.25, 0, 0.15);
      r.rLeg.rotation.set(0.28, 0, -0.15);
      if (r.lKnee) r.lKnee.rotation.x = 0.28;
      if (r.rKnee) r.rKnee.rotation.x = 0.15;
    } else if (state.pose === 'Cast') {
      const baseY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
      r.hips.position.y = baseY + 0.08 + Math.sin(t * 3.0) * 0.04;
      r.chest.rotation.set(-0.08, 0, 0);
      r.lArm.rotation.set(-0.9 + Math.sin(t * 3.0) * 0.12, 0, 0.55);
      r.rArm.rotation.set(-0.9 + Math.sin(t * 3.0) * 0.12, 0, -0.55);
      if (r.lElbow) r.lElbow.rotation.x = -0.35;
      if (r.rElbow) r.rElbow.rotation.x = -0.35;
      r.lLeg.rotation.set(0.18, 0, 0.10);
      r.rLeg.rotation.set(0.32, 0, -0.10);
      if (r.lKnee) r.lKnee.rotation.x = 0.35;
      if (r.rKnee) r.rKnee.rotation.x = 0.45;
    } else if (state.pose === 'A-Pose') {
      r.lArm.rotation.set(0, 0, 0.58);
      r.rArm.rotation.set(0, 0, -0.58);
      r.lLeg.rotation.set(0, 0, 0.12);
      r.rLeg.rotation.set(0, 0, -0.12);
    } else if (state.pose === 'T-Pose') {
      r.lArm.rotation.set(0, 0, 1.48);
      r.rArm.rotation.set(0, 0, -1.48);
      r.lLeg.rotation.set(0, 0, 0.04);
      r.rLeg.rotation.set(0, 0, -0.04);
    }
  }

  if (state.ikTarget && state.ikTarget.enabled && r.rArm && r.lArm) {
    const isL = state.ikTarget.arm === 'L';
    const rootB = isL ? r.lArm : r.rArm;
    const midB = isL ? r.lElbow : r.rElbow;
    const endB = isL ? r.lHand : r.rHand;
    const tArr = state.ikTarget.target;
    if (rootB && midB && endB) {
      solveTwoBoneIK(rootB, midB, endB, new THREE.Vector3(tArr[0], tArr[1], tArr[2]), new THREE.Vector3(isL ? 0.3 : -0.3, -0.15, -1.0).normalize());
    }
  }
  applyKinematicsIK();
  const pianoActive = updatePianoPerformance(dt, t);
  updateHairKinematics(t);
  if (!pianoActive) {
    if (state.handEngine) {
      const he = state.handEngine;
      const cR = he.customR || {};
      const cL = he.mirror ? cR : (he.customL || {});
      if (r.rHand) {
        r.rHand.rotation.x += Number(cR.wristPitch) || 0;
        r.rHand.rotation.y += -(Number(cR.wristTwist) || 0);
      }
      if (r.lHand) {
        r.lHand.rotation.x += Number(cL.wristPitch) || 0;
        r.lHand.rotation.y += (Number(cL.wristTwist) || 0);
      }
    }
    if (studioRefs.handRig) {
      const hPoses = resolveStudioHandPoses(state);
      if (studioRefs.handRig.L) applyHandPose(studioRefs.handRig.L, hPoses.L, dt);
      if (studioRefs.handRig.R) applyHandPose(studioRefs.handRig.R, hPoses.R, dt);
    }
  }
  updateLiveSkeletonOverlay();
  if (camLerp.active) {
    const dTheta = Math.atan2(Math.sin(camLerp.theta - studioRefs.camTheta), Math.cos(camLerp.theta - studioRefs.camTheta));
    studioRefs.camTheta += dTheta * 0.16;
    studioRefs.camPhi += (camLerp.phi - studioRefs.camPhi) * 0.16;
    studioRefs.camDist += (camLerp.dist - studioRefs.camDist) * 0.16;
    camLerp.curTarget.lerp(camLerp.target, 0.16);
    if (
      Math.abs(dTheta) < 0.003 &&
      Math.abs(studioRefs.camPhi - camLerp.phi) < 0.003 &&
      Math.abs(studioRefs.camDist - camLerp.dist) < 0.004 &&
      camLerp.curTarget.distanceTo(camLerp.target) < 0.004
    ) {
      studioRefs.camTheta = camLerp.theta;
      studioRefs.camPhi = camLerp.phi;
      studioRefs.camDist = camLerp.dist;
      camLerp.curTarget.copy(camLerp.target);
      camLerp.active = false;
    }
  }

  if (r.hips) {
    const basePelvisY = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType).landmarksY.pelvisY;
    const lift = Math.max(0, r.hips.position.y - basePelvisY);
    const sScale = Math.max(0.55, 1.0 - lift * 1.8) * state.bodyWidth;
    floorShadowMesh.scale.set(sScale, sScale, 1);
    floorShadowMat.opacity = Math.max(0.35, 1.0 - lift * 2.5);
  }

  // Keep infinite Blender grid plane centered under camera target in world space
  studioGrid.position.x = Math.round(camLerp.curTarget.x / 5) * 5;
  studioGrid.position.z = Math.round(camLerp.curTarget.z / 5) * 5;

  const vw = container.clientWidth || 1;
  const vh = container.clientHeight || 1;

  if (state.camView === 'Quad') {
    const hw = Math.floor(vw / 2);
    const hh = Math.floor(vh / 2);
    const subAspect = hw / Math.max(1, hh);
    perspCamera.aspect = subAspect;
    perspCamera.updateProjectionMatrix();
    const qHalfH = (hw < hh ? 1.25 : 1.05) / studioRefs.orthoZoom;
    orthoCamera.left = -qHalfH * subAspect;
    orthoCamera.right = qHalfH * subAspect;
    orthoCamera.top = qHalfH;
    orthoCamera.bottom = -qHalfH;
    orthoCamera.updateProjectionMatrix();

    renderer.setScissorTest(true);

    // Top-Left: Persp
    renderer.setViewport(0, hh, hw, vh - hh);
    renderer.setScissor(0, hh, hw, vh - hh);
    perspCamera.position.x = camLerp.curTarget.x + studioRefs.camDist * Math.sin(studioRefs.camPhi) * Math.sin(studioRefs.camTheta);
    perspCamera.position.y = camLerp.curTarget.y + studioRefs.camDist * Math.cos(studioRefs.camPhi);
    perspCamera.position.z = camLerp.curTarget.z + studioRefs.camDist * Math.sin(studioRefs.camPhi) * Math.cos(studioRefs.camTheta);
    perspCamera.lookAt(camLerp.curTarget);
    renderer.render(scene, perspCamera);

    // Top-Right: Front
    renderer.setViewport(hw, hh, vw - hw, vh - hh);
    renderer.setScissor(hw, hh, vw - hw, vh - hh);
    orthoCamera.position.set(0, camTargetY, 5.0);
    orthoCamera.up.set(0, 1, 0);
    orthoCamera.lookAt(0, camTargetY, 0);
    renderer.render(scene, orthoCamera);

    // Bottom-Left: Side
    renderer.setViewport(0, 0, hw, hh);
    renderer.setScissor(0, 0, hw, hh);
    orthoCamera.position.set(-5.0, camTargetY, 0);
    orthoCamera.up.set(0, 1, 0);
    orthoCamera.lookAt(0, camTargetY, 0);
    renderer.render(scene, orthoCamera);

    // Bottom-Right: Back
    renderer.setViewport(hw, 0, vw - hw, hh);
    renderer.setScissor(hw, 0, vw - hw, hh);
    orthoCamera.position.set(0, camTargetY, -5.0);
    orthoCamera.up.set(0, 1, 0);
    orthoCamera.lookAt(0, camTargetY, 0);
    renderer.render(scene, orthoCamera);

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, vw, vh);
  } else {
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, vw, vh);
    if (perspCamera.aspect !== vw / vh) {
      perspCamera.aspect = vw / vh;
      perspCamera.updateProjectionMatrix();
    }
    if (state.camView === 'Front') {
      studioRefs.activeCamera = orthoCamera;
      orthoCamera.position.set(camLerp.curTarget.x, camLerp.curTarget.y, camLerp.curTarget.z + 5.0);
      orthoCamera.up.set(0, 1, 0);
      orthoCamera.lookAt(camLerp.curTarget);
    } else if (state.camView === 'Side') {
      studioRefs.activeCamera = orthoCamera;
      orthoCamera.position.set(camLerp.curTarget.x - 5.0, camLerp.curTarget.y, camLerp.curTarget.z);
      orthoCamera.up.set(0, 1, 0);
      orthoCamera.lookAt(camLerp.curTarget);
    } else if (state.camView === 'Back') {
      studioRefs.activeCamera = orthoCamera;
      orthoCamera.position.set(camLerp.curTarget.x, camLerp.curTarget.y, camLerp.curTarget.z - 5.0);
      orthoCamera.up.set(0, 1, 0);
      orthoCamera.lookAt(camLerp.curTarget);
    } else if (state.camView === 'Top') {
      studioRefs.activeCamera = orthoCamera;
      orthoCamera.position.set(camLerp.curTarget.x, camLerp.curTarget.y + 5.5, camLerp.curTarget.z + 0.001);
      orthoCamera.up.set(0, 0, -1);
      orthoCamera.lookAt(camLerp.curTarget);
    } else {
      studioRefs.activeCamera = perspCamera;
      perspCamera.position.x = camLerp.curTarget.x + studioRefs.camDist * Math.sin(studioRefs.camPhi) * Math.sin(studioRefs.camTheta);
      perspCamera.position.y = camLerp.curTarget.y + studioRefs.camDist * Math.cos(studioRefs.camPhi);
      perspCamera.position.z = camLerp.curTarget.z + studioRefs.camDist * Math.sin(studioRefs.camPhi) * Math.cos(studioRefs.camTheta);
      perspCamera.lookAt(camLerp.curTarget);
    }
    renderer.render(scene, studioRefs.activeCamera);
  }
  updateAxisGizmo();
}

// =========================================================


window.addEventListener('load', () => {
  if (window.lucide) lucide.createIcons();
  document.getElementById('bodyTypeLabel').textContent = state.bodyType;
  const gloveLbl = document.getElementById('gloveStyleLabel');
  if (gloveLbl) gloveLbl.textContent = state.gloveStyle;
  const handPoseLbl = document.getElementById('handPoseLabel');
  if (handPoseLbl) handPoseLbl.textContent = state.handPose;
  document.getElementById('btnToggleBase').classList.toggle('is-active', state.mannequinMode);
  document.getElementById('btnToggleCage').classList.toggle('is-active', state.showCage);
  document.getElementById('camViewLabel').textContent = state.camView;
  document.getElementById('btnCycleCamView').classList.toggle('is-active', state.camView !== 'Persp');
  document.getElementById('btnToggleRef').classList.toggle('is-active', refState.open);
  refBarEl.classList.toggle('hidden', !refState.open);
  syncBuiltinRefImage();
  syncFaceDrawerUI();
  syncHandDrawerUI();
  syncPianoDrawerUI();
  initAxisGizmo();
  rebuildCharacter();
  resizeViewport();
  animate();
});
