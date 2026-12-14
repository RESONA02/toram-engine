import { state, studioRefs } from './state.js';
import { container, scene, perspCamera, orthoCamera, hairKinState, charRoot, renderer } from './viewport.js';

// 6.5 LIVE 16-BONE SKELETON OVERLAY & 2-BONE ANALYTICAL IK
// =========================================================
export const liveSkelGroup = new THREE.Group();
liveSkelGroup.name = 'LiveSkeletonOverlay_R16';
liveSkelGroup.visible = false;
scene.add(liveSkelGroup);

export const BONE_PAIRS_16 = [
  ['root', 'hips'], ['hips', 'chest'], ['chest', 'neck'], ['neck', 'head'],
  ['chest', 'lArm'], ['lArm', 'lElbow'], ['lElbow', 'lHand'],
  ['chest', 'rArm'], ['rArm', 'rElbow'], ['rElbow', 'rHand'],
  ['hips', 'lLeg'], ['lLeg', 'lKnee'], ['lKnee', 'lFoot'],
  ['hips', 'rLeg'], ['rLeg', 'rKnee'], ['rKnee', 'rFoot']
];
const skelLinePositions = new Float32Array((BONE_PAIRS_16.length + 5) * 2 * 3);
const skelLineGeo = new THREE.BufferGeometry();
skelLineGeo.setAttribute('position', new THREE.BufferAttribute(skelLinePositions, 3));
const skelLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false, transparent: true, opacity: 0.92 });
const skelLines = new THREE.LineSegments(skelLineGeo, skelLineMat);
skelLines.renderOrder = 998;
skelLines.frustumCulled = false;
liveSkelGroup.add(skelLines);

export const JOINT_KEYS_16 = ['root', 'hips', 'chest', 'neck', 'head', 'lArm', 'lElbow', 'lHand', 'rArm', 'rElbow', 'rHand', 'lLeg', 'lKnee', 'lFoot', 'rLeg', 'rKnee', 'rFoot'];
const skelJointMeshes = {};
const coreJointMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, depthTest: false });
const endJointMat = new THREE.MeshBasicMaterial({ color: 0x34d399, depthTest: false });
const jointSphereGeo = new THREE.SphereGeometry(0.017, 10, 10);
JOINT_KEYS_16.forEach((k) => {
  const isEnd = k.endsWith('Hand') || k.endsWith('Foot') || k === 'head';
  const m = new THREE.Mesh(jointSphereGeo, isEnd ? endJointMat : coreJointMat);
  m.renderOrder = 999;
  m.frustumCulled = false;
  liveSkelGroup.add(m);
  skelJointMeshes[k] = m;
});

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vTip = new THREE.Vector3();
export function updateLiveSkeletonOverlay() {
  liveSkelGroup.visible = !!state.showSkeleton;
  if (!state.showSkeleton) return;
  const r = studioRefs.boneRigRef;
  if (!r || !r.hips) return;
  charRoot.updateMatrixWorld(true);

  const posAttr = skelLineGeo.attributes.position;
  let seg = 0;
  const setSeg = (a, b) => {
    posAttr.setXYZ(seg * 2, a.x, a.y, a.z);
    posAttr.setXYZ(seg * 2 + 1, b.x, b.y, b.z);
    seg++;
  };

  BONE_PAIRS_16.forEach(([kA, kB]) => {
    const bA = r[kA] || (kA === 'neck' ? r.chest : null);
    const bB = r[kB] || (kB === 'neck' ? r.head : null);
    if (bA && bB) {
      bA.getWorldPosition(_vA);
      bB.getWorldPosition(_vB);
      setSeg(_vA, _vB);
    }
  });

  const tipDefs = [
    [r.head, new THREE.Vector3(0, 0.24, 0)],
    [r.lHand, new THREE.Vector3(0, -0.09, 0)],
    [r.rHand, new THREE.Vector3(0, -0.09, 0)],
    [r.lFoot, new THREE.Vector3(0, -0.04, 0.12)],
    [r.rFoot, new THREE.Vector3(0, -0.04, 0.12)]
  ];
  tipDefs.forEach(([bone, localOff]) => {
    if (bone) {
      bone.getWorldPosition(_vA);
      _vTip.copy(localOff).applyMatrix4(bone.matrixWorld);
      setSeg(_vA, _vTip);
    }
  });
  skelLineGeo.setDrawRange(0, seg * 2);
  posAttr.needsUpdate = true;

  JOINT_KEYS_16.forEach((k) => {
    const mesh = skelJointMeshes[k];
    const b = r[k];
    if (b) {
      b.getWorldPosition(_vA);
      mesh.position.copy(_vA);
      mesh.visible = true;
    } else {
      mesh.visible = false;
    }
  });
}

