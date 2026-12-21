// Toram Anim Studio — WebGPU Real-Hero Rig Engine Shim
// Reuses src/vfx_studio/stage.js and mounts the ACTUAL hero character rig from src/game/16_hero_character.js
// with zero code duplication: shaders, CFG, hero modules, and SLASH_PLANE_SPECS are loaded live from src/.

import { createStageRenderer } from "../vfx_studio/stage.js";

const STAGE_FLOOR_SHIFT = 0.60; // stage.js places floor at y = -0.60; shift so hero feet sit flush at y = 0.0

const HERO_SCRIPT_ORDER = [
  "./src/engine/00_math_frustum.js",
  "./src/engine/00d_proc_geo.js",
  "./src/engine/00e_anim_math.js",
  "./src/engine/00f_keyframe_clips.js",
  "./src/engine/00g_anim_graph_physics.js",
  "./src/engine/char_batcher.js",
  "./src/game/16b_hero_hair_face.js",
  "./src/game/16c_hero_body_outfit.js",
  "./src/game/16d_weapons.js",
  "./src/game/16_hero_character.js",
  "./src/game/18c_fireball_3d.js",
];

const SHADER_FILES = {
  animeCharacter: "./src/shaders/world/anime_character.wgsl",
  faceDecal: "./src/shaders/world/face_decal.wgsl",
  dirShadowCaster: "./src/shaders/engine/dir_shadow_caster.wgsl",
  slashCrescent: "./src/shaders/world/slash_crescent.wgsl",
  combatVfx: "./src/shaders/world/combat_vfx.wgsl",
  fireball3d: "./src/shaders/world/fireball_3d.wgsl",
};

export function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.onload = () => resolve(src);
    s.onerror = () => reject(new Error(`Failed to load script: ${src}`));
    document.head.appendChild(s);
  });
}

export async function loadLiveGlobals() {
  const [cfgRes, heroModelRes, vfxSrcRes, ...shaderRes] = await Promise.all([
    fetch("./src/config/game_config.json"),
    fetch("./src/config/hero_model.json"),
    fetch("./src/game/18_combat_vfx.js"),
    ...Object.values(SHADER_FILES).map((u) => fetch(u)),
  ]);
  if (!cfgRes.ok) throw new Error("Failed to fetch game_config.json");
  const cfg = await cfgRes.json();
  window.CFG = Object.freeze(cfg);

  if (heroModelRes.ok) {
    const heroModelBase = await heroModelRes.json();
    window.HERO_MODEL_BASE = Object.freeze(heroModelBase);
  }

  const wgsl = {};
  const keys = Object.keys(SHADER_FILES);
  for (let i = 0; i < keys.length; i++) {
    if (!shaderRes[i].ok) throw new Error(`Failed to fetch shader: ${SHADER_FILES[keys[i]]}`);
    wgsl[keys[i]] = await shaderRes[i].text();
  }
  window.WGSL = Object.freeze(wgsl);

  // Extract default SLASH_PLANE_SPECS directly from src/game/18_combat_vfx.js so studio never drifts
  let slashSpecs = {};
  if (vfxSrcRes.ok) {
    const vfxText = await vfxSrcRes.text();
    slashSpecs = parseSlashPlaneSpecs(vfxText);
  }

  for (const src of HERO_SCRIPT_ORDER) {
    await loadScript(src);
  }

  return { cfg, wgsl, slashSpecs };
}

function parseSlashPlaneSpecs(source) {
  const marker = "const SLASH_PLANE_SPECS = Object.freeze(";
  const start = source.indexOf(marker);
  if (start === -1) return {};
  const braceStart = source.indexOf("{", start + marker.length);
  if (braceStart === -1) return {};

  // Balanced-brace scan (indentation-independent, skips string literals & line comments)
  let depth = 0;
  let braceEnd = -1;
  let inStr = null;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (inStr) {
      if (ch === "\\") { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === "/" && next === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length : nl;
      continue;
    }
    if (ch === "/" && next === "*") {
      const endC = source.indexOf("*/", i + 2);
      i = endC === -1 ? source.length : endC + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) { braceEnd = i; break; }
    }
  }
  if (braceEnd === -1) return {};

  const expr = source.slice(braceStart, braceEnd + 1);
  try {
    const parsed = parseSafeObjectLiteral(expr);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out = {};
    for (const k of Object.keys(parsed)) {
      const idx = Number(k);
      const arr = parsed[k];
      if (!Number.isFinite(idx) || !Array.isArray(arr)) continue;
      out[idx] = arr
        .filter((sp) => sp && typeof sp === "object" && !Array.isArray(sp))
        .map((sp) => Object.assign({ beatU: null }, sp));
    }
    return out;
  } catch (err) {
    console.warn("Could not parse SLASH_PLANE_SPECS:", err);
    return {};
  }
}

// Safely parses a static JS object literal wrapped in Object.freeze(...) into JSON
// with zero Function()/eval() execution (CSP-safe and immune to code injection).
function parseSafeObjectLiteral(expr) {
  // 1. Strip line & block comments while preserving string literals
  let noComments = "";
  let inStr = null;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    const next = expr[i + 1];
    if (inStr) {
      noComments += ch;
      if (ch === "\\" && i + 1 < expr.length) {
        noComments += expr[++i];
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      noComments += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      const nl = expr.indexOf("\n", i + 2);
      i = nl === -1 ? expr.length : nl;
      continue;
    }
    if (ch === "/" && next === "*") {
      const endC = expr.indexOf("*/", i + 2);
      i = endC === -1 ? expr.length : endC + 1;
      continue;
    }
    noComments += ch;
  }

  // 2. Unwrap Object.freeze( ... ) calls using balanced parentheses
  let unwrapped = "";
  const freezeRe = /Object\.freeze\s*\(/g;
  const closeStack = [];
  let parenDepth = 0;
  inStr = null;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inStr) {
      unwrapped += ch;
      if (ch === "\\" && i + 1 < noComments.length) {
        unwrapped += noComments[++i];
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      unwrapped += ch;
      continue;
    }
    if (ch === "O") {
      freezeRe.lastIndex = i;
      const m = freezeRe.exec(noComments);
      if (m && m.index === i) {
        closeStack.push(parenDepth);
        parenDepth++;
        i += m[0].length - 1;
        continue;
      }
    }
    if (ch === "(") {
      parenDepth++;
      unwrapped += ch;
      continue;
    }
    if (ch === ")") {
      parenDepth--;
      if (closeStack.length && closeStack[closeStack.length - 1] === parenDepth) {
        closeStack.pop();
        continue;
      }
      unwrapped += ch;
      continue;
    }
    unwrapped += ch;
  }

  // 3. Convert single-quoted strings, quote unquoted object keys, drop trailing commas
  let json = "";
  inStr = null;
  for (let i = 0; i < unwrapped.length; i++) {
    const ch = unwrapped[i];
    if (inStr) {
      if (ch === "\\" && i + 1 < unwrapped.length) {
        const nxt = unwrapped[++i];
        json += (inStr === "'" && nxt === "'") ? "'" : ("\\" + nxt);
      } else if (ch === inStr) {
        json += '"';
        inStr = null;
      } else if (inStr === "'" && ch === '"') {
        json += '\\"';
      } else {
        json += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      json += '"';
      continue;
    }
    json += ch;
  }

  // Quote unquoted identifier/numeric keys outside strings (split by string tokens)
  json = json.replace(/("(?:\\.|[^"\\])*")|([{,]\s*)([A-Za-z_$][\w$]*|\d+)(\s*:)/g, (match, strTok, prefix, key, suffix) => {
    if (strTok) return strTok;
    return `${prefix}"${key}"${suffix}`;
  });
  // Remove trailing commas outside strings
  json = json.replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (match, strTok, closing) => {
    if (strTok) return strTok;
    return closing;
  });

  return JSON.parse(json);
}

// ---------------------------------------------------------------------------
// Minimal 4x4 matrix math (column-major, WebGPU depth 0..1)
// ---------------------------------------------------------------------------
function mat4Identity(out) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

function mat4PerspectiveZO(out, fovy, aspect, near, far) {
  const safeFovy = Math.max(0.01, Math.min(Math.PI - 0.01, Number.isFinite(fovy) ? fovy : (42 * Math.PI) / 180));
  const safeAspect = Math.max(1e-4, Number.isFinite(aspect) ? aspect : 1);
  const f = 1.0 / Math.tan(safeFovy * 0.5);
  const range = near - far;
  if (!Number.isFinite(range) || Math.abs(range) < 1e-6) return mat4Identity(out);
  out.fill(0);
  out[0] = f / safeAspect;
  out[5] = f;
  out[10] = far / range;
  out[11] = -1;
  out[14] = (far * near) / range;
  return out;
}

function mat4LookAt(out, eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let zl = Math.hypot(zx, zy, zz);
  if (!Number.isFinite(zl) || zl < 1e-6) return mat4Identity(out);
  zx /= zl; zy /= zl; zz /= zl;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  let xl = Math.hypot(xx, xy, xz);
  if (!Number.isFinite(xl) || xl < 1e-5) {
    // Fallback up vector when view direction is collinear with up
    const fb = Math.abs(zx) < 0.9 ? [1, 0, 0] : [0, 0, -1];
    xx = fb[1] * zz - fb[2] * zy;
    xy = fb[2] * zx - fb[0] * zz;
    xz = fb[0] * zy - fb[1] * zx;
    xl = Math.hypot(xx, xy, xz) || 1;
  }
  xx /= xl; xy /= xl; xz /= xl;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function mat4Mul(out, a, b) {
  const lhs = out === a ? new Float32Array(a) : a;
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4 + 0], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4 + 0] = lhs[0] * b0 + lhs[4] * b1 + lhs[8]  * b2 + lhs[12] * b3;
    out[c * 4 + 1] = lhs[1] * b0 + lhs[5] * b1 + lhs[9]  * b2 + lhs[13] * b3;
    out[c * 4 + 2] = lhs[2] * b0 + lhs[6] * b1 + lhs[10] * b2 + lhs[14] * b3;
    out[c * 4 + 3] = lhs[3] * b0 + lhs[7] * b1 + lhs[11] * b2 + lhs[15] * b3;
  }
  return out;
}

