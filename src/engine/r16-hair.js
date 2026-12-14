import { charRefs } from '../core/state.js';
import { state, charRoot, hairKinState } from './toram-core.js';

// =========================================================================
// R16 5-LAYER SPRING-DAMPER HAIR KINEMATICS
// =========================================================================
const _hkPos = new THREE.Vector3();
const _hkQuat = new THREE.Quaternion();
const _hkInvQuat = new THREE.Quaternion();
const _hkVelWorld = new THREE.Vector3();
const _hkVelLocal = new THREE.Vector3();
const _hkGravLocal = new THREE.Vector3();
const _hkDeltaQuat = new THREE.Quaternion();
const _hkDeltaEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export function updateHairKinematics(t) {
  if (!charRefs.r16HairSprings.length || !charRefs.boneRigRef || !charRefs.boneRigRef.head) return;
  const dt = hairKinState.initialized ? Math.min(0.045, Math.max(0.004, t - hairKinState.prevTime)) : 0.016;
  hairKinState.prevTime = t;

  const isFrozen = (state.pose === 'A-Pose' || state.pose === 'T-Pose' || state.pose === 'Static') && !state.ikMode;
  charRoot.updateMatrixWorld(true);
  charRefs.boneRigRef.head.getWorldPosition(_hkPos);
  charRefs.boneRigRef.head.getWorldQuaternion(_hkQuat);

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

  charRefs.r16HairSprings.forEach((sp, idx) => {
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
