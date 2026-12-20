#!/usr/bin/env node
/**
 * Headless FK Swing-Plane Calibration & Validation Tool for v6 Clean Fusion Slash VFX.
 * Loads 00e_anim_math.js + 00f_keyframe_clips.js (+ 16c_hero_body_outfit.js computeSkeleton when available)
 * via node:vm with zero browser/WebGPU dependencies.
 *
 * Usage:
 *   node tools/calibrate_slash_planes.mjs          # Validate SLASH_PLANE_SPECS in src/game/18_combat_vfx.js
 *   node tools/calibrate_slash_planes.mjs --solve  # Print FK-derived candidate specs for all 12 moves
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SOLVE_MODE = process.argv.includes("--solve");

// Exact Female R16 fallback biometrics copied from src/game/16_hero_character.js
const FALLBACK_BIO = Object.freeze({
  pelvisY: 0.5992,
  waistY: 0.6758,
  shoulderY: 1.0507,
  shoulderX: 0.1480,
  armW: 0.0723,
  upperArmLen: 0.2867,
  lowerArmLen: 0.2066,
});

function loadHeadlessContext() {
  const mathSrc = fs.readFileSync(path.join(ROOT, "src/engine/00e_anim_math.js"), "utf8");
  const kfSrc = fs.readFileSync(path.join(ROOT, "src/engine/00f_keyframe_clips.js"), "utf8");
  const bodyPath = path.join(ROOT, "src/game/16c_hero_body_outfit.js");
  const bodySrc = fs.existsSync(bodyPath) ? fs.readFileSync(bodyPath, "utf8") : "";

  const sandbox = {
    Math, Number, Object, Array, Float32Array, Uint8Array, Int8Array, console,
    window: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(mathSrc + "\n" + kfSrc, sandbox, { filename: "headless_kf.js" });

  let sk = Object.assign({}, FALLBACK_BIO);
  let skSource = "fallbackBIO";
  if (bodySrc) {
    try {
      vm.runInNewContext(bodySrc, sandbox, { filename: "16c_hero_body_outfit.js" });
      if (sandbox.ToramHeroBodyOutfit && typeof sandbox.ToramHeroBodyOutfit.computeSkeleton === "function") {
        const rawSk = sandbox.ToramHeroBodyOutfit.computeSkeleton();
        if (rawSk) {
          const L = rawSk.landmarksY || {};
          const LB = rawSk.limbLengths || {};
          const R = rawSk.r16 || {};
          sk = {
            pelvisY: L.pelvisY ?? FALLBACK_BIO.pelvisY,
            waistY: L.waistY ?? FALLBACK_BIO.waistY,
            shoulderY: L.shoulderY ?? FALLBACK_BIO.shoulderY,
            shoulderX: R.shoulderX ?? FALLBACK_BIO.shoulderX,
            armW: R.armW ?? FALLBACK_BIO.armW,
            upperArmLen: LB.upperArmLen ?? FALLBACK_BIO.upperArmLen,
            lowerArmLen: R.lowerArmLen ?? LB.lowerArmLen ?? FALLBACK_BIO.lowerArmLen,
          };
          skSource = "ToramHeroBodyOutfit.computeSkeleton()";
        }
      }
    } catch (_err) {
      // Fall back cleanly if body module cannot run headless
    }
  }
  return { sandbox, sk, skSource };
}

// ---- Exact matrix helpers replicated from src/game/16_hero_character.js (Euler order R_x * R_y * R_z) ----
const _tmpMat = new Float32Array(16);
function charMatTRS(out, px, py, pz, rx, ry, rz, sx, sy, sz) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  const m00 = cy * cz,                    m01 = -cy * szr,                  m02 = syr;
  const m10 = sxr * syr * cz + cx * szr,  m11 = -sxr * syr * szr + cx * cz, m12 = -sxr * cy;
  const m20 = -cx * syr * cz + sxr * szr, m21 = cx * syr * szr + sxr * cz,  m22 = cx * cy;
  out[0]  = m00 * sx; out[1]  = m10 * sx; out[2]  = m20 * sx; out[3]  = 0;
  out[4]  = m01 * sy; out[5]  = m11 * sy; out[6]  = m21 * sy; out[7]  = 0;
  out[8]  = m02 * sz; out[9]  = m12 * sz; out[10] = m22 * sz; out[11] = 0;
  out[12] = px;       out[13] = py;       out[14] = pz;       out[15] = 1;
  return out;
}

function charMatMul(out, a, b) {
  const a00 = a[0],  a01 = a[1],  a02 = a[2],  a03 = a[3];
  const a10 = a[4],  a11 = a[5],  a12 = a[6],  a13 = a[7];
  const a20 = a[8],  a21 = a[9],  a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let c = 0; c < 4; c++) {
    const o = c * 4;
    const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
    out[o]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[o + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[o + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[o + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

function charMatChild(out, parent, px, py, pz, rx, ry, rz) {
  charMatTRS(_tmpMat, px, py, pz, rx, ry, rz, 1, 1, 1);
  return charMatMul(out, parent, _tmpMat);
}

// ---- Exact WGSL slash_crescent.wgsl rotation helpers (rotY(planeTwist) -> rotX(pitch) -> rotZ(roll) -> rotY(yaw)) ----
function rotY(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
}
function rotX(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
}
function rotZ(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}
function specSweepNormal(yawOff, roll, pitch, spinDir) {
  // In local XZ crescent plane, theta increases from -0.82*pi to +0.66*pi in (spinDir*x, z).
  // Right-hand angular momentum vector of the crescent sweep is (0, -spinDir, 0).
  const s = spinDir < 0 ? -1 : 1;
  let n = [0, -s, 0];
  n = rotX(n, pitch);
  n = rotZ(n, roll);
  n = rotY(n, yawOff);
  return norm3(n);
}
function specPeakDir(yawOff, roll, pitch, spinDir, life = 0.38) {
  // peakU = 0.44 => theta = -2.57611 + 0.44 * (2.07345 + 2.57611) = -0.5303 rad
  const s = spinDir < 0 ? -1 : 1;
  const thetaPeak = -2.57611 + 0.44 * (2.07345 - (-2.57611));
  const whipEase = 1.0 - Math.pow(Math.max(1e-5, 1.0 - life), 3.2);
  const planeTwist = s * (-0.28 + whipEase * 0.44);
  let d = [Math.cos(thetaPeak) * s, 0, Math.sin(thetaPeak)];
  d = rotY(d, planeTwist);
  d = rotX(d, pitch);
  d = rotZ(d, roll);
  d = rotY(d, yawOff);
  return norm3(d);
}
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm3(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}
function solveSpecAngles(targetSweepN, spinDir, yawOff) {
  const s = spinDir < 0 ? -1 : 1;
  const nPlane = norm3([-s * targetSweepN[0], -s * targetSweepN[1], -s * targetSweepN[2]]);
  const m = rotY(nPlane, -yawOff);
  const pitch = Math.asin(clamp(m[2], -0.999, 0.999));
  const roll = Math.atan2(-m[0], m[1]);
  return { roll, pitch };
}
function chooseYawForFront(targetSweepN, spinDir, targetPeakDir = [0, 0, 1]) {
  let bestYaw = 0, bestDot = -2, bestRoll = 0, bestPitch = 0;
  for (let deg = -180; deg < 180; deg += 2) {
    const yaw = (deg * Math.PI) / 180;
    const { roll, pitch } = solveSpecAngles(targetSweepN, spinDir, yaw);
    const pd = specPeakDir(yaw, roll, pitch, spinDir, 0.38);
    const d = dot3(pd, norm3(targetPeakDir));
    if (d > bestDot) {
      bestDot = d; bestYaw = yaw; bestRoll = roll; bestPitch = pitch;
    }
  }
  return { yawOff: bestYaw, roll: bestRoll, pitch: bestPitch, peakDot: bestDot };
}

function jacobiMinEigenVec(C) {
  const A = [
    [C[0], C[1], C[2]],
    [C[1], C[3], C[4]],
    [C[2], C[4], C[5]],
  ];
  const V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let it = 0; it < 48; it++) {
    let p = 0, q = 1, mx = Math.abs(A[0][1]);
    if (Math.abs(A[0][2]) > mx) { mx = Math.abs(A[0][2]); p = 0; q = 2; }
    if (Math.abs(A[1][2]) > mx) { mx = Math.abs(A[1][2]); p = 1; q = 2; }
    if (mx < 1e-12) break;
    const phi = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]);
    const c = Math.cos(phi), s = Math.sin(phi);
    const App = A[p][p], Aqq = A[q][q], Apq = A[p][q];
    A[p][p] = c * c * App - 2 * s * c * Apq + s * s * Aqq;
    A[q][q] = s * s * App + 2 * s * c * Apq + c * c * Aqq;
    A[p][q] = A[q][p] = 0;
    for (let r = 0; r < 3; r++) {
      if (r === p || r === q) continue;
      const Arp = A[r][p], Arq = A[r][q];
      A[r][p] = A[p][r] = c * Arp - s * Arq;
      A[r][q] = A[q][r] = s * Arp + c * Arq;
    }
    for (let r = 0; r < 3; r++) {
      const Vrp = V[r][p], Vrq = V[r][q];
      V[r][p] = c * Vrp - s * Vrq;
      V[r][q] = s * Vrp + c * Vrq;
    }
  }
  const evals = [A[0][0], A[1][1], A[2][2]];
  let mi = 0;
  if (evals[1] < evals[mi]) mi = 1;
  if (evals[2] < evals[mi]) mi = 2;
  return { n: norm3([V[0][mi], V[1][mi], V[2][mi]]), evals };
}

function analyzeBladePath(pts, origin = [0, 0, 0]) {
  const n = pts.length;
  let mx = 0, my = 0, mz = 0, arcLen = 0;
  for (let i = 0; i < n; i++) {
    mx += pts[i][0]; my += pts[i][1]; mz += pts[i][2];
    if (i > 0) arcLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  }
  mx /= n; my /= n; mz /= n;
  const C = [0, 0, 0, 0, 0, 0];
  let lx = 0, ly = 0, lz = 0;
  for (let i = 0; i < n; i++) {
    const dx = pts[i][0] - mx, dy = pts[i][1] - my, dz = pts[i][2] - mz;
    C[0] += dx * dx; C[1] += dx * dy; C[2] += dx * dz;
    C[3] += dy * dy; C[4] += dy * dz; C[5] += dz * dz;
    if (i > 0) {
      const rx = 0.5 * (pts[i - 1][0] + pts[i][0]) - origin[0];
      const ry = 0.5 * (pts[i - 1][1] + pts[i][1]) - origin[1];
      const rz = 0.5 * (pts[i - 1][2] + pts[i][2]) - origin[2];
      const vx = pts[i][0] - pts[i - 1][0];
      const vy = pts[i][1] - pts[i - 1][1];
      const vz = pts[i][2] - pts[i - 1][2];
      lx += ry * vz - rz * vy;
      ly += rz * vx - rx * vz;
      lz += rx * vy - ry * vx;
    }
  }
  const { n: minE, evals } = jacobiMinEigenVec(C);
  const L = [lx, ly, lz];
  const Llen = Math.hypot(lx, ly, lz);
  const Lnorm = Llen > 1e-6 ? norm3(L) : minE;
  const sorted = [...evals].sort((a, b) => a - b);
  const planarity = sorted[2] > 1e-6 ? 1.0 - sorted[0] / sorted[2] : 0;
  // A nearly 1D trajectory (e.g. vertical dive slam) has two small eigenvalues, making minE unstable.
  // Use angular momentum normal Lnorm around the hero center when linearity is high.
  const linearity = sorted[2] > 1e-6 ? sorted[1] / sorted[2] : 0;
  const isLinear = linearity < 0.08;
  const rawN = isLinear ? Lnorm : minE;
  const sweepN = dot3(rawN, L) >= 0 ? rawN : [-rawN[0], -rawN[1], -rawN[2]];
  const inclDeg = Math.acos(clamp(Math.abs(sweepN[1]), 0, 1)) * (180 / Math.PI);
  return {
    arcLen,
    centroid: [mx, my, mz],
    sweepN,
    Lnorm,
    Llen,
    planarity,
    linearity,
    isLinear,
    inclDeg,
    startPt: pts[0],
    midPt: pts[Math.floor(n / 2)],
    endPt: pts[n - 1],
  };
}

const { sandbox, sk, skSource } = loadHeadlessContext();
const mRoot = new Float32Array(16), mHips = new Float32Array(16), mChest = new Float32Array(16);
const mShL = new Float32Array(16), mElL = new Float32Array(16), mHaL = new Float32Array(16), mSwL = new Float32Array(16);
const mShR = new Float32Array(16), mElR = new Float32Array(16), mHaR = new Float32Array(16), mSwR = new Float32Array(16);

function softClamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}
// Exact joint limits replicated from src/game/16_hero_character.js:L815-849 clampHumanoidPose
function clampHumanoidPose(kp) {
  kp.hipRx = softClamp(kp.hipRx || 0, -0.85, 1.05);
  kp.hipRy = softClamp(kp.hipRy || 0, -1.55, 1.55);
  kp.chRx  = softClamp(kp.chRx  || 0, -0.85, 1.15);
  kp.chRy  = softClamp(kp.chRy  || 0, -1.65, 1.65);
  kp.aLRx  = softClamp(kp.aLRx  || 0, -3.05, 1.35);
  kp.aLRy  = softClamp(kp.aLRy  || 0, -1.65, 1.65);
  kp.aLRz  = softClamp(kp.aLRz  || 0, -0.65, 1.85);
  kp.aRRx  = softClamp(kp.aRRx  || 0, -3.05, 1.35);
  kp.aRRy  = softClamp(kp.aRRy  || 0, -1.65, 1.65);
  kp.aRRz  = softClamp(kp.aRRz  || 0, -1.85, 0.65);
  kp.eLRx  = softClamp(kp.eLRx  || 0, -2.35, -0.02);
  kp.eRRx  = softClamp(kp.eRRx  || 0, -2.35, -0.02);
  return kp;
}

function evalFK(stage, u, useRuntimeLeftFallback = true) {
  const kp = clampHumanoidPose(sandbox.evalKeyframeClip(sandbox.DEFAULT_GREATSWORD_CLIPS[stage], u, {}));
  const spin = kp.spin || 0;
  const flip = kp.flip || 0;
  const leapY = Math.max(0, kp.leapY || 0);
  const shRelY = (sk.shoulderY - sk.waistY) - sk.armW * 0.48;
  const elbowRelY = -sk.upperArmLen + sk.armW * 0.22;

  charMatTRS(mRoot, 0, leapY, 0, 0, spin, 0, 1, 1, 1);
  charMatChild(mHips, mRoot, kp.hipX || 0, sk.pelvisY + (kp.hipY || 0), kp.hipZ || 0, kp.hipRx + flip, kp.hipRy, 0);
  charMatChild(mChest, mHips, 0, sk.waistY - sk.pelvisY, 0, kp.chRx, kp.chRy, 0);

  // Left arm (+sk.shoulderX) -> mount (-0.014, -0.048, 0.030), blade along +Y (base=0.14, tipL=1.06)
  charMatChild(mShL, mChest, sk.shoulderX, shRelY, 0, kp.aLRx, kp.aLRy, kp.aLRz);
  charMatChild(mElL, mShL, 0, elbowRelY, 0, kp.eLRx, 0, 0);
  charMatChild(mHaL, mElL, 0, -sk.lowerArmLen, 0, 0, 0, 0);

  // Right arm (-sk.shoulderX) -> mount (+0.014, -0.048, 0.030), blade along +Y (base=0.14, tipR=1.08)
  charMatChild(mShR, mChest, -sk.shoulderX, shRelY, 0, kp.aRRx, kp.aRRy, kp.aRRz);
  charMatChild(mElR, mShR, 0, elbowRelY, 0, kp.eRRx, 0, 0);
  charMatChild(mHaR, mElR, 0, -sk.lowerArmLen, 0, 0, 0, 0);

  const pitchR = Number.isFinite(kp.swordPitch) ? kp.swordPitch : 0;
  const rollR = Number.isFinite(kp.swordRoll) ? kp.swordRoll : 0;
  // Note: src/game/16_hero_character.js:L2022-2023 falls back to pitchR*0.96 and -rollR when tp.swordPitchL is not copied from _kp
  const pitchL = (!useRuntimeLeftFallback && Number.isFinite(kp.swordPitchL)) ? kp.swordPitchL : pitchR * 0.96;
  const rollL = (!useRuntimeLeftFallback && Number.isFinite(kp.swordRollL)) ? kp.swordRollL : -rollR;

  charMatChild(mSwR, mHaR, 0.014, -0.048, 0.030, pitchR, rollR, 0.0);
  charMatChild(mSwL, mHaL, -0.014, -0.048, 0.030, pitchL, rollL, 0.0);

  return {
    leapY,
    baseR: [mSwR[12] + mSwR[4] * 0.14, mSwR[13] + mSwR[5] * 0.14, mSwR[14] + mSwR[6] * 0.14],
    tipR:  [mSwR[12] + mSwR[4] * 1.08, mSwR[13] + mSwR[5] * 1.08, mSwR[14] + mSwR[6] * 1.08],
    baseL: [mSwL[12] + mSwL[4] * 0.14, mSwL[13] + mSwL[5] * 0.14, mSwL[14] + mSwL[6] * 0.14],
    tipL:  [mSwL[12] + mSwL[4] * 1.06, mSwL[13] + mSwL[5] * 1.06, mSwL[14] + mSwL[6] * 1.06],
  };
}

function sampleBeat(stage, mv, hitIdx, handHint = "auto") {
  const hits = mv.hits;
  const u0 = hitIdx === 0 ? mv.windupEnd : Math.max(mv.windupEnd, hits[hitIdx].u - 0.08);
  const u1 = hitIdx === hits.length - 1 ? mv.strikeEnd : Math.min(mv.strikeEnd, hits[hitIdx].u + 0.06);
  const dt = 1 / 60;
  const steps = Math.max(10, Math.round(((u1 - u0) * mv.dur) / dt));
  const ptsR = [], ptsL = [];
  let leapAtU0 = 0, leapAvg = 0, leapMax = 0;
  for (let i = 0; i <= steps; i++) {
    const u = u0 + (u1 - u0) * (i / steps);
    const fk = evalFK(stage, u, true);
    ptsR.push(fk.tipR);
    ptsL.push(fk.tipL);
    if (i === 0) leapAtU0 = fk.leapY;
    leapAvg += fk.leapY;
    if (fk.leapY > leapMax) leapMax = fk.leapY;
  }
  leapAvg /= (steps + 1);
  const aR = analyzeBladePath(ptsR, [0, 0.90 + leapAvg, 0]);
  const aL = analyzeBladePath(ptsL, [0, 0.90 + leapAvg, 0]);
  const useHand = (handHint === "R" || handHint === "L") ? handHint : (aR.arcLen >= aL.arcLen ? "R" : "L");
  const primary = useHand === "R" ? aR : aL;
  return { u0, u1, leapAtU0, leapAvg, leapMax, aR, aL, useHand, primary };
}

function extractSpecsFromSource() {
  const s18 = fs.readFileSync(path.join(ROOT, "src/game/18_combat_vfx.js"), "utf8");
  const start = s18.indexOf("const SLASH_PLANE_SPECS = Object.freeze(");
  if (start < 0) return null;
  const endMarker = "\n    });";
  const end = s18.indexOf(endMarker, start);
  if (end < 0) return null;
  const expr = s18.slice(start + "const SLASH_PLANE_SPECS = ".length, end + endMarker.length - 1);
  return vm.runInNewContext("(" + expr + ")", { Math, Object });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  console.log(`Skeleton source: ${skSource}`);
  console.log(`  pelvisY=${sk.pelvisY.toFixed(4)} waistY=${sk.waistY.toFixed(4)} shoulderY=${sk.shoulderY.toFixed(4)} shoulderX=${sk.shoulderX.toFixed(4)} uArm=${sk.upperArmLen.toFixed(4)} lArm=${sk.lowerArmLen.toFixed(4)}`);

  if (SOLVE_MODE) {
    console.log("\n=== FK SWING-PLANE SOLVER (All 12 Moves, dt=1/60) ===");
    for (let s = 1; s <= 12; s++) {
      const mv = sandbox.ATTACK_MOVES[s];
      console.log(`\nStage ${s}: ${mv.name} (dur=${mv.dur}, windupEnd=${mv.windupEnd}, strikeEnd=${mv.strikeEnd}, followEnd=${mv.followEnd})`);
      for (let h = 0; h < mv.hits.length; h++) {
        const b = sampleBeat(s, mv, h, "auto");
        const p = b.primary;
        const fwdTarget = [0, 0, 1];
        const spinDir = Math.abs(p.sweepN[1]) >= 0.2 ? (p.sweepN[1] < 0 ? 1 : -1) : (p.Lnorm[1] < 0 ? 1 : -1);
        const solved = chooseYawForFront(p.sweepN, spinDir, fwdTarget);
        const yOff = clamp(p.centroid[1], 0.65, 1.55);
        console.log(
          `  [${h}] u=${mv.hits[h].u.toFixed(2)} win=[${b.u0.toFixed(2)}..${b.u1.toFixed(2)}] hand=${b.useHand} (R=${b.aR.arcLen.toFixed(2)}m L=${b.aL.arcLen.toFixed(2)}m) leap=[0:${b.leapAtU0.toFixed(2)} avg:${b.leapAvg.toFixed(2)} max:${b.leapMax.toFixed(2)}]`
        );
        console.log(
          `      cen=(${p.centroid.map((v) => v.toFixed(2)).join(",")}) sweepN=(${p.sweepN.map((v) => v.toFixed(3)).join(",")}) Lnorm=(${p.Lnorm.map((v) => v.toFixed(3)).join(",")}) incl=${p.inclDeg.toFixed(1)}deg plan=${p.planarity.toFixed(2)} lin=${p.linearity.toFixed(2)}${p.isLinear ? "(LIN)" : ""}`
        );
        console.log(
          `      R_sweepN=(${b.aR.sweepN.map((v) => v.toFixed(2)).join(",")}) L_sweepN=(${b.aL.sweepN.map((v) => v.toFixed(2)).join(",")})`
        );
        console.log(
          `      -> yawOff:${solved.yawOff.toFixed(3)} roll:${solved.roll.toFixed(3)} pitch:${solved.pitch.toFixed(3)} spinDir:${spinDir} yOff:${yOff.toFixed(2)} peakDot:${solved.peakDot.toFixed(2)}`
        );
      }
    }
    process.exit(0);
  }

  const specs = extractSpecsFromSource();
  if (!specs) {
    console.error("[FAIL] Could not locate SLASH_PLANE_SPECS in src/game/18_combat_vfx.js");
    process.exit(1);
  }

  console.log("\n=== SLASH_PLANE_SPECS VALIDATION TABLE ===");
  console.log("Stage | Beat | Hand | Win        | InclFK | InclSp | AlignDeg | DotN   | SpinOK | PeakFwd | Shells | Dur   | Status");
  console.log("------+------+------+------------+--------+--------+----------+--------+--------+---------+--------+-------+-------");

  let fail = 0;
  let alignedStages = 0;
  for (let s = 1; s <= 12; s++) {
    const mv = sandbox.ATTACK_MOVES[s];
    const stSpecs = specs[s];
    if (!Array.isArray(stSpecs) || stSpecs.length !== mv.hits.length) {
      console.log(`${String(s).padStart(5)} | MISSING/MISMATCH (expected ${mv.hits.length}, got ${stSpecs ? stSpecs.length : 0})`);
      fail++;
      continue;
    }
    let stageOk = true;
    for (let h = 0; h < mv.hits.length; h++) {
      const sp = stSpecs[h];
      const hand = sp.hand || "auto";
      const b = sampleBeat(s, mv, h, hand);
      const fkN = b.primary.sweepN;
      const spN = specSweepNormal(sp.yawOff || 0, sp.roll || 0, sp.pitch || 0, sp.spinDir || 1);
      const dotN = dot3(fkN, spN);
      const alignDeg = Math.acos(clamp(dotN, -1, 1)) * (180 / Math.PI);
      const inclFk = Math.acos(clamp(Math.abs(fkN[1]), 0, 1)) * (180 / Math.PI);
      const inclSp = Math.acos(clamp(Math.abs(spN[1]), 0, 1)) * (180 / Math.PI);
      const spinOk = dotN > 0;
      const peakDir = specPeakDir(sp.yawOff || 0, sp.roll || 0, sp.pitch || 0, sp.spinDir || 1, 0.38);
      const peakFwd = dot3(peakDir, [0, 0, 1]);
      const peakOk = peakFwd >= 0.5;
      const shellOk = sp.shellTier === 2 || sp.shellTier === 3;
      const durOk = sp.dur >= 0.22 && sp.dur <= 0.46;
      const ok = alignDeg <= 5.0 && spinOk && peakOk && shellOk && durOk;
      if (!ok) {
        fail++;
        stageOk = false;
      }
      console.log(
        `${String(s).padStart(5)} | ${String(h).padStart(4)} | ${String(b.useHand).padStart(4)} | ${b.u0.toFixed(2)}..${b.u1.toFixed(2)} | ${inclFk.toFixed(1).padStart(5)}° | ${inclSp.toFixed(1).padStart(5)}° | ${alignDeg.toFixed(1).padStart(7)}° | ${dotN.toFixed(3).padStart(6)} | ${spinOk ? "  OK  " : " FAIL "} | ${peakFwd.toFixed(2).padStart(7)} | ${String(sp.shellTier).padStart(6)} | ${sp.dur.toFixed(2).padStart(5)} | ${ok ? "PASS" : "FAIL"}`
      );
    }
    if (stageOk) alignedStages++;
  }

  console.log(`\nALIGNED STAGES: ${alignedStages}/12 | TOTAL FAILURES: ${fail}`);
  process.exit(fail > 0 ? 1 : 0);
}

export {
  sandbox,
  sk,
  skSource,
  loadHeadlessContext,
  evalFK,
  sampleBeat,
  extractSpecsFromSource,
  clampHumanoidPose,
  specSweepNormal,
  specPeakDir,
  analyzeBladePath,
  chooseYawForFront,
  rotX,
  rotY,
  rotZ,
  clamp,
  dot3,
  norm3,
};