function mat4Invert(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return mat4Identity(out);
  det = 1.0 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

export function projectPoint(vp, p, width, height) {
  if (!vp || !p || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8]  * p[2] + vp[12];
  const y = vp[1] * p[0] + vp[5] * p[1] + vp[9]  * p[2] + vp[13];
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  if (!Number.isFinite(w) || w <= 0.01 || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const ndcX = x / w;
  const ndcY = y / w;
  return [(ndcX * 0.5 + 0.5) * width, (0.5 - ndcY * 0.5) * height, w];
}

// ---------------------------------------------------------------------------
// 3D Geometry helpers for Slash Plane (Current vs blade3pt) & Guide Curves
// ---------------------------------------------------------------------------
function rotX(v, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}
function rotY(v, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}
function rotZ(v, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function evalCurrentSpecArc(spec, facingYaw = 0, leapY = 0, samples = 24, life = 0.35) {
  if (!spec) return [];
  const nSamples = Math.max(1, Math.floor(Number.isFinite(samples) ? samples : 24));
  const safeYaw = Number.isFinite(facingYaw) ? facingYaw : 0;
  const safeLeap = Number.isFinite(leapY) ? leapY : 0;
  const yaw = safeYaw + (Number.isFinite(spec.yawOff) ? spec.yawOff : 0);
  const r = (Number.isFinite(spec.radius) && spec.radius > 0) ? spec.radius : 1.4;
  const spin = (spec.spinDir != null ? spec.spinDir : -1) >= 0 ? 1 : -1;
  const safeLife = Number.isFinite(life) ? life : 0.35;
  const clampedLife = Math.max(0.0, Math.min(1.0, safeLife));
  // Exact WGSL slash_crescent.wgsl:124-135 expand & planeTwist + rotation order
  const expand = 1.0 + 0.12 * (1.0 - Math.pow(Math.max(1e-5, 1.0 - clampedLife), 3.0));
  const whipEase = 1.0 - Math.pow(Math.max(1e-5, 1.0 - clampedLife), 3.2);
  const planeTwist = spin * (-0.28 + whipEase * 0.44);
  const radScale = r * expand;
  const fwdOff = Number.isFinite(spec.fwdOff) ? spec.fwdOff : 0;
  const yOff = Number.isFinite(spec.yOff) ? spec.yOff : 1.0;
  const center = [
    Math.sin(safeYaw) * fwdOff,
    yOff + safeLeap,
    Math.cos(safeYaw) * fwdOff,
  ];
  const pts = [];
  for (let i = 0; i <= nSamples; i++) {
    const u = i / nSamples;
    const sweep = (u - 0.5) * 2.5 * spin;
    // Matches slash_crescent.wgsl XZ plane (planePos = localPos.xz) & dome camber
    const px = Math.cos(sweep) * 0.88 + 0.11;
    const pz = Math.sin(sweep) * 0.88 * 0.89;
    const lx = px * spin;
    const lz = pz;
    const r2 = Math.min(1.8, (lx * lx + lz * lz) / (1.28 * 1.28));
    const dome = (1.0 - r2 * 0.55) * 0.14;
    let v = [lx * radScale, dome * radScale, lz * radScale];
    v = rotY(v, planeTwist);
    v = rotX(v, Number.isFinite(spec.pitch) ? spec.pitch : 0);
    v = rotZ(v, Number.isFinite(spec.roll) ? spec.roll : 0);
    v = rotY(v, yaw);
    pts.push([center[0] + v[0], center[1] + v[1], center[2] + v[2]]);
  }
  return pts;
}

export function fitBlade3PtArc(points, samples = 28) {
  if (!points || points.length < 3) return null;
  const nSamples = Math.max(1, Math.floor(Number.isFinite(samples) ? samples : 28));
  const p0 = points[0];
  const p2 = points[points.length - 1];
  if (!p0 || !p2) return null;
  const chord = sub3(p2, p0);
  const chordLen = Math.hypot(chord[0], chord[1], chord[2]);
  if (!Number.isFinite(chordLen) || chordLen < 0.05) return null;
  const chordDir = [chord[0] / chordLen, chord[1] / chordLen, chord[2] / chordLen];

  // Choose pMid as the point with max perpendicular distance from chord p0..p2
  let bestIdx = Math.floor(points.length / 2);
  let bestDist = -1;
  for (let i = 1; i < points.length - 1; i++) {
    if (!points[i]) continue;
    const v = sub3(points[i], p0);
    const proj = dot3(v, chordDir);
    const perp = sub3(v, [chordDir[0] * proj, chordDir[1] * proj, chordDir[2] * proj]);
    const d = Math.hypot(perp[0], perp[1], perp[2]);
    if (Number.isFinite(d) && d > bestDist) { bestDist = d; bestIdx = i; }
  }
  const p1 = points[bestIdx];
  if (!p1) return null;

  const v1 = sub3(p1, p0);
  const v2 = sub3(p2, p0);
  const nRaw = cross3(v1, v2);
  const nLen = Math.hypot(nRaw[0], nRaw[1], nRaw[2]);
  if (nLen < 1e-4) return null;
  const n = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];

  // Local 2D basis (u, v) in plane
  const u = norm3(v1);
  const v = norm3(cross3(n, u));
  const x1 = dot3(v1, u), y1 = dot3(v1, v);
  const x2 = dot3(v2, u), y2 = dot3(v2, v);

  // Circumcircle of (0,0), (x1,y1), (x2,y2)
  const d = 2 * (x1 * y2 - y1 * x2);
  if (Math.abs(d) < 1e-4) return null;
  const r1Sq = x1 * x1 + y1 * y1;
  const r2Sq = x2 * x2 + y2 * y2;
  const cx = (y2 * r1Sq - y1 * r2Sq) / d;
  const cy = (x1 * r2Sq - x2 * r1Sq) / d;
  const radius = Math.hypot(cx, cy);
  if (!Number.isFinite(radius) || radius < 0.25 || radius > 4.5) return null;

  const center = add3(p0, add3([u[0] * cx, u[1] * cx, u[2] * cx], [v[0] * cy, v[1] * cy, v[2] * cy]));
  const a0 = Math.atan2(-cy, -cx);
  const a1 = Math.atan2(y1 - cy, x1 - cx);
  const a2 = Math.atan2(y2 - cy, x2 - cx);

  const wrap = (a) => {
    while (a <= -Math.PI) a += Math.PI * 2;
    while (a > Math.PI) a -= Math.PI * 2;
    return a;
  };
  let d01 = wrap(a1 - a0);
  let d12 = wrap(a2 - a1);
  let totalSweep = d01 + d12;
  if (Math.abs(totalSweep) > Math.PI * 1.95) totalSweep = Math.sign(totalSweep) * Math.PI * 1.95;

  const arcPts = [];
  for (let i = 0; i <= nSamples; i++) {
    const a = a0 + totalSweep * (i / nSamples);
    const cu = cx + Math.cos(a) * radius;
    const cv = cy + Math.sin(a) * radius;
    arcPts.push(add3(p0, add3([u[0] * cu, u[1] * cu, u[2] * cu], [v[0] * cv, v[1] * cv, v[2] * cv])));
  }

  return { center, normal: n, radius, arcPts, totalSweep };
}

export function evalGuideCurve(p0, p1, p2, samples = 28) {
  if (!p0 || !p1 || !p2) return [];
  const nSamples = Math.max(1, Math.floor(Number.isFinite(samples) ? samples : 28));
  const pts = [];
  for (let i = 0; i <= nSamples; i++) {
    const t = i / nSamples;
    const mt = 1 - t;
    pts.push([
      mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
      mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
      mt * mt * p0[2] + 2 * mt * t * p1[2] + t * t * p2[2],
    ]);
  }
  return pts;
}

export function computeArcDynamics(points, durationSec = 0.52, bladeMassKg = 1.6, bladeLenM = 1.08, leverRadiusM = null) {
  const safeMass = (Number.isFinite(bladeMassKg) && bladeMassKg >= 0) ? bladeMassKg : 1.6;
  const safeLen = (Number.isFinite(bladeLenM) && bladeLenM > 0) ? bladeLenM : 1.08;
  const safeDur = (Number.isFinite(durationSec) && durationSec > 0) ? durationSec : 0.52;
  const effLever = Math.max(0.35, Number.isFinite(leverRadiusM) ? leverRadiusM : (safeLen + 0.38));
  const inertia = (1 / 3) * safeMass * safeLen * safeLen;
  if (!points || points.length < 3) {
    return { speeds: [], peakSpeed: 0, inertia, peakKE: 0, peakTorque: 0, snapBack: false, minY: 0, groundClamps: 0, bladeMassKg: safeMass, bladeLenM: safeLen, leverRadiusM: effLever };
  }
  const dt = Math.max(0.01, safeDur / (points.length - 1));
  const speeds = [0];
  let peakSpeed = 0;
  let peakOmega = 0;
  let prevOmega = 0;
  let peakTorque = 0;
  let minY = Infinity;
  let groundClamps = 0;
  let snapBack = false;
  let prevDir = null;

  for (let i = 0; i < points.length; i++) {
    const py = points[i][1];
    if (Number.isFinite(py)) {
      if (py < minY) minY = py;
      if (py < 0.08) groundClamps++;
    }
    if (i > 0) {
      const dx = points[i][0] - points[i - 1][0];
      const dy = points[i][1] - points[i - 1][1];
      const dz = points[i][2] - points[i - 1][2];
      const dist = Math.hypot(dx, dy, dz);
      if (!Number.isFinite(dist)) {
        speeds.push(0);
        continue;
      }
      const speed = dist / dt;
      speeds.push(speed);
      if (speed > peakSpeed) peakSpeed = speed;
      const omega = speed / effLever;
      if (omega > peakOmega) peakOmega = omega;
      const alpha = Math.abs(omega - prevOmega) / dt;
      const torque = inertia * alpha;
      if (torque > peakTorque) peakTorque = torque;
      prevOmega = omega;

      if (dist > 0.04) {
        const dir = [dx / dist, dy / dist, dz / dist];
        if (prevDir) {
          const d = dot3(dir, prevDir);
          if (d < -0.55) {
            snapBack = true;
          }
        }
        prevDir = dir;
      }
    }
  }
  if (!Number.isFinite(minY)) minY = 0;
  const peakKE = 0.5 * inertia * peakOmega * peakOmega;
  return { speeds, peakSpeed, inertia, peakKE, peakTorque, snapBack, minY, groundClamps, bladeMassKg: safeMass, bladeLenM: safeLen, leverRadiusM: effLever };
}

export const GUIDE_KESA_PRESET = {
  P0: [-0.72, 1.88, 0.24],
  P1: [ 0.28, 1.18, 1.48],
  P2: [ 0.82, 0.28, 0.86],
};

// ---------------------------------------------------------------------------
// Footprint Contact, Foot-Slide, Center-of-Mass (CoM) & Gravity Balance Solver
// ---------------------------------------------------------------------------
const GRAVITY_MPS2 = 9.81;

function evalFootMetrics(mFoot, bio, prevPos, dt, rootOffsetXZ) {
  if (!mFoot) return null;
  const ax = mFoot[12], ay = mFoot[13], az = mFoot[14];
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) return null;
  const ox = rootOffsetXZ && Number.isFinite(rootOffsetXZ.x) ? rootOffsetXZ.x : 0;
  const oz = rootOffsetXZ && Number.isFinite(rootOffsetXZ.z) ? rootOffsetXZ.z : 0;
  const relX = ax - ox;
  const relZ = az - oz;
  const fLen = Math.hypot(mFoot[8], mFoot[9], mFoot[10]) || 1.0;
  const fx = mFoot[8] / fLen, fy = mFoot[9] / fLen, fz = mFoot[10] / fLen;
  const rx = mFoot[0], rz = mFoot[2];
  const rLen = Math.hypot(rx, rz) || 1.0;
  const ux = rx / rLen, uz = rz / rLen;
  const fzLen = Math.hypot(fx, fz) || 1.0;
  const dfx = fx / fzLen, dfz = fz / fzLen;

  const restAnkleY = Math.max(0.055, (bio && Number.isFinite(bio.ankleY) ? bio.ankleY : 0.0625) + 0.008);
  const bootDrop = Math.sqrt(Math.max(0.2, 1.0 - fy * fy)) * restAnkleY
    + (fy < 0 ? -fy * 0.105 : fy * 0.045);
  const soleY = ay - bootDrop;

  let status = "planted";
  if (soleY < -0.02) status = "sunk";
  else if (soleY > 0.05) status = "air";

  const halfL = (bio && Number.isFinite(bio.footLen) ? bio.footLen : 0.1686) * 0.56;
  const halfW = (bio && Number.isFinite(bio.legW) ? bio.legW : 0.0984) * 0.60;
  // Ground-projected footprint quad (y = 0)
  const corners = [
    [ax + dfx * halfL + ux * halfW, 0, az + dfz * halfL + uz * halfW],
    [ax + dfx * halfL - ux * halfW, 0, az + dfz * halfL - uz * halfW],
    [ax - dfx * halfL - ux * halfW, 0, az - dfz * halfL - uz * halfW],
    [ax - dfx * halfL + ux * halfW, 0, az - dfz * halfL + uz * halfW],
  ];

  let slideSpeed = 0;
  let sliding = false;
  let slideFrom = null;
  if (prevPos && prevPos.wasPlanted && Number.isFinite(prevPos.x) && Number.isFinite(prevPos.z) && status !== "air" && dt > 0.001 && dt < 0.2) {
    // Compare root-relative foot position so Step Lunge translation doesn't trigger false slides
    const dx = relX - prevPos.x;
    const dz = relZ - prevPos.z;
    slideSpeed = Math.hypot(dx, dz) / dt;
    if (slideSpeed > 0.25 && Math.hypot(dx, dz) > 0.004) {
      sliding = true;
      slideFrom = [prevPos.x + ox, 0, prevPos.z + oz];
    }
  }

  return {
    ankle: [ax, ay, az],
    relXZ: [relX, relZ],
    groundCenter: [ax, 0, az],
    soleY,
    status,
    corners,
    slideSpeed,
    sliding,
    slideFrom,
  };
}

function convexHullXZ(pts) {
  if (!pts || !pts.length) return [];
  const valid = pts.filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[2]));
  if (valid.length <= 3) return valid;
  const s = valid.sort((a, b) => (a[0] === b[0] ? a[2] - b[2] : a[0] - b[0]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[2] - o[2]) - (a[2] - o[2]) * (b[0] - o[0]);
  const lo = [];
  for (const p of s) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  const hi = [];
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
    hi.push(p);
  }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}

function pointToPolyMarginXZ(px, pz, poly) {
  if (!poly || poly.length < 3 || !Number.isFinite(px) || !Number.isFinite(pz)) return { inside: false, margin: -1.0 };
  // Detect polygon winding via signed area so both CCW and CW polygons classify accurately
  let signedArea2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    signedArea2 += a[0] * b[2] - b[0] * a[2];
  }
  if (!Number.isFinite(signedArea2) || Math.abs(signedArea2) < 1e-10) {
    return { inside: false, margin: -1.0 };
  }
  const orient = signedArea2 >= 0 ? 1 : -1;
  let inside = true;
  let minDist = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ez = b[2] - a[2];
    const eLenSq = ex * ex + ez * ez;
    if (eLenSq < 1e-12) continue;
    const c = (ex * (pz - a[2]) - ez * (px - a[0])) * orient;
    if (c < 0) inside = false;
    // Perpendicular distance from point to segment ab
    const t = Math.max(0, Math.min(1, ((px - a[0]) * ex + (pz - a[2]) * ez) / eLenSq));
    const projX = a[0] + ex * t;
    const projZ = a[2] + ez * t;
    const d = Math.hypot(px - projX, pz - projZ);
    if (d < minDist) minDist = d;
  }
  if (!Number.isFinite(minDist)) return { inside: false, margin: -1.0 };
  return { inside, margin: inside ? minDist : -minDist };
}