// 2-Bone Analytical Law-of-Cosines IK Solver (handles R16 -Y bone rest axis accurately!)
const _ikRootW = new THREE.Vector3();
const _ikMidW = new THREE.Vector3();
const _ikEndW = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikBendDir = new THREE.Vector3();
const _ikMidTarget = new THREE.Vector3();
const _ikParentQuat = new THREE.Quaternion();
const _ikLocalDir = new THREE.Vector3();
const _ikRestDown = new THREE.Vector3(0, -1, 0);
const _ikQ = new THREE.Quaternion();

export function solveTwoBoneIK(rootBone, midBone, endBone, targetWorld, poleDirWorld) {
  if (!rootBone || !midBone || !endBone || !targetWorld) return;
  rootBone.quaternion.identity();
  midBone.quaternion.identity();
  rootBone.parent.updateMatrixWorld(true);

  rootBone.getWorldPosition(_ikRootW);
  midBone.getWorldPosition(_ikMidW);
  endBone.getWorldPosition(_ikEndW);

  const L1 = _ikRootW.distanceTo(_ikMidW);
  const L2 = _ikMidW.distanceTo(_ikEndW);
  if (L1 < 0.001 || L2 < 0.001) return;

  _ikDir.subVectors(targetWorld, _ikRootW);
  let d = _ikDir.length();
  const minD = Math.abs(L1 - L2) + 0.004;
  const maxD = (L1 + L2) - 0.004;
  d = Math.max(minD, Math.min(maxD, d));
  _ikDir.normalize();

  const cosAlpha = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _ikBendDir.copy(poleDirWorld).addScaledVector(_ikDir, -poleDirWorld.dot(_ikDir));
  if (_ikBendDir.lengthSq() < 1e-5) _ikBendDir.set(0, 0, 1);
  _ikBendDir.normalize();

  _ikMidTarget.copy(_ikRootW)
    .addScaledVector(_ikDir, L1 * cosAlpha)
    .addScaledVector(_ikBendDir, L1 * sinAlpha);

  rootBone.parent.getWorldQuaternion(_ikParentQuat);
  _ikLocalDir.subVectors(_ikMidTarget, _ikRootW).normalize().applyQuaternion(_ikParentQuat.clone().invert());
  _ikQ.setFromUnitVectors(_ikRestDown, _ikLocalDir);
  rootBone.quaternion.copy(_ikQ);
  rootBone.updateMatrixWorld(true);

  midBone.getWorldPosition(_ikMidW);
  rootBone.getWorldQuaternion(_ikParentQuat);
  _ikLocalDir.subVectors(targetWorld, _ikMidW).normalize().applyQuaternion(_ikParentQuat.clone().invert());
  _ikQ.setFromUnitVectors(_ikRestDown, _ikLocalDir);
  midBone.quaternion.copy(_ikQ);
  midBone.updateMatrixWorld(true);
}

export function solveLookAtIK(neckBone, headBone, targetWorld) {
  if (!headBone || !targetWorld) return;
  const refBone = neckBone || headBone;
  refBone.parent.updateMatrixWorld(true);
  refBone.getWorldPosition(_ikRootW);
  refBone.parent.getWorldQuaternion(_ikParentQuat);
  _ikLocalDir.subVectors(targetWorld, _ikRootW).normalize().applyQuaternion(_ikParentQuat.clone().invert());
  const yaw = Math.max(-0.95, Math.min(0.95, Math.atan2(_ikLocalDir.x, Math.max(0.05, _ikLocalDir.z))));
  const pitch = Math.max(-0.62, Math.min(0.55, -Math.asin(Math.max(-1, Math.min(1, _ikLocalDir.y)))));
  if (neckBone) {
    neckBone.rotation.set(pitch * 0.42, yaw * 0.42, 0);
    headBone.rotation.set(pitch * 0.58, yaw * 0.58, 0);
  } else {
    headBone.rotation.set(pitch, yaw, 0);
  }
}

