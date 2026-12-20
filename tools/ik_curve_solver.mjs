/**
 * Curve-First IK Feasibility & Rotational Dynamics Validator.
 * Takes a 3D blade tip guide curve (P0 -> P1 -> P2) anchored to the starting hold,
 * checks body reachability, anatomical joint limits, two-hand hilt grip, ground clearance,
 * and rotational inertia/braking (no air drag) using the exact skeleton biometrics.
 */
import { clamp, dot3, norm3 } from "./calibrate_slash_planes.mjs";

const BLADE_LEN_R = 1.08;
const BLADE_MASS_KG = 1.8; // stylized greatsword/longsword mass for inertia diagnostics
const DEFAULT_MIN_CLEAR_Y = 0.055;

function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
function dist3(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

// Quadratic Bezier point at curve parameter s in [0..1]
export function evalQuadBezier(p0, p1, p2, s) {
  const u = 1 - s;
  return [
    u * u * p0[0] + 2 * u * s * p1[0] + s * s * p2[0],
    u * u * p0[1] + 2 * u * s * p1[1] + s * s * p2[1],
    u * u * p0[2] + 2 * u * s * p1[2] + s * s * p2[2],
  ];
}

// Combat timing curve: slow coil (wind-up) -> snappy strike -> committed low follow-through hold
export function evalCombatEase(t, windupEnd = 0.24, strikeEnd = 0.50) {
  const tc = clamp(t, 0, 1);
  if (tc <= windupEnd) {
    const k = windupEnd > 1e-4 ? tc / windupEnd : 0;
    return 0.08 * k * k;
  }
  if (tc <= strikeEnd) {
    const k = (tc - windupEnd) / Math.max(1e-4, strikeEnd - windupEnd);
    // Smooth snappy S-curve carrying 84% of arc travel in the active strike window
    const s = k * k * (3 - 2 * k);
    return 0.08 + 0.84 * s;
  }
  const k = (tc - strikeEnd) / Math.max(1e-4, 1 - strikeEnd);
  // Decelerate smoothly into the final 8% overshoot hold (no rebound)
  return 0.92 + 0.08 * (1 - Math.pow(1 - k, 2.6));
}

// Analytical rotational dynamics check on any 3D tip trajectory (shared by FK & Guide modes)
export function analyzeSwingDynamics(pts, dtPerSample, origin = [0, 0.95, 0], massKg = BLADE_MASS_KG, bladeLen = BLADE_LEN_R) {
  const n = pts.length;
  const inertia = (massKg * bladeLen * bladeLen) / 3.0; // I = (1/3) * m * L^2
  if (n < 3 || !(dtPerSample > 1e-5)) {
    return {
      inertiaKgM2: +inertia.toFixed(4),
      peakTipSpeedMs: 0,
      peakAngVelRadS: 0,
      peakKineticEnergyJ: 0,
      peakBrakingTorqueNm: 0,
      snapBackDetected: false,
      snapBackAngleDeg: 0,
      snapBackIndex: -1,
      speeds: [],
    };
  }

  const vels = [];
  const speeds = [];
  const omegas = [];
  let peakSpeed = 0;
  let peakOmega = 0;

  for (let i = 1; i < n; i++) {
    const v = scale3(sub3(pts[i], pts[i - 1]), 1 / dtPerSample);
    const spd = len3(v);
    const r = Math.max(0.25, dist3(lerp3(pts[i - 1], pts[i], 0.5), origin));
    const omega = spd / r;
    vels.push(v);
    speeds.push(spd);
    omegas.push(omega);
    if (spd > peakSpeed) peakSpeed = spd;
    if (omega > peakOmega) peakOmega = omega;
  }

  let peakBrakingTorque = 0;
  let snapBackDetected = false;
  let snapBackAngleDeg = 0;
  let snapBackIndex = -1;

  for (let i = 1; i < vels.length; i++) {
    const dOmega = omegas[i] - omegas[i - 1];
    const alpha = dOmega / dtPerSample;
    if (alpha < 0) {
      const brakeTau = Math.abs(alpha * inertia);
      if (brakeTau > peakBrakingTorque) peakBrakingTorque = brakeTau;
    }
    // Check sudden direction reversal while blade is still moving briskly (> 2.0 m/s)
    if (speeds[i - 1] > 2.0 && speeds[i] > 1.2) {
      const d = dot3(norm3(vels[i - 1]), norm3(vels[i]));
      const ang = Math.acos(clamp(d, -1, 1)) * (180 / Math.PI);
      if (ang > snapBackAngleDeg) {
        snapBackAngleDeg = ang;
        snapBackIndex = i + 1;
      }
      if (ang > 78.0 && i >= Math.floor(vels.length * 0.45)) {
        snapBackDetected = true;
      }
    }
  }

  const peakKE = 0.5 * inertia * peakOmega * peakOmega;
  return {
    inertiaKgM2: +inertia.toFixed(4),
    peakTipSpeedMs: +peakSpeed.toFixed(2),
    peakAngVelRadS: +peakOmega.toFixed(2),
    peakKineticEnergyJ: +peakKE.toFixed(2),
    peakBrakingTorqueNm: +peakBrakingTorque.toFixed(2),
    snapBackDetected,
    snapBackAngleDeg: +snapBackAngleDeg.toFixed(1),
    snapBackIndex,
    speeds: speeds.map((s) => +s.toFixed(2)),
  };
}

// Built-in Curve-First guide presets (starting from high right shoulder hold -> low left follow-through)
export const GUIDE_PRESETS = Object.freeze({
  kesa: Object.freeze({
    name: "Kesa-Giri Prototype (Move #1)",
    stage: 1,
    dur: 0.64,
    windupEnd: 0.22,
    strikeEnd: 0.52,
    allowGroundBladeKiss: false,
    twoHandSingleSword: true,
    // P0: high right-shoulder hold, P1: forward diagonal strike apex, P2: low left-hip committed follow-through
    p0: Object.freeze([-0.72, 1.88, 0.24]),
    p1: Object.freeze([0.28, 1.18, 1.48]),
    p2: Object.freeze([0.82, 0.28, 0.86]),
  }),
});

/**
 * Evaluate a Curve-First guide curve against real skeleton biometrics & anatomical limits.
 * Priority order:
 *   1. Ground clearance safety
 *   2. Hand target derivation (P_hand = P_tip - bladeDir * L_blade)
 *   3. Torso / hip twist + subtle lunge assist
 *   4. Right-arm 2-bone reachability shell [|Lu - Ll| .. Lu + Ll] & elbow bend clamp
 *   5. Left-arm off-hand hilt reachability check (twoHandSingleSword)
 */
export function solveGuideFeasibility(guide, sk, numSamples = 24) {
  const Lu = sk.upperArmLen;
  const Ll = sk.lowerArmLen;
  const reachMax = Lu + Ll;
  const reachMin = Math.abs(Lu - Ll);
  const minClearY = guide.allowGroundBladeKiss ? 0.025 : DEFAULT_MIN_CLEAR_Y;
  const dt = guide.dur / Math.max(1, numSamples - 1);

  const tipPoints = [];
  const handPoints = [];
  const shRPoints = [];
  const shLPoints = [];
  const clampedJoints = new Set();
  const hints = [];

  let groundClampCount = 0;
  let maxGroundPenM = 0;
  let maxReachExcessR = 0;
  let maxReachExcessL = 0;
  let elbowFlipCount = 0;
  let prevElbowPoleDot = null;
  let allReachableR = true;
  let allReachableL = true;

  for (let i = 0; i < numSamples; i++) {
    const t = i / (numSamples - 1);
    const s = evalCombatEase(t, guide.windupEnd, guide.strikeEnd);
    const rawTip = evalQuadBezier(guide.p0, guide.p1, guide.p2, s);

    // 1) Ground safety pass
    let tip = rawTip.slice();
    if (tip[1] < minClearY) {
      const pen = minClearY - tip[1];
      if (pen > maxGroundPenM) maxGroundPenM = pen;
      tip[1] = minClearY;
      groundClampCount++;
    }
    tipPoints.push(tip);

    // 2) Torso / hip assist: rotate torso subtly toward the blade azimuth + small forward lunge during strike
    const strikeK = clamp((t - guide.windupEnd) / Math.max(0.05, guide.strikeEnd - guide.windupEnd), 0, 1);
    const lungeZ = 0.06 + 0.24 * (strikeK * strikeK * (3 - 2 * strikeK));
    const hipY = -0.04 * strikeK;
    const rawYaw = Math.atan2(tip[0], Math.max(0.25, tip[2]));
    const totalYaw = clamp(rawYaw * 0.72, -2.10, 2.10);
    const hipRy = clamp(totalYaw * 0.42, -1.55, 1.55);
    const chRy = clamp(totalYaw * 0.58, -1.65, 1.65);
    if (Math.abs(rawYaw * 0.72) > 2.10) clampedJoints.add("torsoYaw");

    const torsoYaw = hipRy + chRy;
    const cosY = Math.cos(torsoYaw), sinY = Math.sin(torsoYaw);
    const chestCenter = [0, sk.shoulderY + hipY, lungeZ];

    // Right shoulder at local (-shoulderX, 0, 0), Left shoulder at (+shoulderX, 0, 0)
    const shR = [
      chestCenter[0] - sk.shoulderX * cosY,
      chestCenter[1],
      chestCenter[2] + sk.shoulderX * sinY,
    ];
    const shL = [
      chestCenter[0] + sk.shoulderX * cosY,
      chestCenter[1],
      chestCenter[2] - sk.shoulderX * sinY,
    ];
    shRPoints.push(shR);
    shLPoints.push(shL);

    // 3) Derive hilt/hand point radially from chest/shoulder pivot toward tip
    const toTip = sub3(tip, chestCenter);
    const dToTip = len3(toTip);
    const bladeDir = dToTip > 1e-4 ? scale3(toTip, 1 / dToTip) : [0, 0, 1];
    // Hand lies BLADE_LEN_R behind the tip along the blade axis
    const hand = sub3(tip, scale3(bladeDir, BLADE_LEN_R));
    handPoints.push(hand);

    // 4) Right-arm reachability shell + analytic 2-bone elbow angle
    const dR = dist3(shR, hand);
    if (dR > reachMax) {
      allReachableR = false;
      maxReachExcessR = Math.max(maxReachExcessR, dR - reachMax);
      clampedJoints.add("armR_reachMax");
    } else if (dR < reachMin) {
      allReachableR = false;
      maxReachExcessR = Math.max(maxReachExcessR, reachMin - dR);
      clampedJoints.add("armR_reachMin");
    }

    const dcR = clamp(dR, reachMin + 1e-4, reachMax - 1e-4);
    const cosElbow = clamp((dcR * dcR - Lu * Lu - Ll * Ll) / (2 * Lu * Ll), -1, 1);
    const elbowRad = -Math.acos(cosElbow); // anatomical hinge [-pi..0]
    if (elbowRad < -2.35 || elbowRad > -0.02) {
      clampedJoints.add("eRRx");
    }

    // Pole-vector anti-flip check using bend plane normal
    const armDir = norm3(sub3(hand, shR));
    const poleRef = norm3(cross3(armDir, [0, 1, 0]));
    if (prevElbowPoleDot !== null && dot3(prevElbowPoleDot, poleRef) < -0.5) {
      elbowFlipCount++;
    }
    prevElbowPoleDot = poleRef;

    // 5) Off-hand left-arm hilt grip reachability check (twoHandSingleSword)
    if (guide.twoHandSingleSword !== false) {
      const dL = dist3(shL, hand);
      if (dL > reachMax + 0.03) {
        allReachableL = false;
        maxReachExcessL = Math.max(maxReachExcessL, dL - reachMax);
        clampedJoints.add("armL_hiltReach");
      } else if (dL < reachMin) {
        allReachableL = false;
        maxReachExcessL = Math.max(maxReachExcessL, reachMin - dL);
        clampedJoints.add("armL_hiltMin");
      }
    }
  }

  const dynamics = analyzeSwingDynamics(tipPoints, dt, [0, sk.shoulderY, 0.2]);

  if (!allReachableR) {
    hints.push(`Right arm exceeds reach shell by ${maxReachExcessR.toFixed(3)}m — bring P0/P1/P2 closer or add torso lunge.`);
  }
  if (!allReachableL) {
    hints.push(`Off-hand hilt grip exceeds reach by ${maxReachExcessL.toFixed(3)}m — reduce extreme cross-body twist.`);
  }
  if (groundClampCount > 0) {
    hints.push(`Curve dipped below ground clearance (${maxGroundPenM.toFixed(3)}m) on ${groundClampCount} samples — raised cleanly.`);
  }
  if (elbowFlipCount > 0) {
    hints.push(`Detected ${elbowFlipCount} potential elbow pole-vector flip(s) — bias P1 outward.`);
  }
  if (dynamics.snapBackDetected) {
    hints.push(`Sharp tip reversal (${dynamics.snapBackAngleDeg}°) detected in follow-through — soften P2 deceleration.`);
  }

  const feasible = allReachableR && allReachableL && elbowFlipCount === 0 && !dynamics.snapBackDetected;
  return {
    name: guide.name,
    stage: guide.stage,
    feasible,
    reachShellM: [+reachMin.toFixed(3), +reachMax.toFixed(3)],
    allReachableR,
    allReachableL,
    maxReachExcessR: +maxReachExcessR.toFixed(3),
    maxReachExcessL: +maxReachExcessL.toFixed(3),
    groundClampCount,
    maxGroundPenM: +maxGroundPenM.toFixed(3),
    elbowFlipCount,
    clampedJoints: Array.from(clampedJoints),
    dynamics,
    hints,
    tipPoints,
    handPoints,
    shRPoints,
    shLPoints,
  };
}
