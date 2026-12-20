#!/usr/bin/env node
/**
 * Headless Curve-First Slash & IK Feasibility Sandbox.
 * Compares 3 slash alignment methods on identical 3D blade trajectories using
 * exact WGSL slash_crescent.wgsl transform + elliptical crescent math:
 *   - Method A (current):  existing SLASH_PLANE_SPECS from src/game/18_combat_vfx.js
 *   - Method B (fitted):   WGSL-aware 3D fitted static plane (yawOff, roll, pitch, offX, yOff, fwdOff, radius)
 *   - Method C (blade3pt): dynamic 3-point basis plane from (startTip, midTip, endTip)
 *
 * Outputs AI-readable report.json + clean matte Front/Side/Top SVG overlays.
 *
 * Usage:
 *   node tools/slash_sandbox.mjs [--mode=single|dual] [--stage=1] [--guide=kesa] [--out=dir] [--check]
 *   node tools/slash_sandbox.mjs --input=live_swing.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  sandbox,
  sk,
  skSource,
  evalFK,
  extractSpecsFromSource,
  specSweepNormal,
  analyzeBladePath,
  chooseYawForFront,
  rotX,
  rotY,
  rotZ,
  clamp,
  dot3,
  norm3,
} from "./calibrate_slash_planes.mjs";
import {
  GUIDE_PRESETS,
  analyzeSwingDynamics,
  solveGuideFeasibility,
} from "./ik_curve_solver.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

// Parse CLI flags
const args = process.argv.slice(2);
function getArg(name, fallback = null) {
  const pref = `--${name}=`;
  const hit = args.find((a) => a.startsWith(pref));
  return hit ? hit.slice(pref.length) : fallback;
}
const MODE = getArg("mode", "single");
const STAGE_FILTER = getArg("stage") ? parseInt(getArg("stage"), 10) : null;
const GUIDE_NAME = getArg("guide", null);
const INPUT_FILE = getArg("input", null);
const OUT_DIR = path.resolve(ROOT, getArg("out", "vfx_renders/slash_sandbox"));
const CHECK_MODE = args.includes("--check");

// Exact slash_crescent.wgsl constants
const WGSL_A0 = -2.57611; // -0.82 * pi
const WGSL_A1 =  2.07345; //  0.66 * pi

function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
function dist3(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

// Replicate exact slash_crescent.wgsl outer arc polyline in world space (origin=[0,0,0] relative to heroRootY)
function sampleWgslCrescentArc(spec, life = 0.38, numPts = 28) {
  const s = (spec.spinDir || 1) < 0 ? -1 : 1;
  const expand = 1.0 + 0.12 * (1.0 - Math.pow(Math.max(1e-5, 1.0 - life), 3.0));
  const radScale = (spec.radius || 1.42) * expand;
  const whipEase = 1.0 - Math.pow(Math.max(1e-5, 1.0 - life), 3.2);
  const planeTwist = s * (-0.28 + whipEase * 0.44);
  const center = [spec.offX || 0, spec.yOff || 1.0, spec.fwdOff || 0];

  const pts = [];
  for (let i = 0; i < numPts; i++) {
    const u = i / (numPts - 1);
    const theta = WGSL_A0 + u * (WGSL_A1 - WGSL_A0);
    const rOuter = 0.88 + 0.06 * Math.sin((u - 0.16) * 3.51858);
    // Invert orbX = px + 0.11, orbY = py * 0.89 where px = localPos.x * s, py = localPos.z
    const orbX = rOuter * Math.cos(theta);
    const orbY = rOuter * Math.sin(theta);
    const lx = (orbX - 0.11) * s;
    const lz = orbY / 0.89;
    let p = [lx, 0, lz];
    p = scale3(rotY(p, planeTwist), radScale);
    p = rotX(p, spec.pitch || 0);
    p = rotZ(p, spec.roll || 0);
    p = rotY(p, spec.yawOff || 0);
    pts.push(add3(center, p));
  }
  return pts;
}

// Evaluate a 3D dynamic circle arc fitted through 3 actual points (startTip, midTip, endTip)
function fit3PointArc(p0, p1, p2, numPts = 28) {
  const v1 = sub3(p1, p0);
  const v2 = sub3(p2, p0);
  const nRaw = cross3(v1, v2);
  const nLen = len3(nRaw);
  const centroid = scale3(add3(add3(p0, p1), p2), 1 / 3);
  if (nLen < 1e-5) {
    // Degenerate linear trajectory (e.g. dive slam) -> interpolate straight line
    const pts = [];
    for (let i = 0; i < numPts; i++) {
      const t = i / (numPts - 1);
      pts.push(add3(p0, scale3(sub3(p2, p0), t)));
    }
    return { center: centroid, radius: dist3(p0, p2) * 0.5, normal: [0, 0, 1], arcPts: pts, degenerate: true };
  }
  const normal = scale3(nRaw, 1 / nLen);
  const uAxis = norm3(sub3(p0, p1));
  const vAxis = cross3(normal, uAxis);

  // Project onto 2D basis (p0 -> A, p1 -> B, p2 -> C)
  const rel = (p) => [dot3(sub3(p, p1), uAxis), dot3(sub3(p, p1), vAxis)];
  const [ax, ay] = rel(p0);
  const [cx, cy] = rel(p2);
  const denom = 2 * (ax * cy - ay * cx);
  if (Math.abs(denom) < 1e-5) {
    const pts = [];
    for (let i = 0; i < numPts; i++) {
      const t = i / (numPts - 1);
      pts.push(add3(p0, scale3(sub3(p2, p0), t)));
    }
    return { center: centroid, radius: dist3(p0, p2) * 0.5, normal, arcPts: pts, degenerate: true };
  }
  const a2 = ax * ax + ay * ay;
  const c2 = cx * cx + cy * cy;
  const ux = (cy * a2 - ay * c2) / denom;
  const uy = (ax * c2 - cx * a2) / denom;
  const center = add3(p1, add3(scale3(uAxis, ux), scale3(vAxis, uy)));
  const radius = Math.min(3.0, Math.hypot(ux, uy));

  const angOf = (p) => {
    const d = sub3(p, center);
    return Math.atan2(dot3(d, vAxis), dot3(d, uAxis));
  };
  let aStart = angOf(p0);
  let aMid = angOf(p1);
  let aEnd = angOf(p2);
  const unwrap = (a, ref) => {
    let out = a;
    while (out - ref > Math.PI) out -= 2 * Math.PI;
    while (out - ref < -Math.PI) out += 2 * Math.PI;
    return out;
  };
  aMid = unwrap(aMid, aStart);
  aEnd = unwrap(aEnd, aMid);

  const arcPts = [];
  for (let i = 0; i < numPts; i++) {
    const t = i / (numPts - 1);
    const ang = aStart + (aEnd - aStart) * t;
    arcPts.push(add3(center, add3(scale3(uAxis, Math.cos(ang) * radius), scale3(vAxis, Math.sin(ang) * radius))));
  }
  return { center, radius, normal, arcPts, degenerate: false };
}

function minDistToPolyline(pt, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = dist3(pt, poly[i]);
    if (d < best) best = d;
  }
  return best;
}

function polylineCentroid(poly) {
  let x = 0, y = 0, z = 0;
  for (const p of poly) { x += p[0]; y += p[1]; z += p[2]; }
  return [x / poly.length, y / poly.length, z / poly.length];
}

function avgRadiusFrom(poly, center) {
  let s = 0;
  for (const p of poly) s += dist3(p, center);
  return s / poly.length;
}

function evaluateArcAgainstTips(tipPts, arcPts, arcCenter, arcNormal, tipAnalysis, beatU, onsetU, effectiveRadius) {
  let sumErr = 0;
  let maxErr = 0;
  for (const pt of tipPts) {
    const d = minDistToPolyline(pt, arcPts);
    sumErr += d;
    if (d > maxErr) maxErr = d;
  }
  const meanErr = sumErr / Math.max(1, tipPts.length);

  const arcCentroid = polylineCentroid(arcPts);
  const cOff = sub3(arcCentroid, tipAnalysis.centroid);
  const cOffLen = len3(cOff);

  const tipRad = avgRadiusFrom(tipPts, arcCenter);
  const radErr = effectiveRadius - tipRad;

  const dotN = dot3(tipAnalysis.sweepN, arcNormal);
  const alignDeg = Math.acos(clamp(Math.abs(dotN), 0, 1)) * (180 / Math.PI);
  const spinMatch = dotN >= 0;

  let minY = Infinity;
  for (const p of arcPts) if (p[1] < minY) minY = p[1];
  const groundPenM = minY < 0 ? -minY : 0;

  const timingLagU = beatU - onsetU;

  // Weighted 0..100 composite score (higher is better)
  const penalty =
    maxErr * 45 +
    meanErr * 65 +
    cOffLen * 25 +
    Math.abs(radErr) * 18 +
    alignDeg * 0.65 +
    groundPenM * 60 +
    Math.abs(timingLagU) * 40 +
    (spinMatch ? 0 : 25);
  const score = clamp(100 - penalty, 0, 100);

  return {
    meanTipErrorM: +meanErr.toFixed(3),
    maxTipErrorM: +maxErr.toFixed(3),
    centroidOffsetM: cOff.map((v) => +v.toFixed(3)),
    centroidOffsetLenM: +cOffLen.toFixed(3),
    radiusErrorM: +radErr.toFixed(3),
    alignDeg: +alignDeg.toFixed(1),
    spinMatch,
    groundPenM: +groundPenM.toFixed(3),
    timingLagU: +timingLagU.toFixed(3),
    score: +score.toFixed(1),
    pass: maxErr <= 0.20 && meanErr <= 0.12 && alignDeg <= 5.0 && groundPenM <= 0.05 && Math.abs(timingLagU) <= 0.06,
  };
}

// Compute onset normalized time u where blade tip speed crosses 35% of peak speed
function findSwingOnsetU(samples, speeds) {
  if (!speeds.length) return samples[0]?.u ?? 0.2;
  const maxSpd = Math.max(...speeds);
  const thresh = maxSpd * 0.35;
  for (let i = 0; i < speeds.length; i++) {
    if (speeds[i] >= thresh) return samples[i].u;
  }
  return samples[0].u;
}

// Method B: WGSL-aware fitted static plane (solves normal, center offset & effective radius)
function solveFittedSpec(tipPts, tipAnalysis, onsetU, fallbackDur = 0.28) {
  const spinDir = Math.abs(tipAnalysis.sweepN[1]) >= 0.2
    ? (tipAnalysis.sweepN[1] < 0 ? 1 : -1)
    : (tipAnalysis.Lnorm[1] < 0 ? 1 : -1);
  const solved = chooseYawForFront(tipAnalysis.sweepN, spinDir, [0, 0, 1]);

  // Estimate radius from trajectory bounding spread, compensating for WGSL rOuter (~0.90) & expand (~1.06)
  const rRaw = avgRadiusFrom(tipPts, tipAnalysis.centroid);
  const spread = Math.max(
    dist3(tipPts[0], tipPts[tipPts.length - 1]) * 0.55,
    rRaw * 1.15
  );
  const effRad = clamp(spread / (0.90 * 1.06), 0.85, 1.95);

  const spec = {
    yawOff: +solved.yawOff.toFixed(3),
    roll: +solved.roll.toFixed(3),
    pitch: +solved.pitch.toFixed(3),
    spinDir,
    radius: +effRad.toFixed(2),
    offX: 0,
    yOff: +clamp(tipAnalysis.centroid[1], 0.45, 1.65).toFixed(2),
    fwdOff: +clamp(tipAnalysis.centroid[2], -0.4, 0.85).toFixed(2),
    dur: fallbackDur,
    beatU: +onsetU.toFixed(2),
  };

  // One-step centroid correction so WGSL arc centroid matches actual blade centroid
  const trialArc = sampleWgslCrescentArc(spec, 0.38, 28);
  const trialCen = polylineCentroid(trialArc);
  spec.offX = +(spec.offX + (tipAnalysis.centroid[0] - trialCen[0])).toFixed(3);
  spec.yOff = +(spec.yOff + (tipAnalysis.centroid[1] - trialCen[1])).toFixed(3);
  spec.fwdOff = +(spec.fwdOff + (tipAnalysis.centroid[2] - trialCen[2])).toFixed(3);

  const arcPts = sampleWgslCrescentArc(spec, 0.38, 28);
  return { spec, arcPts, effectiveRadius: spec.radius * 0.90 * 1.06 };
}

// Sample real FK beat trajectory for a given stage/hit (supports single-sword or dual-sword mode)
function sampleStageBeatSamples(stage, mv, hitIdx, handHint) {
  const hits = mv.hits;
  const u0 = hitIdx === 0 ? mv.windupEnd : Math.max(mv.windupEnd, hits[hitIdx].u - 0.08);
  const u1 = hitIdx === hits.length - 1 ? mv.strikeEnd : Math.min(mv.strikeEnd, hits[hitIdx].u + 0.06);
  const steps = Math.max(12, Math.round(((u1 - u0) * mv.dur) / (1 / 60)));
  const samples = [];
  for (let i = 0; i <= steps; i++) {
    const u = u0 + (u1 - u0) * (i / steps);
    const fk = evalFK(stage, u, true);
    samples.push({
      u,
      baseR: fk.baseR,
      tipR: fk.tipR,
      baseL: fk.baseL,
      tipL: fk.tipL,
      leapY: fk.leapY,
    });
  }
  const useHand = MODE === "single" ? "R" : (handHint === "L" ? "L" : "R");
  const tipPts = samples.map((s) => (useHand === "L" ? s.tipL : s.tipR));
  const fullSamples = [];
  const fullSteps = 30;
  for (let i = 0; i <= fullSteps; i++) {
    const u = i / fullSteps;
    const fk = evalFK(stage, u, true);
    fullSamples.push({ u, tip: useHand === "L" ? fk.tipL : fk.tipR });
  }
  const dt = ((u1 - u0) * mv.dur) / Math.max(1, steps);
  const dtFull = mv.dur / fullSteps;
  const dynamics = analyzeSwingDynamics(fullSamples.map((s) => s.tip), dtFull, [0, sk.shoulderY, 0]);
  const analysis = analyzeBladePath(tipPts, [0, 0.90, 0]);
  const beatDynamics = analyzeSwingDynamics(tipPts, dt, [0, sk.shoulderY, 0]);
  const onsetU = findSwingOnsetU(samples, beatDynamics.speeds);
  return { u0, u1, useHand, samples, tipPts, analysis, dynamics, beatDynamics, onsetU };
}

// ---- Clean Matte Anti-AI-Slop SVG Rendering ----
const PAL = {
  bg: "#121214",
  panel: "#18181c",
  border: "#2e2e36",
  grid: "#25252c",
  text: "#ececf0",
  muted: "#9494a0",
  copper: "#b8733a", // Actual blade tip path
  gray: "#7a7a86",   // Method A: current
  cyan: "#5ea8be",   // Method B: fitted
  green: "#6fb58f",  // Method C: blade3pt
  red: "#c45858",
  ground: "#484852",
};

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderOrthoPanel(title, x, y, w, h, viewKey, curves, extraCircles = []) {
  // World bounds centered near character
  const cx = x + w * 0.5;
  const cy = y + h * 0.56;
  const scale = Math.min(w, h) * 0.25; // pixels per meter
  const proj = (p) => {
    if (viewKey === "front") return [cx + p[0] * scale, cy - (p[1] - 0.95) * scale];
    if (viewKey === "side")  return [cx + p[2] * scale, cy - (p[1] - 0.95) * scale];
    return [cx + p[0] * scale, cy - p[2] * scale];
  };

  let out = `<g>`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${PAL.panel}" stroke="${PAL.border}" stroke-width="1"/>`;
  out += `<text x="${x + 12}" y="${y + 20}" fill="${PAL.muted}" font-family="Segoe UI, sans-serif" font-size="11" font-weight="600">${esc(title)}</text>`;

  // Ground line (y = 0) on front & side views
  if (viewKey !== "top") {
    const [, gy] = proj([0, 0, 0]);
    if (gy > y + 26 && gy < y + h - 8) {
      out += `<line x1="${x + 10}" y1="${gy.toFixed(1)}" x2="${x + w - 10}" y2="${gy.toFixed(1)}" stroke="${PAL.ground}" stroke-width="1" stroke-dasharray="4 4"/>`;
      out += `<text x="${x + w - 34}" y="${(gy - 4).toFixed(1)}" fill="${PAL.muted}" font-family="Consolas, monospace" font-size="9">y=0</text>`;
    }
  }
  // Crosshair at hero center
  const [hx, hy] = proj([0, 0.95, 0]);
  out += `<line x1="${hx.toFixed(1)}" y1="${y + 28}" x2="${hx.toFixed(1)}" y2="${y + h - 10}" stroke="${PAL.grid}" stroke-width="1"/>`;
  out += `<line x1="${x + 10}" y1="${hy.toFixed(1)}" x2="${x + w - 10}" y2="${hy.toFixed(1)}" stroke="${PAL.grid}" stroke-width="1"/>`;
  out += `<circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="3" fill="${PAL.muted}"/>`;

  for (const c of extraCircles) {
    const [px, py] = proj(c.center);
    out += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(c.r * scale).toFixed(1)}" fill="none" stroke="${c.color}" stroke-width="1" stroke-dasharray="3 3" opacity="0.65"/>`;
  }

  for (const cv of curves) {
    if (!cv.pts || cv.pts.length < 2) continue;
    const dStr = cv.pts.map((p) => {
      const [px, py] = proj(p);
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    }).join(" ");
    const dash = cv.dash ? ` stroke-dasharray="${cv.dash}"` : "";
    out += `<polyline points="${dStr}" fill="none" stroke="${cv.color}" stroke-width="${cv.width || 2}" stroke-linecap="round" stroke-linejoin="round" opacity="${cv.opacity ?? 1}"${dash}/>`;
    if (cv.dots) {
      const [sx, sy] = proj(cv.pts[0]);
      const [ex, ey] = proj(cv.pts[cv.pts.length - 1]);
      out += `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="3.5" fill="${cv.color}"/>`;
      out += `<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="3.5" fill="#121214" stroke="${cv.color}" stroke-width="2"/>`;
    }
  }
  out += `</g>`;
  return out;
}

function writeStageSvg(outPath, stageReport, firstBeatVisual) {
  const W = 1020, H = 400;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  svg += `<rect width="${W}" height="${H}" fill="${PAL.bg}"/>`;
  svg += `<text x="24" y="30" fill="${PAL.text}" font-family="Segoe UI, sans-serif" font-size="16" font-weight="600">Stage ${stageReport.stage}: ${esc(stageReport.name)} (${MODE})</text>`;
  svg += `<text x="24" y="50" fill="${PAL.muted}" font-family="Consolas, monospace" font-size="11">Copper = Blade Tip | Gray = current | Cyan = fitted | Green = blade3pt | peakSpeed=${stageReport.dynamics.peakTipSpeedMs} m/s | snapBack=${stageReport.dynamics.snapBackDetected ? "YES (" + stageReport.dynamics.snapBackAngleDeg + "°)" : "NO"}</text>`;

  const curves = [
    { pts: firstBeatVisual.currentArc, color: PAL.gray, width: 2, dash: "4 3", opacity: 0.85 },
    { pts: firstBeatVisual.fittedArc,  color: PAL.cyan, width: 2.5, opacity: 0.9 },
    { pts: firstBeatVisual.blade3ptArc, color: PAL.green, width: 2.5, opacity: 0.9 },
    { pts: firstBeatVisual.tipPts,     color: PAL.copper, width: 3.5, opacity: 1.0, dots: true },
  ];
  const pw = 312, ph = 290, py = 68;
  svg += renderOrthoPanel("FRONT VIEW (XY)", 24, py, pw, ph, "front", curves);
  svg += renderOrthoPanel("SIDE VIEW (ZY)",  354, py, pw, ph, "side",  curves);
  svg += renderOrthoPanel("TOP VIEW (XZ)",   684, py, pw, ph, "top",   curves);

  const b0 = stageReport.beats[0];
  if (b0) {
    svg += `<text x="24" y="382" fill="${PAL.muted}" font-family="Consolas, monospace" font-size="11">Beat 0  |  current: err=${b0.methods.current.maxTipErrorM}m score=${b0.methods.current.score}  |  fitted: err=${b0.methods.fitted.maxTipErrorM}m score=${b0.methods.fitted.score}  |  blade3pt: err=${b0.methods.blade3pt.maxTipErrorM}m score=${b0.methods.blade3pt.score}</text>`;
  }
  svg += `</svg>`;
  fs.writeFileSync(outPath, svg, "utf8");
}

function writeOverviewSvg(outPath, stages) {
  const cols = 4, rows = Math.ceil(stages.length / cols);
  const cw = 280, ch = 220, pad = 16;
  const W = cols * cw + (cols + 1) * pad;
  const H = 64 + rows * ch + (rows + 1) * pad;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  svg += `<rect width="${W}" height="${H}" fill="${PAL.bg}"/>`;
  svg += `<text x="${pad}" y="30" fill="${PAL.text}" font-family="Segoe UI, sans-serif" font-size="18" font-weight="600">Slash Alignment Sandbox Overview (${MODE} mode)</text>`;
  svg += `<text x="${pad}" y="50" fill="${PAL.muted}" font-family="Consolas, monospace" font-size="11">Copper = Blade Tip | Gray = current | Cyan = fitted | Green = blade3pt</text>`;

  stages.forEach((st, idx) => {
    const col = idx % cols, row = Math.floor(idx / cols);
    const x = pad + col * (cw + pad);
    const y = 64 + pad + row * (ch + pad);
    const vis = st._vis0;
    const curves = [
      { pts: vis.currentArc, color: PAL.gray, width: 1.8, dash: "4 3", opacity: 0.8 },
      { pts: vis.fittedArc,  color: PAL.cyan, width: 2.0, opacity: 0.88 },
      { pts: vis.blade3ptArc, color: PAL.green, width: 2.0, opacity: 0.9 },
      { pts: vis.tipPts,     color: PAL.copper, width: 2.8, opacity: 1.0, dots: true },
    ];
    svg += renderOrthoPanel(`#${st.stage} ${st.name.slice(0, 22)}`, x, y, cw, ch, "front", curves);
    const b0 = st.beats[0];
    if (b0) {
      svg += `<text x="${x + 12}" y="${y + ch - 10}" fill="${PAL.muted}" font-family="Consolas, monospace" font-size="10">A:${b0.methods.current.score}  B:${b0.methods.fitted.score}  C:${b0.methods.blade3pt.score}</text>`;
    }
  });
  svg += `</svg>`;
  fs.writeFileSync(outPath, svg, "utf8");
}

function writeGuideSvg(outPath, guideRes) {
  const W = 1020, H = 415;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  svg += `<rect width="${W}" height="${H}" fill="${PAL.bg}"/>`;
  const statusCol = guideRes.feasible ? PAL.green : PAL.red;
  svg += `<text x="24" y="30" fill="${PAL.text}" font-family="Segoe UI, sans-serif" font-size="16" font-weight="600">Curve-First Guide Check: ${esc(guideRes.name)}</text>`;
  svg += `<text x="${W - 24}" y="30" text-anchor="end" fill="${statusCol}" font-family="Consolas, monospace" font-size="14" font-weight="700">${guideRes.feasible ? "FEASIBLE" : "VIOLATIONS"}</text>`;
  svg += `<text x="24" y="50" fill="${PAL.muted}" font-family="Consolas, monospace" font-size="11">Copper = Blade Tip Guide | Cyan = Derived Hand Path | Gray dashed = Max Arm Reach (${guideRes.reachShellM[1]}m) | peakSpeed=${guideRes.dynamics.peakTipSpeedMs} m/s | KE=${guideRes.dynamics.peakKineticEnergyJ}J</text>`;

  const curves = [
    { pts: guideRes.handPoints, color: PAL.cyan, width: 2.2, opacity: 0.9, dots: true },
    { pts: guideRes.tipPoints,  color: PAL.copper, width: 3.5, opacity: 1.0, dots: true },
  ];
  const reachCircle = [{ center: guideRes.shRPoints[Math.floor(guideRes.shRPoints.length / 2)], r: guideRes.reachShellM[1], color: PAL.gray }];
  const pw = 312, ph = 290, py = 68;
  svg += renderOrthoPanel("FRONT VIEW (XY)", 24, py, pw, ph, "front", curves, reachCircle);
  svg += renderOrthoPanel("SIDE VIEW (ZY)",  354, py, pw, ph, "side",  curves, reachCircle);
  svg += renderOrthoPanel("TOP VIEW (XZ)",   684, py, pw, ph, "top",   curves, reachCircle);

  const msg = guideRes.hints.length ? guideRes.hints[0] : "All points reachable, ground-safe, zero elbow flips, smooth follow-through deceleration.";
  svg += `<text x="24" y="388" fill="${statusCol}" font-family="Consolas, monospace" font-size="11">${esc(msg)}</text>`;
  svg += `</svg>`;
  fs.writeFileSync(outPath, svg, "utf8");
}

// ---- Main Runner ----
fs.mkdirSync(OUT_DIR, { recursive: true });
const specs = extractSpecsFromSource();
if (!specs) {
  console.error("[FAIL] Could not extract SLASH_PLANE_SPECS from src/game/18_combat_vfx.js");
  process.exit(1);
}

const report = {
  generatedAt: new Date().toISOString(),
  skeletonSource: skSource,
  mode: MODE,
  inputFile: INPUT_FILE,
  stages: [],
  guideCheck: null,
  summary: { totalBeats: 0, currentPass: 0, fittedPass: 0, blade3ptPass: 0, snapBackStages: [] },
};

if (INPUT_FILE) {
  // Optional live post-IK/post-ground-clamp JSON evaluation
  const live = JSON.parse(fs.readFileSync(path.resolve(INPUT_FILE), "utf8"));
  const tipPts = live.samples.map((s) => s.tipR || s.tip);
  const analysis = analyzeBladePath(tipPts, [0, 0.9, 0]);
  const fitted = solveFittedSpec(tipPts, analysis, live.samples[0]?.u ?? 0.25);
  const fit3 = fit3PointArc(analysis.startPt, analysis.midPt, analysis.endPt);
  console.log(`Loaded live capture: stage=${live.stage}, samples=${tipPts.length}, fitted.maxErr=${evaluateArcAgainstTips(tipPts, fitted.arcPts, polylineCentroid(fitted.arcPts), specSweepNormal(fitted.spec.yawOff, fitted.spec.roll, fitted.spec.pitch, fitted.spec.spinDir), analysis, fitted.spec.beatU, live.samples[0]?.u ?? 0.25, fitted.effectiveRadius).maxTipErrorM}m`);
  report.live = { stage: live.stage, fittedSpec: fitted.spec, blade3ptRadius: +fit3.radius.toFixed(3) };
}

const stageList = STAGE_FILTER ? [STAGE_FILTER] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
console.log(`\n=== AI SLASH ALIGNMENT SANDBOX (mode=${MODE}, skeleton=${skSource}) ===`);
console.log("Stage | Beat | CurrErr | CurrSc | FitErr | FitSc  | 3PtErr | 3PtSc  | SnapBack | Best");
console.log("------+------+---------+--------+--------+--------+--------+--------+----------+---------");

let checkFail = 0;
for (const s of stageList) {
  const mv = sandbox.ATTACK_MOVES[s];
  if (!mv) continue;
  const stSpecs = specs[s] || [];
  const stageReport = { stage: s, name: mv.name, beats: [], dynamics: null, _vis0: null };

  for (let h = 0; h < mv.hits.length; h++) {
    const curRaw = stSpecs[h] || {};
    const curSpec = Object.assign({ offX: 0, yOff: 1.0, fwdOff: 0.2, beatU: mv.windupEnd }, curRaw);
    const beat = sampleStageBeatSamples(s, mv, h, curSpec.hand || "auto");
    if (h === 0) stageReport.dynamics = beat.dynamics;

    // Method A: current
    const curArc = sampleWgslCrescentArc(curSpec, 0.38, 28);
    const curCenter = [curSpec.offX, curSpec.yOff, curSpec.fwdOff];
    const curN = specSweepNormal(curSpec.yawOff || 0, curSpec.roll || 0, curSpec.pitch || 0, curSpec.spinDir || 1);
    const mA = evaluateArcAgainstTips(beat.tipPts, curArc, curCenter, curN, beat.analysis, curSpec.beatU ?? beat.u0, beat.onsetU, (curSpec.radius || 1.42) * 0.90 * 1.06);

    // Method B: fitted (WGSL-aware)
    const fitted = solveFittedSpec(beat.tipPts, beat.analysis, beat.onsetU, curSpec.dur || 0.28);
    const fitCenter = [fitted.spec.offX, fitted.spec.yOff, fitted.spec.fwdOff];
    const fitN = specSweepNormal(fitted.spec.yawOff, fitted.spec.roll, fitted.spec.pitch, fitted.spec.spinDir);
    const mB = evaluateArcAgainstTips(beat.tipPts, fitted.arcPts, fitCenter, fitN, beat.analysis, fitted.spec.beatU, beat.onsetU, fitted.effectiveRadius);

    // Method C: blade3pt — pick pMid as the point with max perpendicular distance from chord p0..p2
    const chord = sub3(beat.analysis.endPt, beat.analysis.startPt);
    const chordDir = len3(chord) > 1e-4 ? scale3(chord, 1 / len3(chord)) : [1, 0, 0];
    let pMid = beat.analysis.midPt;
    let bestChordDist = -1;
    for (let pi = 1; pi < beat.tipPts.length - 1; pi++) {
      const v = sub3(beat.tipPts[pi], beat.analysis.startPt);
      const proj = scale3(chordDir, dot3(v, chordDir));
      const d = len3(sub3(v, proj));
      if (d > bestChordDist) { bestChordDist = d; pMid = beat.tipPts[pi]; }
    }
    const fit3 = fit3PointArc(beat.analysis.startPt, pMid, beat.analysis.endPt, 28);
    const mC = evaluateArcAgainstTips(beat.tipPts, fit3.arcPts, fit3.center, fit3.normal, beat.analysis, beat.onsetU, beat.onsetU, fit3.radius);

    const best = mC.score >= mB.score && mC.score >= mA.score ? "blade3pt" : (mB.score >= mA.score ? "fitted" : "current");
    report.summary.totalBeats++;
    if (mA.pass) report.summary.currentPass++;
    if (mB.pass) report.summary.fittedPass++;
    if (mC.pass) report.summary.blade3ptPass++;
    if (CHECK_MODE && !mA.pass) checkFail++;

    stageReport.beats.push({
      beatIdx: h,
      hand: beat.useHand,
      win: [+beat.u0.toFixed(2), +beat.u1.toFixed(2)],
      onsetU: +beat.onsetU.toFixed(2),
      methods: { current: mA, fitted: mB, blade3pt: mC },
      fittedSpec: fitted.spec,
      bestMethod: best,
    });
    if (h === 0) {
      stageReport._vis0 = {
        tipPts: beat.tipPts,
        currentArc: curArc,
        fittedArc: fitted.arcPts,
        blade3ptArc: fit3.arcPts,
      };
    }

    const snapStr = beat.dynamics.snapBackDetected ? `${beat.dynamics.snapBackAngleDeg.toFixed(0)}° YES` : "   no   ";
    console.log(
      `${String(s).padStart(5)} | ${String(h).padStart(4)} | ${mA.maxTipErrorM.toFixed(2).padStart(6)}m | ${mA.score.toFixed(1).padStart(6)} | ${mB.maxTipErrorM.toFixed(2).padStart(5)}m | ${mB.score.toFixed(1).padStart(6)} | ${mC.maxTipErrorM.toFixed(2).padStart(5)}m | ${mC.score.toFixed(1).padStart(6)} | ${snapStr} | ${best}`
    );
  }
  if (stageReport.dynamics && stageReport.dynamics.snapBackDetected) {
    report.summary.snapBackStages.push(s);
  }
  writeStageSvg(path.join(OUT_DIR, `stage_${String(s).padStart(2, "0")}.svg`), stageReport, stageReport._vis0);
  report.stages.push(stageReport);
}

writeOverviewSvg(path.join(OUT_DIR, "overview.svg"), report.stages);

// Always run Curve-First Kesa guide check when requested or on full run
const runGuideKey = GUIDE_NAME || (!STAGE_FILTER ? "kesa" : null);
if (runGuideKey && GUIDE_PRESETS[runGuideKey]) {
  const gRes = solveGuideFeasibility(GUIDE_PRESETS[runGuideKey], sk, 24);
  writeGuideSvg(path.join(OUT_DIR, `guide_${runGuideKey}.svg`), gRes);
  report.guideCheck = {
    name: gRes.name,
    feasible: gRes.feasible,
    reachShellM: gRes.reachShellM,
    allReachableR: gRes.allReachableR,
    allReachableL: gRes.allReachableL,
    maxReachExcessR: gRes.maxReachExcessR,
    maxReachExcessL: gRes.maxReachExcessL,
    groundClampCount: gRes.groundClampCount,
    elbowFlipCount: gRes.elbowFlipCount,
    clampedJoints: gRes.clampedJoints,
    dynamics: gRes.dynamics,
    hints: gRes.hints,
  };
  console.log(`\n[GUIDE CHECK: ${runGuideKey}] feasible=${gRes.feasible} | reachR=${gRes.allReachableR} | reachL=${gRes.allReachableL} | groundClamps=${gRes.groundClampCount} | peakSpeed=${gRes.dynamics.peakTipSpeedMs}m/s | snapBack=${gRes.dynamics.snapBackDetected}`);
  if (gRes.hints.length) gRes.hints.forEach((h) => console.log(`  - ${h}`));
}

// Strip internal SVG point buffers before saving report.json
const jsonOut = Object.assign({}, report, {
  stages: report.stages.map(({ _vis0, ...rest }) => rest),
});
fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(jsonOut, null, 2), "utf8");

console.log(`\nSUMMARY: beats=${report.summary.totalBeats} | PASS current=${report.summary.currentPass} fitted=${report.summary.fittedPass} blade3pt=${report.summary.blade3ptPass}`);
console.log(`SNAP-BACK STAGES: [${report.summary.snapBackStages.join(", ") || "none"}]`);
console.log(`OUTPUTS: ${path.relative(ROOT, OUT_DIR)}/ (report.json, overview.svg, stage_XX.svg)`);

if (CHECK_MODE && checkFail > 0) process.exit(1);