export function computeFootBalance(hero, prevState, dt = 0.016, rootOffsetXZ = null) {
  if (!hero || !hero.rig) return null;
  const r = hero.rig;
  const bio = hero.BIO || null;
  const prevL = prevState ? prevState.L : null;
  const prevR = prevState ? prevState.R : null;

  const footL = evalFootMetrics(r.mFootL, bio, prevL, dt, rootOffsetXZ);
  const footR = evalFootMetrics(r.mFootR, bio, prevR, dt, rootOffsetXZ);
  if (!footL || !footR) return null;

  if (prevState) {
    prevState.L = { x: footL.relXZ[0], z: footL.relXZ[1], wasPlanted: footL.status !== "air" };
    prevState.R = { x: footR.relXZ[0], z: footR.relXZ[1], wasPlanted: footR.status !== "air" };
  }

  // Weighted Center of Mass (Pelvis 26kg, Chest 21kg, Head 5kg, Right Blade 1.6kg)
  const pPel = r.mPelvis ? [r.mPelvis[12], r.mPelvis[13], r.mPelvis[14]] : [0, 0.60, 0];
  const pCh  = r.mChest  ? [r.mChest[12],  r.mChest[13],  r.mChest[14]]  : [0, 0.95, 0];
  const pHd  = r.mHead   ? [r.mHead[12],   r.mHead[13],   r.mHead[14]]   : [0, 1.27, 0];
  const sB = r.swordBaseWorld || pCh;
  const sT = r.swordTipWorld || pCh;
  const pSw = [(sB[0] + sT[0]) * 0.5, (sB[1] + sT[1]) * 0.5, (sB[2] + sT[2]) * 0.5];
  const wPel = 26.0, wCh = 21.0, wHd = 5.0, wSw = 1.6;
  const wTot = wPel + wCh + wHd + wSw;
  const com = [
    (pPel[0] * wPel + pCh[0] * wCh + pHd[0] * wHd + pSw[0] * wSw) / wTot,
    (pPel[1] * wPel + pCh[1] * wCh + pHd[1] * wHd + pSw[1] * wSw) / wTot,
    (pPel[2] * wPel + pCh[2] * wCh + pHd[2] * wHd + pSw[2] * wSw) / wTot,
  ];
  const comProj = [com[0], 0, com[2]];

  const supportPts = [];
  if (footL.status !== "air") supportPts.push(...footL.corners);
  if (footR.status !== "air") supportPts.push(...footR.corners);
  const supportPoly = supportPts.length >= 3 ? convexHullXZ(supportPts) : [];

  let balanceState = "AIR";
  let balanceMargin = 0;
  if (supportPoly.length >= 3) {
    const res = pointToPolyMarginXZ(com[0], com[2], supportPoly);
    balanceMargin = res.margin;
    if (res.inside) balanceState = "OK";
    else if (res.margin >= -0.12) balanceState = "LEAN";
    else balanceState = "FALL";
  }

  return {
    footL,
    footR,
    com,
    comProj,
    supportPoly,
    balanceState,
    balanceMargin,
    sliding: footL.sliding || footR.sliding,
  };
}

export function auditClipGravity(clip, durSec = 0.52) {
  if (!clip || !clip.length || !Number.isFinite(durSec) || durSec <= 0 || typeof window.evalKeyframeClip !== "function") {
    return { isAirborne: false, label: "N/A", ratio: null, maxLeapY: 0, airTime: 0 };
  }
  const samples = 24;
  const op = {};
  let maxLeapY = 0;
  let uStart = null;
  let uEnd = null;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    window.evalKeyframeClip(clip, u, op);
    const ly = Number.isFinite(op.leapY) ? op.leapY : 0;
    if (ly > maxLeapY) maxLeapY = ly;
    if (ly > 0.04) {
      if (uStart === null) uStart = u;
      uEnd = u;
    }
  }
  if (maxLeapY <= 0.08 || uStart === null || uEnd === null || uEnd <= uStart) {
    return { isAirborne: false, label: "N/A", ratio: null, maxLeapY, airTime: 0 };
  }
  const airTime = (uEnd - uStart) * durSec;
  const idealH = 0.125 * GRAVITY_MPS2 * airTime * airTime;
  const ratio = maxLeapY / Math.max(0.05, idealH);
  let label = "OK";
  if (ratio < 0.65) label = "FLOATY";
  else if (ratio > 1.35) label = "HEAVY";
  return { isAirborne: true, label, ratio, maxLeapY, airTime };
}

// ---------------------------------------------------------------------------
// Hand-Grip Detector (1H / 2H / Dual-Wield) — exact constants from 16_hero_character.js
// ---------------------------------------------------------------------------
function transformPointMat4(m, lx, ly, lz) {
  return [
    m[0] * lx + m[4] * ly + m[8]  * lz + m[12],
    m[1] * lx + m[5] * ly + m[9]  * lz + m[13],
    m[2] * lx + m[6] * ly + m[10] * lz + m[14],
  ];
}

function worldToLocalMat4Ortho(m, wx, wy, wz) {
  const dx = wx - m[12], dy = wy - m[13], dz = wz - m[14];
  return [
    m[0] * dx + m[1] * dy + m[2]  * dz,
    m[4] * dx + m[5] * dy + m[6]  * dz,
    m[8] * dx + m[9] * dy + m[10] * dz,
  ];
}

function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function classifyGripGap(gapM) {
  if (gapM < 0.015) return "LOCKED";
  if (gapM < 0.045) return "LOOSE";
  return "DETACHED";
}

export function computeHandGrip(hero, requestedMode = "auto", opts = {}) {
  if (!hero || !hero.rig) return null;
  const r = hero.rig;
  if (!r.mHandR || !r.mHandL || !r.mSword) return null;
  const bio = hero.BIO || {};
  const armW = Number.isFinite(bio.armW) ? bio.armW : 0.0723;
  const upperArmLen = Number.isFinite(bio.upperArmLen) ? bio.upperArmLen : 0.2867;
  const lowerArmLen = Number.isFinite(bio.lowerArmLen) ? bio.lowerArmLen : 0.2066;
  const waistHalfW = Number.isFinite(bio.waistHalfW) ? bio.waistHalfW : 0.1058;
  const L1 = Math.max(0.05, upperArmLen - armW * 0.22);
  const L2 = Math.max(0.05, lowerArmLen);
  const maxReachM = L1 + L2 - 0.008;

  // Resolve mode
  let mode = String(requestedMode || "auto").toUpperCase();
  if (mode === "AUTO") {
    const as = hero.animState;
    if (opts.hasLeftBladeBeat) mode = "DUAL";
    else if (as && as.twoHandSingleSword && as.twoHandLocked) mode = "2H";
    else mode = "1H";
  }
  if (mode !== "1H" && mode !== "2H" && mode !== "DUAL") mode = "2H";

  const shR = r.mShoulderR ? [r.mShoulderR[12], r.mShoulderR[13], r.mShoulderR[14]] : null;
  const shL = r.mShoulderL ? [r.mShoulderL[12], r.mShoulderL[13], r.mShoulderL[14]] : null;

  // Right hand sword mount: (0.014, -0.048, 0.030) in mHandR local space
  const pocketR = transformPointMat4(r.mHandR, 0.014, -0.048, 0.030);
  const hiltR = [r.mSword[12], r.mSword[13], r.mSword[14]];
  const gapR = dist3(pocketR, hiltR);
  const reachR = shR ? (dist3(shR, hiltR) / maxReachM) : 0;
  const statusR = classifyGripGap(gapR);

  // Left hand fist pocket: (-0.014, -0.048, 0.030) in mHandL local space
  const pocketL = transformPointMat4(r.mHandL, -0.014, -0.048, 0.030);
  let hiltL = null;
  let gapL = 0;
  let reachL = 0;
  let statusL = "FREE";
  let torsoClip = false;

  if (mode === "2H") {
    // Matches solveTwoHandHiltIK target (16_hero_character.js:2365-2367)
    const ch = r.mChest;
    const czX = ch ? ch[8] : 0, czY = ch ? ch[9] : 0, czZ = ch ? ch[10] : 1;
    hiltL = [
      r.mSword[12] - r.mSword[4] * 0.155 + czX * 0.038,
      r.mSword[13] - r.mSword[5] * 0.155 + czY * 0.038,
      r.mSword[14] - r.mSword[6] * 0.155 + czZ * 0.038,
    ];
    gapL = dist3(pocketL, hiltL);
    reachL = shL ? (dist3(shL, hiltL) / maxReachM) : 0;
    statusL = classifyGripGap(gapL);
  } else if (mode === "DUAL" && r.mSwordL) {
    hiltL = [r.mSwordL[12], r.mSwordL[13], r.mSwordL[14]];
    gapL = dist3(pocketL, hiltL);
    reachL = shL ? (dist3(shL, hiltL) / maxReachM) : 0;
    statusL = classifyGripGap(gapL);
  } else if (r.mChest) {
    // Free left hand torso penetration check
    const loc = worldToLocalMat4Ortho(r.mChest, pocketL[0], pocketL[1], pocketL[2]);
    if (Math.abs(loc[0]) < waistHalfW * 0.90 && Math.abs(loc[2]) < 0.068 && loc[1] > -0.22 && loc[1] < 0.16) {
      torsoClip = true;
      statusL = "CLIP";
    }
    reachL = shL ? (dist3(shL, pocketL) / maxReachM) : 0;
  }

  const handDistM = dist3(pocketR, pocketL);
  let overall = "OK";
  if (torsoClip || (mode === "2H" && handDistM < 0.065)) {
    overall = "CLIP";
  } else if (statusR === "DETACHED" || statusL === "DETACHED" || (mode === "2H" && reachL > 1.03)) {
    overall = "DETACHED";
  } else if (statusR === "LOOSE" || statusL === "LOOSE" || (mode === "2H" && reachL >= 0.92)) {
    overall = "TIGHT";
  }

  return {
    mode,
    maxReachM,
    handDistM,
    torsoClip,
    overall,
    right: { pocketWorld: pocketR, hiltWorld: hiltR, shoulderWorld: shR, gapM: gapR, reachPct: reachR * 100, status: statusR },
    left:  { pocketWorld: pocketL, hiltWorld: hiltL, shoulderWorld: shL, gapM: gapL, reachPct: reachL * 100, status: statusL },
  };
}

// ---------------------------------------------------------------------------
// Blade Cutting-Edge (Hasuji) & Training Dummy Hitbox Solver
// Exact mSword / mSwordL axes from 16_hero_character.js:2468-2492:
//   ±X (m[0..2]) = sharp cutting edges, +Y (m[4..6]) = blade length, ±Z (m[8..10]) = flat face
// ---------------------------------------------------------------------------
export function computeBladeEdgeMetrics(hero, prevTip, dt, hand = "R") {
  if (!hero || !hero.rig) return null;
  const r = hero.rig;
  const m = (hand === "L" && r.mSwordL) ? r.mSwordL : r.mSword;
  if (!m) return null;
  const tipLen = (hand === "L" && r.mSwordL) ? 1.06 : 1.08;
  const baseWorld = [m[12] + m[4] * 0.14, m[13] + m[5] * 0.14, m[14] + m[6] * 0.14];
  const tipWorld  = [m[12] + m[4] * tipLen, m[13] + m[5] * tipLen, m[14] + m[6] * tipLen];
  const midWorld  = [
    (baseWorld[0] + tipWorld[0]) * 0.5,
    (baseWorld[1] + tipWorld[1]) * 0.5,
    (baseWorld[2] + tipWorld[2]) * 0.5,
  ];
  const edgeAxis  = norm3([m[0], m[1], m[2]]);
  const bladeAxis = norm3([m[4], m[5], m[6]]);
  const flatAxis  = norm3([m[8], m[9], m[10]]);

  let speedMps = 0;
  let angleDeg = null;
  let alignPct = null;
  let status = "IDLE";
  if (prevTip && prevTip.length >= 3 && dt > 0.001 && dt < 0.25) {
    const vx = (tipWorld[0] - prevTip[0]) / dt;
    const vy = (tipWorld[1] - prevTip[1]) / dt;
    const vz = (tipWorld[2] - prevTip[2]) / dt;
    const rawSpeed = Math.hypot(vx, vy, vz);
    speedMps = Number.isFinite(rawSpeed) ? rawSpeed : 0;
    if (speedMps >= 0.6) {
      // Remove component along blade length (+Y) so only cutting sweep plane remains
      const vDotY = vx * bladeAxis[0] + vy * bladeAxis[1] + vz * bladeAxis[2];
      const px = vx - bladeAxis[0] * vDotY;
      const py = vy - bladeAxis[1] * vDotY;
      const pz = vz - bladeAxis[2] * vDotY;
      const pLen = Math.hypot(px, py, pz);
      if (pLen > 0.25) {
        const edgeCos = Math.min(1, Math.max(0, Math.abs((px * edgeAxis[0] + py * edgeAxis[1] + pz * edgeAxis[2]) / pLen)));
        angleDeg = Math.acos(edgeCos) * (180 / Math.PI);
        alignPct = edgeCos * 100;
        if (angleDeg <= 30) status = "EDGE";
        else if (angleDeg <= 60) status = "ANGLE";
        else status = "SLAP";
      }
    }
  }

  return { hand, baseWorld, tipWorld, midWorld, edgeAxis, bladeAxis, flatAxis, speedMps, angleDeg, alignPct, status };
}

