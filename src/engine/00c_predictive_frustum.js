  // ================= engine/00c_predictive_frustum.js =================
  // ================= ENGINE: PREDICTIVE FRUSTUM CULLING & PRE-WARM =================
  // Pure-math WebGPU [0, 1] clip-space predictive frustum classifier.
  // Classifies world-space bounding spheres into:
  //   VIS_HIDDEN  (0) - outside both live and predictive frustums
  //   VIS_PREWARM (1) - outside live frustum, inside motion-predicted look-ahead frustum
  //   VIS_VISIBLE (2) - inside current live camera frustum
  // Zero heap allocations inside per-frame functions.

  const VIS_HIDDEN  = 0;
  const VIS_PREWARM = 1;
  const VIS_VISIBLE = 2;

  const _PF_VELOCITY_SMOOTH_RATE = 14.0;
  const _PF_MAX_DT_FOR_VELOCITY  = 0.25;
  const _PF_MAX_YAW_PRED_RAD     = 0.42;
  const _PF_MAX_PITCH_PRED_RAD   = 0.20;
  const _PF_PREWARM_RADIUS_SCALE = 1.15;
  const _PF_DEG_TO_RAD           = Math.PI / 180.0;

  // Pre-allocated module-scope TypedArrays (zero per-frame heap allocations)
  const _livePlanes = new Float32Array(24);
  const _predPlanes = new Float32Array(24);
  const _predProj   = new Float32Array(16);
  const _predView   = new Float32Array(16);
  const _predVp     = new Float32Array(16);
  const _predEye    = new Float32Array(3);
  const _predTarget = new Float32Array(3);
  const _predUp     = new Float32Array([0, 1, 0]);

  // Previous camera pose & smoothed motion state
  let _pfInitialized = false;
  let _pfPrevPosX = 0;
  let _pfPrevPosY = 0;
  let _pfPrevPosZ = 0;
  let _pfPrevFwdX = 0;
  let _pfPrevFwdY = 0;
  let _pfPrevFwdZ = -1;

  let _pfYawVel   = 0;
  let _pfPitchVel = 0;
  let _pfLinVelX  = 0;
  let _pfLinVelZ  = 0;

  // Reusable stats object returned by getCameraMotionStats()
  const _pfMotionStats = {
    angularSpeed: 0,
    linearSpeed: 0,
    lookAheadSec: 0.14,
    predFov: 60,
  };

  function updatePredictiveFrustum(camEye, camFwd, fovDeg, aspect, near, far, liveVp, dt) {
    // 1. Extract live frustum planes from WebGPU [0, 1] VP matrix
    extractFrustumPlanes(_livePlanes, liveVp);

    // 2. Sample current world-space camera pose (normalized forward)
    const cx = camEye[0];
    const cy = camEye[1];
    const cz = camEye[2];

    let cfx = camFwd[0];
    let cfy = camFwd[1];
    let cfz = camFwd[2];
    const fLen = Math.hypot(cfx, cfy, cfz) || 1.0;
    cfx /= fLen;
    cfy /= fLen;
    cfz /= fLen;

    const currYaw = Math.atan2(-cfx, -cfz);
    const currPitch = Math.asin(clamp(cfy, -1.0, 1.0));

    // 3. Update smoothed yaw, pitch, and horizontal linear velocities
    if (!_pfInitialized || !(dt > 0) || dt > _PF_MAX_DT_FOR_VELOCITY) {
      _pfYawVel = 0;
      _pfPitchVel = 0;
      _pfLinVelX = 0;
      _pfLinVelZ = 0;
      _pfPrevPosX = cx;
      _pfPrevPosY = cy;
      _pfPrevPosZ = cz;
      _pfPrevFwdX = cfx;
      _pfPrevFwdY = cfy;
      _pfPrevFwdZ = cfz;
      _pfInitialized = true;
    } else {
      const invDt = 1.0 / dt;

      const prevYaw = Math.atan2(-_pfPrevFwdX, -_pfPrevFwdZ);
      let dYaw = currYaw - prevYaw;
      if (dYaw > Math.PI) dYaw -= TAU;
      else if (dYaw < -Math.PI) dYaw += TAU;

      const prevPitch = Math.asin(clamp(_pfPrevFwdY, -1.0, 1.0));
      const dPitch = currPitch - prevPitch;

      const instYawVel = dYaw * invDt;
      const instPitchVel = dPitch * invDt;
      const dPosX = cx - _pfPrevPosX;
      const dPosZ = cz - _pfPrevPosZ;

      if (dPosX * dPosX + dPosZ * dPosZ > 100.0) {
        // Camera teleport / cut guard: reset velocity cleanly
        _pfYawVel = 0;
        _pfPitchVel = 0;
        _pfLinVelX = 0;
        _pfLinVelZ = 0;
      } else {
        const instLinVelX = dPosX * invDt;
        const instLinVelZ = dPosZ * invDt;
        const alpha = 1.0 - Math.exp(-dt * _PF_VELOCITY_SMOOTH_RATE);
        _pfYawVel += (instYawVel - _pfYawVel) * alpha;
        _pfPitchVel += (instPitchVel - _pfPitchVel) * alpha;
        _pfLinVelX += (instLinVelX - _pfLinVelX) * alpha;
        _pfLinVelZ += (instLinVelZ - _pfLinVelZ) * alpha;
      }

      _pfPrevPosX = cx;
      _pfPrevPosY = cy;
      _pfPrevPosZ = cz;
      _pfPrevFwdX = cfx;
      _pfPrevFwdY = cfy;
      _pfPrevFwdZ = cfz;
    }

    // 4. Compute motion metrics & dynamic look-ahead horizon
    const angularSpeed = Math.sqrt(_pfYawVel * _pfYawVel + _pfPitchVel * _pfPitchVel);
    const linearSpeed = Math.sqrt(_pfLinVelX * _pfLinVelX + _pfLinVelZ * _pfLinVelZ);
    const lookAheadSec = Math.min(0.32, 0.14 + Math.min(1.0, angularSpeed / 2.4) * 0.18);
    const predFov = Math.min(115, fovDeg * (1.16 + Math.min(0.18, angularSpeed * 0.08)));

    // 5. Build predicted camera pose & matrices
    const linOffX = clamp(_pfLinVelX * lookAheadSec, -6.0, 6.0);
    const linOffZ = clamp(_pfLinVelZ * lookAheadSec, -6.0, 6.0);
    _predEye[0] = cx + linOffX;
    _predEye[1] = cy;
    _predEye[2] = cz + linOffZ;

    const yawDelta = clamp(_pfYawVel * lookAheadSec, -_PF_MAX_YAW_PRED_RAD, _PF_MAX_YAW_PRED_RAD);
    const pitchDelta = clamp(_pfPitchVel * lookAheadSec, -_PF_MAX_PITCH_PRED_RAD, _PF_MAX_PITCH_PRED_RAD);

    const predYaw = currYaw + yawDelta;
    const predPitch = clamp(currPitch + pitchDelta, -1.55, 1.55);
    const cosPredPitch = Math.cos(predPitch);
    const predFwdX = -Math.sin(predYaw) * cosPredPitch;
    const predFwdY = Math.sin(predPitch);
    const predFwdZ = -Math.cos(predYaw) * cosPredPitch;

    _predTarget[0] = _predEye[0] + predFwdX;
    _predTarget[1] = _predEye[1] + predFwdY;
    _predTarget[2] = _predEye[2] + predFwdZ;

    mat4Perspective(_predProj, predFov * _PF_DEG_TO_RAD, aspect, near, far);
    mat4LookAt(_predView, _predEye, _predTarget, _predUp);
    mat4Mul(_predVp, _predProj, _predView);

    // 6. Extract predictive frustum planes
    extractFrustumPlanes(_predPlanes, _predVp);

    // 7. Store motion stats in pre-allocated return object
    _pfMotionStats.angularSpeed = angularSpeed;
    _pfMotionStats.linearSpeed = linearSpeed;
    _pfMotionStats.lookAheadSec = lookAheadSec;
    _pfMotionStats.predFov = predFov;
  }

  function classifyVisibility(x, y, z, radius) {
    if (isSphereInFrustum(_livePlanes, x, y, z, radius)) {
      return VIS_VISIBLE;
    }
    if (isSphereInFrustum(_predPlanes, x, y, z, radius * _PF_PREWARM_RADIUS_SCALE)) {
      return VIS_PREWARM;
    }
    return VIS_HIDDEN;
  }

  function isInLiveFrustum(x, y, z, radius) {
    return isSphereInFrustum(_livePlanes, x, y, z, radius);
  }

  function getCameraMotionStats() {
    return _pfMotionStats;
  }