// Interactive 3D Draggable IK Handles (Mouse & Touch)
export const ikHandleGroup = new THREE.Group();
ikHandleGroup.name = 'IKControlHandles_R16';
ikHandleGroup.visible = false;
scene.add(ikHandleGroup);

export const IK_HANDLE_SPECS = [
  { key: 'Hand_L', color: 0x38bdf8, radius: 0.042 },
  { key: 'Hand_R', color: 0x34d399, radius: 0.042 },
  { key: 'Foot_L', color: 0xfbbf24, radius: 0.046 },
  { key: 'Foot_R', color: 0xfb7185, radius: 0.046 },
  { key: 'LookAt', color: 0xa78bfa, radius: 0.038 }
];
export const ikHandleMeshes = {};
export const ikPickList = [];

IK_HANDLE_SPECS.forEach((spec) => {
  const grp = new THREE.Group();
  grp.name = `IKHandle_${spec.key}`;
  const hitGeo = new THREE.SphereGeometry(spec.radius * 1.45, 12, 12);
  const hitMat = new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.24, depthTest: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.userData.ikKey = spec.key;
  hitMesh.renderOrder = 1001;
  grp.add(hitMesh);

  const coreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(spec.radius * 0.52, 12, 12),
    new THREE.MeshBasicMaterial({ color: spec.color, depthTest: false })
  );
  coreMesh.userData.ikKey = spec.key;
  coreMesh.renderOrder = 1002;
  grp.add(coreMesh);

  const ringMesh = new THREE.Mesh(
    new THREE.TorusGeometry(spec.radius * 1.05, 0.005, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false })
  );
  ringMesh.renderOrder = 1002;
  grp.add(ringMesh);

  ikHandleGroup.add(grp);
  ikHandleMeshes[spec.key] = grp;
  ikPickList.push(hitMesh, coreMesh);
});

export function syncIKHandlesToRig(forceReset = true) {
  const r = studioRefs.boneRigRef;
  if (!r || !r.hips) return;
  charRoot.updateMatrixWorld(true);
  const setHandle = (key, bone, offsetVec = null) => {
    if (!bone) return;
    if (!forceReset && state.ikHandles[key]) {
      const p = state.ikHandles[key];
      ikHandleMeshes[key].position.set(p[0], p[1], p[2]);
      return;
    }
    bone.getWorldPosition(_vA);
    if (offsetVec) _vA.add(offsetVec);
    ikHandleMeshes[key].position.copy(_vA);
    state.ikHandles[key] = [_vA.x, _vA.y, _vA.z];
  };
  setHandle('Hand_L', r.lHand || r.lElbow);
  setHandle('Hand_R', r.rHand || r.rElbow);
  setHandle('Foot_L', r.lFoot || r.lKnee);
  setHandle('Foot_R', r.rFoot || r.rKnee);
  setHandle('LookAt', r.head, new THREE.Vector3(0, 0.06, 0.55));
}

const ikRaycaster = new THREE.Raycaster();
const ikPointer = new THREE.Vector2();
const ikDragPlane = new THREE.Plane();
const ikHitPoint = new THREE.Vector3();

function getActiveCameraForPick() {
  return state.camView === 'Persp' ? camera : orthoCamera;
}

function updatePointerNDC(ev) {
  const rect = renderer.domElement.getBoundingClientRect();
  ikPointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  ikPointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
}

renderer.domElement.addEventListener('pointerdown', (ev) => {
  if (!state.ikMode) return;
  updatePointerNDC(ev);
  const cam = getActiveCameraForPick();
  ikRaycaster.setFromCamera(ikPointer, cam);
  const hits = ikRaycaster.intersectObjects(ikPickList, false);
  if (hits.length > 0) {
    studioRefs.activeIKKey = hits[0].object.userData.ikKey;
    const hPos = ikHandleMeshes[studioRefs.activeIKKey].position;
    const camDir = new THREE.Vector3();
    cam.getWorldDirection(camDir);
    ikDragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), hPos);
    controls.enabled = false;
    renderer.domElement.style.cursor = 'grabbing';
    ev.stopPropagation();
  }
});

