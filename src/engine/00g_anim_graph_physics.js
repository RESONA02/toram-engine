  // ================= engine/00g_anim_graph_physics.js =================
  // ================= ENGINE: HEADLESS ANIMATION GRAPH + ACTIVE PD-TORQUE PHYSICS RIG =================
  // Pure JS, zero-allocation hot loops, zero DOM / WebGPU dependencies.
  // Runs identically in Node.js headless simulations and inside the bundled browser IIFE.

  const ANIM_GRAPH_CHANNELS = Object.freeze([
    "hipX", "hipY", "hipZ", "hipRx", "hipRy", "hipRz",
    "chRx", "chRy", "chRz", "nkRx", "nkRy", "nkRz", "hdRx", "hdRy", "hdRz",
    "aLRx", "aLRy", "aLRz", "aRRx", "aRRy", "aRRz",
    "eLRx", "eRRx", "hLRx", "hLRz", "hRRx", "hRRz",
    "lLRx", "lLRz", "lRRx", "lRRz", "kLRx", "kRRx",
    "fLRx", "fLRz", "fRRx", "fRRz",
    "swordPitch", "swordRoll", "swordPitchL", "swordRollL",
  ]);
  const ANIM_GRAPH_CH_COUNT = ANIM_GRAPH_CHANNELS.length;

  // Upper-body mask indices (indices 6..26 and 37..40) for layered upper-body blending
  const ANIM_UPPER_MASK = new Uint8Array(ANIM_GRAPH_CH_COUNT);
  for (let _mi = 0; _mi < ANIM_GRAPH_CH_COUNT; _mi++) {
    if ((_mi >= 6 && _mi <= 26) || _mi >= 37) ANIM_UPPER_MASK[_mi] = 1;
  }

  function _agClamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function _agWrapAngle(a) {
    if (!Number.isFinite(a)) return 0.0;
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2.0;
    while (r < -Math.PI) r += Math.PI * 2.0;
    return r;
  }

  function _agReadChannel(pose, key, fallback) {
    if (!pose) return fallback;
    const v = pose[key];
    if (Number.isFinite(v)) return v;
    if (key === "swordPitchL") {
      const sp = Number.isFinite(pose.swordPitch) ? pose.swordPitch : Math.PI * 0.46;
      return sp * 0.96;
    }
    if (key === "swordRollL") {
      return Number.isFinite(pose.swordRoll) ? -pose.swordRoll : 0.0;
    }
    return fallback;
  }

  function animGraphCopyPose(src, dst) {
    for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) {
      const k = ANIM_GRAPH_CHANNELS[i];
      dst[k] = _agReadChannel(src, k, 0.0);
    }
    dst.spin = Number.isFinite(src && src.spin) ? src.spin : 0.0;
    dst.flipPitch = Number.isFinite(src && src.flipPitch) ? src.flipPitch : 0.0;
    dst.leapY = Number.isFinite(src && src.leapY) ? src.leapY : 0.0;
    return dst;
  }

  function animGraphBlendPose(a, b, alpha, out) {
    const t = _agClamp(alpha, 0.0, 1.0);
    const inv = 1.0 - t;
    for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) {
      const k = ANIM_GRAPH_CHANNELS[i];
      out[k] = _agReadChannel(a, k, 0.0) * inv + _agReadChannel(b, k, 0.0) * t;
    }
    out.spin = (Number.isFinite(a && a.spin) ? a.spin : 0.0) * inv + (Number.isFinite(b && b.spin) ? b.spin : 0.0) * t;
    out.flipPitch = (Number.isFinite(a && a.flipPitch) ? a.flipPitch : 0.0) * inv + (Number.isFinite(b && b.flipPitch) ? b.flipPitch : 0.0) * t;
    out.leapY = (Number.isFinite(a && a.leapY) ? a.leapY : 0.0) * inv + (Number.isFinite(b && b.leapY) ? b.leapY : 0.0) * t;
    return out;
  }

  function animGraphBlendUpperMasked(base, upper, upperWeight, out) {
    const w = _agClamp(upperWeight, 0.0, 1.0);
    const inv = 1.0 - w;
    for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) {
      const k = ANIM_GRAPH_CHANNELS[i];
      const bv = _agReadChannel(base, k, 0.0);
      out[k] = ANIM_UPPER_MASK[i] ? (bv * inv + _agReadChannel(upper, k, 0.0) * w) : bv;
    }
    return out;
  }

  // =========================================================================
  // 1) ACTIVE PD-TORQUE + KINETIC-CHAIN INERTIAL PHYSICS RIG (24 CHANNELS)
  // =========================================================================
  // Drives joint angles toward keyframe targets via physical rotational inertia,
  // PD muscle torque, parent angular-acceleration whip coupling, centrifugal lean,
  // vestibular head stabilization, dual-blade impact recoil, and keyframe fidelity clamps.
  //
  // Phase codes:
  //   0 = locomotion / idle (stiff, clean guard settle)
  //   1 = windup (elastic coil, visible tension lag)
  //   2 = strike (high-torque whip snap on strike plane)
  //   3 = follow / recover (blade-mass carry-through overshoot & smooth settle)
  const _PHYS_SPEC = Object.freeze([
    // [key,           kp,    kd,   inertia, parentIdx, couple, maxOffset]
    // Spine & Head (0..7)
    ["hipRx",         240.0, 26.0, 1.35,    -1,         0.00,   0.14], // 0
    ["hipRy",         260.0, 27.0, 1.45,    -1,         0.00,   0.16], // 1
    ["hipRz",         230.0, 25.0, 1.30,    -1,         0.00,   0.14], // 2
    ["chRx",          230.0, 24.0, 1.15,     0,         0.16,   0.16], // 3
    ["chRy",          250.0, 24.5, 1.20,     1,         0.20,   0.18], // 4
    ["chRz",          220.0, 23.0, 1.10,     2,         0.15,   0.16], // 5
    ["hdRx",          190.0, 21.0, 0.72,     3,         0.18,   0.14], // 6
    ["hdRy",          185.0, 20.5, 0.70,     4,         0.26,   0.18], // 7 (vestibular lag)
    // Right Kinetic Chain: Shoulder -> Elbow -> Wrist -> Elucidator (8..15)
    ["aRRx",          270.0, 23.5, 0.92,     3,         0.22,   0.22], // 8
    ["aRRy",          265.0, 23.0, 0.90,     4,         0.26,   0.24], // 9
    ["aRRz",          260.0, 23.0, 0.88,     5,         0.18,   0.22], // 10
    ["eRRx",          250.0, 21.0, 0.78,     8,         0.28,   0.24], // 11
    ["hRRx",          215.0, 17.5, 0.62,    11,         0.34,   0.28], // 12
    ["hRRz",          210.0, 17.5, 0.60,     9,         0.30,   0.26], // 13
    ["swordPitch",    185.0, 14.8, 0.56,    12,         0.42,   0.36], // 14 (1.08m Elucidator whip + overshoot)
    ["swordRoll",     195.0, 15.8, 0.52,    13,         0.34,   0.32], // 15
    // Left Kinetic Chain: Shoulder -> Elbow -> Wrist -> Dark Repulser (16..23)
    ["aLRx",          270.0, 23.5, 0.90,     3,         0.22,   0.22], // 16
    ["aLRy",          265.0, 23.0, 0.88,     4,         0.26,   0.24], // 17
    ["aLRz",          260.0, 23.0, 0.86,     5,         0.18,   0.22], // 18
    ["eLRx",          250.0, 21.0, 0.76,    16,         0.28,   0.24], // 19
    ["hLRx",          215.0, 17.5, 0.60,    19,         0.34,   0.28], // 20
    ["hLRz",          210.0, 17.5, 0.58,    17,         0.30,   0.26], // 21
    ["swordPitchL",   188.0, 15.0, 0.54,    20,         0.42,   0.36], // 22 (1.06m Dark Repulser whip + overshoot)
    ["swordRollL",    198.0, 16.0, 0.50,    21,         0.34,   0.32], // 23
  ]);
  const _PHYS_COUNT = _PHYS_SPEC.length;

  function createCombatPhysicsRig(options) {
    const opts = options || {};
    const keys = new Array(_PHYS_COUNT);
    const kp = new Float32Array(_PHYS_COUNT);
    const kd = new Float32Array(_PHYS_COUNT);
    const invInertia = new Float32Array(_PHYS_COUNT);
    const inertia = new Float32Array(_PHYS_COUNT);
    const parentIdx = new Int8Array(_PHYS_COUNT);
    const couple = new Float32Array(_PHYS_COUNT);
    const maxOffset = new Float32Array(_PHYS_COUNT);

    const q = new Float32Array(_PHYS_COUNT);
    const qd = new Float32Array(_PHYS_COUNT);
    const qdd = new Float32Array(_PHYS_COUNT);
    const prevTgt = new Float32Array(_PHYS_COUNT);
    const tgtVel = new Float32Array(_PHYS_COUNT);
    const curTgt = new Float32Array(_PHYS_COUNT);

    const globalStrength = Number.isFinite(opts.strength) ? _agClamp(opts.strength, 0.0, 1.5) : 1.0;

    for (let i = 0; i < _PHYS_COUNT; i++) {
      const sp = _PHYS_SPEC[i];
      keys[i] = sp[0];
      kp[i] = sp[1];
      kd[i] = sp[2];
      inertia[i] = sp[3];
      invInertia[i] = 1.0 / sp[3];
      parentIdx[i] = sp[4];
      couple[i] = sp[5] * globalStrength;
      maxOffset[i] = sp[6] * Math.max(0.5, globalStrength);
    }

    let initialized = false;
    let enabled = opts.enabled !== undefined ? !!opts.enabled : true;
    let centrifugalLean = 0.0;
    let centrifugalDrop = 0.0;
    let lastBladeLagR = 0.0;
    let lastBladeLagL = 0.0;
    let lastTorsoLag = 0.0;
    let lastMaxOffsetMag = 0.0;
    let lastPhaseCode = 0;

    function reset(pose) {
      for (let i = 0; i < _PHYS_COUNT; i++) {
        const v = _agReadChannel(pose, keys[i], 0.0);
        q[i] = v;
        prevTgt[i] = v;
        curTgt[i] = v;
        qd[i] = 0.0;
        qdd[i] = 0.0;
        tgtVel[i] = 0.0;
      }
      centrifugalLean = 0.0;
      centrifugalDrop = 0.0;
      lastBladeLagR = 0.0;
      lastBladeLagL = 0.0;
      lastTorsoLag = 0.0;
      lastMaxOffsetMag = 0.0;
      initialized = !!pose;
    }

    function setEnabled(flag) {
      enabled = !!flag;
      if (!enabled) {
        initialized = false;
        centrifugalLean = 0.0;
        centrifugalDrop = 0.0;
        lastBladeLagR = 0.0;
        lastBladeLagL = 0.0;
        lastTorsoLag = 0.0;
        lastMaxOffsetMag = 0.0;
      }
    }

    // Physical impact recoil impulse on hitstop entry (both blades, wrists, elbows, chest counter-torque)
    function applyImpactImpulse(heavyScale, dualHand, dirSign) {
      if (!enabled || !initialized) return;
      const hs = _agClamp(Number.isFinite(heavyScale) ? heavyScale : 1.0, 0.35, 1.8);
      const sgn = (dirSign === -1) ? -1.0 : 1.0;
      // Right blade (Elucidator) & right arm absorption
      qd[14] -= 5.2 * hs;        // swordPitch recoil
      qd[15] += 2.4 * hs * sgn;  // swordRoll torque twist
      qd[12] -= 2.8 * hs;        // hRRx wrist shock
      qd[11] += 1.6 * hs;        // eRRx elbow flex absorption
      qd[8]  -= 0.9 * hs;        // aRRx shoulder kickback
      // Chest counter-torque recoil
      qd[4]  -= 1.15 * hs * sgn; // chRy counter-twist
      qd[3]  += 0.65 * hs;       // chRx impact brace
      // Left blade (Dark Repulser) & left arm absorption (full on dual/2H, subtle brace on 1H)
      const lMul = dualHand ? 0.95 : 0.32;
      qd[22] -= 5.0 * hs * lMul;        // swordPitchL recoil
      qd[23] -= 2.3 * hs * sgn * lMul;  // swordRollL torque twist
      qd[20] -= 2.6 * hs * lMul;        // hLRx wrist shock
      qd[19] += 1.5 * hs * lMul;        // eLRx elbow flex
      qd[16] -= 0.85 * hs * lMul;       // aLRx shoulder kickback
    }

    // Step physics in-place on `pose` (zero allocations).
    // phaseCode: 0=loco/idle, 1=windup, 2=strike, 3=follow/recover
    function step(pose, dt, phaseCode, spinVel, attacking) {
      if (!pose || !enabled) return pose;
      if (!initialized || !Number.isFinite(dt) || dt <= 1e-6) {
        reset(pose);
        return pose;
      }

      const clampedDt = _agClamp(dt, 1e-4, 0.05);
      const pCode = (phaseCode >= 0 && phaseCode <= 3) ? (phaseCode | 0) : (attacking ? 2 : 0);
      lastPhaseCode = pCode;

      // Phase-adaptive muscle stiffness & damping ratios:
      // Windup: elastic coil; Strike: high-torque crisp snap; Follow: blade-mass overshoot & settle
      let stiffScale = 1.15;
      let dampScale = 1.08;
      let coupleScale = 0.65;
      if (pCode === 1) {
        stiffScale = 0.84;
        dampScale = 0.92;
        coupleScale = 1.05;
      } else if (pCode === 2) {
        stiffScale = 1.28;
        dampScale = 0.96;
        coupleScale = 1.18;
      } else if (pCode === 3) {
        stiffScale = 0.72;
        dampScale = 0.82;
        coupleScale = 1.12;
      }

      // Compute keyframe target velocities once for this frame
      const invDt = 1.0 / clampedDt;
      for (let i = 0; i < _PHYS_COUNT; i++) {
        const tVal = _agReadChannel(pose, keys[i], 0.0);
        curTgt[i] = tVal;
        tgtVel[i] = _agClamp((tVal - prevTgt[i]) * invDt, -18.0, 18.0);
      }

      // Fixed substep integration (<= 1/120s, max 4 substeps) -> slow-motion invariant!
      const MAX_SUBSTEP = 1.0 / 120.0;
      const subSteps = Math.min(4, Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP)));
      const h = clampedDt / subSteps;

      for (let s = 0; s < subSteps; s++) {
        const subAlpha = (s + 1) / subSteps;
        for (let i = 0; i < _PHYS_COUNT; i++) {
          const targetI = prevTgt[i] + (curTgt[i] - prevTgt[i]) * subAlpha;
          const tVelI = tgtVel[i];

          // 1) PD muscle actuator torque toward keyframe pose
          const err = targetI - q[i];
          const velErr = tVelI - qd[i];
          let torque = (kp[i] * stiffScale) * err + (kd[i] * dampScale) * velErr;

          // 2) Kinetic-chain parent angular acceleration coupling (whip lag & follow-through)
          const pIdx = parentIdx[i];
          if (pIdx >= 0) {
            const parentAcc = _agClamp(qdd[pIdx], -85.0, 85.0);
            torque -= (couple[i] * coupleScale) * inertia[i] * parentAcc;
          }

          // 3) Semi-implicit Euler step
          const accI = _agClamp(torque * invInertia[i], -260.0, 260.0);
          qdd[i] = accI;
          qd[i] = _agClamp(qd[i] + accI * h, -24.0, 24.0);
          q[i] += qd[i] * h;

          // 4) Keyframe fidelity guard (preserves strike plane & silhouette)
          const off = q[i] - targetI;
          const lim = maxOffset[i];
          if (off > lim) {
            q[i] = targetI + lim;
            if (qd[i] > tVelI) qd[i] = tVelI + (qd[i] - tVelI) * 0.35;
          } else if (off < -lim) {
            q[i] = targetI - lim;
            if (qd[i] < tVelI) qd[i] = tVelI + (qd[i] - tVelI) * 0.35;
          }
        }
      }

      // Centrifugal lean & weight compression from spin + hip yaw angular speed
      const sVel = Number.isFinite(spinVel) ? spinVel : 0.0;
      const yawSpeed = sVel + qd[1] * 0.65;
      const targetLean = attacking ? _agClamp(yawSpeed * 0.022, -0.14, 0.14) : 0.0;
      const targetDrop = attacking ? _agClamp(-Math.abs(yawSpeed) * 0.0045, -0.045, 0.0) : 0.0;
      const leanBlend = 1.0 - Math.exp(-14.0 * clampedDt);
      centrifugalLean += (targetLean - centrifugalLean) * leanBlend;
      centrifugalDrop += (targetDrop - centrifugalDrop) * leanBlend;

      // Commit solved channels back to pose & update telemetry
      let maxMag = 0.0;
      for (let i = 0; i < _PHYS_COUNT; i++) {
        prevTgt[i] = curTgt[i];
        const mag = Math.abs(q[i] - curTgt[i]);
        if (mag > maxMag) maxMag = mag;
        pose[keys[i]] = q[i];
      }
      // Apply centrifugal lateral lean & weight drop additively
      pose.chRz = (Number.isFinite(pose.chRz) ? pose.chRz : 0.0) + centrifugalLean * 0.65;
      pose.hipRz = (Number.isFinite(pose.hipRz) ? pose.hipRz : 0.0) + centrifugalLean * 0.35;
      if (Number.isFinite(pose.hipY)) {
        pose.hipY += centrifugalDrop;
      }

      lastBladeLagR = q[14] - curTgt[14];
      lastBladeLagL = q[22] - curTgt[22];
      lastTorsoLag = q[4] - curTgt[4];
      lastMaxOffsetMag = maxMag;

      return pose;
    }

    function getTelemetry(out) {
      const dst = out || {};
      dst.enabled = enabled;
      dst.phaseCode = lastPhaseCode;
      dst.bladeLagR = lastBladeLagR;
      dst.bladeLagL = lastBladeLagL;
      dst.torsoLag = lastTorsoLag;
      dst.centrifugalLean = centrifugalLean;
      dst.maxOffsetMag = lastMaxOffsetMag;
      dst.bladeVelR = qd[14];
      dst.bladeVelL = qd[22];
      return dst;
    }

    return {
      reset,
      step,
      setEnabled,
      isEnabled: () => enabled,
      applyImpactImpulse,
      getTelemetry,
      CHANNEL_COUNT: _PHYS_COUNT,
    };
  }

  // =========================================================================
  // 2) HEADLESS ANIMATION GRAPH (STATE MACHINE + BLEND TREE + C1 INERTIALIZER + PHYSICS)
  // =========================================================================
  const ANIM_STATE_IDLE = "IDLE";
  const ANIM_STATE_LOCOMOTION = "LOCOMOTION";
  const ANIM_STATE_DASH = "DASH";
  const ANIM_STATE_AIRBORNE = "AIRBORNE";
  const ANIM_STATE_ATTACK = "ATTACK";

  function _agMakeZeroPose() {
    const p = {};
    for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) {
      p[ANIM_GRAPH_CHANNELS[i]] = 0.0;
    }
    p.swordPitch = Math.PI * 0.46;
    p.swordPitchL = Math.PI * 0.44;
    p.spin = 0.0;
    p.flipPitch = 0.0;
    p.leapY = 0.0;
    return p;
  }

  function _agEvalDefaultIdle(time, out) {
    const breath = Math.sin(time * 2.1);
    for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) out[ANIM_GRAPH_CHANNELS[i]] = 0.0;
    out.hipY = -0.015 + breath * 0.006;
    out.chRx = 0.04 + breath * 0.014;
    out.aRRx = -0.28; out.aRRy = 0.14; out.aRRz = -0.18; out.eRRx = -0.62;
    out.aLRx = -0.26; out.aLRy = -0.16; out.aLRz = 0.18; out.eLRx = -0.58;
    out.kLRx = 0.08; out.kRRx = 0.08;
    out.swordPitch = Math.PI * 0.48;
    out.swordRoll = 0.0;
    out.swordPitchL = Math.PI * 0.46;
    out.swordRollL = 0.0;
    out.spin = 0.0; out.flipPitch = 0.0; out.leapY = 0.0;
    return out;
  }

  function _agEvalDefaultRun(time, speedNorm, out) {
    const s = _agClamp(speedNorm, 0.0, 1.0);
    const cyc = time * (6.2 + s * 4.4);
    const sn = Math.sin(cyc);
    const cs = Math.cos(cyc);
    _agEvalDefaultIdle(time, out);
    out.hipY = -0.035 * s + Math.abs(cs) * 0.032 * s;
    out.chRx = 0.06 + 0.18 * s;
    out.chRy = sn * 0.16 * s;
    out.lLRx = sn * 0.72 * s;
    out.lRRx = -sn * 0.72 * s;
    out.kLRx = Math.max(0.08, -cs * 0.85 * s);
    out.kRRx = Math.max(0.08, cs * 0.85 * s);
    out.aRRx = -0.28 - sn * 0.42 * s;
    out.aLRx = -0.26 + sn * 0.42 * s;
    out.swordPitch = Math.PI * (0.48 + 0.24 * s);
    out.swordPitchL = Math.PI * (0.46 + 0.24 * s);
    return out;
  }

  function _agEvalDefaultDash(out) {
    for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) out[ANIM_GRAPH_CHANNELS[i]] = 0.0;
    out.hipY = -0.14;
    out.chRx = 0.34;
    out.aRRx = 0.48; out.aRRz = -0.32; out.eRRx = -0.35;
    out.aLRx = 0.44; out.aLRz = 0.32; out.eLRx = -0.35;
    out.lLRx = -0.45; out.kLRx = 0.72;
    out.lRRx = 0.52; out.kRRx = 0.64;
    out.swordPitch = Math.PI * 0.76;
    out.swordPitchL = Math.PI * 0.74;
    out.spin = 0.0; out.flipPitch = 0.0; out.leapY = 0.0;
    return out;
  }

  function createHeadlessAnimGraph(config) {
    const cfg = config || {};
    const attackMoves = cfg.attackMoves || (typeof ATTACK_MOVES !== "undefined" ? ATTACK_MOVES : (typeof globalThis !== "undefined" && globalThis.ATTACK_MOVES ? globalThis.ATTACK_MOVES : null));
    const evalClipFn = cfg.evalClip || (typeof evalClip !== "undefined" ? evalClip : (typeof globalThis !== "undefined" && globalThis.evalClip ? globalThis.evalClip : null));
    const physicsRig = createCombatPhysicsRig({
      enabled: cfg.physicsEnabled !== undefined ? !!cfg.physicsEnabled : true,
      strength: cfg.physicsStrength !== undefined ? cfg.physicsStrength : 1.0,
    });

    // Graph state
    let state = ANIM_STATE_IDLE;
    let prevState = ANIM_STATE_IDLE;
    let time = 0.0;
    let attackStage = 0;
    let prevAttackStage = 0;
    let attackMoveSeq = 0;
    let prevAttackMoveSeq = 0;
    let attackU = 0.0;
    let phaseCode = 0;
    let firedHitMask = 0;
    let lastEventHitIndex = -1;
    let prevSpin = 0.0;

    // 41-Channel C1 Critically-Damped Inertializer buffers
    const inertOffX = new Float32Array(ANIM_GRAPH_CH_COUNT);
    const inertOffV = new Float32Array(ANIM_GRAPH_CH_COUNT);
    const prevOut = new Float32Array(ANIM_GRAPH_CH_COUNT);
    const prevVel = new Float32Array(ANIM_GRAPH_CH_COUNT);
    const prevDst = new Float32Array(ANIM_GRAPH_CH_COUNT);
    let spinOffX = 0.0, spinOffV = 0.0, prevSpinOut = 0.0, prevSpinVel = 0.0;
    let flipOffX = 0.0, flipOffV = 0.0, prevFlipOut = 0.0, prevFlipVel = 0.0;
    let leapOffX = 0.0, leapOffV = 0.0, prevLeapOut = 0.0, prevLeapVel = 0.0;
    let inertHalflife = 0.072;
    let inertInit = false;
    let inertMag = 0.0;

    // Scratch poses (zero per-frame heap allocation)
    const scratchIdle = _agMakeZeroPose();
    const scratchRun = _agMakeZeroPose();
    const scratchTarget = _agMakeZeroPose();
    const scratchOut = _agMakeZeroPose();
    const scratchTelem = {};

    function _triggerInertialize(dstPose, halflife) {
      if (!inertInit) return;
      inertHalflife = (Number.isFinite(halflife) && halflife > 0.005) ? halflife : 0.072;
      let maxMag = 0.0;
      for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) {
        const k = ANIM_GRAPH_CHANNELS[i];
        const dstV = _agReadChannel(dstPose, k, 0.0);
        const ox = prevOut[i] - dstV;
        inertOffX[i] = ox;
        inertOffV[i] = prevVel[i];
        if (Math.abs(ox) > maxMag) maxMag = Math.abs(ox);
      }
      const dSpin = Number.isFinite(dstPose.spin) ? dstPose.spin : 0.0;
      const dFlip = Number.isFinite(dstPose.flipPitch) ? dstPose.flipPitch : 0.0;
      const dLeap = Number.isFinite(dstPose.leapY) ? dstPose.leapY : 0.0;
      spinOffX = _agWrapAngle(prevSpinOut - dSpin);
      spinOffV = prevSpinVel;
      flipOffX = prevFlipOut - dFlip;
      flipOffV = prevFlipVel;
      leapOffX = prevLeapOut - dLeap;
      leapOffV = prevLeapVel;
      inertMag = Math.max(maxMag, Math.abs(spinOffX), Math.abs(flipOffX), Math.abs(leapOffX));
    }

    function _stepInertializer(dstPose, dt, outPose) {
      const safeDt = Math.max(dt, 1e-4);
      const y = (typeof animHalflifeToDamping === "function"
        ? animHalflifeToDamping(inertHalflife)
        : (2.7725887 / Math.max(1e-4, inertHalflife))) * 0.5;
      const eydt = Math.exp(-y * safeDt);
      let maxMag = 0.0;

      for (let i = 0; i < ANIM_GRAPH_CH_COUNT; i++) {
        const k = ANIM_GRAPH_CHANNELS[i];
        const dstVal = _agReadChannel(dstPose, k, 0.0);
        if (!inertInit) {
          outPose[k] = dstVal;
          prevOut[i] = dstVal;
          prevDst[i] = dstVal;
          prevVel[i] = 0.0;
          inertOffX[i] = 0.0;
          inertOffV[i] = 0.0;
        } else {
          const ox = inertOffX[i];
          const ov = inertOffV[i];
          const j1 = ov + ox * y;
          const nox = eydt * (ox + j1 * safeDt);
          const nov = eydt * (ov - j1 * y * safeDt);
          inertOffX[i] = Math.abs(nox) < 1e-6 && Math.abs(nov) < 1e-5 ? 0.0 : nox;
          inertOffV[i] = Math.abs(nox) < 1e-6 && Math.abs(nov) < 1e-5 ? 0.0 : nov;
          const outVal = dstVal + inertOffX[i];
          prevVel[i] = _agClamp((outVal - prevOut[i]) / safeDt, -20.0, 20.0);
          prevOut[i] = outVal;
          prevDst[i] = dstVal;
          outPose[k] = outVal;
          if (Math.abs(inertOffX[i]) > maxMag) maxMag = Math.abs(inertOffX[i]);
        }
      }

      const dSpin = Number.isFinite(dstPose.spin) ? dstPose.spin : 0.0;
      const dFlip = Number.isFinite(dstPose.flipPitch) ? dstPose.flipPitch : 0.0;
      const dLeap = Number.isFinite(dstPose.leapY) ? dstPose.leapY : 0.0;
      if (!inertInit) {
        outPose.spin = dSpin; outPose.flipPitch = dFlip; outPose.leapY = dLeap;
        prevSpinOut = dSpin; prevFlipOut = dFlip; prevLeapOut = dLeap;
        prevSpinVel = 0.0; prevFlipVel = 0.0; prevLeapVel = 0.0;
        inertInit = true;
      } else {
        const sj1 = spinOffV + spinOffX * y;
        spinOffX = eydt * (spinOffX + sj1 * safeDt);
        spinOffV = eydt * (spinOffV - sj1 * y * safeDt);
        const fj1 = flipOffV + flipOffX * y;
        flipOffX = eydt * (flipOffX + fj1 * safeDt);
        flipOffV = eydt * (flipOffV - fj1 * y * safeDt);
        const lj1 = leapOffV + leapOffX * y;
        leapOffX = eydt * (leapOffX + lj1 * safeDt);
        leapOffV = eydt * (leapOffV - lj1 * y * safeDt);

        outPose.spin = dSpin + spinOffX;
        outPose.flipPitch = dFlip + flipOffX;
        outPose.leapY = Math.max(0.0, dLeap + leapOffX);
        prevSpinVel = _agClamp((outPose.spin - prevSpinOut) / safeDt, -30.0, 30.0);
        prevFlipVel = _agClamp((outPose.flipPitch - prevFlipOut) / safeDt, -30.0, 30.0);
        prevLeapVel = _agClamp((outPose.leapY - prevLeapOut) / safeDt, -20.0, 20.0);
        prevSpinOut = outPose.spin;
        prevFlipOut = outPose.flipPitch;
        prevLeapOut = outPose.leapY;
      }
      inertMag = Math.max(maxMag, Math.abs(spinOffX), Math.abs(flipOffX), Math.abs(leapOffX));
      return outPose;
    }

    function reset(initialPose) {
      state = ANIM_STATE_IDLE;
      prevState = ANIM_STATE_IDLE;
      time = 0.0;
      attackStage = 0;
      prevAttackStage = 0;
      attackMoveSeq = 0;
      prevAttackMoveSeq = 0;
      attackU = 0.0;
      phaseCode = 0;
      firedHitMask = 0;
      lastEventHitIndex = -1;
      prevSpin = 0.0;
      inertInit = false;
      inertMag = 0.0;
      inertOffX.fill(0.0);
      inertOffV.fill(0.0);
      prevVel.fill(0.0);
      spinOffX = spinOffV = flipOffX = flipOffV = leapOffX = leapOffV = 0.0;
      const p0 = initialPose || _agEvalDefaultIdle(0.0, scratchIdle);
      physicsRig.reset(p0);
      animGraphCopyPose(p0, scratchOut);
    }

    // Evaluate one frame of the headless animation graph.
    // input: { speedNorm, dashing, airborne, attacking, attackStage, attackMoveSeq, attackU, hitImpact, impactHeavy, impactDual }
    function evaluate(input, dt, outPose) {
      const inp = input || {};
      const safeDt = _agClamp(Number.isFinite(dt) ? dt : (1.0 / 60.0), 1e-4, 0.05);
      time += safeDt;
      const dst = outPose || scratchOut;

      const isAttacking = !!(inp.attacking && inp.attackStage > 0);
      const isDashing = !isAttacking && !!inp.dashing;
      const isAirborne = !isAttacking && !isDashing && !!inp.airborne;
      const speedNorm = _agClamp(Number.isFinite(inp.speedNorm) ? inp.speedNorm : 0.0, 0.0, 1.0);

      // 1) Resolve State Machine Node
      prevState = state;
      if (isAttacking) state = ANIM_STATE_ATTACK;
      else if (isDashing) state = ANIM_STATE_DASH;
      else if (isAirborne) state = ANIM_STATE_AIRBORNE;
      else if (speedNorm > 0.05) state = ANIM_STATE_LOCOMOTION;
      else state = ANIM_STATE_IDLE;

      // 2) Evaluate Source Pose Node (Clip / BlendTree / State)
      lastEventHitIndex = -1;
      let moveDef = null;
      if (state === ANIM_STATE_ATTACK) {
        attackStage = inp.attackStage | 0;
        attackMoveSeq = inp.attackMoveSeq !== undefined ? (inp.attackMoveSeq | 0) : attackStage;
        attackU = _agClamp(Number.isFinite(inp.attackU) ? inp.attackU : 0.0, 0.0, 1.0);
        moveDef = attackMoves ? attackMoves[attackStage] : null;
        if (evalClipFn) {
          evalClipFn(attackStage, attackU, scratchTarget);
        } else {
          _agEvalDefaultIdle(time, scratchTarget);
        }
        // Classify phase (1=windup, 2=strike, 3=follow)
        if (moveDef) {
          if (attackU < moveDef.windupEnd) phaseCode = 1;
          else if (attackU <= moveDef.strikeEnd) phaseCode = 2;
          else phaseCode = 3;

          if (attackMoveSeq !== prevAttackMoveSeq || attackStage !== prevAttackStage) {
            firedHitMask = 0;
          }
          if (moveDef.hits) {
            for (let h = 0; h < moveDef.hits.length; h++) {
              const bit = 1 << h;
              if (!(firedHitMask & bit) && attackU >= moveDef.hits[h].u) {
                firedHitMask |= bit;
                lastEventHitIndex = h;
                if (inp.autoImpactOnHit) {
                  const dual = moveDef.hits.length >= 2;
                  physicsRig.applyImpactImpulse(moveDef.heavyImpact ? 1.15 : 0.78, dual, (attackStage & 1) ? 1 : -1);
                }
              }
            }
          }
        } else {
          phaseCode = 2;
        }
      } else if (state === ANIM_STATE_DASH) {
        attackStage = 0;
        phaseCode = 0;
        _agEvalDefaultDash(scratchTarget);
      } else if (state === ANIM_STATE_LOCOMOTION) {
        attackStage = 0;
        phaseCode = 0;
        _agEvalDefaultIdle(time, scratchIdle);
        _agEvalDefaultRun(time, speedNorm, scratchRun);
        animGraphBlendPose(scratchIdle, scratchRun, speedNorm, scratchTarget);
      } else {
        attackStage = 0;
        phaseCode = 0;
        _agEvalDefaultIdle(time, scratchTarget);
      }

      // 3) Trigger C1 Inertializer on any state or move transition
      const moveChanged = (state === ANIM_STATE_ATTACK) && (attackMoveSeq !== prevAttackMoveSeq || attackStage !== prevAttackStage);
      const exitedAttack = (prevState === ANIM_STATE_ATTACK) && (state !== ANIM_STATE_ATTACK);
      const stateChanged = (state !== prevState);
      if (moveChanged) {
        _triggerInertialize(scratchTarget, prevState === ANIM_STATE_ATTACK ? 0.072 : 0.068);
      } else if (exitedAttack) {
        _triggerInertialize(scratchTarget, state === ANIM_STATE_DASH ? 0.055 : 0.095);
      } else if (stateChanged) {
        _triggerInertialize(scratchTarget, state === ANIM_STATE_DASH ? 0.055 : 0.075);
      }

      // 4) Step C1 Inertializer
      _stepInertializer(scratchTarget, safeDt, dst);

      // 5) Optional manual impact impulse
      if (inp.hitImpact) {
        physicsRig.applyImpactImpulse(
          Number.isFinite(inp.impactHeavy) ? inp.impactHeavy : 1.0,
          !!inp.impactDual,
          inp.impactDir === -1 ? -1 : 1
        );
      }

      // 6) Step Active PD-Torque + Kinetic-Chain Physics Rig
      const spinVel = _agClamp((dst.spin - prevSpin) / safeDt, -25.0, 25.0);
      prevSpin = dst.spin;
      physicsRig.step(dst, safeDt, phaseCode, spinVel, state === ANIM_STATE_ATTACK);

      prevAttackStage = attackStage;
      prevAttackMoveSeq = attackMoveSeq;
      return dst;
    }

    // Deterministic headless simulator for Node.js verification & slow-mo parity testing.
    // steps: array of { stage, dur, startU, endU, state, speedNorm, autoImpactOnHit }
    function simulateSequence(steps, opts) {
      const o = opts || {};
      const timeScale = Number.isFinite(o.timeScale) ? _agClamp(o.timeScale, 0.05, 2.0) : 1.0;
      const baseDt = Number.isFinite(o.dt) ? o.dt : (1.0 / 60.0);
      const stepDt = baseDt * timeScale;
      reset();

      let totalFrames = 0;
      let hitEvents = 0;
      let maxBladeLagR = 0.0;
      let maxBladeLagL = 0.0;
      let maxTorsoLag = 0.0;
      let maxJumpDelta = 0.0;
      let nanCount = 0;
      let moveSeq = 0;
      const prevFrame = new Float32Array(ANIM_GRAPH_CH_COUNT);
      let hasPrevFrame = false;
      const inputObj = {
        speedNorm: 0.0,
        dashing: false,
        airborne: false,
        attacking: false,
        attackStage: 0,
        attackMoveSeq: 0,
        attackU: 0.0,
        autoImpactOnHit: false,
      };

      for (let s = 0; s < steps.length; s++) {
        const st = steps[s];
        const moveDef = (st.stage && attackMoves) ? attackMoves[st.stage] : null;
        const dur = Number.isFinite(st.dur) ? st.dur : (moveDef ? moveDef.dur : 0.35);
        const startU = Number.isFinite(st.startU) ? st.startU : 0.0;
        const endU = Number.isFinite(st.endU) ? st.endU : 1.0;
        const spanDur = Math.max(stepDt, dur * Math.max(0.05, endU - startU));
        const frames = Math.max(1, Math.round(spanDur / stepDt));
        if (st.stage > 0) moveSeq++;

        for (let f = 0; f < frames; f++) {
          const frac = frames > 1 ? (f / (frames - 1)) : 1.0;
          inputObj.attacking = !!(st.stage && st.stage > 0);
          inputObj.attackStage = st.stage || 0;
          inputObj.attackMoveSeq = moveSeq;
          inputObj.attackU = startU + (endU - startU) * frac;
          inputObj.dashing = st.state === ANIM_STATE_DASH;
          inputObj.airborne = st.state === ANIM_STATE_AIRBORNE;
          inputObj.speedNorm = Number.isFinite(st.speedNorm) ? st.speedNorm : (st.state === ANIM_STATE_LOCOMOTION ? 0.85 : 0.0);
          inputObj.autoImpactOnHit = !!st.autoImpactOnHit;

          const pose = evaluate(inputObj, stepDt, scratchOut);
          totalFrames++;
          if (lastEventHitIndex >= 0) hitEvents++;

          physicsRig.getTelemetry(scratchTelem);
          if (Math.abs(scratchTelem.bladeLagR) > maxBladeLagR) maxBladeLagR = Math.abs(scratchTelem.bladeLagR);
          if (Math.abs(scratchTelem.bladeLagL) > maxBladeLagL) maxBladeLagL = Math.abs(scratchTelem.bladeLagL);
          if (Math.abs(scratchTelem.torsoLag) > maxTorsoLag) maxTorsoLag = Math.abs(scratchTelem.torsoLag);

          for (let c = 0; c < ANIM_GRAPH_CH_COUNT; c++) {
            const val = pose[ANIM_GRAPH_CHANNELS[c]];
            if (!Number.isFinite(val)) nanCount++;
            if (hasPrevFrame) {
              const d = Math.abs(val - prevFrame[c]);
              if (d > maxJumpDelta) maxJumpDelta = d;
            }
            prevFrame[c] = val;
          }
          hasPrevFrame = true;
        }
      }

      physicsRig.getTelemetry(scratchTelem);
      return {
        totalFrames,
        hitEvents,
        nanCount,
        maxBladeLagR,
        maxBladeLagL,
        maxTorsoLag,
        maxJumpDelta,
        finalOffsetMag: scratchTelem.maxOffsetMag,
        finalState: state,
        timeScale,
      };
    }

    return {
      reset,
      evaluate,
      simulateSequence,
      physicsRig,
      getState: () => state,
      getPhaseCode: () => phaseCode,
      getLastEventHitIndex: () => lastEventHitIndex,
      getInertializerMag: () => inertMag,
      getTelemetry: (out) => physicsRig.getTelemetry(out),
    };
  }

  if (typeof globalThis !== "undefined") {
    globalThis.ANIM_GRAPH_CHANNELS = ANIM_GRAPH_CHANNELS;
    globalThis.createCombatPhysicsRig = createCombatPhysicsRig;
    globalThis.createHeadlessAnimGraph = createHeadlessAnimGraph;
    globalThis.animGraphCopyPose = animGraphCopyPose;
    globalThis.animGraphBlendPose = animGraphBlendPose;
    globalThis.animGraphBlendUpperMasked = animGraphBlendUpperMasked;
  }