export function intersectSegmentCylinderXZ(p0, p1, cx, cz, radius, yMin, yMax) {
  if (!p0 || !p1 || !Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(radius) || radius < 0 || !Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax < yMin) {
    return { hit: false, t: -1, point: null };
  }
  const ox = p0[0] - cx, oz = p0[2] - cz;
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const insideAt = (t) => {
    const y = p0[1] + dy * t;
    const x = p0[0] + dx * t;
    const z = p0[2] + dz * t;
    return y >= yMin && y <= yMax && Math.hypot(x - cx, z - cz) <= radius + 1e-4;
  };
  if (insideAt(0)) return { hit: true, t: 0, point: [p0[0], p0[1], p0[2]] };

  const a = dx * dx + dz * dz;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  let bestT = Infinity;
  if (a > 1e-8) {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
        if (t >= 0 && t <= 1) {
          const y = p0[1] + dy * t;
          if (y >= yMin && y <= yMax && t < bestT) bestT = t;
        }
      }
    }
  }
  // Check top and bottom cylinder end-caps for steep/vertical slashes entering through a cap
  if (Math.abs(dy) > 1e-8) {
    for (const yCap of [yMin, yMax]) {
      const t = (yCap - p0[1]) / dy;
      if (t >= 0 && t <= 1 && t < bestT) {
        const x = p0[0] + dx * t;
        const z = p0[2] + dz * t;
        if (Math.hypot(x - cx, z - cz) <= radius + 1e-4) bestT = t;
      }
    }
  }
  if (insideAt(1) && 1 < bestT) bestT = 1;
  if (!Number.isFinite(bestT)) return { hit: false, t: -1, point: null };
  return {
    hit: true,
    t: bestT,
    point: [p0[0] + dx * bestT, p0[1] + dy * bestT, p0[2] + dz * bestT],
  };
}

export function computeDummyHit(hero, dummy, hand = "R", edgeMetrics = null) {
  if (!hero || !hero.rig || !dummy) return { hit: false, point: null, hitHeight: 0, edgeStatus: "IDLE", edgeDeg: null };
  const em = edgeMetrics || computeBladeEdgeMetrics(hero, null, 0, hand);
  if (!em) return { hit: false, point: null, hitHeight: 0, edgeStatus: "IDLE", edgeDeg: null };
  const res = intersectSegmentCylinderXZ(em.baseWorld, em.tipWorld, dummy.x, dummy.z, dummy.radius, dummy.yMin, dummy.yMax);
  if (!res.hit) return { hit: false, point: null, hitHeight: 0, edgeStatus: em.status, edgeDeg: em.angleDeg };
  return {
    hit: true,
    point: res.point,
    hitHeight: res.point[1],
    edgeStatus: em.status,
    edgeDeg: em.angleDeg,
  };
}

// ---------------------------------------------------------------------------
// Multi-Zone Body Hitbox (HEAD / TORSO / ARM_L / ARM_R / LEGS) & Persistent Cut Marks
// ---------------------------------------------------------------------------
// Exact body zones matching the 3D wooden & straw Training Dummy (17_monsters_and_lod.js:1105-1138)
export const DUMMY_BODY_ZONES = Object.freeze([
  Object.freeze({ id: "HEAD",  label: "Head",  dx:  0.00, dz: 0.00, radius: 0.24, yMin: 1.38, yMax: 1.72, mult: 1.50, effect: "STAGGER", maxHp: 100, cutDrag: 0.55 }),
  Object.freeze({ id: "TORSO", label: "Torso", dx:  0.00, dz: 0.00, radius: 0.30, yMin: 0.71, yMax: 1.33, mult: 1.00, effect: "NORMAL",  maxHp: 200, cutDrag: 0.70 }),
  Object.freeze({ id: "ARM_L", label: "Arm L", dx:  0.42, dz: 0.00, radius: 0.14, yMin: 1.12, yMax: 1.38, mult: 0.75, effect: "GUARD",   maxHp: 80,  cutDrag: 0.50 }),
  Object.freeze({ id: "ARM_R", label: "Arm R", dx: -0.42, dz: 0.00, radius: 0.14, yMin: 1.12, yMax: 1.38, mult: 0.75, effect: "GUARD",   maxHp: 80,  cutDrag: 0.50 }),
  Object.freeze({ id: "LEGS",  label: "Legs",  dx:  0.00, dz: 0.00, radius: 0.24, yMin: 0.00, yMax: 0.71, mult: 0.85, effect: "TRIP",    maxHp: 120, cutDrag: 0.40 }),
]);

// Cleave falloff per zone hit within a single swing + blade sweet-spot scaling along segment t in [0..1]
export const CLEAVE_FALLOFF = Object.freeze([1.00, 0.55, 0.30]);

export function getInitialSwingMomentum(edgeStatus = "EDGE") {
  if (edgeStatus === "EDGE") return 1.15;
  if (edgeStatus === "ANGLE") return 0.85;
  if (edgeStatus === "SLAP") return 0.50;
  return 1.00;
}

export function consumeCutMomentum(momentum, zone, edgeStatus = "EDGE", isBroken = false) {
  if (!Number.isFinite(momentum) || momentum <= 0) {
    return { allowed: false, remaining: 0, dragCost: 0 };
  }
  if (isBroken) {
    return { allowed: true, remaining: momentum, dragCost: 0 };
  }
  const baseDrag = (zone && Number.isFinite(zone.cutDrag)) ? zone.cutDrag : 0.50;
  const slapMul = edgeStatus === "SLAP" ? 1.35 : 1.00;
  const dragCost = baseDrag * slapMul;
  return { allowed: true, remaining: Math.max(0, momentum - dragCost), dragCost };
}

export function getBladeSweetSpotMult(t) {
  if (!Number.isFinite(t)) return 1.00;
  if (t >= 0.55 && t <= 0.95) return 1.00;
  if (t < 0.25) return 0.72;
  return 0.88;
}

// Forgiving gameplay blade thickness/width padding (+0.18m), synced 1:1 with live game (18_combat_vfx.js)
export const BLADE_HIT_PAD = 0.18;