window.addEventListener('pointermove', (ev) => {
  if (!studioRefs.activeIKKey || !state.ikMode) return;
  updatePointerNDC(ev);
  const cam = getActiveCameraForPick();
  ikRaycaster.setFromCamera(ikPointer, cam);
  if (ikRaycaster.ray.intersectPlane(ikDragPlane, ikHitPoint)) {
    if (studioRefs.activeIKKey.startsWith('Foot_') && ikHitPoint.y < 0.04) ikHitPoint.y = 0.04;
    ikHandleMeshes[studioRefs.activeIKKey].position.copy(ikHitPoint);
    state.ikHandles[studioRefs.activeIKKey] = [ikHitPoint.x, ikHitPoint.y, ikHitPoint.z];
  }
});

const releaseIKDrag = () => {
  if (!studioRefs.activeIKKey) return;
  studioRefs.activeIKKey = null;
  controls.enabled = true;
  renderer.domElement.style.cursor = '';
};
window.addEventListener('pointerup', releaseIKDrag);
window.addEventListener('pointercancel', releaseIKDrag);

export function applyKinematicsIK() {
  ikHandleGroup.visible = !!state.ikMode;
  if (!state.ikMode) return;
  const r = studioRefs.boneRigRef;
  if (!r || !r.hips) return;

  const cam = getActiveCameraForPick();
  Object.values(ikHandleMeshes).forEach((grp) => {
    if (grp.children[2]) grp.children[2].quaternion.copy(cam.quaternion);
  });

  const hipsQuat = new THREE.Quaternion();
  r.hips.getWorldQuaternion(hipsQuat);
  const elbowPoleL = new THREE.Vector3(0.32, -0.15, -1.0).normalize().applyQuaternion(hipsQuat);
  const elbowPoleR = new THREE.Vector3(-0.32, -0.15, -1.0).normalize().applyQuaternion(hipsQuat);
  const kneePole = new THREE.Vector3(0, 0.05, 1.0).normalize().applyQuaternion(hipsQuat);

  if (state.ikHandles.Hand_L && r.lArm && r.lElbow && r.lHand) {
    const p = state.ikHandles.Hand_L;
    solveTwoBoneIK(r.lArm, r.lElbow, r.lHand, new THREE.Vector3(p[0], p[1], p[2]), elbowPoleL);
  }
  if (state.ikHandles.Hand_R && r.rArm && r.rElbow && r.rHand) {
    const p = state.ikHandles.Hand_R;
    solveTwoBoneIK(r.rArm, r.rElbow, r.rHand, new THREE.Vector3(p[0], p[1], p[2]), elbowPoleR);
  }
  const rootYawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), charRoot.rotation.y);
  if (state.ikHandles.Foot_L && r.lLeg && r.lKnee && r.lFoot) {
    const p = state.ikHandles.Foot_L;
    solveTwoBoneIK(r.lLeg, r.lKnee, r.lFoot, new THREE.Vector3(p[0], p[1], p[2]), kneePole);
    const kq = new THREE.Quaternion();
    r.lKnee.getWorldQuaternion(kq);
    r.lFoot.quaternion.copy(kq.invert().multiply(rootYawQuat));
  }
  if (state.ikHandles.Foot_R && r.rLeg && r.rKnee && r.rFoot) {
    const p = state.ikHandles.Foot_R;
    solveTwoBoneIK(r.rLeg, r.rKnee, r.rFoot, new THREE.Vector3(p[0], p[1], p[2]), kneePole);
    const kq = new THREE.Quaternion();
    r.rKnee.getWorldQuaternion(kq);
    r.rFoot.quaternion.copy(kq.invert().multiply(rootYawQuat));
  }
  if (state.ikHandles.LookAt && r.head) {
    const p = state.ikHandles.LookAt;
    solveLookAtIK(r.neck, r.head, new THREE.Vector3(p[0], p[1], p[2]));
  }
}

// Secondary Spring-Damper Kinematic Hair Physics driven by Rig_Head linear/angular motion + gravity
const _hkPos = new THREE.Vector3();
const _hkQuat = new THREE.Quaternion();
const _hkInvQuat = new THREE.Quaternion();
const _hkVelWorld = new THREE.Vector3();
const _hkVelLocal = new THREE.Vector3();
const _hkGravLocal = new THREE.Vector3();
const _hkDeltaQuat = new THREE.Quaternion();
const _hkDeltaEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export function updateHairKinematics(t) {
  if (!studioRefs.r16HairSprings.length || !studioRefs.boneRigRef || !studioRefs.boneRigRef.head) return;
  const dt = hairKinState.initialized ? Math.min(0.045, Math.max(0.004, t - hairKinState.prevTime)) : 0.016;
  hairKinState.prevTime = t;

  const isFrozen = (state.pose === 'A-Pose' || state.pose === 'T-Pose' || state.pose === 'Static') && !state.ikMode;
  charRoot.updateMatrixWorld(true);
  studioRefs.boneRigRef.head.getWorldPosition(_hkPos);
  studioRefs.boneRigRef.head.getWorldQuaternion(_hkQuat);

  if (!hairKinState.initialized) {
    hairKinState.prevHeadPos.copy(_hkPos);
    hairKinState.prevHeadQuat.copy(_hkQuat);
    hairKinState.initialized = true;
    return;
  }

  // Linear & angular head velocity in head-local coordinates
  _hkVelWorld.subVectors(_hkPos, hairKinState.prevHeadPos).divideScalar(dt);
  _hkInvQuat.copy(_hkQuat).invert();
  _hkVelLocal.copy(_hkVelWorld).applyQuaternion(_hkInvQuat);

  _hkDeltaQuat.copy(hairKinState.prevHeadQuat).invert().multiply(_hkQuat);
  _hkDeltaEuler.setFromQuaternion(_hkDeltaQuat, 'YXZ');
  const angPitchVel = Math.max(-4, Math.min(4, _hkDeltaEuler.x / dt));
  const angYawVel = Math.max(-4, Math.min(4, _hkDeltaEuler.y / dt));
  const angRollVel = Math.max(-4, Math.min(4, _hkDeltaEuler.z / dt));

  // World gravity direction transformed into head-local space
  _hkGravLocal.set(0, -1, 0).applyQuaternion(_hkInvQuat);

  hairKinState.prevHeadPos.copy(_hkPos);
  hairKinState.prevHeadQuat.copy(_hkQuat);

  // Clamp linear velocity spikes (e.g. instant pose switch) so hair never explodes
  const vxLoc = Math.max(-2.2, Math.min(2.2, _hkVelLocal.x));
  const vyLoc = Math.max(-2.2, Math.min(2.2, _hkVelLocal.y));
  const vzLoc = Math.max(-2.2, Math.min(2.2, _hkVelLocal.z));

  studioRefs.r16HairSprings.forEach((sp, idx) => {
    let targetX = 0;
    let targetZ = 0;
    if (!isFrozen) {
      const phase = t * 2.2 + idx * 0.9;
      const microWindX = Math.sin(phase) * sp.breeze;
      const microWindZ = Math.cos(phase * 0.85) * sp.breeze * 0.8;
      // Inertia trails opposite to linear/angular motion + gentle vertical bounce + gravity follow
      targetX = (-vzLoc * 0.22 + Math.abs(vyLoc) * 0.16) * sp.linGain
        + (-angPitchVel * 0.12 + Math.abs(angYawVel) * 0.04) * sp.angGain
        + (_hkGravLocal.z * sp.gravGain)
        + microWindX;
      targetZ = (vxLoc * 0.24) * sp.linGain
        + (-angYawVel * 0.14 - angRollVel * 0.12) * sp.angGain
        + (-_hkGravLocal.x * sp.gravGain)
        + microWindZ;
      targetX = Math.max(sp.minRx, Math.min(sp.maxRx, targetX));
      targetZ = Math.max(-sp.maxRz, Math.min(sp.maxRz, targetZ));
    }

    // Critically-damped 2nd-order spring integration
    sp.vx += (targetX - sp.rx) * sp.stiffness * dt;
    sp.vz += (targetZ - sp.rz) * sp.stiffness * dt;
    const damp = Math.exp(-sp.damping * dt);
    sp.vx *= damp;
    sp.vz *= damp;
    sp.rx = Math.max(sp.minRx, Math.min(sp.maxRx, sp.rx + sp.vx * dt));
    sp.rz = Math.max(-sp.maxRz, Math.min(sp.maxRz, sp.rz + sp.vz * dt));

    sp.grp.rotation.x = sp.rx;
    sp.grp.rotation.z = sp.rz;
  });
}