export function computeDummyZoneHits(hero, dummyOrigin, hand = "R", edgeMetrics = null) {
  if (!hero || !hero.rig || !dummyOrigin) return [];
  const em = edgeMetrics || computeBladeEdgeMetrics(hero, null, 0, hand);
  if (!em) return [];
  const ox = dummyOrigin.x || 0;
  const oz = dummyOrigin.z || 0;
  const hits = [];
  for (let i = 0; i < DUMMY_BODY_ZONES.length; i++) {
    const z = DUMMY_BODY_ZONES[i];
    const res = intersectSegmentCylinderXZ(
      em.baseWorld, em.tipWorld,
      ox + z.dx, oz + z.dz,
      z.radius + BLADE_HIT_PAD,
      z.yMin - BLADE_HIT_PAD * 0.45,
      z.yMax + BLADE_HIT_PAD * 0.45
    );
    if (res.hit) {
      hits.push({
        hit: true,
        zone: z,
        point: res.point,
        hitHeight: res.point[1],
        t: res.t,
        edgeStatus: em.status,
        edgeDeg: em.angleDeg,
      });
    }
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

export function computeDummyZoneHit(hero, dummyOrigin, hand = "R", edgeMetrics = null) {
  const hits = computeDummyZoneHits(hero, dummyOrigin, hand, edgeMetrics);
  if (hits.length > 0) return hits[0];
  const em = edgeMetrics || computeBladeEdgeMetrics(hero, null, 0, hand);
  return { hit: false, zone: null, point: null, hitHeight: 0, t: -1, edgeStatus: em ? em.status : "IDLE", edgeDeg: em ? em.angleDeg : null };
}

// Forward-elongated ellipse hitbox synced 1:1 with live game (18_combat_vfx.js: dispatchMoveHit)
export function computeForwardEllipseHitbox(spec, heroOrigin = null, isWideSpin = false) {
  const range = ((spec && Number.isFinite(spec.radius)) ? spec.radius : 1.48) * 0.96;
  const fwdOff = (spec && Number.isFinite(spec.fwdOff)) ? spec.fwdOff : 0.18;
  const yaw = (heroOrigin && Number.isFinite(heroOrigin.yaw)) ? heroOrigin.yaw : 0;
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);
  // Narrow forward-pointing ellipse pushed ahead of the hero (back edge near heels, long forward reach)
  const ellFwdBias = isWideSpin ? 0.0 : 0.92;
  const rFwd = isWideSpin ? range : (range * 1.18);
  const rSide = isWideSpin ? range : (range * 0.78);
  const hx = (heroOrigin && Number.isFinite(heroOrigin.x)) ? heroOrigin.x : 0;
  const hz = (heroOrigin && Number.isFinite(heroOrigin.z)) ? heroOrigin.z : 0;
  return {
    cx: hx + fwdX * (fwdOff + ellFwdBias),
    cz: hz + fwdZ * (fwdOff + ellFwdBias),
    rFwd,
    rSide,
    fwdX,
    fwdZ,
    range,
    isWideSpin: !!isWideSpin,
  };
}

export function isInsideEllipseXZ(x, z, radius, ell) {
  if (!ell) return { inside: false, norm: Infinity, locFwd: 0, locSide: 0 };
  const ox = x - ell.cx;
  const oz = z - ell.cz;
  const locFwd = ox * ell.fwdX + oz * ell.fwdZ;
  const locSide = ox * ell.fwdZ - oz * ell.fwdX;
  const norm = Math.hypot(locSide / (ell.rSide + (radius || 0)), locFwd / (ell.rFwd + (radius || 0)));
  return { inside: norm <= 1.0, norm, locFwd, locSide };
}

// Close-range full-blade radial sweep fallback (shoulder -> tip arc points), synced 1:1 with 18_combat_vfx.js
export function computeDummyRadialSweepHits(heroOrigin, arcPts, dummyOrigin, hand = "R") {
  if (!heroOrigin || !arcPts || arcPts.length < 3 || !dummyOrigin) return [];
  const sx = heroOrigin.x || 0, sy = (heroOrigin.y || 0) + 1.05, sz = heroOrigin.z || 0;
  const ox = dummyOrigin.x || 0, oz = dummyOrigin.z || 0;
  const sPt = [sx, sy, sz];
  const hits = [];
  const n = Math.floor(arcPts.length / 3);
  for (let zi = 0; zi < DUMMY_BODY_ZONES.length; zi++) {
    const z = DUMMY_BODY_ZONES[zi];
    let best = null;
    for (let k = 0; k < n; k++) {
      const tPt = [arcPts[k * 3], arcPts[k * 3 + 1], arcPts[k * 3 + 2]];
      const res = intersectSegmentCylinderXZ(
        sPt, tPt,
        ox + z.dx, oz + z.dz,
        z.radius + BLADE_HIT_PAD,
        z.yMin - BLADE_HIT_PAD * 0.45,
        z.yMax + BLADE_HIT_PAD * 0.45
      );
      if (res.hit && (!best || res.t < best.t)) best = res;
    }
    if (best) {
      hits.push({
        hit: true,
        zone: z,
        point: best.point,
        hitHeight: best.point[1],
        t: best.t,
        edgeStatus: "EDGE",
        edgeDeg: null,
        viaRadialSweep: true,
      });
    }
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

const EDGE_SEVERITY = { IDLE: 0, EDGE: 1, ANGLE: 2, SLAP: 3 };

export function recordCutMarkPoint(marks, activeStroke, hitRes, simT, maxMarks = 12, maxPtsPerStroke = 32) {
  const safeMaxMarks = Math.max(0, Number.isFinite(maxMarks) ? maxMarks : 12);
  const safeMaxPts = Math.max(1, Number.isFinite(maxPtsPerStroke) ? maxPtsPerStroke : 32);
  if (!hitRes || !hitRes.hit || !hitRes.point) {
    if (Array.isArray(marks) && activeStroke && activeStroke.points.length >= 1) {
      marks.push(activeStroke);
      while (marks.length > safeMaxMarks) marks.shift();
    }
    return null;
  }
  const pt = hitRes.point;
  const st = hitRes.edgeStatus || "IDLE";
  let stroke = activeStroke;
  if (!stroke) {
    stroke = {
      points: [[pt[0], pt[1], pt[2]]],
      zoneId: hitRes.zone ? hitRes.zone.id : "TORSO",
      zoneLabel: hitRes.zone ? hitRes.zone.label : "Torso",
      edgeStatus: st,
      edgeDeg: Number.isFinite(hitRes.edgeDeg) ? hitRes.edgeDeg : null,
      startU: simT,
      endU: simT,
    };
    return stroke;
  }
  const last = stroke.points[stroke.points.length - 1];
  const dist = Math.hypot(pt[0] - last[0], pt[1] - last[1], pt[2] - last[2]);
  if (dist > 0.015 && stroke.points.length < safeMaxPts) {
    stroke.points.push([pt[0], pt[1], pt[2]]);
  }
  stroke.endU = simT;
  if ((EDGE_SEVERITY[st] || 0) > (EDGE_SEVERITY[stroke.edgeStatus] || 0)) {
    stroke.edgeStatus = st;
  }
  if (Number.isFinite(hitRes.edgeDeg) && (stroke.edgeDeg === null || !Number.isFinite(stroke.edgeDeg) || hitRes.edgeDeg < stroke.edgeDeg)) {
    stroke.edgeDeg = hitRes.edgeDeg;
  }
  return stroke;
}

// ---------------------------------------------------------------------------
// Main Studio WebGPU Session
// ---------------------------------------------------------------------------
export async function createAnimStudioEngine(canvas) {
  if (!navigator.gpu) throw new Error("WebGPU is not supported in this browser.");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("No WebGPU adapter found.");
  const device = await adapter.requestDevice();
  const context = canvas && canvas.getContext("webgpu");
  if (!context) throw new Error("Failed to acquire WebGPU canvas context.");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  let isLost = false;
  let isDestroyed = false;
  device.lost.then((info) => {
    isLost = true;
    if (!isDestroyed) console.warn("AnimStudio WebGPU device lost:", info.reason, info.message);
  });

  // Global bind group layout matching src/engine/03_gpu_device.js exactly
  const globalBGL = device.createBindGroupLayout({
    label: "StudioGlobalBGL",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 4, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 5, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: "depth", viewDimension: "2d-array" } },
      { binding: 6, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, sampler: { type: "comparison" } },
    ],
  });

  const uniformBuf = device.createBuffer({ size: 432, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const pusherBuf = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const shadowUniformBuf = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const shadowCascadeBuf0 = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const shadowCascadeBuf1 = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const sampRepeat = device.createSampler({ addressModeU: "repeat", addressModeV: "repeat", magFilter: "linear", minFilter: "linear" });
  const sampClamp = device.createSampler({ addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge", magFilter: "linear", minFilter: "linear" });
  const dirShadowSamp = device.createSampler({ compare: "less-equal", magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });

  // 4x4 dummy depth array (keeps shadow factor = 1.0 lit cleanly in studio without full CSM pass)
  const dirShadowTex = device.createTexture({
    size: [4, 4, 2],
    format: "depth32float",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const dirShadowArrayView = dirShadowTex.createView({ dimension: "2d-array", baseArrayLayer: 0, arrayLayerCount: 2 });

  const shadowPassBGL = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform" } }],
  });
  const shadowPassBG0 = device.createBindGroup({ layout: shadowPassBGL, entries: [{ binding: 0, resource: { buffer: shadowCascadeBuf0 } }] });
  const shadowPassBG1 = device.createBindGroup({ layout: shadowPassBGL, entries: [{ binding: 0, resource: { buffer: shadowCascadeBuf1 } }] });

  const globalBG = device.createBindGroup({
    layout: globalBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf } },
      { binding: 1, resource: sampRepeat },
      { binding: 2, resource: sampClamp },
      { binding: 3, resource: { buffer: pusherBuf } },
      { binding: 4, resource: { buffer: shadowUniformBuf } },
      { binding: 5, resource: dirShadowArrayView },
      { binding: 6, resource: dirShadowSamp },
    ],
  });

  const sampleCount = 4; // 4x Hardware MSAA (matches live game toram_v2_webgpu.html)

  // Reuse VFX Studio's stage renderer directly (depth24plus + 4x MSAA matches hero pipelines)
  const stageRenderer = createStageRenderer(device, format, "depth24plus", sampleCount);

  // Combat VFX pipelines (alpha-blended crisp cel teardrop flames/ribbons + additive razor sparks/flashes)
  const FB_MAX_INST = 96;
  const FB_FLOATS_PER_INST = 12;
  const fbQuadVerts = new Float32Array([
    -0.5, -0.5, 0.0, 0.0,
     0.5, -0.5, 1.0, 0.0,
     0.5,  0.5, 1.0, 1.0,
    -0.5, -0.5, 0.0, 0.0,
     0.5,  0.5, 1.0, 1.0,
    -0.5,  0.5, 0.0, 1.0,
  ]);
  const fbQuadVBO = device.createBuffer({
    label: "StudioCombatVfxQuadVBO",
    size: fbQuadVerts.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(fbQuadVBO, 0, fbQuadVerts);
  const fbInstData = new Float32Array(FB_MAX_INST * FB_FLOATS_PER_INST);
  const fbInstVBO = device.createBuffer({
    label: "StudioCombatVfxInstVBO",
    size: fbInstData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  const fbAlphaData = new Float32Array(FB_MAX_INST * FB_FLOATS_PER_INST);
  const fbAlphaInstVBO = device.createBuffer({
    label: "StudioCombatVfxAlphaInstVBO",
    size: fbAlphaData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  let combatVfxPipe = null;
  let combatVfxAlphaPipe = null;
  if (window.WGSL && window.WGSL.combatVfx) {
    const vfxMod = device.createShaderModule({ label: "StudioCombatVfxWGSL", code: window.WGSL.combatVfx });
    const vfxPipeLayout = device.createPipelineLayout({ label: "StudioCombatVfxPipeLayout", bindGroupLayouts: [globalBGL] });
    const vfxBuffers = [
      {
        arrayStride: 16,
        stepMode: "vertex",
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x2" },
          { shaderLocation: 1, offset: 8, format: "float32x2" },
        ],
      },
      {
        arrayStride: 48,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 2, offset: 0,  format: "float32x4" },
          { shaderLocation: 3, offset: 16, format: "float32x4" },
          { shaderLocation: 4, offset: 32, format: "float32x4" },
        ],
      },
    ];
    combatVfxPipe = device.createRenderPipeline({
      label: "StudioCombatVfxAddPipe",
      layout: vfxPipeLayout,
      vertex: { module: vfxMod, entryPoint: "vsMain", buffers: vfxBuffers },
      fragment: {
        module: vfxMod,
        entryPoint: "fsMain",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
            alpha: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    });
    combatVfxAlphaPipe = device.createRenderPipeline({
      label: "StudioCombatVfxAlphaPipe",
      layout: vfxPipeLayout,
      vertex: { module: vfxMod, entryPoint: "vsMain", buffers: vfxBuffers },
      fragment: {
        module: vfxMod,
        entryPoint: "fsMain",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    });
  }

  const fb3d = (typeof window.createFireball3DRenderer === "function")
    ? window.createFireball3DRenderer(device, format, globalBGL, sampleCount)
    : null;

  function pushFbArr(arr, idx, x, y, z, scale, dx, dy, dz, kind, r, g, b, a) {
    if (idx >= FB_MAX_INST) return idx;
    const o = idx * FB_FLOATS_PER_INST;
    arr[o] = x; arr[o + 1] = y; arr[o + 2] = z; arr[o + 3] = scale;
    arr[o + 4] = dx; arr[o + 5] = dy; arr[o + 6] = dz; arr[o + 7] = kind;
    arr[o + 8] = r; arr[o + 9] = g; arr[o + 10] = b; arr[o + 11] = a;
    return idx + 1;
  }

  function drawFireballStudioVfx(pass, stage, t, dummyZ, elapsed, handL) {
    if (stage !== 13 || !combatVfxPipe || !combatVfxAlphaPipe) return;
    if (fb3d) fb3d.reset();
    const tt = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
    const elp = Number.isFinite(elapsed) ? elapsed : 0;
    const ORANGE = [1.0, 0.361, 0.102];
    const CORE = [1.0, 0.800, 0.220];
    const EMBER = [0.984, 0.573, 0.235];
    const CRIMSON = [0.863, 0.149, 0.149];
    const RING = [1.0, 0.682, 0.259];
    const dzTarget = Number.isFinite(dummyZ) ? dummyZ : 1.55;
    const basePalmX = (handL && Number.isFinite(handL[0])) ? handL[0] : 0.26;
    const basePalmY = (handL && Number.isFinite(handL[1])) ? (handL[1] + 0.04) : 1.06;
    const basePalmZ = (handL && Number.isFinite(handL[2])) ? (handL[2] + 0.05) : 0.56;
    let nAlpha = 0;
    let nAdd = 0;

    // 1) Charge Phase: One-shot Gather (0..0.88) -> Compress + Thermal Tremor + Blazing Gold Core -> Pinch Flash (t: 0.04 -> 0.62)
    if (tt >= 0.04 && tt < 0.62) {
      const f = Math.max(0, Math.min(1, (tt - 0.04) / 0.56));
      const s0 = Math.max(0, Math.min(1, f / 0.55));
      const gather = s0 * s0 * (3.0 - 2.0 * s0);
      const s1 = Math.max(0, Math.min(1, (f - 0.55) / 0.37));
      const comp = s1 * s1 * (3.0 - 2.0 * s1);
      const s2 = Math.max(0, Math.min(1, (f - 0.92) / 0.08));
      const pinch = s2 * s2 * (3.0 - 2.0 * s2);

      // High-frequency thermal tremor as heat compresses
      const trT = elp * 62.0 + f * 38.0;
      const jx = (Math.sin(trT * 1.3) * 0.6 + Math.cos(trT * 2.1) * 0.4) * 0.016 * comp;
      const jy = (Math.cos(trT * 1.7) * 0.6 + Math.sin(trT * 2.5) * 0.4) * 0.014 * comp;
      const jz = Math.sin(trT * 1.9 + 1.1) * 0.012 * comp;
      const palmX = basePalmX + jx;
      const palmY = basePalmY + jy;
      const palmZ = basePalmZ + jz;

      const sc = (0.22 + gather * 0.36) * (1.0 - comp * 0.20) * (1.0 - pinch * 0.26);
      // 3D displaced cel sphere core only + hero-avoiding 3D magnetic ribbons
      if (fb3d) {
        fb3d.pushSphere(palmX, palmY, palmZ, sc * 0.50, 0.0, 0.0, 1.0, comp, comp, 0.0, 0.98);
        fb3d.emitMagneticChargeRibbons(palmX, palmY, palmZ, 0.0, 0.0, 0.0, f, comp, pinch);
      }

      // Subtle crisp ground heat ring (very restrained so it never looks blurry)
      nAdd = pushFbArr(fbInstData, nAdd, 0, 0.08, 0, 0.85 + f * 1.45, elp * 0.8, 0, 0, 6.0, ORANGE[0], ORANGE[1], ORANGE[2], 0.14 + 0.14 * f);

      // Tight crisp pinch spark glint right before release (no fuzzy bloom blowout)
      if (pinch > 0.15) {
        nAdd = pushFbArr(fbInstData, nAdd, palmX, palmY - 0.04, palmZ, 0.30 + pinch * 0.26, 1, 0, 1, 1.0, CORE[0], CORE[1], CORE[2], 0.78 * pinch);
      }
    }

    // 2) Cast & Flight Phase: Fast Snappy 3D Comet Core + Shifting 2D Crown + 3D Trailing Ribbons (t: 0.62 -> 0.71)
    if (tt >= 0.62 && tt < 0.71) {
      const f = Math.max(0, Math.min(1, (tt - 0.62) / 0.09));
      const fx = basePalmX + (0.0 - basePalmX) * f;
      const fy = basePalmY + (1.06 - basePalmY) * f;
      const fz = basePalmZ + (dzTarget - basePalmZ) * f;
      const dX = -basePalmX, dY = 1.06 - basePalmY, dZ = dzTarget - basePalmZ;
      const dLen = Math.hypot(dX, dY, dZ) || 1.0;
      const backX = -(dX / dLen), backY = -(dY / dLen), backZ = -(dZ / dLen);
      const fRad = 0.58;

      if (fb3d) {
        fb3d.pushSphere(fx, fy, fz, fRad * 0.50, backX, backY, backZ, 0.90, 0.74, 1.0, 0.98);
        fb3d.emitCometTrailRibbons(fx, fy, fz, backX, backY, backZ, elp, fRad * 0.65);
      }
      // Crisp 4-point launch star (replaces blown-out fuzzy additive starburst)
      if (f < 0.22) {
        const mf = 1.0 - f / 0.22;
        nAdd = pushFbArr(fbInstData, nAdd, basePalmX, basePalmY, basePalmZ, 0.42 + (1 - mf) * 0.55, 1, 0, 1, 1.0, CORE[0], CORE[1], CORE[2], 0.82 * mf);
      }
    }

    // 3) Impact Detonation Phase at Training Dummy (t: 0.70 -> 0.99)
    if (tt >= 0.70 && tt < 0.99) {
      const b = Math.max(0, Math.min(1, (tt - 0.70) / 0.29));
      const burstU = Math.max(0, Math.min(1, (tt - 0.70) / 0.22));
      const fade = 1.0 - burstU;
      const eOut = 1.0 - Math.pow(1.0 - burstU, 2.4);
      const burstCrownRad = 0.78 + eOut * 2.15;
      const burstRad = burstCrownRad * 0.30;
      if (burstU < 1.0) {
        if (fb3d) {
          fb3d.pushSphere(0.0, 1.06, dzTarget, burstRad, 0.0, 0.0, 1.0, 0.85 * fade, 0.30, 1.0, fade * 0.96);
        }
        nAdd = pushFbArr(fbInstData, nAdd, 0, 1.04, dzTarget, 0.55 + eOut * 1.15, 1, 0, 1, 1.0, CORE[0], CORE[1], CORE[2], fade * 0.85);
        nAdd = pushFbArr(fbInstData, nAdd, 0, 0.08, dzTarget, 1.0 + eOut * 3.8, elp, 0, 0, 6.0, RING[0], RING[1], RING[2], fade * 0.48);
        nAdd = pushFbArr(fbInstData, nAdd, 0, 0.12, dzTarget, 0.8 + eOut * 2.6, -elp, 0, 0, 6.0, CRIMSON[0], CRIMSON[1], CRIMSON[2], fade * 0.42);
        for (let i = 0; i < 12; i++) {
          const az = (i / 12) * 6.2831;
          const rad = 0.2 + eOut * (1.8 + (i % 3) * 0.50);
          const ex = Math.cos(az) * rad;
          const ey = 1.04 + eOut * (0.9 + (i % 4) * 0.42);
          const ez = dzTarget + Math.sin(az) * rad;
          const c = (i % 2 === 0) ? EMBER : CORE;
          nAdd = pushFbArr(fbInstData, nAdd, ex, ey, ez, 0.24 * (1 - burstU * 0.7), Math.cos(az), Math.sin(az), 2.3, 1.0, c[0], c[1], c[2], fade * 0.92);
        }
      }
      // 12 deterministic billowing crisp cel impact smoke clouds (kind = 12.0, lingers visibly past t = 0.84)
      for (let si = 0; si < 12; si++) {
        const delay = (si % 4) * 0.025 + Math.floor(si / 4) * 0.015;
        const localB = (b - delay) / Math.max(0.25, 1.0 - delay);
        if (localB <= 0.0 || localB >= 1.0) continue;
        const sEase = 1.0 - Math.pow(1.0 - localB, 2.2);
        const sLife = Math.max(0.0, 1.0 - localB);
        const az = (si / 12) * 6.2831 + ((si % 3) - 1) * 0.24;
        const ringRad = 0.28 + sEase * (1.15 + (si % 3) * 0.42);
        const sx = Math.cos(az) * ringRad;
        const sy = 0.42 + (si % 3) * 0.28 + sEase * (0.85 + (si % 4) * 0.34);
        const sz = dzTarget + Math.sin(az) * ringRad;
        const sSc = (0.48 + (si % 3) * 0.11) + sEase * (1.15 + (si % 4) * 0.22);
        const sSeed = 1.7 + si * 2.13;
        nAlpha = pushFbArr(fbAlphaData, nAlpha, sx, sy, sz, sSc, sSeed, 0.0, 0.0, 12.0, 0.28, 0.24, 0.27, sLife * 0.96);
      }
    }

    if (fb3d) {
      fb3d.draw(pass, globalBG);
    }
    if (nAlpha <= 0 && nAdd <= 0) return;
    pass.setBindGroup(0, globalBG);
    pass.setVertexBuffer(0, fbQuadVBO);
    if (nAlpha > 0) {
      device.queue.writeBuffer(fbAlphaInstVBO, 0, fbAlphaData, 0, nAlpha * FB_FLOATS_PER_INST);
      pass.setPipeline(combatVfxAlphaPipe);
      pass.setVertexBuffer(1, fbAlphaInstVBO);
      pass.draw(6, nAlpha);
    }
    if (nAdd > 0) {
      device.queue.writeBuffer(fbInstVBO, 0, fbInstData, 0, nAdd * FB_FLOATS_PER_INST);
      pass.setPipeline(combatVfxPipe);
      pass.setVertexBuffer(1, fbInstVBO);
      pass.draw(6, nAdd);
    }
  }

  // MSAA color + depth textures (resized crisply to native physical pixels on every resize / fullscreen)
  let msaaColorTex = null;
  let msaaColorView = null;
  let depthTex = null;
  let depthView = null;
  let curW = 0, curH = 0;

  function ensureSize() {
    if (isLost || isDestroyed) return false;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const maxDim = (device.limits && device.limits.maxTextureDimension2D) || 8192;
    const cssW = Math.max(64, rect.width || canvas.clientWidth || 640);
    const cssH = Math.max(64, rect.height || canvas.clientHeight || 480);
    const w = Math.min(maxDim, Math.max(64, Math.round(cssW * dpr)));
    const h = Math.min(maxDim, Math.max(64, Math.round(cssH * dpr)));
    if (w === curW && h === curH && depthTex && msaaColorTex) return false;
    curW = w; curH = h;
    canvas.width = w;
    canvas.height = h;
    const prevMsaa = msaaColorTex;
    msaaColorTex = device.createTexture({
      size: [w, h],
      sampleCount,
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    msaaColorView = msaaColorTex.createView();
    if (prevMsaa) { try { prevMsaa.destroy(); } catch (_) {} }
    const prevDepth = depthTex;
    depthTex = device.createTexture({
      size: [w, h],
      sampleCount,
      format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    depthView = depthTex.createView();
    if (prevDepth) { try { prevDepth.destroy(); } catch (_) {} }
    return true;
  }
  ensureSize();
  const onResize = () => ensureSize();
  let ro = null;
  if (typeof ResizeObserver !== "undefined" && canvas.parentElement) {
    ro = new ResizeObserver(onResize);
    ro.observe(canvas.parentElement);
  }
  window.addEventListener("resize", onResize);
  document.addEventListener("fullscreenchange", onResize);

  // Orbit camera state
  const cam = {
    yaw: 0.55,
    pitch: 0.24,
    dist: 3.65,
    target: [0, 0.92, 0],
    eye: [0, 1.6, 3.6],
    forward: [0, 0, -1],
  };

  function setCameraPreset(name) {
    if (name === "front") { cam.yaw = 0.0; cam.pitch = 0.04; cam.dist = 3.5; cam.target = [0, 0.92, 0]; }
    else if (name === "side") { cam.yaw = Math.PI * 0.5; cam.pitch = 0.04; cam.dist = 3.5; cam.target = [0, 0.92, 0]; }
    else if (name === "side_l") { cam.yaw = -Math.PI * 0.5; cam.pitch = 0.04; cam.dist = 3.5; cam.target = [0, 0.92, 0]; }
    else if (name === "top") { cam.yaw = 0.0; cam.pitch = 1.48; cam.dist = 4.2; cam.target = [0, 0.65, 0]; }
    else if (name === "bottom") { cam.yaw = 0.0; cam.pitch = -0.38; cam.dist = 3.6; cam.target = [0, 0.92, 0]; }
    else if (name === "back") { cam.yaw = Math.PI; cam.pitch = 0.06; cam.dist = 3.6; cam.target = [0, 0.92, 0]; }
    else { cam.yaw = 0.55; cam.pitch = 0.24; cam.dist = 3.65; cam.target = [0, 0.92, 0]; }
  }

  // Player state matching every field read by src/game/16_hero_character.js
  const playerPos = {
    x: 0, y: 0, z: 0, worldY: 0,
    vx: 0, vy: 0, vz: 0,
    speed: 0, moveSpeed: 0,
    facingYaw: 0,
    walkCycle: 0,
    grounded: true,
    isDashing: false, dashTimer: 0, dashDirX: 0, dashDirZ: 1,
    isAttacking: false, attackStage: 0, attackProgress: 0,
    attackTimer: 0, attackDur: 0.52, attackMoveSeq: 0,
    chainPhase: 0,
    isCharging: false, chargeActive: false, chargeProgress: 0, chargeTier: 0, chargeReleaseSeq: 0,
    castTimer: 0, hurtTimer: 0, landTimer: 0, hitstopTimer: 0, hookCooldown: 0,
    inCombatStance: true, isClashPush: false, plungeAirHold: 0, twoHandLocked: false,
    jumpTimer: 0, jumpVel: 0,
    stepFoot: 0,
    hitFlash: 0,
  };

  const updateCallbacks = [];
  const renderCallbacks = [];
  const shadowCallbacks = [];

  const engine = {
    gpu: {
      device, format, sampleCount,
      globalBGL, globalBG, uniformBuf, pusherBuf,
      shadowPassBGL, shadowPassBG0, shadowPassBG1,
    },
    EARLY_Z_LAYERS: {
      HERO_PLAYER: 100,
      TRANSPARENT_VFX: 400,
    },
    inputCam: {
      playerPos,
      camState: cam,
      triggerMove: () => {},
    },
    registerUpdate: (fn) => updateCallbacks.push(fn),
    registerRenderPass: (nameOrFn, layer, maybeFn) => {
      const fn = typeof nameOrFn === "function" ? nameOrFn : maybeFn;
      const ord = typeof layer === "number" ? layer : 100;
      if (typeof fn === "function") {
        renderCallbacks.push({ name: typeof nameOrFn === "string" ? nameOrFn : "pass", layer: ord, fn });
        renderCallbacks.sort((a, b) => a.layer - b.layer);
      }
    },
    registerShadowPass: (fn) => shadowCallbacks.push(fn),
    wakePowerGovernor: () => {},
  };

  // Pre-allocated matrices & uniform arrays (zero per-frame allocs)
  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const vp = new Float32Array(16);
  const invVp = new Float32Array(16);
  const stageShift = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,STAGE_FLOOR_SHIFT,0,1]);
  const stageVp = new Float32Array(16);
  const uData = new Float32Array(108);
  const shadowZero = new Float32Array(40);
  device.queue.writeBuffer(shadowUniformBuf, 0, shadowZero);
  device.queue.writeBuffer(pusherBuf, 0, new Float32Array(64));

  function updateCamAndUniforms(elapsed, envMode = 0) {
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    cam.eye[0] = cam.target[0] + sy * cp * cam.dist;
    cam.eye[1] = Math.max(0.18, cam.target[1] + sp * cam.dist);
    cam.eye[2] = cam.target[2] + cy * cp * cam.dist;
    const fx = cam.target[0] - cam.eye[0];
    const fy = cam.target[1] - cam.eye[1];
    const fz = cam.target[2] - cam.eye[2];
    const fl = Math.hypot(fx, fy, fz) || 1;
    cam.forward[0] = fx / fl; cam.forward[1] = fy / fl; cam.forward[2] = fz / fl;

    const aspect = curW / Math.max(1, curH);
    if (cam.ortho) {
      const halfH = Math.max(0.25, cam.dist * Math.tan((21 * Math.PI) / 180));
      const halfW = halfH * aspect;
      const n = -40.0, f = 80.0;
      proj.fill(0);
      proj[0] = 1 / halfW;
      proj[5] = 1 / halfH;
      proj[10] = -1 / (f - n);
      proj[14] = -n / (f - n);
      proj[15] = 1;
    } else {
      mat4PerspectiveZO(proj, (42 * Math.PI) / 180, aspect, 0.1, 120.0);
    }
    mat4LookAt(view, cam.eye, cam.target, [0, 1, 0]);
    mat4Mul(vp, proj, view);
    mat4Invert(invVp, vp);
    mat4Mul(stageVp, vp, stageShift);

    uData.set(vp, 0);
    uData.set(invVp, 16);
    uData.set(view, 32);
    uData[48] = cam.eye[0]; uData[49] = cam.eye[1]; uData[50] = cam.eye[2]; uData[51] = 0;
    uData[52] = cam.forward[0]; uData[53] = cam.forward[1]; uData[54] = cam.forward[2]; uData[55] = 0;
    // Key light (warm studio sun)
    const sunX = 0.42, sunY = 0.78, sunZ = 0.46;
    const sl = Math.hypot(sunX, sunY, sunZ);
    uData[56] = sunX / sl; uData[57] = sunY / sl; uData[58] = sunZ / sl; uData[59] = 0;
    if (envMode === 1) {
      // Daylight
      uData[60] = 1.15; uData[61] = 1.12; uData[62] = 1.04; uData[63] = 1.05;
      uData[64] = 0.48; uData[65] = 0.56; uData[66] = 0.68; uData[67] = 0.0;
      uData[68] = 0.65; uData[69] = 0.74; uData[70] = 0.86; uData[71] = 0.0;
    } else if (envMode === 2) {
      // Night
      uData[60] = 0.72; uData[61] = 0.82; uData[62] = 1.08; uData[63] = 0.96;
      uData[64] = 0.22; uData[65] = 0.26; uData[66] = 0.40; uData[67] = 0.0;
      uData[68] = 0.08; uData[69] = 0.10; uData[70] = 0.16; uData[71] = 0.0;
    } else {
      // Dark Studio (matches vfx_studio)
      uData[60] = 1.04; uData[61] = 1.02; uData[62] = 0.98; uData[63] = 1.05;
      uData[64] = 0.36; uData[65] = 0.39; uData[66] = 0.46; uData[67] = 0.0;
      uData[68] = 0.09; uData[69] = 0.09; uData[70] = 0.11; uData[71] = 0.0;
    }
    uData[72] = 1.0; uData[73] = 1.0; uData[74] = 1.0; uData[75] = elapsed;
    uData[76] = playerPos.x; uData[77] = playerPos.y; uData[78] = playerPos.z; uData[79] = elapsed * 1.45;
    device.queue.writeBuffer(uniformBuf, 0, uData);
  }

  // 3D cel-shaded & ink-outlined Wooden Training Dummy (1:1 from 17_monsters_and_lod.js:1105-1138)
  const C_D_WOOD  = [0.549, 0.369, 0.235]; // #8c5e3c
  const C_D_DARK  = [0.310, 0.200, 0.125]; // #4f3320
  const C_D_STRAW = [0.847, 0.725, 0.463]; // #d8b976
  const C_D_STRAP = [0.239, 0.169, 0.133]; // #3d2b22
  const C_D_RED   = [0.788, 0.231, 0.231]; // #c93b3b
  const C_D_CREAM = [0.937, 0.910, 0.847]; // #efe8d8
  const C_D_BREAK = [0.320, 0.240, 0.210]; // darkened scorched wood when part broken

  let dummyBatcher = null;
  function ensureDummyBatcher() {
    if (dummyBatcher || typeof window.createCharBatcher !== "function") return dummyBatcher;
    try {
      dummyBatcher = window.createCharBatcher(device, format, globalBGL, 32, 16, 16, 16, 16, shadowPassBGL, sampleCount);
    } catch (err) {
      console.warn("Could not initialize 3D training dummy batcher:", err);
      dummyBatcher = null;
    }
    return dummyBatcher;
  }

  function makePartHpMap() {
    const out = {};
    for (let i = 0; i < DUMMY_BODY_ZONES.length; i++) {
      out[DUMMY_BODY_ZONES[i].id] = DUMMY_BODY_ZONES[i].maxHp;
    }
    return out;
  }

  const SEVER_ZONES = ["HEAD", "TORSO", "ARM_L", "ARM_R", "LEGS"];
  const REVIVE_DELAY_SEC = 1.80;
  const REVIVE_PULL_SEC = 0.75;

  function makePartPhysMap() {
    const out = {};
    for (let i = 0; i < SEVER_ZONES.length; i++) {
      out[SEVER_ZONES[i]] = {
        state: "attached", // "attached" | "flying" | "reassembling"
        px: 0, py: 0, pz: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        wx: 0, wy: 0, wz: 0,
        timer: 0,
        startPx: 0, startPy: 0, startPz: 0,
        startRx: 0, startRy: 0, startRz: 0,
      };
    }
    return out;
  }

  const dummyState = {
    x: 0,
    z: 1.55,
    yaw: Math.PI, // bullseye faces -Z toward hero
    wobbleX: 0,
    wobbleZ: 0,
    wobbleVx: 0,
    wobbleVz: 0,
    hitFlash: 0,
    hitSquash: 0,
    totalDmg: 0,
    lastDmg: 0,
    hitCount: 0,
    partHp: makePartHpMap(),
    brokenParts: {},
    partPhys: makePartPhysMap(),
    reviveFlash: 0,
    lastCutAngle: 0,
    lastCutPos: null,
    cutFlashTimer: 0,
  };

  function resetDummy() {
    dummyState.wobbleX = 0;
    dummyState.wobbleZ = 0;
    dummyState.wobbleVx = 0;
    dummyState.wobbleVz = 0;
    dummyState.hitFlash = 0;
    dummyState.hitSquash = 0;
    dummyState.totalDmg = 0;
    dummyState.lastDmg = 0;
    dummyState.hitCount = 0;
    dummyState.partHp = makePartHpMap();
    dummyState.brokenParts = {};
    dummyState.partPhys = makePartPhysMap();
    dummyState.reviveFlash = 0;
    dummyState.cutFlashTimer = 0;
    dummyState.lastCutPos = null;
  }

  function launchPart(zoneId, dirX, dirZ, upPop = 2.6) {
    const pp = dummyState.partPhys[zoneId];
    if (!pp || pp.state !== "attached") return;
    pp.state = "flying";
    pp.timer = 0;
    const dl = Math.hypot(dirX, dirZ) || 1.0;
    const nx = dirX / dl, nz = dirZ / dl;
    const spd = zoneId === "HEAD" ? 3.1 : 2.3;
    pp.px = 0; pp.py = 0; pp.pz = 0;
    pp.vx = nx * spd + (Math.random() - 0.5) * 0.6;
    pp.vy = upPop + (zoneId === "HEAD" ? 1.1 : 0.35);
    pp.vz = nz * spd + 0.65;
    pp.rx = 0; pp.ry = 0; pp.rz = 0;
    pp.wx = (nz >= 0 ? -1 : 1) * (4.5 + Math.random() * 2.5);
    pp.wy = (Math.random() - 0.5) * 5.0;
    pp.wz = (nx >= 0 ? 1 : -1) * (4.2 + Math.random() * 2.5);
  }

  function impulseDummy(zoneId, edgeStatus = "EDGE", baseDmg = 40, dirX = 0, dirZ = 1, hitY = 1.0, opts = null) {
    const z = DUMMY_BODY_ZONES.find((item) => item.id === zoneId) || DUMMY_BODY_ZONES[1];
    const hasujiMult = edgeStatus === "EDGE" ? 1.25 : (edgeStatus === "ANGLE" ? 0.90 : (edgeStatus === "SLAP" ? 0.45 : 1.0));
    const alreadyBroken = !!dummyState.brokenParts[z.id];
    const breakBonus = alreadyBroken ? 1.30 : 1.0;
    const hitOrder = (opts && Number.isFinite(opts.hitOrder)) ? Math.max(0, opts.hitOrder | 0) : 0;
    const orderIdx = Math.min(CLEAVE_FALLOFF.length - 1, hitOrder);
    const cleaveMult = CLEAVE_FALLOFF[orderIdx];
    const bladeT = (opts && Number.isFinite(opts.bladeT)) ? opts.bladeT : 0.75;
    const sweetMult = getBladeSweetSpotMult(bladeT);
    const dmg = Math.max(1, Math.round(baseDmg * z.mult * hasujiMult * cleaveMult * sweetMult * breakBonus));
    const isCrit = z.id === "HEAD" && edgeStatus === "EDGE" && hitOrder === 0;

    let isBreak = false;
    const curHp = Number.isFinite(dummyState.partHp[z.id]) ? dummyState.partHp[z.id] : z.maxHp;
    const nextHp = Math.max(0, curHp - dmg);
    dummyState.partHp[z.id] = nextHp;
    if (!alreadyBroken && nextHp === 0) {
      dummyState.brokenParts[z.id] = true;
      isBreak = true;
      // Sever & fly along the blade cut vector!
      const sZone = SEVER_ZONES.includes(z.id) ? z.id : "HEAD";
      launchPart(sZone, dirX, dirZ, sZone === "TORSO" ? 2.8 : 2.3);
      // Record diagonal cut flash seam
      dummyState.lastCutAngle = Math.atan2(0.45, Math.abs(dirX) + 0.35) * (dirX >= 0 ? 1 : -1);
      dummyState.lastCutPos = [dummyState.x, Math.max(0.4, hitY), dummyState.z - 0.12];
      dummyState.cutFlashTimer = 0.38;
    }

    dummyState.totalDmg += dmg;
    dummyState.lastDmg = dmg;
    dummyState.hitCount += 1;
    dummyState.hitFlash = isBreak ? 1.0 : (isCrit ? 0.90 : 0.72);
    dummyState.hitSquash = Math.min(1.0, (isBreak ? 0.95 : 0.55) * hasujiMult);

    const pushMag = (isBreak ? 10.5 : (isCrit ? 8.2 : 6.2)) * Math.max(0.5, hasujiMult);
    dummyState.wobbleVx += dirZ * pushMag;
    dummyState.wobbleVz -= dirX * pushMag * 0.85;
    if (z.id === "ARM_L") dummyState.wobbleVz += 3.2;
    if (z.id === "ARM_R") dummyState.wobbleVz -= 3.2;

    return {
      dmg,
      isCrit,
      isBreak,
      hasujiMult,
      cleaveMult,
      sweetMult,
      hitOrder,
      zoneId: z.id,
      zoneLabel: z.label,
      effect: isBreak ? "SEVERED!" : z.effect,
      hpLeft: nextHp,
      maxHp: z.maxHp,
    };
  }

  // Preallocated scratch matrices for zero-GC 3D dummy drawing
  const dRootMat = new Float32Array(16);
  const dTorsoMat = new Float32Array(16);
  const dChildMat = new Float32Array(16);
  const dOutMat = new Float32Array(16);

  function setMatTRS(out, px, py, pz, rx, ry, rz, sx, sy, sz) {
    const cx = Math.cos(rx), sxr = Math.sin(rx);
    const cy = Math.cos(ry), syr = Math.sin(ry);
    const cz = Math.cos(rz), szr = Math.sin(rz);
    const m00 = cy * cz, m01 = -cy * szr, m02 = syr;
    const m10 = sxr * syr * cz + cx * szr, m11 = -sxr * syr * szr + cx * cz, m12 = -sxr * cy;
    const m20 = -cx * syr * cz + sxr * szr, m21 = cx * syr * szr + sxr * cz, m22 = cx * cy;
    out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
    out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
    out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
    out[12] = px; out[13] = py; out[14] = pz; out[15] = 1;
  }

  function emitDummyBox(batcher, parent, px, py, pz, sx, sy, sz, col, rim, flash, broken = false) {
    setMatTRS(dChildMat, px, py, pz, 0, 0, 0, sx, sy, sz);
    mat4Mul(dOutMat, parent, dChildMat);
    const base = broken ? C_D_BREAK : col;
    const r = base[0] + (1.0 - base[0]) * flash * 0.78;
    const g = base[1] + (1.0 - base[1]) * flash * 0.78;
    const b = base[2] + (1.0 - base[2]) * flash * 0.78;
    batcher.pushBox(dOutMat, r, g, b, 1.0, rim, flash * 0.85, 0.92, 0.12);
  }

  const dPartMat = new Float32Array(16);
  const dTorsoPartMat = new Float32Array(16);

  function updatePartPhysics(safeDt) {
    const g = 9.81;
    const floorOffset = { HEAD: -1.30, TORSO: -0.78, ARM_L: -1.04, ARM_R: -1.04, LEGS: -0.10 };
    for (let i = 0; i < SEVER_ZONES.length; i++) {
      const id = SEVER_ZONES[i];
      const pp = dummyState.partPhys[id];
      if (!pp || pp.state === "attached") continue;
      pp.timer += safeDt;
      if (pp.state === "flying") {
        pp.vy -= g * safeDt;
        pp.px += pp.vx * safeDt;
        pp.py += pp.vy * safeDt;
        pp.pz += pp.vz * safeDt;
        pp.rx += pp.wx * safeDt;
        pp.ry += pp.wy * safeDt;
        pp.rz += pp.wz * safeDt;
        const minY = floorOffset[id] ?? -0.8;
        if (pp.py < minY) {
          pp.py = minY;
          if (Math.abs(pp.vy) > 0.35) {
            pp.vy = -pp.vy * 0.35;
          } else {
            pp.vy = 0;
          }
          pp.vx *= 0.78;
          pp.vz *= 0.78;
          pp.wx *= 0.75;
          pp.wy *= 0.75;
          pp.wz *= 0.75;
        }
        if (pp.timer >= REVIVE_DELAY_SEC) {
          pp.state = "reassembling";
          pp.timer = 0;
          pp.startPx = pp.px; pp.startPy = pp.py; pp.startPz = pp.pz;
          pp.startRx = pp.rx; pp.startRy = pp.ry; pp.startRz = pp.rz;
        }
      } else if (pp.state === "reassembling") {
        const u = Math.min(1.0, pp.timer / REVIVE_PULL_SEC);
        // Smooth magnetic pull back with slight overshoot ease-out
        const ease = 1.0 - Math.pow(1.0 - u, 3.0);
        const arcLift = Math.sin(u * Math.PI) * 0.32;
        pp.px = pp.startPx * (1.0 - ease);
        pp.py = pp.startPy * (1.0 - ease) + arcLift;
        pp.pz = pp.startPz * (1.0 - ease);
        pp.rx = pp.startRx * (1.0 - ease);
        pp.ry = pp.startRy * (1.0 - ease);
        pp.rz = pp.startRz * (1.0 - ease);
        if (u >= 1.0) {
          pp.state = "attached";
          pp.px = pp.py = pp.pz = pp.rx = pp.ry = pp.rz = 0;
          pp.vx = pp.vy = pp.vz = pp.wx = pp.wy = pp.wz = 0;
          // Auto-revive part HP!
          const z = DUMMY_BODY_ZONES.find((item) => item.id === id);
          if (z) dummyState.partHp[id] = z.maxHp;
          delete dummyState.brokenParts[id];
          dummyState.reviveFlash = 0.65;
        }
      }
    }
  }

  function makePartParent(zoneId, anchorY, baseParent, outMat = dPartMat) {
    const pp = dummyState.partPhys[zoneId];
    if (!pp || pp.state === "attached") return baseParent;
    setMatTRS(dChildMat, pp.px, anchorY + pp.py, pp.pz, pp.rx, pp.ry, pp.rz, 1, 1, 1);
    mat4Mul(outMat, baseParent, dChildMat);
    // Cancel anchorY so part's local boxes keep exact positions
    setMatTRS(dChildMat, 0, -anchorY, 0, 0, 0, 0, 1, 1, 1);
    mat4Mul(dOutMat, outMat, dChildMat);
    outMat.set(dOutMat);
    return outMat;
  }

  function updateAndDrawDummy(pass, dt) {
    // Spring-damper wobble decay + severed part ballistics + magnetic auto-revive
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    const k = 145.0, c = 11.0;
    dummyState.wobbleVx += (-k * dummyState.wobbleX - c * dummyState.wobbleVx) * safeDt;
    dummyState.wobbleVz += (-k * dummyState.wobbleZ - c * dummyState.wobbleVz) * safeDt;
    dummyState.wobbleX += dummyState.wobbleVx * safeDt;
    dummyState.wobbleZ += dummyState.wobbleVz * safeDt;
    dummyState.hitFlash = Math.max(0, dummyState.hitFlash - safeDt * 4.5);
    dummyState.hitSquash = Math.max(0, dummyState.hitSquash - safeDt * 5.2);
    dummyState.reviveFlash = Math.max(0, dummyState.reviveFlash - safeDt * 2.8);
    dummyState.cutFlashTimer = Math.max(0, dummyState.cutFlashTimer - safeDt);
    updatePartPhysics(safeDt);

    const b = ensureDummyBatcher();
    if (!b) return;
    b.reset();

    const sq = dummyState.hitSquash;
    const scXZ = 1.0 + sq * 0.14;
    const scY  = 1.0 - sq * 0.16;
    const fl = Math.min(1.0, dummyState.hitFlash + dummyState.reviveFlash * 0.55);
    const br = dummyState.brokenParts;

    setMatTRS(dRootMat, dummyState.x, 0, dummyState.z, 0, dummyState.yaw, 0, scXZ, scY, scXZ);
    // Fixed crossed oak base flat on floor (stays slightly darkened if LEGS severed)
    const legsDetached = dummyState.partPhys.LEGS.state !== "attached";
    const mLegsPart = makePartParent("LEGS", 0.36, dRootMat);
    emitDummyBox(b, legsDetached ? mLegsPart : dRootMat, 0, 0.055, 0, 0.88, 0.11, 0.18, C_D_DARK, 0.24, fl * 0.3, false);
    emitDummyBox(b, legsDetached ? mLegsPart : dRootMat, 0, 0.055, 0, 0.18, 0.11, 0.88, C_D_DARK, 0.24, fl * 0.3, false);
    emitDummyBox(b, legsDetached ? mLegsPart : dRootMat, 0, 0.13,  0, 0.30, 0.08, 0.30, C_D_WOOD, 0.24, fl * 0.4, false);
    if (legsDetached) {
      // Exposed ground wood socket cap while base & lower post fly off
      emitDummyBox(b, dRootMat, 0, 0.02, 0, 0.26, 0.03, 0.26, [0.92, 0.68, 0.38], 0.35, 0.50, false);
    }

    // Spring-tilting post & torso pivot (y = 0.14)
    setMatTRS(dChildMat, 0, 0.14, 0, dummyState.wobbleX, 0, dummyState.wobbleZ, 1, 1, 1);
    mat4Mul(dTorsoMat, dRootMat, dChildMat);

    // Lower post (belongs to LEGS — flies off when LEGS is severed!)
    const torsoDetached = dummyState.partPhys.TORSO.state !== "attached";
    const mPostLow = makePartParent("LEGS", 0.36, dTorsoMat);
    emitDummyBox(b, mPostLow, 0, 0.36, 0, 0.14, 0.72, 0.14, C_D_WOOD, 0.24, fl * 0.5, false);
    if (legsDetached) {
      emitDummyBox(b, mPostLow, 0, 0.72, 0, 0.18, 0.03, 0.18, [0.92, 0.68, 0.38], 0.35, 0.55, false);
    }
    // Upper post (stays with TORSO when TORSO detaches!)
    const mTorsoPart = makePartParent("TORSO", 0.88, dTorsoMat, dTorsoPartMat);
    if (!torsoDetached) {
      emitDummyBox(b, dTorsoMat, 0, 1.08, 0, 0.14, 0.72, 0.14, C_D_WOOD, 0.24, fl * 0.5, false);
    } else {
      emitDummyBox(b, dTorsoMat, 0, 0.73, 0, 0.18, 0.03, 0.18, [0.92, 0.68, 0.38], 0.35, 0.55, false);
    }

    // Straw barrel torso + straps + painted bullseye target
    emitDummyBox(b, mTorsoPart, 0, 0.88, 0, 0.54, 0.62, 0.40, C_D_STRAW, 0.22, fl, false);
    emitDummyBox(b, mTorsoPart, 0, 0.70, 0, 0.57, 0.065, 0.43, C_D_STRAP, 0.28, fl * 0.6, false);
    emitDummyBox(b, mTorsoPart, 0, 1.05, 0, 0.57, 0.065, 0.43, C_D_STRAP, 0.28, fl * 0.6, false);
    emitDummyBox(b, mTorsoPart, 0, 0.88, 0.215, 0.34, 0.34, 0.030, C_D_CREAM, 0.20, fl, false);
    emitDummyBox(b, mTorsoPart, 0, 0.88, 0.232, 0.22, 0.22, 0.024, C_D_RED,   0.22, fl, false);
    emitDummyBox(b, mTorsoPart, 0, 0.88, 0.246, 0.10, 0.10, 0.020, C_D_CREAM, 0.20, fl, false);
    if (torsoDetached) {
      emitDummyBox(b, mTorsoPart, 0, 0.56, 0, 0.48, 0.03, 0.36, [0.92, 0.68, 0.38], 0.35, 0.45, false);
    }

    // Split crossbar arms (center hub + severable ARM_L & ARM_R halves with cuffs & cut-seam caps!)
    emitDummyBox(b, mTorsoPart, 0, 1.12, 0, 0.30, 0.12, 0.12, C_D_WOOD, 0.24, fl * 0.6, false);
    const armLDetached = dummyState.partPhys.ARM_L.state !== "attached";
    const armRDetached = dummyState.partPhys.ARM_R.state !== "attached";
    if (armLDetached) emitDummyBox(b, mTorsoPart, -0.17, 1.12, 0, 0.03, 0.14, 0.14, [0.92, 0.68, 0.38], 0.35, 0.55, false);
    if (armRDetached) emitDummyBox(b, mTorsoPart,  0.17, 1.12, 0, 0.03, 0.14, 0.14, [0.92, 0.68, 0.38], 0.35, 0.55, false);

    const mArmL = makePartParent("ARM_L", 1.12, mTorsoPart);
    emitDummyBox(b, mArmL, -0.37, 1.12, 0, 0.44, 0.12, 0.12, C_D_WOOD, 0.24, fl * 0.7, false);
    emitDummyBox(b, mArmL, -0.56, 1.12, 0, 0.10, 0.16, 0.16, C_D_STRAW, 0.22, fl, false);
    if (armLDetached) emitDummyBox(b, mArmL, -0.16, 1.12, 0, 0.03, 0.13, 0.13, [0.92, 0.68, 0.38], 0.35, 0.45, false);

    const mArmR = makePartParent("ARM_R", 1.12, mTorsoPart);
    emitDummyBox(b, mArmR,  0.37, 1.12, 0, 0.44, 0.12, 0.12, C_D_WOOD, 0.24, fl * 0.7, false);
    emitDummyBox(b, mArmR,  0.56, 1.12, 0, 0.10, 0.16, 0.16, C_D_STRAW, 0.22, fl, false);
    if (armRDetached) emitDummyBox(b, mArmR,  0.16, 1.12, 0, 0.03, 0.13, 0.13, [0.92, 0.68, 0.38], 0.35, 0.45, false);

    // Rope collar + severable burlap sack head + wood cap
    const headDetached = dummyState.partPhys.HEAD.state !== "attached";
    emitDummyBox(b, mTorsoPart, 0, 1.24, 0, 0.18, 0.07, 0.18, C_D_STRAP, 0.28, fl * 0.6, false);
    if (headDetached) emitDummyBox(b, mTorsoPart, 0, 1.28, 0, 0.20, 0.03, 0.20, [0.92, 0.68, 0.38], 0.35, 0.55, false);
    const mHeadPart = makePartParent("HEAD", 1.44, mTorsoPart);
    emitDummyBox(b, mHeadPart, 0, 1.44, 0, 0.34, 0.34, 0.34, C_D_STRAW, 0.22, fl, false);
    emitDummyBox(b, mHeadPart, 0, 1.63, 0, 0.22, 0.09, 0.22, C_D_WOOD,  0.24, fl * 0.8, false);
    if (headDetached) {
      emitDummyBox(b, mHeadPart, 0, 1.26, 0, 0.24, 0.03, 0.24, [0.92, 0.68, 0.38], 0.35, 0.45, false);
    }

    b.upload();
    b.drawOpaque(pass);
  }

  function renderFrame(dt, elapsed, opts = {}) {
    if (isLost || isDestroyed) return;
    ensureSize();
    if (!msaaColorView || !depthView) return;
    const envMode = opts.envMode || 0;
    const showGrid = opts.showGrid !== false;

    for (let i = 0; i < updateCallbacks.length; i++) {
      updateCallbacks[i](dt, elapsed);
    }

    updateCamAndUniforms(elapsed, envMode);

    let swapView;
    try {
      swapView = context.getCurrentTexture().createView();
    } catch (_) {
      return;
    }

    const enc = device.createCommandEncoder();
    const bg = envMode === 1
      ? { r: 0.56, g: 0.64, b: 0.74, a: 1 }
      : envMode === 2
        ? { r: 0.04, g: 0.05, b: 0.08, a: 1 }
        : { r: 0.086, g: 0.086, b: 0.102, a: 1 };

    const pass = enc.beginRenderPass({
      colorAttachments: [{
        view: msaaColorView,
        resolveTarget: swapView,
        clearValue: bg,
        loadOp: "clear",
        storeOp: "discard",
      }],
      depthStencilAttachment: {
        view: depthView,
        depthClearValue: 1.0,
        depthLoadOp: "clear",
        depthStoreOp: "discard",
      },
    });

    // 1) Draw VFX Studio floor grid (dummy mannequin hidden — real hero replaces it!)
    if (showGrid) {
      stageRenderer.draw(pass, stageVp, [cam.eye[0], cam.eye[1] - STAGE_FLOOR_SHIFT, cam.eye[2]], {
        showGrid: true,
        showDummy: false,
        lightBg: envMode === 1,
        envMode,
      });
    }

    // 2) Draw real hero character + weapons + face decals
    pass.setBindGroup(0, globalBG);
    for (let i = 0; i < renderCallbacks.length; i++) {
      renderCallbacks[i].fn(pass);
    }

    // 3) Draw real 3D wooden Training Dummy with spring-wobble & hit-flash
    const inModelWs = (typeof document !== "undefined" && document.body && document.body.classList.contains("ws-model"));
    if (opts.showDummy3D !== false && dummyState.visible !== false) {
      if (Number.isFinite(opts.dummyZ)) dummyState.z = opts.dummyZ;
      updateAndDrawDummy(pass, dt);
    }

    // 4) Draw Stage 13 Inferno Fireball 3D VFX (hidden in clean Model Workspace)
    if (!inModelWs) {
      drawFireballStudioVfx(pass, opts.stage, opts.t, dummyState.z, elapsed, opts.handLWorld);
    }

    pass.end();
    device.queue.submit([enc.finish()]);
  }

  return {
    engine,
    cam,
    playerPos,
    vp,
    setCameraPreset,
    setOrtho(on) { cam.ortho = !!on; return !!cam.ortho; },
    isOrtho() { return !!cam.ortho; },
    setShowDummy(on) { dummyState.visible = !!on; return !!dummyState.visible; },
    renderFrame,
    dummyState,
    impulseDummy,
    resetDummy,
    getSize: () => ({ width: curW, height: curH }),
    destroy: () => {
      if (isDestroyed) return;
      isDestroyed = true;
      if (ro) { try { ro.disconnect(); } catch (_) {} ro = null; }
      window.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onResize);
      try { if (stageRenderer && typeof stageRenderer.destroy === "function") stageRenderer.destroy(); } catch (_) {}
      try { if (fb3d && typeof fb3d.destroy === "function") fb3d.destroy(); } catch (_) {}
      try { if (fbQuadVBO) fbQuadVBO.destroy(); } catch (_) {}
      try { if (fbInstVBO) fbInstVBO.destroy(); } catch (_) {}
      try { if (fbAlphaInstVBO) fbAlphaInstVBO.destroy(); } catch (_) {}
      try { if (msaaColorTex) msaaColorTex.destroy(); } catch (_) {}
      try { if (depthTex) depthTex.destroy(); } catch (_) {}
      try { dirShadowTex.destroy(); } catch (_) {}
      try { uniformBuf.destroy(); } catch (_) {}
      try { pusherBuf.destroy(); } catch (_) {}
      try { shadowUniformBuf.destroy(); } catch (_) {}
      try { shadowCascadeBuf0.destroy(); } catch (_) {}
      try { shadowCascadeBuf1.destroy(); } catch (_) {}
      try { context.unconfigure(); } catch (_) {}
      try { device.destroy(); } catch (_) {}
      msaaColorTex = null;
      msaaColorView = null;
      depthTex = null;
      depthView = null;
    },
  };
}
